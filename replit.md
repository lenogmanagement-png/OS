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

### CFS Operating System (`artifacts/data-app`)
- Contract Financial Summary operating system
- Dashboard with KPI cards, charts (Variance Trend, Budget vs Actual by Status, Contract Type distribution)
- Contracts list with search/filter and sortable data table
- Contract form (create + edit) with all financial fields
- Routes: `/` (dashboard), `/contracts`, `/contracts/new`, `/contracts/:id`

### API Server (`artifacts/api-server`)
- Express 5 backend serving all API routes at `/api`
- Routes: `/api/contracts` (CRUD), `/api/dashboard/summary`, `/api/dashboard/by-status`, `/api/dashboard/by-type`, `/api/dashboard/variance-trend`, `/api/dashboard/top-contracts`

## Database Schema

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
