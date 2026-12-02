# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Applications

### Operation Department Operating System (`artifacts/data-app`)
- Lenog Operation Department operating system for contract & SRF management (branded with Lenog logo)
- Dashboard with KPI cards and charts
- Contract Record: master contracts, each with many SRF (Service Request Form) child records
- SRF records move through a 10-stage workflow (see `src/lib/srf-stages.ts` — shared stage logic). Stages 1–9 are required and drive completion (`REQUIRED_STAGES`); an SRF is "done" once Stage 9 (Payment) is complete. Stage 10 (Remark & Priority) is optional (`TOTAL_STAGES` includes it) and never blocks completion or progress.
- SRF lifecycle status is derived by `srfStatus(r)` in `src/lib/srf-stages.ts`: "Cancelled" (when `contracts.cancelled` is true) wins; otherwise "Closed" if fully complete, else "Ongoing". Cancelling is a soft flag toggled from the SRF editor header (Cancel/Reactivate) via a partial `{ cancelled }` PATCH, so incomplete SRFs can still be cancelled without passing full-form validation.
- Individual contract page (`/contracts/:id`) has two data tabs: **Overview** — a Contract Details card (Contract Value, Contract Code, Contract Details, CTR Number, OPU/Plant, Start/End Date; Contract Code and CTR Number both map to `ctrNumber` as there is no separate code field) plus 10 rollup metric cards (Total PO Received, Invoiced, Pending SC, Payment Received, Cost, Overall Profit Margin, SRF Received/Ongoing/Closed/Cancelled). Money rollups exclude cancelled SRFs; the count cards include them. **Analysis** (`src/components/contract-analysis.tsx`) — 5 filters (location/year/month/job type/SRF status) driving 6 charts (SRF closure donut, SRF-by-job-type, PO vs Invoiced, net transaction, forecast, job-type trend), all computed client-side from the contract's SRF children.
- Parent contracts carry a payment-term dropdown (30/45/60/90 days); on child SRF PATCH the server derives Stage 9 `expectedPayment = erpDate + parent.paymentTermDays` (read-only in the form). Changing a parent's term only re-derives a child on that child's next PATCH.
- `contracts.mcsHasOt` is server-derived from the linked MCS/timesheet OT hours; it drives the Stage 7 OT-form requirement and is read-only in the form (stripped from create/update bodies).
- Global search (Cmd/Ctrl+K command palette) across contracts and SRFs
- Workflow Board (`/board`): Kanban of all SRFs grouped by current workflow stage
- Digital Workflow (`/workflow`): interactive map of the Contract → SRF → 8-stage hierarchy
- Activity Log (`/activity`): running history of all contract/SRF create/update/delete events
- Routes: `/` (dashboard), `/contracts`, `/contracts/new`, `/contracts/:id`, `/contracts/:id/edit`, `/board`, `/workflow`, `/activity`, `/timesheet-mcs`

### API Server (`artifacts/api-server`)
- Express 5 backend serving all API routes at `/api`
- Routes: `/api/contracts` (CRUD), `/api/contracts/srfs` (all SRF children), `/api/search?q=`, `/api/activity?limit=`, `/api/dashboard/summary`, `/api/dashboard/by-status`, `/api/dashboard/by-type`, `/api/dashboard/variance-trend`, `/api/dashboard/top-contracts`
- Contract/SRF create/update/delete write entries to the `activity_log` table (actor is null/"System" — no auth)

### Uploaded files (`artifacts/api-server/src/lib/upload-store.ts`)
- The deployment is Autoscale, whose disk is wiped on every publish, so uploads (contract attachments, signatures, Manpower leave/timesheet/OT attachments) are stored in Replit Object Storage under `uploads/<area>/<filename>`. Multer still writes to the old local folders first; the file is copied to the bucket and the local copy removed before the DB row is saved.
- Downloads read the bucket first, then fall back to the old local folder for files saved before the switch. A file in neither place returns 404 with a "please upload it again" message.
- `UPLOADS_STORAGE` env var: unset = in production (`NODE_ENV=production`) the bucket is required and an upload fails rather than landing on the wiped disk; in development the bucket is used if one exists, else local disk with a warning, re-checked every minute. `object` = always require the bucket; `local` = never use it.
- `pnpm --filter @workspace/api-server run storage:check` verifies the bucket from the Replit Shell; `storage:migrate` copies files still on local disk into the bucket (safe to rerun).

### Authentication (`artifacts/api-server/src/routes/auth.ts`, `adminUsers.ts`)
- Self-service registration (`POST /api/auth/register`): collects first/last name, `companyType` (lenog | other), `department` (lenog only — Operation/Finance/Project/Sales/Technical) or `companyName` (other only), email, phone, and a self-chosen password. Always created with `status = "pending"`, no session issued.
- Login (`POST /api/auth/login`): verifies credentials first with a generic "Invalid email or password" (never reveals whether the email exists). Once credentials are valid, reveals the account's own status — `pending` and `rejected` return a status string with no session/cookie; only `status = "approved"` creates a session and sets the cookie.
- Sessions are opaque random tokens stored in the `sessions` table (not JWT), set as an httpOnly cookie, 7-day expiry. `attachUser` middleware (`middlewares/auth.ts`) resolves the cookie to `req.user` on every request; `requireAuth` gates on `status = "approved"`, `requireSuperAdmin` additionally gates on `role = "super_admin"`.
- All API routes except `/api/health` and `/api/auth/*` require an approved session (enforced centrally in `routes/index.ts`, not per-route).
- Admin approval UI at `/admin/users` (super admin only, hidden from the nav for everyone else): cards per user, expandable for full details, Approve/Reject actions for pending requests. Backed by `GET/PATCH /api/admin/users`.
- First super admin is bootstrapped via `pnpm --filter @workspace/scripts run seed:admin` (`scripts/src/seed-super-admin.ts`) — there is no in-app path to create the first super admin, by design.
- Passwords hashed with Node's built-in `scrypt` (`lib/db/src/auth/password.ts`) — no bcrypt/argon2 dependency was added, to avoid native bindings in the `linux-x64`-only esbuild bundle.
- Not yet built: password reset/forgot-password flow, email notifications on approval/rejection, promoting a user to super admin, per-role data scoping (every approved user currently has identical access regardless of department or client/manpower affiliation).

### Manpower portal (removed December 2026)
- The separate Manpower Supply login (`/manpower/*`: worker timesheet, leave and OT self-service), the HR Administration "Contract Manpower Management" pages (Manpower Accounts, Leave/OT Cancellations, record review and verification) and the MCS "Add from Verified Timesheet" import were removed at the owner's request. `/login` now goes straight to the staff sign-in.
- The database tables (`manpower_users`, `manpower_sessions`, `manpower_timesheet_*`, `manpower_leave_*`, `manpower_overtime_*`) and their schema files in `lib/db` were deliberately kept, so existing records are preserved and `drizzle push` proposes no drops. Old attachment files stay in Object Storage under `uploads/{leave,timesheet,overtime}/`.
- Unrelated and still in use: the staff-side Manpower database (`manpower`, `srfManpower`, planner, utilisation) and HSE Manpower Plant Entry Monitoring.

### HSE Module (`artifacts/api-server/src/routes/hseManpower.ts`, `pages/hse-manpower.tsx`)
- HSE is a sub department of Operation, not a registration option of its own. Access is gated on `role = super_admin` or `companyType = lenog` and `department = Operation`, enforced both server side (`requireOperationOrSuperAdmin` in `middlewares/auth.ts`) and in the nav/route guard on the frontend (`OperationRoute` in `App.tsx`).
- First sub module built: **Manpower Plant Entry Monitoring** (`hse_manpower` table). Deliberately not linked to the existing `manpower`/`srfManpower`/`contracts` tables, `contractAttachedTo` is a free text field, not a foreign key, per an explicit decision to keep this registry independent of Operation's contract data.
- `specification` (`plant_entry` | `wah` | `confined_space` | `all`) determines which of the five independent certificate validity dates are required: `all` requires Work Leader, Receiving Authority, Confined Space, WAH, and SHOC; `wah` requires only WAH; `confined_space` requires only Confined Space; `plant_entry` requires none of them.
- **PIMS validity is never stored.** It is computed on every read as the earliest of `ogspValidity`, `cidbValidity`, `medicalValidity`, `eVettingValidity`, `safetyBriefingValidity` (see `withPimsValidity` in the route file, mirrored by `getExpiryStatus`/PIMS logic in `lib/hse-api.ts` on the frontend). If any of those five is missing, PIMS validity returns `null` rather than a wrong/partial date.
- Work Leader, Receiving Authority, Confined Space, WAH, and SHOC validity dates are independent of PIMS and of each other, each only tracks whether that one specific certificate is still usable.
- Still to build: Internal Training Planning, the last item on the original seven module list.
- **Open Action Item, BOC, and the inspection cascade built together** (`open_action_items`, `boc_reports` tables; `routes/openActionItems.ts`, `routes/bocReports.ts`; `pages/open-action-items.tsx`, `pages/boc.tsx`). This resolved the open question left after Inspection Schedule shipped: corrective/preventive action fields stay on `inspection_schedule` (not moved), but a failed inspection now **automatically** creates a linked `open_action_items` row (`sourceType = "inspection"`, fields copied in at creation time, not kept in sync afterward). `inspection_schedule` gained `caseStatus`/`caseClosedAt` — null while the result is Pass, `"open"` once a case exists, and only ever flipped to `"closed"` by the Open Action Item close action cascading back, never edited directly from the Inspection Schedule form.
- **BOC** (`boc_reports`) captures exactly the specified intake fields (date, worker name, IC, area, unit, location, time, behaviour, category) and nothing else — no corrective/preventive fields live on BOC itself. Unlike inspections, BOC does **not** auto-export to Open Action Item; a "Create Open Action Item" action is available per BOC record (any behaviour, not restricted to Undesired, since the person did not ask for that restriction), and corrective/preventive action and due dates are entered at that point, not on the BOC form. BOC mirrors `caseStatus`/`caseClosedAt` the same way inspections do, for the same close-cascade consistency.
- **Open Action Item** (`open_action_items`) is the unified agenda: `sourceType` is `"inspection"`, `"boc"`, or `"manual"` (manual entries have no source table at all, created directly in this module). "Agenda" here means the list itself, no meeting date/structure was requested. Closing is always a manual action (`PATCH /hse/open-action-items/:id/close`), never automatic on a due date passing — the person was explicit "someone manually close it," permissions on who can close are left open for now, same as manpower's "anyone, will specify later." Overdue is computed on every read (`withOverdue` in the route), true when status is open and either due date has passed — this flag is not stored, it is always live.
- **Access control** for BOC and Open Action Item, same as every other HSE table so far: `requireOperationOrSuperAdmin` only, no finer-grained permission yet.
- This module has no OpenAPI/Orval codegen entry yet, same deviation as the auth system, `lib/hse-api.ts` is a hand written fetch client. Worth reconciling with the generated `api-client-react` pipeline once the module set stabilizes.

## Database Schema

### `activity_log` table (`lib/db/src/schema/activityLog.ts`)
- `id`, `entityType` (contract | srf), `entityId`, `entityLabel`, `action` (created | updated | deleted), `summary`, `actor`, `createdAt`

### `contracts` table (`lib/db/src/schema/contracts.ts`)
- `id`, `contractNumber`, `contractName`, `clientVendor`
- `contractType`: revenue | cost | internal
- `status`: active | pending | completed | cancelled | on_hold
- `cancelled`: boolean (default false) — soft-cancel flag for SRF child records; drives `srfStatus` = "Cancelled" and excludes the SRF from Overview money rollups
- `startDate`, `endDate`
- `contractValue`, `budgetAmount`, `actualSpend`, `committedSpend`, `forecastedSpend`
- `currency`, `department`, `projectCode`, `description`, `notes`
- `createdAt`, `updatedAt`

## Notes

- `lib/api-zod/src/index.ts` exports only from `./generated/api` — the codegen script overwrites it post-orval to avoid duplicate export conflicts
- Variance is computed server-side as `budgetAmount - actualSpend`
