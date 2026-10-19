# LENOG CAPA read only integration handover

For the LENOG Management System backend team. OPS remains the authoritative CAPA
store. Start with `capa-read-api.md`, copied unchanged from the Phase 2.1 contract.

The API is implemented but disabled by default and hard-disabled outside development.
External per-user authentication is not implemented. Importing this package into
another Replit does not enable a connection or make OPS accept its users/tokens.

## Contents

| File | Purpose |
|---|---|
| `capa-read-api.md` | Primary contract with all fields, filters, limits, availability and errors |
| `openapi.json` | OpenAPI 3.1 description of implemented read endpoints with current cookie authentication |
| `schemas/capa-api.schema.json` | Complete record, action, query, capability, response and error schemas |
| `types/capa-api.d.ts` | TypeScript types only; no executable client or authentication code |
| `field-dictionary.csv` | All 37 report fields with type and nullability |
| `authentication-design.md` | Existing OPS permissions and proposed user-bound delegated access |
| `backend-configuration.md` | Proposed backend configuration and implementation requirements |
| `config/management-backend.example.json` | Disabled planning template with no credentials or real destinations |
| `prerequisites-and-acceptance.md` | Remaining gates, ownership roles and acceptance criteria |
| `examples/` | Synthetic responses, requests, errors and queries; no live CAPA data |
| `test-evidence.md` | Prior 25-test result and boundaries |
| `provenance.json` | Source hashes and evidence boundaries |
| `verify-package.py` | Offline integrity and reference checker; no network access |
| `MANIFEST.sha256` | SHA-256 of every payload file except the manifest itself |
| `PACKAGE-VALIDATION.json` | Packaging checks, separate from API test evidence |

## Extraction in the separate Replit

Extract into a new private directory outside public assets. Do not overwrite
application files. From the extracted directory run:

```sh
python3 verify-package.py
```

This verifies checksums, JSON syntax, bundled references and disabled configuration.
It starts no server and calls no API. This is a handover, not an installer,
database export, migration, credential bundle or deployment.

## Implemented endpoint inventory

| Method | Endpoint | Use |
|---|---|---|
| GET and HEAD | `/api/integrations/capa/v1/reports` | Bounded list with search and filters |
| GET and HEAD | `/api/integrations/capa/v1/reports/{id}` | Existing OPS primary key lookup |
| GET and implicit HEAD | `/api/oebt/capa` | Legacy unpaginated OPS list, reference only |

The legacy list is not gated by the new development flag and does not implement
query-based filtering or pagination. Do not use it as an availability/auth bypass
or expose it to proposed external credentials. Current ordinary OPS sessions can
carry existing write permissions elsewhere; they are not safe external read-only
credentials to distribute to Management System.

Existing OPS POST `/api/oebt/capa`, PATCH `/api/oebt/capa/{id}` and DELETE
`/api/oebt/capa/{id}` remain OPS-only and outside this read-only handover.
There are no integration approval/upload/attachment/history endpoints. The new
namespace permits only GET/HEAD and cannot fall through to existing mutations.

## Unchanged boundaries

No passwords, cookie values, tokens, client secrets, database credentials, real
CAPA rows or attachment files are included. No existing OPS, Management System or
HSE source, records, permissions, authentication, database connections or workflows
were modified while preparing this handover. Nothing was enabled or published.
