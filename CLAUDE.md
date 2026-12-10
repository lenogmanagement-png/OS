# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

pnpm workspace monorepo (Node 24, pnpm only — `preinstall` hard-fails npm/yarn). Run everything from the repo root.

```bash
pnpm run typecheck                                    # full typecheck (libs via tsc --build, then each package)
pnpm run build                                        # typecheck + build all packages
pnpm --filter @workspace/api-server run dev           # build + start API (needs PORT, e.g. PORT=8080)
pnpm --filter @workspace/data-app run dev             # Vite dev server (needs PORT and BASE_PATH)
pnpm --filter @workspace/db run push                  # push Drizzle schema to the DB (dev; no migration files)
pnpm --filter @workspace/api-spec run codegen         # regenerate react-query hooks + Zod from openapi.yaml
pnpm --filter @workspace/scripts run seed:admin       # bootstrap the first super admin
pnpm --filter @workspace/scripts run reset:password   # reset a user's password (vestigial — there is no password login)
```

**There are no tests and no linter in this repo.** `pnpm run typecheck` is the only automated gate — run it before considering a change done.

The one exception is the ODOS tutorial: `pnpm --filter @workspace/data-app run test:tutorial` plays every tutorial lesson in a real browser (Playwright, needs Chromium; no database or API server needed). Run it after changing any screen a lesson walks through (see `src/tutorial/lessons/`).

Always typecheck via the **root** script, or run `pnpm run typecheck:libs` first. `lib/db` and `lib/api-client-react` are composite projects that emit `.d.ts` into their `dist/`, and consumers resolve types through that output — so a stale `dist` produces a flood of phantom "has no exported member" errors in `artifacts/*` for symbols that plainly exist in the source. If a typecheck error claims a schema export is missing, rebuild libs before believing it.

`pnpm run build` needs `PORT` and `BASE_PATH` set — both Vite configs throw at config-load time without them (`PORT=8081 BASE_PATH=/__mockup pnpm run build`).

Required env: the database connection string, plus `PORT` for both apps, `BASE_PATH` for data-app, and `AI_INTEGRATIONS_OPENAI_*` for the AI assistant route.

The connection string is read as **`APP_DATABASE_URL`**, falling back to `DATABASE_URL` (resolved in `lib/db/src/env.ts`; throws at import time in `lib/db/src/client.ts`, and inlined with the same precedence in `lib/db/drizzle.config.ts`, which drizzle-kit loads standalone).

**Since 2026-09-17 the app runs on Replit's own managed databases and `APP_DATABASE_URL` must NOT be set.** The workspace uses Replit's development database (`helium/heliumdb`); the published app uses the production database Replit provisions for this project (Neon-hosted, `ep-late-surf`), both supplied automatically as `DATABASE_URL`. Until then `APP_DATABASE_URL` held a hand-pasted string to a legacy Neon database (`ep-wispy-bonus`) left over from Replit's 2026-09-01 database migration; when its password changed on 2026-09-15 the app lost all database access, and nothing could update the pasted copy. Both current databases were rebuilt from the 2026-09-01 snapshot, so data entered 2026-09-01 14:08 MYT to 2026-09-15 is missing (still in `ep-wispy-bonus`, pending Replit support), and every ID sequence was advanced by 100,000 so recovered rows can be merged without collisions. Re-adding `APP_DATABASE_URL` would silently override Replit's database again — don't. A spare copy of the snapshot sits in the `published_copy` database on the dev server.

**`PROD_DATABASE_URL`** is kept in the workspace Secrets at the user's request (2026-09-17) as a copy of the live production connection string, for manual read-only checks (row counts, latest activity, one-off backups into the gitignored `tmp/`). No code reads it: the app, `db:sync`, the Stop hook and `post-merge.sh` only use `APP_DATABASE_URL`/`DATABASE_URL`. Never copy it into `APP_DATABASE_URL`, and confirm with the user before any write through it. It is a copy, so it goes stale if Replit rotates the credentials.

`.replit` defines the run workflows: data-app on port 24452, api-server on 8080, mockup-sandbox on 8081. `scripts/post-merge.sh` runs `pnpm install --frozen-lockfile && pnpm --filter db push` after merges — schema changes reach deployed databases through `push`, not migrations.

`pnpm-workspace.yaml` sets `minimumReleaseAge: 1440` (1-day quarantine on new npm versions) as supply-chain defense. Do not disable it; add to `minimumReleaseAgeExclude` only for genuinely urgent, trusted packages.

## Operating on live data

This repo backs a **deployed system holding real data** — staff accounts, HSE manpower records with NRIC numbers, contract financials. There is no staging environment and there are no migration files: `drizzle-kit push` applies schema diffs directly, and `scripts/post-merge.sh` runs it automatically after every merge. A column rename or retype is therefore a production data event, not just a code change.

- **Never reset, rotate, or otherwise modify user passwords, and never write to `users` on the deployed system.** Report credential exposures; do not act on them.
- Confirm before running `drizzle-kit push`, any history rewrite (`git filter-repo`), or any force-push.
- `pnpm --filter @workspace/scripts run db:sync` is the guarded alternative: it diffs the Drizzle schema against the live database and runs `push` **only** when every pending change is additive (new tables, new nullable/defaulted columns). Anything that would drop a table or column — which is what a rename or a retype looks like to `drizzle-kit` — is reported and left unapplied for a human. A `Stop` hook in `.claude/settings.json` runs it at the end of each turn, so a new table reaches the database before the feature is tested rather than failing with `relation "..." does not exist`. It never applies a destructive diff, so the confirmation rule above still stands for those.
- Schema *comment* edits are safe and need no push.
- Prefer additive columns over in-place type changes — see the `sectionsV2` comment in `lib/db/src/schema/contracts.ts` for why that precedent exists.

## Architecture

Three artifacts (`artifacts/*`) plus four shared libs (`lib/*`), wired by pnpm `workspace:*` deps and TypeScript project references.

- `artifacts/api-server` — Express 5 API, all routes mounted under `/api`. Bundled by esbuild (`build.mjs`) into a single ESM file in `dist/`, then run with plain `node`. Because it is a bundle, **native-binding dependencies are effectively off-limits** (that is why passwords use Node's built-in `scrypt` rather than bcrypt/argon2). Anything unbundleable must be added to the `external` list in `build.mjs`.
- `artifacts/data-app` — React 19 + Vite + wouter + TanStack Query + shadcn/Radix + Tailwind v4. Calls the API with same-origin relative `/api/...` paths and `credentials: "include"` (no Vite proxy, no configurable API base — Replit's router fronts both).
- `artifacts/mockup-sandbox` — component preview server, not part of the product.
- `lib/db` — Drizzle schema + `db` client + auth primitives. Every table lives in `src/schema/*.ts` and must be re-exported from `src/schema/index.ts` or it won't reach `drizzle-kit push` or consumers.
- `lib/api-spec` / `lib/api-zod` / `lib/api-client-react` — Orval codegen from `openapi.yaml`. `lib/api-zod/src/index.ts` is overwritten by the codegen script (it re-exports only `./generated/api`, to avoid duplicate export conflicts).

  ⚠️ **Do not run `codegen` without resyncing the spec first — it is currently destructive.** The checked-in `generated/` output has drifted *ahead* of `openapi.yaml`: `api.schemas.ts`'s `Contract` has 84 fields, the spec defines 65. Orval runs with `clean: true`, so regenerating today would delete `acv`, `acvTopups`, `sorType`, `runningNumber`, `invoiceStatus`, `invoiceRemark`, `invoiceRevision`, `invoiceRevisionHistory`, `quotationStatus`, `quotationReviewStatus`, `quotationSubmissionStatus`, `quotationRevision`, `quotationRevisionHistory`, `quotationAttention`, `manpowerRows`, `manpowerDetails`, `monthlyManpowerIds`, `otEstimation`, and `subOtForm` — all in active use. `Manpower` has likewise gained `name`, `attachedTo`, `status`, and others that the spec never declared. Until someone backfills `openapi.yaml` from the Drizzle schema, treat `generated/` as hand-maintained source and edit it directly.

### The API surface is only partly codegen'd — know which half you're in

`lib/api-spec/openapi.yaml` covers roughly a dozen endpoints (contracts, dashboard, manpower, sor, proposals). Those get typed react-query hooks via `@workspace/api-client-react`. Everything added since — auth, all HSE modules, manpower self-service, quotations, contacts, workspace, AI assistant — is **not in the spec**; each has a hand-written fetch client in `artifacts/data-app/src/lib/*-api.ts` following the same shape (a local `request<T>()` helper, `credentials: "include"`, typed interfaces mirroring the server). When adding an endpoint, follow whichever convention its neighbours use; don't half-migrate a module.

### HRMS and HSE MS are separate systems now

On 2026-09-17 the HRMS and HSE MS modules (pages, routes, menus, search results, notifications, the public toolbox QR attendance page and Training & Competency) were removed from this app; they run as their own Replit projects (see memory / `replit.md`). **Their tables and data were deliberately kept** — the HRMS and HSEMS projects still need a data export from this database — so never delete the `employees`/`hrms_*`/`hse_*`/HSE register schema files: doing so would also make `drizzle-kit push` propose dropping those tables. HR Administration (Offer Letters, Payroll Summary) stays here; `manpower` still joins `employees` for NRIC/DOB and Support Services claims still read it.

Since 2026-10-30 HRMS's External Manpower Database **is** linked: HRMS pushes it here (and ODOS pulls it) into `hrms_external_manpower`, and on linked `manpower` placements HRMS owns `HRMS_OWNED_MANPOWER_FIELDS` plus phone and HR remark — never name, IC or salary, which the contract side matches and calculates on. See "HRMS External Manpower sync" in `replit.md` before touching `manpower` writes.

### Contracts and SRFs are the same table

`contracts` is self-referencing: `parentContractId === null` means a master contract, non-null means an SRF child of that contract. There is no separate SRF table. Money rollups, dashboards, the Kanban board, and search all derive from this one table plus its children. SRF workflow-stage logic and derived status (`Ongoing`/`Closed`/`Cancelled`) live in `artifacts/data-app/src/lib/srf-stages.ts` and are shared by every page that displays SRF state — change stage rules there, not per-page.

Several fields are **server-derived and read-only in the form** — the server strips or recomputes them on write: Stage 9 `expectedPayment` (from `erpDate + parent.paymentTermDays`), `contracts.mcsHasOt` (from linked timesheet OT hours). Don't add columns for these.

Contract/SRF mutations write an `activity_log` row via the local `logActivity()` helper in `routes/contracts.ts` — new mutating endpoints on that resource should keep doing so.

### Auth and authorization

One account system: **staff** (`users`, `sessions`). Only `approved` users get a session cookie. Sessions are opaque random tokens in the `sessions` table (not JWT), httpOnly cookie.

There is **one** way to get that session: **Lenog SSO** (`routes/ssoAuth.ts`, OpenID Connect client; the portal is a separate app and the identity provider — contract in `docs/sso-portal-integration.md`). Password login, self-registration, self-service and admin password reset, and failed-login IP blocking were all removed; `routes/auth.ts` now only holds logout, `/auth/me`, the shared `setSessionCookie`, and Login Monitoring. The `/login` page is a "Sign in with Lenog" button, deliberately not an auto-redirect (Lenog would silently sign a just-signed-out user back in). The password/reset/blocked-IP columns and tables were left in the schema untouched — dropping them would be a destructive push. SSO links accounts through `sso_identities` and only on a portal-asserted `email_verified: true`; the portal is **Lenog**, and its access grant counts as approval: a Lenog user with no account here gets an approved `user` account, a pending account is approved on sign-in, and both get `moduleAccess = []` (never null, which would mean every module). Rejected accounts stay blocked. SSO sessions are capped at 1 day. It is off until the `SSO_*` env vars are set.

The manpower self-service portal is retired, server side included. The `manpower_*` tables remain as worker data read by timesheets — `manpower_users` is not a login.

**Development preview sign-in** (`routes/devLogin.ts`, `DevSignIn` on the login page): Lenog only redirects to the published site, so the workspace preview offers a passcode form that signs in as the account named by `DEV_LOGIN_EMAIL` when `DEV_LOGIN_CODE` (8+ chars) matches. It is disabled whenever `NODE_ENV=production` — the published app always runs that way and inherits workspace secrets, so that check is what keeps it off the live site; keep it. Wrong codes are rate-limited; it grants nothing beyond that account's own role and modules. Session cookies are `SameSite=Lax`, so open the preview in its own browser tab, not the embedded pane.

`routes/index.ts` is the single authorization boundary: routers registered **above** `router.use(requireAuth)` are public (health, the auth and SSO routers, the Lenog integration API, which authorizes each call with a Lenog-signed JWT instead of a session — `routes/lenogIntegration.ts`, contract in `docs/system-data-connection.md` — and the HRMS External Manpower push, which authorizes each call with an HMAC over its raw body — `routes/hrmsSync.ts`, see `replit.md`), everything below requires an approved staff session. Add new routers on the correct side of that line rather than sprinkling `requireAuth` per-route. Finer-grained gates from `middlewares/auth.ts`: `requireSuperAdmin`, and `requireModule(key)` over `MODULE_KEYS` (only active modules are grantable; persisted retired grants are ignored and omitted from account responses). Note `hasModuleAccess`: `moduleAccess === null` means "never managed by a super admin" and grants **everything** — that null-means-full-access default is deliberate (rollout was non-destructive), so don't "fix" it to deny-by-default.

Frontend guards (`SuperAdminRoute`, `ModuleRoute` in `App.tsx`) mirror the server checks; both sides must be updated together.
`attachUser` runs on every request and also records one Login Monitoring row per user per day, using an in-memory cache so it doesn't hit the DB on every request. The write is fire-and-forget and must never be allowed to fail a request.

### Realtime

`src/realtime.ts` runs socket.io on the same HTTP server. It parses the session cookie manually (socket.io's handshake bypasses Express middleware). It implements **whole-record hard locks**: the first user to open a contract/SRF holds it; everyone else sees read-only with the holder's name. Locks are in-memory by design — a restart clears them, which is correct. Client side: one shared socket for the whole app, per-record rooms (`src/lib/realtime.ts`, `useContractRealtime`).

### Error handling contract

`app.ts` installs a JSON error handler that unwraps Drizzle's `err.cause` so the real Postgres reason (constraint violation, bad type) reaches the client's toast instead of the raw query text. Route handlers may throw; they should not fall through to Express's HTML default. Client fetch helpers expect `{ error: string }` on failure.

## Visual style

The 2026-09 visual refresh (theme tokens in `index.css`, refined shared UI components, frosted header, gradient sidebar) applies app-wide **except the Commercial Summary Dashboard** (`/dashboard` and `/dashboard/srfs/:bucket`), which the user asked to keep exactly as it was. Those pages are wrapped in `<ClassicStyle>` (`lib/style-scope.tsx`): shared components add their refreshed classes only through `useModern(...)`, which returns nothing inside the wrapper, and `.classic-style` in `index.css` restores the original colour/radius tokens and Tailwind's original shadows. Style changes must never change layout (sizes, spacing, wrapping). When adding a refinement to a shared component, add it via `useModern` so the dashboard stays untouched; never add a background gradient to `Button` — it paints over colours pages set on their own buttons.

## Conventions

- Zod is imported as `zod/v4` in schema files; insert schemas come from `drizzle-zod`'s `createInsertSchema`.
- PATCH handlers typically merge `{...existing, ...req.body}` before validating, so partial updates pass full-record validation — preserve that when editing them.
- `strictNullChecks` is on but `noUnusedLocals` and `strictFunctionTypes` are off (`tsconfig.base.json`); `customConditions: ["workspace"]` is what makes `workspace:*` imports resolve to source.
- `replit.md` at the repo root is the product/domain log — business rules, module decisions, and explicitly-deferred work. Read it for "why is this field like that", and update it when a domain rule changes. It lags the code in places (e.g. it still describes the activity log as unauthenticated); the code wins.
