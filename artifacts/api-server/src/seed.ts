import { db, usersTable, hashPassword } from "@workspace/db";
import { count, eq } from "drizzle-orm";

/**
 * Seed a default super admin when no super admin exists.
 * This guarantees that every freshly-published (or freshly-reset)
 * database has at least one approved admin who can log in and approve
 * other registrations.
 */
export async function seedSuperAdmin(): Promise<void> {
  const [result] = await db
    .select({ total: count() })
    .from(usersTable)
    .where(eq(usersTable.role, "super_admin"));

  if ((result?.total ?? 0) > 0) {
    return; // a super admin already exists — nothing to do
  }

  const passwordHash = await hashPassword("LenogOps--12345");

  await db.insert(usersTable).values({
    firstName: "Muhammad Fa'iq Aim",
    lastName: "Bin Jusnih",
    companyType: "lenog",
    department: "Operation",
    email: "faiq@lenog.com.my",
    phone: "+60 13-855 1499",
    passwordHash,
    role: "super_admin",
    status: "approved",
  });
}