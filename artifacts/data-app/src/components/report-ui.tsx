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
import { useState, type ReactNode } from "react";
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
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  accent?: AccentKey;
}) {
  const accents = useAccents();
  const color = accents[accent];
  return (
    <div className="relative overflow-hidden bg-card border rounded-lg px-3.5 py-3.5 shadow-sm transition-shadow hover:shadow-md">
      <span
        className="absolute inset-x-0 top-0 h-[3px]"
        style={{ background: color }}
        aria-hidden
      />
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p
        className="font-display text-[30px] font-extrabold leading-none mt-1.5 tabular-nums"
        style={{ color }}
      >
        {value}
      </p>
      {sub && <p className="text-[10px] text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

/** Six-up KPI row, collapsing to three then two. */
export function KpiRow({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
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
