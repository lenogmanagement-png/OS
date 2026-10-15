import { Server as SocketIOServer } from "socket.io";
import type { Server as HTTPServer } from "http";
import { eq } from "drizzle-orm";
import {
  getUserBySessionToken,
  db,
  contractsTable,
  type PublicUser,
} from "@workspace/db";
import { logger } from "./lib/logger";
import { hasModuleAccess, canWriteModule } from "@workspace/db/permissions";

const SESSION_COOKIE = "session";

let io: SocketIOServer | null = null;

// Minimal cookie parser — socket.io's handshake happens outside Express's
// normal middleware chain, so cookie-parser never runs for it. We only
// need one specific cookie's value here, not a general-purpose parser.
function readCookie(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  for (const pair of cookieHeader.split(";")) {
    const [k, ...rest] = pair.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export type RealtimeUser = { id: number; firstName: string; lastName: string };

function toRealtimeUser(u: PublicUser): RealtimeUser {
  return { id: u.id, firstName: u.firstName, lastName: u.lastName };
}

// ── Editing locks ──────────────────────────────────────────────────────
// Whole-record hard lock: whoever opens a record first holds it until they
// leave (or their connection drops). Everyone else sees it read-only with
// the holder's name. In-memory only (not persisted) — this is a live
// "who's looking at this right now" concept, not something that should
// survive a server restart; a restart naturally clears every lock, which
// is the correct behavior (nobody's actually still connected across a restart).
type LockInfo = {
  holder: RealtimeUser;
  socketIds: Set<string>;
  parentContractId: number | null;
};
const locks = new Map<number, LockInfo>(); // contractId -> lock
const socketLocks = new Map<string, Set<number>>(); // socketId -> contractIds it holds a lock in (for cleanup on disconnect)

function lockStatusFor(contractId: number, forUserId: number) {
  const lock = locks.get(contractId);
  if (!lock) return { locked: false as const, holder: null, isMine: false };
  return {
    locked: true as const,
    holder: lock.holder,
    isMine: lock.holder.id === forUserId,
  };
}

function broadcastLockChange(
  contractId: number,
  parentContractId: number | null,
) {
  if (!io) return;
  const lock = locks.get(contractId);
  const payload = { contractId, locked: !!lock, holder: lock?.holder ?? null };
  io.to(`contract:${contractId}`).emit("contract:lock-changed", payload);
  if (parentContractId)
    io.to(`contract:${parentContractId}`).emit(
      "contract:lock-changed",
      payload,
    );
}

// Writes the lock in synchronously, then fills in the parent id (needed
// only so lock changes also reach the SRF list's room) once the lookup
// comes back. Callers must have checked that the record is free, or held
// by this same user, immediately before calling.
async function acquire(
  socketId: string,
  user: RealtimeUser,
  contractId: number,
): Promise<void> {
  const existing = locks.get(contractId);
  if (existing) {
    existing.socketIds.add(socketId);
  } else {
    locks.set(contractId, {
      holder: user,
      socketIds: new Set([socketId]),
      parentContractId: null,
    });
  }
  if (!socketLocks.has(socketId)) socketLocks.set(socketId, new Set());
  socketLocks.get(socketId)!.add(contractId);

  const lock = locks.get(contractId)!;
  if (lock.parentContractId === null) {
    const [row] = await db
      .select({ parentContractId: contractsTable.parentContractId })
      .from(contractsTable)
      .where(eq(contractsTable.id, contractId));
    // Still ours? A release could have landed during the lookup.
    const current = locks.get(contractId);
    if (current === lock) current.parentContractId = row?.parentContractId ?? null;
  }
  broadcastLockChange(contractId, locks.get(contractId)?.parentContractId ?? null);
}

function releaseSocketFromContract(socketId: string, contractId: number) {
  const lock = locks.get(contractId);
  if (!lock) return;
  lock.socketIds.delete(socketId);
  if (lock.socketIds.size === 0) {
    locks.delete(contractId);
    broadcastLockChange(contractId, lock.parentContractId);
  }
}

export function initRealtime(httpServer: HTTPServer): void {
  io = new SocketIOServer(httpServer, {
    cors: { origin: true, credentials: true },
    path: "/socket.io",
  });

  // Authenticate the handshake the same way attachUser does for normal
  // HTTP requests — read the session cookie, resolve it to a user, reject
  // the connection outright if there isn't one. Nobody gets to listen in
  // on live record updates without a valid session.
  io.use(async (socket, next) => {
    try {
      const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
      if (!token) {
        next(new Error("Unauthorized"));
        return;
      }
      const user = await getUserBySessionToken(token);
      if (!hasModuleAccess(user, "contract_management")) {
        next(new Error("Unauthorized"));
        return;
      }
      socket.data.user = toRealtimeUser(user!);
      socket.data.canWrite = canWriteModule(user, "contract_management");
      next();
    } catch (err) {
      logger.error({ err }, "Realtime auth failed");
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const user: RealtimeUser = socket.data.user;

    // HTTP permission changes and session expiry also apply to an existing
    // socket. Never authorize later packets from the handshake snapshot.
    socket.use(async (_packet, next) => {
      try {
        const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
        const current = token ? await getUserBySessionToken(token) : null;
        if (!hasModuleAccess(current, "contract_management")) {
          socket.disconnect(true);
          return;
        }
        socket.data.canWrite = canWriteModule(current, "contract_management");
        next();
      } catch {
        socket.disconnect(true);
      }
    });

    // A passive subscriber sends no application packets. Revalidate it too,
    // so it cannot retain a room indefinitely after revocation or logout.
    const accessTimer = setInterval(async () => {
      try {
        const token = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
        const current = token ? await getUserBySessionToken(token) : null;
        if (!hasModuleAccess(current, "contract_management")) socket.disconnect(true);
      } catch { socket.disconnect(true); }
    }, 60_000);
    accessTimer.unref();

    socket.on("join-contract", async (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.join(`contract:${id}`);

      const existing = locks.get(id);
      if (!existing && socket.data.canWrite) {
        // Nobody holds it — this socket's user acquires it. The entry goes
        // in before the await, not after: two people opening the same
        // record in the same tick would otherwise both see "not locked",
        // both await, and both write themselves in as the holder.
        await acquire(socket.id, user, id);
      } else if (existing?.holder.id === user.id && socket.data.canWrite) {
        // Same user, another tab — join the existing lock rather than
        // fighting over it.
        existing.socketIds.add(socket.id);
        if (!socketLocks.has(socket.id)) socketLocks.set(socket.id, new Set());
        socketLocks.get(socket.id)!.add(id);
      }
      // Someone else already holds it — this socket does not acquire it;
      // the client finds out via the lock-status reply below.

      socket.emit("contract:lock-status", {
        contractId: id,
        ...lockStatusFor(id, user.id),
      });
    });

    // Row-level editing claim, used by the SRF list: focusing a cell takes
    // the same whole-record lock the form takes when it's opened, so the
    // two can't be held at once and a list edit can't race a form save.
    // Unlike join-contract this is explicit — merely looking at the list
    // must not lock all of its rows — and it answers over an ack so the
    // client knows straight away whether it may edit.
    socket.on(
      "claim-record",
      async (
        contractId: unknown,
        ack?: (res: { ok: boolean; holder: RealtimeUser | null }) => void,
      ) => {
        const id = Number(contractId);
        if (!Number.isFinite(id) || !socket.data.canWrite) {
          ack?.({ ok: false, holder: null });
          return;
        }
        const existing = locks.get(id);
        if (existing && existing.holder.id !== user.id) {
          ack?.({ ok: false, holder: existing.holder });
          return;
        }
        // Claiming also joins the record's room, so the claimer sees any
        // lock/update traffic for it even from a view that never joined —
        // the dashboard drill-down lists SRFs from many contracts and
        // joins none of them.
        socket.join(`contract:${id}`);
        await acquire(socket.id, user, id);
        ack?.({ ok: true, holder: user });
      },
    );

    // Point-in-time answer for a list view: which of these records is
    // somebody already editing? "contract:lock-changed" only carries
    // transitions, so a list that opens while an edit is already under way
    // has to ask, or it shows that row as free until someone touches it.
    socket.on(
      "record-locks",
      (
        contractIds: unknown,
        ack?: (res: { contractId: number; holder: RealtimeUser }[]) => void,
      ) => {
        if (!ack) return;
        if (!Array.isArray(contractIds)) {
          ack([]);
          return;
        }
        const out: { contractId: number; holder: RealtimeUser }[] = [];
        for (const raw of contractIds.slice(0, 2000)) {
          const id = Number(raw);
          if (!Number.isFinite(id)) continue;
          const lock = locks.get(id);
          if (lock) out.push({ contractId: id, holder: lock.holder });
        }
        ack(out);
      },
    );

    socket.on("release-record", (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      releaseSocketFromContract(socket.id, id);
      socketLocks.get(socket.id)?.delete(id);
    });

    socket.on("leave-contract", (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.leave(`contract:${id}`);
      releaseSocketFromContract(socket.id, id);
      socketLocks.get(socket.id)?.delete(id);
    });

    socket.on("disconnect", () => {
      clearInterval(accessTimer);
      // Release every lock this socket was holding — covers a closed tab,
      // a crashed browser, or a dropped connection, not just a clean
      // "leave-contract" call. Socket.IO detects a dead connection on its
      // own (ping/pong under the hood) even without an explicit disconnect.
      const held = socketLocks.get(socket.id);
      if (held) {
        for (const contractId of held)
          releaseSocketFromContract(socket.id, contractId);
        socketLocks.delete(socket.id);
      }
    });
  });

  logger.info("Realtime (Socket.IO) initialized");
}

// Used by the REST API (contracts.ts) to enforce the lock server-side too
// — the frontend disabling inputs is a UX nicety, not the actual
// enforcement; a direct API call must be rejected the same way.
export function isLockedByOther(
  contractId: number,
  userId: number,
): RealtimeUser | null {
  const lock = locks.get(contractId);
  if (!lock || lock.holder.id === userId) return null;
  return lock.holder;
}

// Broadcasts a saved contract/SRF row to everyone else currently viewing
// that record. `excludeSocketId` is optional — the saving client's own UI
// already reflects the change optimistically, so it doesn't strictly need
// the echo back, but receiving it is harmless (same data either way).
export function broadcastContractUpdate(
  contractId: number,
  row: Record<string, unknown>,
  updatedBy: RealtimeUser | null,
): void {
  if (!io) return;
  io.to(`contract:${contractId}`).emit("contract:updated", {
    contractId,
    row,
    updatedBy,
  });
}

// A child SRF was created or deleted under this parent contract — lighter
// weight than broadcastContractUpdate since there's no single row to push;
// clients just refetch the list for that parent.
export function broadcastChildrenChanged(
  parentContractId: number,
  updatedBy: RealtimeUser | null,
): void {
  if (!io) return;
  io.to(`contract:${parentContractId}`).emit("contract:children-changed", {
    parentContractId,
    updatedBy,
  });
}
