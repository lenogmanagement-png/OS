import { randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { db } from "../client";
import { manpowerSessionsTable } from "../schema/manpowerSessions";
import { manpowerUsersTable, type ManpowerUser } from "../schema/manpowerUsers";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days — absolute cap
const INACTIVITY_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 hours — auto-logout if idle

export async function createManpowerSession(
  manpowerUserId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db
    .insert(manpowerSessionsTable)
    .values({ token, manpowerUserId, expiresAt });

  return { token, expiresAt };
}

/**
 * Same semantics as getUserBySessionToken (staff session.ts): checks
 * both the absolute 7-day cap and the 12-hour inactivity window, bumps
 * lastActiveAt on success, and does not distinguish "not found" from
 * "expired" to the caller.
 */
export async function getManpowerUserBySessionToken(
  token: string,
): Promise<ManpowerUser | null> {
  const [session] = await db
    .select()
    .from(manpowerSessionsTable)
    .where(eq(manpowerSessionsTable.token, token));
  if (!session) return null;

  const now = Date.now();
  const inactiveFor = now - session.lastActiveAt.getTime();
  if (
    session.expiresAt.getTime() < now ||
    inactiveFor > INACTIVITY_TIMEOUT_MS
  ) {
    await db
      .delete(manpowerSessionsTable)
      .where(eq(manpowerSessionsTable.token, token));
    return null;
  }

  await db
    .update(manpowerSessionsTable)
    .set({ lastActiveAt: new Date() })
    .where(eq(manpowerSessionsTable.token, token));

  const [user] = await db
    .select()
    .from(manpowerUsersTable)
    .where(eq(manpowerUsersTable.id, session.manpowerUserId));
  return user ?? null;
}

export async function destroyManpowerSession(token: string): Promise<void> {
  await db
    .delete(manpowerSessionsTable)
    .where(eq(manpowerSessionsTable.token, token));
}

export async function pruneExpiredManpowerSessions(): Promise<void> {
  await db
    .delete(manpowerSessionsTable)
    .where(lt(manpowerSessionsTable.expiresAt, new Date()));
}
