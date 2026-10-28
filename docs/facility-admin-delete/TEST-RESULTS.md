# Local verification evidence

All databases and mutation sessions were disposable loopback fixtures. No production sign-in, migration, permission grant, deletion, or deployment was performed. The final archive API run includes the ownership-before-archive-state privacy regression.

## Administrative deletion backend

```text
✔ additive migration replays without granting deletion or changing historical records (10.460389ms)
✔ super admin, employee, coordinator, processor and approver have no implicit deletion authority (328.584161ms)
✔ independently verified deletion permission enables only its designated account (72.665517ms)
✔ mandatory trimmed reason, exact confirmation, stale revision and strict body prevent accidental deletion (82.822324ms)
✔ soft delete preserves submission, status and activity and updates every operational counter (153.012092ms)
✔ restoration requires confirmation and preserves delete history while returning original operational state (95.306031ms)
✔ concurrent delete attempts create one archive event; approved/rejected decisions and attachments remain intact (60.092051ms)
✔ future identical submissions receive a new reference after archival without overwriting answers (108.144175ms)
✔ revoked deletion grant immediately locks direct mutation and Deleted Requests access (26.24856ms)
✔ pre-migration databases keep existing views available with deletion locked (48.564255ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 997.117576
```

## Existing workflow and Booking System backend

```text
▶ Facility Phase 3 real database and API regression
  ✔ existing grants confer neither staff nor approval authority; configuration is explicit (169.363074ms)
  ✔ new submissions reuse IDs and snapshots; historical submissions remain unenrolled (71.049027ms)
  ✔ backend ownership, queue scope and comment visibility cannot be bypassed (161.850896ms)
  ✔ valid transitions, assignment, stale writes, completion and closure remarks (314.377321ms)
  ✔ per-form approval snapshot fails closed; admins and staff cannot approve, reject or bypass (161.540271ms)
  ✔ legacy submission endpoint also enrolls new requests; concurrent reservations serialize (232.870898ms)
  ✔ legacy booking attachment works after migration without staff elevation and blocks confirmation before approval (107.958986ms)
  ✔ verified existing authority configures category approvers; admin and staff cannot bootstrap; decisions are audited and immutable (563.625162ms)
  ✔ future reservations cannot complete early, approval metadata cannot be spoofed, and disabled configuration authority is denied (158.02337ms)
  ✔ My Requests uses authoritative lifecycle for counts, filters and stable sorting while retaining historical records (84.219437ms)
  ✔ Manage Approvers separates super-admin capabilities, supports atomic category replacement and exposes immutable configuration history (668.110569ms)
  ✔ audit and retention preserve records and historical booking behavior (30.090297ms)
✔ Facility Phase 3 real database and API regression (2729.501474ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2738.941441
```

## Universal E-Form backend

```text
✔ transport: two dynamically created templates register once across both intake APIs (176.310028ms)
✔ logistics: two dynamically created templates register once across both intake APIs (138.809674ms)
✔ office: two dynamically created templates register once across both intake APIs (119.676774ms)
✔ facility_booking: two dynamically created templates register once across both intake APIs (112.359201ms)
✔ management filters, date bounds, pagination and counts retain authorization scope (81.394629ms)
✔ one authoritative lifecycle updates both directories, including assignment and closure (212.279508ms)
✔ template edits affect future requests while both modules retain existing workflow snapshots (665.47842ms)
✔ historical answers stay intact and E-Form submission does not reserve resources (108.165699ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1622.825384
```

## Administrative deletion browser

```text
✔ unauthorized super admin and staff cannot see Delete Request or Deleted Requests (17075.226616ms)
✔ authorized administrator confirms soft deletion in details, inspects history, and restores through Deleted Requests (4552.096692ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 21704.537226
```

## Request Management and Booking System browser

```text
✔ employee receives the existing form, submits, and sees additive workflow state (3427.30751ms)
✔ employee cannot open the management queue and existing owner restrictions remain (433.962561ms)
✔ coordinator can filter, assign, comment and advance the non-approval lifecycle (1695.665015ms)
✔ assigned processor completes and an explicitly mapped closer closes; employee timeline excludes internal notes (2436.865518ms)
✔ approval-required requests show pending with no approval or rejection action, including Admin (604.459192ms)
✔ Facility configuration lists scoped staff and per-form policies without approval grants (590.417122ms)
✔ designated approver approves and rejects with mandatory remarks; employee sees the recorded decision (2347.776402ms)
✔ approval configuration defaults locked for admin and is editable only by independently verified existing authority (1399.06865ms)
✔ mobile My Requests shows real lifecycle totals and filters without page overflow (499.914816ms)
✔ existing Booking System form attachment creates a real reservation after migration (2068.708529ms)
✔ verified configuration administrator adds, replaces and removes category approvers through Manage Approvers with visible history (2167.094409ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17761.464461
```

## E-Form Templates browser

```text
✔ dashboard shows API counts, all categories, working category/status filters and search (3271.670826ms)
✔ builder preserves IDs and keys, validates inline, previews conditions, and supports draft/publish (10491.251139ms)
✔ enhanced form validates conditional questions and multiple selections, legacy snapshots stay readable (9117.555739ms)
✔ booking attachment renders enhanced questions and retains formSubmissionId (4608.911636ms)
✔ view-only users can inspect submissions while template and submission mutation actions stay disabled (730.677416ms)
✔ loading, real empty state and narrow viewport render without invented statistics or overflow (558.534237ms)
✔ failed template loads display a retry state without presenting zero statistics as real data (8365.516685ms)
✔ builder configures new choice options, validation limits and conditional visibility without changing allocated keys (3324.857238ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 40739.930658
```

## My Requests browser

```text
✔ My Requests dashboard uses owned records, supported status totals and server pagination/search/sort (2333.216126ms)
✔ rapid pagination stays selected across initialization, unchanged searches and cancelled search updates (6181.427549ms)
✔ published form completion validates conditions, resists double clicks and creates a request without a booking (2800.77806ms)
✔ previous requests display preserved question snapshots and answers (549.755978ms)
✔ view-only and ungranted employees retain the existing access boundaries (927.214593ms)
✔ Facility-local navigation links templates and My Requests without changing global navigation (581.192281ms)
✔ empty and loading states are truthful and the mobile directory does not overflow the page (429.45584ms)
✔ failed request loads allow retry without inventing counts (7835.586277ms)
✔ changing the signed-in account does not reuse another employee's cached request directory (548.418252ms)
ℹ tests 9
ℹ suites 0
ℹ pass 9
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 22263.704952
```

## Workspace TypeScript

```text

> workspace@0.0.0 typecheck /home/runner/workspace
> pnpm run typecheck:libs && pnpm -r --filter "./artifacts/**" --filter "./scripts" --if-present run typecheck


> workspace@0.0.0 typecheck:libs /home/runner/workspace
> tsc --build

Scope: 4 of 9 workspace projects
artifacts/api-server typecheck$ tsc -p tsconfig.json --noEmit
artifacts/data-app typecheck$ tsc -p tsconfig.json --noEmit
artifacts/mockup-sandbox typecheck$ tsc -p tsconfig.json --noEmit
scripts typecheck$ tsc -p tsconfig.json --noEmit
artifacts/mockup-sandbox typecheck: Done
scripts typecheck: Done
artifacts/api-server typecheck: Done
artifacts/data-app typecheck: Done
```

## Backend production build

```text

> @workspace/api-server@0.0.0 build /home/runner/workspace/artifacts/api-server
> node ./build.mjs


  dist/index.mjs                       4.7mb ⚠️
  dist/pino-worker.mjs               153.4kb
  dist/pino-file.mjs                 142.1kb
  dist/pino-pretty.mjs               114.6kb
  dist/thread-stream-worker.mjs        7.3kb
  dist/index.mjs.map                   9.6mb
  dist/pino-worker.mjs.map           256.9kb
  dist/pino-file.mjs.map             229.0kb
  dist/pino-pretty.mjs.map           203.9kb
  dist/thread-stream-worker.mjs.map   12.0kb

⚡ Done in 533ms
```

## Frontend production build

Completed successfully. Existing Vite sourcemap warnings and the large-chunk advisory remain.

```text
dist/public/assets/exceljs.min-Cz_2QBzP.js                                           936.98 kB │ gzip: 269.33 kB
dist/public/assets/index-DOr7H5hn.js                                               3,464.89 kB │ gzip: 960.93 kB

(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 33.06s
```
