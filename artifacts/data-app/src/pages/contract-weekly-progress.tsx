import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  FileCheck2,
  Wallet,
  Receipt,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getWeeklyProgress,
  shiftWeeks,
  weekStartOf,
  type WeeklyProgressRow,
} from "@/lib/weekly-progress-api";

/**
 * Weekly Contract Progress Update.
 *
 * One week of the two things the weekly report is written from — SRFs closed,
 * and Service Confirmations submitted — with their money, per contract.
 *
 * The week runs Monday to Sunday and is picked, not assumed: the report is
 * usually written for the week that has just ended, so landing on the current
 * week and forcing a click backwards would be the wrong default half the time.
 * It still opens on this week; the arrows and the date box move it.
 */

const MYR = (n: number) =>
  "RM " + Math.round(n).toLocaleString("en-MY");

const ALL = "__all__";

const dayLabel = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** The four figures, as one card. */
function MetricCard({
  label,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: typeof CheckCircle2;
  tone: "emerald" | "blue" | "amber" | "violet";
}) {
  const tones = {
    emerald: "text-emerald-600 bg-emerald-500/10",
    blue: "text-blue-600 bg-blue-500/10",
    amber: "text-amber-600 bg-amber-500/10",
    violet: "text-violet-600 bg-violet-500/10",
  } as const;
  return (
    <div className="bg-card border border-border rounded-lg p-3.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
          {label}
        </p>
        <span className={`rounded-md p-1 ${tones[tone]}`}>
          <Icon className="w-3.5 h-3.5" />
        </span>
      </div>
      <p className="text-xl font-bold mt-1.5 tabular-nums">{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

/** One contract's week — the four figures, in card form. */
function ContractCard({ row }: { row: WeeklyProgressRow }) {
  const quiet =
    row.closureCount === 0 &&
    row.scCount === 0 &&
    row.closureAmount === 0 &&
    row.scAmount === 0;
  return (
    <div
      className={`bg-card border rounded-lg overflow-hidden ${
        quiet ? "opacity-70" : ""
      }`}
    >
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold truncate">
            {row.description || row.ctrNumber || `Contract #${row.contractId}`}
          </h3>
          <p className="text-[11px] text-muted-foreground truncate">
            {[row.ctrNumber, row.plant, row.client].filter(Boolean).join(" · ") ||
              "—"}
          </p>
        </div>
        <Link href={`/contracts/${row.contractId}`}>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-1.5 text-[11px] gap-1 text-muted-foreground hover:text-foreground shrink-0"
            title="Open the contract workspace"
          >
            Open <ExternalLink className="w-3 h-3" />
          </Button>
        </Link>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-border">
        <Figure
          label="SRF Closure"
          value={String(row.closureCount)}
          unit={row.closureCount === 1 ? "SRF" : "SRFs"}
        />
        <Figure label="Closure Amount" value={MYR(row.closureAmount)} />
        <Figure
          label="SC Count"
          value={String(row.scCount)}
          unit={row.scCount === 1 ? "SC" : "SCs"}
        />
        <Figure label="SC Amount" value={MYR(row.scAmount)} />
      </div>
    </div>
  );
}

function Figure({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="px-4 py-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className="text-lg font-bold mt-1 tabular-nums">
        {value}
        {unit && (
          <span className="text-[11px] font-medium text-muted-foreground ml-1">
            {unit}
          </span>
        )}
      </p>
    </div>
  );
}

export default function ContractWeeklyProgressPage() {
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [contract, setContract] = useState<string>(ALL);
  const [hideQuiet, setHideQuiet] = useState(false);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["contract-weekly-progress", weekStart],
    queryFn: () => getWeeklyProgress(weekStart),
    placeholderData: keepPreviousData,
  });

  const rows = data?.rows ?? [];

  /** The contract filter is applied here, so the totals follow it. */
  const shown = useMemo(() => {
    const picked =
      contract === ALL
        ? rows
        : rows.filter((r) => String(r.contractId) === contract);
    return hideQuiet
      ? picked.filter(
          (r) => r.closureCount > 0 || r.scCount > 0 || r.scAmount > 0,
        )
      : picked;
  }, [rows, contract, hideQuiet]);

  const totals = useMemo(
    () =>
      shown.reduce(
        (t, r) => ({
          closureCount: t.closureCount + r.closureCount,
          closureAmount: t.closureAmount + r.closureAmount,
          scCount: t.scCount + r.scCount,
          scAmount: t.scAmount + r.scAmount,
        }),
        { closureCount: 0, closureAmount: 0, scCount: 0, scAmount: 0 },
      ),
    [shown],
  );

  const thisWeek = weekStartOf(new Date());
  const isThisWeek = weekStart === thisWeek;

  return (
    <div className="p-6 space-y-4 max-w-[1500px] mx-auto">
      <div>
        <h1 className="text-xl font-bold">Weekly Contract Progress Update</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          SRF closures and Service Confirmations for one week, contract by
          contract.
        </p>
      </div>

      {/* ── Week and contract ────────────────────────────────────────── */}
      <div className="flex flex-wrap items-end gap-3 bg-card border rounded-lg px-4 py-3">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Week
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setWeekStart((w) => shiftWeeks(w, -1))}
              title="Previous week"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Input
              type="date"
              className="h-8 w-40 text-xs"
              value={weekStart}
              // Any day in the week selects that week — the server snaps
              // whatever it is given back to the Monday.
              onChange={(e) =>
                e.target.value &&
                setWeekStart(weekStartOf(new Date(e.target.value + "T00:00:00")))
              }
            />
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setWeekStart((w) => shiftWeeks(w, 1))}
              title="Next week"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
            {!isThisWeek && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setWeekStart(thisWeek)}
              >
                This week
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Contract
          </span>
          <Select value={contract} onValueChange={setContract}>
            <SelectTrigger className="h-8 w-64 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All contracts</SelectItem>
              {rows.map((r) => (
                <SelectItem key={r.contractId} value={String(r.contractId)}>
                  {r.ctrNumber || r.description || `Contract #${r.contractId}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="flex items-center gap-2 text-xs text-muted-foreground self-center pt-4">
          <input
            type="checkbox"
            className="h-3.5 w-3.5"
            checked={hideQuiet}
            onChange={(e) => setHideQuiet(e.target.checked)}
          />
          Hide contracts with no activity
        </label>

        <div className="ml-auto self-center flex items-center gap-2 text-xs text-muted-foreground">
          <CalendarRange className="w-3.5 h-3.5" />
          {data ? (
            <span>
              {dayLabel(data.weekStart)} — {dayLabel(data.weekEnd)}
            </span>
          ) : (
            <span>Loading…</span>
          )}
          {isFetching && !isLoading && <span>· refreshing</span>}
        </div>
      </div>

      {/* ── The week's totals ────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="SRF Closure Count"
          value={String(totals.closureCount)}
          sub={contract === ALL ? "All contracts" : "Selected contract"}
          icon={CheckCircle2}
          tone="emerald"
        />
        <MetricCard
          label="Total Closure Amount"
          value={MYR(totals.closureAmount)}
          sub="Invoiced value of those SRFs"
          icon={Wallet}
          tone="blue"
        />
        <MetricCard
          label="Total SC Count"
          value={String(totals.scCount)}
          sub="Service Confirmations submitted"
          icon={FileCheck2}
          tone="amber"
        />
        <MetricCard
          label="Total SC Amount"
          value={MYR(totals.scAmount)}
          sub="Invoiced value behind those SCs"
          icon={Receipt}
          tone="violet"
        />
      </div>

      {/* ── Per contract ─────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-card border rounded-lg p-10 text-center text-muted-foreground text-sm">
          <CalendarRange className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>No contract activity in this week.</p>
          <p className="text-xs mt-1">
            Use the arrows to look at another week.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => (
            <ContractCard key={r.contractId} row={r} />
          ))}
        </div>
      )}

      {/*
        Said on the page rather than only in the code, because the number
        depends on it: closure was not timestamped until this module needed it
        to be. Anything closed from now on is dated the moment its SRF
        Submission turned Complete; anything closed before that falls back to
        its Service Confirmation date, then its invoice date.
      */}
      <p className="text-[11px] text-muted-foreground">
        A closure is dated the moment its SRF Submission status became Complete.
        SRFs closed before this module existed have no such timestamp and are
        dated by their Service Confirmation, or failing that their invoice.
      </p>
    </div>
  );
}
