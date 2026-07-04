---
name: pnpm add rewrites pnpm-workspace.yaml
description: Why to avoid `pnpm add` for catalog deps and how to add a dep safely in this monorepo
---

`pnpm add <pkg>` (even scoped to one artifact via cwd) rewrites the ROOT `pnpm-workspace.yaml`
with pnpm's own YAML serializer. This is destructive: it strips ALL comments (including the
large `minimumReleaseAge` supply-chain security comment block), reorders every section, and can
re-pin a catalog entry (observed: `zod: ^3.25.76` → `zod: 3.25.76`). The `overrides` and
`catalog` entries survive semantically but reformatted.

**How to apply:** To add a dependency that is already in the catalog, do NOT run `pnpm add`.
Instead edit the target package's `package.json` manually (`"pkg": "catalog:"`) and run a plain
`pnpm install` to reconcile the lockfile — plain `pnpm install` does NOT rewrite the yaml.
If `pnpm add` already clobbered the yaml, restore it with `git show HEAD:pnpm-workspace.yaml > pnpm-workspace.yaml`
then `pnpm install`.

**Why:** the security comment block and caret pins are intentional; silently dropping them is a
regression that is easy to miss in a large auto-generated diff.
