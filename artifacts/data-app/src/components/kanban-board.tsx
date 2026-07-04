import { useMemo, useState } from "react";
import { Link } from "wouter";
import { LayoutGrid, CheckCircle2, FileText, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { SRF_STAGES, detectCurrentStage, isFullyComplete } from "@/lib/srf-stages";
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

const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-primary/15 text-primary border-primary/30",
  Processing: "bg-accent/20 text-accent-foreground border-accent/30",
  Payment: "bg-secondary/20 text-secondary-foreground border-secondary/30",
  Pending: "bg-muted/40 text-muted-foreground border-border",
};

const CARD_LIMIT = 5;

export default function KanbanBoard({
  records,
  parentMap,
  showParent,
  isLoading,
  emptyMessage = "No SRF records in this stage.",
}: {
  records: SrfRecord[];
  parentMap?: Map<number, ParentContract>;
  showParent?: boolean;
  isLoading?: boolean;
  emptyMessage?: string;
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const byColumn = useMemo(() => {
    const map = new Map<number, SrfRecord[]>();
    SRF_STAGES.forEach((s) => map.set(s.id, []));
    records.forEach((r) => {
      const col = detectCurrentStage(r);
      map.get(col)?.push(r);
    });
    return map;
  }, [records]);

  const toggleExpand = (colId: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else next.add(colId);
      return next;
    });
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-4">
      {isLoading ? (
        Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="w-64 shrink-0 space-y-3">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ))
      ) : (
        SRF_STAGES.map((col) => {
          const allItems = byColumn.get(col.id) ?? [];
          const isExpanded = expanded.has(col.id);
          const items = isExpanded ? allItems : allItems.slice(0, CARD_LIMIT);
          const hasMore = allItems.length > CARD_LIMIT;

          return (
            <div key={col.id} className="w-64 shrink-0 flex flex-col">
              {/* Column header */}
              <div className="flex items-center justify-between px-3 py-2 rounded-t-lg border-b-2 bg-muted/50 border-primary/40">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-4 h-4 rounded-full bg-primary/15 text-primary text-[9px] font-bold flex items-center justify-center shrink-0">
                    {col.id}
                  </span>
                  <span className="text-xs font-semibold truncate">{col.short}</span>
                </div>
                <Badge variant="secondary" className="text-[10px] shrink-0">{allItems.length}</Badge>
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
                        parent={showParent && r.parentContractId ? parentMap?.get(r.parentContractId) : null}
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
                            <ChevronDown className="w-3 h-3" /> Show all ({allItems.length})
                          </>
                        )}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

function KanbanCard({
  record: r,
  parent,
}: {
  record: SrfRecord;
  parent?: ParentContract | null;
}) {
  return (
    <Link href={`/contracts/${r.id}/edit`}>
      <div className="bg-card border rounded-lg p-3 hover:shadow-md hover:border-primary/40 transition-all cursor-pointer">
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold text-xs text-primary truncate">
            {r.srfReference || r.quotationNo || `#${r.id}`}
          </span>
          {r.paymentStatus && (
            <Badge
              variant="outline"
              className={`text-[9px] px-1 py-0 shrink-0 ${PAYMENT_COLORS[r.paymentStatus] ?? PAYMENT_COLORS.Pending}`}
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
    </Link>
  );
}
