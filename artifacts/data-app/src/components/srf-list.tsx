import { useState, useMemo, useRef, useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, X, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { updateContract } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";

/* ── Types ────────────────────────────────────────────────────────── */

export type ChildRecord = {
  id: number;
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
const SRF_STATUSES = [
  "Completed",
  "Invoiced",
  "Pending Invoice",
  "Pending Finance's Creation",
  "Cancelled",
];
const PAYMENT_STATUSES = ["Paid", "Processing", "Payment", "Pending"];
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

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : (n * 100).toFixed(1) + "%";

const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-primary/15 text-primary border-primary/30",
  Processing: "bg-accent/20 text-accent-foreground border-accent/30",
  Payment: "bg-secondary/20 text-secondary-foreground border-secondary/30",
  Pending: "bg-muted/40 text-muted-foreground border-border",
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

/* ── Editable cell ────────────────────────────────────────────────── */

function EditableCell({
  id,
  field,
  value,
  col,
  saving,
  onSave,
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
}) {
  const displayValue =
    col.isPct && typeof value === "number" ? value * 100 : value;
  const [local, setLocal] = useState<string>(
    displayValue == null ? "" : String(displayValue),
  );
  useEffect(() => {
    setLocal(displayValue == null ? "" : String(displayValue));
  }, [displayValue]);

  const alignClass =
    col.align === "right"
      ? "text-right"
      : col.align === "center"
        ? "text-center"
        : "text-left";
  const baseTdClass = `p-0 ${saving ? "opacity-60" : ""}`;

  if (col.type === "readonly") {
    const shown =
      col.key === "totalCost" || col.key === "profit"
        ? MYR(value as number | null)
        : col.key === "margin"
          ? PCT(value as number | null)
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
    return (
      <td className={baseTdClass}>
        <select
          value={(value as string) ?? ""}
          onChange={(e) => onSave(id, field, e.target.value || null)}
          disabled={saving}
          className={`w-full h-full px-2 py-2 bg-transparent outline-none text-xs cursor-pointer hover:bg-muted/40 ${alignClass}`}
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
      <td className={baseTdClass}>
        <textarea
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          onBlur={commitText}
          disabled={saving}
          rows={1}
          className="w-full min-w-[180px] px-2 py-2 bg-transparent outline-none text-xs resize-y hover:bg-muted/40 focus:bg-yellow-50"
        />
      </td>
    );
  }

  if (col.isCurrency) {
    return (
      <td className={baseTdClass}>
        <div className="flex items-center gap-1 px-2 hover:bg-muted/40 focus-within:bg-yellow-50">
          <span className="text-muted-foreground shrink-0">RM</span>
          <input
            type="number"
            step="0.01"
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            disabled={saving}
            className={`w-full py-2 bg-transparent outline-none text-xs ${alignClass}`}
          />
        </div>
      </td>
    );
  }

  return (
    <td className={baseTdClass}>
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
        disabled={saving}
        className={`w-full px-2 py-2 bg-transparent outline-none text-xs hover:bg-muted/40 focus:bg-yellow-50 ${alignClass}`}
      />
    </td>
  );
}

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
    { key: "srfDate", label: "SRF Date", type: "date" },
    { key: "type", label: "Type", type: "select", options: TYPES },
    { key: "jobType", label: "Job Type", type: "select", options: JOB_TYPES },
    {
      key: "section",
      label: "Section",
      type: "select",
      options: sectionOptions,
    },
    { key: "description", label: "Description", type: "textarea" },
    { key: "requester", label: "Requester", type: "text" },
    { key: "dateStart", label: "Date Start", type: "date" },
    { key: "dateEnd", label: "Date End", type: "date" },
    {
      key: "jobCompleted",
      label: "Job Completed",
      type: "select",
      options: YES_NO,
      align: "center",
    },
    {
      key: "tsFromWorker",
      label: "TS From Worker",
      type: "select",
      options: YES_NO,
      align: "center",
    },
    {
      key: "mcsDocStatus",
      label: "MCS Doc Status",
      type: "select",
      options: MCS_STATUSES,
    },
    {
      key: "cwcApproval",
      label: "CWC Approval",
      type: "select",
      options: YES_NO,
    },
    {
      key: "srfSubmission",
      label: "SRF Submission Status",
      type: "select",
      options: SRF_STATUSES,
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
    },
    { key: "expectedPayment", label: "Expected Payment", type: "readonly" },
    { key: "remark", label: "Remark", type: "textarea" },
    {
      key: "remarkPriority",
      label: "Remark Priority",
      type: "select",
      options: PRIORITIES,
    },
  ];
}

/* ── Component ────────────────────────────────────────────────────── */

export default function SrfList({
  records,
  onRowClick,
  sections,
}: {
  records: ChildRecord[];
  onRowClick: (id: number) => void;
  // Sections registered on the parent contract — populates the Section dropdown.
  sections?: string[];
}) {
  const { toast } = useToast();
  const [globalSearch, setGlobalSearch] = useState("");
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  // Local optimistic overlay so edits show instantly without waiting on a
  // full refetch, while still calling the real API in the background.
  const [overrides, setOverrides] = useState<
    Record<number, Partial<ChildRecord>>
  >({});
  const [savingCell, setSavingCell] = useState<string | null>(null); // `${id}:${field}`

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
          : uniqueValues(rows, "section"),
      ),
    [sections, rows],
  );

  async function handleSave(
    id: number,
    field: keyof ChildRecord,
    value: string | number | null,
  ) {
    const cellKey = `${id}:${String(field)}`;
    setOverrides((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: value },
    }));
    setSavingCell(cellKey);
    try {
      await updateContract(id, { [field]: value } as any);
    } catch (err) {
      toast({
        title: "Failed to save",
        description:
          err instanceof Error
            ? err.message
            : `Couldn't update ${String(field)}`,
        variant: "destructive",
      });
      // Roll back the optimistic value on failure
      setOverrides((prev) => {
        const next = { ...prev };
        if (next[id]) {
          const { [field]: _drop, ...rest } = next[id];
          next[id] = rest;
        }
        return next;
      });
    } finally {
      setSavingCell((cur) => (cur === cellKey ? null : cur));
    }
  }

  const typeOptions = useMemo(() => uniqueValues(rows, "type"), [rows]);
  const jobTypeOptions = useMemo(() => uniqueValues(rows, "jobType"), [rows]);
  const sectionFilterOptions = useMemo(
    () => uniqueValues(rows, "section"),
    [rows],
  );
  const submissionOptions = useMemo(
    () => uniqueValues(rows, "srfSubmission"),
    [rows],
  );
  const paymentOptions = useMemo(
    () => uniqueValues(rows, "paymentStatus"),
    [rows],
  );

  const filteredRows = useMemo(() => {
    const q = globalSearch.toLowerCase().trim();
    return rows.filter((r) => {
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
  }, [rows, globalSearch, colFilters]);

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
        <div ref={scrollRef} className="overflow-x-auto">
          <table className="text-xs whitespace-nowrap border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted/40 z-10">
                  No
                </th>
                {/* Static header block up through PO Date */}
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
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Quotation Value
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Quotation Date
                </th>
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
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  PO Value
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  PO Date
                </th>

                {/* SRF Reference — the link column */}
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
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  SRF Date
                </th>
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
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                  Description
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  Requester
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Date Start
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Date End
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Job Completed
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  TS From Worker
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  MCS Doc Status
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  CWC Approval
                </th>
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
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Invoice Date
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Invoice Amount
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  SC Submission Date
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Cost
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Misc Cost %
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Total Cost
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[80px]">
                  Margin
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                  Profit
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  ERP Date
                </th>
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
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                  Expected Payment
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                  Remark
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  Remark Priority
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={35}
                    className="px-3 py-8 text-center text-muted-foreground"
                  >
                    {hasActiveFilters
                      ? "No SRF records match your search/filters."
                      : "No SRF records yet."}
                  </td>
                </tr>
              ) : (
                filteredRows.map((r, idx) => {
                  // Split the config-driven columns at the SRF Reference boundary
                  // (its position in the requested order — 6 columns before it).
                  const before = columns.slice(0, 6); // quotationNo..poDate
                  const after = columns.slice(6); // srfDate..remarkPriority
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-border/60 hover:bg-muted/20"
                    >
                      <td className="px-2 py-2 text-muted-foreground sticky left-0 bg-card z-10">
                        {idx + 1}
                      </td>
                      {before.map((col) => (
                        <EditableCell
                          key={String(col.key)}
                          id={r.id}
                          field={col.key}
                          value={r[col.key] as string | number | null}
                          col={col}
                          saving={savingCell === `${r.id}:${String(col.key)}`}
                          onSave={handleSave}
                        />
                      ))}
                      <td
                        onClick={() => onRowClick(r.id)}
                        className="px-2 py-2 font-medium text-primary cursor-pointer hover:underline"
                        title="Open full record"
                      >
                        {r.srfReference || "—"}
                        {savingCell?.startsWith(`${r.id}:`) && (
                          <Loader2 className="inline w-3 h-3 ml-1 animate-spin" />
                        )}
                      </td>
                      {after.map((col) => (
                        <EditableCell
                          key={String(col.key)}
                          id={r.id}
                          field={col.key}
                          value={r[col.key] as string | number | null}
                          col={col}
                          saving={savingCell === `${r.id}:${String(col.key)}`}
                          onSave={handleSave}
                        />
                      ))}
                    </tr>
                  );
                })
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
