/**
 * Presentation primitives for the reporting pages (HRMS and HSE MS).
 *
 * These reproduce the house style of the HR analytics report the module was
 * specified from: condensed uppercase headings with a rule, KPI tiles carrying
 * a coloured top edge, uppercase small-caps card titles, tinted table headers.
 *
 * They are kept here rather than inline in one dashboard so every reporting
 * page can adopt the same language without re-deriving it, and so the one
 * place that defines "what a KPI tile looks like" is a single file. Named
 * for the job rather than the module, because HSE MS uses them too.
 *
 * Everything is expressed in theme tokens, not the report's literal hex — the
 * source report was light-only and this app has a dark mode.
 */
import { Fragment, useState, type ReactNode } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Table2, BarChart3, SlidersHorizontal, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAccents, type AccentKey } from "@/lib/chart-palette";

/* ── Section heading ──────────────────────────────────────────────────── */

/** Uppercase condensed heading with the leading primary rule. */
export function SectionHeader({
  children,
  right,
}: {
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 border-b-2 pb-2.5 mb-4">
      <span className="w-1 h-5 rounded-sm bg-primary shrink-0" aria-hidden />
      <h2 className="font-display text-[17px] font-bold uppercase tracking-[0.14em] leading-none">
        {children}
      </h2>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

/* ── KPI tile ─────────────────────────────────────────────────────────── */

/**
 * Headline figure with a coloured top edge.
 *
 * The colour is carried by the edge *and* the value, never by the value alone
 * — the label above it always names the measure, so the tile still reads with
 * colour removed.
 */
export function KpiTile({
  label,
  value,
  sub,
  accent = "teal",
  icon,
  onClick,
  active = false,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  accent?: AccentKey;
  /** Optional glyph, shown in a tinted square beside the label. */
  icon?: ReactNode;
  /** Makes the tile a button — used where a KPI doubles as a filter. */
  onClick?: () => void;
  /** Draws the tile as the filter currently in force. Needs `onClick`. */
  active?: boolean;
}) {
  const accents = useAccents();
  const color = accents[accent];
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick
        ? { type: "button" as const, onClick, "aria-pressed": active }
        : {})}
      className={cn(
        "relative overflow-hidden bg-card border rounded-lg px-3.5 py-3.5 shadow-sm transition-shadow hover:shadow-md",
        onClick &&
          "text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && "shadow-md",
      )}
      style={active ? { borderColor: color, background: `${color}0f` } : undefined}
    >
      <span
        className="absolute inset-x-0 top-0 h-[3px]"
        style={{ background: color }}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        {icon && (
          <span
            className="shrink-0 w-7 h-7 rounded-lg grid place-items-center"
            style={{ background: `${color}1f`, color }}
            aria-hidden
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className="font-display text-[30px] font-extrabold leading-none mt-1.5 tabular-nums"
        style={{ color }}
      >
        {value}
      </p>
      {sub && <p className="text-[10px] text-muted-foreground mt-1">{sub}</p>}
    </Tag>
  );
}

/**
 * KPI row. Six-up by default, collapsing to three then two; `cols` picks a
 * narrower run for the pages that lead with three or four figures.
 */
export function KpiRow({
  children,
  cols = 6,
}: {
  children: ReactNode;
  cols?: 3 | 4 | 5 | 6;
}) {
  const wide = {
    3: "xl:grid-cols-3",
    4: "xl:grid-cols-4",
    5: "xl:grid-cols-5",
    6: "xl:grid-cols-6",
  }[cols];
  return (
    <div className={cn("grid grid-cols-2 md:grid-cols-3 gap-3", wide)}>
      {children}
    </div>
  );
}

/* ── Stat tile (centred, icon-led) ────────────────────────────────────── */

/** The satisfaction scorecard variant: centred, with a leading glyph. */
export function StatTile({
  icon,
  label,
  value,
  sub,
  accent = "teal",
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub?: string;
  accent?: AccentKey;
}) {
  const accents = useAccents();
  return (
    <div className="bg-card border rounded-lg p-4 text-center shadow-sm">
      <div className="flex justify-center text-muted-foreground mb-1.5" aria-hidden>
        {icon}
      </div>
      <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p
        className="font-display text-[26px] font-extrabold leading-none mt-1 tabular-nums"
        style={{ color: accents[accent] }}
      >
        {value}
      </p>
      {sub && <p className="text-[9px] text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

/* ── Chip ─────────────────────────────────────────────────────────────── */

/** Inline label/figure pair, for a pipeline count row. */
export function Chip({
  label,
  value,
  accent = "teal",
}: {
  label: string;
  value: ReactNode;
  accent?: AccentKey;
}) {
  const accents = useAccents();
  return (
    <div className="inline-flex items-center gap-2.5 bg-card border rounded-lg px-4 py-2.5 shadow-sm">
      <span className="text-[11px] text-muted-foreground font-medium">{label}</span>
      <span
        className="font-display text-[21px] font-extrabold leading-none tabular-nums"
        style={{ color: accents[accent] }}
      >
        {value}
      </span>
    </div>
  );
}

/* ── Progress bar ─────────────────────────────────────────────────────── */

/**
 * Spent-against-budget bar. The figures sit above the track, so the bar is
 * reinforcement rather than the only way to read the value.
 */
export function ProgressRow({
  label,
  value,
  limit,
  format,
  accent = "teal",
}: {
  label: string;
  value: number;
  limit: number;
  format: (n: number) => string;
  accent?: AccentKey;
}) {
  const accents = useAccents();
  const pct = limit > 0 ? Math.min(100, (value / limit) * 100) : 0;
  const over = limit > 0 && value > limit;
  return (
    <div className="my-2">
      <div className="flex justify-between items-baseline text-[11px] mb-1 gap-2">
        <span className="font-medium truncate">{label}</span>
        <span className="text-muted-foreground tabular-nums shrink-0">
          {format(value)} / {limit > 0 ? format(limit) : "no budget set"}
        </span>
      </div>
      <div className="h-[7px] rounded bg-muted overflow-hidden">
        <div
          className="h-full rounded transition-[width] duration-700"
          style={{
            width: `${pct}%`,
            background: over ? accents.red : accents[accent],
          }}
        />
      </div>
      {over && (
        <p className="text-[10px] mt-1" style={{ color: accents.red }}>
          Over budget by {format(value - limit)}
        </p>
      )}
    </div>
  );
}

/**
 * Compact inline meter: label, track, and the figure that made it.
 *
 * Distinct from ProgressRow, which stacks the numbers above a wider track for
 * budget-style comparisons. This one is for dense lists — activity counts,
 * checklist categories — where a dozen rows share one card.
 */
export function MeterRow({
  label,
  done,
  total,
  accent = "teal",
  /** Fill turns green once done meets total, matching the source report. */
  completeAccent = "green",
}: {
  label: string;
  done: number;
  total: number;
  accent?: AccentKey;
  completeAccent?: AccentKey;
}) {
  const accents = useAccents();
  const pct = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  const color = total > 0 && done >= total ? accents[completeAccent] : accents[accent];
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-[10px] text-muted-foreground w-[112px] shrink-0 truncate">
        {label}
      </span>
      <span className="flex-1 h-1.5 rounded bg-muted overflow-hidden">
        <span
          className="block h-full rounded transition-[width] duration-700"
          style={{ width: `${pct}%`, background: color }}
        />
      </span>
      <span className="text-[10px] text-muted-foreground tabular-nums shrink-0 text-right min-w-[42px]">
        {done}/{total}
      </span>
    </div>
  );
}

/* ── Status badge ─────────────────────────────────────────────────────── */

/**
 * Accent per status word. Keyed lowercase so "Open"/"open" both resolve, and
 * anything unrecognised falls back to a neutral outline rather than picking a
 * colour that would imply a severity the caller never stated.
 */
const STATUS_ACCENT: Record<string, AccentKey> = {
  // Lifecycle
  completed: "green",
  closed: "green",
  ongoing: "blue",
  "in progress": "blue",
  investigating: "purple",
  pending: "amber",
  open: "red",
  overdue: "red",
  // Severity / rating
  low: "green",
  medium: "amber",
  high: "orange",
  critical: "red",
  excellent: "green",
  good: "teal",
  fair: "amber",
  poor: "red",
  // Validity
  valid: "green",
  ok: "green",
  clear: "green",
  expiring: "amber",
  reorder: "amber",
  expired: "red",
  // A record missing a certificate entirely — a different state from expired,
  // and it needs a different action.
  incomplete: "orange",
  active: "red",
};

/** Pill carrying a state word, tinted from the accent set. */
export function StatusBadge({ status }: { status: string }) {
  const accents = useAccents();
  const accent = STATUS_ACCENT[status.trim().toLowerCase()];
  const color = accent ? accents[accent] : "hsl(var(--muted-foreground))";
  return (
    <span
      className="inline-block text-[10px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap border"
      style={{
        color,
        background: accent ? `${color}1a` : "hsl(var(--muted))",
        borderColor: accent ? `${color}59` : "hsl(var(--border))",
      }}
    >
      {status}
    </span>
  );
}

/* ── Indicator tile ───────────────────────────────────────────────────── */

/**
 * A single HSE indicator with an explicit Active/Clear state.
 *
 * Zero is the good outcome for every measure this renders, so the tile flips
 * to the alert accent the moment `trigger` goes above zero. `value` is what
 * gets displayed and `trigger` is what decides — they differ where the display
 * is formatted ("0.00", "Recorded") but the decision is numeric.
 */
export function IndicatorTile({
  label,
  value,
  trigger,
  icon,
  alertAccent = "red",
}: {
  label: string;
  value: ReactNode;
  trigger?: number | null;
  icon: ReactNode;
  alertAccent?: AccentKey;
}) {
  const accents = useAccents();
  const raw = trigger !== undefined ? trigger : Number(value);
  const active = Number(raw) > 0;
  const color = active ? accents[alertAccent] : accents.green;
  return (
    <div
      className="bg-card border rounded-lg p-3.5 shadow-sm flex flex-col gap-2 transition-colors"
      style={active ? { borderColor: `${color}59` } : undefined}
    >
      <span
        className="w-9 h-9 rounded-[10px] grid place-items-center"
        style={{ background: `${color}1f`, color }}
        aria-hidden
      >
        {icon}
      </span>
      <p className="text-[9px] uppercase tracking-[0.07em] leading-snug text-muted-foreground">
        {label}
      </p>
      <p
        className="font-display text-[26px] font-extrabold leading-none tabular-nums"
        style={{ color }}
      >
        {value}
      </p>
      <span>
        <StatusBadge status={active ? "Active" : "Clear"} />
      </span>
    </div>
  );
}

/* ── Mini stat grid ───────────────────────────────────────────────────── */

/**
 * The safety-index strip: many small figures inside one card, where a full
 * KPI tile each would drown the page. Any non-zero figure turns red, because
 * every measure shown here counts something that should not have happened.
 */
export function MiniStat({
  label,
  value,
  accent = "green",
}: {
  label: string;
  value: ReactNode;
  accent?: AccentKey;
}) {
  const accents = useAccents();
  const bad = Number(value) > 0;
  return (
    <div className="bg-muted/50 border rounded-lg px-3 py-2.5 flex flex-col gap-1.5">
      <span className="text-[9px] text-muted-foreground leading-snug">{label}</span>
      <span
        className="font-display text-[18px] font-extrabold leading-none tabular-nums"
        style={{ color: bad ? accents.red : accents[accent] }}
      >
        {value}
      </span>
    </div>
  );
}

/* ── Target vs actual ─────────────────────────────────────────────────── */

/** Achievement against a stated target, with the target named in text. */
export function TargetTile({
  label,
  actual,
  target,
  suffix = "%",
}: {
  label: string;
  actual: number;
  target: number;
  suffix?: string;
}) {
  const accents = useAccents();
  const color = actual >= target ? accents.green : actual >= target * 0.8 ? accents.amber : accents.red;
  return (
    <div className="bg-muted/50 border rounded-lg px-3.5 py-3">
      <p className="text-[10px] text-muted-foreground mb-2">{label}</p>
      <div className="flex items-baseline justify-between mb-1.5 gap-2">
        <span
          className="font-display text-[20px] font-extrabold leading-none tabular-nums"
          style={{ color }}
        >
          {actual}
          {suffix}
        </span>
        <span className="text-[9px] text-muted-foreground shrink-0">
          Target: {target}
          {suffix}
        </span>
      </div>
      <div className="h-[5px] rounded bg-muted overflow-hidden">
        <div
          className="h-full rounded transition-[width] duration-700"
          style={{ width: `${Math.min(100, actual)}%`, background: color }}
        />
      </div>
    </div>
  );
}

/* ── Risk matrix ──────────────────────────────────────────────────────── */

/**
 * 5×5 likelihood × severity grid. Cells carrying registered hazards are
 * filled and show the count; empty cells stay recessive so the occupied part
 * of the register is what the eye lands on. Banding follows the HIRARC
 * convention already used by the risk register page: 15+ high, 8–14 medium.
 */
export function RiskMatrix({
  cells,
}: {
  cells: { likelihood: number; severity: number; count: number }[];
}) {
  const accents = useAccents();
  const bandColor = (score: number) =>
    score >= 15 ? accents.red : score >= 8 ? accents.amber : accents.green;
  const at = (l: number, s: number) =>
    cells.find((c) => c.likelihood === l && c.severity === s)?.count ?? 0;

  return (
    <div>
      <p className="text-[9px] text-muted-foreground text-center mb-1.5">Likelihood</p>
      <div className="grid gap-[3px] justify-center" style={{ gridTemplateColumns: "auto repeat(5, 38px)" }}>
        <div />
        {[1, 2, 3, 4, 5].map((n) => (
          <div key={n} className="text-center text-[9px] text-muted-foreground py-0.5">
            {n}
          </div>
        ))}
        {[5, 4, 3, 2, 1].map((s) => (
          <Fragment key={s}>
            <div className="flex items-center justify-end pr-2 text-[9px] text-muted-foreground">
              {s}
            </div>
            {[1, 2, 3, 4, 5].map((l) => {
              const score = l * s;
              const count = at(l, s);
              const color = bandColor(score);
              return (
                <div
                  key={l}
                  title={`Likelihood ${l} × Severity ${s} = ${score}${count ? ` — ${count} hazard${count > 1 ? "s" : ""}` : ""}`}
                  className="w-[38px] h-[38px] rounded-md grid place-items-center text-[10px] font-bold tabular-nums border transition-colors"
                  style={
                    count
                      ? { background: `${color}1f`, color, borderColor: `${color}59` }
                      : {
                          background: "hsl(var(--muted))",
                          color: "hsl(var(--muted-foreground))",
                          opacity: 0.55,
                        }
                  }
                >
                  {count ? count : score}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
      <p className="text-[9px] text-muted-foreground text-center mt-1">Severity</p>
      <div className="flex flex-col gap-1 mt-2.5">
        {(
          [
            [accents.red, "15 and above — High"],
            [accents.amber, "8 to 14 — Medium"],
            [accents.green, "Below 8 — Low"],
          ] as const
        ).map(([c, lbl]) => (
          <div key={lbl} className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-sm" style={{ background: c }} aria-hidden />
            <span className="text-[9px] text-muted-foreground">{lbl}</span>
          </div>
        ))}
      </div>
      <p className="text-[9px] text-muted-foreground mt-2">
        Filled cells show the number of registered hazards; empty cells show the
        band score.
      </p>
    </div>
  );
}

/* ── Card + chart shell ───────────────────────────────────────────────── */

/** Uppercase small-caps card title, as used throughout the report. */
export function CardTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="font-display text-[12px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
      {children}
    </h3>
  );
}

/** Plain card in the report's style, for non-chart content. */
export function ReportCard({
  title,
  children,
  className,
  bodyClassName,
}: {
  title: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div className={cn("bg-card border rounded-lg p-4 shadow-sm", className)}>
      <div className="mb-3">
        <CardTitle>{title}</CardTitle>
      </div>
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

/**
 * Chart shell with a built-in table toggle. The table isn't decoration: the
 * validated light palette sits below 3:1 contrast on a near-white surface,
 * and the validator's contrast warning obliges visible relief rather than
 * being dismissable. Every chart therefore has a readable non-colour form.
 */
export function ChartCard({
  title,
  children,
  table,
  height = 200,
  className,
  aside,
}: {
  title: string;
  children: ReactNode;
  table?: ReactNode;
  height?: number;
  className?: string;
  /** Content rendered between the title and the plot — a legend or note. */
  aside?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div className={cn("bg-card border rounded-lg p-4 shadow-sm", className)}>
      <div className="flex items-center justify-between mb-3 gap-2">
        <CardTitle>{title}</CardTitle>
        {table && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[10px] gap-1 text-muted-foreground shrink-0"
            onClick={() => setShowTable((v) => !v)}
            title={showTable ? "Show chart" : "Show data table"}
          >
            {showTable ? (
              <>
                <BarChart3 className="w-3 h-3" /> Chart
              </>
            ) : (
              <>
                <Table2 className="w-3 h-3" /> Table
              </>
            )}
          </Button>
        )}
      </div>
      {aside}
      {showTable && table ? (
        <div style={{ maxHeight: height }} className="overflow-y-auto">
          {table}
        </div>
      ) : (
        <div style={{ width: "100%", height }}>{children}</div>
      )}
    </div>
  );
}

/* ── Table ────────────────────────────────────────────────────────────── */

/**
 * Compact report table: uppercase tinted header, hover tint, first column
 * left-aligned and the rest numeric-right.
 */
export function DataTable({
  cols,
  rows,
  empty = "No data yet.",
}: {
  cols: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-xs text-muted-foreground text-center py-8">{empty}</p>
    );
  }
  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr>
          {cols.map((c, i) => (
            <th
              key={c}
              className={cn(
                "font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground",
                // Opaque, not tinted: this header sticks while the body
                // scrolls under it, and a translucent fill shows the rows
                // through.
                "bg-muted border-b-2 px-2.5 py-2 text-left sticky top-0 z-10",
                i > 0 && "text-right",
              )}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-primary/[0.06]">
            {r.map((v, j) => (
              <td
                key={j}
                className={cn(
                  "px-2.5 py-2 border-b",
                  j > 0 && "text-right tabular-nums",
                )}
              >
                {v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ── Filter bar ───────────────────────────────────────────────────────── */

/**
 * One labelled filter control. Renders as a compact select with an "All"
 * option, which is the cleared state rather than a value of its own.
 */
export function FilterSelect({
  label,
  value,
  onChange,
  allLabel,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-8 w-[172px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

/** The bar the filter controls sit in, with the reset affordance. */
export function FilterBar({
  children,
  active,
  onReset,
}: {
  children: ReactNode;
  active: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3 bg-card border rounded-lg px-4 py-3 shadow-sm">
      <div className="flex items-center gap-1.5 self-center mr-1">
        <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
        <span className="font-display text-[12px] font-bold uppercase tracking-[0.12em]">
          Filters
        </span>
      </div>
      {children}
      <Button
        variant={active ? "default" : "outline"}
        size="sm"
        className="h-8 text-xs gap-1.5"
        onClick={onReset}
        disabled={!active}
      >
        <RotateCcw className="w-3 h-3" />
        Reset
      </Button>
    </div>
  );
}

/* ── Tab bar ──────────────────────────────────────────────────────────── */

/** Underlined tab strip, replacing the default pill group. */
export function ReportTabsList({ children }: { children: ReactNode }) {
  return (
    <TabsList className="h-auto w-full justify-start gap-0 rounded-none bg-transparent p-0 border-b overflow-x-auto flex">
      {children}
    </TabsList>
  );
}

export function ReportTab({
  value,
  icon,
  children,
}: {
  value: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <TabsTrigger
      value={value}
      className={cn(
        "font-display text-[12px] font-semibold uppercase tracking-[0.12em]",
        "gap-1.5 rounded-none border-b-2 border-transparent px-4 py-2.5 shadow-none",
        "text-muted-foreground whitespace-nowrap shrink-0",
        "hover:text-primary hover:bg-primary/[0.06]",
        "data-[state=active]:border-primary data-[state=active]:text-primary",
        "data-[state=active]:bg-primary/[0.06] data-[state=active]:shadow-none",
      )}
    >
      {icon}
      {children}
    </TabsTrigger>
  );
}
