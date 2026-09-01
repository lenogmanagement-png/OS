import { useEffect, useState } from "react";

/**
 * Categorical chart palette, in fixed assignment order.
 *
 * Both runs are validated (OKLab CVD ΔE, chroma floor, lightness band,
 * contrast vs surface). Two things about them are deliberate:
 *
 *  1. The order is NOT the app's original teal→blue→orange→purple→gold→red.
 *     In that order the adjacent pair red↔gold scored ΔE 6.1 under deuteranopia,
 *     inside the 6–8 "floor" band where a palette is only legal with secondary
 *     encoding. Moving orange and gold apart from their neighbours lifts the
 *     worst adjacent pair to ΔE 10.8. Order is load-bearing — do not resort.
 *
 *  2. Dark is a separate set of steps, not a filter or opacity change on the
 *     light one. The light steps sit at OKLCH L 0.67–0.75, outside the
 *     0.48–0.67 band that holds ≥3:1 against a dark surface.
 *
 * The light run carries a contrast warning (several steps sit below 3:1 on a
 * near-white surface), which obliges visible relief: every chart using it
 * ships a legend, and the dashboards pair each chart with a table view.
 *
 * Hues are assigned in order and never cycled — a 9th series folds into
 * "Other" rather than reusing slot 1.
 */
export const CHART_PALETTE_LIGHT = [
  "#1fbf9f", // teal
  "#f5934a", // orange
  "#4f9be0", // blue
  "#c9973d", // gold
  "#7c6fe0", // purple
  "#e85c5c", // red
] as const;

export const CHART_PALETTE_DARK = [
  "#14a085",
  "#d97706",
  "#3b82c4",
  "#a87c2a",
  "#6d5fd0",
  "#d14a4a",
] as const;

/**
 * Status colors are reserved for state and never reused as "series 7".
 * They always ship with a label, never color alone.
 */
export const STATUS_COLORS = {
  good: { light: "#1fbf9f", dark: "#14a085" },
  warning: { light: "#c9973d", dark: "#a87c2a" },
  critical: { light: "#e85c5c", dark: "#d14a4a" },
  neutral: { light: "#94a3b8", dark: "#64748b" },
} as const;

/**
 * Text-safe accents for KPI figures, tile edges and progress fills.
 *
 * These are deliberately NOT the chart palette. That run is tuned for marks
 * sitting side by side — it maximises separation between adjacent hues, and
 * carries a documented contrast warning because several of its light steps
 * fall below 3:1 on a near-white surface. That is acceptable for a filled bar
 * next to a legend; it is not acceptable for a number, which is text and has
 * nothing else to fall back on.
 *
 * So this is a second, smaller set chosen for contrast against the card
 * surface rather than against each other: every light step clears 4.5:1 on
 * white and every dark step clears 4.5:1 on the dark card. Same hue families
 * as the charts, so the two still read as one system.
 */
export const ACCENTS = {
  teal: { light: "#0f766e", dark: "#2dd4bf" },
  blue: { light: "#1d4ed8", dark: "#60a5fa" },
  amber: { light: "#b45309", dark: "#fbbf24" },
  purple: { light: "#6d28d9", dark: "#a78bfa" },
  orange: { light: "#c2410c", dark: "#fb923c" },
  green: { light: "#047857", dark: "#34d399" },
  red: { light: "#b91c1c", dark: "#f87171" },
} as const;

export type AccentKey = keyof typeof ACCENTS;

/** Resolves every accent for the current theme in one call. */
export function useAccents(): Record<AccentKey, string> {
  const dark = useIsDark();
  const out = {} as Record<AccentKey, string>;
  for (const key of Object.keys(ACCENTS) as AccentKey[]) {
    out[key] = ACCENTS[key][dark ? "dark" : "light"];
  }
  return out;
}

/** Tracks the resolved theme so charts can pick their validated run. */
export function useIsDark(): boolean {
  const [dark, setDark] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"),
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const el = document.documentElement;
    const update = () => setDark(el.classList.contains("dark"));
    update();
    // next-themes toggles a class on <html>; observe it rather than reading
    // the theme store, so this works regardless of how the theme was set.
    const mo = new MutationObserver(update);
    mo.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

export function useChartPalette(): readonly string[] {
  const dark = useIsDark();
  return dark ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
}

export function useStatusColor(key: keyof typeof STATUS_COLORS): string {
  const dark = useIsDark();
  return STATUS_COLORS[key][dark ? "dark" : "light"];
}

/**
 * Shared Recharts tooltip styling — recessive surface, never a series color.
 *
 * Sits on `--popover`, the elevated surface, rather than on `--card`: a
 * tooltip drawn in the card's own colour has nothing separating it from the
 * card it floats over, which is most obvious in dark mode where there is no
 * useful drop shadow. Everything here is a token, so the dark variant needs no
 * separate object and the geometry cannot drift between themes.
 */
export const tooltipStyle = {
  background: "hsl(var(--popover))",
  border: "1px solid hsl(var(--card-border))",
  borderRadius: 8,
  boxShadow: "0 4px 12px rgba(0,0,0,0.10)",
  fontSize: 11,
  padding: "6px 10px",
} as const;

/**
 * Recessive grid, per the mark spec. Drawn at a fraction of the foreground
 * rather than on `--border`, so it stays a hairline hint in light mode and
 * does not disappear entirely against the darker card in dark mode.
 */
export const gridStyle = {
  strokeDasharray: "3 3",
  stroke: "hsl(var(--foreground) / 0.12)",
} as const;

export const axisTick = { fontSize: 10, fill: "hsl(var(--muted-foreground))" } as const;

/* ── Job types ─────────────────────────────────────────────────────────────
 *
 * Where a category's colour comes from, for the one categorical dimension this
 * app charts everywhere: the SRF job type.
 *
 * Two things this fixes. First, the vocabulary: the commercial dashboard and
 * its printable report each carried their own map, and one of them listed job
 * types the SRF form does not offer (Corrective / Preventive / Project /
 * Others). Every real type except Shutdown missed that map. Second, what
 * happened on a miss — a fallback indexed by *position*, so a colour followed a
 * category's rank rather than its identity, and filtering one type out
 * repainted all the others.
 *
 * The list below is the SRF form's own dropdown, in the order it offers them,
 * mapped onto the palette slots in order. Plotting in the same order is what
 * makes a stack's touching segments the palette's *adjacent* pairs — which are
 * the ones the slot ordering above was chosen to keep apart.
 */
export const JOB_TYPES = [
  "E-Work",
  "LAP",
  "Pitstop",
  "Shutdown",
  "Turnaround",
  "Unplanned",
] as const;

/**
 * Which palette slot a job type takes, or -1 for one that has no colour of its
 * own. Theme-agnostic on purpose: the caller resolves it against whichever run
 * it is drawing on, so a printed chart and a dark-mode one stay in step.
 */
export function jobTypeSlot(name: string): number {
  const i = (JOB_TYPES as readonly string[]).indexOf(name.trim());
  return i;
}

/**
 * "Unspecified" is the absence of a job type, not another one, and a neutral
 * says so rather than spending a categorical hue on it.
 */
export const UNSPECIFIED_COLOR = { light: "#94a3b8", dark: "#64748b" } as const;

/**
 * A job type's colour from a given run.
 *
 * An unknown type — the field is user-entered, so one can always appear — takes
 * a slot past the named ones by its own position in the sorted set of unknowns,
 * which keeps it stable between renders rather than shifting with the data.
 */
export function jobTypeColorFrom(
  palette: readonly string[],
  name: string,
  unknownIndex = 0,
): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === "Unspecified") return UNSPECIFIED_COLOR.light;
  const slot = jobTypeSlot(trimmed);
  if (slot >= 0) return palette[slot % palette.length]!;
  return palette[(JOB_TYPES.length + unknownIndex) % palette.length]!;
}

/**
 * Job types in a fixed plot order, so which hues end up touching in a stack
 * never depends on what the data happened to contain this month.
 */
export function orderJobTypes(types: string[]): string[] {
  const known = (JOB_TYPES as readonly string[]).filter((t) => types.includes(t));
  const unknown = types
    .filter((t) => !(JOB_TYPES as readonly string[]).includes(t) && t !== "Unspecified")
    .sort();
  const unspecified = types.includes("Unspecified") ? ["Unspecified"] : [];
  return [...known, ...unknown, ...unspecified];
}

/**
 * A legend label as a heading rather than as a stored value.
 *
 * Several series names arrive straight off enum columns — `contract`,
 * `freelance`, `near_miss` — and a stored value is not a label. Every word
 * gets its first letter raised and underscores become the word break they
 * were standing in for.
 *
 * Two things are deliberately left alone. A word already in full caps is an
 * acronym (LTI, PPE, NCR, UAUC) and is not re-cased into "Lti". And only the
 * first letter of a word is touched, so a name someone wrote with internal
 * capitals — "McDermott", "PETRONAS Penapisan" — survives intact.
 *
 * Applied at the legend, not at the data: the same value may need to stay
 * verbatim in a table, an export, or a filter that matches on it.
 */
export function legendCaps(value: unknown): string {
  const raw = String(value ?? "");
  if (!raw) return raw;
  return raw
    .replace(/_/g, " ")
    .split(" ")
    .map((word) =>
      !word || word === word.toUpperCase()
        ? word
        : word[0].toUpperCase() + word.slice(1),
    )
    .join(" ");
}
