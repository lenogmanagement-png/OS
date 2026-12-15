import type { SupportServicesProfitability } from "@workspace/db/support-services-cost-plans";
import { usesCustomSor } from "@/lib/sor-types";
import {
  useState,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
  memo,
  useCallback,
  type ReactNode,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Activity,
  CalendarClock,
  FileCheck2,
  ReceiptText,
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
  PencilLine,
  Ban,
  RotateCcw,
  Maximize2,
  Minimize2,
  type LucideIcon,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { updateContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  useChildLockWatcher,
  claimRecord,
  releaseRecord,
  fetchRecordLocks,
  type RealtimeUser,
} from "@/lib/realtime";
import { useAuth } from "@/components/auth-provider";
import { isAwaitingSc, isJobCompleted, SRF_SUBMISSION_STATUSES } from "@/lib/srf-stages";
import { DateTreeFilter } from "@/components/date-tree-filter";
import SrfBulkUpdateDialog, {
  type BulkValue,
  type BulkResult,
} from "@/components/srf-bulk-update-dialog";
import { ValueListFilter } from "@/components/value-list-filter";
import { usePresentationMode } from "@/components/presentation-mode";
import { useColumnResize } from "@/lib/use-column-resize";
import { useModern } from "@/lib/style-scope";

/**
 * The one column that renders before the SRF Reference link cell, and only
 * on the dashboard drill-down where rows span several contracts.
 */
const PARENT_CONTRACT_KEY = "parentCtrNumber";

/**
 * What client presentation mode takes off this table.
 *
 * Everything about what the work costs and what is made on it. The client
 * sees the quotation, the PO, the invoice and where it has got to; the
 * margin between them is Lenog's. Removed from the column set entirely
 * rather than hidden, so they leave the Columns menu and the Excel export
 * with the table — a presentation that can be exported back to full detail
 * has not hidden anything.
 */
const SUPPORT_INVOICE_KEYS = ["invoiceOvertimeAndTraining", "invoiceBasicSalary", "invoiceManagementFee"];
/**
 * HRMS Independent Contractor Payroll on the SRF (server lib/icpSrfCosts.ts):
 * ICP Cost is the approved and paid grand totals with the SRF's Misc Cost on
 * top, ICP Margin measures it against the claim, and Contractor Payroll says
 * whether HR has paid the contractors. They sit next to Cost and Margin and
 * never replace them (Jason, 15 Dec 2026).
 */
const ICP_KEYS = ["icpCost", "icpMargin", "contractorPayroll"];
const CONFIDENTIAL_KEYS = [...SUPPORT_INVOICE_KEYS, "cost", "miscCost", "totalCost", "margin", "profit", ...ICP_KEYS];

/**
 * Columns the table starts with hidden.
 *
 * Not removed from buildColumns: the field is still editable and still
 * exports once someone ticks it back on in the Columns menu — this only
 * decides what the table opens with. "Reset" in that menu returns here
 * rather than to nothing hidden, so resetting restores the default view.
 */
// Contractor Payroll is shown on request only (Jason, 15 Dec 2026).
const DEFAULT_HIDDEN_COLUMNS = ["srfDate", "contractorPayroll"];

// Every date field that gets the Excel-style Year/Month/Day tree filter.
const DATE_FILTER_FIELDS = [
  "quotationDate",
  "poDate",
  "srfDate",
  "dateStart",
  "dateEnd",
  "tsFromWorker",
  "invoiceDate",
  "srfClosureDate",
  "returnCloseDate",
  "scSubmissionDate",
  "erpDate",
  "expectedPayment",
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
  /**
   * The free-text Section, which is NOT the Sub-CTR.
   *
   * `section` is the Sub-CTR registry pick and is labelled as such; this is
   * the descriptive Section the business keys by hand, and nothing is derived
   * from it. Two different fields that both once answered to "Section" — see
   * the schema note on `sectionFreeText`.
   */
  sectionFreeText: string | null;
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
  /** The figure last approved on the invoice; see the SrfList swap below. */
  approvedInvoiceAmount?: number | null;
  invoiceStatus?: string | null;
  invoiceRevision?: number | null;
  /** Derived in SrfList: an approved invoice reopened by Revise. */
  invoicePendingRevision?: boolean;
  srfClosureDate: string | null;
  returnCloseDate?: string | null;
  scSubmissionDate: string | null;
  /** Derived here, not stored — see floatingDaysOf. */
  floatingDays?: number | null;
  cost: number | null;
  miscCost: number | null;
  totalCost: number | null;
  invoiceOvertimeAndTraining?: number | null;
  invoiceBasicSalary?: number | null;
  invoiceManagementFee?: number | null;
  supportServicesFinancials?: SupportServicesProfitability | null;
  margin: number | null;
  profit: number | null;
  erpDate: string | null;
  paymentStatus: string | null;
  expectedPayment: string | null;
  remark: string | null;
  remarkPriority: string | null;
  /** From HRMS, see ICP_KEYS. Null when HRMS has sent nothing for the SRF. */
  icpPayroll?: {
    payrollCost: number;
    actualTotalCost: number;
    actualMargin: number | null;
    status: string;
  } | null;
  /** Derived in SrfList from icpPayroll, so cells, filters and export agree. */
  icpCost?: number | null;
  icpMargin?: number | null;
  contractorPayroll?: string | null;
};

const CANCELLED_VISIBLE_FIELDS = new Set<keyof ChildRecord>([
  "runningNumber",
  "srfReference",
  "description",
  "type",
  "srfSubmission",
]);
const CANCELLED_LOCK_MESSAGE =
  "Locked — this SRF is cancelled. Restore it to edit.";
const CANCELLED_TEXT_COLOR = "text-gray-600 dark:text-gray-400";

// Mask cancelled records for every list consumer without changing the stored
// details, so Restore brings back the original cells, filters and totals.
function cancelledDisplayRow(row: ChildRecord): ChildRecord {
  if (!row.cancelled) return row;
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      key === "id" ||
      key === "cancelled" ||
      CANCELLED_VISIBLE_FIELDS.has(key as keyof ChildRecord)
        ? value
        : key === "quotationNo"
          ? ""
          : key === "invoicePendingRevision"
            ? false
            : null,
    ]),
  ) as ChildRecord;
}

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
const SRF_STATUSES = [...SRF_SUBMISSION_STATUSES, "Cancelled"];
const PAYMENT_STATUSES = ["Processing", "Sent for Payment", "Received Payment"];
const PRIORITIES = ["None", "Low", "High", "Critical"];
const YES_NO = ["Yes", "No"];

type FieldType =
  | "text"
  | "number"
  | "date"
  | "select"
  | "textarea"
  | "readonly";

export type ColumnDef = {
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

/**
 * Days an SRF has been waiting on its Service Confirmation: SC Submission
 * Date less Closure Date. Use today for a Complete submission awaiting SC.
 * Without a closure date there is nothing to count from.
 */
const floatingDaysOf = (row: {
  cancelled?: boolean | null;
  srfSubmission: string | null;
  srfClosureDate: string | null;
  scSubmissionDate: string | null;
}): number | null => {
  const day = (v: string | null) => {
    const t = (v ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return null;
    const d = new Date(`${t.slice(0, 10)}T00:00:00`);
    return isNaN(d.getTime()) ? null : d.getTime();
  };
  const from = day(row.srfClosureDate);
  if (from == null) return null;
  let to = day(row.scSubmissionDate);
  if (to == null) {
    if (!isAwaitingSc(row)) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    to = today.getTime();
  }
  return Math.round((to - from) / 86_400_000);
};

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

// "Approved" is the CWC status a Fixed SoR MCS approval sets.
const YES_NO_COLORS: Record<string, string> = {
  Yes: GREEN,
  No: YELLOW,
  Approved: GREEN,
};
const MCS_DOC_COLORS: Record<string, string> = {
  Signed: GREEN,
  Approved: GREEN,
  "Pending Approval": YELLOW,
  Finalised: YELLOW,
};
const SRF_SUBMISSION_COLORS: Record<string, string> = {
  "Pending Invoice": YELLOW,
  Invoiced: ORANGE,
  Signed: ORANGE,
  Complete: GREEN,
  Returned: RED,
  Cancelled: RED,
};
const PAYMENT_STATUS_COLORS: Record<string, string> = {
  "Received Payment": GREEN,
  "Sent for Payment": YELLOW,
  Processing: GRAY,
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
/* ── Column value filters ─────────────────────────────────────────────
   Every non-date column that can be filtered is declared here once: the
   popover's title, and the accessor producing the exact string the filter
   list both shows and matches on. "" means the cell is empty, which is
   what makes "(Blanks)" a tickable entry on every one of these columns.
   The header controls and the row predicate read the same entry, so a
   column can't end up offering a filter that filters something else. */
const txt = (v: string | null | undefined) => (v ?? "").trim();
const money = (n: number | null | undefined) =>
  n == null ? "" : formatCurrencyDisplay(String(n));
const pctText = (n: number | null | undefined) => (n == null ? "" : PCT(n));

const VALUE_FILTERS: Record<
  string,
  { label: string; get: (r: ChildRecord) => string }
> = {
  parentCtrNumber: {
    label: "Parent Contract",
    get: (r) => txt(r.parentCtrNumber),
  },
  srfRef: { label: "SRF Reference", get: (r) => txt(r.srfReference) },
  description: { label: "Description", get: (r) => txt(r.description) },
  quotationNo: { label: "Quotation No", get: (r) => txt(r.quotationNo) },
  quotationValue: {
    label: "Quotation Value",
    get: (r) => money(r.quotationValue),
  },
  poNo: { label: "PO No.", get: (r) => txt(r.poNo) },
  poValue: { label: "PO Value", get: (r) => money(r.poValue) },
  type: { label: "Type", get: (r) => txt(r.type) },
  jobType: { label: "Job Type", get: (r) => txt(r.jobType) },
  sectionFreeText: { label: "Section", get: (r) => txt(r.sectionFreeText) },
  section: { label: "Sub-CTR", get: (r) => txt(r.section) },
  requester: { label: "Requester", get: (r) => txt(r.requester) },
  jobCompleted: { label: "Job Completed", get: (r) => txt(r.jobCompleted) },
  mcsDocStatus: { label: "MCS Doc Status", get: (r) => txt(r.mcsDocStatus) },
  cwcApproval: { label: "CWC Approval", get: (r) => txt(r.cwcApproval) },
  srfSubmission: {
    label: "SRF Submission Status",
    get: (r) => txt(r.srfSubmission),
  },
  invoiceNo: { label: "Our Invoice No.", get: (r) => txt(r.invoiceNo) },
  invoiceAmount: {
    label: "Invoice Amount",
    get: (r) => money(r.invoiceAmount),
  },
  cost: { label: "Cost", get: (r) => money(r.cost) },
  miscCost: { label: "Misc Cost %", get: (r) => pctText(r.miscCost) },
  totalCost: { label: "Total Cost", get: (r) => money(r.totalCost) },
  invoiceOvertimeAndTraining: { label: "Normal OT + Sun/PH OT + Training Allocation", get: (r) => money(r.invoiceOvertimeAndTraining) },
  invoiceBasicSalary: { label: "Basic Salary", get: (r) => money(r.invoiceBasicSalary) },
  invoiceManagementFee: { label: "Management Fee", get: (r) => money(r.invoiceManagementFee) },
  margin: { label: "Margin", get: (r) => pctText(r.margin) },
  profit: { label: "Profit", get: (r) => money(r.profit) },
  icpCost: { label: "ICP Cost", get: (r) => money(r.icpCost) },
  icpMargin: { label: "ICP Margin", get: (r) => pctText(r.icpMargin) },
  contractorPayroll: { label: "Contractor Payroll", get: (r) => txt(r.contractorPayroll) },
  paymentStatus: { label: "Status", get: (r) => txt(r.paymentStatus) },
  remark: { label: "Remark", get: (r) => txt(r.remark) },
  remarkPriority: {
    label: "Remark Priority",
    get: (r) => txt(r.remarkPriority),
  },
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
    <div className="relative isolate w-full h-5 bg-muted/40 rounded-sm overflow-hidden">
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
  cancelled,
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
  cancelled?: boolean;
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
  const serverText = displayValue == null ? "" : String(displayValue);
  const [local, setLocal] = useState<string>(serverText);
  const [focused, setFocused] = useState(false);
  // What this cell last held on the server, so an incoming record can be
  // told apart from an edit in progress. Every save on this contract —
  // anyone's — pushes a fresh copy of the row down here, and this used to
  // blindly `setLocal(serverText)`: if the change landed while you were
  // part-way through typing, your keystrokes vanished under it.
  const lastSyncedRef = useRef(serverText);
  // True between the first keystroke and the commit — the window in which
  // there is something to lose. Tracked as a flag rather than by comparing
  // text, because a committed value can legitimately come back formatted
  // differently ("9500.00" typed, 9500 stored) and that isn't a conflict.
  const dirtyRef = useRef(false);
  // Set when the value moved underneath an edit in progress. The typed
  // text is kept (it's what the person is looking at), and the cell is
  // marked so the collision is visible rather than silent.
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    if (serverText === lastSyncedRef.current) return;
    lastSyncedRef.current = serverText;
    // Nothing uncommitted here — take the new value, that's the live
    // update working as intended.
    if (!dirtyRef.current) setLocal(serverText);
    else setConflict(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverText]);
  const edit = (v: string) => {
    dirtyRef.current = true;
    setLocal(v);
  };

  // Everything is centered except Description, which stays left-aligned —
  // it's the one free-text column long enough that centering hurts.
  const alignClass = col.key === "description" ? "text-left" : "text-center";
  const py = compact ? "py-0.5" : "py-2";
  const conflictClass = conflict
    ? "ring-1 ring-inset ring-amber-500 bg-amber-50 dark:bg-amber-400/15"
    : "";
  const conflictTitle = conflict
    ? "Someone else changed this field while you were editing it. Your text is still here and unsaved — click away (or press Enter) to keep it, or press Escape to take theirs."
    : undefined;
  // Escape abandons the edit and takes whatever the record now holds —
  // the way out of a conflict without having to remember their value.
  const revert = () => {
    dirtyRef.current = false;
    setLocal(lastSyncedRef.current);
    setConflict(false);
  };

  if (cancelled) {
    return (
      <div
        className={`min-h-5 px-2 ${py} text-[11px] ${alignClass} ${CANCELLED_TEXT_COLOR} ${field === "srfSubmission" ? "bg-red-500/15 border-red-500/30" : ""}`}
        title={CANCELLED_LOCK_MESSAGE}
        aria-disabled="true"
      >
        {CANCELLED_VISIBLE_FIELDS.has(field) ? (value ?? "") : ""}
      </div>
    );
  }

  if (col.type === "readonly" || (field === "srfClosureDate" && !!value)) {
    if (col.key === "margin" || col.key === "icpMargin") {
      return <MarginBar value={value as number | null} />;
    }
    const shown =
      col.isCurrency ||
      col.key === "totalCost" ||
      col.key === "profit" ||
      col.key === "invoiceAmount"
        ? MYR(value as number | null)
        : (col.key === "invoiceDate" || col.key === "srfClosureDate") &&
            typeof value === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? value.split("-").reverse().join("/")
        : col.key === "floatingDays"
          ? value == null
            ? "—"
            : `${value}d`
          : (value as string) || "—";
    return (
      <div
        className={`px-2 ${py} text-muted-foreground ${alignClass}`}
        title={
          col.key === "invoiceAmount" ||
          col.key === "invoiceNo" ||
          col.key === "invoiceDate"
            ? "Shown once the invoice is approved in the SRF's invoice stage."
            : col.key === "srfClosureDate"
              ? "The first closure date is permanent. Enter amendments in Return Close Date."
              : "Auto-calculated, not directly editable"
        }
      >
        {shown}
      </div>
    );
  }

  function commitText() {
    dirtyRef.current = false;
    setConflict(false);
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
        onChange={(e) => edit(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commitText();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") revert();
        }}
        disabled={saving || locked}
        rows={1}
        title={conflictTitle}
        className={`w-full min-w-[180px] px-2 ${py} bg-transparent outline-none text-[11px] resize-y hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 ${conflictClass}`}
      />
    );
  }

  if (col.isCurrency) {
    return (
      <div
        title={conflictTitle}
        className={`flex items-center justify-center gap-1 px-2 hover:bg-muted/40 focus-within:bg-yellow-50 dark:focus-within:bg-yellow-400/20 ${conflictClass}`}
      >
        <span className="text-muted-foreground shrink-0">RM</span>
        {/* size + min-w-0 are what keep this column narrow.
            The table is auto-layout, so a column is as wide as its widest
            cell wants to be — and an <input> defaults to a 20-character
            intrinsic width. As a flex item its automatic minimum size is
            that same intrinsic width, which w-full alone cannot shrink, so
            the money columns were reserving room for ~20 digits and came
            out close to twice the width of the amounts in them. size={1}
            drops the intrinsic width and min-w-0 lets the item shrink to
            it, leaving the header's own min-w to set the column. */}
        <input
          size={1}
          type="text"
          inputMode="decimal"
          value={focused ? local : formatCurrencyDisplay(local)}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            // Strip anything but digits, a single decimal point, and a
            // leading minus — covers typing normally and pasting an
            // already-formatted number like "9,500.00".
            const cleaned = e.target.value.replace(/[^0-9.-]/g, "");
            edit(cleaned);
          }}
          onBlur={() => {
            setFocused(false);
            commitText();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") revert();
          }}
          disabled={saving || locked}
          className={`no-spinner w-full min-w-0 ${py} bg-transparent outline-none text-[11px] ${alignClass}`}
        />
      </div>
    );
  }

  const greenTint =
    col.greenIfFilled && !!local ? "bg-emerald-50 dark:bg-emerald-500/15" : "";
  return (
    <input
      type={
        col.type === "number" ? "number" : col.type === "date"
          ? field === "returnCloseDate" && !local && !focused ? "text" : "date"
          : "text"
      }
      value={local}
      placeholder={field === "returnCloseDate" ? "Not Returned" : undefined}
      aria-label={col.label}
      onChange={(e) => edit(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commitText();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") revert();
      }}
      disabled={saving || locked}
      title={conflictTitle}
      className={`w-full px-2 ${py} bg-transparent outline-none text-[11px] hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 ${greenTint} ${alignClass} ${conflictClass}`}
    />
  );
});

/**
 * What a cell shows for a field. Only differs from the stored value for the
 * Invoice Date of an invoice under revision, which reads "Pending Revision"
 * (the date itself is withdrawn — see SrfList — so date filters and sorting
 * never see the text).
 */
function cellValue(
  row: ChildRecord,
  key: keyof ChildRecord,
): string | number | null {
  if (key === "invoiceDate" && row.invoicePendingRevision)
    return "Pending Revision";
  return row[key] as string | number | null;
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
  cancelled?: boolean;
}) {
  const baseTdClass = `p-0 ${saving ? "opacity-60" : ""} ${locked ? "bg-amber-50/40 dark:bg-amber-400/10" : ""}`;
  const lockedTitle = cancelled
    ? CANCELLED_LOCK_MESSAGE
    : locked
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
      cancelled={cancelled}
    />
  );
  return (
    <td className={baseTdClass} title={lockedTitle}>
      {content}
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
      title={
        row.cancelled
          ? CANCELLED_LOCK_MESSAGE
          : locked
            ? "Locked — someone else has this SRF open"
            : undefined
      }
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
                  className={`cursor-pointer ${row.cancelled ? CANCELLED_TEXT_COLOR : "text-primary"} font-medium text-[11px] hover:underline`}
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
              </div>
              <EditableCellContent
                id={row.id}
                field={k as keyof ChildRecord}
                value={cellValue(row, k as keyof ChildRecord)}
                col={col}
                saving={savingField === k}
                onSave={onSave}
                locked={locked}
                cancelled={!!row.cancelled}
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
  cancelled,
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
  cancelled?: boolean;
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
        value={cancelled ? (value ?? "") : local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => {
          const trimmed = local.trim();
          if (trimmed !== (value ?? "")) {
            onSave(id, "description", trimmed || null);
          }
        }}
        disabled={saving || locked || cancelled}
        title={cancelled ? CANCELLED_LOCK_MESSAGE : undefined}
        rows={1}
        className={`w-full h-full px-1 py-0 bg-transparent outline-none text-[11px] resize-none hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 leading-tight block ${cancelled ? CANCELLED_TEXT_COLOR : ""}`}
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
  // Reuses the card's own predicate rather than repeating the date window,
  // so the tint and the Ongoing Job count can never disagree.
  if (isOngoing(row)) return ONGOING_TINT;
  return "";
}

// The sticky running-number cell must be opaque, or the columns scrolling
// under it show through when the table is scrolled sideways. The row's tint
// and zebra stripe are translucent, so the cell gets a solid `bg-card` base
// and the tint is laid over it by <StickyTint> — matching its row exactly.
function stickyOverlay(row: ChildRecord, idx: number): string {
  return rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "");
}

/** The row's tint, painted over the sticky cell's opaque base and under its content. */
function StickyTint({ className }: { className: string }) {
  if (!className) return null;
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-0 -z-10 ${className}`}
    />
  );
}

/* ── Pipeline status — the same reading of the record the summary cards
   above the table count with. Closure and SC split on the same signal
   (srfSubmission === "Complete"), so a record sits in exactly one of them:
   not complete and past its end date is Pending Closure, complete with no
   service confirmation date is Pending SC.
   Cancelled records drop out of all of them. ───────────────────────── */
// Still on site: inside its date window and not finished. A finished job
// is one whose SRF submission reached "Complete" or that was flagged done
// outright — see isJobCompleted in lib/srf-stages.ts. Without that second
// half, an SRF closed out mid-window kept counting as work in progress.
function isOngoing(row: ChildRecord): boolean {
  if (row.cancelled || !row.dateStart || !row.dateEnd) return false;
  if (isJobCompleted(row)) return false;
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
  // Keyed off the submission status the SRF actually carries, not inferred
  // from the MCS and CWC being done. Requiring both of those *and* an
  // unfinalised invoice meant the card counted a state nobody keys in
  // practice, so it read 0 while SRFs sat in "Pending Invoice" all along —
  // and it disagreed with the Pending Invoice value in the status column
  // next to it, which is the field Finance actually sets.
  invoice: (r) => !r.cancelled && r.srfSubmission === "Pending Invoice",
  // The SRF submission is done and the only thing still outstanding is the
  // service confirmation date. Keyed off srfSubmission rather than the
  // invoice: an SRF can be submitted complete without the invoice having
  // been finalised, and it is still waiting on the SC either way.
  sc: isAwaitingSc,
  ongoing: (r) => isOngoing(r),
};

/* ── Classic row — the pre-grouping layout: one row per record, one td
   per field, no separate description row. Restored as an alternate view
   rather than replacing the grouped one; see viewMode. ──────────────── */
/**
 * The row's selection box. It shares the sticky "No" cell with the
 * running-number input instead of taking a column of its own: a second
 * sticky column would mean rewriting every left-offset, the footer's
 * colSpans and the virtualizer's spacer colSpans, for one checkbox.
 *
 * Shift-click extends from the last row clicked, the way a spreadsheet
 * does — the parent owns that range because only it knows the row order.
 */
function RowSelect({
  id,
  checked,
  onToggle,
}: {
  id: number;
  checked: boolean;
  onToggle: (id: number, extend: boolean) => void;
}) {
  return (
    <span
      // Ticking a box must not claim the whole record the way focusing a
      // real field does — see the tbody focus handler below.
      data-no-claim="true"
      className="pl-1.5 flex items-center shrink-0"
    >
      <Checkbox
        checked={checked}
        // onClick rather than onCheckedChange: the range-select needs the
        // shift key, which the change callback doesn't carry.
        onClick={(e) => onToggle(id, e.shiftKey)}
        onCheckedChange={() => {}}
        aria-label="Select this SRF for a bulk update"
        className="h-3.5 w-3.5 [&_svg]:h-3 [&_svg]:w-3"
      />
    </span>
  );
}

const ClassicRow = memo(function ClassicRow({
  row,
  idx,
  beforeCols,
  afterCols,
  savingField,
  onSave,
  onRowClick,
  lockedBy,
  selected,
  onToggleSelect,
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
  selected: boolean;
  onToggleSelect: (id: number, extend: boolean) => void;
}) {
  return (
    <tr
      data-row-id={row.id}
      className={`border-b border-border/60 hover:bg-muted/20 ${rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "")}`}
    >
      <td className="p-0 sticky left-0 z-10 bg-card">
        <StickyTint className={stickyOverlay(row, idx)} />
        <div className="flex items-center">
          <RowSelect id={row.id} checked={selected} onToggle={onToggleSelect} />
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
            disabled={
              savingField === "runningNumber" || !!lockedBy || !!row.cancelled
            }
            title={
              row.cancelled
                ? CANCELLED_LOCK_MESSAGE
                : lockedBy
                  ? "Locked — someone else has this SRF open"
                  : undefined
            }
            placeholder={String(idx + 1)}
            className={`w-14 px-2 py-2 bg-transparent outline-none text-[11px] text-center hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 ${row.cancelled ? CANCELLED_TEXT_COLOR : "text-muted-foreground"}`}
          />
        </div>
      </td>
      {beforeCols.map((col) => (
        <EditableCell
          key={String(col.key)}
          id={row.id}
          field={col.key}
          value={cellValue(row, col.key)}
          col={col}
          saving={savingField === String(col.key)}
          onSave={onSave}
          locked={!!lockedBy}
          cancelled={!!row.cancelled}
        />
      ))}
      <td
        onClick={() => onRowClick(row.id)}
        className={`px-2 py-2 text-center font-medium ${row.cancelled ? CANCELLED_TEXT_COLOR : "text-primary"} cursor-pointer hover:underline w-[110px] max-w-[110px]`}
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
          value={cellValue(row, col.key)}
          col={col}
          saving={savingField === String(col.key)}
          onSave={onSave}
          locked={!!lockedBy}
          cancelled={!!row.cancelled}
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
  selected,
  onToggleSelect,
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
  selected: boolean;
  onToggleSelect: (id: number, extend: boolean) => void;
}) {
  const stripe = rowTint(row) || (idx % 2 === 1 ? "bg-muted/25" : "");
  return (
    <>
      <tr
        data-row-id={row.id}
        className={`border-t border-border/60 ${stripe}`}
        style={{ height: DESC_ROW_HEIGHT }}
      >
        <DescriptionCell
          id={row.id}
          value={row.description}
          saving={savingField === "description"}
          onSave={onSave}
          locked={!!lockedBy}
          cancelled={!!row.cancelled}
          colSpan={totalCols}
        />
      </tr>
      <tr
        data-row-id={row.id}
        className={`border-b border-border/60 hover:bg-muted/20 ${stripe}`}
        style={{ height: DATA_ROW_HEIGHT }}
      >
        <td className="p-0 sticky left-0 z-10 align-top bg-card">
          <StickyTint className={stickyOverlay(row, idx)} />
          <div className="flex items-center">
            <RowSelect id={row.id} checked={selected} onToggle={onToggleSelect} />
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
              disabled={
                savingField === "runningNumber" || !!lockedBy || !!row.cancelled
              }
              title={
                row.cancelled
                  ? CANCELLED_LOCK_MESSAGE
                  : lockedBy
                    ? "Locked — someone else has this SRF open"
                    : undefined
              }
              placeholder={String(idx + 1)}
              className={`w-14 px-2 py-2 bg-transparent outline-none text-[11px] text-center hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20 ${row.cancelled ? CANCELLED_TEXT_COLOR : "text-muted-foreground"}`}
            />
          </div>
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
              value={cellValue(row, k as keyof ChildRecord)}
              col={col}
              saving={savingField === k}
              onSave={onSave}
              locked={!!lockedBy}
              cancelled={!!row.cancelled}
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
  mcsStageDriven = false,
  supportServices = false,
): ColumnDef[] {
  const cols: ColumnDef[] = [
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
    // Free text, not a select: unlike the Sub-CTR it is constrained to no
    // registry, which is the whole reason it exists as its own field.
    { key: "sectionFreeText", label: "Section", type: "text" },
    {
      key: "section",
      label: "Sub-CTR",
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
    // Read-only: shown once the invoice is approved (see SrfList); set
    // through the invoice stage in the SRF form.
    { key: "invoiceNo", label: "Our Invoice No.", type: "readonly" },
    { key: "invoiceDate", label: "Invoice Date", type: "readonly" },
    {
      // Read-only: the approved invoice value (see SrfList). It changes
      // through the invoice's Finalise / Approve buttons in the SRF form.
      key: "invoiceAmount",
      label: "Invoice Amount",
      type: "readonly",
      align: "right",
      isCurrency: true,
    },
    { key: "srfClosureDate", label: "Closure Date", type: "date" },
    { key: "returnCloseDate", label: "Return Close Date", type: "date" },
    { key: "scSubmissionDate", label: "SC Submission Date", type: "date" },
    { key: "floatingDays", label: "Floating Days", type: "readonly" },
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
    ...(supportServices ? [
      { key: "invoiceOvertimeAndTraining", label: "Normal OT + Sun/PH OT + Training Allocation", type: "readonly", align: "right", isCurrency: true },
      { key: "invoiceBasicSalary", label: "Basic Salary", type: "readonly", align: "right", isCurrency: true },
      { key: "invoiceManagementFee", label: "Management Fee", type: "readonly", align: "right", isCurrency: true },
    ] as ColumnDef[] : []),
    { key: "margin", label: "Margin", type: "readonly", align: "right" },
    { key: "profit", label: "Profit", type: "readonly", align: "right" },
    // From HRMS (ICP_KEYS): read only, HRMS owns the payroll.
    { key: "icpCost", label: "ICP Cost", type: "readonly", align: "right", isCurrency: true },
    { key: "icpMargin", label: "ICP Margin", type: "readonly", align: "right" },
    { key: "contractorPayroll", label: "Contractor Payroll", type: "readonly" },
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
  // Fixed SoR: set by the MCS stage box, so shown but not editable here.
  return cols.map((c) =>
        c.key === "mcsDocStatus" || (mcsStageDriven && c.key === "cwcApproval")
          ? { ...c, type: "readonly" as const }
          : c,
      );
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
  { title: "Type", keys: ["type", "jobType", "sectionFreeText"] },
  { title: "Sub-CTR", keys: ["section", "requester"] },
  {
    title: "Schedule",
    keys: ["dateStart", "dateEnd", "jobCompleted", "tsFromWorker"],
  },
  { title: "Status", keys: ["mcsDocStatus", "cwcApproval", "srfSubmission"] },
  { title: "Invoice", keys: ["invoiceNo", "invoiceDate", "invoiceAmount"] },
  { title: "Cost", keys: ["cost", "miscCost", "totalCost"] },
  { title: "Invoice Breakdown", keys: SUPPORT_INVOICE_KEYS },
  { title: "Margin & Profit", keys: ["margin", "profit"] },
  { title: "ICP Payroll", keys: ICP_KEYS },
  {
    title: "Payment",
    keys: [
      "srfClosureDate",
      "returnCloseDate",
      "scSubmissionDate",
      "floatingDays",
      "erpDate",
      "paymentStatus",
      "expectedPayment",
    ],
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
  icon: Icon,
  iconBackground,
  accent,
  tone,
  active,
  onClick,
}: {
  label: string;
  hint: string;
  value: number;
  icon: LucideIcon;
  iconBackground: string;
  accent: string;
  tone: string;
  active: boolean;
  onClick: () => void;
}) {
  const modern = useModern(
    "relative flex min-w-[150px] items-center gap-2.5 rounded-xl border py-2 pl-2.5 pr-6 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-[background-color,border-color,box-shadow]",
  );
  const title = `${hint} — click to ${active ? "clear this filter" : "show only these"}`;

  if (modern) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        title={title}
        className={`${modern} ${active
          ? "border-primary/60 bg-primary/8 ring-1 ring-primary/35 hover:bg-primary/12"
          : "border-border bg-card hover:border-primary/35 hover:bg-surface-raised hover:shadow-md"
        }`}
      >
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${iconBackground} ${tone}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={`text-xs font-medium leading-tight ${active ? "text-primary" : "text-muted-foreground"}`}>
            {label}
          </span>
          <span className="text-lg font-semibold leading-none tabular-nums">{value}</span>
        </span>
        {active && <X className="absolute right-2 top-2 h-3 w-3 text-primary" aria-hidden="true" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors hover:bg-muted/40 ${
        active
          ? "border-primary ring-1 ring-primary bg-primary/5"
          : "border-border"
      }`}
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
      const raw = c.key === "returnCloseDate"
        ? r.returnCloseDate || "Not Returned"
        : r[c.key as keyof ChildRecord] as string | number | null;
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
      } else if (col.isPct || col.key === "margin" || col.key === "icpMargin") {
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

/* ── Resizable columns — see useColumnResize. Keyed by view mode, whose
   headers are a different set. ─────────────────────────────────────── */
const WIDTHS_STORAGE_KEY = "srf-list:column-widths:v1";

export default function SrfList({
  records: incomingRecords,
  onRowClick,
  sorType,
  sections,
  onUnsavedChange,
  onSaved,
  showParentContract = false,
}: {
  records: ChildRecord[];
  onRowClick: (id: number) => void;
  /**
   * The contract's SoR type. On Fixed SoR the MCS Doc Status and CWC
   * Approval cells are read-only: the MCS stage box sets them.
   */
  sorType?: string | null;
  // Adds a leading "Parent Contract" column, for a list whose rows come from
  // more than one contract — the dashboard drill-down. Off inside a
  // contract's own workspace, where every row shares one parent.
  showParentContract?: boolean;
  // Sub-CTRs registered on the parent contract — populates the Sub-CTR dropdown.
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
  // Dashboard lists span contracts and do not supply a single parent SoR type.
  const hasSupportServices = sorType === "Support Services SoR" ||
    (sorType == null && incomingRecords.some((row) => row.supportServicesFinancials != null));
  // The list shows an SRF's invoice — number, date and amount — only once
  // the invoice is approved, and the amount is the approved figure. While an
  // approved invoice is being revised all three are withdrawn and the date
  // reads "Pending Revision" until the revision is approved. Records from
  // before this workflow, never approved but carrying an invoice value that
  // was kept when the rule arrived (approvedInvoiceAmount backfilled), still
  // show theirs. Swapped in once here so every cell, filter, total and the
  // Excel export agree; the three columns are read-only, so nothing in the
  // list saves these display values back.
  const records = useMemo(
    () =>
      incomingRecords.map((r) => {
        const approved = r.invoiceStatus === "Approved";
        const pendingRevision = !approved && (r.invoiceRevision ?? 0) > 0;
        const show =
          approved || (!pendingRevision && r.approvedInvoiceAmount != null);
        return {
          ...r,
          invoiceNo: show ? r.invoiceNo : null,
          invoiceDate: show ? r.invoiceDate : null,
          invoiceAmount: show ? (r.approvedInvoiceAmount ?? null) : null,
          invoicePendingRevision: pendingRevision,
          icpCost:
            r.icpPayroll && r.icpPayroll.payrollCost > 0
              ? r.icpPayroll.actualTotalCost
              : null,
          icpMargin: r.icpPayroll?.actualMargin ?? null,
          contractorPayroll: r.icpPayroll?.status ?? null,
        };
      }),
    [incomingRecords],
  );
  const [globalSearch, setGlobalSearch] = useState("");
  // One entry per date column in DATE_FILTER_FIELDS. A missing key or a
  // null value means "no filter" — everything passes. A Set means only
  // rows whose date is in that exact set pass, see DateTreeFilter.
  const [dateFilters, setDateFilters] = useState<
    Record<string, Set<string> | null>
  >({});
  // Excel-style pick-from-the-list filters, one entry per VALUE_FILTERS
  // key, same null-means-everything model as dateFilters. Blanks are
  // carried as "" inside the Set, so "show me the SRFs with no PO yet"
  // is just another checkbox.
  const [valueFilters, setValueFilters] = useState<
    Record<string, Set<string> | null>
  >({});
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // Not persisted anywhere on purpose — resets automatically the moment
  // this component remounts (switching to a different contract's SRF list),
  // back to DEFAULT_HIDDEN_COLUMNS.
  const [pickedHiddenColumns, setHiddenColumns] = useState<Set<string>>(
    () => new Set(DEFAULT_HIDDEN_COLUMNS),
  );
  const { presenting } = usePresentationMode();
  // What the table actually hides: the reader's own choices, plus the cost
  // and profit columns while presenting. Kept separate so switching
  // presentation mode off restores exactly the view they had.
  const hiddenColumns = useMemo(
    () => new Set([
      ...pickedHiddenColumns,
      ...(presenting ? CONFIDENTIAL_KEYS : []),
      ...(!hasSupportServices ? SUPPORT_INVOICE_KEYS : []),
    ]),
    [pickedHiddenColumns, presenting, hasSupportServices],
  );
  const [viewMode, setViewMode] = useState<"classic" | "grouped">("classic");
  /**
   * Focus view — the table alone, filling the browser window.
   *
   * The list normally sits inside a contract's page, under its header, tabs
   * and summary cards, which on a laptop leaves a few hundred pixels for a
   * table of forty columns. Focus view lifts the whole component out to a
   * fixed full-window layer so the same table gets the screen top to bottom.
   * Nothing about the table itself changes — same rows, same filters, same
   * inline editing — so it is a viewport change, not a second view mode.
   */
  const [focusView, setFocusView] = useState(false);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  // Drag-to-resize on the column headers — see lib/use-column-resize.ts.
  const {
    theadRef,
    resized: hasResizedColumns,
    resetWidths,
    headerProps,
  } = useColumnResize(WIDTHS_STORAGE_KEY, viewMode, [
    hiddenColumns,
    showParentContract,
  ]);
  const [exporting, setExporting] = useState(false);
  // Which summary card is currently acting as a filter (null = none).
  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(null);
  // Rows ticked for a bulk update. Held as ids rather than records so the
  // set survives a refetch, and pruned below when a row leaves the list.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  // Which bulk cancellation is awaiting confirmation, if any. Cancelling is
  // not a field edit — it changes whether the SRF counts at all — so it gets
  // its own confirm rather than hiding inside the bulk update field picker.
  const [cancelIntent, setCancelIntent] = useState<"cancel" | "restore" | null>(
    null,
  );
  // Non-null only while a bulk run is in flight — drives the dialog's
  // progress counter and blocks a second run on top of the first.
  const [bulkProgress, setBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  // Which SRFs are currently locked (open for editing) by someone else —
  // relies on the parent contract's room already being joined elsewhere
  // (contract-workspace's own useContractRealtime call on the parent id).
  const [lockedRows, setLockedRows] = useState<Map<number, RealtimeUser>>(
    new Map(),
  );
  const { user } = useAuth();
  useChildLockWatcher((contractId, status) => {
    setLockedRows((prev) => {
      const next = new Map(prev);
      // Our own claim comes back over the same broadcast. Recording it
      // would grey out the row for the person who just claimed it, which
      // is the opposite of the point.
      const someoneElse =
        status.locked && status.holder && status.holder.id !== user?.id;
      if (someoneElse) next.set(contractId, status.holder!);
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
    // Entering or leaving focus view moves the table's top edge, and the
    // virtualizer works off a measured pixel height rather than CSS, so it
    // has to be measured again.
  }, [focusView]);

  // While focused, the page behind must not scroll under the overlay, and
  // Escape gets out — the same two things every full-window layer owes the
  // reader. Both are undone on exit and on unmount.
  useEffect(() => {
    if (!focusView) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      // Not while typing in a cell: Escape there reverts the edit.
      const el = e.target as HTMLElement | null;
      const typing =
        el?.tagName === "INPUT" ||
        el?.tagName === "TEXTAREA" ||
        el?.tagName === "SELECT";
      if (e.key === "Escape" && !typing) setFocusView(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [focusView]);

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
      {
        id: number;
        field: keyof ChildRecord;
        // boolean for `cancelled`, set by the bulk cancel action — a failed
        // cancellation is retried through the same banner as any other edit.
        value: string | number | boolean | null;
      }
    >
  >({});
  const refetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rows: ChildRecord[] = useMemo(
    () =>
      records.map((r) => {
        const row = overrides[r.id] ? { ...r, ...overrides[r.id] } : r;
        // Derived after the overrides are applied, so an edited closure or
        // SC date moves it immediately rather than after the refetch.
        return cancelledDisplayRow({
          ...row,
          // Cancellation is a lifecycle flag. Show it as the selected
          // submission status everywhere in this list, including filters
          // and exports, while keeping the prior status for Restore.
          srfSubmission: row.cancelled ? "Cancelled" : row.srfSubmission,
          floatingDays: floatingDaysOf(row),
          invoiceOvertimeAndTraining: row.supportServicesFinancials?.invoiceBreakdown?.overtimeAndTraining ?? null,
          invoiceBasicSalary: row.supportServicesFinancials?.invoiceBreakdown?.basicSalary ?? null,
          invoiceManagementFee: row.supportServicesFinancials?.invoiceBreakdown?.managementFee ?? null,
        });
      }),
    [records, overrides],
  );
  const cancelledIdsRef = useRef(new Set<number>());
  cancelledIdsRef.current = new Set(
    rows.filter((row) => row.cancelled).map((row) => row.id),
  );

  // Retire optimistic values once the fetched record agrees with them.
  // `overrides` wins over `records`, and it used to only ever grow — so a
  // cell you had edited kept showing YOUR value forever, silently hiding
  // any later change anyone else made to it. Editing that cell again then
  // overwrote their value with one derived from a stale display, which is
  // the "someone overwrote my change" symptom from the other direction.
  // Cells still in flight or waiting to be retried are left alone: their
  // value hasn't reached the server yet, so dropping them would flash the
  // old value back on screen.
  useEffect(() => {
    setOverrides((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const byId = new Map(records.map((r) => [r.id, r]));
      const next: typeof prev = {};
      let changed = false;
      for (const [idText, fields] of Object.entries(prev)) {
        const id = Number(idText);
        const rec = byId.get(id);
        const keep: Record<string, unknown> = {};
        for (const [field, value] of Object.entries(fields)) {
          const cellKey = `${id}:${field}`;
          const settled =
            rec &&
            !pendingCells.has(cellKey) &&
            !failedEdits[cellKey] &&
            Object.is((rec as Record<string, unknown>)[field], value);
          if (settled) changed = true;
          else keep[field] = value;
        }
        if (Object.keys(keep).length > 0)
          next[id] = keep as Partial<ChildRecord>;
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [records, pendingCells, failedEdits]);

  /* ── Record locks ──────────────────────────────────────────────────
     Focusing any cell claims the whole SRF — the same whole-record lock
     the form takes when a record is opened, so the two can never be held
     at once — and it's held until focus has left the row and any save it
     started has landed. Several people can still work this list side by
     side; they just can't be inside the same record. */
  const heldLocksRef = useRef<Set<number>>(new Set());
  const claimingRef = useRef<Set<number>>(new Set());
  const releaseTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  // The release runs from a timer, so it needs the pending set as it is
  // when it fires, not as it was when the timer was armed.
  const pendingCellsRef = useRef(pendingCells);
  pendingCellsRef.current = pendingCells;

  const claimRow = useCallback(
    (id: number) => {
      const timer = releaseTimersRef.current.get(id);
      if (timer) {
        clearTimeout(timer);
        releaseTimersRef.current.delete(id);
      }
      if (heldLocksRef.current.has(id) || claimingRef.current.has(id)) return;
      claimingRef.current.add(id);
      claimRecord(id).then((res) => {
        claimingRef.current.delete(id);
        if (res.ok) {
          heldLocksRef.current.add(id);
          return;
        }
        // Someone else got there first. Mark the row read-only right away
        // — the broadcast that would have told us can predate this view —
        // and take focus back out of it.
        const holder = res.holder;
        if (holder)
          setLockedRows((prev) => new Map(prev).set(id, holder));
        const active = document.activeElement as HTMLElement | null;
        if (active?.closest?.(`tr[data-row-id="${id}"]`)) active.blur();
        toast({
          title: "Someone else is editing this SRF",
          description: holder
            ? `${holder.firstName} ${holder.lastName} has this record open. Anything you typed here wasn't saved.`
            : "This record is open elsewhere. Anything you typed here wasn't saved.",
          variant: "destructive",
        });
      });
    },
    [toast],
  );

  const releaseRow = useCallback((id: number) => {
    const existing = releaseTimersRef.current.get(id);
    if (existing) clearTimeout(existing);
    const run = () => {
      // Never let go while a save from this row is still in flight: our
      // own PATCH would land after the lock moved on and come back 423.
      const busy = Array.from(pendingCellsRef.current).some((k) =>
        k.startsWith(`${id}:`),
      );
      if (busy) {
        releaseTimersRef.current.set(id, setTimeout(run, 400));
        return;
      }
      releaseTimersRef.current.delete(id);
      if (heldLocksRef.current.delete(id)) releaseRecord(id);
    };
    // Grace period, so tabbing from cell to cell inside one row doesn't
    // drop and re-take the lock on every hop.
    releaseTimersRef.current.set(id, setTimeout(run, 1200));
  }, []);

  // Leaving the tab or the page hands the locks straight back instead of
  // waiting for the socket to be noticed as gone.
  useEffect(() => {
    const timers = releaseTimersRef.current;
    const held = heldLocksRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      for (const id of held) releaseRecord(id);
      held.clear();
    };
  }, []);

  // Ask once, on open and whenever the row set changes, which records are
  // already being edited — the broadcasts only carry transitions, so
  // without this an SRF someone opened before you got here looks free.
  const recordIdsKey = records.map((r) => r.id).join(",");
  useEffect(() => {
    const ids = recordIdsKey ? recordIdsKey.split(",").map(Number) : [];
    if (ids.length === 0) return;
    let cancelled = false;
    fetchRecordLocks(ids).then((held) => {
      if (cancelled) return;
      setLockedRows((prev) => {
        const next = new Map(prev);
        for (const { contractId, holder } of held) {
          if (holder.id === user?.id) continue; // our own, don't grey it out
          next.set(contractId, holder);
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [recordIdsKey, user?.id]);

  // Ticking a row's box focuses a control inside the row, which would
  // otherwise take the whole-record lock — selecting rows is not editing
  // them, so those focus events are ignored.
  const isSelectionControl = (target: EventTarget | null): boolean =>
    !!(target as HTMLElement | null)?.closest?.("[data-no-claim]");

  const rowIdOf = (target: EventTarget | null): number | null => {
    const tr = (target as HTMLElement | null)?.closest?.(
      "tr[data-row-id]",
    ) as HTMLTableRowElement | null;
    const id = tr ? Number(tr.dataset.rowId) : NaN;
    return Number.isFinite(id) ? id : null;
  };

  const columns = useMemo(() => {
    const all = buildColumns(
      sections && sections.length > 0
        ? sections
        : uniqueValues(records, "section"),
      showParentContract,
      sorType === "Fixed SoR" || usesCustomSor(sorType),
      hasSupportServices,
    );
    // Dropped from the column set, not just hidden — see CONFIDENTIAL_KEYS.
    // This is what keeps them out of the Columns menu and the export too.
    return presenting
      ? all.filter((c) => !CONFIDENTIAL_KEYS.includes(String(c.key)))
      : all;
  }, [sections, records, showParentContract, presenting, sorType, hasSupportServices]);
  // Total physical columns in the data row — depends on view mode.
  // Grouped: running number + one per group with a visible field + any
  // visible standalone field. Classic: running number + every visible
  // flat column + the SRF Reference link column.
  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenColumns.has(String(c.key))),
    [columns, hiddenColumns],
  );
  // Whether the Columns menu is showing exactly the default set — decides
  // if its "Reset" is worth offering.
  const isDefaultHiddenColumns = useMemo(
    () =>
      pickedHiddenColumns.size === DEFAULT_HIDDEN_COLUMNS.length &&
      DEFAULT_HIDDEN_COLUMNS.every((k) => pickedHiddenColumns.has(k)),
    [pickedHiddenColumns],
  );
  // Where the SRF Reference link cell sits in the row: after Parent Contract
  // (drill-down only), before everything else — the order the header row is
  // written in. These were a hardcoded slice(0, 0) / slice(0), which put the
  // link cell first and pushed Parent Contract behind it, so on the
  // drill-down the two columns rendered under each other's headers.
  const beforeCols = useMemo(
    () =>
      visibleColumns.filter((c) => String(c.key) === PARENT_CONTRACT_KEY),
    [visibleColumns],
  );
  const afterCols = useMemo(
    () =>
      visibleColumns.filter((c) => String(c.key) !== PARENT_CONTRACT_KEY),
    [visibleColumns],
  );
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
      // boolean is here for `cancelled`, which the bulk cancel action sets;
      // no cell editor produces one.
      value: string | number | boolean | null,
      // A bulk run reports once at the end instead of firing one toast per
      // row, so it asks for the failure back rather than shown.
      opts?: { silent?: boolean },
    ): Promise<{ ok: boolean; error?: string }> => {
      const updatingCancellation =
        field === "cancelled" ||
        (field === "srfSubmission" && value === "Cancelled");
      if (cancelledIdsRef.current.has(id) && !updatingCancellation) {
        if (!opts?.silent)
          toast({
            title: "SRF is locked",
            description: CANCELLED_LOCK_MESSAGE,
            variant: "destructive",
          });
        return { ok: false, error: CANCELLED_LOCK_MESSAGE };
      }
      const cellKey = `${id}:${String(field)}`;
      // The dropdown uses the same cancellation flag as Cancel SRF and
      // bulk cancellation. Keep the stored submission status when cancelling
      // so Restore can bring it back and unlock the row.
      const patch: Partial<ChildRecord> =
        field === "srfSubmission"
          ? value === "Cancelled"
            ? { cancelled: true }
            : { srfSubmission: value as string | null, cancelled: false }
          : { [field]: value };
      if (patch.cancelled === true) cancelledIdsRef.current.add(id);
      else if (patch.cancelled === false) cancelledIdsRef.current.delete(id);
      setOverrides((prev) => ({
        ...prev,
        [id]: { ...prev[id], ...patch },
      }));
      setSavingCell(cellKey);
      setPendingCells((prev) => new Set(prev).add(cellKey));
      setFailedEdits((prev) => {
        const { [cellKey]: _drop, ...rest } = prev;
        return rest;
      }); // clear any prior failure for this cell
      try {
        const saved = await updateContract(id, patch as any);
        if (["srfClosureDate", "returnCloseDate", "srfSubmission"].includes(field)) {
          // A legacy/bulk closure edit may be redirected to the return date.
          // Reconcile the permanent original with the server immediately.
          setOverrides((prev) => {
            const dates: Partial<ChildRecord> = {};
            for (const key of ["srfClosureDate", "returnCloseDate"] as const) {
              if (key === field || !pendingCellsRef.current.has(`${id}:${key}`)) {
                dates[key] = saved[key] ?? null;
              }
            }
            return { ...prev, [id]: { ...prev[id], ...dates } };
          });
        }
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
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : `Couldn't update ${String(field)}. It's kept here so you can retry.`;
        if (!opts?.silent)
          toast({
            title: "Failed to save",
            description: message,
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
        return { ok: false, error: message };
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
          r.sectionFreeText,
          r.type,
          r.jobType,
          r.remark,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      for (const key in VALUE_FILTERS) {
        const set = valueFilters[key];
        if (set && !set.has(VALUE_FILTERS[key].get(r))) return false;
      }
      for (const field of DATE_FILTER_FIELDS) {
        const set = dateFilters[field];
        if (!set) continue;
        const raw = r[field] as string | null;
        if (!set.has(raw ? raw.slice(0, 10) : "")) return false;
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
  }, [rows, globalSearch, dateFilters, valueFilters, sortDir]);

  // Clicking a summary card narrows the table to just that step. The cards
  // keep counting baseRows, so the other three counts don't collapse to
  // zero the moment one card is active.
  const filteredRows = useMemo(
    () => (statusFilter ? baseRows.filter(STATUS_PREDICATES[statusFilter]) : baseRows),
    [baseRows, statusFilter],
  );

  // Shift-click ranges are read off the order the table is actually
  // showing, so a range means what the eye sees rather than what the
  // unsorted, unfiltered array holds.
  const filteredRowsRef = useRef<ChildRecord[]>(filteredRows);
  filteredRowsRef.current = filteredRows;
  const lastClickedRef = useRef<number | null>(null);

  // A row that has been filtered away — or deleted by someone else — must
  // not stay silently ticked and get swept into the next bulk update.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const live = new Set(records.map((r) => r.id));
      let changed = false;
      const next = new Set<number>();
      for (const id of prev) {
        if (live.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [records]);

  const toggleSelect = useCallback((id: number, extend: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const order = filteredRowsRef.current.map((r) => r.id);
      const anchor = lastClickedRef.current;
      if (extend && anchor != null && anchor !== id) {
        const a = order.indexOf(anchor);
        const b = order.indexOf(id);
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          // The clicked box decides the direction for the whole range, so
          // shift-clicking a ticked row clears the span instead of it.
          const turningOn = !next.has(id);
          for (let i = lo; i <= hi; i++) {
            if (turningOn) next.add(order[i]);
            else next.delete(order[i]);
          }
          lastClickedRef.current = id;
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      lastClickedRef.current = id;
      return next;
    });
  }, []);

  // Header box: covers exactly the rows the current search/filters leave,
  // never the hidden ones.
  const selectedVisibleCount = useMemo(
    () => filteredRows.reduce((n, r) => n + (selectedIds.has(r.id) ? 1 : 0), 0),
    [filteredRows, selectedIds],
  );
  const toggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const visible = filteredRowsRef.current.map((r) => r.id);
      const allOn = visible.length > 0 && visible.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of visible) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    lastClickedRef.current = null;
  }, []);

  const selectedRows = useMemo(
    () => rows.filter((r) => selectedIds.has(r.id)),
    [rows, selectedIds],
  );

  // How many of the ticked rows each action would actually change. A bulk
  // cancel that includes rows already cancelled would report a count nobody
  // can reconcile against what moved.
  const selectedToCancel = useMemo(
    () => selectedRows.filter((r) => !r.cancelled).length,
    [selectedRows],
  );
  const selectedToRestore = useMemo(
    () => selectedRows.filter((r) => !!r.cancelled).length,
    [selectedRows],
  );

  /**
   * Applies one field to every selected SRF through the same PATCH a
   * single cell edit uses — so record locks, the submitted-quotation
   * rules, the inherited-field recalculation and the activity log all
   * behave exactly as they do for a hand edit. There is no bulk endpoint
   * on purpose: a second write path would be a second set of rules to
   * keep in sync.
   *
   * Cancelled rows are skipped for detail edits. Restore can still change
   * their cancellation flag. Rows someone else has open are also skipped.
   */
  const runBulkUpdate = useCallback(
    async (
      field: keyof ChildRecord,
      value: BulkValue | boolean,
    ): Promise<BulkResult> => {
      const eligibleRows =
        field === "cancelled" && typeof value === "boolean"
          ? selectedRows.filter((r) => !!r.cancelled !== value)
          : selectedRows;
      const targets = eligibleRows.filter(
        (r) =>
          !lockedRows.has(r.id) && (field === "cancelled" || !r.cancelled),
      );
      const skippedLocked = eligibleRows.length - targets.length;
      const failures: { ref: string; error: string }[] = [];
      const succeeded: number[] = [];
      setBulkProgress({ done: 0, total: targets.length });
      // A handful at a time: enough to keep a 200-row update from taking
      // a minute, gentle enough not to open 200 sockets at the API.
      const CONCURRENCY = 4;
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length) {
          const row = targets[cursor++];
          // A per-row value (e.g. closure date = that SRF's invoice date)
          // resolves here; `undefined` means the row has nothing to take it
          // from, and is reported rather than blanked.
          const v = typeof value === "function" ? value(row) : value;
          const res =
            v === undefined
              ? { ok: false, error: "No invoice date to follow" }
              : await handleSave(row.id, field, v, { silent: true });
          if (res.ok) succeeded.push(row.id);
          else
            failures.push({
              ref:
                row.srfReference ||
                row.runningNumber ||
                row.quotationNo ||
                `#${row.id}`,
              error: res.error ?? "Failed to save",
            });
          setBulkProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker),
      );
      setBulkProgress(null);
      // Anything that landed drops out of the selection; whatever failed or
      // was locked stays ticked so it can be retried as a group.
      if (succeeded.length > 0)
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of succeeded) next.delete(id);
          return next;
        });
      return { ok: succeeded.length, failures, skippedLocked };
    },
    [selectedRows, lockedRows, handleSave],
  );

  /**
   * Cancel (or restore) every ticked SRF.
   *
   * Goes through `runBulkUpdate` rather than a bulk endpoint of its own, so
   * it inherits the same record locks, the same concurrency limit, the same
   * per-row failure reporting and the same activity-log entries a hand edit
   * writes. `cancelled` is a plain column on the contract, so one PATCH per
   * row is all a cancellation is.
   *
   * Rows already in the target state are skipped — writing `cancelled: true`
   * over a cancelled row would succeed and inflate the count of what changed.
   */
  const runBulkCancel = useCallback(
    async (intent: "cancel" | "restore") => {
      const next = intent === "cancel";
      const targets = selectedRows.filter((r) => !!r.cancelled !== next);
      if (targets.length === 0) {
        setCancelIntent(null);
        return;
      }
      const keep = new Set(targets.map((r) => r.id));
      const previouslySelected = selectedIds;
      setSelectedIds(keep);
      const result = await runBulkUpdate("cancelled", next);
      setCancelIntent(null);
      // Anything not in this run stays ticked, so a mixed selection is not
      // silently emptied by an action that only applied to part of it.
      setSelectedIds((afterRun) => {
        const merged = new Set(afterRun);
        for (const id of previouslySelected) if (!keep.has(id)) merged.add(id);
        return merged;
      });
      const verb = intent === "cancel" ? "cancelled" : "restored";
      toast({
        title:
          result.failures.length === 0 && result.skippedLocked === 0
            ? `${result.ok} SRF${result.ok === 1 ? "" : "s"} ${verb}`
            : `${result.ok} ${verb}, ${result.failures.length} failed${
                result.skippedLocked > 0
                  ? `, ${result.skippedLocked} skipped (open elsewhere)`
                  : ""
              }`,
        variant: result.failures.length > 0 ? "destructive" : undefined,
        description:
          result.failures.length > 0
            ? result.failures
                .slice(0, 4)
                .map((f) => `${f.ref}: ${f.error}`)
                .join("; ")
            : undefined,
      });
    },
    [selectedRows, selectedIds, runBulkUpdate, toast],
  );

  // Only fields the table itself lets you edit can be bulk-set — the
  // read-only ones (Total Cost, Margin, Profit, Expected Payment, Parent
  // Contract) are server-derived, so writing them would be meaningless.
  const bulkColumns = useMemo(
    () => columns.filter((c) => c.type !== "readonly"),
    [columns],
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
    const profitRevenue = sum((r) => r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount);
    const totalProfit = sum((r) => r.profit);
    const hasSupportFinancials = filteredRows.some((r) => r.supportServicesFinancials);
    const withPo = filteredRows.filter((r) => (r.poNo ?? "").trim() !== "").length;
    return {
      quotationValue: MYR(sum((r) => r.quotationValue)),
      poNo: `${withPo} of ${filteredRows.length}`,
      poValue: MYR(sum((r) => r.poValue)),
      invoiceAmount: MYR(invoiceAmount),
      cost: MYR(sum((r) => r.cost)),
      totalCost: MYR(totalCost),
      invoiceOvertimeAndTraining: MYR(sum((r) => r.invoiceOvertimeAndTraining)),
      invoiceBasicSalary: MYR(sum((r) => r.invoiceBasicSalary)),
      invoiceManagementFee: MYR(sum((r) => r.invoiceManagementFee)),
      margin:
        hasSupportFinancials
          ? (profitRevenue > 0 ? PCT(totalProfit / profitRevenue) : "—")
          : (invoiceAmount > 0 ? PCT((invoiceAmount - totalCost) / invoiceAmount) : "—"),
      profit: MYR(sum((r) => r.profit)),
      icpCost: MYR(sum((r) => r.icpCost)),
    } as Record<string, string>;
  }, [filteredRows]);

  useEffect(() => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [globalSearch, dateFilters, valueFilters, statusFilter]);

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

  // The column each filter popover lists, built once per data change
  // rather than on every render — this component re-renders on every
  // scroll tick, and a stable array also keeps each popover's own
  // dedupe memo from recomputing.
  const filterValues = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const key in VALUE_FILTERS) out[key] = rows.map(VALUE_FILTERS[key].get);
    return out;
  }, [rows]);
  const dateValues = useMemo(() => {
    const out: Record<string, (string | null)[]> = {};
    for (const f of DATE_FILTER_FIELDS)
      out[f] = rows.map((r) => r[f] as string | null);
    return out;
  }, [rows]);

  // Props for one column's filter popover, wired to VALUE_FILTERS so the
  // list a header offers is always the same strings the predicate matches.
  const valueFilter = (key: string) => ({
    label: VALUE_FILTERS[key].label,
    values: filterValues[key],
    selected: valueFilters[key] ?? null,
    onChange: (next: Set<string> | null) =>
      setValueFilters((prev) => ({ ...prev, [key]: next })),
  });

  const toggleStatusFilter = (key: StatusFilter) =>
    setStatusFilter((prev) => (prev === key ? null : key));

  const clearAllFilters = () => {
    setDateFilters({});
    setValueFilters({});
    setGlobalSearch("");
    setStatusFilter(null);
  };

  // A date/value filter counts as active only when it's an actual Set —
  // the key can linger with a null (= everything passes) after a Clear.
  const hasActiveFilters =
    !!globalSearch ||
    Object.values(dateFilters).some(Boolean) ||
    Object.values(valueFilters).some(Boolean) ||
    !!statusFilter;

  return (
    <div
      className={
        focusView
          ? // A layer of its own rather than a CSS-only trick: fixed to the
            // viewport, above the page chrome, with only the table inside it
            // scrolling (its height is measured, see the effect above).
            "fixed inset-0 z-50 flex flex-col overflow-hidden bg-background"
          : "flex flex-col"
      }
    >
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
      {/* Pipeline summary filters */}
      <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
        <SummaryCard
          label="Ongoing Job"
          hint="Today falls between the job's start and end date and the job isn't finished yet"
          value={summary.ongoing}
          icon={Activity}
          iconBackground="bg-yellow-400/15"
          accent="bg-yellow-400"
          tone="text-yellow-700 dark:text-yellow-300"
          active={statusFilter === "ongoing"}
          onClick={() => toggleStatusFilter("ongoing")}
        />
        <SummaryCard
          label="Pending Closure"
          hint="Job is past its end date but SRF submission isn't Complete"
          value={summary.closure}
          icon={CalendarClock}
          iconBackground="bg-orange-500/15"
          accent="bg-orange-600"
          tone="text-orange-700 dark:text-orange-300"
          active={statusFilter === "closure"}
          onClick={() => toggleStatusFilter("closure")}
        />
        <SummaryCard
          label="Pending Invoice"
          hint="SRF submission status is Pending Invoice"
          value={summary.invoice}
          icon={ReceiptText}
          iconBackground="bg-amber-400/15"
          accent="bg-orange-400"
          tone="text-orange-700 dark:text-orange-300"
          active={statusFilter === "invoice"}
          onClick={() => toggleStatusFilter("invoice")}
        />
        <SummaryCard
          label="Pending SC"
          hint="SRF submission is Complete, service confirmation has no date yet"
          value={summary.sc}
          icon={FileCheck2}
          iconBackground="bg-sky-400/15"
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
          {/* The table alone, filling the window. Sits beside the view-mode
              switch because it is the same kind of choice: how the list is
              shown, not what it shows. */}
          <button
            onClick={() => setFocusView((v) => !v)}
            title={
              focusView
                ? "Leave focus view (Esc)"
                : "Focus view — show this table on its own, filling the window"
            }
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
                    {!isDefaultHiddenColumns && (
                      <button
                        onClick={() =>
                          setHiddenColumns(new Set(DEFAULT_HIDDEN_COLUMNS))
                        }
                        className="text-[10px] text-primary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-2 px-1 pb-1.5 mb-1 border-b border-border">
                    <span className="text-[10px] text-muted-foreground leading-snug">
                      Drag a column header's right edge to resize it;
                      double-click the edge to reset that one.
                    </span>
                    {hasResizedColumns && (
                      <button
                        onClick={resetWidths}
                        className="text-[10px] text-primary hover:underline shrink-0"
                      >
                        Reset widths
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

      {/* Bulk selection strip — only present once something is ticked, so
          the toolbar above stays as it was for everyone who never uses it. */}
      {selectedIds.size > 0 && (
        <div className="px-3 py-2 border-b flex flex-wrap items-center gap-3 bg-primary/5">
          <span className="text-xs font-medium">
            {selectedIds.size} SRF{selectedIds.size === 1 ? "" : "s"} selected
            {selectedIds.size !== selectedVisibleCount && (
              <span className="text-muted-foreground font-normal">
                {" "}
                ({selectedVisibleCount} in the current filter)
              </span>
            )}
          </span>
          <Button
            size="sm"
            className="h-7 text-xs gap-1.5"
            onClick={() => setBulkOpen(true)}
            disabled={selectedRows.every(
              (r) => r.cancelled || lockedRows.has(r.id),
            )}
          >
            <PencilLine className="w-3.5 h-3.5" /> Bulk update
          </Button>
          {selectedToCancel > 0 && (
            <Button
              size="sm"
              variant="destructive"
              className="h-7 text-xs gap-1.5"
              onClick={() => setCancelIntent("cancel")}
            >
              <Ban className="w-3.5 h-3.5" /> Cancel {selectedToCancel} SRF
              {selectedToCancel === 1 ? "" : "s"}
            </Button>
          )}
          {/* Only offered when something ticked is actually cancelled, so the
              undo for a mis-click is one button away without cluttering the
              strip the rest of the time. */}
          {selectedToRestore > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1.5"
              onClick={() => setCancelIntent("restore")}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restore {selectedToRestore}
            </Button>
          )}
          <button
            onClick={() => setSelectedIds(new Set())}
            className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1"
          >
            <X className="w-3 h-3" /> Clear selection
          </button>
          <span className="text-[10px] text-muted-foreground hidden md:inline">
            Shift-click a row's box to select a range.
          </span>
        </div>
      )}

      <AlertDialog
        open={cancelIntent !== null}
        onOpenChange={(v) => !v && setCancelIntent(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cancelIntent === "restore"
                ? `Restore ${selectedToRestore} SRF${selectedToRestore === 1 ? "" : "s"}?`
                : `Cancel ${selectedToCancel} SRF${selectedToCancel === 1 ? "" : "s"}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {cancelIntent === "restore" ? (
                <>
                  These SRFs go back to their derived status and count towards
                  contract totals again. Nothing else on the records changes.
                </>
              ) : (
                <>
                  Cancelled SRFs stay on the register and keep every figure on
                  them, but they are excluded from contract money rollups, the
                  dashboards and the Kanban board. This can be undone by
                  selecting them again and choosing Restore.
                  {bulkProgress == null && selectedToRestore > 0 && (
                    <>
                      {" "}
                      {selectedToRestore} of the ticked rows{" "}
                      {selectedToRestore === 1 ? "is" : "are"} already
                      cancelled and will be left alone.
                    </>
                  )}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkProgress != null}>
              Keep as is
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={bulkProgress != null}
              className={
                cancelIntent === "cancel"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
              // Not letting the dialog close itself: it stays up showing
              // progress until every row has been written.
              onClick={(e) => {
                e.preventDefault();
                if (cancelIntent) void runBulkCancel(cancelIntent);
              }}
            >
              {bulkProgress != null
                ? `Working… ${bulkProgress.done}/${bulkProgress.total}`
                : cancelIntent === "restore"
                  ? "Restore"
                  : "Cancel SRFs"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SrfBulkUpdateDialog
        open={bulkOpen}
        sorType={sorType}
        onOpenChange={setBulkOpen}
        columns={bulkColumns}
        selectedRows={selectedRows}
        lockedIds={new Set(lockedRows.keys())}
        progress={bulkProgress}
        onApply={runBulkUpdate}
      />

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
          <table className="srf-resizable text-[11px] whitespace-nowrap border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead
              ref={theadRef}
              {...headerProps}
              className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]"
            >
              <tr className="border-b border-border bg-muted">
                <th
                  onClick={() =>
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                  }
                  className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 cursor-pointer select-none hover:[background-image:linear-gradient(hsl(var(--foreground)/0.05),hsl(var(--foreground)/0.05))]"
                  title="Sort by running number"
                >
                  <span className="flex items-center justify-center gap-1.5">
                    <span
                      // Inside a th whose own click sorts the table.
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center"
                    >
                      <Checkbox
                        checked={
                          selectedVisibleCount === 0
                            ? false
                            : selectedVisibleCount === filteredRows.length
                              ? true
                              : "indeterminate"
                        }
                        onCheckedChange={toggleSelectAllVisible}
                        disabled={filteredRows.length === 0}
                        aria-label="Select every SRF currently listed"
                        title="Select every SRF the current filters leave"
                        className="h-3.5 w-3.5 [&_svg]:h-3 [&_svg]:w-3 data-[state=indeterminate]:bg-primary/40 data-[state=indeterminate]:text-primary-foreground"
                      />
                    </span>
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
                    {showParentContract &&
                      !hiddenColumns.has("parentCtrNumber") && (
                        <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                          <div className="flex items-center justify-center gap-1">
                            <span>Parent Contract</span>
                            <ValueListFilter
                              {...valueFilter("parentCtrNumber")}
                            />
                          </div>
                        </th>
                      )}
                    <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-[110px] min-w-[110px] max-w-[110px]">
                      <div className="flex items-center justify-center gap-1">
                        <span className="truncate">SRF Reference</span>
                        <ValueListFilter {...valueFilter("srfRef")} />
                      </div>
                    </th>
                    {!hiddenColumns.has("srfDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SRF Date</span>
                          <DateTreeFilter
                            label="SRF Date"
                            dates={dateValues.srfDate}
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
                        <div className="flex items-center gap-1">
                          <span>Description</span>
                          <ValueListFilter {...valueFilter("description")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("quotationNo") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation No</span>
                          <ValueListFilter {...valueFilter("quotationNo")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("quotationValue") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation Value</span>
                          <ValueListFilter {...valueFilter("quotationValue")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("quotationDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation Date</span>
                          <DateTreeFilter
                            label="Quotation Date"
                            dates={dateValues.quotationDate}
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
                          <ValueListFilter {...valueFilter("poNo")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("poValue") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>PO Value</span>
                          <ValueListFilter {...valueFilter("poValue")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("poDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>PO Date</span>
                          <DateTreeFilter
                            label="PO Date"
                            dates={dateValues.poDate}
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
                          <ValueListFilter {...valueFilter("type")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("jobType") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Job Type</span>
                          <ValueListFilter {...valueFilter("jobType")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("sectionFreeText") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Section</span>
                          <ValueListFilter {...valueFilter("sectionFreeText")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("section") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Sub-CTR</span>
                          <ValueListFilter {...valueFilter("section")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("requester") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Requester</span>
                          <ValueListFilter {...valueFilter("requester")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("dateStart") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Date Start</span>
                          <DateTreeFilter
                            label="Date Start"
                            dates={dateValues.dateStart}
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
                            dates={dateValues.dateEnd}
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
                          <ValueListFilter {...valueFilter("jobCompleted")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("tsFromWorker") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>TS From Worker</span>
                          <DateTreeFilter
                            label="TS From Worker"
                            dates={dateValues.tsFromWorker}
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
                          <ValueListFilter {...valueFilter("mcsDocStatus")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("cwcApproval") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>CWC Approval</span>
                          <ValueListFilter {...valueFilter("cwcApproval")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("srfSubmission") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SRF Submission</span>
                          <ValueListFilter {...valueFilter("srfSubmission")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("invoiceNo") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Our Invoice No.</span>
                          <ValueListFilter {...valueFilter("invoiceNo")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("invoiceDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Invoice Date</span>
                          <DateTreeFilter
                            label="Invoice Date"
                            dates={dateValues.invoiceDate}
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
                        <div className="flex items-center justify-center gap-1">
                          <span>Invoice Amount</span>
                          <ValueListFilter {...valueFilter("invoiceAmount")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("srfClosureDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Closure Date</span>
                          <DateTreeFilter
                            label="Closure Date"
                            dates={dateValues.srfClosureDate}
                            selected={dateFilters.srfClosureDate ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                srfClosureDate: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("returnCloseDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Return Close Date</span>
                          <DateTreeFilter
                            label="Return Close Date"
                            dates={dateValues.returnCloseDate}
                            selected={dateFilters.returnCloseDate ?? null}
                            onChange={(next) => setDateFilters((prev) => ({ ...prev, returnCloseDate: next }))}
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("scSubmissionDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>SC Submission Date</span>
                          <DateTreeFilter
                            label="SC Submission Date"
                            dates={dateValues.scSubmissionDate}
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
                    {!hiddenColumns.has("floatingDays") && (
                      <th
                        className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[90px]"
                        title="SC Submission Date less Closure Date; today's date is used while there is no SC date"
                      >
                        Floating Days
                      </th>
                    )}
                    {!hiddenColumns.has("cost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Cost</span>
                          <ValueListFilter {...valueFilter("cost")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("miscCost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Misc Cost %</span>
                          <ValueListFilter {...valueFilter("miscCost")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("totalCost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Total Cost</span>
                          <ValueListFilter {...valueFilter("totalCost")} />
                        </div>
                      </th>
                    )}
                    {visibleColumns.filter((col) => SUPPORT_INVOICE_KEYS.includes(String(col.key))).map((col) => (
                      <th key={String(col.key)} className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>{col.label}</span>
                          <ValueListFilter {...valueFilter(String(col.key))} />
                        </div>
                      </th>
                    ))}
                    {!hiddenColumns.has("margin") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Margin</span>
                          <ValueListFilter {...valueFilter("margin")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("profit") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Profit</span>
                          <ValueListFilter {...valueFilter("profit")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("icpCost") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>ICP Cost</span>
                          <ValueListFilter {...valueFilter("icpCost")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("icpMargin") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>ICP Margin</span>
                          <ValueListFilter {...valueFilter("icpMargin")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("contractorPayroll") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Contractor Payroll</span>
                          <ValueListFilter {...valueFilter("contractorPayroll")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("erpDate") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>ERP Date</span>
                          <DateTreeFilter
                            label="ERP Date"
                            dates={dateValues.erpDate}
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
                          <ValueListFilter {...valueFilter("paymentStatus")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("expectedPayment") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Expected Payment</span>
                          <DateTreeFilter
                            label="Expected Payment"
                            dates={dateValues.expectedPayment}
                            selected={dateFilters.expectedPayment ?? null}
                            onChange={(next) =>
                              setDateFilters((prev) => ({
                                ...prev,
                                expectedPayment: next,
                              }))
                            }
                          />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("remark") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Remark</span>
                          <ValueListFilter {...valueFilter("remark")} />
                        </div>
                      </th>
                    )}
                    {!hiddenColumns.has("remarkPriority") && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Remark Priority</span>
                          <ValueListFilter {...valueFilter("remarkPriority")} />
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
                            <ValueListFilter {...valueFilter("srfRef")} />
                            {/* Only while the column it filters is shown —
                                otherwise the group offers a filter on a
                                date nobody can see. */}
                            {!hiddenColumns.has("srfDate") && (
                              <DateTreeFilter
                                label="SRF Date"
                                dates={dateValues.srfDate}
                                selected={dateFilters.srfDate ?? null}
                                onChange={(next) =>
                                  setDateFilters((prev) => ({
                                    ...prev,
                                    srfDate: next,
                                  }))
                                }
                              />
                            )}
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[1].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Quotation</span>
                          <div className="flex items-center gap-1">
                            <ValueListFilter {...valueFilter("quotationNo")} />
                            <DateTreeFilter
                              label="Quotation Date"
                              dates={dateValues.quotationDate}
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
                            <ValueListFilter {...valueFilter("poNo")} />
                            <DateTreeFilter
                              label="PO Date"
                              dates={dateValues.poDate}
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
                            <ValueListFilter {...valueFilter("type")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Job Type
                            </span>
                            <ValueListFilter {...valueFilter("jobType")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Section
                            </span>
                            <ValueListFilter {...valueFilter("sectionFreeText")} />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[4].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Sub-CTR</span>
                          <ValueListFilter {...valueFilter("section")} />
                        </div>
                      </th>
                    )}
                    {GROUPS[5].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>Schedule</span>
                            <ValueListFilter {...valueFilter("jobCompleted")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Dates
                            </span>
                            <div className="flex items-center gap-1">
                              <DateTreeFilter
                                label="Date Start"
                                dates={dateValues.dateStart}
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
                                dates={dateValues.dateEnd}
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
                                dates={dateValues.tsFromWorker}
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
                            <ValueListFilter {...valueFilter("mcsDocStatus")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              CWC
                            </span>
                            <ValueListFilter {...valueFilter("cwcApproval")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              SRF Sub.
                            </span>
                            <ValueListFilter {...valueFilter("srfSubmission")} />
                          </div>
                        </div>
                      </th>
                    )}
                    {GROUPS[7].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Invoice</span>
                          <div className="flex items-center gap-1">
                            <ValueListFilter {...valueFilter("invoiceNo")} />
                            <DateTreeFilter
                              label="Invoice Date"
                              dates={dateValues.invoiceDate}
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
                    {SUPPORT_INVOICE_KEYS.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                        Invoice Breakdown
                      </th>
                    )}
                    {GROUPS[10].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                        Margin &amp; Profit
                      </th>
                    )}
                    {GROUPS[11].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-center gap-1">
                            <span>Payment</span>
                            <ValueListFilter {...valueFilter("paymentStatus")} />
                          </div>
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[9px] text-muted-foreground/70">
                              Dates
                            </span>
                            <div className="flex items-center gap-1">
                              <DateTreeFilter
                                label="SC Submission Date"
                                dates={dateValues.scSubmissionDate}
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
                                dates={dateValues.erpDate}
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
                    {GROUPS[12].keys.some((k) => !hiddenColumns.has(k)) && (
                      <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                        <div className="flex items-center justify-center gap-1">
                          <span>Remark</span>
                          <ValueListFilter {...valueFilter("remarkPriority")} />
                        </div>
                      </th>
                    )}
                  </>
                )}
              </tr>
            </thead>
            <tbody
              onFocus={(e) => {
                if (isSelectionControl(e.target)) return;
                const id = rowIdOf(e.target);
                if (id != null) claimRow(id);
              }}
              onBlur={(e) => {
                if (isSelectionControl(e.target)) return;
                const id = rowIdOf(e.target);
                if (id != null) releaseRow(id);
              }}
            >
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
                        selected={selectedIds.has(r.id)}
                        onToggleSelect={toggleSelect}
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
                        selected={selectedIds.has(r.id)}
                        onToggleSelect={toggleSelect}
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
                  className="px-2 py-2 sticky left-0 z-10 bg-card [background-image:linear-gradient(hsl(var(--muted)/0.3),hsl(var(--muted)/0.3))]"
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
