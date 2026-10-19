# Phase 2.1 test evidence

The completed implementation run reported **25 passing tests** and a passing API
TypeScript typecheck, confirmed in the handover request. Packaging does not rerun
or extend live API integration coverage.

| Command | Prior result | Coverage |
|---|---|---|
| pnpm --filter @workspace/api-server test:capa-read | 10 passed | Real PostgreSQL fixtures and cookie/session resolution; availability; live permissions/revocation; list/detail/filter/search/page validation; unchanged IDs/data; blocked writes/origins; generic errors; original OPS CRUD regression |
| pnpm --filter @workspace/api-server test:access-control | 7 passed | Existing account/module/role policy and API boundaries |
| pnpm --filter @workspace/api-server test:operation-report | 8 passed | Existing protected report and rendering regression |
| pnpm --filter @workspace/api-server typecheck | Passed | API TypeScript checks |

CAPA tests used a disposable socket-only PostgreSQL cluster and synthetic records
and identities. Existing mutation regression tests ran only on those fixtures.
No production CAPA data or test session values are included here.

These results do not verify provider token exchange, deployed issuer/audience/client
details, delegated token acceptance, cross-system integration, production data,
attachment relationships, approval progress or historical audit completeness.

Package validation is separate: source field/capability parity, JSON/OpenAPI
validation, synthetic examples, exclusion of credential patterns, ZIP extraction
and per-file hashes. See PACKAGE-VALIDATION.json and verify-package.py.
