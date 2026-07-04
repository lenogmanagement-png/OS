---
name: shadcn CommandDialog server-side search
description: Why global-search composes Dialog+Command directly instead of using CommandDialog
---

# shadcn CommandDialog does not support server-side search

shadcn's `CommandDialog` wrapper forwards only `DialogProps` to the underlying Radix Dialog — it does **not** forward `shouldFilter` (or other cmdk props) to the inner `Command`. cmdk's built-in client-side filtering (default `shouldFilter=true`) then filters items by matching their `value` against the typed query, which **drops server-returned results** whose `value` doesn't literally contain the query string.

**Why:** For a command palette backed by a server search endpoint (e.g. `/api/search?q=`), the typed text IS the search term; letting cmdk re-filter on top of server results hides most matches.

**How to apply:** Build the palette from `Dialog` + `DialogContent` + `Command` directly and set `shouldFilter={false}` on `Command`. Add a visually-hidden `DialogTitle` (`sr-only`) for a11y since Radix warns without one. See `artifacts/data-app/src/components/global-search.tsx`.
