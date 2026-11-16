import { createContext, useContext, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  FileText,
  Printer,
  Loader2,
  DollarSign,
  Receipt,
  Hourglass,
  CreditCard,
  Wallet,
  Briefcase,
  Activity,
  CheckCircle2,
  Send,
  type LucideIcon,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  Label,
  BarChart,
  Bar,
  ComposedChart,
  Customized,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
  ErrorBar,
} from "recharts";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { printArea } from "@/lib/print-utils";
import { compactAmount, StackedBarLabels, barTopLabel, pointLabel } from "@/components/commercial-sheet-kit";
import { orderJobTypes } from "@/lib/chart-palette";
import { buildHoltSeries } from "@/lib/forecast";
/**
 * The company logo (square, on its own white ground — a JPEG, so no
 * transparency). The masthead shows it on a small white tile; see Sheet.
 */
import logoUrl from "@assets/logo lenog.jpeg";
import {
  buildSectionMonthly,
  sectionMonthlyLabels,
  SECTION_MONTHLY_MONTHS,
  type SectionMonthlyRow,
  type SectionUtilisationRow,
} from "@/lib/section-utilisation";

/**
 * The commercial dashboard as one dark landscape sheet.
 *
 * A second export rather than a mode of the first, because it is a different
 * document: the first prints the page as it stands, scaled; this is a fixed
 * one-page composition — every panel placed, nothing re-flowing — in the dark
 * presentation styling. Both read the same endpoint, so the two can differ in
 * form but never in figures.
 *
 * Laid out at exactly the printable area of an A4 landscape sheet at 96dpi
 * (297mm − 2×5mm ≈ 1096px, 210mm − 2×5mm ≈ 756px), so it prints at 1:1 with
 * no zoom and no risk of a second page: a canvas that has to be scaled is a
 * canvas whose charts measure themselves against the wrong width.
 */
export const CANVAS_W = 1096;
export const CANVAS_H = 756;

/**
 * What the bottom row has left after everything above it.
 *
 * The charts are fixed-size — there is no ResponsiveContainer on a sheet that
 * must print identically every time — so the remainder is arithmetic rather
 * than a flex measurement: 756 canvas, less 16 of page padding, less the
 * masthead (46), the scope line (26), the money row (62), the ring row (252),
 * the count strip (52) and five 6px gaps, leaves 272 for the row; the shared
 * panel's own padding and titles take 32 of it, and the legend under the
 * right-hand chart another 14.
 *
 * Still shorter than the 264 it started at — the rings kept most of what the
 * row gave up — but no longer leaving a band of black under the charts now
 * that the ring row is sized to its own content.
 */
const BOTTOM_CHART_H = 226;


/* ── The deck's palette. Fixed hexes, not tokens: this sheet is dark whatever
      theme the app is in, and prints that way. ────────────────────────────── */
export const PAGE = "#0A0E0F";
export const PANEL = "#131A1B";
export const LINE = "#22302F";
/** The mark's green, lifted for a black ground. */
export const TEAL = "#19C7A5";
/**
 * The four stages money passes through, in the order it passes them.
 *
 * Not the green ramp: these are four series read against each other on one
 * plot, where a ramp says "more" rather than "different". The hues are the
 * same four the Analysis tab's own chart uses, lifted for a black ground.
 */
const STAGES = [
  {
    key: "po" as const,
    name: "PO Received",
    colour: "#6BB7E8",
    note: "SRF start date · PO value",
  },
  {
    key: "srf" as const,
    name: "SRF Submitted",
    colour: "#19C7A5",
    note: "Closure date · same amount",
  },
  {
    key: "sc" as const,
    name: "SC Submitted",
    colour: "#E9B949",
    note: "SC submission date · invoice amount",
  },
  {
    key: "payment" as const,
    name: "Payment Received",
    colour: "#B79CE8",
    note: "Expected payment date · received only",
  },
];

/**
 * Every month's figure on every stage, laid out so no two collide.
 *
 * Drawn as one layer rather than as four `LabelList`s because the collisions
 * are BETWEEN the series: a LabelList only knows its own points, so four of
 * them independently place a figure above each point and four figures land on
 * top of each other wherever the curves run close. This gets the axis scales
 * from the chart, so it can see all four values at a month at once and stack
 * their labels apart.
 *
 * Two rules do the work:
 *
 *  - Within a month the labels are laid out top down, each pushed below the
 *    one above it if it would otherwise overlap. The figure keeps a stem back
 *    to its own point, so a pushed label still says what it belongs to.
 *  - Every label is painted with a halo of the page colour behind it, so where
 *    one does cross a curve the digits stay legible rather than merging into
 *    the line.
 */
function StageLabels(props: any) {
  const { xAxisMap, yAxisMap, offset, rows } = props;
  const xAxis: any = Object.values(xAxisMap ?? {})[0];
  const yAxis: any = Object.values(yAxisMap ?? {})[0];
  if (!xAxis || !yAxis || !rows?.length) return null;

  const band =
    typeof xAxis.scale?.bandwidth === "function" ? xAxis.scale.bandwidth() : 0;
  const MIN_GAP = 8;
  const STEM = 8;

  return (
    <g>
      {rows.map((row: any, i: number) => {
        const px = (xAxis.scale(row.month) ?? 0) + band / 2;
        const points = STAGES.map((st) => ({ st, value: row[st.key] }))
          .filter((p) => p.value != null)
          .map((p) => ({ ...p, y: yAxis.scale(p.value) }))
          .sort((a, b) => a.y - b.y);

        let lowest = -Infinity;
        return points.map((p) => {
          // Above its own point by the stem's length, unless the label above
          // it is already there.
          const y = Math.max(p.y - STEM - 3, lowest + MIN_GAP);
          lowest = y;
          return (
            <g key={`${i}-${p.st.key}`}>
              <line
                x1={px}
                y1={p.y - 2}
                x2={px}
                y2={y + 2}
                stroke={p.st.colour}
                strokeWidth={0.7}
                opacity={0.8}
              />
              <text
                x={px}
                y={y}
                textAnchor="middle"
                fontSize={6.5}
                fontWeight={700}
                fill={p.st.colour}
                stroke={PAGE}
                strokeWidth={2}
                paintOrder="stroke"
              >
                {MYR(p.value)}
              </text>
            </g>
          );
        });
      })}

      {/* The projection's key, inside the plot on the left — the four stages
          are named by the cards below, and this line is the only mark on the
          sheet with nothing else to name it. Inside rather than under, so it
          sits with the line it describes. */}
      <g
        transform={`translate(${(offset?.left ?? 0) + 10}, ${
          (offset?.top ?? 0) + (offset?.height ?? 0) / 2
        })`}
      >
        <rect
          x={-4}
          y={-11}
          width={148}
          height={22}
          rx={4}
          fill={PAGE}
          opacity={0.82}
        />
        <line
          x1={0}
          y1={0}
          x2={18}
          y2={0}
          stroke={INK}
          strokeWidth={1.6}
          strokeDasharray="5 3"
        />
        <text x={24} y={0} dominantBaseline="central" fontSize={7.5} fill={INK}>
          Projected Amount · 12 months · ±10%
        </text>
      </g>
    </g>
  );
}

/**
 * The plot on page two: 740 of canvas less the masthead (46), the scope line
 * (26) and their gaps, less the panel's own padding and title (32) and the
 * four stage cards under it (70 with their margin). The projection's key is
 * inside the plot, so it costs the sheet nothing.
 */
const STAGE_CHART_H = 542;

/** Straight sRGB mix of two #rrggbb colours, `t` from 0 (a) to 1 (b). */
function mixHex(a: string, b: string, t: number): string {
  const parse = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const ch = (x: number, y: number) =>
    Math.round(x + (y - x) * t)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(ar, br)}${ch(ag, bg)}${ch(ab, bb)}`;
}

/**
 * A ring's slices: the brand green stepping to white.
 *
 * The steps stop short of both ends — a slice at pure white would dissolve
 * into the legend dots and one at the darkest green would disappear into the
 * panel — and they are spread across the run rather than bunched, so two
 * slices are a deep green and a pale mint rather than two greens a reader has
 * to hold side by side to tell apart.
 */
const RING_DEEP = "#0B6B55";
const RING_PALE = "#F2FBF8";
function greenRamp(n: number): string[] {
  if (n <= 1) return [TEAL];
  return Array.from({ length: n }, (_, i) =>
    mixHex(RING_DEEP, RING_PALE, (i / (n - 1)) * 0.92),
  );
}
export const INK = "#FFFFFF";
export const MUTED = "#8FA3A2";
/** SC Count on page one: the middle step of the ramp. */
const SC_BAR = greenRamp(3)[1];

type SCurveData = {
  series: {
    month: string;
    po: number | null;
    srf: number | null;
    sc: number | null;
    payment: number | null;
  }[];
  counts: { po: number; srf: number; sc: number; payment: number };
  totals: { po: number; srf: number; sc: number; payment: number };
  implausibleDates: number;
};

type Summary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    pendingPayment: number;
    sentForPayment: number;
    paid: number;
    totalPoAmount: number;
    totalInvoiceAmount: number;
    pendingToScAmount: number;
    pendingPaymentAmount: number;
    paidAmount: number;
  };
  srfStatusDonut: { name: string; value: number }[];
  cwcStatusDonut: { name: string; value: number }[];
  scStatusDonut: { name: string; value: number }[];
  jobTypeMonthly: Record<string, number | string>[];
  poVsClaimMonthly: {
    month: string;
    poCount: number;
    submissionCount: number;
    /** Of those POs, how many have had their SC submitted. */
    scCount?: number;
  }[];
  netTransactionMonthly: {
    month: string;
    poValue: number;
    invoiceAmount: number;
    claimAmount: number;
  }[];
  /** PO value per Section — the free-text field, biggest first. */
  sectionPoAmounts: { section: string; po: number }[];
  /** Utilisation By Section, per free-text Section. */
  sectionUtilisation?: SectionUtilisationRow[];
  /** The same Sections by month. */
  sectionMonthly?: SectionMonthlyRow[];
};

/** One row of the dashboard's Pending SC list — the same endpoint. */
type PendingScRow = {
  id: number;
  srfReference: string | null;
  invoiceNo: string | null;
  description: string | null;
  sectionFreeText: string | null;
  invoiceDate: string | null;
  srfClosureDate: string | null;
  daysWaiting: number | null;
  invoiceAmount: number;
  contractTitle: string;
};

/**
 * Pending SC rows per sheet. The table has 656px under the masthead and scope
 * line; less the panel's padding, title, header and total rows, 20px rows fit
 * 27 — 26 leaves a row of slack so a long contract name can never push the
 * last row off the page.
 */
const PENDING_ROWS_PER_SHEET = 26;
/** Height of the Utilisation sheet's two rows: three ranked bars, then the months. */
const SECTION_BARS_H = 300;
const SECTION_MONTHLY_PANEL_H = 350;

export const MYR = (n: number | null | undefined) => {
  if (n == null) return "—";
  if (Math.abs(n) >= 1_000_000) return `RM${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `RM${(n / 1_000).toFixed(2)}K`;
  return `RM${Math.round(n)}`;
};

function monthLabel(ym: string) {
  const [y, m] = String(ym).split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}

/* ── Pieces ───────────────────────────────────────────────────────────────── */

/** A row of dot-and-name keys under a chart, centred. */
function DarkLegend({ items }: { items: [string, string][] }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "2px 10px",
        justifyContent: "center",
        marginTop: 2,
      }}
    >
      {items.map(([label, colour]) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: colour,
              display: "inline-block",
            }}
          />
          <span style={{ fontSize: 8.5, color: MUTED }}>{label}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * One of the Utilisation sheet's three ranked charts: a horizontal bar per
 * Section, biggest first and deepest green, zero rows dropped — the
 * dashboard tab's chart at a fixed print size.
 */
function DarkSectionBars({
  title,
  rows,
  format,
  width,
  height,
}: {
  title: string;
  rows: { section: string; value: number }[];
  format: (n: number) => string;
  width: number;
  height: number;
}) {
  const data = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const total = data.reduce((t, r) => t + r.value, 0);
  const shades = greenRamp(data.length);
  return (
    <Panel style={{ flex: 1, minWidth: 0 }}>
      <PanelTitle>{`${title} (${format(total)})`}</PanelTitle>
      {data.length === 0 ? (
        <p style={{ fontSize: 10, color: MUTED, textAlign: "center", padding: "40px 0" }}>
          No data
        </p>
      ) : (
        <BarChart
          width={width}
          height={height}
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 44, left: 2, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="2 3" stroke={LINE} horizontal={false} />
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="section"
            width={84}
            interval={0}
            tick={{ fontSize: 7.5, fill: INK }}
            tickLine={false}
            axisLine={false}
          />
          <Bar
            dataKey="value"
            radius={[0, 3, 3, 0]}
            maxBarSize={14}
            isAnimationActive={false}
          >
            {data.map((r, i) => (
              <Cell key={r.section} fill={shades[i]} />
            ))}
            <LabelList
              dataKey="value"
              position="right"
              formatter={(v: number) => format(v)}
              style={{ fontSize: 7.5, fill: MUTED }}
            />
          </Bar>
        </BarChart>
      )}
    </Panel>
  );
}

export function Panel({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: PANEL,
        border: `1px solid ${LINE}`,
        borderRadius: 8,
        padding: 8,
        overflow: "hidden",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function PanelTitle({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{
        fontSize: 11,
        fontWeight: 700,
        color: INK,
        textAlign: "center",
        margin: "0 0 2px",
      }}
    >
      {children}
    </p>
  );
}

/**
 * A status split as a ring: the population in the hole, each slice's figure on
 * a leader line out to it, and a legend that only says which colour is which.
 *
 * The figures moved out of the legend and onto the slices because that is
 * where they are read — the eye lands on a segment and asks "how many is
 * that", and a legend answers it a centimetre away in a different order. What
 * is left in the legend is the one thing the ring cannot show: the name of the
 * colour. The leaders are drawn by the label renderer rather than by Recharts,
 * so the figure always sits at the end of its own line — see `sliceLabel`.
 *
 * Drawn from a 90° start so the majority sweeps clockwise from the top, which
 * is the reference deck's reading order.
 */
function Donut({
  title,
  data,
  width = 259,
  height = 200,
}: {
  title: string;
  data: { name: string; value: number }[];
  width?: number;
  height?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const shown = data.filter((d) => d.value > 0);
  const ramp = greenRamp(data.length);
  const hueOf = (name: string) => ramp[data.findIndex((x) => x.name === name)] ?? TEAL;
  // As large as the labels allow, which is what "almost touching" means here:
  // the ring grows until the figures set outside its arc would leave the box.
  //
  // Both caps earn their place. A two-slice ring drawn from the top puts both
  // mid-angles near the vertical, so its labels sit above and below and the
  // HEIGHT is what binds; a three- or four-slice one throws labels out to the
  // sides, where the cell's WIDTH does. Whichever is tighter wins, and the
  // ~28px left over is the label's own line.
  const outer = Math.min(height * 0.42, width * 0.26);
  // A thicker band than the usual two-thirds hole — this ring is read at a
  // metre, where a thin arc is a line rather than a quantity.
  const inner = outer * 0.52;

  const RAD = Math.PI / 180;
  /**
   * The leader and its figure, drawn together.
   *
   * Recharts will draw its own label line, but it ends it at an offset of its
   * own choosing while a custom label sits wherever the renderer puts it — so
   * the line and the text were never quite meeting, the line over-running the
   * figure on some slices and stopping short on others. Drawing both here is
   * the only way the text is guaranteed to be at the end of the arrow: the
   * elbow and the figure are computed from the same point.
   *
   * Two segments, as the reference deck draws them: out along the slice's own
   * mid-angle, then a short horizontal run into the label, so the text sits on
   * a level baseline instead of hanging off a diagonal.
   */
  const sliceLabel = (p: any) => {
    const { cx, cy, midAngle, outerRadius, value, percent } = p;
    const cos = Math.cos(-midAngle * RAD);
    const sin = Math.sin(-midAngle * RAD);
    const right = cos >= 0;
    // Start just off the arc, so the line does not bite into the segment.
    const x0 = cx + (outerRadius + 1) * cos;
    const y0 = cy + (outerRadius + 1) * sin;
    // The elbow, and the level run out to the figure.
    const x1 = cx + (outerRadius + 11) * cos;
    const y1 = cy + (outerRadius + 11) * sin;
    const x2 = x1 + (right ? 7 : -7);
    return (
      <g>
        <polyline
          points={`${x0},${y0} ${x1},${y1} ${x2},${y1}`}
          fill="none"
          stroke={MUTED}
          strokeWidth={1}
        />
        <text
          x={x2 + (right ? 3 : -3)}
          y={y1}
          fill={INK}
          fontSize={8.5}
          fontWeight={700}
          textAnchor={right ? "start" : "end"}
          dominantBaseline="central"
        >
          {value} ({(percent * 100).toFixed(1)}%)
        </text>
      </g>
    );
  };

  return (
    // No panel around a ring: three boxed rings in a row put two borders
    // between neighbours and spend 16px of each cell on padding the ring
    // could have used. The title and the legend carry the grouping instead.
    <div style={{ display: "flex", flexDirection: "column" }}>
      <PanelTitle>{title}</PanelTitle>
      {total === 0 ? (
        <p style={{ fontSize: 10, color: MUTED, textAlign: "center", padding: "28px 0" }}>
          No data
        </p>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <PieChart width={width} height={height}>
              <Pie
                data={shown}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={inner}
                outerRadius={outer}
                startAngle={90}
                endAngle={-270}
                stroke="none"
                isAnimationActive={false}
                label={sliceLabel}
                // The label renders its own leader — see sliceLabel.
                labelLine={false}
              >
                {shown.map((d) => (
                  <Cell key={d.name} fill={hueOf(d.name)} />
                ))}
                {/* The population the slices divide, in the hole. */}
                <Label
                  position="center"
                  content={(props: any) => {
                    const { cx, cy } = props.viewBox ?? {};
                    return (
                      <>
                        <text
                          x={cx}
                          y={cy - 3}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={INK}
                          fontSize={21}
                          fontWeight={800}
                        >
                          {total}
                        </text>
                        <text
                          x={cx}
                          y={cy + 10}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={MUTED}
                          fontSize={7.5}
                        >
                          SRFs
                        </text>
                      </>
                    );
                  }}
                />
              </Pie>
            </PieChart>
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              columnGap: 10,
              rowGap: 2,
              marginTop: 2,
            }}
          >
            {data.map((d) => (
              <span
                key={d.name}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 999,
                    background: hueOf(d.name),
                    display: "inline-block",
                  }}
                />
                <span style={{ fontSize: 8.5, color: MUTED }}>{d.name}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * One of the eight counts across the middle of the sheet.
 *
 * Black, outlined in white: the money row above it is white-filled, and eight
 * more filled cards under five would have flattened the sheet into one block.
 * The outline is doing what the glow did before it — separating the row from
 * the ground — but as ink rather than as a halo, which is the safer bet on
 * paper: a white hairline prints the same on every device, while a soft shadow
 * is the first thing a printer's own ink-saving drops.
 */
export function Kpi({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
}) {
  return (
    <div
      style={{
        background: "#05090A",
        border: `1px solid ${INK}`,
        borderRadius: 10,
        padding: "5px 4px",
        textAlign: "center",
      }}
    >
      {/* The glyph rides on the label's line rather than taking one of its
          own: these cards are 52px tall and the figure is what they are for.
          Teal, not white — on black the icon is the quiet half of the pair. */}
      <p
        style={{
          fontSize: 9,
          color: TEAL,
          fontWeight: 600,
          margin: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 4,
        }}
      >
        <Icon size={11} strokeWidth={2.4} style={{ flexShrink: 0 }} aria-hidden />
        {label}
      </p>
      <p
        style={{
          fontSize: 21,
          fontWeight: 800,
          color: INK,
          margin: "1px 0 0",
          lineHeight: 1,
        }}
      >
        {value.toLocaleString("en-MY")}
      </p>
    </div>
  );
}

/**
 * A money total, across the top of the sheet.
 *
 * White on a black page, which is what makes the row the first thing read —
 * the green border ties it to the mark, and the shadow lifts it off the ground
 * rather than letting it sit flush like the panels below. Figure over label,
 * so five of them scan as one line of numbers.
 */
function MoneyCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  /** What the figure is about, in a tinted disc at the card's left. */
  icon: LucideIcon;
}) {
  return (
    <div
      style={{
        background: "#FFFFFF",
        border: `2px solid ${TEAL}`,
        borderRadius: 10,
        padding: "7px 9px",
        display: "flex",
        alignItems: "center",
        gap: 8,
        boxShadow: "0 3px 10px rgba(0,0,0,0.45)",
      }}
    >
      {/* The deep end of the brand green, not the bright one: this disc sits
          on white, where the light teal the rest of the sheet uses would be
          a smudge. */}
      <span
        style={{
          width: 26,
          height: 26,
          borderRadius: 999,
          background: "#19C7A524",
          color: RING_DEEP,
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
        }}
        aria-hidden
      >
        <Icon size={15} strokeWidth={2.2} />
      </span>
      <div style={{ minWidth: 0, flex: 1, textAlign: "center" }}>
        <p
          style={{
            fontSize: 18,
            fontWeight: 800,
            color: "#0B3B31",
            margin: 0,
            lineHeight: 1.1,
          }}
        >
          {value}
        </p>
        <p
          style={{
            fontSize: 8.5,
            color: "#4B6B63",
            margin: "2px 0 0",
            fontWeight: 600,
          }}
        >
          {label}
        </p>
      </div>
    </div>
  );
}

/**
 * The page every sheet of this export is built on: the canvas at exactly the
 * printable area, the masthead, and the line naming what the sheet covers.
 *
 * Shared rather than repeated, so page two cannot drift from page one — the
 * mark, the title, the date chip and the scope line are the export's identity
 * and there is no version of this document where they differ between pages.
 */
/**
 * What every sheet's masthead says, set once for a whole report. The
 * Commercial Summary report keeps the defaults; the Weekly Contract Progress
 * Update names itself and lists the contracts it covers.
 */
const SheetHeaderContext = createContext<{
  headline: string;
  contracts: string[];
}>({ headline: "COMMERCIAL SUMMARY DASHBOARD", contracts: [] });

export function Sheet({
  title,
  today,
  subject = "DOCUMENT STATUS",
  children,
}: {
  title?: string;
  today: string;
  /** What this sheet reports on, after the scope in the line under the masthead. */
  subject?: string;
  children: React.ReactNode;
}) {
  const header = useContext(SheetHeaderContext);
  const scope = title ?? "ALL CONTRACTS";
  return (
    <div
      className="dark-sheet"
      style={{
        width: CANVAS_W,
        height: CANVAS_H,
        background: PAGE,
        color: INK,
        fontFamily:
          "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif",
        padding: 8,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      {/* Masthead */}
      <div
        style={{
          background: PANEL,
          border: `1px solid ${LINE}`,
          borderRadius: 8,
          padding: "8px 12px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        {/* The square logo sits on its own white ground (it is a JPEG with no
            transparency), so it is given a white tile rather than left as a
            white square on the dark masthead. Kept at the old 30px height:
            the sheet is a fixed page and a taller masthead would push the
            panels below it off the bottom. */}
        <div style={{ width: 180, display: "flex", justifyContent: "flex-start" }}>
          <img
            src={logoUrl}
            alt="Lenog"
            style={{
              height: 30,
              width: 30,
              objectFit: "contain",
              background: "#FFFFFF",
              borderRadius: 6,
              padding: 1,
              boxSizing: "border-box",
            }}
          />
        </div>
        <h1
          style={{
            fontSize: 21,
            fontWeight: 800,
            letterSpacing: 0.5,
            margin: 0,
            textAlign: "center",
            flex: 1,
          }}
        >
          {header.headline}
        </h1>
        {/* The date, boxed, so the right end of the masthead has the same
            weight as the mark on the left and the title stays centred between
            them. */}
        <div style={{ width: 180, display: "flex", justifyContent: "flex-end" }}>
          <span
            style={{
              border: `1.5px solid ${TEAL}`,
              borderRadius: 8,
              padding: "5px 12px",
              fontSize: 12,
              fontWeight: 700,
              color: INK,
            }}
          >
            {today}
          </span>
        </div>
      </div>

      {/* What the sheet covers */}
      <div
        style={{
          background: PANEL,
          border: `1px solid ${LINE}`,
          borderRadius: 8,
          padding: "5px 12px",
          fontSize: header.contracts.length > 2 ? 10 : 11.5,
          fontWeight: 700,
          color: TEAL,
          lineHeight: 1.35,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
        }}
      >
        {header.contracts.length > 1 && (
          <span style={{ color: MUTED }}>
            {header.contracts.length} CONTRACTS:
          </span>
        )}
        {header.contracts.length > 0
          ? header.contracts.map((name, index) => (
              <span
                key={`${index}-${name}`}
                style={{
                  display: "inline-block",
                  padding: "3px 9px",
                  borderRadius: 999,
                  border: `1px solid ${TEAL}`,
                  background: "#19C7A518",
                  color: TEAL,
                }}
              >
                {name.toUpperCase()}
              </span>
            ))
          : <span>{scope.toUpperCase()}</span>}
        <span>— {subject}</span>
      </div>

      {children}
    </div>
  );
}

/* ── The sheet ────────────────────────────────────────────────────────────── */

export function CommercialDarkReport({
  filters,
  title,
  open,
  onOpenChange,
  headline,
  contractNames,
  sheets = ["one", "two", "three", "pending"],
  extraSheets,
  description,
  sheetOneSubject,
  extraSheetsFirst = false,
  trailingSheets,
}: {
  /** Sheets placed after everything else, whichever way extraSheets goes. */
  trailingSheets?: React.ReactNode[];
  /** Put `extraSheets` before the dashboard's own sheets instead of after. */
  extraSheetsFirst?: boolean;
  /** The first sheet's subject line; defaults to DOCUMENT STATUS. */
  sheetOneSubject?: string;
  /** Masthead title; defaults to COMMERCIAL SUMMARY DASHBOARD. */
  headline?: string;
  /** Contracts listed in every sheet's header line. */
  contractNames?: string[];
  /** Which of the dashboard's own sheets to include, in their usual order. */
  sheets?: ("one" | "two" | "three" | "pending")[];
  /** Further sheets (built from the exported <Sheet>), after the chosen ones. */
  extraSheets?: React.ReactNode[];
  /** The dialog's description line. */
  description?: string;
  /** The dashboard's live filters, passed straight to the same endpoint. */
  filters?: {
    activeOnly?: string;
    contractId?: string;
    sectionName?: string;
    fromDate?: string;
    toDate?: string;
  };
  /** The contract this is scoped to, when there is a single one to name. */
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [generated, setGenerated] = useState(false);
  /**
   * A gradient id of this instance's own.
   *
   * The sheet is rendered twice — once in the preview and once in the
   * off-screen copy the print stylesheet reveals — so a hard-coded id put two
   * `<linearGradient id="darkNet">` in one document. `url(#darkNet)` resolves
   * to the first match, which is the preview's, and the preview is hidden
   * while printing: the area under the net transaction curve came out with no
   * fill on paper while looking correct on screen. `useId` gives each copy its
   * own.
   */
  const gradientId = `darkNet-${useId().replace(/:/g, "")}`;

  const qs = (() => {
    const p = new URLSearchParams();
    Object.entries(filters ?? {}).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
    return p.toString();
  })();

  const summary = useQuery<Summary>({
    queryKey: ["dashboard", "commercial-summary", "dark-report", qs],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/commercial-summary?${qs}`);
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    },
    enabled: open,
  });
  const d = summary.data;

  /**
   * The stages series, for page two.
   *
   * Its own endpoint — the summary does not carry it — and its own query key,
   * so the sheet and the Analysis tab's panel share the cache when the filters
   * match rather than each fetching it.
   */
  const sCurve = useQuery<SCurveData>({
    queryKey: ["dashboard", "s-curve", "dark-report", qs],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/s-curve?${qs}`);
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    },
    enabled: open,
  });
  /** The dashboard's Pending SC list, for its own sheets. */
  const pendingSc = useQuery<PendingScRow[]>({
    queryKey: ["dashboard", "pending-sc", "dark-report", qs],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/pending-sc?${qs}`);
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    },
    enabled: open,
  });

  // Nothing has reached any stage: page two would be an empty plot and four
  // zeroes, so it is left off the export rather than printed blank.
  const sCurveEmpty =
    !sCurve.data ||
    sCurve.data.series.length === 0 ||
    sCurve.data.counts.po +
      sCurve.data.counts.srf +
      sCurve.data.counts.sc +
      sCurve.data.counts.payment ===
      0;

  const jobTypes = orderJobTypes(
    Array.from(
      new Set(
        (d?.jobTypeMonthly ?? []).flatMap((row) =>
          Object.keys(row).filter((k) => k !== "month"),
        ),
      ),
    ),
  );
  // Newest last, and only as many months as the rail-height bar can hold
  // without the labels colliding.
  const jobRows = (d?.jobTypeMonthly ?? []).slice(-9).map((row) => ({
    ...row,
    label: monthLabel(String(row.month)),
  }));
  const poVsClaim = (d?.poVsClaimMonthly ?? []).slice(-18).map((m) => ({
    ...m,
    label: monthLabel(m.month),
  }));
  const net = (d?.netTransactionMonthly ?? []).map((m) => ({
    ...m,
    label: monthLabel(m.month),
  }));

  /**
   * PO booked per Section, biggest first.
   *
   * The Section field, not the Sub-CTR — they are different columns and this
   * chart follows the one the SRF list now shows. Capped at the eight the
   * panel can label; a ninth column would cost every other one its name.
   */
  const sectionPo = (d?.sectionPoAmounts ?? [])
    .filter((r) => r.po > 0)
    .slice(0, 8)
    .map((r) => ({ name: r.section, value: r.po }));

  // The stack runs the rings' own green-to-white ramp rather than six
  // unrelated hues: every mark on this sheet is then one family, and a segment
  // of the stack is read against its neighbours the same way a slice is.
  const jobRamp = greenRamp(jobTypes.length);

  const today = new Date().toLocaleDateString("en-GB");

  /**
   * Print it landscape, at the size it was laid out, without the operator
   * touching the print dialog.
   *
   * A named `@page` rule and the `page` property set the orientation only in
   * browsers that implement named pages, and fall back to the document's
   * default — portrait — in the ones that do not, which is how a sheet built
   * for a landscape page comes out cropped down its right-hand side. An
   * unnamed `@page` injected for the duration of this one print is unambiguous
   * everywhere, and goes again the moment the dialog closes so it cannot
   * affect the next document printed from the app.
   *
   * The margin matches the canvas: 297x210mm less 5mm all round is the
   * 1096x756 the sheet is laid out at, so it prints 1:1 with nothing to scale.
   */
  const printSheet = () => {
    const style = document.createElement("style");
    style.dataset.darkReportPage = "1";
    style.textContent =
      "@page { size: A4 landscape; margin: 5mm; }\n" +
      // Belt and braces for the engines that read the named rule instead.
      "@page commercial-dark-a4 { size: A4 landscape; margin: 5mm; }";
    document.head.appendChild(style);
    const drop = () => {
      style.remove();
      window.removeEventListener("afterprint", drop);
    };
    window.addEventListener("afterprint", drop);
    // The same safety net printArea keeps, for browsers that do not fire
    // afterprint: a page rule left behind would turn every later print
    // landscape.
    window.setTimeout(drop, 10_000);

    printArea("commercial-dark", {
      isolate: true,
      fileName: `${title ?? "Commercial Summary"} ${new Date()
        .toISOString()
        .slice(0, 10)}`,
    });
  };

  const axis = { fontSize: 8.5, fill: MUTED } as const;

  const sheetOne = d ? (
    <Sheet title={title} today={today} subject={sheetOneSubject}>
      {/* The money, across the top.
      
          It stood in a left rail, which cost the charts a sixth of the sheet's
          width for five figures that need a line. Across the top it is the
          first thing read and the charts below get the full page. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, 1fr)",
          gap: 8,
        }}
      >
        <MoneyCard
          label="Total PO Amount (RM)"
          value={MYR(d.kpis.totalPoAmount)}
          icon={DollarSign}
        />
        <MoneyCard
          label="Total Invoice Amount (RM)"
          value={MYR(d.kpis.totalInvoiceAmount)}
          icon={Receipt}
        />
        <MoneyCard
          label="Pending to SC (RM)"
          value={MYR(d.kpis.pendingToScAmount)}
          icon={Hourglass}
        />
        <MoneyCard
          label="Pending Payment (RM)"
          value={MYR(d.kpis.pendingPaymentAmount)}
          icon={CreditCard}
        />
        <MoneyCard
          label="Total Paid (RM)"
          value={MYR(d.kpis.paidAmount)}
          icon={Wallet}
        />
      </div>

      <div style={{ display: "flex", gap: 6, flex: 1, minHeight: 0 }}>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          {/* Three rings and the job-type stack, across the full width now
              that the rail is gone. */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr 1.1fr",
              gap: 6,
              // Sized to what the row actually holds, legend included.
              //
              // A grid row does not grow for its content: at 232 — title 16,
              // chart 200, legend 16 — there was room for a legend of one
              // line, and SRF Status has four entries that wrap to two in a
              // cell this wide. The second line had nowhere to go and landed
              // on the count strip. 252 budgets for the wrap.
              height: 252,
            }}
          >
            <Donut title="SRF Status" data={d.srfStatusDonut} />
            <Donut title="CWC Submission Status" data={d.cwcStatusDonut} />
            <Donut title="SC Submission Status" data={d.scStatusDonut} />


            {/* Boxless, like the three rings it shares the row with — a
                single bordered panel among them would read as the odd one. */}
            <div>
              <PanelTitle>SRF Based on Job Type</PanelTitle>
              <BarChart
                width={267}
                height={206}
                data={jobRows}
                layout="vertical"
                margin={{ top: 2, right: 26, left: 2, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="2 3" stroke={LINE} horizontal={false} />
                <XAxis type="number" tick={axis} tickLine={false} axisLine={false} />
                <YAxis
                  type="category"
                  dataKey="label"
                  tick={axis}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                {jobTypes.map((t, i) => (
                  <Bar
                    key={t}
                    dataKey={t}
                    stackId="jt"
                    fill={jobRamp[i]}
                    isAnimationActive={false}
                  />
                ))}
                {/* Counts inside each segment, or after the bar when the
                    segment is too narrow for its number. */}
                <Customized
                  component={(p: any) => (
                    <StackedBarLabels
                      {...p}
                      rows={jobRows}
                      categoryKey="label"
                      keys={jobTypes}
                      colours={jobRamp}
                      muted={MUTED}
                      fontSize={6.5}
                    />
                  )}
                />
              </BarChart>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "0 8px",
                  justifyContent: "center",
                }}
              >
                {jobTypes.map((t, i) => (
                  <span
                    key={t}
                    style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 999,
                        background: jobRamp[i],
                        display: "inline-block",
                      }}
                    />
                    <span style={{ fontSize: 8, color: MUTED }}>{t}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Seven counts. Processing Payment is gone: it is the same
              population as the Pending Payment money card above it, and a row
              that states a figure the row above already carries is one card
              of width the other seven could use. */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: 6,
            }}
          >
            <Kpi label="SRF Received" value={d.kpis.srfReceived} icon={FileText} />
            <Kpi label="PO Received" value={d.kpis.poReceived} icon={Briefcase} />
            <Kpi label="On-Going Job" value={d.kpis.onGoingJob} icon={Activity} />
            <Kpi label="Completed Job" value={d.kpis.completedJob} icon={CheckCircle2} />
            <Kpi label="Pending To SC" value={d.kpis.pendingToSc} icon={Hourglass} />
            <Kpi label="Sent for Payment" value={d.kpis.sentForPayment} icon={Send} />
            <Kpi label="Paid" value={d.kpis.paid} icon={Wallet} />
          </div>

          {/* One box around both month series.
          
              They are the same question asked twice — what came in, month by
              month, in counts and then in ringgit — and a border between them
              said they were separate readings. Sharing the panel also gives
              each chart the 16px the second border and its padding were
              taking. */}
          <Panel
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              gap: 10,
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <PanelTitle>PO Received vs Claim Submission vs SC Submission</PanelTitle>
              <BarChart
                width={385}
                height={BOTTOM_CHART_H}
                data={poVsClaim}
                margin={{ top: 22, right: 6, left: -14, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="2 3" stroke={LINE} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ ...axis, fontSize: 7.5 }}
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                  angle={-90}
                  textAnchor="end"
                  height={34}
                />
                <YAxis tick={axis} tickLine={false} axisLine={false} />
                <Bar dataKey="poCount" name="PO Count" fill={INK} isAnimationActive={false}>
                  <LabelList dataKey="poCount" content={barTopLabel({ fill: MUTED, halo: PANEL })} />
                </Bar>
                <Bar
                  dataKey="submissionCount"
                  name="Invoice Count"
                  fill={TEAL}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="submissionCount"
                    content={barTopLabel({ fill: TEAL, halo: PANEL })}
                  />
                </Bar>
                {/* The ramp's mid step: a third green, told apart from the
                    teal beside it, as on the dashboard. */}
                <Bar dataKey="scCount" name="SC Count" fill={SC_BAR} isAnimationActive={false}>
                  <LabelList dataKey="scCount" content={barTopLabel({ fill: MUTED, halo: PANEL })} />
                </Bar>
              </BarChart>
              <DarkLegend
                items={[
                  ["PO Count", INK],
                  ["Invoice Count", TEAL],
                  ["SC Count", SC_BAR],
                ]}
              />
            </div>

            {/* A hairline rather than a second box: the charts still read as
                one panel, with a line saying where each ends. */}
            <div style={{ width: 1, background: LINE }} />

            <div style={{ flex: 1, minWidth: 0 }}>
              <PanelTitle>Contract Net Transaction</PanelTitle>
              <ComposedChart
                width={385}
                height={BOTTOM_CHART_H}
                data={net}
                margin={{ top: 12, right: 8, left: 4, bottom: 0 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={TEAL} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={TEAL} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="2 3" stroke={LINE} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ ...axis, fontSize: 7.5 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={14}
                />
                <YAxis
                  tick={axis}
                  tickLine={false}
                  axisLine={false}
                  width={46}
                  tickFormatter={(v: number) => MYR(v)}
                />
                <Area
                  type="monotone"
                  dataKey="invoiceAmount"
                  name="Invoice Amount"
                  stroke={TEAL}
                  strokeWidth={1.6}
                  fill={`url(#${gradientId})`}
                  isAnimationActive={false}
                >
                  <LabelList dataKey="invoiceAmount" content={pointLabel({ fill: TEAL, halo: PANEL, placement: "below", fontSize: 6 })} />
                </Area>
                <Line
                  type="monotone"
                  dataKey="poValue"
                  name="PO Value"
                  stroke={INK}
                  strokeWidth={1.4}
                  dot={false}
                  isAnimationActive={false}
                >
                  <LabelList dataKey="poValue" content={pointLabel({ fill: INK, halo: PANEL, placement: "above", fontSize: 6 })} />
                </Line>
              </ComposedChart>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  justifyContent: "center",
                  marginTop: 2,
                }}
              >
                {[
                  ["PO Value", INK],
                  ["Invoice Amount", TEAL],
                ].map(([label, colour]) => (
                  <span
                    key={label}
                    style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: colour,
                        display: "inline-block",
                      }}
                    />
                    <span style={{ fontSize: 8.5, color: MUTED }}>{label}</span>
                  </span>
                ))}
              </div>
            </div>

            <div style={{ width: 1, background: LINE }} />

            {/* PO booked per Section — the free-text field the SRF list now
                shows, not the Sub-CTR. Vertical bars: the sections are a
                ranking, and columns on a shared baseline are compared more
                directly than rows. */}
            <div style={{ width: 262, flexShrink: 0 }}>
              <PanelTitle>PO Amount by Section</PanelTitle>
              {sectionPo.length === 0 ? (
                <p
                  style={{
                    fontSize: 10,
                    color: MUTED,
                    textAlign: "center",
                    padding: "40px 0",
                  }}
                >
                  No data
                </p>
              ) : (
                <BarChart
                  width={262}
                  height={BOTTOM_CHART_H}
                  data={sectionPo}
                  margin={{ top: 28, right: 4, left: -6, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="2 3" stroke={LINE} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ ...axis, fontSize: 7 }}
                    tickLine={false}
                    axisLine={false}
                    interval={0}
                    angle={-90}
                    textAnchor="end"
                    height={46}
                  />
                  <YAxis
                    tick={axis}
                    tickLine={false}
                    axisLine={false}
                    width={44}
                    tickFormatter={(v: number) => MYR(v)}
                  />
                  <Bar dataKey="value" isAnimationActive={false}>
                    {sectionPo.map((r, i) => (
                      <Cell key={r.name} fill={greenRamp(sectionPo.length)[i]} />
                    ))}
                    <LabelList dataKey="value" content={barTopLabel({ fill: MUTED, halo: PANEL, fontSize: 6.5, format: compactAmount })} />
                  </Bar>
                </BarChart>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </Sheet>
  ) : null;

  /**
   * Page two: the stages, whole-page.
   *
   * The same chart the Analysis tab's Cumulative Value tab carries — four
   * cumulative curves and the per-stage totals under them — which is why it
   * earns a sheet rather than a corner of page one: read vertically the gap
   * between two curves is value that has cleared one stage and not the next,
   * and that is unreadable at a quarter of a page.
   */
  /**
   * The projection, carried a year past the last month with data.
   *
   * The same one-step-ahead Holt estimate the Analysis tab's Forecast vs
   * Actual draws, through the same helper — so the sheet cannot disagree with
   * the screen about what the trend says. The horizon is set by handing the
   * helper a contract end twelve months after the last actual, which is how it
   * takes a horizon at all.
   *
   * It is plotted against the PO curve: both are cumulative PO value, so the
   * projection continues the line it belongs to rather than floating over the
   * stack.
   */
  const projection = (() => {
    const monthly = d?.netTransactionMonthly ?? [];
    if (monthly.length === 0) return [];
    const last = monthly[monthly.length - 1].month;
    const [y, m] = last.split("-").map(Number);
    const end = new Date(y, m - 1 + 12, 1);
    return buildHoltSeries(
      monthly,
      `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-01`,
    );
  })();

  /**
   * The stage curves and the projection on one axis.
   *
   * Merged by month rather than concatenated: the projection runs past the
   * last stage month, and a month either series is missing has to exist as a
   * row with nulls in it or Recharts drops the x position entirely.
   */
  const stageRows = (() => {
    const byMonth = new Map<string, any>();
    for (const r of sCurve.data?.series ?? []) byMonth.set(r.month, { ...r });
    for (const r of projection) {
      const row = byMonth.get(r.month) ?? {
        month: r.month,
        po: null,
        srf: null,
        sc: null,
        payment: null,
      };
      row.projected = r.holt;
      // ±10% of the projection, drawn as an error bar on each month.
      row.projectedErr = r.holt == null ? null : Math.abs(r.holt) * 0.1;
      // The same ±10% as a range, for the shaded band along the error bars.
      row.projectedBand =
        r.holt == null ? null : [r.holt - row.projectedErr, r.holt + row.projectedErr];
      byMonth.set(r.month, row);
    }
    return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  })();

  const sheetTwo =
    d && sCurve.data && !sCurveEmpty ? (
      <Sheet title={title} today={today} subject="CONTRACT PROJECTION AND DOCUMENT PROGRESS">
        <Panel style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <PanelTitle>Cumulative Value by Stage</PanelTitle>
          <ComposedChart
            width={1064}
            height={STAGE_CHART_H}
            data={stageRows}
            margin={{ top: 8, right: 16, left: 8, bottom: 0 }}
          >
            {/* One gradient per stage, ids unique to this render — see the
                note on gradientId; a hard-coded one would leave the print
                copy's fills pointing at the preview's hidden defs. */}
            <defs>
              {STAGES.map((st) => (
                <linearGradient
                  key={st.key}
                  id={`${gradientId}-${st.key}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={st.colour} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={st.colour} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="2 3" stroke={LINE} vertical={false} />
            <XAxis
              dataKey="month"
              tickFormatter={monthLabel}
              tick={{ ...axis, fontSize: 8.5 }}
              tickLine={false}
              axisLine={false}
              minTickGap={18}
            />
            <YAxis
              tick={axis}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v: number) => MYR(v)}
            />
            {STAGES.map((st) => (
              <Area
                key={st.key}
                type="monotone"
                dataKey={st.key}
                name={st.name}
                stroke={st.colour}
                fill={`url(#${gradientId}-${st.key})`}
                strokeWidth={2}
                // A dot under every labelled figure, so the stem has something
                // to land on; the unlabelled months stay clean.
                dot={{ r: 1.6, fill: st.colour, strokeWidth: 0 }}
                // A curve is null until its first value; joining across that
                // would draw it back to the start of the axis.
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
            {/* The projection, white and unfilled: it is the one line here
                that is not a measurement, and white is the only colour on this
                sheet not already spoken for by a stage. Dashed for the same
                reason — a solid white line among four solid coloured ones
                would read as a fifth stage. */}
            {/* The ±10% band, shaded between the error bars' ends, drawn
                under the projection line. */}
            <Area
              type="monotone"
              dataKey="projectedBand"
              stroke="none"
              fill={INK}
              fillOpacity={0.12}
              connectNulls
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="projected"
              name="Projected Amount"
              stroke={INK}
              strokeWidth={1.6}
              strokeDasharray="5 3"
              dot={false}
              connectNulls
              isAnimationActive={false}
            >
              <ErrorBar
                dataKey="projectedErr"
                direction="y"
                width={4}
                stroke={INK}
                strokeWidth={1}
                strokeOpacity={0.7}
              />
            </Line>
            {/* Last, so the figures sit over every curve rather than under
                the ones drawn after them. */}
            <Customized component={(p: any) => <StageLabels {...p} rows={stageRows} />} />
          </ComposedChart>

          {/* What each curve ended at, and how many SRFs built it — a curve
              that stops early is a stage nothing has reached yet rather than
              a gap in the chart. */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 8,
              marginTop: 8,
            }}
          >
            {STAGES.map((st) => (
              <div
                key={st.key}
                style={{
                  background: "#05090A",
                  border: `1px solid ${INK}`,
                  borderRadius: 10,
                  padding: "8px 10px",
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontSize: 9.5,
                    fontWeight: 700,
                    color: st.colour,
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      background: st.colour,
                      display: "inline-block",
                    }}
                  />
                  {st.name}
                </p>
                <p
                  style={{
                    margin: "3px 0 0",
                    fontSize: 19,
                    fontWeight: 800,
                    color: INK,
                    lineHeight: 1.1,
                  }}
                >
                  {MYR(sCurve.data!.totals[st.key])}
                </p>
                <p style={{ margin: "2px 0 0", fontSize: 8.5, color: MUTED }}>
                  {sCurve.data!.counts[st.key]} SRFs · {st.note}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      </Sheet>
    ) : null;

  /**
   * Page three: Utilisation By Section — the dashboard tab, at print size.
   * The three ranked charts across the top, the months under them. Left off
   * when no SRF in scope has a Section, rather than printed as four "No data"
   * panels.
   */
  const utilisation = d?.sectionUtilisation ?? [];
  const monthly = buildSectionMonthly(d?.sectionMonthly ?? []);
  const monthlyShades = greenRamp(monthly.groups.length);
  const monthlyLabels = sectionMonthlyLabels({
    ink: INK,
    halo: PANEL,
    format: MYR,
    fontSize: 7.5,
    stackTotal: monthly.stackTotal,
  });
  const monthlyRows = monthly.rows.map((r) => ({ ...r, label: monthLabel(String(r.month)) }));
  const barsW = Math.floor((CANVAS_W - 16 - 12) / 3) - 18;
  const barsH = SECTION_BARS_H - 36;

  const sheetThree =
    d && utilisation.length > 0 ? (
      <Sheet title={title} today={today} subject="UTILISATION BY SECTION">
        <div style={{ display: "flex", gap: 6, height: SECTION_BARS_H }}>
          <DarkSectionBars
            title="Ongoing SRF per Section"
            rows={utilisation.map((r) => ({ section: r.section, value: r.ongoing }))}
            format={(n) => n.toLocaleString("en-MY")}
            width={barsW}
            height={barsH}
          />
          <DarkSectionBars
            title="Pending SC Submission per Section"
            rows={utilisation.map((r) => ({ section: r.section, value: r.pendingScAmount ?? 0 }))}
            format={MYR}
            width={barsW}
            height={barsH}
          />
          <DarkSectionBars
            title="Total PO Value per Section"
            rows={utilisation.map((r) => ({ section: r.section, value: r.po }))}
            format={MYR}
            width={barsW}
            height={barsH}
          />
        </div>
        <Panel style={{ height: SECTION_MONTHLY_PANEL_H }}>
          <PanelTitle>{`PO Value and SC Value per Month, by Section (latest ${SECTION_MONTHLY_MONTHS} months)`}</PanelTitle>
          {monthlyRows.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED, textAlign: "center", padding: "60px 0" }}>
              No data
            </p>
          ) : (
            <>
              <BarChart
                width={CANVAS_W - 16 - 18}
                // Panel padding and title, then room for a legend that wraps to
                // two lines with seven entries, and the two-line note.
                height={SECTION_MONTHLY_PANEL_H - 18 - 16 - 62}
                data={monthlyRows}
                margin={{ top: 14, right: 8, left: 4, bottom: 0 }}
                barGap={2}
              >
                <CartesianGrid strokeDasharray="2 3" stroke={LINE} vertical={false} />
                <XAxis dataKey="label" tick={{ ...axis }} tickLine={false} axisLine={false} />
                <YAxis
                  tick={axis}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                  tickFormatter={(v: number) => MYR(v)}
                />
                {monthly.groups.map((g, i) => (
                  <Bar
                    key={`po_${i}`}
                    stackId="po"
                    dataKey={`po_${i}`}
                    fill={monthlyShades[i]}
                    isAnimationActive={false}
                  >
                    <LabelList content={monthlyLabels.segmentLabel} />
                    {i === monthly.groups.length - 1 && (
                      <LabelList content={monthlyLabels.stackLabel("po")} />
                    )}
                  </Bar>
                ))}
                {monthly.groups.map((g, i) => (
                  <Bar
                    key={`sc_${i}`}
                    stackId="sc"
                    dataKey={`sc_${i}`}
                    fill={monthlyShades[i]}
                    fillOpacity={0.5}
                    stroke={TEAL}
                    strokeWidth={0.75}
                    isAnimationActive={false}
                  >
                    <LabelList content={monthlyLabels.segmentLabel} />
                    {i === monthly.groups.length - 1 && (
                      <LabelList content={monthlyLabels.stackLabel("sc")} />
                    )}
                  </Bar>
                ))}
              </BarChart>
              <DarkLegend
                items={monthly.groups.map((g, i) => [
                  `${g}  PO ${MYR(monthly.groupTotals[i].po)} · SC ${MYR(monthly.groupTotals[i].sc)}`,
                  monthlyShades[i],
                ])}
              />
              <p style={{ fontSize: 8, color: MUTED, textAlign: "center", margin: "2px 0 0" }}>
                In each month the solid bar is PO value (by job start month) and the lighter bar
                beside it is SC value (invoice amount of those SRFs with an SC submitted), both by SRF start month. SRFs with no
                Section are not shown.
              </p>
            </>
          )}
        </Panel>
      </Sheet>
    ) : null;

  /**
   * The Pending SC list, as many sheets as it takes at PENDING_ROWS_PER_SHEET
   * a page — a list is only useful whole. Ordered as described at the sort
   * below. Left off entirely when nothing is pending.
   */
  // Grouped by contract (only matters when the report covers more than one),
  // then by closure date, earliest first. SRFs without a closure date follow
  // the dated ones within their contract, oldest invoice first — the order
  // the endpoint itself uses. The dashboard page's own table keeps the
  // endpoint's order; this sort is the report's alone.
  const pendingRows = [...(pendingSc.data ?? [])].sort((a, b) => {
    const byContract = a.contractTitle.localeCompare(b.contractTitle);
    if (byContract !== 0) return byContract;
    const ta = a.srfClosureDate ? new Date(a.srfClosureDate).getTime() : NaN;
    const tb = b.srfClosureDate ? new Date(b.srfClosureDate).getTime() : NaN;
    const hasA = !isNaN(ta);
    const hasB = !isNaN(tb);
    if (hasA !== hasB) return hasA ? -1 : 1;
    if (hasA && ta !== tb) return ta - tb;
    return (b.daysWaiting ?? -1) - (a.daysWaiting ?? -1);
  });
  const pendingPages: PendingScRow[][] = [];
  for (let i = 0; i < pendingRows.length; i += PENDING_ROWS_PER_SHEET)
    pendingPages.push(pendingRows.slice(i, i + PENDING_ROWS_PER_SHEET));
  const pendingTotal = pendingRows.reduce((t, r) => t + (r.invoiceAmount || 0), 0);
  const cell: React.CSSProperties = {
    padding: "0 6px",
    height: 20,
    borderBottom: `1px solid ${LINE}`,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontSize: 9,
  };
  const head: React.CSSProperties = {
    ...cell,
    height: 22,
    fontWeight: 700,
    color: MUTED,
    textAlign: "left",
    background: "#0E1415",
  };
  const pendingSheets = d
    ? pendingPages.map((page, p) => (
        <Sheet key={`pending-${p}`} title={title} today={today} subject="PENDING SERVICE CONFIRMATION">
          <Panel style={{ flex: 1, minHeight: 0 }}>
            <PanelTitle>
              {`Pending Service Confirmation (${pendingRows.length})`}
              {pendingPages.length > 1 ? ` — page ${p + 1} of ${pendingPages.length}` : ""}
            </PanelTitle>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                tableLayout: "fixed",
                color: INK,
                marginTop: 4,
              }}
            >
              <colgroup>
                <col style={{ width: 190 }} />
                <col style={{ width: 96 }} />
                <col />
                <col style={{ width: 92 }} />
                <col style={{ width: 104 }} />
                <col style={{ width: 74 }} />
                <col style={{ width: 74 }} />
                <col style={{ width: 54 }} />
                <col style={{ width: 100 }} />
              </colgroup>
              <thead>
                <tr>
                  <th style={head}>Contract</th>
                  <th style={head}>SRF Ref</th>
                  <th style={head}>Description</th>
                  <th style={head}>Section</th>
                  <th style={head}>Invoice No</th>
                  <th style={{ ...head, textAlign: "center" }}>Invoice Date</th>
                  <th style={{ ...head, textAlign: "center" }}>Closure Date</th>
                  <th style={{ ...head, textAlign: "center" }}>Waiting</th>
                  <th style={{ ...head, textAlign: "right" }}>Invoice Amount</th>
                </tr>
              </thead>
              <tbody>
                {page.map((r) => (
                  <tr key={r.id}>
                    <td style={{ ...cell, color: MUTED }}>{r.contractTitle}</td>
                    <td style={{ ...cell, color: TEAL, fontWeight: 700 }}>{r.srfReference ?? "—"}</td>
                    <td style={cell}>{r.description ?? "—"}</td>
                    <td style={{ ...cell, color: MUTED }}>{r.sectionFreeText ?? "—"}</td>
                    <td style={{ ...cell, color: MUTED }}>{r.invoiceNo ?? "—"}</td>
                    <td style={{ ...cell, color: MUTED, textAlign: "center" }}>
                      {r.invoiceDate ? new Date(r.invoiceDate).toLocaleDateString("en-GB") : "—"}
                    </td>
                    <td style={{ ...cell, color: MUTED, textAlign: "center" }}>
                      {r.srfClosureDate && !isNaN(new Date(r.srfClosureDate).getTime())
                        ? new Date(r.srfClosureDate).toLocaleDateString("en-GB")
                        : (r.srfClosureDate ?? "—")}
                    </td>
                    <td style={{ ...cell, color: MUTED, textAlign: "center" }}>
                      {r.daysWaiting != null ? `${r.daysWaiting}d` : "—"}
                    </td>
                    <td style={{ ...cell, textAlign: "right", fontWeight: 700 }}>
                      {MYR(r.invoiceAmount)}
                    </td>
                  </tr>
                ))}
                {p === pendingPages.length - 1 && (
                  <tr>
                    <td colSpan={8} style={{ ...cell, borderBottom: "none", textAlign: "right", fontWeight: 700, color: TEAL }}>
                      Total
                    </td>
                    <td style={{ ...cell, borderBottom: "none", textAlign: "right", fontWeight: 800 }}>
                      {MYR(pendingTotal)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Panel>
        </Sheet>
      ))
    : [];

  const chosenOne = sheets.includes("one") ? sheetOne : null;
  const chosenTwo = sheets.includes("two") ? sheetTwo : null;
  const chosenThree = sheets.includes("three") ? sheetThree : null;
  const chosenPending = sheets.includes("pending") ? pendingSheets : [];
  const extras = extraSheets ?? [];
  const sheetCount =
    (chosenOne ? 1 : 0) +
    (chosenTwo ? 1 : 0) +
    (chosenThree ? 1 : 0) +
    chosenPending.length +
    extras.length +
    (trailingSheets?.length ?? 0);

  const sheet = (
    <SheetHeaderContext.Provider
      value={{
        headline: headline ?? "COMMERCIAL SUMMARY DASHBOARD",
        contracts: contractNames ?? [],
      }}
    >
      {extraSheetsFirst && extras}
      {chosenOne}
      {chosenTwo}
      {chosenThree}
      {chosenPending}
      {!extraSheetsFirst && extras}
      {trailingSheets}
    </SheetHeaderContext.Provider>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setGenerated(false);
      }}
    >
      <DialogContent className="max-w-5xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Export Report</DialogTitle>
          <DialogDescription>
            {description ??
              'The dashboard as dark landscape sheets. Use "Save as PDF" in the print dialog.'}
          </DialogDescription>
        </DialogHeader>

        {summary.isError ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-semibold text-destructive">
              Couldn't load the dashboard data
            </p>
            <p className="text-xs text-muted-foreground">
              {summary.error instanceof Error
                ? summary.error.message
                : "Unknown error"}
            </p>
            <Button variant="outline" size="sm" onClick={() => summary.refetch()}>
              Try again
            </Button>
          </div>
        ) : !generated ? (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <FileText className="w-10 h-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground text-center max-w-md">
              Dark landscape sheets: status rings, the eight counts, job type by
              month, PO against claims and SCs, the net transaction curve, the
              stage curves, Utilisation By Section and the Pending SC list.
            </p>
            <Button
              onClick={() => setGenerated(true)}
              disabled={summary.isLoading || pendingSc.isLoading || !d}
              className="gap-2"
            >
              {summary.isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              Build sheet
            </Button>
          </div>
        ) : (
          <>
            <div className="flex justify-end">
              <Button onClick={printSheet} className="gap-2">
                <Printer className="w-4 h-4" /> Print / Save as PDF
              </Button>
            </div>
            <div className="border border-border rounded-lg overflow-auto bg-black p-3">
              {/* Every sheet, stacked, at the scale the dialog has room for.
                  The height has to count the sheets that are actually there —
                  page two is dropped when no stage has any value, page three
                  when no SRF has a Section, the Pending SC pages when nothing
                  is pending — or the preview leaves empty scroll under it. */}
              <div
                style={{
                  transform: "scale(0.78)",
                  transformOrigin: "top left",
                  width: CANVAS_W,
                  height: (CANVAS_H * sheetCount + 12 * (sheetCount - 1)) * 0.78,
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                {sheet}
              </div>
            </div>
            {/* Mounted off-screen at full size; the print stylesheet is what
                reveals it, exactly as every other printable document here. */}
            {createPortal(
              <div
                className="commercial-dark-print-area"
                style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  opacity: 0,
                  pointerEvents: "none",
                  zIndex: -1,
                }}
              >
                {sheet}
              </div>,
              document.body,
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
