---
name: CWC print isolation & template fidelity
description: How the data-app CWC certificate prints cleanly and matches its PDF template; window.print gotchas in this app.
---

# CWC / window.print() isolation

The Document Preparation tab has a "Print / Save PDF" button that calls `window.print()` to
produce a one-page certificate that must match a supplied PDF template exactly.

## Print gotchas (both required, both non-obvious)

- **Hiding by tag/selector does NOT isolate the print area.** The shadcn Sidebar renders as
  `<div>`s (not `<aside>`), and React attaches listeners (no `onclick` attribute), so rules like
  `aside, nav, header, button[onclick] { display:none }` hide almost nothing — the whole app page
  prints. Use the visibility-isolation pattern instead: `body * { visibility:hidden }` then
  `.cwc-print-area, .cwc-print-area * { visibility:visible }` + `.cwc-print-area { position:absolute; top:0; left:0; width:100% }`. The print-target wrapper carries the `cwc-print-area` class.
- **Browsers strip background-color when printing.** The template's defining gray section bars /
  table headers use `bg-gray-200`; without `print-color-adjust: exact` (+ `-webkit-` prefix) on the
  print container they vanish in the PDF. Text colors (e.g. red "Ver.4") print fine — only
  backgrounds are affected.

**Why:** both defects silently break "100% template match" even though the on-screen render looks
perfect and typecheck passes. Verify by actually printing to PDF, not just screenshotting.

## Template fidelity notes

- The source PDF is a *filled example* — instance data (contractor name shown, JASON NG / MANAGER,
  checked boxes, stamps, signatures) is NOT part of the blank template. Reproduce the layout with
  auto-filled contract fields; leave signatures/name/title/checkboxes blank.
- Logo: no logo asset shipped originally — the PETRONAS logo was cropped from the rendered template
  PDF (`pdftoppm` → `magick -crop`) into `src/assets/`. PNG imports are typed via `vite/client` in
  tsconfig `types`, so no `vite-env.d.ts` is needed.
- Border approach that avoids double borders: outer `border border-black` box + inner cells using
  only `border-r`/`border-b` (omit border-r on last column); inset acceptance tables use
  `border-collapse` with per-cell `border`.
