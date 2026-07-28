import { useState, useMemo, useRef, useEffect, memo, useCallback } from "react";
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
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { updateContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useChildLockWatcher, type RealtimeUser } from "@/lib/realtime";

/* ── Types ────────────────────────────────────────────────────────── */

export type ChildRecord = {
  id: number;
  cancelled?: boolean | null;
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
const GREEN = "bg-emerald-500/15 text-emerald-700 border-emerald-500/30";
const YELLOW = "bg-yellow-500/15 text-yellow-700 border-yellow-500/30";
const ORANGE = "bg-orange-500/15 text-orange-700 border-orange-500/30";
const RED = "bg-red-500/15 text-red-700 border-red-500/30";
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
const MARGIN_BAR_CAP = 50;
function MarginBar({ value }: { value: number | null }) {
  if (value == null)
    return <span className="text-muted-foreground text-xs">—</span>;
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
      <span className="relative z-20 flex items-center justify-center h-full text-[10px] font-semibold text-foreground/90 tabular-nums">
        {pct.toFixed(1)}%
      </span>
    </div>
  );
}

/* ── Editable cell ────────────────────────────────────────────────── */

const EditableCell = memo(function EditableCell({
  id,
  field,
  value,
  col,
  saving,
  onSave,
  locked,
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

  const alignClass =
    col.align === "right"
      ? "text-right"
      : col.align === "center"
        ? "text-center"
        : "text-left";
  const baseTdClass = `p-0 ${saving ? "opacity-60" : ""} ${locked ? "bg-amber-50/40" : ""}`;
  const lockedTitle = locked
    ? "Locked — someone else has this SRF open"
    : undefined;

  if (col.type === "readonly") {
    if (col.key === "margin") {
      return (
        <td
          className="px-2 py-1"
          title="Auto-calculated, not directly editable"
        >
          <MarginBar value={value as number | null} />
        </td>
      );
    }
    const shown =
      col.key === "totalCost" || col.key === "profit"
        ? MYR(value as number | null)
        : (value as string) || "—";
    return (
      <td
        className={`px-2 py-2 text-muted-foreground ${alignClass}`}
        title="Auto-calculated, not directly editable"
      >
        {shown}
      </td>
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
      <td className={baseTdClass} title={lockedTitle}>
        <select
          value={(value as string) ?? ""}
          onChange={(e) => onSave(id, field, e.target.value || null)}
          disabled={saving || locked}
          className={`w-full h-full px-2 py-2 outline-none text-xs cursor-pointer border font-medium ${colorClass || "bg-transparent border-transparent hover:bg-muted/40"} ${alignClass}`}
        >
          <option value=""></option>
          {(col.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </td>
    );
  }

  if (col.type === "textarea") {
    return (
      <td className={baseTdClass} title={lockedTitle}>
        <textarea
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          onBlur={commitText}
          disabled={saving || locked}
          rows={1}
          className="w-full min-w-[180px] px-2 py-2 bg-transparent outline-none text-xs resize-y hover:bg-muted/40 focus:bg-yellow-50"
        />
      </td>
    );
  }

  if (col.isCurrency) {
    return (
      <td className={baseTdClass} title={lockedTitle}>
        <div className="flex items-center gap-1 px-2 hover:bg-muted/40 focus-within:bg-yellow-50">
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
            className={`no-spinner w-full py-2 bg-transparent outline-none text-xs ${alignClass}`}
          />
        </div>
      </td>
    );
  }

  const greenTint = col.greenIfFilled && !!local ? "bg-emerald-50" : "";
  return (
    <td className={baseTdClass} title={lockedTitle}>
      <input
        type={
          col.type === "number"
            ? "number"
            : col.type === "date"
              ? "date"
              : "text"
        }
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={commitText}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        disabled={saving || locked}
        className={`w-full px-2 py-2 bg-transparent outline-none text-xs hover:bg-muted/40 focus:bg-yellow-50 ${greenTint} ${alignClass}`}
      />
    </td>
  );
});

/* ── Row — memoized so unaffected rows skip re-rendering entirely when a
   different row is edited, or when the search/filter inputs change. ──── */
const SrfRow = memo(function SrfRow({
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
      className={`border-b border-border/60 hover:bg-muted/20 ${row.cancelled ? "bg-red-50/80" : idx % 2 === 1 ? "bg-muted/25" : ""}`}
    >
      <td
        className={`p-0 sticky left-0 z-10 ${row.cancelled ? "bg-red-50/80" : idx % 2 === 1 ? "bg-muted/25" : "bg-card"}`}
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
          className="w-14 px-2 py-2 bg-transparent outline-none text-xs text-center hover:bg-muted/40 focus:bg-yellow-50 text-muted-foreground"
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
        />
      ))}
      <td
        onClick={() => onRowClick(row.id)}
        className="px-2 py-2 font-medium text-primary cursor-pointer hover:underline"
        title="Open full record"
      >
        {row.srfReference || "—"}
        {row.cancelled && (
          <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 no-underline">
            Cancelled
          </span>
        )}
        {lockedBy && (
          <span
            title={`${lockedBy.firstName} ${lockedBy.lastName} currently has this open`}
            className="ml-1.5 inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 no-underline"
          >
            <Lock className="w-2.5 h-2.5" /> {lockedBy.firstName}
          </span>
        )}
        {savingField != null && (
          <Loader2 className="inline w-3 h-3 ml-1 animate-spin" />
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
        />
      ))}
    </tr>
  );
});

/* ── Column configuration — order matches the requested layout ──────── */
function buildColumns(sectionOptions: string[]): ColumnDef[] {
  return [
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
    // srfReference handled separately as the link column
    { key: "description", label: "Description", type: "text" },
    { key: "srfDate", label: "SRF Date", type: "date" },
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

/* ── Component ────────────────────────────────────────────────────── */

export default function SrfList({
  records,
  onRowClick,
  sections,
  onUnsavedChange,
  onSaved,
}: {
  records: ChildRecord[];
  onRowClick: (id: number) => void;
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
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // Not persisted anywhere on purpose — resets automatically the moment
  // this component remounts (switching to a different contract's SRF list).
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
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
  const ROW_HEIGHT = 33; // must match the actual rendered row height below
  const VIEWPORT_HEIGHT = 560; // fixed height of the scrollable body area
  const OVERSCAN = 10; // extra rows rendered above/below the visible window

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
      ),
    [sections, records],
  );
  // Split the config-driven columns at the SRF Reference boundary (its
  // position in the requested order — 6 columns before it). Computed once
  // here rather than inside the row-mapping loop.
  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenColumns.has(String(c.key))),
    [columns, hiddenColumns],
  );
  const beforeCols = useMemo(
    () => visibleColumns.slice(0, 6),
    [visibleColumns],
  );
  const afterCols = useMemo(() => visibleColumns.slice(6), [visibleColumns]);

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

  const filteredRows = useMemo(() => {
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
  }, [rows, globalSearch, colFilters, sortDir]);

  useEffect(() => {
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [globalSearch, colFilters]);

  // Only render the rows actually within (or near) the visible scroll
  // window — with 35 columns × potentially hundreds of SRFs, rendering
  // every row's inputs at once is what was making this laggy.
  const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT);
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    filteredRows.length,
    startIndex + visibleCount + OVERSCAN * 2,
  );
  const visibleRows = filteredRows.slice(startIndex, endIndex);
  const topSpacerHeight = startIndex * ROW_HEIGHT;
  const bottomSpacerHeight = (filteredRows.length - endIndex) * ROW_HEIGHT;

  const updateFilter = (key: string, value: string) => {
    setColFilters((prev) => {
      const next = { ...prev };
      if (value && value !== "__all__") next[key] = value;
      else delete next[key];
      return next;
    });
  };

  const clearAllFilters = () => {
    setColFilters({});
    setGlobalSearch("");
  };

  const hasActiveFilters = !!globalSearch || Object.keys(colFilters).length > 0;

  return (
    <div className="flex flex-col">
      {(pendingCount > 0 || failedCount > 0) && (
        <div
          className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-xs ${failedCount > 0 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}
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
              className="h-6 text-xs gap-1.5 border-red-300 text-red-700 hover:bg-red-100"
              onClick={retryAllFailed}
            >
              <Save className="w-3 h-3" /> Retry & Save
            </Button>
          )}
        </div>
      )}
      {/* Global search */}
      <div className="px-3 py-2 border-b flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search across all columns..."
            className="pl-7 h-7 text-xs"
          />
        </div>
        <div className="flex items-center gap-3">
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
          <p className="text-[11px] text-muted-foreground">
            Click any field to edit — SRF Reference opens the full record.
          </p>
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
          style={{ maxHeight: VIEWPORT_HEIGHT }}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          <table className="text-xs whitespace-nowrap border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-border bg-muted/40">
                <th
                  onClick={() =>
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                  }
                  className="text-left px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted/40 z-10 cursor-pointer select-none hover:bg-muted/60"
                  title="Sort by running number"
                >
                  <span className="flex items-center gap-1">
                    No{" "}
                    {sortDir === "asc" ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </span>
                </th>
                {/* Static header block up through PO Date */}
                {!hiddenColumns.has("quotationNo") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Quotation No</span>
                      <Input
                        value={colFilters.quotationNo || ""}
                        onChange={(e) =>
                          updateFilter("quotationNo", e.target.value)
                        }
                        placeholder="Filter…"
                        className="h-6 w-14 text-[10px] px-1.5 py-0"
                      />
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("quotationValue") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    Quotation Value
                  </th>
                )}
                {!hiddenColumns.has("quotationDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Quotation Date
                  </th>
                )}
                {!hiddenColumns.has("poNo") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>PO No.</span>
                      <Input
                        value={colFilters.poNo || ""}
                        onChange={(e) => updateFilter("poNo", e.target.value)}
                        placeholder="Filter…"
                        className="h-6 w-14 text-[10px] px-1.5 py-0"
                      />
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("poValue") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    PO Value
                  </th>
                )}
                {!hiddenColumns.has("poDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    PO Date
                  </th>
                )}

                {/* SRF Reference — the link column, always visible */}
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>SRF Reference</span>
                    <Input
                      value={colFilters.srfRef || ""}
                      onChange={(e) => updateFilter("srfRef", e.target.value)}
                      placeholder="Filter…"
                      className="h-6 w-14 text-[10px] px-1.5 py-0"
                    />
                  </div>
                </th>

                {/* SRF Date through Remark Priority, driven by the config, with dropdown filters spliced in at the right spots */}
                {!hiddenColumns.has("description") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[260px]">
                    Description
                  </th>
                )}
                {!hiddenColumns.has("srfDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    SRF Date
                  </th>
                )}
                {!hiddenColumns.has("type") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Type</span>
                      <Select
                        value={colFilters.type || "__all__"}
                        onValueChange={(v) => updateFilter("type", v)}
                      >
                        <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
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
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("jobType") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Job Type</span>
                      <Select
                        value={colFilters.jobType || "__all__"}
                        onValueChange={(v) => updateFilter("jobType", v)}
                      >
                        <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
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
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("section") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Section</span>
                      <Select
                        value={colFilters.section || "__all__"}
                        onValueChange={(v) => updateFilter("section", v)}
                      >
                        <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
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
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("requester") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    Requester
                  </th>
                )}
                {!hiddenColumns.has("dateStart") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Date Start
                  </th>
                )}
                {!hiddenColumns.has("dateEnd") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Date End
                  </th>
                )}
                {!hiddenColumns.has("jobCompleted") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Job Completed
                  </th>
                )}
                {!hiddenColumns.has("tsFromWorker") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    TS From Worker
                  </th>
                )}
                {!hiddenColumns.has("mcsDocStatus") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    MCS Doc Status
                  </th>
                )}
                {!hiddenColumns.has("cwcApproval") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    CWC Approval
                  </th>
                )}
                {!hiddenColumns.has("srfSubmission") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>SRF Submission</span>
                      <Select
                        value={colFilters.srfSubmission || "__all__"}
                        onValueChange={(v) => updateFilter("srfSubmission", v)}
                      >
                        <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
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
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("invoiceNo") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Our Invoice No.</span>
                      <Input
                        value={colFilters.invoiceNo || ""}
                        onChange={(e) =>
                          updateFilter("invoiceNo", e.target.value)
                        }
                        placeholder="Filter…"
                        className="h-6 w-14 text-[10px] px-1.5 py-0"
                      />
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("invoiceDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Invoice Date
                  </th>
                )}
                {!hiddenColumns.has("invoiceAmount") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    Invoice Amount
                  </th>
                )}
                {!hiddenColumns.has("scSubmissionDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    SC Submission Date
                  </th>
                )}
                {!hiddenColumns.has("cost") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    Cost
                  </th>
                )}
                {!hiddenColumns.has("miscCost") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    Misc Cost %
                  </th>
                )}
                {!hiddenColumns.has("totalCost") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                    Total Cost
                  </th>
                )}
                {!hiddenColumns.has("margin") && (
                  <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    Margin
                  </th>
                )}
                {!hiddenColumns.has("profit") && (
                  <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                    Profit
                  </th>
                )}
                {!hiddenColumns.has("erpDate") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    ERP Date
                  </th>
                )}
                {!hiddenColumns.has("paymentStatus") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                    <div className="flex items-center justify-between gap-1">
                      <span>Status</span>
                      <Select
                        value={colFilters.paymentStatus || "__all__"}
                        onValueChange={(v) => updateFilter("paymentStatus", v)}
                      >
                        <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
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
                    </div>
                  </th>
                )}
                {!hiddenColumns.has("expectedPayment") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                    Expected Payment
                  </th>
                )}
                {!hiddenColumns.has("remark") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                    Remark
                  </th>
                )}
                {!hiddenColumns.has("remarkPriority") && (
                  <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                    Remark Priority
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={beforeCols.length + afterCols.length + 2}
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
                      <td
                        colSpan={beforeCols.length + afterCols.length + 2}
                        className="p-0"
                      />
                    </tr>
                  )}
                  {visibleRows.map((r, i) => (
                    <SrfRow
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
                  ))}
                  {bottomSpacerHeight > 0 && (
                    <tr style={{ height: bottomSpacerHeight }} aria-hidden>
                      <td
                        colSpan={beforeCols.length + afterCols.length + 2}
                        className="p-0"
                      />
                    </tr>
                  )}
                </>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                <td className="px-2 py-2 sticky left-0 bg-muted/30" colSpan={2}>
                  Total ({filteredRows.length} of {records.length})
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(
                    filteredRows.reduce(
                      (s, r) => s + (r.quotationValue ?? 0),
                      0,
                    ),
                  )}
                </td>
                <td colSpan={2} />
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(filteredRows.reduce((s, r) => s + (r.poValue ?? 0), 0))}
                </td>
                <td colSpan={17} />
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(
                    filteredRows.reduce(
                      (s, r) => s + (r.invoiceAmount ?? 0),
                      0,
                    ),
                  )}
                </td>
                <td />
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(filteredRows.reduce((s, r) => s + (r.cost ?? 0), 0))}
                </td>
                <td />
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(
                    filteredRows.reduce((s, r) => s + (r.totalCost ?? 0), 0),
                  )}
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-emerald-700">
                  {(() => {
                    const totalInv = filteredRows.reduce(
                      (s, r) => s + (r.invoiceAmount ?? 0),
                      0,
                    );
                    const totalCost = filteredRows.reduce(
                      (s, r) => s + (r.totalCost ?? 0),
                      0,
                    );
                    return totalInv > 0
                      ? PCT((totalInv - totalCost) / totalInv)
                      : "—";
                  })()}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(filteredRows.reduce((s, r) => s + (r.profit ?? 0), 0))}
                </td>
                <td colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
