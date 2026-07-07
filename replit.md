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

### Authentication (`artifacts/api-server/src/routes/auth.ts`, `adminUsers.ts`)
- Self-service registration (`POST /api/auth/register`): collects first/last name, `companyType` (lenog | other), `department` (lenog only — Operation/Finance/Project/Sales/Technical) or `companyName` (other only), email, phone, and a self-chosen password. Always created with `status = "pending"`, no session issued.
- Login (`POST /api/auth/login`): verifies credentials first with a generic "Invalid email or password" (never reveals whether the email exists). Once credentials are valid, reveals the account's own status — `pending` and `rejected` return a status string with no session/cookie; only `status = "approved"` creates a session and sets the cookie.
- Sessions are opaque random tokens stored in the `sessions` table (not JWT), set as an httpOnly cookie, 7-day expiry. `attachUser` middleware (`middlewares/auth.ts`) resolves the cookie to `req.user` on every request; `requireAuth` gates on `status = "approved"`, `requireSuperAdmin` additionally gates on `role = "super_admin"`.
- All API routes except `/api/health` and `/api/auth/*` require an approved session (enforced centrally in `routes/index.ts`, not per-route).
- Admin approval UI at `/admin/users` (super admin only, hidden from the nav for everyone else): cards per user, expandable for full details, Approve/Reject actions for pending requests. Backed by `GET/PATCH /api/admin/users`.
- First super admin is bootstrapped via `pnpm --filter @workspace/scripts run seed:admin` (`scripts/src/seed-super-admin.ts`) — there is no in-app path to create the first super admin, by design.
- Passwords hashed with Node's built-in `scrypt` (`lib/db/src/auth/password.ts`) — no bcrypt/argon2 dependency was added, to avoid native bindings in the `linux-x64`-only esbuild bundle.
- Not yet built: password reset/forgot-password flow, email notifications on approval/rejection, promoting a user to super admin, per-role data scoping (every approved user currently has identical access regardless of department or client/manpower affiliation).

### HSE Module (`artifacts/api-server/src/routes/hseManpower.ts`, `pages/hse-manpower.tsx`)
- HSE is a sub department of Operation, not a registration option of its own. Access is gated on `role = super_admin` or `companyType = lenog` and `department = Operation`, enforced both server side (`requireOperationOrSuperAdmin` in `middlewares/auth.ts`) and in the nav/route guard on the frontend (`OperationRoute` in `App.tsx`).
- First sub module built: **Manpower Plant Entry Monitoring** (`hse_manpower` table). Deliberately not linked to the existing `manpower`/`srfManpower`/`contracts` tables, `contractAttachedTo` is a free text field, not a foreign key, per an explicit decision to keep this registry independent of Operation's contract data.
- `specification` (`plant_entry` | `wah` | `confined_space` | `all`) determines which of the five independent certificate validity dates are required: `all` requires Work Leader, Receiving Authority, Confined Space, WAH, and SHOC; `wah` requires only WAH; `confined_space` requires only Confined Space; `plant_entry` requires none of them.
- **PIMS validity is never stored.** It is computed on every read as the earliest of `ogspValidity`, `cidbValidity`, `medicalValidity`, `eVettingValidity`, `safetyBriefingValidity` (see `withPimsValidity` in the route file, mirrored by `getExpiryStatus`/PIMS logic in `lib/hse-api.ts` on the frontend). If any of those five is missing, PIMS validity returns `null` rather than a wrong/partial date.
- Work Leader, Receiving Authority, Confined Space, WAH, and SHOC validity dates are independent of PIMS and of each other, each only tracks whether that one specific certificate is still usable.
- Still to build, in the order given: Open Action Item agenda including Balance of Consequences (tracked as open/closed status only, not a merit/demerit points ledger, since points scales are client defined and not something this system needs to calculate), Internal Training Planning.
- BOC (Balance of Consequence) is a client issued CAPA for HSE non compliance on site — this system only needs to record the submission and whether it has been resolved, not compute or store points.
- **UAUC Submission Record built** (`uauc_reports` table, `routes/uauc.ts`, `pages/uauc.tsx`). Fields: observation date, company, reporter, activity during observation, location, observation, stop work (yes/no), corrective action (immediate), status (open/closed), date report closed. Transcribed from physical forms by any user with HSE module access, not restricted to whoever originally observed the incident. No relational link to the HSE manpower registry — company and reporter are free text. Editing is permitted and closing a report is a status update (sets `dateReportClosed`), there is deliberately no delete route, since this is meant to function as a documentation trail.
- **Safe Manhours built** (`safe_manhours` table, `routes/safeManhours.ts`, `pages/hse-safe-manhours.tsx`). One row per `contractId` + year + month, upserted, not append only — re-saving a month edits the figure in place, no history is kept, per an explicit "no logging needed" decision. Unlike every other HSE table, this one references the real `contracts` table by id rather than duplicating contract identity, since the whole point is tracking real, active contracts. A contract counts as active when `cancelled = false` and its `contractEndDate` has not passed (see `isContractActive` in `lib/safe-manhours-api.ts`) — this is a simplified definition of active compared to the fuller "Ongoing/Closed derived from stage completion" logic that exists elsewhere in the codebase for SRFs, worth reconciling later if the two definitions ever need to agree. Grid UI is a spreadsheet style month by month matrix per contract for a selected year, not a literal timeline bar chart, expired contracts remain visible but their cells are not editable. Summary cards: total manhour over a user selected date range, total active contracts, total distinct active sites (`plant` field). Access control still sits at the module level only (`requireOperationOrSuperAdmin`) — the answer "anyone, will specify later" means this entry permission is intentionally left open for now, not yet narrowed to an HR admin specific role.
- **HSE Weekly Activity Schedule built** (`hse_weekly_activities` table, `routes/hseWeeklyActivities.ts`, `pages/hse-weekly-activity.tsx`). Company wide, free text activity per exact date, no recurrence, no relationship to Inspection Schedule (kept as two genuinely separate modules on purpose). Grid tab is a read only month calendar for visual planning; List tab is where entries actually get added, edited, and deleted. Full CRUD including delete, unlike UAUC, since this is a planning tool with no documentation retention requirement stated for it.
- **Inspection Schedule built** (`inspection_schedule` table, `routes/inspectionSchedule.ts`, `pages/inspection-schedule.tsx`). Planned inspections of work activity on a real, ongoing `contractId` — explicitly distinct from UAUC's unplanned random events. Carries finding, `result` (pass/fail), and on fail, corrective action, corrective action due date, preventive action, and preventive action due date, all required together when result is Fail. No delete route, same documentation reasoning as UAUC, this carries compliance findings. **Open design question, not yet resolved:** the person confirmed a failed inspection's corrective/preventive action should ultimately live inside Open Action Item, the next module in the build order, but also asked for those same fields on the inspection record itself. Current implementation keeps them on the inspection record as specified; when Open Action Item is built, the plan is for a failed inspection to become the *source* of an Open Action Item entry (referencing the inspection, not duplicating its fields into a second free standing record) rather than fields living in both places independently. Confirm this before Open Action Item ships, restructuring after both tables exist is materially more expensive than deciding now.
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
