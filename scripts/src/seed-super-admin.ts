import { db, usersTable, hashPassword } from "@workspace/db";
import { eq } from "drizzle-orm";

// One-time bootstrap script. Run manually, once, to create the first
// super admin — the account that will approve every future registration.
//
//   pnpm --filter @workspace/scripts run seed:admin
//
// Safe to re-run: it checks for an existing email first and exits without
// changes if that user already exists, instead of creating a duplicate.

const SUPER_ADMIN = {
  firstName: "Muhammad Fa'iq Aim",
  lastName: "Bin Jusnih",
  companyType: "lenog" as const,
  department: "Operation",
  companyName: null,
  email: "faiq@lenog.com.my",
  phone: "+60 13-855 1499",
  password: "LenogOps--12345",
};

async function main() {
  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.email, SUPER_ADMIN.email),
  });

  if (existing) {
    console.log(`User with email ${SUPER_ADMIN.email} already exists (id=${existing.id}, role=${existing.role}). No changes made.`);
    process.exit(0);
  }

  const passwordHash = await hashPassword(SUPER_ADMIN.password);

  const [created] = await db
    .insert(usersTable)
    .values({
      firstName: SUPER_ADMIN.firstName,
      lastName: SUPER_ADMIN.lastName,
      companyType: SUPER_ADMIN.companyType,
      department: SUPER_ADMIN.department,
      companyName: SUPER_ADMIN.companyName,
      email: SUPER_ADMIN.email,
      phone: SUPER_ADMIN.phone,
      passwordHash,
      role: "super_admin",
      status: "approved",
      approvedAt: new Date(),
    })
    .returning();

  console.log(`Super admin created: id=${created.id}, email=${created.email}`);
  console.log("Log in with this email and the password you set in this script, then rotate it from the account settings once that page exists.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Failed to seed super admin:", err);
  process.exit(1);
});
