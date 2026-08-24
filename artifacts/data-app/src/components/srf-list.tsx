import {
  useState,
  useMemo,
  useRef,
  useEffect,
  memo,
  useCallback,
  type ReactNode,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Save,
  Columns3,
  Lock,
  Download,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { updateContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useChildLockWatcher, type RealtimeUser } from "@/lib/realtime";
import { DateTreeFilter } from "@/components/date-tree-filter";

// Every date field that gets the Excel-style Year/Month/Day tree filter.
const DATE_FILTER_FIELDS = [
  "quotationDate",
  "poDate",
  "srfDate",
  "dateStart",
  "dateEnd",
  "tsFromWorker",
  "invoiceDate",
  "scSubmissionDate",
  "erpDate",
] as const;

// Every record renders as two fixed-height rows: a description row on top,
// then the grouped-fields row. Both heights are fixed rather than
// content-driven so the virtualized scroller's math (see ROW_HEIGHT below)
// stays correct regardless of description length or which columns are
// toggled visible — see the note on DescriptionCell for why unbounded
// height isn't compatible with that.
const DESC_ROW_HEIGHT = 20;
// Classic (pre-grouping) view — one row per record, no separate
// description row. This is the default view; grouped is opt-in.
const CLASSIC_ROW_HEIGHT = 33;
// Sized for the tallest group (4 stacked fields — Schedule and Payment),
// each now with a small label line above its value.
const DATA_ROW_HEIGHT = 150;

/* ── Types ────────────────────────────────────────────────────────── */

export type ChildRecord = {
  id: number;
  cancelled?: boolean | null;
  /**
   * The parent contract's CTR number, joined server-side. Only the dashboard
   * drill-down supplies it — inside a contract's own workspace every row has
   * the same parent, so the column would say the same thing on every line.
   */
  parentCtrNumber?: string | null;
  runningNumber?: string | null;
  quotationNo: string;
  quotationValue: number | null;
  quotationDate: string | null;
  poNo: string | null;
  poValue: number | null;
  poDate: string | null;
  srfReference: string | null;
  srfDate: string | null;
  type: string | null;
  jobType: string | null;
  section: string | null;
  description: string | null;
  requester: string | null;
  dateStart: string | null;
  dateEnd: string | null;
  jobCompleted: string | null;
  tsFromWorker: string | null;
  mcsDocStatus: string | null;
  cwcApproval: string | null;
  srfSubmission: string | null;
  invoiceNo: string | null;
  invoiceDate: string | null;
  invoiceAmount: number | null;
  scSubmissionDate: string | null;
  cost: number | null;
  miscCost: number | null;
  totalCost: number | null;
  margin: number | null;
  profit: number | null;
  erpDate: string | null;
  paymentStatus: string | null;
  expectedPayment: string | null;
  remark: string | null;
  remarkPriority: string | null;
};

/* ── Option lists — kept identical to the SRF form's own dropdowns ──── */
const JOB_TYPES = [
  "E-Work",
  "LAP",
  "Pitstop",
  "Shutdown",
  "Turnaround",
  "Unplanned",
];
const TYPES = [
  "Daily Manpower",
  "Monthly Manpower",
  "Material Supply",
  "Project/Other Services",
];
const MCS_STATUSES = ["Signed", "Pending Approval", "Approved"];
const SRF_STATUSES = ["Pending Invoice", "Invoiced", "Signed", "Complete"];
const PAYMENT_STATUSES = ["Sent for Payment", "Received Payment"];
const PRIORITIES = ["None", "Low", "High", "Critical"];
const YES_NO = ["Yes", "No"];

type FieldType =
  | "text"
  | "number"
  | "date"
  | "select"
  | "textarea"
  | "readonly";

type ColumnDef = {
  key: keyof ChildRecord;
  label: string;
  type: FieldType;
  options?: string[];
  align?: "left" | "right" | "center";
  width?: string;
  isPct?: boolean; // stored as decimal (0.1) but edited/shown as a percentage
  isCurrency?: boolean; // shows a fixed "RM" prefix beside the input
  colorMap?: Record<string, string>; // status → color classes, applied to the select itself
  greenIfFilled?: boolean; // date columns only — tints the cell green once a date is entered
};

/* ── Helpers ──────────────────────────────────────────────────────── */

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

// Comma-format a raw numeric string for display when a currency cell isn't
// focused — e.g. "9500" -> "9,500.00". Left as-is if it isn't a clean
// number (shouldn't normally happen, but avoids showing "NaN").
const formatCurrencyDisplay = (raw: string): string => {
  if (raw === "") return "";
  const num = Number(raw);
  if (isNaN(num)) return raw;
  return num.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : (n * 100).toFixed(1) + "%";

// Semantic status colors — used consistently across every status-like field.
// green = good/complete/yes, yellow = in progress/pending, orange = needs
// attention, red = bad/blocked/critical, gray = neutral/not applicable.
const GREEN = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
const YELLOW = "bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-500/30";
const ORANGE = "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30";
const RED = "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30";
const GRAY = "bg-muted/50 text-muted-foreground border-border";

const YES_NO_COLORS: Record<string, string> = { Yes: GREEN, No: YELLOW };
const MCS_DOC_COLORS: Record<string, string> = {
  Signed: GREEN,
  Approved: GREEN,
  "Pending Approval": YELLOW,
};
const SRF_SUBMISSION_COLORS: Record<string, string> = {
  "Pending Invoice": YELLOW,
  Invoiced: ORANGE,
  Signed: ORANGE,
  Complete: GREEN,
};
const PAYMENT_STATUS_COLORS: Record<string, string> = {
  "Received Payment": GREEN,
  "Sent for Payment": YELLOW,
};
const PRIORITY_COLORS: Record<string, string> = {
  None: GRAY,
  Low: GREEN,
  High: ORANGE,
  Critical: RED,
};

function uniqueValues(
  records: ChildRecord[],
  key: keyof ChildRecord,
): string[] {
  const vals = new Set<string>();
  for (const r of records) {
    const v = r[key];
    if (v !== null && v !== undefined && String(v) !== "") vals.add(String(v));
  }
  return Array.from(vals).sort();
}

// Bidirectional data bar for Margin %. Centered at 0 — positive values fill
// rightward, negative values fill leftward. The fill width is capped at
// ±50 percentage points as "full bar" (a margin swing beyond that is rare
// enough that giving it more visual room isn't useful); the fill width
// below that cap is directly proportional to the actual value, so 20%
// really does fill to the 20-of-50 mark, not some normalized scale.
/* ── Column header filter — the filter control itself lives in a popover
   behind a small ▼ button so header cells stay narrow instead of each
   carrying a visible input/dropdown. The arrow turns primary-coloured
   while that column is actually filtered. ─────────────────────────── */
function HeaderFilter({
  active,
  label,
  children,
}: {
  active: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`shrink-0 p-0.5 rounded hover:bg-muted transition-colors ${active ? "text-primary" : "text-muted-foreground/60"}`}
          title={`Filter ${label}`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-2" align="start">
        <div className="text-[11px] font-semibold text-muted-foreground pb-1.5">
          {label}
        </div>
        {children}
      </PopoverContent>
    </Popover>
  );
}

// Human labels for the column-header filter popovers. Keyed by filter
// key (which mostly, but not always, matches the column key).
const FILTER_LABELS: Record<string, string> = {
  srfRef: "SRF Reference",
  quotationNo: "Quotation No",
  poNo: "PO No.",
  type: "Type",
  jobType: "Job Type",
  section: "Section",
  jobCompleted: "Job Completed",
  mcsDocStatus: "MCS Doc Status",
  cwcApproval: "CWC Approval",
  srfSubmission: "SRF Submission Status",
  invoiceNo: "Our Invoice No.",
  paymentStatus: "Status",
  remarkPriority: "Remark Priority",
};

const MARGIN_BAR_CAP = 50;
function MarginBar({ value }: { value: number | null }) {
  if (value == null)
    return <span className="text-muted-foreground text-[11px]">—</span>;
  const pct = value * 100;
  const color =
    pct <= 0 ? "bg-red-500" : pct >= 20 ? "bg-emerald-500" : "bg-orange-500";
  const clamped = Math.max(-MARGIN_BAR_CAP, Math.min(MARGIN_BAR_CAP, pct));
  const fillWidth = (Math.abs(clamped) / MARGIN_BAR_CAP) * 50; // each half of the track is 50%
  const isNegative = clamped < 0;
  return (
    <div className="relative w-full h-5 bg-muted/40 rounded-sm overflow-hidden">
      <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border z-10" />
      <div
        className={`absolute top-0 bottom-0 ${color} transition-all`}
        style={
          isNegative
            ? { right: "50%", width: `${fillWidth}%` }
            : { left: "50%", width: `${fillWidth}%` }
        }
      />
      <span className="relative z-20 flex items-center justify-center h-full text-[9px] font-semibold text-foreground/90 tabular-nums">
        {pct.toFixed(1)}%
      </span>
    </div>
  );
}

/* ── Editable cell ────────────────────────────────────────────────── */

const EditableCellContent = memo(function EditableCellContent({
  id,
  field,
  value,
  col,
  saving,
  onSave,
  locked,
  compact,
}: {
  id: number;
  field: keyof ChildRecord;
  value: string | number | null;
  col: ColumnDef;
  saving: boolean;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  locked?: boolean;
  // Grouped cells stack several of these in one td — compact trims the
  // vertical padding so three or four stacked fields don't balloon the
  // row past the fixed height every row now shares (see ROW_HEIGHT).
  compact?: boolean;
}) {
  const isAutoPlaceholder =
    col.key === "quotationNo" &&
    typeof value === "string" &&
    value.startsWith("AUTO-");
  const displayValue = isAutoPlaceholder
    ? null
    : col.isPct && typeof value === "number"
      ? value * 100
      : value;
  const [local, setLocal] = useState<string>(
    displayValue == null ? "" : String(displayValue),
  );
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    setLocal(displayValue == null ? "" : String(displayValue));
  }, [displayValue]);

  // Everything is centered except Description, which stays left-aligned —
  // it's the one free-text column long enough that centering hurts.
  const alignClass = col.key === "description" ? "text-left" : "text-center";
  const py = compact ? "py-0.5" : "py-2";

  if (col.type === "readonly") {
    if (col.key === "margin") {
      return <MarginBar value={value as number | null} />;
    }
    const shown =
      col.key === "totalCost" || col.key === "profit"
        ? MYR(value as number | null)
        : (value as string) || "—";
    return (
      <div
        className={`px-2 ${py} text-muted-foreground ${alignClass}`}
        title="Auto-calculated, not directly editable"
      >
        {shown}
      </div>
    );
  }

  function commitText() {
    const raw = local.trim();
    let out: string | number | null = raw === "" ? null : raw;
    if (col.type === "number") {
      out = raw === "" ? null : Number(raw);
      if (col.isPct && typeof out === "number") out = out / 100;
    }
    if (
      out !== (col.isPct && typeof value === "number" ? value * 100 : value) &&
      !(out === null && value == null)
    ) {
      onSave(id, field, out);
    }
  }

  if (col.type === "select") {
    const colorClass = col.colorMap?.[(value as string) ?? ""] ?? "";
    return (
      <select
        value={(value as string) ?? ""}
        onChange={(e) => onSave(id, field, e.target.value || null)}
        disabled={saving || locked}
        className={`w-full h-full px-2 ${py} outline-none text-[11px] cursor-pointer font-medium ${colorClass || "bg-transparent hover:bg-muted/40"} ${alignClass}`}
      >
        <option value=""></option>
        {(col.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  if (col.type === "textarea") {
    return (
      <textarea
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={commitText}
        disabled={saving || locked}
        rows={1}
        className={`w-full min-w-[180px] px-2 ${py} bg-transparent outline-none text-[11px] resize-y hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20`}
      />
    );
  }

  if (col.isCurrency) {
    return (
      <div className="flex items-center justify-center gap-1 px-2 hover:bg-muted/40 focus-within:bg-yellow-50 dark:focus-within:bg-yellow-400/20">
        <span className="text-muted-foreground shrink-0">RM</span>
        <input
          type="text"
          inputMode="decimal"
          value={focused ? local : formatCurrencyDisplay(local)}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            // Strip anything but digits, a single decimal point, and a
            // leading minus — covers typing normally and pasting an
            // already-formatted number like "9,500.00".
            const cleaned = e.target.value.replace(/[^0-9.-]/g, "");
            setLocal(cleaned);
          }}
          onBlur={() => {
            setFocused(false);
            commitText();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          disabled={saving || locked}
          className={`no-spinner w-full ${py} bg-transparent outline-none text-[11px] ${alignClass}`}
        />
      </div>
    );
  }

  const greenTint =
    col.greenIfFilled && !!local ? "bg-emerald-50 dark:bg-emerald-500/15" : "";
  return (
    <input
      type={
        col.type === "number" ? "number" : col.type === "date" ? "date" : "text"
      }
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={commitText}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      disabled={saving || locked}
      className={`w-full px-2 ${py} bg-transparent outline-none text-[11px] hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 ${greenTint} ${alignClass}`}
    />
  );
});

/* ── "Cancelled" badge — lives on the SRF Submission Status cell, since
   that's where the record's closing state is read. ────────────────── */
function CancelledBadge() {
  return (
    <span className="shrink-0 text-[8px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-red-600 text-white">
      Cancelled
    </span>
  );
}

const EditableCell = memo(function EditableCell({
  id,
  field,
  value,
  col,
  saving,
  onSave,
  locked,
  cancelled,
}: {
  id: number;
  field: keyof ChildRecord;
  value: string | number | null;
  col: ColumnDef;
  saving: boolean;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  locked?: boolean;
  // Only the SRF Submission Status cell sets this — it carries the
  // record's Cancelled badge.
  cancelled?: boolean;
}) {
  const baseTdClass = `p-0 ${saving ? "opacity-60" : ""} ${locked ? "bg-amber-50/40 dark:bg-amber-400/10" : ""}`;
  const lockedTitle = locked
    ? "Locked — someone else has this SRF open"
    : undefined;
  const content = (
    <EditableCellContent
      id={id}
      field={field}
      value={value}
      col={col}
      saving={saving}
      onSave={onSave}
      locked={locked}
    />
  );
  return (
    <td className={baseTdClass} title={lockedTitle}>
      {cancelled ? (
        <div className="flex items-center gap-1 pr-1">
          <div className="flex-1 min-w-0">{content}</div>
          <CancelledBadge />
        </div>
      ) : (
        content
      )}
    </td>
  );
});

/* ── Grouped cell — stacks a group's fields in one td instead of one td
   per field. Compact spacing keeps every row a uniform fixed height (see
   ROW_HEIGHT) so the virtualized scroller's math stays correct. ────── */
function GroupedCell({
  keys,
  row,
  columns,
  hiddenColumns,
  savingField,
  onSave,
  onRowClick,
  lockedBy,
}: {
  keys: string[];
  row: ChildRecord;
  columns: ColumnDef[];
  hiddenColumns: Set<string>;
  savingField: string | null;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  onRowClick: (id: number) => void;
  lockedBy?: RealtimeUser | null;
}) {
  const visibleKeys = keys.filter((k) => !hiddenColumns.has(k));
  if (visibleKeys.length === 0) return null;
  const locked = !!lockedBy;
  return (
    <td
      className={`px-0 py-1 align-top ${locked ? "bg-amber-50/40 dark:bg-amber-400/10" : ""}`}
      title={locked ? "Locked — someone else has this SRF open" : undefined}
    >
      <div className="flex flex-col gap-0.5">
        {visibleKeys.map((k) => {
          if (k === "srfReference") {
            return (
              <div key={k} className="px-2 leading-tight">
                <div className="text-[8px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                  SRF Ref
                </div>
                <div
                  onClick={() => onRowClick(row.id)}
                  className="cursor-pointer text-primary font-medium text-[11px] hover:underline"
                  title="Open full record"
                >
                  {row.srfReference || "—"}
                  {lockedBy && (
                    <span
                      title={`${lockedBy.firstName} ${lockedBy.lastName} currently has this open`}
                      className="ml-1.5 inline-flex items-center gap-1 text-[8px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-400/20 dark:text-amber-200 no-underline"
                    >
                      <Lock className="w-2.5 h-2.5" /> {lockedBy.firstName}
                    </span>
                  )}
                </div>
              </div>
            );
          }
          const col = colFor(columns, k);
          if (!col) return null;
          return (
            <div key={k} className="leading-tight">
              <div className="px-2 text-[8px] font-semibold uppercase tracking-wide text-muted-foreground/70 flex items-center gap-1">
                {col.label}
                {k === "srfSubmission" && row.cancelled && <CancelledBadge />}
              </div>
              <EditableCellContent
                id={row.id}
                field={k as keyof ChildRecord}
                value={row[k as keyof ChildRecord] as string | number | null}
                col={col}
                saving={savingField === k}
                onSave={onSave}
                locked={locked}
                compact
              />
            </div>
          );
        })}
      </div>
    </td>
  );
}

/* ── Description — its own full-width row above the grouped fields, so
   it's the first thing visible per record instead of squeezed into a
   narrow column. Height is fixed (1 line, no resize) to keep every
   record a uniform block for the virtualized scroller — a genuinely
   unbounded height isn't compatible with that, see ROW_HEIGHT. ────── */
function DescriptionCell({
  id,
  value,
  saving,
  onSave,
  locked,
  colSpan,
}: {
  id: number;
  value: string | null;
  saving: boolean;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  locked?: boolean;
  colSpan: number;
}) {
  const [local, setLocal] = useState(value ?? "");
  useEffect(() => setLocal(value ?? ""), [value]);
  return (
    <td
      colSpan={colSpan}
      className={`px-0 align-top border border-border ${saving ? "opacity-60" : ""} ${locked ? "bg-amber-50/40 dark:bg-amber-400/10" : ""}`}
    >
      <textarea
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => {
          const trimmed = local.trim();
          if (trimmed !== (value ?? "")) {
            onSave(id, "description", trimmed || null);
          }
        }}
        disabled={saving || locked}
        rows={1}
        className="w-full h-full px-1 py-0 bg-transparent outline-none text-[11px] resize-none hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 leading-tight block"
        placeholder="No description"
      />
    </td>
  );
}

/* ── Row tint — status at a glance, in priority order:
   cancelled (red) beats "pending closure" (pinkish red) beats "job is
   running right now" (pale yellow). Anything else
   falls back to the plain zebra striping. ──────────────────────────── */
const CANCELLED_TINT = "bg-red-400/70 dark:bg-red-500/35";
// Orange, a shade deeper than the Pending Invoice card's orange-400 so the
// two remain tellable apart — see the note on the Pending Closure card.
const CLOSURE_TINT = "bg-orange-100 dark:bg-orange-500/20";
const ONGOING_TINT = "bg-yellow-100 dark:bg-yellow-400/15";

// Local calendar day, not toISOString() — that's UTC, which flips the
// date late in the evening at UTC+8 and would mark an SRF ongoing (or
// not) a day early.
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function rowTint(row: ChildRecord): string {
  if (row.cancelled) return CANCELLED_TINT;
  // Same rule as the Pending Closure card: past its end date with the SRF
  // submission still unfinished.
  if (STATUS_PREDICATES.closure(row)) return CLOSURE_TINT;
  const today = todayIso();
  if (
    row.dateStart &&
    row.dateEnd &&
    row.dateStart <= today &&
    today <= row.dateEnd
  )
    return ONGOING_TINT;
  return "";
}

// Same tint, but for the sticky running-number cell, which needs an
// opaque background of its own so rows don't show through it when the
// table is scrolled sideways.
function stickyTint(row: ChildRecord, idx: number): string {
  return rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "bg-card");
}

/* ── Pipeline status — the same reading of the record the summary cards
   above the table count with. Closure and SC split on the same signal
   (srfSubmission === "Complete"), so a record sits in exactly one of them:
   not complete and past its end date is Pending Closure, complete with no
   service confirmation date is Pending SC.
   Cancelled records drop out of all of them. ───────────────────────── */
function isMcsDone(row: ChildRecord): boolean {
  return row.mcsDocStatus === "Approved" || row.mcsDocStatus === "Signed";
}
function isCwcDone(row: ChildRecord): boolean {
  return row.cwcApproval === "Yes";
}
// "Finalised" = the invoice actually has a number and a date on it.
function isInvoiceDone(row: ChildRecord): boolean {
  return !!row.invoiceNo && !!row.invoiceDate;
}
function isScDone(row: ChildRecord): boolean {
  return !!row.scSubmissionDate;
}
function isOngoing(row: ChildRecord): boolean {
  if (row.cancelled || !row.dateStart || !row.dateEnd) return false;
  const today = todayIso();
  return row.dateStart <= today && today <= row.dateEnd;
}

// One predicate per summary card, shared by the card counts and by the
// click-to-filter narrowing so the number on a card always matches the
// number of rows clicking it leaves behind.
type StatusFilter = "closure" | "invoice" | "sc" | "ongoing";
const STATUS_PREDICATES: Record<StatusFilter, (r: ChildRecord) => boolean> = {
  // Job is over (its end date has passed) but the SRF submission never
  // reached "Complete" — the record is still open with nothing left to
  // wait for on site.
  closure: (r) =>
    !r.cancelled &&
    r.srfSubmission !== "Complete" &&
    !!r.dateEnd &&
    r.dateEnd < todayIso(),
  invoice: (r) =>
    !r.cancelled && isMcsDone(r) && isCwcDone(r) && !isInvoiceDone(r),
  // The SRF submission is done and the only thing still outstanding is the
  // service confirmation date. Keyed off srfSubmission rather than the
  // invoice: an SRF can be submitted complete without the invoice having
  // been finalised, and it is still waiting on the SC either way.
  sc: (r) =>
    !r.cancelled && r.srfSubmission === "Complete" && !isScDone(r),
  ongoing: (r) => isOngoing(r),
};

/* ── Classic row — the pre-grouping layout: one row per record, one td
   per field, no separate description row. Restored as an alternate view
   rather than replacing the grouped one; see viewMode. ──────────────── */
const ClassicRow = memo(function ClassicRow({
  row,
  idx,
  beforeCols,
  afterCols,
  savingField,
  onSave,
  onRowClick,
  lockedBy,
}: {
  row: ChildRecord;
  idx: number;
  beforeCols: ColumnDef[];
  afterCols: ColumnDef[];
  savingField: string | null;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  onRowClick: (id: number) => void;
  lockedBy?: RealtimeUser | null;
}) {
  return (
    <tr
      className={`border-b border-border/60 hover:bg-muted/20 ${rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "")}`}
    >
      <td className={`p-0 sticky left-0 z-10 ${stickyTint(row, idx)}`}>
        <input
          type="text"
          defaultValue={row.runningNumber ?? ""}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (row.runningNumber ?? ""))
              onSave(row.id, "runningNumber", v || null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          disabled={savingField === "runningNumber" || !!lockedBy}
          title={
            lockedBy ? "Locked — someone else has this SRF open" : undefined
          }
          placeholder={String(idx + 1)}
          className="w-14 px-2 py-2 bg-transparent outline-none text-[11px] text-center hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 text-muted-foreground"
        />
      </td>
      {beforeCols.map((col) => (
        <EditableCell
          key={String(col.key)}
          id={row.id}
          field={col.key}
          value={row[col.key] as string | number | null}
          col={col}
          saving={savingField === String(col.key)}
          onSave={onSave}
          locked={!!lockedBy}
          cancelled={col.key === "srfSubmission" && !!row.cancelled}
        />
      ))}
      <td
        onClick={() => onRowClick(row.id)}
        className="px-2 py-2 text-center font-medium text-primary cursor-pointer hover:underline w-[110px] max-w-[110px]"
        title={row.srfReference || "Open full record"}
      >
        <span className="inline-flex items-center max-w-full align-middle">
          <span className="truncate">{row.srfReference || "—"}</span>
        </span>
        {lockedBy && (
          <span
            title={`${lockedBy.firstName} ${lockedBy.lastName} currently has this open`}
            className="ml-1.5 inline-flex items-center gap-1 text-[8px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-400/20 dark:text-amber-200 no-underline"
          >
            <Lock className="w-2.5 h-2.5" /> {lockedBy.firstName}
          </span>
        )}
      </td>
      {afterCols.map((col) => (
        <EditableCell
          key={String(col.key)}
          id={row.id}
          field={col.key}
          value={row[col.key] as string | number | null}
          col={col}
          saving={savingField === String(col.key)}
          onSave={onSave}
          locked={!!lockedBy}
          cancelled={col.key === "srfSubmission" && !!row.cancelled}
        />
      ))}
    </tr>
  );
});

const SrfRow = memo(function SrfRow({
  row,
  idx,
  columns,
  hiddenColumns,
  totalCols,
  savingField,
  onSave,
  onRowClick,
  lockedBy,
}: {
  row: ChildRecord;
  idx: number;
  columns: ColumnDef[];
  hiddenColumns: Set<string>;
  totalCols: number;
  savingField: string | null;
  onSave: (
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) => void;
  onRowClick: (id: number) => void;
  lockedBy?: RealtimeUser | null;
}) {
  const stripe = rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "");
  return (
    <>
      <tr
        className={`border-t border-border/60 ${stripe}`}
        style={{ height: DESC_ROW_HEIGHT }}
      >
        <DescriptionCell
          id={row.id}
          value={row.description}
          saving={savingField === "description"}
          onSave={onSave}
          locked={!!lockedBy}
          colSpan={totalCols}
        />
      </tr>
      <tr
        className={`border-b border-border/60 hover:bg-muted/20 ${stripe}`}
        style={{ height: DATA_ROW_HEIGHT }}
      >
        <td
          className={`p-0 sticky left-0 z-10 align-top ${stickyTint(row, idx)}`}
        >
          <input
            type="text"
            defaultValue={row.runningNumber ?? ""}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v !== (row.runningNumber ?? ""))
                onSave(row.id, "runningNumber", v || null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            disabled={savingField === "runningNumber" || !!lockedBy}
            title={
              lockedBy ? "Locked — someone else has this SRF open" : undefined
            }
            placeholder={String(idx + 1)}
            className="w-14 px-2 py-2 bg-transparent outline-none text-[11px] text-center hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 text-muted-foreground"
          />
        </td>
        {GROUPS.map((g) => (
          <GroupedCell
            key={g.title}
            keys={g.keys}
            row={row}
            columns={columns}
            hiddenColumns={hiddenColumns}
            savingField={savingField}
            onSave={onSave}
            onRowClick={onRowClick}
            lockedBy={lockedBy}
          />
        ))}
        {STANDALONE_KEYS.map((k) => {
          if (hiddenColumns.has(k)) return null;
          const col = colFor(columns, k);
          if (!col) return null;
          return (
            <EditableCell
              key={k}
              id={row.id}
              field={k as keyof ChildRecord}
              value={row[k as keyof ChildRecord] as string | number | null}
              col={col}
              saving={savingField === k}
              onSave={onSave}
              locked={!!lockedBy}
            />
          );
        })}
      </tr>
    </>
  );
});

/* ── Column configuration — order matches the requested layout ──────── */
function buildColumns(
  sectionOptions: string[],
  showParentContract = false,
): ColumnDef[] {
  return [
    // Only the dashboard drill-down asks for this, where the rows span
    // several contracts. It sits first so the reader knows whose SRF each
    // row is before reading anything else about it.
    //
    // Note it is deliberately not a member of GROUPS: the grouped view's
    // header is hand-written per group, so an extra key there would
    // misalign it. An ungrouped column simply doesn't appear in that view,
    // which is the existing treatment for any field not named in a group.
    ...(showParentContract
      ? ([
          {
            key: "parentCtrNumber",
            label: "Parent Contract",
            type: "readonly",
          },
        ] as ColumnDef[])
      : []),
    // srfReference itself renders separately as the link column, right
    // before this array starts — srfDate and description sit right after
    // it, then Quotation moves down to make room, per the updated layout.
    { key: "srfDate", label: "SRF Date", type: "date" },
    { key: "description", label: "Description", type: "text" },
    { key: "quotationNo", label: "Quotation No", type: "text" },
    {
      key: "quotationValue",
      label: "Quotation Value",
      type: "number",
      align: "right",
      isCurrency: true,
    },
    { key: "quotationDate", label: "Quotation Date", type: "date" },
    { key: "poNo", label: "PO No.", type: "text" },
    {
      key: "poValue",
      label: "PO Value",
      type: "number",
      align: "right",
      isCurrency: true,
    },
    { key: "poDate", label: "PO Date", type: "date" },
    { key: "type", label: "Type", type: "select", options: TYPES },
    { key: "jobType", label: "Job Type", type: "select", options: JOB_TYPES },
    {
      key: "section",
      label: "Section",
      type: "select",
      options: sectionOptions,
    },
    { key: "requester", label: "Requester", type: "text" },
    { key: "dateStart", label: "Date Start", type: "date" },
    { key: "dateEnd", label: "Date End", type: "date" },
    {
      key: "jobCompleted",
      label: "Job Completed",
      type: "select",
      options: YES_NO,
      align: "center",
      colorMap: YES_NO_COLORS,
    },
    {
      key: "tsFromWorker",
      label: "TS From Worker",
      type: "date",
      align: "center",
      greenIfFilled: true,
    },
    {
      key: "mcsDocStatus",
      label: "MCS Doc Status",
      type: "select",
      options: MCS_STATUSES,
      colorMap: MCS_DOC_COLORS,
    },
    {
      key: "cwcApproval",
      label: "CWC Approval",
      type: "select",
      options: YES_NO,
      colorMap: YES_NO_COLORS,
    },
    {
      key: "srfSubmission",
      label: "SRF Submission Status",
      type: "select",
      options: SRF_STATUSES,
      colorMap: SRF_SUBMISSION_COLORS,
    },
    { key: "invoiceNo", label: "Our Invoice No.", type: "text" },
    { key: "invoiceDate", label: "Invoice Date", type: "date" },
    {
      key: "invoiceAmount",
      label: "Invoice Amount",
      type: "number",
      align: "right",
      isCurrency: true,
    },
    { key: "scSubmissionDate", label: "SC Submission Date", type: "date" },
    {
      key: "cost",
      label: "Cost",
      type: "number",
      align: "right",
      isCurrency: true,
    },
    {
      key: "miscCost",
      label: "Misc Cost %",
      type: "number",
      align: "right",
      isPct: true,
    },
    { key: "totalCost", label: "Total Cost", type: "readonly", align: "right" },
    { key: "margin", label: "Margin", type: "readonly", align: "right" },
    { key: "profit", label: "Profit", type: "readonly", align: "right" },
    { key: "erpDate", label: "ERP Date", type: "date" },
    {
      key: "paymentStatus",
      label: "Status",
      type: "select",
      options: PAYMENT_STATUSES,
      colorMap: PAYMENT_STATUS_COLORS,
    },
    { key: "expectedPayment", label: "Expected Payment", type: "readonly" },
    { key: "remark", label: "Remark", type: "text" },
    {
      key: "remarkPriority",
      label: "Remark Priority",
      type: "select",
      options: PRIORITIES,
      colorMap: PRIORITY_COLORS,
    },
  ];
}

// Maps a field key to its ColumnDef — used by the grouped cells below
// instead of positional array slicing, since groups no longer sit in a
// fixed left-to-right order that a single split index could capture.
function colFor(columns: ColumnDef[], key: string): ColumnDef | undefined {
  return columns.find((c) => c.key === key);
}

// Every grouped column in the table. "srf" is special — it includes the
// srfReference link column, which isn't a normal EditableCell field, so
// SrfRow handles that one key differently inside the group.
const GROUPS: { title: string; keys: string[] }[] = [
  { title: "SRF", keys: ["srfReference", "srfDate"] },
  {
    title: "Quotation",
    keys: ["quotationNo", "quotationValue", "quotationDate"],
  },
  { title: "PO", keys: ["poNo", "poValue", "poDate"] },
  { title: "Type", keys: ["type", "jobType"] },
  { title: "Section", keys: ["section", "requester"] },
  {
    title: "Schedule",
    keys: ["dateStart", "dateEnd", "jobCompleted", "tsFromWorker"],
  },
  { title: "Status", keys: ["mcsDocStatus", "cwcApproval", "srfSubmission"] },
  { title: "Invoice", keys: ["invoiceNo", "invoiceDate", "invoiceAmount"] },
  { title: "Cost", keys: ["cost", "miscCost", "totalCost"] },
  { title: "Margin & Profit", keys: ["margin", "profit"] },
  {
    title: "Payment",
    keys: ["scSubmissionDate", "erpDate", "paymentStatus", "expectedPayment"],
  },
  { title: "Remark", keys: ["remark", "remarkPriority"] },
];
// Fields that exist in the config but weren't named in any group — left
// standalone rather than silently dropped or force-fit somewhere.
const STANDALONE_KEYS: string[] = [];

/* ── Component ────────────────────────────────────────────────────── */

/* ── Summary card above the table — count of records sitting at one step
   of the pipeline. ────────────────────────────────────────────────── */
function SummaryCard({
  label,
  hint,
  value,
  accent,
  tone,
  active,
  onClick,
  className = "",
}: {
  label: string;
  hint: string;
  value: number;
  accent: string;
  tone: string;
  active: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`${hint} — click to ${active ? "clear this filter" : "show only these"}`}
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors hover:bg-muted/40 ${
        active
          ? "border-primary ring-1 ring-primary bg-primary/5"
          : "border-border"
      } ${className}`}
    >
      <span className={`w-1 self-stretch rounded-l-md ${accent}`} />
      <div className="pl-1 flex-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground leading-none flex items-center gap-1">
          {label}
          {active && <X className="w-2.5 h-2.5 text-primary" />}
        </div>
        <div className={`text-base font-semibold leading-tight ${tone}`}>
          {value}
        </div>
      </div>
    </button>
  );
}

/* ── Row-colour legend chip, sitting next to the search box. ───────── */
function LegendSwatch({
  className,
  label,
}: {
  className: string;
  label: string;
}) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span
        className={`w-3 h-3 rounded-sm border border-border ${className}`}
      />
      {label}
    </span>
  );
}

/* ── Excel export — writes exactly what the table currently shows (the
   filtered/sorted rows and the visible columns, in the same order) with
   a thin border on every header and data cell, so the exported sheet
   reads as a bordered table rather than bare values. ───────────────── */
async function exportXlsx(rows: ChildRecord[], cols: ColumnDef[]) {
  // Dynamically imported so the ~1MB exceljs bundle only loads when
  // someone actually clicks Export, not on every page load.
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("SRF List");

  const headers = ["No", "SRF Reference", ...cols.map((c) => c.label)];
  const widthOf = (label: string, col?: ColumnDef) =>
    col?.key === "description" || col?.key === "remark"
      ? 40
      : col?.type === "date"
        ? 12
        : Math.max(10, Math.min(28, label.length + 4));
  sheet.columns = [
    { width: 6 },
    { width: 18 },
    ...cols.map((c) => ({ width: widthOf(c.label, c) })),
  ];

  const thin = { style: "thin" as const, color: { argb: "FF000000" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const headerFill: any = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFF2F2F2" },
  };

  const headerRow = sheet.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.fill = headerFill;
    cell.border = border;
  });

  // Dates go in as real Excel dates (built in UTC so the day can't shift)
  // formatted dd/mm/yyyy, rather than as raw "YYYY-MM-DD" text.
  const DATE_FMT = "dd/mm/yyyy";
  const asDate = (v: unknown): Date | null => {
    if (typeof v !== "string") return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return isNaN(d.getTime()) ? null : d;
  };

  const rmFormat = '"RM "#,##0.00;[Red]"-RM "#,##0.00';
  rows.forEach((r, i) => {
    const values: (string | number | Date | null)[] = [
      r.runningNumber ?? i + 1,
      r.srfReference ?? "",
    ];
    for (const c of cols) {
      const raw = r[c.key as keyof ChildRecord] as string | number | null;
      const asDateValue = asDate(raw);
      values.push(
        asDateValue ??
          raw ??
          (c.type === "number" || c.type === "readonly" ? null : ""),
      );
    }
    const row = sheet.addRow(values);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = border;
      const col = cols[colNumber - 3];
      if (!col) return;
      if (cell.value instanceof Date) {
        cell.numFmt = DATE_FMT;
        cell.alignment = { horizontal: "center" };
      } else if (
        col.isCurrency ||
        col.key === "totalCost" ||
        col.key === "profit"
      ) {
        cell.numFmt = rmFormat;
        cell.alignment = { horizontal: "right" };
      } else if (col.isPct || col.key === "margin") {
        cell.numFmt = "0.00%";
        cell.alignment = { horizontal: "right" };
      } else if (col.align === "right") {
        cell.alignment = { horizontal: "right" };
      } else if (col.align === "center") {
        cell.alignment = { horizontal: "center" };
      }
    });
  });

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 2 }];

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "SRF List.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

export default function SrfList({
  records,
  onRowClick,
  sections,
  onUnsavedChange,
  onSaved,
  showParentContract = false,
}: {
  records: ChildRecord[];
  onRowClick: (id: number) => void;
  // Adds a leading "Parent Contract" column, for a list whose rows come from
  // more than one contract — the dashboard drill-down. Off inside a
  // contract's own workspace, where every row shares one parent.
  showParentContract?: boolean;
  // Sections registered on the parent contract — populates the Section dropdown.
  sections?: string[];
  // Lets the parent guard tab switches / navigation while a save is still
  // in flight or has failed and is waiting to be retried.
  onUnsavedChange?: (hasUnsaved: boolean) => void;
  // Called (debounced) after a successful save so the parent can refetch
  // the underlying list — the optimistic `overrides` below only live in
  // this component's local state, so without this the cached query data
  // never actually catches up, and a remount (e.g. switching tabs and back)
  // would show the stale pre-edit value even though the save succeeded.
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const [globalSearch, setGlobalSearch] = useState("");
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  // One entry per date column in DATE_FILTER_FIELDS. A missing key or a
  // null value means "no filter" — everything passes. A Set means only
  // rows whose date is in that exact set pass, see DateTreeFilter.
  const [dateFilters, setDateFilters] = useState<
    Record<string, Set<string> | null>
  >({});
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // Not persisted anywhere on purpose — resets automatically the moment
  // this component remounts (switching to a different contract's SRF list).
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"classic" | "grouped">("classic");
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Which summary card is currently acting as a filter (null = none).
  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(null);
  // Which SRFs are currently locked (open for editing) by someone else —
  // relies on the parent contract's room already being joined elsewhere
  // (contract-workspace's own useContractRealtime call on the parent id).
  const [lockedRows, setLockedRows] = useState<Map<number, RealtimeUser>>(
    new Map(),
  );
  useChildLockWatcher((contractId, status) => {
    setLockedRows((prev) => {
      const next = new Map(prev);
      if (status.locked && status.holder) next.set(contractId, status.holder);
      else next.delete(contractId);
      return next;
    });
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const ROW_HEIGHT =
    viewMode === "classic"
      ? CLASSIC_ROW_HEIGHT
      : DESC_ROW_HEIGHT + DATA_ROW_HEIGHT; // must match the fixed row height(s) for the active view
  const [viewportHeight, setViewportHeight] = useState(560); // replaced by the measured value below once mounted
  const OVERSCAN = 10; // extra rows rendered above/below the visible window

  // Fill down to the bottom of the visible window instead of stopping at a
  // fixed 560px — measured rather than done with CSS flex-1 because the
  // virtualizer's row-count math (visibleCount below) needs an actual
  // pixel number, not just a stretchy box. Re-measures on window resize;
  // 24px is breathing room below the table before the page's own edge.
  useEffect(() => {
    function measure() {
      if (!scrollRef.current) return;
      const top = scrollRef.current.getBoundingClientRect().top;
      const available = window.innerHeight - top - 24;
      setViewportHeight(Math.max(240, Math.floor(available)));
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // Local optimistic overlay so edits show instantly without waiting on a
  // full refetch, while still calling the real API in the background.
  const [overrides, setOverrides] = useState<
    Record<number, Partial<ChildRecord>>
  >({});
  const [savingCell, setSavingCell] = useState<string | null>(null); // `${id}:${field}`
  // Cells currently in flight, and cells whose save failed and are waiting
  // to be retried — surfaced in a persistent banner so a failed edit is
  // never silently lost, and the browser warns before leaving the page.
  const [pendingCells, setPendingCells] = useState<Set<string>>(new Set());
  const [failedEdits, setFailedEdits] = useState<
    Record<
      string,
      { id: number; field: keyof ChildRecord; value: string | number | null }
    >
  >({});
  const refetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rows: ChildRecord[] = useMemo(
    () =>
      records.map((r) => (overrides[r.id] ? { ...r, ...overrides[r.id] } : r)),
    [records, overrides],
  );

  const columns = useMemo(
    () =>
      buildColumns(
        sections && sections.length > 0
          ? sections
          : uniqueValues(records, "section"),
        showParentContract,
      ),
    [sections, records, showParentContract],
  );
  // Total physical columns in the data row — depends on view mode.
  // Grouped: running number + one per group with a visible field + any
  // visible standalone field. Classic: running number + every visible
  // flat column + the SRF Reference link column.
  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenColumns.has(String(c.key))),
    [columns, hiddenColumns],
  );
  const beforeCols = useMemo(
    () => visibleColumns.slice(0, 0),
    [visibleColumns],
  );
  const afterCols = useMemo(() => visibleColumns.slice(0), [visibleColumns]);
  const totalCols = useMemo(() => {
    if (viewMode === "classic") {
      return 1 + beforeCols.length + 1 + afterCols.length;
    }
    const groupCols = GROUPS.filter((g) =>
      g.keys.some((k) => !hiddenColumns.has(k)),
    ).length;
    const standaloneCols = STANDALONE_KEYS.filter(
      (k) => !hiddenColumns.has(k),
    ).length;
    return 1 + groupCols + standaloneCols;
  }, [viewMode, beforeCols, afterCols, hiddenColumns]);

  const handleSave = useCallback(
    async (
      id: number,
      field: keyof ChildRecord,
      value: string | number | null,
    ) => {
      const cellKey = `${id}:${String(field)}`;
      setOverrides((prev) => ({
        ...prev,
        [id]: { ...prev[id], [field]: value },
      }));
      setSavingCell(cellKey);
      setPendingCells((prev) => new Set(prev).add(cellKey));
      setFailedEdits((prev) => {
        const { [cellKey]: _drop, ...rest } = prev;
        return rest;
      }); // clear any prior failure for this cell
      try {
        await updateContract(id, { [field]: value } as any);
        setPendingCells((prev) => {
          const next = new Set(prev);
          next.delete(cellKey);
          return next;
        });
        if (onSaved) {
          if (refetchDebounceRef.current)
            clearTimeout(refetchDebounceRef.current);
          refetchDebounceRef.current = setTimeout(() => onSaved(), 800);
        }
      } catch (err) {
        toast({
          title: "Failed to save",
          description:
            err instanceof Error
              ? err.message
              : `Couldn't update ${String(field)}. It's kept here so you can retry.`,
          variant: "destructive",
        });
        setPendingCells((prev) => {
          const next = new Set(prev);
          next.delete(cellKey);
          return next;
        });
        setFailedEdits((prev) => ({
          ...prev,
          [cellKey]: { id, field, value },
        }));
        // Keep the optimistic value on screen (don't roll back) so the edit
        // isn't visually lost — it stays flagged as failed until retried.
      } finally {
        setSavingCell((cur) => (cur === cellKey ? null : cur));
      }
    },
    [toast, onSaved],
  );

  const failedCount = Object.keys(failedEdits).length;
  const pendingCount = pendingCells.size;

  const retryAllFailed = useCallback(() => {
    const entries = Object.values(failedEdits);
    for (const e of entries) handleSave(e.id, e.field, e.value);
  }, [failedEdits, handleSave]);

  // Warn before leaving the page (refresh, close, back) while anything is
  // still saving or has failed to save.
  useEffect(() => {
    if (pendingCount === 0 && failedCount === 0) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [pendingCount, failedCount]);

  useEffect(() => {
    onUnsavedChange?.(pendingCount > 0 || failedCount > 0);
  }, [pendingCount, failedCount, onUnsavedChange]);

  useEffect(() => {
    return () => {
      if (refetchDebounceRef.current) clearTimeout(refetchDebounceRef.current);
    };
  }, []);

  const typeOptions = useMemo(() => uniqueValues(records, "type"), [records]);
  const jobTypeOptions = useMemo(
    () => uniqueValues(records, "jobType"),
    [records],
  );
  const sectionFilterOptions = useMemo(
    () => uniqueValues(records, "section"),
    [records],
  );
  const submissionOptions = useMemo(
    () => uniqueValues(records, "srfSubmission"),
    [records],
  );
  const paymentOptions = useMemo(
    () => uniqueValues(records, "paymentStatus"),
    [records],
  );
  const mcsDocStatusOptions = useMemo(
    () => uniqueValues(records, "mcsDocStatus"),
    [records],
  );
  const cwcApprovalOptions = useMemo(
    () => uniqueValues(records, "cwcApproval"),
    [records],
  );
  const jobCompletedOptions = useMemo(
    () => uniqueValues(records, "jobCompleted"),
    [records],
  );
  const remarkPriorityOptions = useMemo(
    () => uniqueValues(records, "remarkPriority"),
    [records],
  );

  const baseRows = useMemo(() => {
    const q = globalSearch.toLowerCase().trim();
    const filtered = rows.filter((r) => {
      if (q) {
        const hay = [
          r.srfReference,
          r.description,
          r.quotationNo,
          r.poNo,
          r.invoiceNo,
          r.requester,
          r.section,
          r.type,
          r.jobType,
          r.remark,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (
        colFilters.srfRef &&
        !(r.srfReference || "")
          .toLowerCase()
          .includes(colFilters.srfRef.toLowerCase())
      )
        return false;
      if (
        colFilters.quotationNo &&
        !(r.quotationNo || "")
          .toLowerCase()
          .includes(colFilters.quotationNo.toLowerCase())
      )
        return false;
      if (
        colFilters.poNo &&
        !(r.poNo || "").toLowerCase().includes(colFilters.poNo.toLowerCase())
      )
        return false;
      if (
        colFilters.invoiceNo &&
        !(r.invoiceNo || "")
          .toLowerCase()
          .includes(colFilters.invoiceNo.toLowerCase())
      )
        return false;
      if (colFilters.type && r.type !== colFilters.type) return false;
      if (colFilters.jobType && r.jobType !== colFilters.jobType) return false;
      if (colFilters.section && r.section !== colFilters.section) return false;
      if (
        colFilters.srfSubmission &&
        r.srfSubmission !== colFilters.srfSubmission
      )
        return false;
      if (
        colFilters.paymentStatus &&
        r.paymentStatus !== colFilters.paymentStatus
      )
        return false;
      if (colFilters.mcsDocStatus && r.mcsDocStatus !== colFilters.mcsDocStatus)
        return false;
      if (colFilters.cwcApproval && r.cwcApproval !== colFilters.cwcApproval)
        return false;
      if (colFilters.jobCompleted && r.jobCompleted !== colFilters.jobCompleted)
        return false;
      if (
        colFilters.remarkPriority &&
        r.remarkPriority !== colFilters.remarkPriority
      )
        return false;
      for (const field of DATE_FILTER_FIELDS) {
        const set = dateFilters[field];
        if (!set) continue;
        const raw = r[field] as string | null;
        if (!raw) return false;
        const norm = raw.slice(0, 10);
        if (!set.has(norm)) return false;
      }
      return true;
    });

    // Running number is text ("176", "176.1", "176.2") — parse numerically
    // so 176.2 sorts before 176.10, not after it as a plain string compare
    // would. Rows without a running number sort to the end regardless of
    // direction, rather than jumping to the front on a descending sort.
    const parsed = (v: string | null | undefined): number => {
      if (!v) return Number.POSITIVE_INFINITY;
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
    };
    filtered.sort((a, b) => {
      const av = parsed(a.runningNumber);
      const bv = parsed(b.runningNumber);
      if (av === bv) return 0;
      return sortDir === "asc" ? av - bv : bv - av;
    });
    return filtered;
  }, [rows, globalSearch, colFilters, dateFilters, sortDir]);

  // Clicking a summary card narrows the table to just that step. The cards
  // keep counting baseRows, so the other three counts don't collapse to
  // zero the moment one card is active.
  const filteredRows = useMemo(
    () => (statusFilter ? baseRows.filter(STATUS_PREDICATES[statusFilter]) : baseRows),
    [baseRows, statusFilter],
  );

  /**
   * The footer figures, keyed by column so the total row can be built from
   * the same visible-column list the header and body use. The previous
   * footer hard-coded its colSpans, which meant the Quotation Value and PO
   * Value totals printed two columns to the left of the figures they were
   * totalling, and hiding a column — or switching to the grouped view —
   * shifted the whole row further out.
   *
   * PO No. has no sum, so it totals the only way a reference column can:
   * how many of the listed SRFs actually have a PO raised against them.
   */
  const columnTotals = useMemo(() => {
    const sum = (pick: (r: ChildRecord) => number | null | undefined) =>
      filteredRows.reduce((n, r) => n + (pick(r) ?? 0), 0);
    const invoiceAmount = sum((r) => r.invoiceAmount);
    const totalCost = sum((r) => r.totalCost);
    const withPo = filteredRows.filter((r) => (r.poNo ?? "").trim() !== "").length;
    return {
      quotationValue: MYR(sum((r) => r.quotationValue)),
      poNo: `${withPo} of ${filteredRows.length}`,
      poValue: MYR(sum((r) => r.poValue)),
      invoiceAmount: MYR(invoiceAmount),
      cost: MYR(sum((r) => r.cost)),
      totalCost: MYR(totalCost),
      margin:
        invoiceAmount > 0 ? PCT((invoiceAmount - totalCost) / invoiceAmount) : "—",
      profit: MYR(sum((r) => r.profit)),
    } as Record<string, string>;
  }, [filteredRows]);

  useEffect(() => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [globalSearch, colFilters, dateFilters, statusFilter]);

  // Only render the rows actually within (or near) the visible scroll
  // window — with 35 columns × potentially hundreds of SRFs, rendering
  // every row's inputs at once is what was making this laggy.
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT);
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    filteredRows.length,
    startIndex + visibleCount + OVERSCAN * 2,
  );
  const visibleRows = filteredRows.slice(startIndex, endIndex);
  const topSpacerHeight = startIndex * ROW_HEIGHT;
  const bottomSpacerHeight = (filteredRows.length - endIndex) * ROW_HEIGHT;

  // Summary counts for the cards above the table. Based on baseRows —
  // everything the search and column filters leave — so the counts stay
  // stable while one card is being used as a filter.
  const summary = useMemo(
    () => ({
      closure: baseRows.filter(STATUS_PREDICATES.closure).length,
      invoice: baseRows.filter(STATUS_PREDICATES.invoice).length,
      sc: baseRows.filter(STATUS_PREDICATES.sc).length,
      ongoing: baseRows.filter(STATUS_PREDICATES.ongoing).length,
    }),
    [baseRows],
  );

  const updateFilter = (key: string, value: string) => {
    setColFilters((prev) => {
      const next = { ...prev };
      if (value && value !== "__all__") next[key] = value;
      else delete next[key];
      return next;
    });
  };

  const toggleStatusFilter = (key: StatusFilter) =>
    setStatusFilter((prev) => (prev === key ? null : key));

  const clearAllFilters = () => {
    setColFilters({});
    setGlobalSearch("");
    setStatusFilter(null);
  };

  const hasActiveFilters =
    !!globalSearch || Object.keys(colFilters).length > 0 || !!statusFilter;

  return (
    <div className="flex flex-col">
      {(pendingCount > 0 || failedCount > 0) && (
        <div
          className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-xs ${failedCount > 0 ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" : "bg-amber-50 text-amber-700 dark:bg-amber-400/15 dark:text-amber-200"}`}
        >
          <span className="flex items-center gap-1.5">
            {failedCount > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                {failedCount} change{failedCount === 1 ? "" : "s"} failed to
                save
                {pendingCount > 0 && ` — ${pendingCount} still saving…`}
              </>
            ) : (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving {pendingCount} change{pendingCount === 1 ? "" : "s"}…
              </>
            )}
          </span>
          {failedCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-xs gap-1.5 border-red-300 text-red-700 hover:bg-red-100 dark:border-red-500/50 dark:text-red-300 dark:hover:bg-red-500/20"
              onClick={retryAllFailed}
            >
              <Save className="w-3 h-3" /> Retry & Save
            </Button>
          )}
        </div>
      )}
      {/* Pipeline summary — one card per outstanding step, Ongoing last */}
      <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
        <SummaryCard
          label="Ongoing Job"
          hint="Today falls between the job's start and end date"
          value={summary.ongoing}
          accent="bg-yellow-400"
          tone="text-yellow-700 dark:text-yellow-300"
          active={statusFilter === "ongoing"}
          onClick={() => toggleStatusFilter("ongoing")}
        />
        <SummaryCard
          label="Pending Closure"
          hint="Job is past its end date but SRF submission isn't Complete"
          value={summary.closure}
          accent="bg-orange-600"
          tone="text-orange-700 dark:text-orange-300"
          active={statusFilter === "closure"}
          onClick={() => toggleStatusFilter("closure")}
        />
        <SummaryCard
          label="Pending Invoice"
          hint="MCS & CWC done, invoice not finalised yet"
          value={summary.invoice}
          accent="bg-orange-400"
          tone="text-orange-700 dark:text-orange-300"
          active={statusFilter === "invoice"}
          onClick={() => toggleStatusFilter("invoice")}
        />
        <SummaryCard
          label="Pending SC"
          hint="SRF submission is Complete, service confirmation has no date yet"
          value={summary.sc}
          accent="bg-sky-400"
          tone="text-sky-700 dark:text-sky-300"
          active={statusFilter === "sc"}
          onClick={() => toggleStatusFilter("sc")}
        />
      </div>
      {/* Global search */}
      <div className="px-3 py-2 border-b flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search across all columns..."
            className="pl-7 h-7 text-xs"
          />
        </div>
        {/* What the row colours mean */}
        <div className="hidden md:flex items-center gap-3 text-[10px] text-muted-foreground shrink-0">
          <LegendSwatch className={ONGOING_TINT} label="Ongoing job" />
          <LegendSwatch className={CLOSURE_TINT} label="Pending closure" />
          <LegendSwatch className={CANCELLED_TINT} label="Cancelled" />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center border border-border rounded-md overflow-hidden text-[11px]">
            <button
              onClick={() => setViewMode("classic")}
              className={`px-2 py-1 transition-colors ${viewMode === "classic" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
              title="Classic view — one row per record, every column individually"
            >
              Classic
            </button>
            <button
              onClick={() => setViewMode("grouped")}
              className={`px-2 py-1 border-l border-border transition-colors ${viewMode === "grouped" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
              title="Grouped view — related fields stacked together, description on top"
            >
              Grouped
            </button>
          </div>
          <button
            onClick={async () => {
              setExporting(true);
              try {
                await exportXlsx(filteredRows, visibleColumns);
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
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Export
          </button>
          <div className="relative">
            <button
              onClick={() => setColumnsMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1 text-muted-foreground hover:bg-muted transition-colors"
            >
              <Columns3 className="w-3.5 h-3.5" /> Columns{" "}
              {hiddenColumns.size > 0 ? `(${hiddenColumns.size} hidden)` : ""}
            </button>
            {columnsMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setColumnsMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1 z-40 bg-card border border-border rounded-lg shadow-lg p-2 w-56 max-h-80 overflow-y-auto">
                  <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-border">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Show/Hide Columns
                    </span>
                    {hiddenColumns.size > 0 && (
                      <button
                        onClick={() => setHiddenColumns(new Set())}
                        className="text-[10px] text-primary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {columns.map((c) => (
                    <label
                      key={String(c.key)}
                      className="flex items-center gap-2 px-1 py-1 text-xs rounded hover:bg-muted/50 cursor-pointer"
                    >
                      <Checkbox
                        checked={!hiddenColumns.has(String(c.key))}
                        onCheckedChange={(checked) => {
                          setHiddenColumns((prev) => {
                            const next = new Set(prev);
                            if (checked) next.delete(String(c.key));
                            else next.add(String(c.key));
                            return next;
                          });
                        }}
                      />
                      {c.label}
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

      {/* Scrollable table container with side buttons */}
      <div className="relative group">
        <button
          onClick={() =>
            scrollRef.current?.scrollBy({ left: -300, behavior: "smooth" })
          }
          className="absolute left-0 top-1/2 -translate-y-1/2 z-20 bg-card/90 border border-border rounded-full p-1.5 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
          aria-label="Scroll left"
        >
          <ChevronLeft className="w-4 h-4 text-muted-foreground" />
        </button>
        <button
          onClick={() =>
            scrollRef.current?.scrollBy({ left: 300, behavior: "smooth" })
          }
          className="absolute right-0 top-1/2 -translate-y-1/2 z-20 bg-card/90 border border-border rounded-full p-1.5 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity hover:bg-muted"
          aria-label="Scroll right"
        >
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        </button>
        <div
          ref={scrollRef}
          className="overflow-auto"
          style={{ height: viewportHeight }}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          <table className="text-[11px] whitespace-nowrap border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="border-b border-border bg-muted">
                <th
                  onClick={() =>
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                  }
                  className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 cursor-pointer select-none hover:bg-muted/80"
                  title="Sort by running number"
                >
                  <span className="flex items-center justify-center gap-1">
                    No{" "}
                    {sortDir === "asc" ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </span>
                </th>
                {viewMode === "classic" ? (
                  <>
                    <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-[110px] min-w-[110px] max-w-[110px]">
                      <div className="flex items-center justify-center gap-1">
                        <span className="truncate">SRF Reference</span>
                        <HeaderFilter
                          active={!!colFilters.srfRef}
                          label={FILTER_LABELS.srfRef}
                        >
                          <Input
                            value={colFilters.srfRef || ""}
                            onChange={(e) => updateFilter("srfRef", e.target.value)}
                            placeholder="Filter…"
                            className="h-7 w-full text-xs px-2"
                            autoFocus
                          />
                        </HeaderFilter>
                      </div>
                    </th>
                    {!hiddenColumns.has("srfDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SRF Date</span>
                          <DateTreeFilter
                            label="SRF Date"
                            dates={rows.map((r) => r.srfDate)}
                            selected={dateFilters.srfDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                srfDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("description") && (
                      <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                        Description
                      </th>
                    )}
                    {!hiddenColumns.has("quotationNo") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation No</span>
                          <HeaderFilter
                            active={!!colFilters.quotationNo}
                            label={FILTER_LABELS.quotationNo}
                          >
                            <Input
                              value={colFilters.quotationNo || ""}
                              onChange={(e) => updateFilter("quotationNo", e.target.value)}
                              placeholder="Filter…"
                              className="h-7 w-full text-xs px-2"
                              autoFocus
                            />
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("quotationValue") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        Quotation Value
                      </th>
                    )}
                    {!hiddenColumns.has("quotationDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation Date</span>
                          <DateTreeFilter
                            label="Quotation Date"
                            dates={rows.map((r) => r.quotationDate)}
                            selected={dateFilters.quotationDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                quotationDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("poNo") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>PO No.</span>
                          <HeaderFilter
                            active={!!colFilters.poNo}
                            label={FILTER_LABELS.poNo}
                          >
                            <Input
                              value={colFilters.poNo || ""}
                              onChange={(e) => updateFilter("poNo", e.target.value)}
                              placeholder="Filter…"
                              className="h-7 w-full text-xs px-2"
                              autoFocus
                            />
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("poValue") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        PO Value
                      </th>
                    )}
                    {!hiddenColumns.has("poDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>PO Date</span>
                          <DateTreeFilter
                            label="PO Date"
                            dates={rows.map((r) => r.poDate)}
                            selected={dateFilters.poDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                poDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("type") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Type</span>
                          <HeaderFilter
                            active={!!colFilters.type}
                            label={FILTER_LABELS.type}
                          >
                            <Select
                              value={colFilters.type || "__all__"}
                              onValueChange={(v) => updateFilter("type", v)}
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {typeOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("jobType") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Job Type</span>
                          <HeaderFilter
                            active={!!colFilters.jobType}
                            label={FILTER_LABELS.jobType}
                          >
                            <Select
                              value={colFilters.jobType || "__all__"}
                              onValueChange={(v) => updateFilter("jobType", v)}
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {jobTypeOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("section") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Section</span>
                          <HeaderFilter
                            active={!!colFilters.section}
                            label={FILTER_LABELS.section}
                          >
                            <Select
                              value={colFilters.section || "__all__"}
                              onValueChange={(v) => updateFilter("section", v)}
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {sectionFilterOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("requester") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        Requester
                      </th>
                    )}
                    {!hiddenColumns.has("dateStart") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Date Start</span>
                          <DateTreeFilter
                            label="Date Start"
                            dates={rows.map((r) => r.dateStart)}
                            selected={dateFilters.dateStart ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                dateStart: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("dateEnd") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Date End</span>
                          <DateTreeFilter
                            label="Date End"
                            dates={rows.map((r) => r.dateEnd)}
                            selected={dateFilters.dateEnd ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                dateEnd: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("jobCompleted") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Job Completed</span>
                          <HeaderFilter
                            active={!!colFilters.jobCompleted}
                            label={FILTER_LABELS.jobCompleted}
                          >
                            <Select
                              value={colFilters.jobCompleted || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("jobCompleted", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {jobCompletedOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("tsFromWorker") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>TS From Worker</span>
                          <DateTreeFilter
                            label="TS From Worker"
                            dates={rows.map((r) => r.tsFromWorker)}
                            selected={dateFilters.tsFromWorker ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                tsFromWorker: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("mcsDocStatus") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>MCS Doc Status</span>
                          <HeaderFilter
                            active={!!colFilters.mcsDocStatus}
                            label={FILTER_LABELS.mcsDocStatus}
                          >
                            <Select
                              value={colFilters.mcsDocStatus || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("mcsDocStatus", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {mcsDocStatusOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("cwcApproval") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>CWC Approval</span>
                          <HeaderFilter
                            active={!!colFilters.cwcApproval}
                            label={FILTER_LABELS.cwcApproval}
                          >
                            <Select
                              value={colFilters.cwcApproval || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("cwcApproval", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {cwcApprovalOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("srfSubmission") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SRF Submission</span>
                          <HeaderFilter
                            active={!!colFilters.srfSubmission}
                            label={FILTER_LABELS.srfSubmission}
                          >
                            <Select
                              value={colFilters.srfSubmission || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("srfSubmission", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {submissionOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("invoiceNo") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Our Invoice No.</span>
                          <HeaderFilter
                            active={!!colFilters.invoiceNo}
                            label={FILTER_LABELS.invoiceNo}
                          >
                            <Input
                              value={colFilters.invoiceNo || ""}
                              onChange={(e) => updateFilter("invoiceNo", e.target.value)}
                              placeholder="Filter…"
                              className="h-7 w-full text-xs px-2"
                              autoFocus
                            />
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("invoiceDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Invoice Date</span>
                          <DateTreeFilter
                            label="Invoice Date"
                            dates={rows.map((r) => r.invoiceDate)}
                            selected={dateFilters.invoiceDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                invoiceDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("invoiceAmount") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        Invoice Amount
                      </th>
                    )}
                    {!hiddenColumns.has("scSubmissionDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SC Submission Date</span>
                          <DateTreeFilter
                            label="SC Submission Date"
                            dates={rows.map((r) => r.scSubmissionDate)}
                            selected={dateFilters.scSubmissionDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                scSubmissionDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("cost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        Cost
                      </th>
                    )}
                    {!hiddenColumns.has("miscCost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        Misc Cost %
                      </th>
                    )}
                    {!hiddenColumns.has("totalCost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        Total Cost
                      </th>
                    )}
                    {!hiddenColumns.has("margin") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        Margin
                      </th>
                    )}
                    {!hiddenColumns.has("profit") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                        Profit
                      </th>
                    )}
                    {!hiddenColumns.has("erpDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>ERP Date</span>
                          <DateTreeFilter
                            label="ERP Date"
                            dates={rows.map((r) => r.erpDate)}
                            selected={dateFilters.erpDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                erpDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("paymentStatus") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Status</span>
                          <HeaderFilter
                            active={!!colFilters.paymentStatus}
                            label={FILTER_LABELS.paymentStatus}
                          >
                            <Select
                              value={colFilters.paymentStatus || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("paymentStatus", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {paymentOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("expectedPayment") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        Expected Payment
                      </th>
                    )}
                    {!hiddenColumns.has("remark") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                        Remark
                      </th>
                    )}
                    {!hiddenColumns.has("remarkPriority") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Remark Priority</span>
                          <HeaderFilter
                            active={!!colFilters.remarkPriority}
                            label={FILTER_LABELS.remarkPriority}
                          >
                            <Select
                              value={colFilters.remarkPriority || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("remarkPriority", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {remarkPriorityOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                  </>
                ) : (
                  <>
                    {/* Grouped headers — order matches GROUPS. Each keeps any
                   filter controls that used to belong to its individual
                   fields, just stacked together in one header now. */}
                    {GROUPS[0].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SRF</span>
                          <div className="flex items-center gap-1">
                            <HeaderFilter
                              active={!!colFilters.srfRef}
                              label={FILTER_LABELS.srfRef}
                            >
                              <Input
                                value={colFilters.srfRef || ""}
                                onChange={(e) => updateFilter("srfRef", e.target.value)}
                                placeholder="Filter…"
                                className="h-7 w-full text-xs px-2"
                                autoFocus
                              />
                            </HeaderFilter>
                            <DateTreeFilter
                              label="SRF Date"
                              dates={rows.map((r) => r.srfDate)}
                              selected={dateFilters.srfDate ?? null}
                              onChange={(next) =>
                                setDateFilters((prev) => ({
                                  ...prev,
                                  srfDate: next,
                                }))
                              }
                            />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[1].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation</span>
                          <div className="flex items-center gap-1">
                            <HeaderFilter
                              active={!!colFilters.quotationNo}
                              label={FILTER_LABELS.quotationNo}
                            >
                              <Input
                                value={colFilters.quotationNo || ""}
                                onChange={(e) => updateFilter("quotationNo", e.target.value)}
                                placeholder="Filter…"
                                className="h-7 w-full text-xs px-2"
                                autoFocus
                              />
                            </HeaderFilter>
                            <DateTreeFilter
                              label="Quotation Date"
                              dates={rows.map((r) => r.quotationDate)}
                              selected={dateFilters.quotationDate ?? null}
                              onChange={(next) =>
                                setDateFilters((prev) => ({
                                  ...prev,
                                  quotationDate: next,
                                }))
                              }
                            />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[2].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>PO</span>
                          <div className="flex items-center gap-1">
                            <HeaderFilter
                              active={!!colFilters.poNo}
                              label={FILTER_LABELS.poNo}
                            >
                              <Input
                                value={colFilters.poNo || ""}
                                onChange={(e) => updateFilter("poNo", e.target.value)}
                                placeholder="Filter…"
                                className="h-7 w-full text-xs px-2"
                                autoFocus
                              />
                            </HeaderFilter>
                            <DateTreeFilter
                              label="PO Date"
                              dates={rows.map((r) => r.poDate)}
                              selected={dateFilters.poDate ?? null}
                              onChange={(next) =>
                                setDateFilters((prev) => ({
                                  ...prev,
                                  poDate: next,
                                }))
                              }
                            />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[3].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>Type</span>
                            <HeaderFilter
                              active={!!colFilters.type}
                              label={FILTER_LABELS.type}
                            >
                              <Select
                                value={colFilters.type || "__all__"}
                                onValueChange={(v) => updateFilter("type", v)}
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {typeOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Job Type
                            </span>
                            <HeaderFilter
                              active={!!colFilters.jobType}
                              label={FILTER_LABELS.jobType}
                            >
                              <Select
                                value={colFilters.jobType || "__all__"}
                                onValueChange={(v) => updateFilter("jobType", v)}
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {jobTypeOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[4].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Section</span>
                          <HeaderFilter
                            active={!!colFilters.section}
                            label={FILTER_LABELS.section}
                          >
                            <Select
                              value={colFilters.section || "__all__"}
                              onValueChange={(v) => updateFilter("section", v)}
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {sectionFilterOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                    {GROUPS[5].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>Schedule</span>
                            <HeaderFilter
                              active={!!colFilters.jobCompleted}
                              label={FILTER_LABELS.jobCompleted}
                            >
                              <Select
                                value={colFilters.jobCompleted || "__all__"}
                                onValueChange={(v) =>
                                  updateFilter("jobCompleted", v)
                                }
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {jobCompletedOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Dates
                            </span>
                            <div className="flex items-center gap-1">
                              <DateTreeFilter
                                label="Date Start"
                                dates={rows.map((r) => r.dateStart)}
                                selected={dateFilters.dateStart ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    dateStart: next,
                                  }))
                                }
                              />
                              <DateTreeFilter
                                label="Date End"
                                dates={rows.map((r) => r.dateEnd)}
                                selected={dateFilters.dateEnd ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    dateEnd: next,
                                  }))
                                }
                              />
                              <DateTreeFilter
                                label="TS From Worker"
                                dates={rows.map((r) => r.tsFromWorker)}
                                selected={dateFilters.tsFromWorker ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    tsFromWorker: next,
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[6].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>MCS Doc</span>
                            <HeaderFilter
                              active={!!colFilters.mcsDocStatus}
                              label={FILTER_LABELS.mcsDocStatus}
                            >
                              <Select
                                value={colFilters.mcsDocStatus || "__all__"}
                                onValueChange={(v) =>
                                  updateFilter("mcsDocStatus", v)
                                }
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {mcsDocStatusOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              CWC
                            </span>
                            <HeaderFilter
                              active={!!colFilters.cwcApproval}
                              label={FILTER_LABELS.cwcApproval}
                            >
                              <Select
                                value={colFilters.cwcApproval || "__all__"}
                                onValueChange={(v) =>
                                  updateFilter("cwcApproval", v)
                                }
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {cwcApprovalOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              SRF Sub.
                            </span>
                            <HeaderFilter
                              active={!!colFilters.srfSubmission}
                              label={FILTER_LABELS.srfSubmission}
                            >
                              <Select
                                value={colFilters.srfSubmission || "__all__"}
                                onValueChange={(v) =>
                                  updateFilter("srfSubmission", v)
                                }
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {submissionOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[7].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Invoice</span>
                          <div className="flex items-center gap-1">
                            <HeaderFilter
                              active={!!colFilters.invoiceNo}
                              label={FILTER_LABELS.invoiceNo}
                            >
                              <Input
                                value={colFilters.invoiceNo || ""}
                                onChange={(e) => updateFilter("invoiceNo", e.target.value)}
                                placeholder="Filter…"
                                className="h-7 w-full text-xs px-2"
                                autoFocus
                              />
                            </HeaderFilter>
                            <DateTreeFilter
                              label="Invoice Date"
                              dates={rows.map((r) => r.invoiceDate)}
                              selected={dateFilters.invoiceDate ?? null}
                              onChange={(next) =>
                                setDateFilters((prev) => ({
                                  ...prev,
                                  invoiceDate: next,
                                }))
                              }
                            />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[8].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        Cost
                      </th>
                    )}
                    {GROUPS[9].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        Margin &amp; Profit
                      </th>
                    )}
                    {GROUPS[10].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>Payment</span>
                            <HeaderFilter
                              active={!!colFilters.paymentStatus}
                              label={FILTER_LABELS.paymentStatus}
                            >
                              <Select
                                value={colFilters.paymentStatus || "__all__"}
                                onValueChange={(v) =>
                                  updateFilter("paymentStatus", v)
                                }
                              >
                                <SelectTrigger className="h-7 w-full text-xs px-2">
                                  <SelectValue placeholder="All" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__all__">All</SelectItem>
                                  {paymentOptions.map((o) => (
                                    <SelectItem key={o} value={o}>
                                      {o}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </HeaderFilter>
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Dates
                            </span>
                            <div className="flex items-center gap-1">
                              <DateTreeFilter
                                label="SC Submission Date"
                                dates={rows.map((r) => r.scSubmissionDate)}
                                selected={dateFilters.scSubmissionDate ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    scSubmissionDate: next,
                                  }))
                                }
                              />
                              <DateTreeFilter
                                label="ERP Date"
                                dates={rows.map((r) => r.erpDate)}
                                selected={dateFilters.erpDate ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    erpDate: next,
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[11].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Remark</span>
                          <HeaderFilter
                            active={!!colFilters.remarkPriority}
                            label={FILTER_LABELS.remarkPriority}
                          >
                            <Select
                              value={colFilters.remarkPriority || "__all__"}
                              onValueChange={(v) =>
                                updateFilter("remarkPriority", v)
                              }
                            >
                              <SelectTrigger className="h-7 w-full text-xs px-2">
                                <SelectValue placeholder="All" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__all__">All</SelectItem>
                                {remarkPriorityOptions.map((o) => (
                                  <SelectItem key={o} value={o}>
                                    {o}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </HeaderFilter>
                        </div>
                      </th>
                    )}
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={totalCols}
                    className="px-3 py-8 text-center text-muted-foreground"
                  >
                    {hasActiveFilters
                      ? "No SRF records match your search/filters."
                      : "No SRF records yet."}
                  </td>
                </tr>
              ) : (
                <>
                  {topSpacerHeight > 0 && (
                    <tr style={{ height: topSpacerHeight }} aria-hidden>
                      <td colSpan={totalCols} className="p-0" />
                    </tr>
                  )}
                  {visibleRows.map((r, i) =>
                    viewMode === "classic" ? (
                      <ClassicRow
                        key={r.id}
                        row={r}
                        idx={startIndex + i}
                        beforeCols={beforeCols}
                        afterCols={afterCols}
                        savingField={
                          savingCell?.startsWith(`${r.id}:`)
                            ? savingCell.slice(String(r.id).length + 1)
                            : null
                        }
                        onSave={handleSave}
                        onRowClick={onRowClick}
                        lockedBy={lockedRows.get(r.id) ?? null}
                      />
                    ) : (
                      <SrfRow
                        key={r.id}
                        row={r}
                        idx={startIndex + i}
                        columns={columns}
                        hiddenColumns={hiddenColumns}
                        totalCols={totalCols}
                        savingField={
                          savingCell?.startsWith(`${r.id}:`)
                            ? savingCell.slice(String(r.id).length + 1)
                            : null
                        }
                        onSave={handleSave}
                        onRowClick={onRowClick}
                        lockedBy={lockedRows.get(r.id) ?? null}
                      />
                    ),
                  )}
                  {bottomSpacerHeight > 0 && (
                    <tr style={{ height: bottomSpacerHeight }} aria-hidden>
                      <td colSpan={totalCols} className="p-0" />
                    </tr>
                  )}
                </>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                <td
                  className="px-2 py-2 sticky left-0 bg-muted/30"
                  colSpan={viewMode === "classic" ? 1 + beforeCols.length + 1 : 1}
                >
                  Total ({filteredRows.length} of {records.length})
                </td>
                {viewMode === "classic"
                  ? afterCols.map((col) => (
                      <td
                        key={String(col.key)}
                        className={`px-2 py-2 tabular-nums ${
                          col.align === "right" ? "text-right" : "text-center"
                        } ${col.key === "margin" ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                      >
                        {columnTotals[String(col.key)] ?? ""}
                      </td>
                    ))
                  : GROUPS.map((g) => {
                      // Mirrors GroupedCell: one td per group that has any
                      // visible field, so the totals stay under their group
                      // even when a field inside it is hidden.
                      const visibleKeys = g.keys.filter(
                        (k) => !hiddenColumns.has(k),
                      );
                      if (visibleKeys.length === 0) return null;
                      const totalled = visibleKeys.filter(
                        (k) => columnTotals[k] !== undefined,
                      );
                      return (
                        <td key={g.title} className="px-0 py-1 align-top">
                          <div className="flex flex-col gap-0.5">
                            {totalled.map((k) => (
                              <div key={k} className="px-2 leading-tight">
                                <div className="text-[8px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                                  {colFor(columns, k)?.label ?? k}
                                </div>
                                <div
                                  className={`text-[11px] tabular-nums ${
                                    k === "margin"
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : ""
                                  }`}
                                >
                                  {columnTotals[k]}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                {viewMode === "grouped" &&
                  STANDALONE_KEYS.filter((k) => !hiddenColumns.has(k)).map((k) => (
                    <td key={k} className="px-2 py-2 text-center tabular-nums">
                      {columnTotals[k] ?? ""}
                    </td>
                  ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
