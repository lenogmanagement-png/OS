import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, MapPin, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  SectionHeader,
  ReportCard,
  KpiRow,
  KpiTile,
} from "@/components/report-ui";
import {
  listSafeManhoursContracts,
  listSafeManhoursEntries,
  saveSafeManhours,
  isContractActive,
  type SafeManhoursContract,
  type SafeManhoursEntry,
} from "@/lib/safe-manhours-api";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthInContractRange(c: SafeManhoursContract, year: number, month: number): boolean {
  const cellDate = new Date(year, month - 1, 1);
  if (c.contractStartDate && cellDate < new Date(new Date(c.contractStartDate).getFullYear(), new Date(c.contractStartDate).getMonth(), 1)) return false;
  if (c.contractEndDate && cellDate > new Date(new Date(c.contractEndDate).getFullYear(), new Date(c.contractEndDate).getMonth(), 1)) return false;
  return true;
}

function EditableCell({ contract, year, month, value, editable }: { contract: SafeManhoursContract; year: number; month: number; value: number | null; editable: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [local, setLocal] = useState(value != null ? String(value) : "");

  const save = useMutation({
    mutationFn: (manhours: number) => saveSafeManhours({ contractId: contract.id, year, month, manhours }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["safe-manhours-entries"] }),
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });

  if (!editable) {
    return <span className="text-xs text-muted-foreground">{value != null ? value.toLocaleString() : "—"}</span>;
  }

  return (
    <Input
      type="number"
      min={0}
      className="h-7 w-20 text-xs px-1.5"
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => {
        const n = Number(local);
        if (local !== "" && !Number.isNaN(n) && n !== value) save.mutate(n);
      }}
    />
  );
}

export default function SafeManhoursPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [rangeFrom, setRangeFrom] = useState({ year: new Date().getFullYear(), month: 1 });
  const [rangeTo, setRangeTo] = useState({ year: new Date().getFullYear(), month: new Date().getMonth() + 1 });

  const { data: contracts, isLoading: loadingContracts } = useQuery({ queryKey: ["safe-manhours-contracts"], queryFn: listSafeManhoursContracts });
  const { data: entries, isLoading: loadingEntries } = useQuery({ queryKey: ["safe-manhours-entries"], queryFn: listSafeManhoursEntries });

  const entryMap = useMemo(() => {
    const map = new Map<string, number>();
    entries?.forEach((e) => map.set(`${e.contractId}-${e.year}-${e.month}`, Number(e.manhours)));
    return map;
  }, [entries]);

  const sortedContracts = useMemo(() => {
    if (!contracts) return [];
    return [...contracts].sort((a, b) => {
      const aActive = isContractActive(a), bActive = isContractActive(b);
      if (aActive !== bActive) return aActive ? -1 : 1;
      return (a.ctrNumber ?? "").localeCompare(b.ctrNumber ?? "");
    });
  }, [contracts]);

  const monthTotals = useMemo(() => {
    return MONTH_LABELS.map((_, i) => {
      const month = i + 1;
      return sortedContracts.reduce((sum, c) => sum + (entryMap.get(`${c.id}-${year}-${month}`) ?? 0), 0);
    });
  }, [sortedContracts, entryMap, year]);

  const grandTotal = monthTotals.reduce((a, b) => a + b, 0);

  const rangeTotal = useMemo(() => {
    if (!entries) return 0;
    const fromKey = rangeFrom.year * 100 + rangeFrom.month;
    const toKey = rangeTo.year * 100 + rangeTo.month;
    return entries
      .filter((e) => {
        const key = e.year * 100 + e.month;
        return key >= fromKey && key <= toKey;
      })
      .reduce((sum, e) => sum + Number(e.manhours), 0);
  }, [entries, rangeFrom, rangeTo]);

  const activeContracts = contracts?.filter(isContractActive) ?? [];
  const activeSites = new Set(activeContracts.map((c) => c.plant).filter(Boolean)).size;

  const yearOptions = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 3 + i);

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <Activity className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          Safe Manhours
        </h1>
        <Badge variant="outline" className="text-[10px]">
          Editable
        </Badge>
        <span className="text-[11px] text-muted-foreground">
          Monthly manhours per contract, entered by HR admin.
        </span>
      </div>

      <SectionHeader>Manhour Entry</SectionHeader>

      <KpiRow cols={3}>
        <KpiTile
          label="Total Manhours"
          value={rangeTotal.toLocaleString()}
          sub="Across the selected range"
          accent="teal"
          icon={<Clock className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Active Contracts"
          value={activeContracts.length}
          sub="Currently within their term"
          accent="blue"
          icon={<Building2 className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Active Sites"
          value={activeSites}
          sub="Distinct plants on active contracts"
          accent="purple"
          icon={<MapPin className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <div className="flex flex-wrap items-end gap-3 bg-card border rounded-lg px-4 py-3 shadow-sm">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Total range
          </span>
          <div className="flex items-center gap-1">
            <Select value={String(rangeFrom.month)} onValueChange={(v) => setRangeFrom((r) => ({ ...r, month: Number(v) }))}>
              <SelectTrigger className="h-8 w-16 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>{MONTH_LABELS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="number" className="h-8 w-[72px] text-xs px-1.5" value={rangeFrom.year} onChange={(e) => setRangeFrom((r) => ({ ...r, year: Number(e.target.value) }))} />
            <span className="text-xs text-muted-foreground px-1">to</span>
            <Select value={String(rangeTo.month)} onValueChange={(v) => setRangeTo((r) => ({ ...r, month: Number(v) }))}>
              <SelectTrigger className="h-8 w-16 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>{MONTH_LABELS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="number" className="h-8 w-[72px] text-xs px-1.5" value={rangeTo.year} onChange={(e) => setRangeTo((r) => ({ ...r, year: Number(e.target.value) }))} />
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Grid year
          </span>
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{yearOptions.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
          </Select>
        </label>
      </div>

      <ReportCard
        title={`Monthly Grid — ${year}`}
        bodyClassName="overflow-x-auto -mx-4 px-4"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <th className="text-left p-2 sticky left-0 z-10 bg-muted border-b-2 min-w-[200px]">Contract</th>
              {MONTH_LABELS.map((m) => <th key={m} className="p-2 text-center min-w-[90px] bg-muted border-b-2">{m}</th>)}
              <th className="p-2 text-center min-w-[90px] bg-muted border-b-2">Total</th>
            </tr>
          </thead>
          <tbody>
            {(loadingContracts || loadingEntries) && (
              <tr><td colSpan={14} className="text-center text-muted-foreground py-8">Loading...</td></tr>
            )}
            {!loadingContracts && sortedContracts.length === 0 && (
              <tr><td colSpan={14} className="text-center text-muted-foreground py-8">No contracts found.</td></tr>
            )}
            {sortedContracts.map((c) => {
              const active = isContractActive(c);
              const rowTotal = MONTH_LABELS.reduce((sum, _, i) => sum + (entryMap.get(`${c.id}-${year}-${i + 1}`) ?? 0), 0);
              return (
                <tr key={c.id} className={`border-b ${!active ? "opacity-50" : ""}`}>
                  <td className="p-2 sticky left-0 bg-background">
                    {/* Same label order Contract Management uses: the
                        description names the contract, the CTR number
                        identifies it. */}
                    <p className="font-medium">{c.description || c.ctrNumber || `Contract #${c.id}`}</p>
                    <p className="text-xs text-muted-foreground">
                      {[c.description ? c.ctrNumber : null, c.plant].filter(Boolean).join(" · ") || "—"}
                      {!active && " · expired"}
                    </p>
                  </td>
                  {MONTH_LABELS.map((_, i) => {
                    const month = i + 1;
                    const inRange = monthInContractRange(c, year, month);
                    return (
                      <td key={month} className="p-1.5 text-center">
                        <EditableCell
                          contract={c}
                          year={year}
                          month={month}
                          value={entryMap.get(`${c.id}-${year}-${month}`) ?? null}
                          editable={active && inRange}
                        />
                      </td>
                    );
                  })}
                  <td className="p-2 text-center font-medium">{rowTotal.toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 bg-muted font-semibold tabular-nums">
              <td className="p-2 sticky left-0 bg-muted">Monthly total</td>
              {monthTotals.map((t, i) => <td key={i} className="p-2 text-center">{t.toLocaleString()}</td>)}
              <td className="p-2 text-center">{grandTotal.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
      </ReportCard>

      <p className="text-[10px] text-muted-foreground">
        Cells outside a contract's term, and every cell on an expired contract,
        are read-only — the grid will not accept manhours for a month the
        contract did not run.
      </p>
    </div>
  );
}
