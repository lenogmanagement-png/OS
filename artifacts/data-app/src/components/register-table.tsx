import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { usePresentationMode } from "@/components/presentation-mode";
import { ValueListFilter } from "@/components/value-list-filter";
import { DateTreeFilter } from "@/components/date-tree-filter";
import { useColumnResize } from "@/lib/use-column-resize";

/**
 * A register table in the SRF List's style, for registers whose rows are not
 * SRFs — the HR Overall Manpower Database and Potential Manpower. Summary
 * cards that filter, Excel-style value and date-tree filters on every header,
 * a sticky header and No column, row tints with a legend, column show/hide
 * and drag-to-resize, Focus view and Excel export, all as the SRF List does
 * them.
 *
 * The SRF List itself does not use this: its inline editing, realtime record
 * locks, bulk updates and grouped view are particular to SRFs. What the two
 * share outright is the resize hook (lib/use-column-resize.ts) and the
 * `srf-resizable` styling.
 */

export type RegisterColumn<R> = {
  key: string;
  label: string;
  /** What filters, search and Export read. Dates as YYYY-MM-DD. */
  get: (r: R) => string;
  /** Filtered with the date tree rather than the value list; exported as a date. */
  date?: boolean;
  /** Always shown — the column that opens the record, as SRF Reference is. */
  fixed?: boolean;
  /** Free text, left-aligned; everything else is centred, as on the SRF List. */
  left?: boolean;
  /** Tailwind width classes for the header. */
  width: string;
  /** Hidden in Client Presentation Mode — a cost figure, like the SRF List's. */
  confidential?: boolean;
  /** How Export writes it: as a number, as RM, or (by default) as text. */
  excel?: "number" | "money";
  /** Excel column width; worked out from the label when omitted. */
  excelWidth?: number;
  /** The whole <td>. When omitted the value is shown as text, a dash if blank. */
  cell?: (r: R) => ReactNode;
};

/** A summary card above the table: counts its rows, and filters to them on click. */
export type RegisterCard<R> = {
  key: string;
  label: string;
  hint: string;
  /** Colour of the card's left edge. */
  accent: string;
  /** Colour of the count. */
  tone: string;
  test: (r: R) => boolean;
};

export type RegisterLegend = { className: string; label: string };

/**
 * The SRF List's row tints. Red for finished-with (its Cancelled), orange for
 * overdue (Pending closure), yellow for live and worth watching (Ongoing).
 */
export const ROW_TINTS = {
  red: "bg-red-400/70 dark:bg-red-500/35",
  orange: "bg-orange-100 dark:bg-orange-500/20",
  yellow: "bg-yellow-100 dark:bg-yellow-400/15",
} as const;

/** Fills for status cells, as the SRF List colours its status selects. */
export const STATUS_TONES = {
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  yellow: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
  gray: "bg-muted/50 text-muted-foreground",
} as const;

const DASH = <span className="text-muted-foreground">—</span>;

/* ── Cells ────────────────────────────────────────────────────────────── */

/**
 * Free text edited in place, as the SRF List's text cells are: saved when the
 * cell loses focus, Escape abandons the edit. A value arriving from elsewhere
 * replaces the text only when there is no edit in progress to lose.
 */
export function EditableTextCell({
  value,
  onCommit,
  disabled,
  placeholder,
  multiline,
  minWidth = "min-w-[140px]",
  left = true,
  footer,
  inputMode,
}: {
  value: string | null;
  /** Rejects to put the old value back — the caller reports the error. */
  onCommit: (next: string) => Promise<void>;
  disabled?: boolean;
  placeholder?: string;
  multiline?: boolean;
  minWidth?: string;
  left?: boolean;
  /** Shown under the text — e.g. who last wrote it. */
  footer?: ReactNode;
  /** Keyboard hint for a single-line cell, e.g. "decimal" for an amount. */
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
}) {
  const server = value ?? "";
  const [local, setLocal] = useState(server);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  useEffect(() => {
    if (!dirtyRef.current) setLocal(server);
  }, [server]);

  async function commit() {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    if (local.trim() === server.trim()) return;
    setSaving(true);
    try {
      await onCommit(local);
    } catch {
      setLocal(server);
    } finally {
      setSaving(false);
    }
  }

  const common = {
    value: local,
    disabled: disabled || saving,
    placeholder,
    title: disabled ? undefined : "Saved when you click away · Esc to undo",
    onBlur: () => void commit(),
    className: `block w-full ${minWidth} px-2 py-2 bg-transparent outline-none text-[11px] ${left ? "text-left" : "text-center"} hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 disabled:cursor-not-allowed disabled:hover:bg-transparent`,
  };
  const onEdit = (v: string) => {
    dirtyRef.current = true;
    setLocal(v);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      dirtyRef.current = false;
      setLocal(server);
      e.currentTarget.blur();
    } else if (e.key === "Enter" && !multiline) {
      e.currentTarget.blur();
    }
  };

  return (
    <td className="p-0 align-top">
      {multiline ? (
        <textarea {...common} rows={1} onChange={(e) => onEdit(e.target.value)} onKeyDown={onKeyDown} className={`${common.className} resize-y`} />
      ) : (
        <input {...common} type="text" inputMode={inputMode} onChange={(e) => onEdit(e.target.value)} onKeyDown={onKeyDown} />
      )}
      {footer && <div className="px-2 pb-1 text-[9px] text-muted-foreground">{footer}</div>}
    </td>
  );
}

/**
 * A choice from a fixed list, as the SRF List's status selects: the chosen
 * value colours the whole cell.
 */
export function SelectCell({
  value,
  options,
  onChange,
  disabled,
  toneOf,
  blankLabel,
  minWidth = "min-w-[130px]",
  title,
}: {
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
  onChange: (next: string) => void;
  disabled?: boolean;
  /** Fill for the chosen value, from STATUS_TONES. */
  toneOf?: (v: string) => string;
  /** Offers an empty choice with this label. */
  blankLabel?: string;
  /** Width classes for the select; a max-w also keeps long choices from widening the column. */
  minWidth?: string;
  /** Hover text — the full choice, when a long one is cut off. */
  title?: string;
}) {
  const tone = toneOf?.(value) ?? "";
  return (
    <td className="p-0">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        title={title}
        className={`w-full h-full ${minWidth} px-2 py-2 outline-none text-[11px] text-center font-medium cursor-pointer disabled:cursor-not-allowed ${tone || "bg-transparent hover:bg-muted/40"}`}
      >
        {blankLabel != null && <option value="">{blankLabel}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </td>
  );
}

/** A date edited in place; saved when the cell loses focus. */
export function DateInputCell({
  value,
  onCommit,
  disabled,
}: {
  value: string | null;
  onCommit: (next: string | null) => Promise<void>;
  disabled?: boolean;
}) {
  const server = value?.slice(0, 10) ?? "";
  const [local, setLocal] = useState(server);
  useEffect(() => setLocal(server), [server]);
  return (
    <td className="p-0">
      <input
        type="date"
        value={local}
        disabled={disabled}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => {
          if (local === server) return;
          onCommit(local || null).catch(() => setLocal(server));
        }}
        className="w-full min-w-[120px] px-2 py-2 bg-transparent outline-none text-[11px] text-center hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 disabled:cursor-not-allowed"
      />
    </td>
  );
}

/* ── Pieces ───────────────────────────────────────────────────────────── */

function SummaryCard<R>({
  card,
  value,
  active,
  onClick,
}: {
  card: RegisterCard<R>;
  value: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`${card.hint} — click to ${active ? "clear this filter" : "show only these"}`}
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors hover:bg-muted/40 ${
        active ? "border-primary ring-1 ring-primary bg-primary/5" : "border-border"
      }`}
    >
      <span className={`w-1 self-stretch rounded-l-md ${card.accent}`} />
      <div className="pl-1 flex-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground leading-none flex items-center gap-1">
          {card.label}
          {active && <X className="w-2.5 h-2.5 text-primary" />}
        </div>
        <div className={`text-base font-semibold leading-tight ${card.tone}`}>{value}</div>
      </div>
    </button>
  );
}

function LegendSwatch({ className, label }: RegisterLegend) {
  return (
    <span className="flex items-center gap-1">
      <span className={`inline-block w-3 h-3 rounded-sm border border-border ${className}`} />
      {label}
    </span>
  );
}

/**
 * The row's tint, painted over the sticky No cell's opaque base and under its
 * content. The cell must be opaque or columns scrolling under it show through;
 * the tint is translucent, so it is laid over rather than replacing the base.
 */
function StickyTint({ className }: { className: string }) {
  if (!className) return null;
  return (
    <span aria-hidden className={`pointer-events-none absolute inset-0 -z-10 ${className}`} />
  );
}

/** The SRF List's sheet style: bordered, grey bold header, real dates, frozen header and first two columns. */
async function exportXlsx<R>(rows: R[], cols: RegisterColumn<R>[], title: string) {
  // Dynamically imported, as on the SRF List: exceljs only loads on click.
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(title.slice(0, 31));

  const headers = ["No", ...cols.map((c) => c.label)];
  sheet.columns = [
    { width: 6 },
    ...cols.map((c) => ({
      width: c.excelWidth ?? (c.date ? 12 : Math.max(10, Math.min(28, c.label.length + 4))),
    })),
  ];

  const thin = { style: "thin" as const, color: { argb: "FF000000" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  sheet.addRow(headers).eachCell((cell) => {
    cell.font = { bold: true };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
    cell.border = border;
  });

  const asDate = (v: string): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  };
  rows.forEach((r, i) => {
    const values: (string | number | Date | null)[] = [
      i + 1,
      ...cols.map((c) => {
        const v = c.get(r);
        if (c.date) return asDate(v);
        if (c.excel) return v === "" ? null : Number(v);
        return v;
      }),
    ];
    sheet.addRow(values).eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = border;
      const col = cols[colNumber - 2];
      if (!col) return;
      if (cell.value instanceof Date) cell.numFmt = "dd/mm/yyyy";
      if (col.excel === "money") {
        cell.numFmt = '"RM "#,##0.00';
        cell.alignment = { horizontal: "right" };
        return;
      }
      cell.alignment = col.left
        ? { horizontal: "left", wrapText: (col.excelWidth ?? 0) >= 40 }
        : { horizontal: "center" };
    });
  });

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 2 }];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ── The table ────────────────────────────────────────────────────────── */

export function RegisterTable<R extends { id: number }>({
  rows,
  columns,
  compare,
  sortTitle,
  storageKey,
  exportTitle,
  emptyText,
  defaultHidden = [],
  cards = [],
  legend = [],
  rowTint,
  rowActions,
}: {
  rows: R[];
  columns: RegisterColumn<R>[];
  /** Ascending order; the No header flips it. */
  compare: (a: R, b: R) => number;
  /** Tooltip on the No header, saying what it sorts by. */
  sortTitle: string;
  /** localStorage key for column widths — one per table. */
  storageKey: string;
  /** Sheet and file name for Export. */
  exportTitle: string;
  /** Shown when there are no rows at all (as opposed to none matching). */
  emptyText: string;
  defaultHidden?: string[];
  cards?: RegisterCard<R>[];
  legend?: RegisterLegend[];
  rowTint?: (r: R) => string;
  /** A trailing cell per row, after every column — e.g. a delete button. */
  rowActions?: (r: R) => ReactNode;
}) {
  const { toast } = useToast();
  const { presenting } = usePresentationMode();
  const [search, setSearch] = useState("");
  // Per-column header filters. null (or absent) = everything passes — the
  // model ValueListFilter and DateTreeFilter share.
  const [filters, setFilters] = useState<Record<string, Set<string> | null>>({});
  const [cardFilter, setCardFilter] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(defaultHidden));
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [focusView, setFocusView] = useState(false);
  const [exporting, setExporting] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState(560);

  // The reader's own choices, plus the confidential columns while presenting —
  // kept apart so switching presentation off restores exactly their view.
  const visibleColumns = useMemo(
    () =>
      columns.filter((c) => c.fixed || (!hidden.has(c.key) && !(presenting && c.confidential))),
    [columns, hidden, presenting],
  );
  const isDefaultHidden =
    hidden.size === defaultHidden.length && defaultHidden.every((k) => hidden.has(k));

  const { theadRef, resized, resetWidths, headerProps } = useColumnResize(
    storageKey,
    "register",
    [hidden, presenting],
  );

  // Fill to the bottom of the window, as the SRF List does.
  useEffect(() => {
    function measure() {
      if (!scrollRef.current) return;
      const top = scrollRef.current.getBoundingClientRect().top;
      setMaxHeight(Math.max(240, Math.floor(window.innerHeight - top - 24)));
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [focusView]);

  // While focused the page behind must not scroll, and Escape gets out — but
  // not from inside a field, where Escape undoes the edit.
  useEffect(() => {
    if (!focusView) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT";
      if (e.key === "Escape" && !typing) setFocusView(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [focusView]);

  const baseRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    const out = rows.filter((r) => {
      if (q && !columns.some((c) => c.get(r).toLowerCase().includes(q))) return false;
      for (const c of columns) {
        const set = filters[c.key];
        if (set && !set.has(c.get(r).trim())) return false;
      }
      return true;
    });
    out.sort((a, b) => (sortDir === "asc" ? compare(a, b) : compare(b, a)));
    return out;
  }, [rows, columns, search, filters, sortDir, compare]);

  const activeCard = cards.find((c) => c.key === cardFilter) ?? null;
  const filteredRows = activeCard ? baseRows.filter(activeCard.test) : baseRows;

  const hasActiveFilters = !!search || Object.values(filters).some(Boolean) || !!cardFilter;
  const clearAllFilters = () => {
    setSearch("");
    setFilters({});
    setCardFilter(null);
  };
  const colSpan = visibleColumns.length + 1 + (rowActions ? 1 : 0);

  return (
    <div
      className={
        focusView ? "fixed inset-0 z-50 flex flex-col overflow-hidden bg-background" : "flex flex-col"
      }
    >
      {cards.length > 0 && (
        <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
          {cards.map((card) => (
            <SummaryCard
              key={card.key}
              card={card}
              value={baseRows.filter(card.test).length}
              active={cardFilter === card.key}
              onClick={() => setCardFilter((prev) => (prev === card.key ? null : card.key))}
            />
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="px-3 py-2 border-b flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search across all columns..."
            className="pl-7 h-7 text-xs"
          />
        </div>
        {legend.length > 0 && (
          <div className="hidden md:flex items-center gap-3 text-[10px] text-muted-foreground shrink-0">
            {legend.map((l) => (
              <LegendSwatch key={l.label} {...l} />
            ))}
          </div>
        )}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setFocusView((v) => !v)}
            title={focusView ? "Leave focus view (Esc)" : "Focus view — show this table on its own, filling the window"}
            className={`flex items-center gap-1.5 text-[11px] border rounded-md px-2 py-1 transition-colors ${
              focusView
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-muted"
            }`}
          >
            {focusView ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" /> Exit focus
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" /> Focus view
              </>
            )}
          </button>
          <button
            onClick={async () => {
              setExporting(true);
              try {
                await exportXlsx(filteredRows, visibleColumns, exportTitle);
              } catch (err) {
                toast({
                  title: "Export failed",
                  description: err instanceof Error ? err.message : String(err),
                  variant: "destructive",
                });
              } finally {
                setExporting(false);
              }
            }}
            disabled={exporting || filteredRows.length === 0}
            title="Export the rows and columns currently shown to Excel"
            className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1 text-muted-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Export
          </button>
          <div className="relative">
            <button
              onClick={() => setColumnsMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1 text-muted-foreground hover:bg-muted transition-colors"
            >
              <Columns3 className="w-3.5 h-3.5" /> Columns {hidden.size > 0 ? `(${hidden.size} hidden)` : ""}
            </button>
            {columnsMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setColumnsMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-40 bg-card border border-border rounded-lg shadow-lg p-2 w-56 max-h-80 overflow-y-auto">
                  <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-border">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Show/Hide Columns
                    </span>
                    {!isDefaultHidden && (
                      <button
                        onClick={() => setHidden(new Set(defaultHidden))}
                        className="text-[10px] text-primary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-2 px-1 pb-1.5 mb-1 border-b border-border">
                    <span className="text-[10px] text-muted-foreground leading-snug">
                      Drag a column header's right edge to resize it; double-click the edge to reset that one.
                    </span>
                    {resized && (
                      <button onClick={resetWidths} className="text-[10px] text-primary hover:underline shrink-0">
                        Reset widths
                      </button>
                    )}
                  </div>
                  {columns
                    .filter((c) => !c.fixed)
                    .map((c) => (
                      <label
                        key={c.key}
                        className="flex items-center gap-2 px-1 py-1 text-xs rounded hover:bg-muted/50 cursor-pointer"
                      >
                        <Checkbox
                          disabled={presenting && c.confidential}
                          checked={!hidden.has(c.key)}
                          onCheckedChange={(checked) =>
                            setHidden((prev) => {
                              const next = new Set(prev);
                              if (checked) next.delete(c.key);
                              else next.add(c.key);
                              return next;
                            })
                          }
                        />
                        {c.label}
                        {presenting && c.confidential && (
                          <span className="ml-auto text-[10px] text-muted-foreground">Presenting</span>
                        )}
                      </label>
                    ))}
                </div>
              </>
            )}
          </div>
          {hasActiveFilters && (
            <button
              onClick={clearAllFilters}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" /> Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Scrollable table with the SRF List's side buttons */}
      <div className="relative group">
        <button
          onClick={() => scrollRef.current?.scrollBy({ left: -300, behavior: "smooth" })}
          className="absolute left-0 top-1/2 -translate-y-1/2 z-20 bg-card/90 border border-border rounded-full p-1.5 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
          aria-label="Scroll left"
        >
          <ChevronLeft className="w-4 h-4 text-muted-foreground" />
        </button>
        <button
          onClick={() => scrollRef.current?.scrollBy({ left: 300, behavior: "smooth" })}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-20 bg-card/90 border border-border rounded-full p-1.5 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
          aria-label="Scroll right"
        >
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        </button>
        <div ref={scrollRef} className="overflow-auto" style={{ maxHeight }}>
          <table className="srf-resizable text-[11px] whitespace-nowrap border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead
              ref={theadRef}
              {...headerProps}
              className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]"
            >
              <tr className="border-b border-border bg-muted">
                <th
                  onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                  className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 cursor-pointer select-none w-14 hover:[background-image:linear-gradient(hsl(var(--foreground)/0.05),hsl(var(--foreground)/0.05))]"
                  title={sortTitle}
                >
                  <span className="flex items-center justify-center gap-1">
                    No {sortDir === "asc" ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </span>
                </th>
                {visibleColumns.map((c) => (
                  <th
                    key={c.key}
                    className={`${c.left ? "text-left" : "text-center"} px-2 py-2 font-semibold text-muted-foreground ${c.width}`}
                  >
                    <div className={`flex items-center gap-1 ${c.left ? "" : "justify-center"}`}>
                      <span>{c.label}</span>
                      {c.date ? (
                        <DateTreeFilter
                          label={c.label}
                          dates={rows.map((r) => c.get(r) || null)}
                          selected={filters[c.key] ?? null}
                          onChange={(next) => setFilters((prev) => ({ ...prev, [c.key]: next }))}
                        />
                      ) : (
                        <ValueListFilter
                          label={c.label}
                          values={rows.map((r) => c.get(r))}
                          selected={filters[c.key] ?? null}
                          onChange={(next) => setFilters((prev) => ({ ...prev, [c.key]: next }))}
                        />
                      )}
                    </div>
                  </th>
                ))}
                {rowActions && <th className="px-2 py-2 w-10" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-10 text-center text-xs text-muted-foreground">
                    {rows.length === 0 ? emptyText : "Nothing matches these filters."}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => {
                  const tint = rowTint?.(r) ?? "";
                  const stripe = tint || (idx % 2 === 1 ? "bg-muted/25" : "");
                  return (
                    <tr key={r.id} className={`border-b border-border/60 hover:bg-muted/20 ${stripe}`}>
                      <td className="px-2 py-2 sticky left-0 z-10 bg-card text-center text-muted-foreground">
                        <StickyTint className={stripe} />
                        {idx + 1}
                      </td>
                      {visibleColumns.map((c) =>
                        c.cell ? (
                          <CellSlot key={c.key}>{c.cell(r)}</CellSlot>
                        ) : (
                          <td key={c.key} className={`px-2 py-2 ${c.left ? "text-left" : "text-center"}`}>
                            {c.get(r) || DASH}
                          </td>
                        ),
                      )}
                      {rowActions && <td className="px-1 py-1 text-center">{rowActions(r)}</td>}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** A column's own <td>, keyed by the caller's map. */
function CellSlot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
