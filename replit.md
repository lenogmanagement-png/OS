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
- Individual contract page (`/contracts/:id`) has two data tabs: **Overview** — a Contract Details card (Contract Value, Contract Code, Contract Details, CTR Number, OPU/Plant, Start/End Date; Contract Code and CTR Number both map to `ctrNumber` as there is no separate code field) plus 11 rollup metric cards (Total PO Received, Invoiced, Pending SC, Pending Payment, Payment Received, Cost, Overall Profit Margin, SRF Received/Ongoing/Closed/Cancelled). Money rollups exclude cancelled SRFs; the count cards include them. **Analysis** (`src/components/contract-analysis.tsx`) — 5 filters (location/year/month/job type/SRF status) driving 6 charts (SRF closure donut, SRF-by-job-type, PO vs Invoiced, net transaction, forecast, job-type trend), all computed client-side from the contract's SRF children.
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
- Still to build: Internal Training Planning, the last item on the original seven module list.
- **Open Action Item, BOC, and the inspection cascade built together** (`open_action_items`, `boc_reports` tables; `routes/openActionItems.ts`, `routes/bocReports.ts`; `pages/open-action-items.tsx`, `pages/boc.tsx`). This resolved the open question left after Inspection Schedule shipped: corrective/preventive action fields stay on `inspection_schedule` (not moved), but a failed inspection now **automatically** creates a linked `open_action_items` row (`sourceType = "inspection"`, fields copied in at creation time, not kept in sync afterward). `inspection_schedule` gained `caseStatus`/`caseClosedAt` — null while the result is Pass, `"open"` once a case exists, and only ever flipped to `"closed"` by the Open Action Item close action cascading back, never edited directly from the Inspection Schedule form.
- **BOC** (`boc_reports`) captures exactly the specified intake fields (date, worker name, IC, area, unit, location, time, behaviour, category) and nothing else — no corrective/preventive fields live on BOC itself. Unlike inspections, BOC does **not** auto-export to Open Action Item; a "Create Open Action Item" action is available per BOC record (any behaviour, not restricted to Undesired, since the person did not ask for that restriction), and corrective/preventive action and due dates are entered at that point, not on the BOC form. BOC mirrors `caseStatus`/`caseClosedAt` the same way inspections do, for the same close-cascade consistency.
- **Open Action Item** (`open_action_items`) is the unified agenda: `sourceType` is `"inspection"`, `"boc"`, or `"manual"` (manual entries have no source table at all, created directly in this module). "Agenda" here means the list itself, no meeting date/structure was requested. Closing is always a manual action (`PATCH /hse/open-action-items/:id/close`), never automatic on a due date passing — the person was explicit "someone manually close it," permissions on who can close are left open for now, same as manpower's "anyone, will specify later." Overdue is computed on every read (`withOverdue` in the route), true when status is open and either due date has passed — this flag is not stored, it is always live.
- **Access control** for BOC and Open Action Item, same as every other HSE table so far: `requireOperationOrSuperAdmin` only, no finer-grained permission yet.
- This module has no OpenAPI/Orval codegen entry yet, same deviation as the auth system, `lib/hse-api.ts` is a hand written fetch client. Worth reconciling with the generated `api-client-react` pipeline once the module set stabilizes.

### HSE MS — dashboard and new sub-modules (`routes/hse*.ts`, `pages/hse-*.tsx`)
- The sidebar group is now labelled **HSE MS**. The module key is still `hse` — it is stored in `users.moduleAccess` on real accounts, so renaming the key would revoke access for everyone holding it. Only the labels changed.
- **`hse_locations` and `hse_projects` are the new spine.** The whole dashboard is year × location: manhours, TRCF, UAUC and audit closure are all reported per site, and a TRCF computed against the wrong site's manhours is worse than none. Location was previously free text on each table (`uauc_reports.location` etc.) and `safe_manhours` had no location at all. A nullable `location_id` was added to `safe_manhours`, `uauc_reports`, `incident_register`, `inspection_schedule` and `boc_reports` — **additive**, with the free-text columns left in place so nothing existing breaks and rows can be matched to a site over time. Projects belong to a location, so the project filter only offers projects for the selected site.
- **`contract_id` on `safe_manhours` and `inspection_schedule` is now nullable.** Manhours and inspections belong to a site; HQ, workshop and shared-facility records belong to no contract. Widening to nullable only permits more, so existing contract-scoped rows are unaffected.
- **Risk Register / HIRARC** (`hse_risk_register`). Likelihood and severity are each 1–5; the band is **derived from their product on every read**, never stored — Low <5, Medium 5–9, High 10–19, Critical 20+, matching the source register. Residual scores are optional and banded the same way, so before/after compare on one scale. Risks are **closed, never deleted**; an audit asks for the assessment history and a removed row cannot show a hazard was ever considered.
- **PPE Management** (`hse_ppe_items`, `hse_ppe_receipts`, `hse_ppe_issuance`). **On-hand stock is derived as received minus issued**, never stored. This is not a preference: every item in the source report already satisfies `stock = received − used`, so the totals were a derivation being written down. `months held` on an issuance is likewise computed from the issue date per read. Issuance links to an HRMS employee where known, with `holder_name` alongside because PPE goes to site crew who may not be on the payroll.
- **Training and Competency** (`hse_training_modules`, `hse_training_requirements`) — the 56 modules and the role × module requirement matrix ("C" compulsory, "O" optional; clearing a cell deletes the row, since "not required" is the absence of a requirement rather than a third value). **Per-person status is derived from HRMS training records**, not stored here: a module points at the HRMS course that satisfies it via `course_id`, and each cell resolves to expired / expiring (90 days) / valid / pending / missing from that person's record. A second, HSE-owned training system would disagree with HRMS about whether someone's ticket is current, and the one on the HSE screen is the one nobody would update. Modules with no `course_id` report as `unlinked` rather than being assumed valid — a visible gap is fixable. Compliance counts only compulsory cells, so an extra certificate neither flatters nor penalises it.
- **Incident categories are matched from free text.** `incident_register.incident_type` predates this dashboard and nothing constrains it, so `INCIDENT_CATEGORIES` in `routes/hseDashboard.ts` carries the spellings seen in practice and matches case-insensitively. Anything unmatched lands in "Uncategorised" rather than being dropped.
- **TRCF and health score are null, not zero, when there is nothing to compute them from.** An empty system reporting "0.00 TRCF, health 100 Excellent" invites exactly the wrong conclusion. TRCF is recordable cases (FAC + MTC + LTI) per 200,000 manhours.
- **Reference data is dev-only and must stay that way.** `scripts/src/seed-hse-dev.ts` loads the prototype's figures — real Book1.xlsx manhours mixed with rows that file labels estimates — and has **three independent guards**, any one of which stops it: DATABASE_URL must be localhost, `users` must be empty, and `HSE_SEED_CONFIRM=yes` must be set. It reads the numbers out of `attached_assets/hse_dashboard.jsx` at run time rather than copying them into the repo, so there is one copy and no drift. Run it against a throwaway local Postgres, never the deployed database.
- Not in the OpenAPI/Orval codegen — `lib/hse-ms-api.ts` is a hand-written client, same deviation as the rest.
- Still open: no HSE table carries a project link, so the project filter cannot narrow anything yet (the dashboard says so rather than ignoring it); PPE per-location stock assumes receipts are recorded against a location.

### HRMS Module (`artifacts/api-server/src/routes/employees.ts`, `hrms*.ts`, `pages/hrms-*.tsx`)
- Gated on the grantable `hrms` module key (`requireModule("hrms")` on every router, `ModuleRoute` on the frontend). Unlike HSE there is no department fallback — the grant is the only way in, plus the `moduleAccess == null` default that gives unmanaged accounts everything.
- **`employees` is the canonical person master.** Every other person record in the system (`hse_manpower`, `manpower`, `manpower_users`) gained a **nullable, additive** `employee_id` FK pointing at it. Nullable and additive on purpose: the name/NRIC columns on those tables keep working untouched, unlinked rows behave exactly as before, and nothing had to be migrated. Reads should prefer the joined employee where the link is set and fall back to the local columns where it isn't.
- **Employees are never hard-deleted.** `DELETE /hrms/employees/:id` records an `exitDate` instead. Headcount history, training records and year-on-year charts all depend on the row surviving. `active` is derived per read as `!exitDate`; `age` is derived from `dateOfBirth`. Neither is stored — same rule as HSE's `pimsValidity`.
- **Reference tables**: `hrms_departments` and `hrms_grades`. A grade carries `level` (used for the dashboard's grade mix — 11 grade codes is far past what a reader can hold apart, level is the comparison that carries across departments) and `monthlyBand`, the salary band.
- **Compensation is a separate permission from the module.** Salary bands are visible only to `super_admin` and the `hr_super_admin` role (`canReadCompensation` in `middlewares/auth.ts`). Everyone else — including staff who legitimately hold the `hrms` grant — gets `monthlyBand` nulled on employee reads, nulled on `GET /hrms/grades`, and the dashboard's entire `payroll` block **omitted from the response** (absent, not zeroed: "RM 0" would read as a fact about the department). Writing a band (`POST /hrms/grades`) needs the same permission. Aggregation is not a substitute for the gate — a two-person department's monthly cost over its headcount is one person's band.
- **NRIC deliberately does NOT sit behind that gate.** Cross-module person matching is done on NRIC, so the linking workflow needs it visible to whoever works in the module. This was an explicit decision, not an oversight.
- **`hr_super_admin` is not a scoped-down super admin.** It confers the HRMS module and salary-band visibility, and nothing else — every other module still follows the normal grants. `role` is a plain text column with no DB constraint; `USER_ROLES` in `middlewares/auth.ts` is the only thing defining valid values. Assigned from `/admin/users` (super admin only).
- **Payroll is never per-person.** No individual salary is stored anywhere. Every payroll figure is a sum of grade bands, and the 24-month trend is *reconstructed* from join/exit dates against those bands — so it is only as accurate as those dates. The source prototype's equivalent chart was a hardcoded array labelled "(Mock)".
- **Training** (`hrms_courses`, `hrms_training_sessions`, `hrms_training_records`, `hrms_training_targets`): a competency matrix of employees × courses, sessions with budget/cost, and per-department per-year target hours. Targets are stored **per employee**, so a department's target scales with its headcount. A course may carry an `hseCertificateKey`, which is the bridge to the ten hand-typed certificate-validity columns on `hse_manpower` — `GET /hrms/linking/hse-certificates` reports both side by side for comparison but **does not write to `hse_manpower`**; switching HSE over to training records as the authoritative source is deferred.
- **Cross-module linking proposes, never applies** (`routes/hrmsLinking.ts`). Exact NRIC match scores 100, exact normalised name scores 60 — names are not unique and two staff can share one, so a name match is a suggestion a human confirms, never an auto-apply. `POST /hrms/linking/apply` writes one link at a time, deliberately.
- **Survey** (`hrms_survey_rounds`, `hrms_survey_responses`) reports ENP (net promoter) and ESI (1–5 satisfaction index). **Departments with fewer than 4 responses are suppressed** from the per-department breakdown — a team score built from two or three answers identifies the people who gave it. For the same reason promoter/detractor counts are reported at company level only. Rounds carried over from the previous system hold `recordedNps`/`recordedEsi`/`recordedRespondents` aggregates with no individual responses; the API falls back to those and marks the row `"recorded"` rather than `"computed"`.
- **The dashboard is entirely derived** (`routes/hrmsDashboard.ts`) — one big read-only endpoint, no stored aggregates, so a single employee edit moves every chart that depends on it and no two charts can disagree. Attrition is exits in the last 12 months over *current* active headcount (not average headcount over the period, which would need a headcount series).
- **Presentation**: `components/hrms-ui.tsx` holds the shared report style (condensed uppercase headings, KPI tiles with a coloured top edge, uppercase card titles, tinted table headers), following the `attached_assets/lenog_hrms_dashboard.html` prototype but expressed in theme tokens since that prototype was light-only. KPI accent colours are a **separate set** from the chart palette in `lib/chart-palette.ts` — the chart run is tuned for marks sitting side by side and carries a documented sub-3:1 contrast warning, which is fine behind a legend but not for a number.
- Not in the OpenAPI/Orval codegen — `lib/hrms-api.ts` is a hand-written fetch client, same deviation as auth and HSE.
- **Dashboard filters** (department / employment type / position grade) are applied **server-side** — `GET /hrms/dashboard` takes `departmentId`, `employmentType`, `gradeId`, all optional and combinable. They do not apply uniformly, because the dimensions don't exist everywhere: anything derived from `employees` honours all three; recruitment requests and survey responses carry a department but no employment type or grade, so they honour department only; training sessions and their budgets honour nothing, since a session is scheduled rather than staffed. The endpoint echoes a `filters` block naming the panels it could not filter, and the page prints that list — a filtered KPI row sitting above an unfiltered panel with nothing saying so is how a dashboard gets quietly misread. `employmentType` is whitelisted server-side rather than passed through, since it reaches a WHERE clause.
- Still open: employee photos are stored but not shown on a profile card (the prototype had an Employee Profiles tab of photo cards).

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

### Process Ownership & the notification bell (`routes/processOwnership.ts`, `pages/admin-process-ownership.tsx`)
- Super-admin submodule under Admin listing every key in `MODULE_KEYS`, each assignable to one or more **approved** staff accounts (`process_owners`, unique on `(module_key, user_id)`). A module can have several owners because real processes do; `module_key` is plain text matching `MODULE_KEYS` rather than an enum, and rows for a retired key are ignored on read instead of orphaning an FK.
- **Notifications are derived on every read, never stored.** `GET /notifications` runs a probe per module the caller owns (super admins get every module). Same reasoning as `pimsValidity` and open-action-item `overdue`: a stored notification goes stale the moment someone fixes the record behind it, and keeping it fresh would need a scheduler this deployment doesn't have. There is nothing to mark read — an item disappears when the condition clears.
- Probes that exist: **HSE** (expired PIMS validity, expiring within 30 days, records missing one of the five base certificates), **System** (staff registrations awaiting approval, password-reset requests waiting on a super admin), **HR Administration** (leave and OT cancellation requests), **HRMS** (training records expired or expiring within 30 days).
- **`contract_management` deliberately has no probe.** The obvious columns are dead on live data — `quotation_review_status` is "Pending" on 942 of 943 rows, `quotation_submission_status` on all 943, `invoice_status` is "Draft" on all 943; those workflow fields shipped after the records and were never backfilled. A probe over them would raise "935 quotations awaiting review" on day one and train people to ignore the bell. The real state lives in `payment_status` and in `srf-stages.ts` (computed client-side from field presence); wiring a probe to either needs a business rule, not a guess.
- An item whose fix lives on a super-admin-only page carries `superAdminOnly`; for a non-super-admin owner the server returns `href: null` and the bell renders it unlinked with "needs a super admin" rather than a link they'd bounce off.

### HSE manpower archiving
- `hse_manpower.archived_at` (nullable, additive) replaces deletion in the UI. Archiving is a reversible hide — the certificate history survives for audit — and `GET /hse/manpower` returns the **active** roster unless asked otherwise (`?archived=1`, or `all`). `archivedAt` is omitted from `insertHseManpowerSchema` and written only by `POST /hse/manpower/:id/{archive,unarchive}`, so a create or update body can never flip a record off the roster as a side effect. The DELETE endpoint still exists but is no longer reachable from the UI.

### Signature Depository (retired)
- Folded into Account Profiles. It listed the same approved accounts that page already lists, only to answer "does this person have a signature"; upload/replace/remove now sit in that table's Signature column. The `/api/admin/signatures` endpoints are unchanged, `GET /account-profiles` now also returns the signature row's `id` so the table can delete by it, and `/admin/signatures` redirects to `/admin/account-profiles` so old links don't 404.

## Notes

- **Pending SC vs Pending Payment.** Both split on `scSubmissionDate`, never on `scStatus`: no SC date = Pending SC, an SC date without `paymentStatus === "Received Payment"` = Pending Payment. The two buckets are mutually exclusive and together cover every non-cancelled SRF whose money has not been received. `scStatus` is only auto-derived from the date when an SRF is saved through the form, so imported and older rows carry a real SC date with a null or stale `scStatus` — anything keying off `scStatus` over-reports pending SC. Applied in `contract-workspace.tsx` (contract Overview), `routes/dashboard.ts` (global dashboard KPIs + SC donut), `contract-analysis.tsx` and `contract-analysis-dashboard.tsx`.
- **`paymentStatus` has exactly two values: `"Sent for Payment"` and `"Received Payment"`.** The DB column comment (`Paid | Processing | Payment | Pending`) is stale and describes values nothing writes. Several counters were comparing against those dead values and silently reading 0 forever. "Processing Payment" is not a status — it means SC date present with no `paymentStatus` yet.
- `lib/api-zod/src/index.ts` exports only from `./generated/api` — the codegen script overwrites it post-orval to avoid duplicate export conflicts
- Variance is computed server-side as `budgetAmount - actualSpend`
