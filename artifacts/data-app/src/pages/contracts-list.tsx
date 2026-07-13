import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Search,
  ArrowRight,
  Calendar,
  FileText,
  DollarSign,
  TrendingUp,
} from "lucide-react";

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "MYR " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });

type ParentContract = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  dateStart: string | null;
  dateEnd: string | null;
  quotationValue: number | null;
  poValue: number | null;
  invoiceAmount: number | null;
  totalCost: number | null;
  profit: number | null;
  margin: number | null;
  paymentStatus: string | null;
  srfSubmission: string | null;
  section: string | null;
};

function ParentCard({ c }: { c: ParentContract }) {
  const profitColor =
    c.profit != null && c.profit >= 0 ? "text-emerald-600" : "text-red-500";
  return (
    <Link href={`/contracts/${c.id}`}>
      <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-4 hover:shadow-lg hover:border-primary/30 transition-all cursor-pointer group">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-primary group-hover:underline">
                {c.ctrNumber || `ID ${c.id}`}
              </span>
              {c.section && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                  {c.section}
                </span>
              )}
            </div>
            <h3 className="text-sm font-semibold text-foreground mt-1 line-clamp-2 leading-snug">
              {c.description || "No description"}
            </h3>
          </div>
          <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-primary shrink-0 mt-1 transition-colors" />
        </div>

        {/* Date range */}
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Calendar className="w-3.5 h-3.5" />
          <span className="tabular-nums">{c.dateStart || "—"}</span>
          <span className="text-muted-foreground/50">→</span>
          <span className="tabular-nums">{c.dateEnd || "—"}</span>
        </div>

        {/* Financial summary */}
        <div className="grid grid-cols-4 gap-3 border-t border-border pt-3">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
              PO Value
            </p>
            <p className="text-sm font-bold tabular-nums">{MYR(c.poValue)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
              Invoiced
            </p>
            <p className="text-sm font-bold tabular-nums">
              {MYR(c.invoiceAmount)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
              Profit
            </p>
            <p className={`text-sm font-bold tabular-nums ${profitColor}`}>
              {MYR(c.profit)}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
              Margin
            </p>
            <p className={`text-sm font-bold tabular-nums ${profitColor}`}>
              {c.margin != null ? `${(c.margin * 100).toFixed(1)}%` : "—"}
            </p>
          </div>
        </div>

        {/* Footer row */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <FileText className="w-3.5 h-3.5" />
            <span>View SRF records</span>
          </div>
          <span className="text-[10px] text-muted-foreground/60 bg-muted px-2 py-0.5 rounded-full">
            {c.paymentStatus || "Pending"}
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function ContractsList() {
  const [search, setSearch] = useState("");

  const { data, isLoading, isError, error, refetch } = useQuery<
    ParentContract[]
  >({
    queryKey: ["contracts", "parents"],
    queryFn: async () => {
      const r = await fetch("/api/contracts");
      if (!r.ok) {
        let message = `Request failed (${r.status})`;
        try {
          const body = await r.json();
          if (body?.error) message = body.error;
        } catch {
          // response wasn't JSON — keep the generic status message
        }
        throw new Error(message);
      }
      return r.json();
    },
  });

  const rows = useMemo(() => {
    if (!data) return [];
    if (!search) return data;
    const q = search.toLowerCase();
    return data.filter(
      (c) =>
        (c.ctrNumber || "").toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q) ||
        (c.section || "").toLowerCase().includes(q),
    );
  }, [data, search]);

  return (
    <div className="p-6 space-y-5 max-w-[1800px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Contract Record</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {isLoading
              ? "Loading…"
              : `${rows.length} active contract${rows.length !== 1 ? "s" : ""}`}
          </p>
        </div>
        <Link href="/contracts/new">
          <Button size="sm" className="gap-1.5">
            <TrendingUp className="w-4 h-4" />
            New Contract
          </Button>
        </Link>
      </div>

      {/* Search */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[260px] max-w-[400px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            className="pl-8 h-9 text-sm"
            placeholder="Search contract number, name, or section…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Cards Grid */}
      {isError ? (
        <div className="text-center py-20 space-y-2">
          <p className="text-sm font-medium text-destructive">
            Couldn't load contracts
          </p>
          <p className="text-xs text-muted-foreground">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <button
            onClick={() => refetch()}
            className="text-xs underline text-primary mt-2"
          >
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[240px] rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-muted-foreground text-sm">No contracts found.</p>
          <Link
            href="/contracts/new"
            className="text-primary underline text-sm mt-2 inline-block"
          >
            Add a new contract
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {rows.map((c) => (
            <ParentCard key={c.id} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}
