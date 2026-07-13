import { useMemo, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutGrid,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpDown,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import KanbanBoard, {
  type SrfRecord,
  type ParentContract,
} from "@/components/kanban-board";

function extractYear(s: string | null): string | null {
  if (!s) return null;
  const m = s.match(/(\d{4})/);
  return m ? m[1] : null;
}

function bestDate(r: SrfRecord): string | null {
  return r.quotationDate || r.poDate || r.createdAt || null;
}

type SortKey = "date-desc" | "date-asc" | "value-desc" | "value-asc";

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
      rows = rows.filter(
        (r) => r.parentContractId === Number(selectedContract),
      );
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
        case "value-desc":
          return (
            (b.invoiceAmount ?? b.quotationValue ?? 0) -
            (a.invoiceAmount ?? a.quotationValue ?? 0)
          );
        case "value-asc":
          return (
            (a.invoiceAmount ?? a.quotationValue ?? 0) -
            (b.invoiceAmount ?? b.quotationValue ?? 0)
          );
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

  const hasFilters =
    selectedContract !== ALL || selectedYear !== ALL || sortKey !== "date-desc";

  return (
    <div className="p-6 space-y-5 max-w-[1900px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <LayoutGrid className="w-4.5 h-4.5 text-primary" />
            </div>
            <h1 className="text-xl font-bold">SRF Kanban Board</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            All SRF records grouped by their current stage.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => refetch()}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`}
          />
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
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Contract
            </label>
            <Select
              value={selectedContract}
              onValueChange={setSelectedContract}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All contracts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">
                  All contracts
                </SelectItem>
                {contractOptions.map(([id, label]) => (
                  <SelectItem key={id} value={String(id)} className="text-xs">
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Year filter */}
          <div className="min-w-[140px] space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Year
            </label>
            <Select value={selectedYear} onValueChange={setSelectedYear}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All years" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-xs">
                  All years
                </SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={y} className="text-xs">
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Sort */}
          <div className="min-w-[180px] space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Sort
            </label>
            <Select
              value={sortKey}
              onValueChange={(v) => setSortKey(v as SortKey)}
            >
              <SelectTrigger className="h-9 text-xs">
                <div className="flex items-center gap-1.5">
                  <ArrowUpDown className="w-3 h-3" />
                  <SelectValue />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="date-desc" className="text-xs">
                  Date: newest first
                </SelectItem>
                <SelectItem value="date-asc" className="text-xs">
                  Date: oldest first
                </SelectItem>
                <SelectItem value="value-desc" className="text-xs">
                  Value: highest first
                </SelectItem>
                <SelectItem value="value-asc" className="text-xs">
                  Value: lowest first
                </SelectItem>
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

      {/* Kanban */}
      <KanbanBoard
        records={filtered}
        parentMap={parentMap}
        showParent
        isLoading={isLoading}
      />
    </div>
  );
}
