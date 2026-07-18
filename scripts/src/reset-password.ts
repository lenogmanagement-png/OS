import { db, usersTable, hashPassword } from "@workspace/db";
import { eq } from "drizzle-orm";

// One-time password reset script. Run manually to reset a specific
// account's password — useful when locked out and there's no in-app
// change-password flow yet.
//
//   pnpm --filter @workspace/scripts run reset:password
//
// Reads credentials from environment variables. Set them in the Replit
// Secrets panel before running this script:
//   RESET_PASSWORD_EMAIL        — the account to reset
//   RESET_PASSWORD_NEW_PASSWORD — the new password to set
//
// Remove both secrets again once you've run this and confirmed the new
// password works, so the new password isn't left sitting in plaintext
// in the Secrets panel any longer than necessary.

function env(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable: ${name}`);
    console.error(
      "Set both RESET_PASSWORD_EMAIL and RESET_PASSWORD_NEW_PASSWORD in the Secrets panel before running this script.",
    );
    process.exit(1);
  }
  return value;
}

async function main() {
  const email = env("RESET_PASSWORD_EMAIL");
  const newPassword = env("RESET_PASSWORD_NEW_PASSWORD");

  const existing = await db.query.usersTable.findFirst({
    where: eq(usersTable.email, email),
  });

  if (!existing) {
    console.error(`No user found with email ${email}. No changes made.`);
    process.exit(1);
  }

  const passwordHash = await hashPassword(newPassword);

  await db
    .update(usersTable)
    .set({ passwordHash })
    .where(eq(usersTable.id, existing.id));

  console.log(
    `Password reset for ${existing.email} (id=${existing.id}, role=${existing.role}).`,
  );
  console.log(
    "Log in with this email and the password from RESET_PASSWORD_NEW_PASSWORD.",
  );
  console.log(
    "Now remove both RESET_PASSWORD_EMAIL and RESET_PASSWORD_NEW_PASSWORD from Secrets.",
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Failed to reset password:", err);
  process.exit(1);
});
