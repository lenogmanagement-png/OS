import {
  PieChart,
  Pie,
  Cell,
  Label,
  ResponsiveContainer,
} from "recharts";
import type { LucideIcon } from "lucide-react";
import { useIsDark } from "@/lib/chart-palette";

/**
 * The commercial sheet's visual language, in one place.
 *
 * The printed export and the Analysis dashboard are the same document in two
 * media: the export is a fixed A4 composition, the dashboard is that same
 * composition responsive. Everything they share — the palette, the ramp, the
 * card treatments, the ring and the stage-label layer — lives here, so a
 * change to the look reaches both and neither can drift.
 *
 * The colours are the export's own, which were chosen for a black page. Light
 * mode is an adaptation, not a second design: the same greens, restated for
 * ink on paper-white, so the two themes read as one product rather than as two
 * skins.
 */
export type SheetPalette = {
  /** The ground the whole sheet sits on. */
  page: string;
  /** A panel's fill. */
  panel: string;
  /** Hairlines, grids, dividers. */
  line: string;
  /** The brand green at the weight this ground needs. */
  teal: string;
  /** Body text and the loudest figures. */
  ink: string;
  /** Labels, axes, anything supporting. */
  muted: string;
  /** A ring's darkest step. */
  ringDeep: string;
  /** A ring's lightest step — near the ground, never quite it. */
  ringPale: string;
  /** The fill behind a money card, and the ink on it. */
  moneyFill: string;
  moneyInk: string;
  moneyLabel: string;
  /** The fill behind a count card, and its outline. */
  countFill: string;
  countBorder: string;
  /** The projection: the one line that is not a measurement. */
  projection: string;
  /** The contract value ceiling the projection stops at. */
  ceiling: string;
  dark: boolean;
};

const DARK: Omit<SheetPalette, "dark"> = {
  page: "#0A0E0F",
  panel: "#131A1B",
  line: "#22302F",
  teal: "#19C7A5",
  ink: "#FFFFFF",
  muted: "#8FA3A2",
  ringDeep: "#0B6B55",
  ringPale: "#F2FBF8",
  moneyFill: "#FFFFFF",
  moneyInk: "#0B3B31",
  moneyLabel: "#4B6B63",
  countFill: "#05090A",
  countBorder: "#FFFFFF",
  projection: "#FFFFFF",
  ceiling: "#F87171",
};

/**
 * The same sheet for a light room.
 *
 * Three things flip and nothing else: the ground and the panels change places
 * with the ink, the greens step down to the weights that clear 4.5:1 on white,
 * and the two card treatments invert — the money cards were white on black, so
 * on white they take the brand green as a fill, and the count cards, which
 * were black outlined in white, become white outlined in green. Keeping them
 * *different from each other* is the point: the row of money and the row of
 * counts are two kinds of figure, and that is what the contrast says.
 */
const LIGHT: Omit<SheetPalette, "dark"> = {
  page: "#F4F7F6",
  panel: "#FFFFFF",
  line: "#DCE6E3",
  teal: "#0D6C54",
  ink: "#0B1F1A",
  muted: "#5C716C",
  ringDeep: "#0B6B55",
  ringPale: "#E8F6F1",
  moneyFill: "#0D6C54",
  moneyInk: "#FFFFFF",
  moneyLabel: "#BFE6DA",
  countFill: "#FFFFFF",
  countBorder: "#0D6C54",
  projection: "#334155",
  ceiling: "#B42318",
};

export function useSheetPalette(): SheetPalette {
  const dark = useIsDark();
  return { ...(dark ? DARK : LIGHT), dark };
}

/** The export is always dark, whatever the app's theme is doing. */
export const SHEET_DARK: SheetPalette = { ...DARK, dark: true };

/** Straight sRGB mix of two #rrggbb colours, `t` from 0 (a) to 1 (b). */
export function mixHex(a: string, b: string, t: number): string {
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
 * A ring's slices, or a stack's segments: the brand green stepping toward the
 * ground.
 *
 * The steps stop short of both ends — a slice at the ground colour would
 * dissolve into the panel, one at the darkest green would disappear into it on
 * a dark sheet — and they are spread across the run rather than bunched, so
 * two slices are a deep green and a pale one rather than two greens a reader
 * has to hold side by side to tell apart.
 */
export function greenRamp(n: number, p: SheetPalette): string[] {
  if (n <= 1) return [p.teal];
  return Array.from({ length: n }, (_, i) =>
    mixHex(p.ringDeep, p.ringPale, (i / (n - 1)) * 0.92),
  );
}

/** Money, short enough for a card or an axis tick. */
export function sheetMoney(n: number | null | undefined): string {
  if (n == null) return "—";
  if (Math.abs(n) >= 1_000_000) return `RM${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `RM${(n / 1_000).toFixed(2)}K`;
  return `RM${Math.round(n)}`;
}

/** "2026-03" → "Mar 26". */
export function sheetMonth(ym: string): string {
  const [y, m] = String(ym).split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}

/**
 * The four stages money passes through, in the order it passes them.
 *
 * Not the green ramp: these are four series read against each other on one
 * plot, where a ramp says "more" rather than "different".
 */
export function sheetStages(p: SheetPalette) {
  return [
    {
      key: "po" as const,
      name: "PO Received",
      colour: p.dark ? "#6BB7E8" : "#1B5E8C",
      note: "SRF start date · PO value",
    },
    {
      key: "srf" as const,
      name: "SRF Submitted",
      colour: p.dark ? "#19C7A5" : "#0D6C54",
      note: "Closure date · same amount",
    },
    {
      key: "sc" as const,
      name: "SC Submitted",
      colour: p.dark ? "#E9B949" : "#B97309",
      note: "SC submission date · invoice amount",
    },
    {
      key: "payment" as const,
      name: "Payment Received",
      colour: p.dark ? "#B79CE8" : "#6B4C9A",
      note: "Expected payment date · received only",
    },
  ];
}

/* ── Pieces ───────────────────────────────────────────────────────────────── */

export function SheetPanel({
  p,
  children,
  style,
}: {
  p: SheetPalette;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: p.panel,
        border: `1px solid ${p.line}`,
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

export function SheetPanelTitle({
  p,
  children,
  as: Tag = "p",
}: {
  p: SheetPalette;
  children: React.ReactNode;
  as?: "p" | "h3";
}) {
  return (
    <Tag
      style={{
        fontSize: 11,
        fontWeight: 700,
        color: p.ink,
        textAlign: "center",
        margin: "0 0 2px",
      }}
    >
      {children}
    </Tag>
  );
}

/**
 * A money total: filled, with its subject in a disc at the left.
 *
 * Filled rather than outlined, because the counts below it are outlined — the
 * two rows are different kinds of figure and the treatment is what says so.
 */
export function SheetMoneyCard({
  p,
  label,
  value,
  icon: Icon,
  detail,
  href,
  onClick,
}: {
  p: SheetPalette;
  label: string;
  value: string;
  icon: LucideIcon;
  detail?: string;
  /** On screen these open the SRFs behind them; on paper they are plain. */
  href?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span
        className={detail ? "hidden min-[360px]:grid" : undefined}
        style={{
          width: 26,
          height: 26,
          borderRadius: 999,
          background: p.dark ? "#19C7A524" : "#FFFFFF2E",
          color: p.dark ? p.ringDeep : "#FFFFFF",
          display: detail ? undefined : "grid",
          placeItems: "center",
          flexShrink: 0,
        }}
        aria-hidden
      >
        <Icon size={15} strokeWidth={2.2} />
      </span>
      <div style={{ minWidth: 0, flex: 1, textAlign: "center" }}>
        <p
          className={detail ? "text-[13px] min-[400px]:text-[15px] sm:text-lg" : undefined}
          style={{
            fontSize: detail ? undefined : 18,
            fontWeight: 800,
            color: p.moneyInk,
            margin: 0,
            lineHeight: 1.1,
            overflowWrap: detail ? "anywhere" : undefined,
          }}
        >
          {value}
        </p>
        <p
          style={{
            fontSize: 8.5,
            color: p.moneyLabel,
            margin: "2px 0 0",
            fontWeight: 600,
          }}
        >
          {label}
        </p>
        {detail && (
          <p style={{ fontSize: 8.5, color: p.moneyLabel, margin: "2px 0 0", lineHeight: 1.3 }}>
            {detail}
          </p>
        )}
      </div>
    </>
  );
  const style: React.CSSProperties = {
    background: p.moneyFill,
    border: `2px solid ${p.teal}`,
    borderRadius: 10,
    padding: "7px 9px",
    display: "flex",
    alignItems: "center",
    gap: 8,
    boxShadow: p.dark
      ? "0 3px 10px rgba(0,0,0,0.45)"
      : "0 1px 3px rgba(11,59,49,0.18)",
  };
  if (onClick) return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...style, width: "100%", cursor: "pointer", font: "inherit" }}
      title={label}
      aria-haspopup="dialog"
    >
      {body}
    </button>
  );
  if (!href) return <div style={style}>{body}</div>;
  return (
    <a href={href} style={{ ...style, textDecoration: "none" }} title={label}>
      {body}
    </a>
  );
}

/** One of the counts: outlined, with its glyph on the label's line. */
export function SheetKpi({
  p,
  label,
  value,
  icon: Icon,
  href,
  onClick,
}: {
  p: SheetPalette;
  label: string;
  value: number | string;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <p
        style={{
          fontSize: 9,
          color: p.teal,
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
          color: p.ink,
          margin: "1px 0 0",
          lineHeight: 1,
        }}
      >
        {typeof value === "number" ? value.toLocaleString("en-MY") : value}
      </p>
    </>
  );
  const style: React.CSSProperties = {
    background: p.countFill,
    border: `1px solid ${p.countBorder}`,
    borderRadius: 10,
    padding: "5px 4px",
    textAlign: "center",
    display: "block",
  };
  if (onClick) return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...style, width: "100%", cursor: "pointer", font: "inherit" }}
      title={label}
      aria-haspopup="dialog"
    >
      {body}
    </button>
  );
  if (!href) return <div style={style}>{body}</div>;
  return (
    <a href={href} style={{ ...style, textDecoration: "none" }} title={label}>
      {body}
    </a>
  );
}

/**
 * A status split as a ring: the population in the hole, each slice's figure on
 * a leader out to it, and a legend that only says which colour is which.
 *
 * The radii are percentages so one implementation serves both media — fixed
 * width on the sheet, measured width on the dashboard — and the leader is
 * drawn by the label renderer rather than by Recharts, which ends its own
 * label lines at an offset of its choosing and so never quite meets a custom
 * label.
 */
export function SheetDonut({
  p,
  title,
  data,
  width,
  height = 200,
  onSlice,
}: {
  p: SheetPalette;
  title: string;
  data: { name: string; value: number }[];
  /** Fixed width for the printed sheet; omitted, the chart measures itself. */
  width?: number;
  height?: number;
  /** Given a segment's name, where clicking it leads. Omitted = inert. */
  onSlice?: (name: string) => void;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const shown = data.filter((d) => d.value > 0);
  const ramp = greenRamp(data.length, p);
  const hueOf = (name: string) =>
    ramp[data.findIndex((x) => x.name === name)] ?? p.teal;

  const RAD = Math.PI / 180;
  const sliceLabel = (props: any) => {
    const { cx, cy, midAngle, outerRadius, value, percent } = props;
    const cos = Math.cos(-midAngle * RAD);
    const sin = Math.sin(-midAngle * RAD);
    const right = cos >= 0;
    const x0 = cx + (outerRadius + 1) * cos;
    const y0 = cy + (outerRadius + 1) * sin;
    const x1 = cx + (outerRadius + 11) * cos;
    const y1 = cy + (outerRadius + 11) * sin;
    const x2 = x1 + (right ? 7 : -7);
    return (
      <g>
        <polyline
          points={`${x0},${y0} ${x1},${y1} ${x2},${y1}`}
          fill="none"
          stroke={p.muted}
          strokeWidth={1}
        />
        <text
          x={x2 + (right ? 3 : -3)}
          y={y1}
          fill={p.ink}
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

  const pie = (
    <PieChart>
      <Pie
        data={shown}
        dataKey="value"
        nameKey="name"
        cx="50%"
        cy="50%"
        // Percentages, so the ring fills whatever box it is given while
        // leaving the leaders their room.
        innerRadius="27%"
        outerRadius="52%"
        startAngle={90}
        endAngle={-270}
        stroke="none"
        isAnimationActive={false}
        label={sliceLabel}
        labelLine={false}
        className={onSlice ? "cursor-pointer" : undefined}
        onClick={(entry: any) => {
          const name = entry?.name ?? entry?.payload?.name;
          if (onSlice && name) onSlice(String(name));
        }}
      >
        {shown.map((d) => (
          <Cell key={d.name} fill={hueOf(d.name)} />
        ))}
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
                  fill={p.ink}
                  fontSize={21}
                  fontWeight={800}
                >
                  {total}
                </text>
                <text
                  x={cx}
                  y={cy + 12}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={p.muted}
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
  );

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <SheetPanelTitle p={p}>{title}</SheetPanelTitle>
      {total === 0 ? (
        <p
          style={{
            fontSize: 10,
            color: p.muted,
            textAlign: "center",
            padding: "28px 0",
          }}
        >
          No data
        </p>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "center" }}>
            {width == null ? (
              <div style={{ width: "100%", height }}>
                <ResponsiveContainer width="100%" height="100%">
                  {pie}
                </ResponsiveContainer>
              </div>
            ) : (
              <div style={{ width, height }}>
                <ResponsiveContainer width={width} height={height}>
                  {pie}
                </ResponsiveContainer>
              </div>
            )}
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
                <span style={{ fontSize: 8.5, color: p.muted }}>{d.name}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The key under a sheet chart, in the same hand as the donut's: a dot per
 * series (a dash for a line series) and the name in muted type, centred and
 * wrapping.
 */
export function SheetLegend({
  p,
  items,
}: {
  p: SheetPalette;
  items: { name: string; colour: string; line?: boolean }[];
}) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        columnGap: 10,
        rowGap: 2,
        marginTop: 4,
      }}
    >
      {items.map((it) => (
        <span
          key={it.name}
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        >
          <span
            style={{
              width: it.line ? 12 : 7,
              height: it.line ? 2 : 7,
              borderRadius: 999,
              background: it.colour,
              display: "inline-block",
            }}
          />
          <span style={{ fontSize: 8.5, color: p.muted }}>{it.name}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Every month's figure on every stage, laid out so no two collide.
 *
 * Drawn as one layer rather than as four `LabelList`s because the collisions
 * are BETWEEN the series: a LabelList only knows its own points, so four of
 * them independently place a figure above each point and four figures land on
 * top of each other wherever the curves run close. Given the axis scales by
 * Recharts' `Customized`, this can see all four values at a month at once.
 *
 * Within a month the labels are laid out top down, each pushed below the one
 * above it if it would overlap, keeping a stem back to its own point; and each
 * is painted with a halo of the ground behind it, so one that does cross a
 * curve stays legible rather than merging into the line.
 */
export function SheetStageLabels(props: any) {
  const { xAxisMap, yAxisMap, offset, rows, p, stages, projectionLabel, ceilingLabel } = props;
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
        const points = stages
          .map((st: any) => ({ st, value: row[st.key] }))
          .filter((q: any) => q.value != null)
          .map((q: any) => ({ ...q, y: yAxis.scale(q.value) }))
          .sort((a: any, b: any) => a.y - b.y);

        let lowest = -Infinity;
        return points.map((q: any) => {
          const y = Math.max(q.y - STEM - 3, lowest + MIN_GAP);
          lowest = y;
          return (
            <g key={`${i}-${q.st.key}`}>
              <line
                x1={px}
                y1={q.y - 2}
                x2={px}
                y2={y + 2}
                stroke={q.st.colour}
                strokeWidth={0.7}
                opacity={0.8}
              />
              <text
                x={px}
                y={y}
                textAnchor="middle"
                fontSize={6.5}
                fontWeight={700}
                fill={q.st.colour}
                stroke={p.page}
                strokeWidth={2}
                paintOrder="stroke"
              >
                {sheetMoney(q.value)}
              </text>
            </g>
          );
        });
      })}

      {projectionLabel && (
        <ProjectionKey
          x={(offset?.left ?? 0) + 10}
          // Top left: the curves all rise to the right, so it stays clear
          // of them, and sits under the ceiling line when that tops the axis.
          y={(offset?.top ?? 0) + 22}
          text={projectionLabel}
          ceilingText={ceilingLabel}
          ground={p.page}
          ink={p.ink}
          line={p.projection}
          ceiling={p.ceiling}
        />
      )}
    </g>
  );
}

/**
 * The projection's key, inside the plot on the left: the dashed line with its
 * rate and horizon, the shaded range, and the contract value ceiling when the
 * chart has one. The four stages are named by the cards under the chart; these
 * are the only marks with nothing else to name them. Shared by the dashboard
 * and the dark PDF report so the two say the same thing.
 */
export function ProjectionKey({
  x,
  y,
  text,
  ceilingText,
  ground,
  ink,
  line,
  ceiling,
}: {
  x: number;
  y: number;
  text: string;
  ceilingText?: string | null;
  ground: string;
  ink: string;
  line: string;
  ceiling: string;
}) {
  const rows = ceilingText ? 2 : 1;
  // 7.5px text runs at about 3.9px a character; the swatch takes 24.
  const width = 32 + 3.9 * Math.max(text.length, ceilingText?.length ?? 0);
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x={-4} y={-11} width={width} height={rows * 14 + 8} rx={4} fill={ground} opacity={0.82} />
      <rect x={0} y={-4} width={18} height={8} fill={line} fillOpacity={0.14} />
      <line x1={0} y1={0} x2={18} y2={0} stroke={line} strokeWidth={1.6} strokeDasharray="5 3" />
      <text x={24} y={0} dominantBaseline="central" fontSize={7.5} fill={ink}>
        {text}
      </text>
      {ceilingText && (
        <>
          <line x1={0} y1={14} x2={18} y2={14} stroke={ceiling} strokeWidth={1.2} strokeDasharray="6 3" />
          <text x={24} y={14} dominantBaseline="central" fontSize={7.5} fill={ink}>
            {ceilingText}
          </text>
        </>
      )}
    </g>
  );
}

/**
 * A money figure short enough to sit over a bar: "1.2M", "850K", "640".
 * The axis carries the "RM"; a label only needs the magnitude. Zero and empty
 * values return "" so no label is drawn for a month with nothing in it.
 */
export function compactAmount(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return "";
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(Math.round(v));
}

/** A count label that disappears for zero. */
export function nonZero(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) && v !== 0 ? String(v) : "";
}

/** Dark or light text, whichever reads on a given segment colour. */
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#FFFFFF";
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#0A0E0F" : "#FFFFFF";
}

/**
 * Value labels for a horizontal stacked bar chart, drawn as one layer.
 *
 * Mount inside the chart through Recharts' `Customized` so it receives the
 * axis scales. Each segment gets its value centred inside it when the number
 * fits; segments too narrow for their number have it written after the end of
 * that row's bar instead, in the segment's own colour, in stack order — so a
 * small value never sits on top of its neighbour. Leave room on the right
 * (chart margin) for those.
 */
export function StackedBarLabels(props: any) {
  const { xAxisMap, yAxisMap, rows, categoryKey, keys, colours, muted, fontSize = 7 } = props;
  const xAxis: any = Object.values(xAxisMap ?? {})[0];
  const yAxis: any = Object.values(yAxisMap ?? {})[0];
  if (!xAxis?.scale || !yAxis?.scale || !rows?.length || !keys?.length) return null;
  const band = typeof yAxis.scale.bandwidth === "function" ? yAxis.scale.bandwidth() : 0;
  if (band < fontSize) return null;
  const widthOf = (t: string) => t.length * fontSize * 0.6 + 3;

  return (
    <g pointerEvents="none">
      {rows.map((row: any, r: number) => {
        const y0 = yAxis.scale(row[categoryKey]);
        if (y0 == null || Number.isNaN(y0)) return null;
        const cy = y0 + band / 2;
        let cum = 0;
        const inside: React.ReactElement[] = [];
        const outside: { text: string; colour: string }[] = [];
        keys.forEach((k: string, i: number) => {
          const v = Number(row[k]) || 0;
          if (v <= 0) return;
          const x0 = xAxis.scale(cum);
          const x1 = xAxis.scale(cum + v);
          cum += v;
          const text = String(v);
          const colour = colours?.[i] ?? "#888888";
          if (x1 - x0 >= widthOf(text)) {
            inside.push(
              <text
                key={`${r}-${k}`}
                x={(x0 + x1) / 2}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={fontSize}
                fontWeight={700}
                fill={textOn(colour)}
              >
                {text}
              </text>,
            );
          } else {
            outside.push({ text, colour });
          }
        });
        let x = xAxis.scale(cum) + 3;
        return (
          <g key={r}>
            {inside}
            {outside.map((o, j) => {
              const el = (
                <text
                  key={`${r}-o${j}`}
                  x={x}
                  y={cy}
                  textAnchor="start"
                  dominantBaseline="central"
                  fontSize={fontSize}
                  fontWeight={700}
                  fill={textOn(o.colour) === "#0A0E0F" ? o.colour : muted ?? o.colour}
                >
                  {o.text}
                </text>
              );
              x += widthOf(o.text) + 1;
              return el;
            })}
          </g>
        );
      })}
    </g>
  );
}

/**
 * LabelList `content` for a bar: the value written vertically just above the
 * bar's top, so the labels of neighbouring bars never run into each other on a
 * dense monthly chart. Leave ~20px of top margin for the tallest bar.
 */
export function barTopLabel(opts: {
  fill: string;
  halo: string;
  fontSize?: number;
  format?: (v: unknown) => string;
}) {
  const { fill, halo, fontSize = 7, format = nonZero } = opts;
  return (props: any) => {
    const text = format(props.value);
    if (!text) return null;
    const cx = Number(props.x) + Number(props.width) / 2;
    const top = Number(props.y) - 2;
    return (
      <text
        x={cx}
        y={top}
        transform={`rotate(-90, ${cx}, ${top})`}
        textAnchor="start"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight={600}
        fill={fill}
        stroke={halo}
        strokeWidth={2}
        paintOrder="stroke"
      >
        {text}
      </text>
    );
  };
}

/**
 * LabelList `content` for a line or area point: the value just above or below
 * it, with a halo of the panel colour so it stays legible where it crosses a
 * line.
 */
export function pointLabel(opts: {
  fill: string;
  halo: string;
  placement: "above" | "below";
  fontSize?: number;
  format?: (v: unknown) => string;
}) {
  const { fill, halo, placement, fontSize = 6.5, format = compactAmount } = opts;
  return (props: any) => {
    const text = format(props.value);
    if (!text) return null;
    const y = Number(props.y) + (placement === "above" ? -5 : 8);
    return (
      <text
        x={Number(props.x)}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight={600}
        fill={fill}
        stroke={halo}
        strokeWidth={2.2}
        paintOrder="stroke"
      >
        {text}
      </text>
    );
  };
}
