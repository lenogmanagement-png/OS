---
name: Recharts screenshot animation
description: Why charts render axes but no bars/lines in automated screenshots, and the fix.
---

# Recharts entry animation breaks screenshots

Recharts `Bar`, `Line`, and `Pie` default to `isAnimationActive={true}`, animating
series from zero on mount. Axes/grid paint immediately, but the series are still at
0 height/length when an automated screenshot is captured — so charts look empty
(axes present, no bars/lines) even though the data is correct. This is worse on tall
viewports / below-the-fold charts that mount as the page grows.

**Fix:** set `isAnimationActive={false}` on every `Bar`/`Line`/`Pie` in dashboard
charts.

**Why:** dashboards want deterministic, instant render; animation adds no value here
and makes screenshots (and first paint) unreliable.

**How to apply:** any new Recharts series in this repo's chart components (e.g.
`artifacts/data-app/src/components/*analysis*.tsx`) should include
`isAnimationActive={false}`. If a chart "has data but shows nothing" in a screenshot,
suspect animation first before debugging the data pipeline.
