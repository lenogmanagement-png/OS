---
name: hse-dashboard-uauc-card-idiom
description: "On the HSE dashboard the user wants new/reworked cards to copy the UAUC tab's idiom — ranked share bars and stacked share bars, not donuts"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 953b966d-8ac0-4083-aa19-35894e3092a2
  modified: 2026-09-11T04:02:42.255Z
---

When reworking cards on the HSE dashboard, the user asks for "the same style as"
the UAUC tab: `TopShareBars` ranked lists (Top Recurring Gaps / Top Case
Specifics) and `StackedShareBar` compositions (Classification Breakdown,
Observation Status) — both with `showShare`. Donuts are what they replace.

**Why:** the share bars print each part's count and percentage next to its
label, so the card is readable without hovering and at half height; a donut the
same size cannot. They also let a cell be split so two reads fit where one was.

**How to apply:** reach for those two components plus `ReportCard`/`ChartCard`
with `height="fill"` inside a `grid grid-rows-2` or `flex flex-col` cell when
asked to "follow the UAUC tab style" or to "make the height lower to fit
another chart". See [[hse-incident-severity-occurrence]] for the scoring rules
those cards display.
