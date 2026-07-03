---
name: Contract filter key
description: Rule for filtering dashboard by contract — always use stable business key (ctrNumber), never serial id.
---

## Rule
When adding contract-level filtering to dashboard endpoints or any other data views, use the stable business key (`ctrNumber` — the contract number like "C24-001", "C25-008") as the filter parameter. Never use the auto-increment `id` column.

**Why:** `id` is a serial primary key whose value depends on insert order and environment seeding. The same contract can have `id=900` in dev but `id=1500` in production. Filtering by `id` would return empty or wrong results when IDs differ.

**How to apply:**
1. Pass `ctrNumber` as the query parameter in both frontend requests and backend filter functions.
2. Provide a dedicated endpoint (e.g., `GET /dashboard/contracts`) that returns `{ id, ctrNumber, description }` for the frontend to build dropdowns dynamically, rather than hardcoding contract lists in the UI.
3. Compare `ctrNumber` case-insensitively with `.trim().toLowerCase()` for robust matching.
