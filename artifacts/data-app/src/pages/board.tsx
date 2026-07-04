import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { LayoutGrid, RefreshCw, CheckCircle2, FileText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SRF_STAGES, detectCurrentStage, isFullyComplete } from "@/lib/srf-stages";
import { formatMYR } from "@/lib/format";

type SrfRecord = {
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
};

const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-emerald-100 text-emerald-800 border-emerald-200",
  Processing: "bg-blue-100 text-blue-800 border-blue-200",
  Payment: "bg-purple-100 text-purple-800 border-purple-200",
  Pending: "bg-amber-100 text-amber-800 border-amber-200",
};

const COMPLETED_COL = 99;

export default function Board() {
  const { data, isLoading, refetch, isFetching } = useQuery<SrfRecord[]>({
    queryKey: ["srfs", "board"],
    queryFn: async () => {
      const r = await fetch("/api/contracts/srfs");
      if (!r.ok) throw new Error("Failed to load SRF records");
      return r.json();
    },
  });

  const columns = [
    ...SRF_STAGES.map((s) => ({ id: s.id, name: s.name, short: s.short })),
    { id: COMPLETED_COL, name: "Completed", short: "Done" },
  ];

  const byColumn = new Map<number, SrfRecord[]>();
  columns.forEach((c) => byColumn.set(c.id, []));
  (data ?? []).forEach((r) => {
    const col = isFullyComplete(r) ? COMPLETED_COL : detectCurrentStage(r);
    byColumn.get(col)?.push(r);
  });

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <LayoutGrid className="w-4.5 h-4.5 text-primary" />
            </div>
            <h1 className="text-xl font-bold">Workflow Board</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Every SRF record placed on its current stage in the 8-step workflow.
          </p>
        </div>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => refetch()}>
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-72 shrink-0 space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ))}
        </div>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {columns.map((col) => {
            const items = byColumn.get(col.id) ?? [];
            const isDone = col.id === COMPLETED_COL;
            return (
              <div key={col.id} className="w-72 shrink-0 flex flex-col">
                <div className={`flex items-center justify-between px-3 py-2 rounded-t-lg border-b-2 ${isDone ? "bg-emerald-50 border-emerald-400" : "bg-muted/50 border-primary/40"}`}>
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isDone
                      ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      : <span className="w-4 h-4 rounded-full bg-primary/15 text-primary text-[9px] font-bold flex items-center justify-center shrink-0">{col.id}</span>}
                    <span className="text-xs font-semibold truncate">{col.name}</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] shrink-0">{items.length}</Badge>
                </div>
                <div className="flex-1 bg-muted/20 rounded-b-lg p-2 space-y-2 min-h-[120px]">
                  {items.length === 0 ? (
                    <div className="text-center text-[11px] text-muted-foreground/60 py-6">No records</div>
                  ) : (
                    items.map((r) => (
                      <Link key={r.id} href={`/contracts/${r.id}/edit`}>
                        <div className="bg-white border rounded-lg p-3 hover:shadow-md hover:border-primary/40 transition-all cursor-pointer">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-xs text-primary truncate">{r.quotationNo || `#${r.id}`}</span>
                            {r.paymentStatus && (
                              <Badge variant="outline" className={`text-[9px] px-1 py-0 shrink-0 ${PAYMENT_COLORS[r.paymentStatus] ?? PAYMENT_COLORS.Pending}`}>
                                {r.paymentStatus}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">{r.description || "No description"}</p>
                          <div className="flex items-center justify-between mt-2 pt-2 border-t">
                            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <FileText className="w-2.5 h-2.5" />
                              {r.section || "—"}
                            </span>
                            <span className="text-[10px] font-medium tabular-nums">{r.invoiceAmount != null ? formatMYR(r.invoiceAmount) : "—"}</span>
                          </div>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
