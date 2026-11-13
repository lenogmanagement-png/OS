# OEBT #57 — development implementation and verification

## Outcome and scope

Manual “Our Ref” entry is implemented during creation for Fixed Manpower
(`fixed_sor`) and Support Service Manpower (`support_service_sor`). Blank input
uses the existing internal ECS allocation. The saved override is used by the
register, editing form, existing printable document component, and existing
PDF/download filename path.

**Saved reference editing remains blocked.** The schema, API, and print path
provide no stored draft state, issuance event, or other reliable evidence that a
saved letter is unissued. Existing code treats saved letters as issued and
intentionally excludes reference parts from PATCH. This also applies to newly
saved letters. No eligible saved records were identified. We have retained that
restriction as authorized in approval section 4, rather than inventing a
lifecycle or weakening issued-document controls. Other existing editable fields
continue to save normally without replacing references.

No Independent Contractor template, employment template wording, authentication,
permission policy, environment file, integration, or deployment configuration was
modified. No existing application database was connected to or migrated. No
production records or existing PDF files were accessed or changed. No deployment
or publication was performed.

## Root cause

1. POST ignores client reference parts and allocates series/year/running number.
2. PATCH excludes those parts because they identify issued documents.
3. The form had no manual reference input, and display/printing always formatted
   the internal reference parts.
4. Internal numbering is `MAX(running_number) + 1` per series and year; writing
   a manual number into those fields would alter subsequent allocations.

## Implementation

- Added nullable `hr_offer_letters.manual_our_ref` with a unique constraint.
  NULL means use the immutable existing reference parts. Existing records are
  not backfilled or updated.
- Kept the allocator expression and series/year scope unchanged. Every new
  letter still receives its ordinary internal allocation, including letters
  with a separate manual display reference.
- Validated manual values against the existing canonical form
  `LENOG/HR-OL-ECS/YYYY-NNN` (positive number padded to at least three digits;
  four or more digits continue to work). Whitespace is trimmed; blank becomes
  NULL. Invalid values return HTTP 400; duplicates return HTTP 409.
- Checked duplicates across BOTH employment categories, including references
  already reserved by their immutable internal identifiers. ECS creation uses
  a transaction-scoped advisory lock to serialize allocation and these checks;
  the unique constraints remain database backstops. Contractor allocation does
  not use the new ECS transaction path.
- Manual values cannot be set for Independent Contractor contracts. Their
  formatter explicitly ignores overrides. Their controlled template is unchanged: its Our Ref and Date lines remain blank for manual completion on the printed contract; FRE remains the register/internal identifier and download filename reference.
- Prepopulated saved values in the existing form. Saved reference fields are
  read-only, with an explanation; new forms explain blank fallback and the lock
  after saving. Save/Create is the only write action; Cancel sends no request.
- Reused `canWriteModule(user, "hr_administration")` on the frontend and the
  existing `requireModule("hr_administration")` backend guard. No roles or grants
  changed. Actual identifiers include `super_admin`, `hr_super_admin`, and
  `user`; there is no separate `admin` role. `hr_super_admin` requires the HR
  administration module grant under the existing policy. Approved `super_admin`
  retains its existing access. View-only, ungranted, pending and unauthenticated
  identities are denied.

## Files changed

1. `lib/db/src/schema/hrOfferLetters.ts` — nullable field and unique constraint.
2. `lib/db/migrations/0057_offer_letter_manual_reference.sql.template` — reviewed
   additive SQL proposal; no automatic migration hook. The `.template` suffix
   keeps the migration proposal reviewable without changing the repository's
   global SQL-dump ignore rule.
3. `artifacts/api-server/src/lib/offerLetterReference.ts` — validation and conflict
   errors.
4. `artifacts/api-server/src/routes/hrOfferLetters.ts` — read/write integration,
   conflict checks and preservation of saved-reference locks.
5. `artifacts/data-app/src/lib/offer-letter-api.ts` — optional field and scoped
   reference display override.
6. `artifacts/data-app/src/pages/offer-letters.tsx` — field, validation, permission
   checks and existing Save/Cancel integration.
7. `artifacts/api-server/test/offer-reference-fixture.ts` — isolated pre-migration
   fixtures and real middleware/API harness.
8. `artifacts/api-server/test-offer-references.mjs` — disposable PostgreSQL and
   Chromium functional/integration/PDF verification.
9. `docs/oebt-57/verification.md` — this report and migration/rollback plan.

## Migration and rollback plan — separate approval required for production

The migration adds only a nullable text column and a unique constraint. It
preserves every old column, relationship, reference part, and record. Old code
can continue using the additive schema; new code requires the migration first.

The integration runner applied this exact SQL only to a brand-new temporary
PostgreSQL cluster with a private Unix socket and no TCP listener. Its bundled
DB client points directly to that socket. Application database credentials are
not inherited by child processes. It compares a pre-migration issued fixture
before/after, then removes its own disposable resources. It never runs
`drizzle-kit push`, resets an existing database, or connects to a live database.

Before any separately approved production migration:

1. Review this SQL and the saved-reference/future-collision limitations with HR.
2. Confirm the exact target and approval; use an approved backup and maintenance
   procedure. Check that the new column/constraint do not already exist. Do not
   use a broad schema push.
3. Apply the reviewed additive SQL transaction before deploying this code. The
   ALTER TABLE needs a table lock; schedule it appropriately for the register.
4. Verify existing references are unchanged and new column values are NULL;
   perform approved acceptance checks before enabling use.

Rollback:

- A failed migration transaction rolls back its additive DDL automatically.
- Before any manual references have been saved, reverting application code while
  retaining the unused nullable column/constraint preserves existing behavior.
- After manual references have been saved or printed, do NOT revert to a renderer
  that ignores them, clear the values, regenerate issued documents, or drop the
  column. Stop new creation if necessary and retain a renderer that understands
  saved manual references; any correction/rollback then needs a separately
  approved preservation and reissuance plan.
- No destructive down migration is supplied or executed. Removing the column or
  constraint requires separate approval and confirmation that no reference
  history will be lost.

## Outstanding limitations

1. No saved letters can be reliably classified as editable drafts. Reference
   updates after saving remain blocked until a separately approved lifecycle or
   issuance-evidence mechanism exists. No status has been added.
2. A manual value can reserve a future internal number. If the unchanged
   allocator later reaches it, creation returns a specific HTTP 409 and rolls
   back rather than skipping a number or issuing conflicting references.
   Selecting another manual value on that later creation cannot resolve the
   internal collision; an approved HR correction process is needed. No such
   process is introduced here. This behavior is covered by an isolated test.
3. No migration was applied to the workspace's pre-existing database connection;
   its isolation was not established. Persistent-environment UAT requires an
   approved isolated database and this migration. Production remains unapproved.
4. Full browser regression of every other ODOS module and inspection of actual
   historical production PDF files were not performed. A pre-existing offer
   fixture, unchanged template sources, an unrelated-table sentinel, contractor
   behavior, and the existing authorization suite provide bounded regression
   coverage.

## Verification

| Verification area | Result | Evidence / bounds |
|---|---|---|
| Fixed Manpower manual entry | PASS | Actual Chromium form creates through the real API into private PostgreSQL |
| Support Service manual entry | PASS | Same end-to-end flow for Support Service |
| Reference editing before saving | PASS | Normal text input used during creation |
| Reference editing after saving | BLOCKED | No reliable eligibility evidence; read-only UI and HTTP 403 preserve locks |
| Save and database persistence | PASS | PostgreSQL read-back and full browser refresh for both categories |
| Automatic reference fallback | PASS | Fixed/Support API checks and Support browser creation with blank reference |
| Manual reference not overwritten | PASS | Refresh, other-field PATCH and client-supplied allocation-part rejection |
| Duplicate / invalid validation | PASS | Manual/manual, manual/internal, cross-category race, invalid input, future collision rollback, UI feedback |
| Cancel | PASS | Both forms discard typed reference; no API write; reopened field is empty |
| Document preview | PASS | Both existing print-preview DOMs contain the saved manual value |
| PDF generation / downloads | PASS | Existing Download flow, Chromium printToPDF, pdftotext verifies both references and employee names; filename convention checked |
| User authorization | PASS | Real backend middleware matrix plus view-only browser restrictions and 8 existing authorization regression tests |
| Existing offer letters | PASS | Pre-migration issued fixture remains identical; templates unchanged; actual production archives not accessed |
| Independent Contractor | PASS | FRE allocator/register/filename, no manual form field, original blank Our Ref in preview; template source unchanged |
| Other ODOS modules | NOT TESTED | No full module functional regression; authorization suite and unrelated-table sentinel pass |
| Production data protection | PASS | Private test socket, sanitized child environment, no existing DB access or deployment commands |
| Build and automated tests | PASS | Commands below exit 0; frontend build retains sourcemap and bundle-size warnings |

Commands and outcomes:

- `node artifacts/api-server/test-offer-references.mjs` — PASS. Real private
  PostgreSQL migration/API/concurrency checks and actual Chromium forms,
  refresh, Cancel, preview/PDF and authorization assertions. Temporary PDFs and
  cluster are removed after verification.
- `pnpm --filter @workspace/api-server test:access-control` — PASS, 8 tests,
  0 failures, database access mocked by the existing test runner.
- `pnpm run typecheck` — PASS across libraries, API, frontend, mockup sandbox and
  scripts. Initial API-only typechecking used stale generated library
  declarations; rebuilding library declarations resolved it.
- `pnpm --filter @workspace/api-server build` — PASS.
- `PORT=4317 BASE_PATH=/ pnpm --filter @workspace/data-app build` — PASS. These
  are command-local build inputs, not stored environment/configuration changes.
  An initial run without PORT failed configuration validation. The successful
  build reports sourcemap-location and large-bundle warnings.
- `git diff --check` — PASS.
- `git diff --exit-code -- artifacts/data-app/src/components/independent-contractor-document.tsx artifacts/data-app/src/components/offer-letter-document.tsx lib/db/src/permissions.ts artifacts/api-server/src/middlewares/auth.ts`
  — PASS; controlled templates and authentication/permission sources unchanged.
- No lint script/configuration is provided by the affected packages. New backend
  helper/test files and the changed route were formatted with repository
  Prettier; no unrelated frontend formatting was performed.

The creation feature is ready for UAT in an explicitly isolated environment after
applying the additive migration there. Saved-reference editing is not available.
**Not ready for production approval until HR accepts the documented limitations
and migration/rollback plan. No production migration or deployment is authorized
or performed.**
