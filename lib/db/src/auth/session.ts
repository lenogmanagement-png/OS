import { randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { db } from "../client";
import { sessionsTable } from "../schema/sessions";
import { usersTable, type User } from "../schema/users";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export async function createSession(userId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessionsTable).values({ token, userId, expiresAt });

  return { token, expiresAt };
}

/**
 * Looks up a session token and returns the associated user if the session
 * exists and has not expired. Returns null otherwise (including for
 * expired sessions — it does not distinguish "not found" from "expired"
 * to the caller, since the handling is identical: treat as unauthenticated).
 */
export async function getUserBySessionToken(token: string): Promise<User | null> {
  const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.token, token));
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await db.delete(sessionsTable).where(eq(sessionsTable.token, token));
    return null;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, session.userId));
  return user ?? null;
}

export async function destroySession(token: string): Promise<void> {
  await db.delete(sessionsTable).where(eq(sessionsTable.token, token));
}

/** Best-effort cleanup of expired sessions. Safe to call opportunistically. */
export async function pruneExpiredSessions(): Promise<void> {
  await db.delete(sessionsTable).where(lt(sessionsTable.expiresAt, new Date()));
}
