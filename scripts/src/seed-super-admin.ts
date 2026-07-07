import { db, usersTable, hashPassword } from "@workspace/db";
import { eq } from "drizzle-orm";

// One-time bootstrap script. Run manually, once, to create the first
// super admin — the account that will approve every future registration.
//
//   pnpm --filter @workspace/scripts run seed:admin
//
// The script reads credentials from environment variables. Set them in
// the Replit Secrets panel before running this script:
//   SUPER_ADMIN_FIRST_NAME
//   SUPER_ADMIN_LAST_NAME
//   SUPER_ADMIN_EMAIL
//   SUPER_ADMIN_PHONE
//   SUPER_ADMIN_PASSWORD
//
// Safe to re-run: it checks for an existing email first and exits without
// changes if that user already exists, instead of creating a duplicate.

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable: ${name}`);
    console.error("Set all required variables in the Secrets panel before running this script.");
    process.exit(1);
  }
  return value;
}

async function main() {
  const firstName = env("SUPER_ADMIN_FIRST_NAME");
  const lastName = env("SUPER_ADMIN_LAST_NAME");
  const email = env("SUPER_ADMIN_EMAIL");
  const phone = env("SUPER_ADMIN_PHONE");
  const password = env("SUPER_ADMIN_PASSWORD");

  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.email, email),
  });

  if (existing) {
    console.log(`User with email ${email} already exists (id=${existing.id}, role=${existing.role}). No changes made.`);
    process.exit(0);
  }

  const passwordHash = await hashPassword(password);

  const [created] = await db
    .insert(usersTable)
    .values({
      firstName,
      lastName,
      companyType: "lenog",
      department: "Operation",
      companyName: null,
      email,
      phone,
      passwordHash,
      role: "super_admin",
      status: "approved",
      approvedAt: new Date(),
    })
    .returning();

  console.log(`Super admin created: id=${created.id}, email=${created.email}`);
  console.log("Log in with this email and the password from SUPER_ADMIN_PASSWORD.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Failed to seed super admin:", err);
  process.exit(1);
});
