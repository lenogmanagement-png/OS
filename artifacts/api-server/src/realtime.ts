import { Server as SocketIOServer } from "socket.io";
import type { Server as HTTPServer } from "http";
import { getUserBySessionToken, type PublicUser } from "@workspace/db";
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
    socket.on("join-contract", (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.join(`contract:${id}`);
    });

    socket.on("leave-contract", (contractId: unknown) => {
      const id = Number(contractId);
      if (!Number.isFinite(id)) return;
      socket.leave(`contract:${id}`);
    });
  });

  logger.info("Realtime (Socket.IO) initialized");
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
