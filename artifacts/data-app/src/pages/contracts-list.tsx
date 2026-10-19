import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/components/auth-provider";
import { usePresentationMode } from "@/components/presentation-mode";
import { isContractSuperAdmin } from "@/lib/auth-api";
import {
  Search,
  ArrowRight,
  Eye,
  Calendar,
  FileText,
  Filter,
  TrendingUp,
  LayoutGrid,
  List as ListIcon,
} from "lucide-react";
import {
  contractLifecycleStatus,
  CONTRACT_STATUS_COLORS,
} from "@/lib/contract-status";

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
  srfReference: string | null;
  description: string | null;
  contractStartDate: string | null;
  contractEndDate: string | null;
  quotationValue: number | null;
  poValue: number | null;
  invoiceAmount: number | null;
  // Invoiced amount of the SRFs whose payment has been received; only
  // parents with children get it, hence optional.
  paidAmount?: number;
  totalCost: number | null;
  profit: number | null;
  margin: number | null;
  paymentStatus: string | null;
  srfSubmission: string | null;
  section: string | null;
  allSrfsClosed?: boolean;
  // SRF counts rolled up from the contract's children by GET /api/contracts.
  // Cancelled SRFs are excluded from all of them, same rule as the money
  // totals above. Absent (not zero) on the flat, no-hierarchy data shape,
  // which is why the strip that renders them is hidden rather than zeroed.
  srfReceived?: number;
  srfClosed?: number;
  srfPaid?: number;
  srfYetToStart?: number;
  srfOngoing?: number;
  srfPendingToClose?: number;
  srfPendingToSc?: number;
};

// One SRF count on a contract card. Zero renders muted so a card with
// nothing outstanding reads as settled at a glance instead of shouting
// colours at someone. Seven of these share rows of four (each box a quarter
// of the row less the three gap-2 gutters), with the short second row
// centred under the first. A long label wraps to a second line;
// justify-between keeps every number in a row on the same baseline.
function SrfCount({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="flex flex-col items-center justify-between gap-0.5 rounded-md border border-border px-2 py-1.5 text-center w-[calc((100%-1.5rem)/4)]">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold leading-tight">
        {label}
      </p>
      <p
        className={`text-sm font-bold tabular-nums ${value > 0 ? tone : "text-muted-foreground/50"}`}
      >
        {value}
      </p>
    </div>
  );
}

// Splits into alternating text/number chunks so "C24-7" sorts before
// "C24-12" — a plain string compare would put "C24-12" first since "1" < "7".
function naturalCompare(a: string, b: string): number {
  const chunk = (s: string) => s.match(/\d+|\D+/g) ?? [];
  const ca = chunk(a);
  const cb = chunk(b);
  const len = Math.max(ca.length, cb.length);
  for (let i = 0; i < len; i++) {
    const x = ca[i] ?? "";
    const y = cb[i] ?? "";
    if (x === y) continue;
    const nx = Number(x);
    const ny = Number(y);
    if (!isNaN(nx) && !isNaN(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}

function ParentCard({ c }: { c: ParentContract }) {
  const { presenting } = usePresentationMode();
  const profitColor =
    c.profit != null && c.profit >= 0 ? "text-emerald-600" : "text-red-500";
  const lifecycle = contractLifecycleStatus(c, c.allSrfsClosed ?? null);
  const hasSrfCounts =
    c.srfReceived != null ||
    c.srfOngoing != null ||
    c.srfPendingToClose != null ||
    c.srfPendingToSc != null;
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
              <span
                className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${CONTRACT_STATUS_COLORS[lifecycle]}`}
              >
                {lifecycle}
              </span>
              {c.srfReference && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                  {c.srfReference}
                </span>
              )}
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
          <span className="tabular-nums">{c.contractStartDate || "—"}</span>
          <span className="text-muted-foreground/50">→</span>
          <span className="tabular-nums">{c.contractEndDate || "—"}</span>
        </div>

        {/* Financial summary */}
        <div
          className={`grid ${presenting ? "grid-cols-3" : "grid-cols-4"} gap-3 border-t border-border pt-3`}
        >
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
              Total Paid
            </p>
            <p className="text-sm font-bold tabular-nums">
              {MYR(c.paidAmount)}
            </p>
          </div>
          {!presenting && (
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                Profit
              </p>
              <p className={`text-sm font-bold tabular-nums ${profitColor}`}>
                {MYR(c.profit)}
              </p>
            </div>
          )}
        </div>

        {/* SRF breakdown, in the order an SRF moves through its life:
            received → yet to start / ongoing → pending close / closed →
            pending to SC → paid. Received is every non-cancelled SRF.
            Ongoing includes only open SRFs within their job date window.
            Yet to Start is open with a future start; Pending Close is job
            completed but still open. Pending to SC is a subset of Closed,
            and Paid is independent of Closed. These do not sum to Received. */}
        {hasSrfCounts && (
          <div className="flex flex-wrap justify-center gap-2 border-t border-border pt-3">
            <SrfCount
              label="Total Received"
              value={c.srfReceived ?? 0}
              tone="text-foreground"
            />
            <SrfCount
              label="Yet to Start"
              value={c.srfYetToStart ?? 0}
              tone="text-sky-600"
            />
            <SrfCount
              label="SRF Ongoing"
              value={c.srfOngoing ?? 0}
              tone="text-emerald-600"
            />
            <SrfCount
              label="Pending Close"
              value={c.srfPendingToClose ?? 0}
              tone="text-amber-600"
            />
            <SrfCount
              label="Total Closed"
              value={c.srfClosed ?? 0}
              tone="text-blue-600"
            />
            <SrfCount
              label="Pending to SC"
              value={c.srfPendingToSc ?? 0}
              tone="text-orange-600"
            />
            <SrfCount
              label="Total Paid"
              value={c.srfPaid ?? 0}
              tone="text-violet-600"
            />
          </div>
        )}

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

function ParentListRow({ c }: { c: ParentContract }) {
  const { presenting } = usePresentationMode();
  const profitColor =
    c.profit != null && c.profit >= 0 ? "text-emerald-600" : "text-red-500";
  const lifecycle = contractLifecycleStatus(c, c.allSrfsClosed ?? null);
  return (
    <Link href={`/contracts/${c.id}`}>
      <div className="flex items-center gap-4 px-4 py-3 border-b border-border last:border-0 hover:bg-muted/30 transition-colors cursor-pointer group">
        <div className="w-32 shrink-0">
          <p className="text-sm font-bold text-primary group-hover:underline truncate">
            {c.ctrNumber || `ID ${c.id}`}
          </p>
          {c.srfReference && (
            <p className="text-[11px] text-muted-foreground truncate">
              {c.srfReference}
            </p>
          )}
        </div>
        <span
          className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0 ${CONTRACT_STATUS_COLORS[lifecycle]}`}
        >
          {lifecycle}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">
            {c.description || "No description"}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {c.contractStartDate || "—"} → {c.contractEndDate || "—"}
          </p>
        </div>
        {c.section && (
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium shrink-0">
            {c.section}
          </span>
        )}
        <div className="w-24 text-right shrink-0">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
            PO Value
          </p>
          <p className="text-sm font-bold tabular-nums">{MYR(c.poValue)}</p>
        </div>
        <div className="w-24 text-right shrink-0">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
            Invoiced
          </p>
          <p className="text-sm font-bold tabular-nums">
            {MYR(c.invoiceAmount)}
          </p>
        </div>
        {!presenting && (
          <div className="w-20 text-right shrink-0">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
              Margin
            </p>
            <p className={`text-sm font-bold tabular-nums ${profitColor}`}>
              {c.margin != null ? `${(c.margin * 100).toFixed(1)}%` : "—"}
            </p>
          </div>
        )}
        <span className="text-[10px] text-muted-foreground/60 bg-muted px-2 py-0.5 rounded-full shrink-0 w-24 text-center">
          {c.paymentStatus || "Pending"}
        </span>
        <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0" />
      </div>
    </Link>
  );
}

export default function ContractsList() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);
  const [view, setView] = useState<"card" | "list">("card");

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
    const contracts = activeOnly
      ? data.filter(
          (c) =>
            contractLifecycleStatus(c, c.allSrfsClosed ?? null) === "Ongoing",
        )
      : data;
    const filtered = !search
      ? contracts
      : contracts.filter(
          (c) =>
            (c.ctrNumber || "").toLowerCase().includes(search.toLowerCase()) ||
            (c.srfReference || "")
              .toLowerCase()
              .includes(search.toLowerCase()) ||
            (c.description || "")
              .toLowerCase()
              .includes(search.toLowerCase()) ||
            (c.section || "").toLowerCase().includes(search.toLowerCase()),
        );
    return [...filtered].sort((a, b) =>
      naturalCompare(a.srfReference || "", b.srfReference || ""),
    );
  }, [data, search, activeOnly]);

  // Group by the year of Contract Start Date — most recent year first, with
  // anything missing a start date collected into its own "No Year" section
  // at the very end, kept separate rather than sorted in numerically.
  const yearGroups = useMemo(() => {
    const groups = new Map<string, ParentContract[]>();
    for (const c of rows) {
      const year = c.contractStartDate
        ? String(new Date(c.contractStartDate).getFullYear())
        : null;
      const key = year && !isNaN(Number(year)) ? year : "No Year";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(c);
    }
    const withYear = Array.from(groups.entries())
      .filter(([k]) => k !== "No Year")
      .sort(([a], [b]) => Number(b) - Number(a));
    const noYear = groups.get("No Year");
    return noYear
      ? [...withYear, ["No Year", noYear] as [string, ParentContract[]]]
      : withYear;
  }, [rows]);

  return (
    <div className="p-6 space-y-5 max-w-[1800px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Contract Record</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {isLoading
              ? "Loading…"
              : `${rows.length}${activeOnly ? " active" : ""} contract${rows.length !== 1 ? "s" : ""}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Super admin only, and deliberately not a per-card action: it
              reads every contract at once, and it does it without taking the
              editing lock that opening a contract normally takes. */}
          {isContractSuperAdmin(user) && (
            <Link href="/contracts/audit">
              <Button size="sm" variant="outline" className="gap-1.5">
                <Eye className="w-4 h-4" />
                View All Contract Data
              </Button>
            </Link>
          )}
          <Button
            size="sm"
            variant={activeOnly ? "default" : "outline"}
            className="gap-1.5"
            aria-pressed={activeOnly}
            title="Show only contracts with Ongoing status"
            onClick={() => setActiveOnly((value) => !value)}
          >
            <Filter className="w-3.5 h-3.5" />
            Active contracts only
          </Button>
          <Link href="/contracts/new">
            <Button size="sm" className="gap-1.5">
              <TrendingUp className="w-4 h-4" />
              New Contract
            </Button>
          </Link>
        </div>
      </div>

      {/* Search */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="relative flex-1 min-w-[260px] max-w-[400px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            className="pl-8 h-9 text-sm"
            placeholder="Search contract number, name, or section…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-1 border border-border rounded-lg p-0.5">
          <button
            onClick={() => setView("card")}
            className={`p-1.5 rounded-md transition-colors ${view === "card" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            title="Card view"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setView("list")}
            className={`p-1.5 rounded-md transition-colors ${view === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
            title="List view"
          >
            <ListIcon className="w-4 h-4" />
          </button>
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
      ) : view === "card" ? (
        <div className="space-y-8">
          {yearGroups.map(([year, group]) => (
            <div key={year}>
              <div className="flex items-center gap-2 mb-3">
                <h2 className="text-sm font-bold text-foreground">{year}</h2>
                <span className="text-xs text-muted-foreground">
                  {group.length} contract{group.length !== 1 ? "s" : ""}
                </span>
                <div className="flex-1 h-px bg-border" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {group.map((c) => (
                  <ParentCard key={c.id} c={c} />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {yearGroups.map(([year, group]) => (
            <div key={year}>
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-sm font-bold text-foreground">{year}</h2>
                <span className="text-xs text-muted-foreground">
                  {group.length} contract{group.length !== 1 ? "s" : ""}
                </span>
                <div className="flex-1 h-px bg-border" />
              </div>
              <div className="bg-card border border-border rounded-xl overflow-hidden">
                {group.map((c) => (
                  <ParentListRow key={c.id} c={c} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
