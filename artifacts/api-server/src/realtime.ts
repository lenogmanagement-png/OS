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
      if (!user) {
        next(new Error("Unauthorized"));
        return;
      }
      socket.data.user = toRealtimeUser(user);
      next();
    } catch (err) {
      logger.error({ err }, "Realtime auth failed");
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const user: RealtimeUser = socket.data.user;

    socket.on("join-contract", async (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.join(`contract:${id}`);

      const existing = locks.get(id);
      if (!existing) {
        // Nobody holds it — this socket's user acquires the lock. Look up
        // the parent contract id once, purely so lock changes can also
        // reach the SRF list view (a different "room") for its indicator.
        const [row] = await db
          .select({ parentContractId: contractsTable.parentContractId })
          .from(contractsTable)
          .where(eq(contractsTable.id, id));
        const parentContractId = row?.parentContractId ?? null;
        locks.set(id, {
          holder: user,
          socketIds: new Set([socket.id]),
          parentContractId,
        });
        if (!socketLocks.has(socket.id)) socketLocks.set(socket.id, new Set());
        socketLocks.get(socket.id)!.add(id);
        broadcastLockChange(id, parentContractId);
      } else if (existing.holder.id === user.id) {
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

    socket.on("leave-contract", (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.leave(`contract:${id}`);
      releaseSocketFromContract(socket.id, id);
      socketLocks.get(socket.id)?.delete(id);
    });

    socket.on("disconnect", () => {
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
