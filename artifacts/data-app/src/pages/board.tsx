import { useMemo, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { LayoutGrid, RefreshCw, CheckCircle2, FileText, SlidersHorizontal, ArrowUpDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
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
  quotationDate: string | null;
  poDate: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

type ParentContract = {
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

const COMPLETED_COL = 99;

type SortKey = "date-desc" | "date-asc" | "value-desc" | "value-asc";

function extractYear(s: string | null): string | null {
  if (!s) return null;
  const m = s.match(/(\d{4})/);
  return m ? m[1] : null;
}

function bestDate(r: SrfRecord): string | null {
  return r.quotationDate || r.poDate || r.createdAt || null;
}

export default function Board() {
  const { data, isLoading, refetch, isFetching } = useQuery<SrfRecord[]>({
    queryKey: ["srfs", "board"],
    queryFn: async () => {
      const r = await fetch("/api/contracts/srfs");
      if (!r.ok) throw new Error("Failed to load SRF records");
      return r.json();
    },
  });

  const { data: parents } = useQuery<ParentContract[]>({
    queryKey: ["contracts", "list"],
    queryFn: async () => {
      const r = await fetch("/api/contracts");
      if (!r.ok) throw new Error("Failed to load contracts");
      return r.json();
    },
  });

  const ALL = "__all__";
  const [selectedContract, setSelectedContract] = useState<string>(ALL);
  const [selectedYear, setSelectedYear] = useState<string>(ALL);
  const [sortKey, setSortKey] = useState<SortKey>("date-desc");

  const parentMap = useMemo(() => {
    const m = new Map<number, ParentContract>();
    (parents ?? []).forEach((p) => m.set(p.id, p));
    return m;
  }, [parents]);

  const contractOptions = useMemo(() => {
    const opts = new Map<number, string>();
    (data ?? []).forEach((r) => {
      if (!r.parentContractId) return;
      const p = parentMap.get(r.parentContractId);
      const label = p?.ctrNumber || p?.contractName || `#${r.parentContractId}`;
      opts.set(r.parentContractId, label);
    });
    return Array.from(opts.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data, parentMap]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>();
    (data ?? []).forEach((r) => {
      const y = extractYear(bestDate(r));
      if (y) years.add(y);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [data]);

  const clearFilters = useCallback(() => {
    setSelectedContract(ALL);
    setSelectedYear(ALL);
    setSortKey("date-desc");
  }, [ALL]);

  const filtered = useMemo(() => {
    let rows = data ?? [];
    if (selectedContract !== ALL) {
      rows = rows.filter((r) => r.parentContractId === Number(selectedContract));
    }
    if (selectedYear !== ALL) {
      rows = rows.filter((r) => {
        const y = extractYear(bestDate(r));
        return y === selectedYear;
      });
    }
    const sorted = [...rows];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "value-desc": return (b.invoiceAmount ?? b.quotationValue ?? 0) - (a.invoiceAmount ?? a.quotationValue ?? 0);
        case "value-asc": return (a.invoiceAmount ?? a.quotationValue ?? 0) - (b.invoiceAmount ?? b.quotationValue ?? 0);
        case "date-asc": {
          const da = bestDate(a) || "0";
          const db = bestDate(b) || "0";
          return da.localeCompare(db);
        }
        default: {
          const da = bestDate(a) || "0";
          const db = bestDate(b) || "0";
          return db.localeCompare(da);
        }
      }
    });
    return sorted;
  }, [data, selectedContract, selectedYear, sortKey]);

  const columns = [
    ...SRF_STAGES.filter((s) => !s.optional).map((s) => ({ id: s.id, name: s.name, short: s.short })),
    { id: COMPLETED_COL, name: "Completed", short: "Done" },
  ];

  const byColumn = useMemo(() => {
    const map = new Map<number, SrfRecord[]>();
    columns.forEach((c) => map.set(c.id, []));
    filtered.forEach((r) => {
      const col = isFullyComplete(r) ? COMPLETED_COL : detectCurrentStage(r);
      map.get(col)?.push(r);
    });
    return map;
  }, [filtered]);

  const hasFilters = selectedContract !== ALL || selectedYear !== ALL || sortKey !== "date-desc";

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <LayoutGrid className="w-4.5 h-4.5 text-primary" />
            </div>
            <h1 className="text-xl font-bold">Workflow Board</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Every SRF record placed on its current stage in the 9-step workflow.
          </p>
        </div>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => refetch()}>
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="bg-card border rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <SlidersHorizontal className="w-4 h-4 text-muted-foreground" />
          Filters & Sorting
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-[11px] text-primary hover:underline ml-2"
            >
              Clear all
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {/* Contract filter */}
          <div className="min-w-[220px] space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Contract</label>
            <Select value={selectedContract} onValueChange={setSelectedContract}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All contracts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">All contracts</SelectItem>
                {contractOptions.map(([id, label]) => (
                  <SelectItem key={id} value={String(id)} className="text-xs">{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Year filter */}
          <div className="min-w-[140px] space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Year</label>
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All years" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">All years</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={y} className="text-xs">{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Sort */}
          <div className="min-w-[180px] space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Sort</label>
            <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
              <SelectTrigger className="h-9 text-xs">
                <div className="flex items-center gap-1.5">
                  <ArrowUpDown className="w-3 h-3" />
                  <SelectValue />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date-desc" className="text-xs">Date: newest first</SelectItem>
                <SelectItem value="date-asc" className="text-xs">Date: oldest first</SelectItem>
                <SelectItem value="value-desc" className="text-xs">Value: highest first</SelectItem>
                <SelectItem value="value-asc" className="text-xs">Value: lowest first</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Total count badge */}
          <div className="ml-auto flex items-center h-9">
            <Badge variant="secondary" className="text-[11px]">
              {filtered.length} record{filtered.length !== 1 ? "s" : ""} shown
            </Badge>
          </div>
        </div>
      </div>

      {/* Kanban columns */}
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
                    items.map((r) => {
                      const parent = r.parentContractId ? parentMap.get(r.parentContractId) : null;
                      return (
                        <Link key={r.id} href={`/contracts/${r.id}/edit`}>
                          <div className="bg-card border rounded-lg p-3 hover:shadow-md hover:border-primary/40 transition-all cursor-pointer">
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-xs text-primary truncate">{r.srfReference || r.quotationNo || `#${r.id}`}</span>
                              {r.paymentStatus && (
                                <Badge variant="outline" className={`text-[9px] px-1 py-0 shrink-0 ${PAYMENT_COLORS[r.paymentStatus] ?? PAYMENT_COLORS.Pending}`}>
                                  {r.paymentStatus}
                                </Badge>
                              )}
                            </div>
                            {selectedContract === ALL && parent && (
                              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                                {parent.ctrNumber || parent.contractName || `#${r.parentContractId}`}
                              </p>
                            )}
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
                      );
                    })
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
