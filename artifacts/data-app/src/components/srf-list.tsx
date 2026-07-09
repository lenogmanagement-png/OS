import { useState, useMemo, useRef, useCallback } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, X, ChevronLeft, ChevronRight } from "lucide-react";
import {
  completedStages,
  isFullyComplete,
  REQUIRED_STAGES,
} from "@/lib/srf-stages";

/* ── Types ────────────────────────────────────────────────────────── */

export type ChildRecord = {
  id: number;
  quotationNo: string;
  quotationValue: number | null;
  description: string | null;
  section: string | null;
  jobType: string | null;
  srfReference: string | null;
  poNo: string | null;
  poValue: number | null;
  invoiceNo: string | null;
  invoiceAmount: number | null;
  cost: number | null;
  totalCost: number | null;
  profit: number | null;
  margin: number | null;
  srfSubmission: string | null;
  paymentStatus: string | null;
  scStatus: string | null;
  erpDate: string | null;
  expectedPayment: string | null;
  mcsApproved: boolean | null;
  invoiceApproved: boolean | null;
  cwcApproval: string | null;
  subSrfForm: boolean | null;
  subCwc: boolean | null;
  subMcs: boolean | null;
  subInvoice: boolean | null;
  subSupportingDocs: boolean | null;
  subTransmittal: boolean | null;
  dateStart: string | null;
  dateEnd: string | null;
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

export function docApprovalStatus(r: ChildRecord): string {
  const mcs = r.mcsApproved;
  const cwc = r.cwcApproval === "Yes";
  const inv = r.invoiceApproved;
  const anySet = mcs || cwc || inv;
  if (!anySet) return "Blank";
  const allSet = mcs && cwc && inv;
  if (!allSet) return "Pending";
  const subComplete =
    r.subSrfForm &&
    r.subCwc &&
    r.subMcs &&
    r.subInvoice &&
    r.subSupportingDocs &&
    r.subTransmittal;
  return subComplete ? "Completed" : "Approved";
}

export function docSubmissionStatus(r: ChildRecord): {
  label: string;
  variant: string;
} {
  const items = [
    r.subSrfForm,
    r.subCwc,
    r.subMcs,
    r.subInvoice,
    r.subSupportingDocs,
    r.subTransmittal,
  ];
  const done = items.filter(Boolean).length;
  if (done === items.length)
    return {
      label: "Complete",
      variant: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30",
    };
  if (done > 0)
    return {
      label: "Ongoing",
      variant: "bg-amber-500/15 text-amber-700 border-amber-500/30",
    };
  return {
    label: "Pending",
    variant: "bg-muted/40 text-muted-foreground border-border",
  };
}

function StageBadge({ r }: { r: ChildRecord }) {
  const done = completedStages(r);
  const complete = isFullyComplete(r);
  return (
    <div className="flex items-center gap-1.5 min-w-[70px]">
      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full ${complete ? "bg-emerald-500" : "bg-primary"}`}
          style={{
            width: `${complete ? 100 : (done / REQUIRED_STAGES) * 100}%`,
          }}
        />
      </div>
      <span
        className={`text-[9px] tabular-nums shrink-0 ${complete ? "text-emerald-600" : "text-muted-foreground"}`}
      >
        {complete
          ? `${REQUIRED_STAGES}/${REQUIRED_STAGES}`
          : `${done}/${REQUIRED_STAGES}`}
      </span>
    </div>
  );
}

/* ── Filter helpers ───────────────────────────────────────────────── */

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

/* ── Component ────────────────────────────────────────────────────── */

export default function SrfList({
  records,
  onRowClick,
}: {
  records: ChildRecord[];
  onRowClick: (id: number) => void;
}) {
  const [globalSearch, setGlobalSearch] = useState("");
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const allRows = useMemo(() => records, [records]);

  // Derive unique filter options from the FULL dataset (not filtered)
  const docAppOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const r of allRows) vals.add(docApprovalStatus(r));
    return Array.from(vals).sort();
  }, [allRows]);

  const docSubOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const r of allRows) vals.add(docSubmissionStatus(r).label);
    return Array.from(vals).sort();
  }, [allRows]);

  const paymentOptions = useMemo(
    () => uniqueValues(allRows, "paymentStatus"),
    [allRows],
  );

  const filteredRows = useMemo(() => {
    const q = globalSearch.toLowerCase().trim();
    return allRows.filter((r) => {
      // Global search
      if (q) {
        const hay = [
          r.srfReference,
          r.description,
          r.quotationNo,
          r.poNo,
          r.invoiceNo,
          r.scStatus,
          r.paymentStatus,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      // Column filters
      if (colFilters.docApp && docApprovalStatus(r) !== colFilters.docApp)
        return false;
      if (
        colFilters.docSub &&
        docSubmissionStatus(r).label !== colFilters.docSub
      )
        return false;
      if (colFilters.payment && r.paymentStatus !== colFilters.payment)
        return false;
      if (colFilters.scStatus && r.scStatus !== colFilters.scStatus)
        return false;
      if (colFilters.srfRef) {
        const v = (r.srfReference || "").toLowerCase();
        if (!v.includes(colFilters.srfRef.toLowerCase())) return false;
      }
      if (colFilters.description) {
        const v = (r.description || "").toLowerCase();
        if (!v.includes(colFilters.description.toLowerCase())) return false;
      }
      if (colFilters.quotationNo) {
        const v = (r.quotationNo || "").toLowerCase();
        if (!v.includes(colFilters.quotationNo.toLowerCase())) return false;
      }
      if (colFilters.poNo) {
        const v = (r.poNo || "").toLowerCase();
        if (!v.includes(colFilters.poNo.toLowerCase())) return false;
      }
      if (colFilters.invoiceNo) {
        const v = (r.invoiceNo || "").toLowerCase();
        if (!v.includes(colFilters.invoiceNo.toLowerCase())) return false;
      }
      return true;
    });
  }, [allRows, globalSearch, colFilters]);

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

  const hasActiveFilters = globalSearch || Object.keys(colFilters).length > 0;

  const docAppColor = (status: string) =>
    status === "Completed"
      ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
      : status === "Approved"
        ? "bg-primary/15 text-primary border-primary/30"
        : status === "Pending"
          ? "bg-amber-500/15 text-amber-700 border-amber-500/30"
          : "bg-muted/40 text-muted-foreground border-border";

  return (
    <div className="flex flex-col">
      {/* Global search */}
      <div className="px-3 py-2 border-b flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={globalSearch}
            onChange={(e) => setGlobalSearch(e.target.value)}
            placeholder="Search across all columns..."
            className="pl-7 h-7 text-xs"
          />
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
          <table className="text-xs whitespace-nowrap">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted/40 z-10">
                  No
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>SRF No</span>
                    <Input
                      value={colFilters.srfRef || ""}
                      onChange={(e) => updateFilter("srfRef", e.target.value)}
                      placeholder="Filter…"
                      className="h-6 w-14 text-[10px] px-1.5 py-0"
                    />
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[260px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>Description</span>
                    <Input
                      value={colFilters.description || ""}
                      onChange={(e) =>
                        updateFilter("description", e.target.value)
                      }
                      placeholder="Filter…"
                      className="h-6 w-20 text-[10px] px-1.5 py-0"
                    />
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>QT No</span>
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
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[80px]">
                  QT Value
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>PO No</span>
                    <Input
                      value={colFilters.poNo || ""}
                      onChange={(e) => updateFilter("poNo", e.target.value)}
                      placeholder="Filter…"
                      className="h-6 w-14 text-[10px] px-1.5 py-0"
                    />
                  </div>
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[80px]">
                  PO Value
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                  Stage
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>Doc Approval</span>
                    <Select
                      value={colFilters.docApp || "__all__"}
                      onValueChange={(v) => updateFilter("docApp", v)}
                    >
                      <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">All</SelectItem>
                        {docAppOptions.map((o) => (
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
                    <span>Doc Submission</span>
                    <Select
                      value={colFilters.docSub || "__all__"}
                      onValueChange={(v) => updateFilter("docSub", v)}
                    >
                      <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-16">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">All</SelectItem>
                        {docSubOptions.map((o) => (
                          <SelectItem key={o} value={o}>
                            {o}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[140px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>Invoice No</span>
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
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[80px]">
                  Invoice Value
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[70px]">
                  Cost
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[70px]">
                  Total
                </th>
                <th className="text-right px-2 py-2 font-semibold text-muted-foreground min-w-[60px]">
                  Margin
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                  <div className="flex items-center justify-between gap-1">
                    <span>ERP</span>
                    <Select
                      value={colFilters.payment || "__all__"}
                      onValueChange={(v) => updateFilter("payment", v)}
                    >
                      <SelectTrigger className="h-6 text-[10px] px-1.5 py-0 w-14">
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
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[90px]">
                  Expected
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, idx) => {
                const da = docApprovalStatus(r);
                const ds = docSubmissionStatus(r);
                return (
                  <tr
                    key={r.id}
                    className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => onRowClick(r.id)}
                  >
                    <td className="px-2 py-1.5 text-center tabular-nums text-muted-foreground sticky left-0 bg-card z-10">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-1.5 font-medium text-primary">
                      {r.srfReference || "—"}
                    </td>
                    <td
                      className="px-2 py-1.5 text-muted-foreground max-w-[260px] truncate"
                      title={r.description || ""}
                    >
                      {r.description || "—"}
                    </td>
                    <td className="px-2 py-1.5">{r.quotationNo || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {MYR(r.quotationValue)}
                    </td>
                    <td className="px-2 py-1.5">{r.poNo || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {MYR(r.poValue)}
                    </td>
                    <td className="px-2 py-1.5">
                      <StageBadge r={r} />
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${docAppColor(da)}`}
                      >
                        {da}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${ds.variant}`}
                      >
                        {ds.label}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5">{r.invoiceNo || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {MYR(r.invoiceAmount)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {MYR(r.cost)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {MYR(r.totalCost)}
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right tabular-nums ${(r.margin ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}
                    >
                      {PCT(r.margin)}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${PAYMENT_COLORS[r.paymentStatus || ""] ?? PAYMENT_COLORS["Pending"]}`}
                      >
                        {r.paymentStatus || "Pending"}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">
                      {r.expectedPayment || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                <td className="px-2 py-2 sticky left-0 bg-muted/30 z-10" />
                <td className="px-2 py-2" colSpan={9}>
                  Total ({filteredRows.length} of {records.length} SRF records)
                  {hasActiveFilters && (
                    <span className="text-muted-foreground font-normal ml-1">
                      — filtered
                    </span>
                  )}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(
                    filteredRows.reduce(
                      (s, r) => s + (r.invoiceAmount ?? 0),
                      0,
                    ),
                  )}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {MYR(filteredRows.reduce((s, r) => s + (r.cost ?? 0), 0))}
                </td>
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
                <td className="px-2 py-2" colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
