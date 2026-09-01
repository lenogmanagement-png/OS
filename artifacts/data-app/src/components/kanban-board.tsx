import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  LayoutGrid,
  CheckCircle2,
  FileText,
  ChevronDown,
  ChevronUp,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SRF_STAGES,
  detectKanbanStage,
  isFullyComplete,
} from "@/lib/srf-stages";
import { formatMYR } from "@/lib/format";

export type SrfRecord = {
  id: number;
  parentContractId: number | null;
  ctrNumber: string | null;
  quotationNo: string | null;
  description: string | null;
  section: string | null;
  invoiceAmount: number | null;
  profit: number | null;
  paymentStatus: string | null;
  quotationValue: number | null;
  poValue: number | null;
  cost: number | null;
  invoiceNo: string | null;
  poNo: string | null;
  mcsDocStatus: string | null;
  srfSubmission: string | null;
  jobCompleted: string | null;
  srfReference: string | null;
  type: string | null;
  quotationDate: string | null;
  poDate: string | null;
  dateStart: string | null;
  dateEnd: string | null;
  jobType: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ParentContract = {
  id: number;
  ctrNumber: string | null;
  contractName: string | null;
};

// Keyed on the only two values this app ever writes. The previous keys
// ("Paid" / "Processing" / "Payment") matched nothing, so every badge fell
// through to the muted fallback regardless of its actual payment status.
const PAYMENT_FALLBACK_COLOR = "bg-muted/40 text-muted-foreground border-border";
const PAYMENT_COLORS: Record<string, string> = {
  "Received Payment": "bg-primary/15 text-primary border-primary/30",
  "Sent for Payment":
    "bg-secondary/20 text-secondary-foreground border-secondary/30",
};

const CARD_LIMIT = 5;

export default function KanbanBoard({
  records,
  parentMap,
  showParent,
  isLoading,
  emptyMessage = "No SRF records in this stage.",
  onOpenRecord,
}: {
  records: SrfRecord[];
  parentMap?: Map<number, ParentContract>;
  showParent?: boolean;
  isLoading?: boolean;
  emptyMessage?: string;
  // When the host wants to open records itself (ContractWorkspace opens them
  // in an overlay so this board keeps its search/section/job-type filters),
  // cards call this instead of navigating away.
  onOpenRecord?: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [section, setSection] = useState<string>("__all__");
  const [jobType, setJobType] = useState<string>("__all__");
  const [paymentStatus, setPaymentStatus] = useState<string>("__all__");

  const sectionOptions = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.section).filter(Boolean)),
      ) as string[],
    [records],
  );
  const jobTypeOptions = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.jobType).filter(Boolean)),
      ) as string[],
    [records],
  );
  const paymentStatusOptions = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.paymentStatus).filter(Boolean)),
      ) as string[],
    [records],
  );

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (section !== "__all__" && r.section !== section) return false;
      if (jobType !== "__all__" && r.jobType !== jobType) return false;
      if (paymentStatus !== "__all__" && r.paymentStatus !== paymentStatus)
        return false;
      if (q) {
        const haystack = [
          r.srfReference,
          r.quotationNo,
          r.description,
          r.ctrNumber,
          r.poNo,
          r.invoiceNo,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [records, search, section, jobType, paymentStatus]);

  const filtersActive =
    !!search ||
    section !== "__all__" ||
    jobType !== "__all__" ||
    paymentStatus !== "__all__";
  const clearFilters = () => {
    setSearch("");
    setSection("__all__");
    setJobType("__all__");
    setPaymentStatus("__all__");
  };

  const byColumn = useMemo(() => {
    const map = new Map<number, SrfRecord[]>();
    SRF_STAGES.forEach((s) => map.set(s.id, []));
    filteredRecords.forEach((r) => {
      const col = detectKanbanStage(r);
      map.get(col)?.push(r);
    });
    return map;
  }, [filteredRecords]);

  const toggleExpand = (colId: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else next.add(colId);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {/* Search & filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SRF, quotation, PO, invoice…"
            className="pl-8 h-8 text-xs"
          />
        </div>
        <Select value={section} onValueChange={setSection}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue placeholder="Sub-CTR" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Sub-CTRs</SelectItem>
            {sectionOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={jobType} onValueChange={setJobType}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue placeholder="Job Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Job Types</SelectItem>
            {jobTypeOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={paymentStatus} onValueChange={setPaymentStatus}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue placeholder="Payment Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Payment Status</SelectItem>
            {paymentStatusOptions.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtersActive && (
          <button
            onClick={clearFilters}
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground border border-border rounded-md px-2 py-1.5"
          >
            <X className="w-3 h-3" /> Clear
          </button>
        )}
        {filtersActive && (
          <span className="text-[11px] text-muted-foreground">
            {filteredRecords.length} of {records.length} SRFs shown
          </span>
        )}
      </div>

      <div className="flex gap-4 overflow-x-auto pb-4">
        {isLoading
          ? Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="w-64 shrink-0 space-y-3">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ))
          : SRF_STAGES.map((col) => {
              const allItems = byColumn.get(col.id) ?? [];
              const isExpanded = expanded.has(col.id);
              const items = isExpanded
                ? allItems
                : allItems.slice(0, CARD_LIMIT);
              const hasMore = allItems.length > CARD_LIMIT;

              return (
                <div key={col.id} className="w-64 shrink-0 flex flex-col">
                  {/* Column header */}
                  <div className="flex items-center justify-between px-3 py-2 rounded-t-lg border-b-2 bg-muted/50 border-primary/40">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-4 h-4 rounded-full bg-primary/15 text-primary text-[9px] font-bold flex items-center justify-center shrink-0">
                        {col.id}
                      </span>
                      <span className="text-xs font-semibold truncate">
                        {col.short}
                      </span>
                    </div>
                    <Badge variant="secondary" className="text-[10px] shrink-0">
                      {allItems.length}
                    </Badge>
                  </div>

                  {/* Cards */}
                  <div className="flex-1 bg-muted/20 rounded-b-lg p-2 space-y-2 min-h-[120px]">
                    {allItems.length === 0 ? (
                      <div className="text-center text-[11px] text-muted-foreground/60 py-6">
                        {emptyMessage}
                      </div>
                    ) : (
                      <>
                        {items.map((r) => (
                          <KanbanCard
                            key={r.id}
                            record={r}
                            parent={
                              showParent && r.parentContractId
                                ? parentMap?.get(r.parentContractId)
                                : null
                            }
                            onOpen={
                              onOpenRecord
                                ? () => onOpenRecord(r.id)
                                : undefined
                            }
                          />
                        ))}
                        {hasMore && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(col.id)}
                            className="w-full flex items-center justify-center gap-1 text-[11px] text-primary hover:underline py-1"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-3 h-3" /> Show less
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3 h-3" /> Show all (
                                {allItems.length})
                              </>
                            )}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
      </div>
    </div>
  );
}

function KanbanCard({
  record: r,
  parent,
  onOpen,
}: {
  record: SrfRecord;
  parent?: ParentContract | null;
  onOpen?: () => void;
}) {
  const card = (
    <div
      onClick={onOpen}
      className="bg-card border rounded-lg p-3 hover:shadow-md hover:border-primary/40 transition-all cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold text-xs text-primary truncate">
          {r.srfReference || r.quotationNo || `#${r.id}`}
        </span>
        {r.paymentStatus && (
          <Badge
            variant="outline"
            className={`text-[9px] px-1 py-0 shrink-0 ${PAYMENT_COLORS[r.paymentStatus] ?? PAYMENT_FALLBACK_COLOR}`}
          >
            {r.paymentStatus}
          </Badge>
        )}
      </div>
      {parent && (
        <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
          {parent.ctrNumber || parent.contractName || `#${parent.id}`}
        </p>
      )}
      <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
        {r.description || "No description"}
      </p>
      <div className="flex items-center justify-between mt-2 pt-2 border-t border-border/50">
        <span className="text-[10px] text-muted-foreground flex items-center gap-1">
          <FileText className="w-2.5 h-2.5" />
          {r.section || "—"}
        </span>
        <span className="text-[10px] font-medium tabular-nums">
          {r.invoiceAmount != null ? formatMYR(r.invoiceAmount) : "—"}
        </span>
      </div>
    </div>
  );
  return onOpen ? card : <Link href={`/contracts/${r.id}/edit`}>{card}</Link>;
}
