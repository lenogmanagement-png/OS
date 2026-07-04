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

## Database Schema

### `activity_log` table (`lib/db/src/schema/activityLog.ts`)
- `id`, `entityType` (contract | srf), `entityId`, `entityLabel`, `action` (created | updated | deleted), `summary`, `actor`, `createdAt`

### `contracts` table (`lib/db/src/schema/contracts.ts`)
- `id`, `contractNumber`, `contractName`, `clientVendor`
- `contractType`: revenue | cost | internal
- `status`: active | pending | completed | cancelled | on_hold
- `startDate`, `endDate`
- `contractValue`, `budgetAmount`, `actualSpend`, `committedSpend`, `forecastedSpend`
- `currency`, `department`, `projectCode`, `description`, `notes`
- `createdAt`, `updatedAt`

## Notes

- `lib/api-zod/src/index.ts` exports only from `./generated/api` — the codegen script overwrites it post-orval to avoid duplicate export conflicts
- Variance is computed server-side as `budgetAmount - actualSpend`
