import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, MapPin, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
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
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2"><Activity className="h-5 w-5" /> Safe Manhours</h1>
        <p className="text-muted-foreground">Monthly manhours per contract, entered by HR admin.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><Clock className="h-4 w-4" /> Total manhour</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-2xl font-semibold">{rangeTotal.toLocaleString()}</p>
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Select value={String(rangeFrom.month)} onValueChange={(v) => setRangeFrom((r) => ({ ...r, month: Number(v) }))}>
                <SelectTrigger className="h-7 w-16 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTH_LABELS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
              </Select>
              <Input type="number" className="h-7 w-16 text-xs px-1.5" value={rangeFrom.year} onChange={(e) => setRangeFrom((r) => ({ ...r, year: Number(e.target.value) }))} />
              <span>to</span>
              <Select value={String(rangeTo.month)} onValueChange={(v) => setRangeTo((r) => ({ ...r, month: Number(v) }))}>
                <SelectTrigger className="h-7 w-16 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTH_LABELS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
              </Select>
              <Input type="number" className="h-7 w-16 text-xs px-1.5" value={rangeTo.year} onChange={(e) => setRangeTo((r) => ({ ...r, year: Number(e.target.value) }))} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><Building2 className="h-4 w-4" /> Total active contract/project</CardTitle>
          </CardHeader>
          <CardContent><p className="text-2xl font-semibold">{activeContracts.length}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2"><MapPin className="h-4 w-4" /> Total active site/location</CardTitle>
          </CardHeader>
          <CardContent><p className="text-2xl font-semibold">{activeSites}</p></CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Grid year</span>
        <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
          <SelectContent>{yearOptions.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="text-left p-2 sticky left-0 bg-muted/40 min-w-[200px]">Contract</th>
              {MONTH_LABELS.map((m) => <th key={m} className="p-2 text-center min-w-[90px]">{m}</th>)}
              <th className="p-2 text-center min-w-[90px] font-semibold">Total</th>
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
                    <p className="font-medium">{c.ctrNumber || `Contract #${c.id}`}</p>
                    <p className="text-xs text-muted-foreground">{c.plant || "—"}{!active && " · expired"}</p>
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
            <tr className="border-t-2 bg-muted/40 font-semibold">
              <td className="p-2 sticky left-0 bg-muted/40">Monthly total</td>
              {monthTotals.map((t, i) => <td key={i} className="p-2 text-center">{t.toLocaleString()}</td>)}
              <td className="p-2 text-center">{grandTotal.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
