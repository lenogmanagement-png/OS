---
name: Vite first-import dep-optimize hook crash
description: Transient "Invalid hook call / Cannot read properties of null (reading 'useState')" when a dependency is rendered for the very first time under the Vite dev server.
---

When a package (seen with `@radix-ui/react-*`, but applies to any React-using dep) is imported and actually **rendered for the first time** in a Vite dev app, Vite optimizes it on demand, logs `new dependencies optimized: <pkg>` + `optimized dependencies changed. reloading`, and during that mid-flight reload React can throw:
`Invalid hook call ... Cannot read properties of null (reading 'useState')` (often inside the dep's provider component, e.g. `<CheckboxProvider>`).

**Why:** the on-the-fly re-optimization swaps module instances while the old tree is still mounted, momentarily giving the dep a null React dispatcher. It looks exactly like a "duplicate React / mismatched versions" bug but usually is NOT.

**How to apply:** before concluding it's a real duplicate-React problem, restart the artifact's dev workflow so Vite pre-bundles the dep cleanly, then re-check. If the error is gone after restart (and typecheck passed), it was the transient optimize reload. Only investigate duplicate React (multiple copies in the dep tree) if it persists after a clean restart.

Do not treat a successful restart as a permanent fix when context errors recur immediately after provider edits.

**Why:** Fast Refresh can recreate a context in a mixed provider/hook module while consumers still reference the previous context. A valid provider tree can then report that a consumer is outside its provider.

**How to apply:** isolate shared context identity and its hook from the refreshable provider implementation. Preserve the missing-provider error rather than masking it with a default authenticated state.
