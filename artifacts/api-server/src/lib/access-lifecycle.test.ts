import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { hasModuleAccess } from "@workspace/db/permissions";

function functions(file: string, names: string[], context: Record<string, unknown>): Record<string, Function> {
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const declarations = ast.statements.filter((s) => ts.isFunctionDeclaration(s) && names.includes(s.name?.text ?? ""));
  const source = declarations.map((s) => s.getText(ast).replace(/^export /, "")).join("\n") + `;({${names.join(",")}})`;
  return runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
}

const identityClaims = { sub: "employee-subject", email: "employee@example.invalid", email_verified: true,
  role: "super_admin", module_access: ["system", "oebt"] };
const eq = (...args: unknown[]) => args;

test("LOS provisioning ignores role/module claims and creates approved users with no modules", async () => {
  let created: any;
  const tx = {
    insert: (table: string) => ({ values: (values: any) => {
      if (table === "users") created = { id: 9, ...values };
      return table === "users" ? { onConflictDoNothing: () => ({ returning: async () => [created] }) } : Promise.resolve();
    } }),
  };
  const db = {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => [] }), where: async () => [] }) }),
    transaction: (run: Function) => run(tx),
  };
  const { resolveUser } = functions("../routes/ssoAuth.ts", ["resolveUser", "claimString"], {
    db, usersTable: "users", ssoIdentitiesTable: "identities", eq, and: eq,
    DEPARTMENTS: ["Operation"], SSO_ONLY_PASSWORD_HASH: "sso-only", logger: { info() {} },
  });
  const resolved = await resolveUser("https://issuer.invalid", identityClaims);
  assert.equal(resolved.kind, "user");
  assert.equal(created.role, "user"); assert.equal(created.status, "approved");
  assert.equal(created.moduleAccess.length, 0);
  assert.equal(hasModuleAccess(created, "contract_management"), false);
  assert.equal(hasModuleAccess(created, "admin"), false);
});

test("linked and verified-email LOS identities retain existing OPS grants on repeated sign-in", async () => {
  for (const linked of [true, false]) {
    const row = { id: 11, role: "user", status: "approved", moduleAccess: ["hr_administration", "operation_report"], moduleViewOnly: ["hr_administration"] };
    const db = {
      select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => linked ? [{ user: row }] : [] }), where: async () => [row] }) }),
      insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning: async () => [{ userId: row.id }] }) }) }),
    };
    const { resolveUser } = functions("../routes/ssoAuth.ts", ["resolveUser", "claimString"], {
      db, usersTable: {}, ssoIdentitiesTable: {}, eq, and: eq,
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await resolveUser("https://issuer.invalid", identityClaims);
      assert.equal(result.user, row);
      assert.equal(result.user.role, "user");
      assert.deepEqual(result.user.moduleAccess, ["hr_administration", "operation_report"]);
    }
    if (!linked) assert.equal((await resolveUser("https://issuer.invalid", { ...identityClaims, email_verified: false })).kind, "unverified");
  }
});

test("pending-account approval never widens an explicit grant or turns NULL into full access", async () => {
  for (const access of [null, ["oebt"]]) {
    const row: any = { id: 11, status: "pending", moduleAccess: access };
    const db = { update: () => ({ set: (patch: any) => ({ where: () => ({ returning: async () => [{ ...row, ...patch }] }) }) }) };
    const { approvePending } = functions("../routes/ssoAuth.ts", ["approvePending"], {
      db, usersTable: {}, eq, and: eq, logger: { info() {} },
    });
    const result = await approvePending(row);
    assert.equal(result.status, "approved");
    assert.equal(JSON.stringify(result.moduleAccess), JSON.stringify(access ?? []));
  }
});

test("sessions reload durable grants after refresh, new login and server restart; logout invalidates them", async () => {
  const now = Date.now();
  let storedSession: any = { userId: 11, expiresAt: new Date(now + 86400000), lastActiveAt: new Date(now) };
  let storedUser: any = { id: 11, role: "user", status: "approved", moduleAccess: ["contract_management"] };
  const db = {
    select: () => ({ from: (table: string) => ({ where: async () => table === "sessions" ? (storedSession ? [storedSession] : []) : [storedUser] }) }),
    update: () => ({ set: (patch: any) => ({ where: async () => Object.assign(storedSession, patch) }) }),
    delete: () => ({ where: async () => { storedSession = null; } }),
  };
  const context = { db, sessionsTable: "sessions", usersTable: "users", eq, INACTIVITY_TIMEOUT_MS: 12 * 3600000 };
  let runtime = functions("../../../../lib/db/src/auth/session.ts", ["getUserBySessionToken", "destroySession"], context);
  assert.equal(hasModuleAccess(await runtime.getUserBySessionToken("opaque"), "contract_management"), true);
  storedUser = { ...storedUser, moduleAccess: ["oebt", "operation_report"] };
  assert.equal(hasModuleAccess(await runtime.getUserBySessionToken("opaque"), "contract_management"), false);
  assert.equal(hasModuleAccess(await runtime.getUserBySessionToken("opaque"), "oebt"), true);
  // Re-evaluating the session implementation represents a fresh server process.
  runtime = functions("../../../../lib/db/src/auth/session.ts", ["getUserBySessionToken", "destroySession"], context);
  assert.equal(hasModuleAccess(await runtime.getUserBySessionToken("opaque"), "operation_report"), true);
  await runtime.destroySession("opaque");
  assert.equal(await runtime.getUserBySessionToken("opaque"), null);
  // A newly issued session still uses the same stored grants.
  storedSession = { userId: 11, expiresAt: new Date(now + 86400000), lastActiveAt: new Date(now) };
  assert.equal(hasModuleAccess(await runtime.getUserBySessionToken("new-opaque"), "oebt"), true);
  storedSession.expiresAt = new Date(now - 1);
  assert.equal(await runtime.getUserBySessionToken("new-opaque"), null);
});
