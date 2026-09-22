/**
 * Utilisation By Section — the shaping shared by the dashboard tab and the
 * dark presentation export, so the two can differ in styling but never in
 * which months, which Sections or which figures they draw.
 *
 * The figures come from `/api/dashboard/commercial-summary`
 * (`sectionUtilisation`, `sectionMonthly`), grouped by the descriptive
 * (free-text) Section; SRFs with no Section are left out server-side.
 */

export type SectionUtilisationRow = {
  section: string;
  ongoing: number;
  pendingSc: number;
  /** Invoice amount of those Pending to SC — the card's amount, per Section. */
  pendingScAmount?: number;
  po: number;
};

/** Both on the job start month: PO value, and SC value (invoice amount of those with an SC submitted). */
export type SectionMonthlyRow = {
  month: string;
  po: Record<string, number>;
  sc: Record<string, number>;
};

/** Sections given their own segment; the rest fold into "Other". */
export const SECTION_MONTHLY_NAMED = 6;
/** How many months the chart shows: the latest ones that have data. */
export const SECTION_MONTHLY_MONTHS = 6;

/**
 * The monthly chart's stacks.
 *
 * Keeps the latest six months; ranks Sections by PO value (then SC value)
 * over those six only, so the legend describes exactly what is drawn; gives
 * the top six their own segment and folds the rest into "Other". Each row
 * carries `po_<i>` / `sc_<i>` per group index, ready for stacked bars.
 */
export function buildSectionMonthly(data: SectionMonthlyRow[]) {
  const shown = data.slice(-SECTION_MONTHLY_MONTHS);
  const totals: Record<string, { po: number; sc: number }> = {};
  for (const m of shown) {
    for (const [k, v] of Object.entries(m.po)) (totals[k] ??= { po: 0, sc: 0 }).po += v;
    for (const [k, v] of Object.entries(m.sc)) (totals[k] ??= { po: 0, sc: 0 }).sc += v;
  }
  const ranked = Object.entries(totals)
    .sort(([, a], [, b]) => b.po - a.po || b.sc - a.sc)
    .map(([k]) => k);
  const named = ranked.slice(0, SECTION_MONTHLY_NAMED);
  const hasOther = ranked.length > named.length;
  const groups = [...named, ...(hasOther ? ["Other"] : [])];
  const indexOf = (section: string) =>
    named.includes(section) ? named.indexOf(section) : groups.length - 1;

  const rows = shown.map((m) => {
    const row: Record<string, number | string> = { month: m.month };
    groups.forEach((_, i) => {
      row[`po_${i}`] = 0;
      row[`sc_${i}`] = 0;
    });
    for (const [k, v] of Object.entries(m.po)) {
      const key = `po_${indexOf(k)}`;
      row[key] = (row[key] as number) + v;
    }
    for (const [k, v] of Object.entries(m.sc)) {
      const key = `sc_${indexOf(k)}`;
      row[key] = (row[key] as number) + v;
    }
    return row;
  });

  /** Each group's total across the months shown, for its legend entry. */
  const groupTotals = groups.map((g) =>
    g === "Other"
      ? ranked.slice(named.length).reduce(
          (t, k) => ({ po: t.po + totals[k].po, sc: t.sc + totals[k].sc }),
          { po: 0, sc: 0 },
        )
      : totals[g],
  );

  const stackTotal = (index: number, series: "po" | "sc") =>
    groups.reduce((t, _, i) => t + (Number(rows[index]?.[`${series}_${i}`]) || 0), 0);

  return { named, groups, rows, groupTotals, stackTotal };
}

type LabelProps = {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string;
  index?: number;
};

/**
 * The monthly chart's two label renderers, for Recharts' `LabelList content`.
 *
 * `segmentLabel` puts every Section's own figure, level, in the middle of its
 * segment; a segment thinner than one line of text is left unlabelled rather
 * than printing over its neighbours. `stackLabel` names the stack and its
 * total just above it, drawn on the stack's last segment (whose top is the
 * top of the stack whether or not it has height of its own).
 *
 * Text in `ink` on a `halo` outline, so it reads on every shade of the ramp
 * and where it spills past the sides of a narrow bar.
 */
export function sectionMonthlyLabels({
  ink,
  halo,
  format,
  fontSize = 8,
  stackTotal,
}: {
  ink: string;
  halo: string;
  format: (n: number) => string;
  fontSize?: number;
  stackTotal: (index: number, series: "po" | "sc") => number;
}) {
  const text = {
    textAnchor: "middle" as const,
    fontSize,
    fontWeight: 600,
    fill: ink,
    stroke: halo,
    strokeWidth: 2.5,
    paintOrder: "stroke" as const,
    pointerEvents: "none" as const,
  };

  const segmentLabel = (props: LabelProps) => {
    const v = Number(props.value);
    const h = Number(props.height);
    if (!v || !(h >= fontSize + 3)) return null;
    const cx = Number(props.x) + Number(props.width) / 2;
    const cy = Number(props.y) + h / 2 + fontSize * 0.35;
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    return (
      <text x={cx} y={cy} {...text}>
        {format(v)}
      </text>
    );
  };

  const stackLabel = (series: "po" | "sc") => (props: LabelProps) => {
    const cx = Number(props.x) + Number(props.width) / 2;
    const y = Number(props.y);
    const total = stackTotal(props.index ?? -1, series);
    if (!total || !Number.isFinite(cx) || !Number.isFinite(y)) return null;
    return (
      <text x={cx} y={y - 4} {...text}>
        {`${series === "po" ? "PO" : "SC"} ${format(total)}`}
      </text>
    );
  };

  return { segmentLabel, stackLabel };
}
