import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, MapPin, Clock, Plus, Search, X, LayoutDashboard, Table2, CalendarPlus, Loader2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { useAuth } from "@/components/auth-provider";
import { SpreadsheetImportDialog } from "@/components/spreadsheet-import-dialog";
import {
  canImportHse,
  SAFE_MANHOURS_IMPORT_COLUMNS,
} from "@/lib/hse-import-columns";
// The name→id resolver is generic; it happens to live beside the HRMS specs
// because that module needed it first.
import { makeLookup } from "@/lib/hrms-import-columns";
import { useToast } from "@/hooks/use-toast";
import {
  SectionHeader,
  ReportCard,
  ChartCard,
  DataTable,
  KpiRow,
  KpiTile,
  ReportTabsList,
  ReportTab,
} from "@/components/report-ui";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { useChartPalette, tooltipStyle, gridStyle, axisTick } from "@/lib/chart-palette";
import {
  listSafeManhoursContracts,
  listSafeManhoursEntries,
  listSafeManhoursProjects,
  createSafeManhoursProject,
  saveSafeManhoursProjectMeta,
  saveSafeManhours,
  isContractActive,
  WORKFORCE_TYPES,
  WORKFORCE_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type WorkforceType,
  type ProjectStatus,
  type SafeManhoursContract,
  type SafeManhoursProject,
} from "@/lib/safe-manhours-api";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * One line of the grid, whether it came from Contract Management or was added
 * here. Everything below this point works in these terms so the two kinds of
 * row need no special-casing beyond which key a save carries.
 */
type GridRow = {
  key: string; // "c<contractId>" | "p<projectId>"
  contractId: number | null;
  projectId: number | null;
  title: string;
  subtitle: string;
  /** Within its contract term, or HSE-added (which has no term). */
  active: boolean;
  contract: SafeManhoursContract | null;
  meta: SafeManhoursProject | null;
};

function monthInContractRange(c: SafeManhoursContract, year: number, month: number): boolean {
  const cellDate = new Date(year, month - 1, 1);
  if (c.contractStartDate && cellDate < new Date(new Date(c.contractStartDate).getFullYear(), new Date(c.contractStartDate).getMonth(), 1)) return false;
  if (c.contractEndDate && cellDate > new Date(new Date(c.contractEndDate).getFullYear(), new Date(c.contractEndDate).getMonth(), 1)) return false;
  return true;
}

/**
 * Key a whole year of manhours for one contract in one pass.
 *
 * The grid is built for keeping up month by month: one cell, one save, on
 * whatever year is on screen. Entering a backlog is the opposite shape of
 * problem — twelve months × three workforce types for a contract that finished
 * two years ago — and doing that through the grid means 36 separate blur-saves
 * on cells you have to scroll to find.
 *
 * This is the same data through the same upsert endpoint, laid out as the
 * thing being entered: a year, a contract, and a 12 × 3 block. Blank cells are
 * skipped rather than written as zero, so a partial year stays partial and
 * re-opening the dialog on a year that already has figures shows them for
 * correction instead of wiping them.
 */
function BacklogYearDialog({
  rows,
  entryMap,
  defaultYear,
  yearOptions,
  open,
  onOpenChange,
}: {
  rows: GridRow[];
  entryMap: Map<string, number>;
  defaultYear: number;
  yearOptions: number[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [year, setYear] = useState(defaultYear);
  const [rowKey, setRowKey] = useState<string>("");
  /** `${month}-${workforceType}` → typed text. */
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const row = rows.find((r) => r.key === rowKey) ?? null;

  /** Load whatever is already stored for this year, so edits are corrections. */
  function loadExisting(nextRowKey: string, nextYear: number) {
    const next: Record<string, string> = {};
    if (nextRowKey) {
      for (let m = 1; m <= 12; m++) {
        for (const w of WORKFORCE_TYPES) {
          const v = entryMap.get(`${nextRowKey}-${nextYear}-${m}-${w}`);
          if (v != null) next[`${m}-${w}`] = String(v);
        }
      }
    }
    setDraft(next);
  }

  const filled = Object.entries(draft).filter(([, v]) => v.trim() !== "");

  async function save() {
    if (!row) return;
    setSaving(true);
    let ok = 0;
    const failed: string[] = [];
    // Sequential rather than parallel: these all hit one upsert endpoint that
    // resolves a unique constraint per row, and firing 36 at once turns a
    // deterministic sequence of writes into a pile-up for no gain on a form
    // this size.
    for (const [key, raw] of filled) {
      const [monthStr, workforceType] = key.split("-");
      const manhours = Number(raw);
      if (!Number.isFinite(manhours) || manhours < 0) {
        failed.push(`${MONTH_LABELS[Number(monthStr) - 1]} ${WORKFORCE_LABELS[workforceType as WorkforceType]}`);
        continue;
      }
      try {
        await saveSafeManhours({
          contractId: row.contractId,
          projectId: row.projectId,
          year,
          month: Number(monthStr),
          workforceType: workforceType as WorkforceType,
          manhours,
        });
        ok++;
      } catch {
        failed.push(`${MONTH_LABELS[Number(monthStr) - 1]} ${WORKFORCE_LABELS[workforceType as WorkforceType]}`);
      }
    }
    setSaving(false);
    queryClient.invalidateQueries({ queryKey: ["safe-manhours-entries"] });
    if (failed.length === 0) {
      toast({
        title: `${ok} ${ok === 1 ? "figure" : "figures"} saved for ${year}`,
        description: row.title,
      });
      onOpenChange(false);
    } else {
      toast({
        title: `Saved ${ok}, failed ${failed.length}`,
        description: failed.join(", "),
        variant: "destructive",
      });
    }
  }

  const yearTotal = filled.reduce((t, [, v]) => t + (Number(v) || 0), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Key in a full year</DialogTitle>
          <DialogDescription className="text-xs">
            For entering a backlog. Figures already recorded for the year load
            in for correction; blank cells are left alone rather than saved as
            zero, so a partial year stays partial.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Year
            </span>
            <Select
              value={String(year)}
              onValueChange={(v) => {
                setYear(Number(v));
                loadExisting(rowKey, Number(v));
              }}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Contract
            </span>
            <Select
              value={rowKey}
              onValueChange={(v) => {
                setRowKey(v);
                loadExisting(v, year);
              }}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select the contract…" />
              </SelectTrigger>
              <SelectContent>
                {rows.map((r) => (
                  <SelectItem key={r.key} value={r.key}>
                    {r.title}
                    {r.subtitle ? ` — ${r.subtitle}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>

        {row ? (
          <div className="border rounded-lg overflow-x-auto">
            <table className="w-full text-xs border-collapse [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border">
              <thead>
                <tr className="bg-muted/50">
                  <th className="p-2 text-left font-semibold">Month</th>
                  {WORKFORCE_TYPES.map((w) => (
                    <th key={w} className="p-2 font-semibold">
                      {WORKFORCE_LABELS[w]}
                    </th>
                  ))}
                  <th className="p-2 font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {MONTH_LABELS.map((label, i) => {
                  const month = i + 1;
                  // The same term check the grid applies per cell: a month
                  // outside the contract's own dates is not enterable here
                  // either, or the two screens would disagree.
                  const inRange = row.contract
                    ? monthInContractRange(row.contract, year, month)
                    : true;
                  const monthTotal = WORKFORCE_TYPES.reduce(
                    (t, w) => t + (Number(draft[`${month}-${w}`]) || 0),
                    0,
                  );
                  return (
                    <tr key={month} className={inRange ? "" : "opacity-40"}>
                      <td className="p-2 font-medium whitespace-nowrap">{label}</td>
                      {WORKFORCE_TYPES.map((w) => (
                        <td key={w} className="p-1.5 text-center">
                          <Input
                            type="number"
                            min={0}
                            disabled={!inRange}
                            className="h-7 w-24 text-xs px-1.5 mx-auto"
                            value={draft[`${month}-${w}`] ?? ""}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                [`${month}-${w}`]: e.target.value,
                              }))
                            }
                          />
                        </td>
                      ))}
                      <td className="p-2 text-center tabular-nums font-medium">
                        {monthTotal ? monthTotal.toLocaleString() : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-muted/50">
                  <td className="p-2 font-semibold">Year total</td>
                  <td colSpan={WORKFORCE_TYPES.length} />
                  <td className="p-2 text-center font-bold tabular-nums">
                    {yearTotal.toLocaleString()}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-8 text-center">
            Pick a contract to key its figures in.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!row || filled.length === 0 || saving}
            onClick={save}
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Saving…
              </>
            ) : (
              `Save ${filled.length} ${filled.length === 1 ? "figure" : "figures"}`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditableCell({
  row,
  year,
  month,
  workforceType,
  value,
  editable,
}: {
  row: GridRow;
  year: number;
  month: number;
  workforceType: WorkforceType;
  value: number | null;
  editable: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [local, setLocal] = useState(value != null ? String(value) : "");

  // Re-sync when the server's figure changes underneath us. useState ignores a
  // changed initial value, so without this a cell keeps showing the number it
  // was first rendered with after any refetch.
  const [lastValue, setLastValue] = useState(value);
  if (lastValue !== value) {
    setLastValue(value);
    setLocal(value != null ? String(value) : "");
  }

  const save = useMutation({
    mutationFn: (manhours: number) =>
      saveSafeManhours({
        contractId: row.contractId,
        projectId: row.projectId,
        year,
        month,
        workforceType,
        manhours,
      }),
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

/** Inline text annotation (location, sub location, remark), saved on blur. */
function MetaTextCell({
  row,
  field,
  placeholder,
  className,
}: {
  row: GridRow;
  field: "location" | "subLocation" | "remark";
  placeholder: string;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const stored = row.meta?.[field] ?? "";
  const [local, setLocal] = useState(stored);
  const [lastStored, setLastStored] = useState(stored);
  if (lastStored !== stored) {
    setLastStored(stored);
    setLocal(stored);
  }

  const save = useMutation({
    mutationFn: (value: string) =>
      // The whole annotation row is sent, not just this field: the endpoint is
      // an upsert, and a partial payload would blank the siblings.
      saveSafeManhoursProjectMeta({
        contractId: row.contractId,
        projectId: row.projectId,
        location: row.meta?.location ?? null,
        subLocation: row.meta?.subLocation ?? null,
        remark: row.meta?.remark ?? null,
        [field]: value || null,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["safe-manhours-projects"] }),
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });

  return (
    <Input
      className={`h-7 text-xs px-1.5 ${className ?? ""}`}
      placeholder={placeholder}
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => {
        if (local !== stored) save.mutate(local);
      }}
    />
  );
}

const STATUS_BADGE: Record<ProjectStatus, string> = {
  ongoing: "bg-emerald-500/15 text-emerald-700",
  onhold: "bg-amber-500/15 text-amber-700",
  cancelled: "bg-red-500/15 text-red-700",
  completed: "bg-blue-500/15 text-blue-700",
};

/**
 * Project status. Editable only by an HSE super admin — everyone else sees the
 * value as a badge, mirroring the server check rather than offering a control
 * whose save would be refused.
 */
function StatusCell({ row, canEdit }: { row: GridRow; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const status = row.meta?.projectStatus ?? "ongoing";

  const save = useMutation({
    mutationFn: (projectStatus: ProjectStatus) =>
      saveSafeManhoursProjectMeta({
        contractId: row.contractId,
        projectId: row.projectId,
        location: row.meta?.location ?? null,
        subLocation: row.meta?.subLocation ?? null,
        remark: row.meta?.remark ?? null,
        projectStatus,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["safe-manhours-projects"] }),
    onError: (err: unknown) =>
      toast({ title: "Failed to update status", description: String(err), variant: "destructive" }),
  });

  if (!canEdit) {
    return (
      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE[status]}`}>
        {PROJECT_STATUS_LABELS[status]}
      </span>
    );
  }

  return (
    <Select value={status} onValueChange={(v) => save.mutate(v as ProjectStatus)}>
      <SelectTrigger className="h-7 w-[110px] text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PROJECT_STATUSES.map((s) => (
          <SelectItem key={s} value={s}>
            {PROJECT_STATUS_LABELS[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AddContractDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [subLocation, setSubLocation] = useState("");
  const [remark, setRemark] = useState("");

  const create = useMutation({
    mutationFn: () =>
      createSafeManhoursProject({
        name: name.trim(),
        location: location.trim() || null,
        subLocation: subLocation.trim() || null,
        remark: remark.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["safe-manhours-projects"] });
      onOpenChange(false);
      setName("");
      setLocation("");
      setSubLocation("");
      setRemark("");
      toast({ title: "Contract added" });
    },
    onError: (err: unknown) =>
      toast({ title: "Failed to add contract", description: String(err), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add contract</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <p className="text-xs text-muted-foreground">
            For work with no Contract Management record — HQ, shared facilities,
            ad-hoc jobs. Contracts that do have one already appear in the grid
            and don't need adding here.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="sm-name">Contract name</Label>
            <Input id="sm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HQ Office" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="sm-location">Location</Label>
              <Input id="sm-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. PCMSB Plant 1" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sm-sublocation">Sub location</Label>
              <Input id="sm-sublocation" value={subLocation} onChange={(e) => setSubLocation(e.target.value)} placeholder="e.g. Workshop" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sm-remark">Remark</Label>
            <Textarea id="sm-remark" rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => create.mutate()} disabled={!name.trim() || create.isPending}>
            Add contract
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The dashboard tab. It reads the same filtered rows and the same grid year
 * as the table, so switching tabs never changes which contracts are being
 * described — only how.
 *
 * Both charts use the first three slots of the validated categorical run
 * (teal / orange / blue), assigned to workforce type in fixed order and
 * never cycled. That run carries a documented contrast warning on a light
 * surface, which is why every chart here ships a legend and a table view.
 */
function SafeManhoursDashboard({
  rows,
  entryMap,
  year,
}: {
  rows: GridRow[];
  entryMap: Map<string, number>;
  year: number;
}) {
  const palette = useChartPalette();

  const byMonth = MONTH_LABELS.map((label, i) => {
    const month = i + 1;
    const cell: Record<string, number | string> = { label };
    for (const w of WORKFORCE_TYPES) {
      cell[w] = rows.reduce(
        (sum, r) => sum + (entryMap.get(`${r.key}-${year}-${month}-${w}`) ?? 0),
        0,
      );
    }
    return cell as { label: string } & Record<WorkforceType, number>;
  });

  const byContract = rows
    .map((r) => {
      const cell = { label: r.title } as { label: string; total: number } & Record<WorkforceType, number>;
      let total = 0;
      for (const w of WORKFORCE_TYPES) {
        const v = MONTH_LABELS.reduce(
          (sum, _, i) => sum + (entryMap.get(`${r.key}-${year}-${i + 1}-${w}`) ?? 0),
          0,
        );
        cell[w] = v;
        total += v;
      }
      cell.total = total;
      return cell;
    })
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);

  // Only the top ten are plotted; the table view behind the toggle carries
  // every contract, so nothing is silently dropped.
  const TOP = 10;
  const plotted = byContract.slice(0, TOP);

  const seriesBars = WORKFORCE_TYPES.map((w, i) => (
    <Bar
      key={w}
      dataKey={w}
      name={WORKFORCE_LABELS[w]}
      stackId="w"
      fill={palette[i]}
      stroke="hsl(var(--card))"
      strokeWidth={2}
      radius={i === WORKFORCE_TYPES.length - 1 ? [3, 3, 0, 0] : undefined}
    />
  ));

  return (
    <div className="space-y-4">
      <ChartCard
        title={`Manhours by month — ${year}`}
        height={260}
        table={
          <DataTable
            cols={["Month", ...WORKFORCE_TYPES.map((w) => WORKFORCE_LABELS[w]), "Total"]}
            rows={byMonth.map((m) => [
              m.label,
              ...WORKFORCE_TYPES.map((w) => m[w].toLocaleString()),
              WORKFORCE_TYPES.reduce((s, w) => s + m[w], 0).toLocaleString(),
            ])}
          />
        }
      >
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={byMonth} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...gridStyle} vertical={false} />
            <XAxis dataKey="label" tick={axisTick} />
            <YAxis tick={axisTick} width={54} />
            <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            {seriesBars}
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard
        title={`Manhours by contract — ${year}`}
        height={Math.max(200, plotted.length * 32 + 50)}
        aside={
          byContract.length > TOP ? (
            <p className="text-[10px] text-muted-foreground mb-2">
              Top {TOP} of {byContract.length} contracts with hours this year — the table view lists them all.
            </p>
          ) : undefined
        }
        table={
          <DataTable
            cols={["Contract", ...WORKFORCE_TYPES.map((w) => WORKFORCE_LABELS[w]), "Total"]}
            rows={byContract.map((c) => [
              c.label,
              ...WORKFORCE_TYPES.map((w) => c[w].toLocaleString()),
              c.total.toLocaleString(),
            ])}
            empty="No manhours recorded for this year."
          />
        }
      >
        <ResponsiveContainer width="100%" height={Math.max(200, plotted.length * 32 + 50)}>
          <BarChart data={plotted} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 4 }}>
            <CartesianGrid {...gridStyle} horizontal={false} />
            <XAxis type="number" tick={axisTick} />
            <YAxis type="category" dataKey="label" width={168} tick={axisTick} />
            <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            {WORKFORCE_TYPES.map((w, i) => (
              <Bar
                key={w}
                dataKey={w}
                name={WORKFORCE_LABELS[w]}
                stackId="w"
                fill={palette[i]}
                stroke="hsl(var(--card))"
                strokeWidth={2}
                barSize={14}
                radius={i === WORKFORCE_TYPES.length - 1 ? [0, 3, 3, 0] : undefined}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}

export default function SafeManhoursPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEditStatus = user?.role === "super_admin" || user?.role === "hse_super_admin";

  const [year, setYear] = useState(new Date().getFullYear());
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [rangeFrom, setRangeFrom] = useState({ year: new Date().getFullYear(), month: 1 });
  const [rangeTo, setRangeTo] = useState({ year: new Date().getFullYear(), month: new Date().getMonth() + 1 });
  const [addOpen, setAddOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("dashboard");

  const { data: contracts, isLoading: loadingContracts } = useQuery({ queryKey: ["safe-manhours-contracts"], queryFn: listSafeManhoursContracts });
  const { data: entries, isLoading: loadingEntries } = useQuery({ queryKey: ["safe-manhours-entries"], queryFn: listSafeManhoursEntries });
  const { data: projects } = useQuery({ queryKey: ["safe-manhours-projects"], queryFn: listSafeManhoursProjects });

  // Keyed by row + month + workforce type, so the three workforce rows of one
  // contract can't read each other's figures.
  const entryMap = useMemo(() => {
    const map = new Map<string, number>();
    entries?.forEach((e) => {
      const rowKey = e.projectId != null ? `p${e.projectId}` : `c${e.contractId}`;
      map.set(`${rowKey}-${e.year}-${e.month}-${e.workforceType}`, Number(e.manhours));
    });
    return map;
  }, [entries]);

  const allRows: GridRow[] = useMemo(() => {
    const metaByContract = new Map<number, SafeManhoursProject>();
    const standalone: SafeManhoursProject[] = [];
    (projects ?? []).forEach((p) => {
      if (p.contractId != null) metaByContract.set(p.contractId, p);
      else standalone.push(p);
    });

    const fromContracts: GridRow[] = (contracts ?? []).map((c) => ({
      key: `c${c.id}`,
      contractId: c.id,
      projectId: null,
      // Same label order Contract Management uses: the description names the
      // contract, the CTR number identifies it.
      title: c.description || c.ctrNumber || `Contract #${c.id}`,
      subtitle: [c.description ? c.ctrNumber : null, c.plant].filter(Boolean).join(" · ") || "—",
      active: isContractActive(c),
      contract: c,
      meta: metaByContract.get(c.id) ?? null,
    }));

    const fromProjects: GridRow[] = standalone.map((p) => ({
      key: `p${p.id}`,
      contractId: null,
      projectId: p.id,
      title: p.name || `Contract #${p.id}`,
      subtitle: "Added in HSE",
      // No Contract Management term to check against, so every month is open.
      active: true,
      contract: null,
      meta: p,
    }));

    return [...fromContracts, ...fromProjects].sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [contracts, projects]);

  // Contract search runs over everything that identifies a line — title,
  // CTR number/plant in the subtitle, and the location fields entered here —
  // so people can find a row by whichever of those they remember.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((r) =>
      [r.title, r.subtitle, r.meta?.location, r.meta?.subLocation, r.contract?.ctrNumber]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [allRows, search]);

  const monthTotals = useMemo(() => {
    return MONTH_LABELS.map((_, i) => {
      const month = i + 1;
      return rows.reduce(
        (sum, r) =>
          sum +
          WORKFORCE_TYPES.reduce(
            (s, w) => s + (entryMap.get(`${r.key}-${year}-${month}-${w}`) ?? 0),
            0,
          ),
        0,
      );
    });
  }, [rows, entryMap, year]);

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

  const activeRows = rows.filter((r) => r.active);
  const activeSites = new Set(
    activeRows.map((r) => r.meta?.location || r.contract?.plant).filter(Boolean),
  ).size;

  /**
   * Years the grid can be pointed at.
   *
   * Ten back and two forward, rather than the three back it used to offer —
   * backlogged manhours are exactly the case where the year you need is older
   * than the window, and a year that is not in this list simply cannot be
   * reached. Any year that already holds an entry is unioned in, so importing
   * or keying older data than this range makes its year appear rather than
   * hiding the rows that were just saved.
   */
  const mayImport = canImportHse(user?.role);

  /**
   * Resolves a contract name or CTR number to its position in `allRows`.
   *
   * Indexed rather than keyed by id because a grid row is one of two things —
   * a Contract Management contract or an HSE-added project — and the import
   * has to know which, so it can send `contractId` or `projectId` accordingly.
   * The index carries that; a bare id would not.
   */
  const contractLookup = useMemo(
    () =>
      makeLookup(
        allRows.map((r, i) => ({ ...r, id: i })),
        (r: GridRow & { id: number }) => [
          r.contract?.ctrNumber,
          r.title,
          r.meta?.name,
        ],
        "Contract",
      ),
    [allRows],
  );

  const yearOptions = useMemo(() => {
    const now = new Date().getFullYear();
    const span = Array.from({ length: 13 }, (_, i) => now - 10 + i);
    const withData = (entries ?? []).map((e) => e.year);
    return [...new Set([...span, ...withData, year])].sort((a, b) => b - a);
  }, [entries, year]);

  const COLUMN_COUNT = 5 + MONTH_LABELS.length + 2; // row info + months + total + remark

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
          Monthly manhours per contract, split by workforce type.
        </span>
        <div className="ml-auto">
          <Button onClick={() => setAddOpen(true)} className="gap-1.5">
            <Plus className="h-4 w-4" /> Add contract
          </Button>
        </div>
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
          value={activeRows.length}
          sub="Currently within their term"
          accent="blue"
          icon={<Building2 className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Active Sites"
          value={activeSites}
          sub="Distinct locations on active contracts"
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

        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            &nbsp;
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1.5"
              onClick={() => setBacklogOpen(true)}
            >
              <CalendarPlus className="w-3.5 h-3.5" /> Key in a year
            </Button>
            {mayImport && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="w-3.5 h-3.5" /> Import
              </Button>
            )}
          </div>
        </div>

        <label className="flex flex-col gap-1 flex-1 min-w-[220px]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Search contract
          </span>
          <span className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Contract, CTR number, plant or location…"
              className="h-8 pl-8 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                title="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </span>
        </label>

        {search && (
          <span className="text-xs text-muted-foreground pb-1.5">
            {rows.length} of {allRows.length} contracts
          </span>
        )}
      </div>

      {mayImport && (
        <SpreadsheetImportDialog
          title="Import Safe Manhours"
          description="One row per contract, month and workforce type. The contract is matched by its CTR number or name and must already be on the grid — a name that matches nothing is reported rather than creating a contract. Re-importing a corrected file overwrites those figures rather than doubling them."
          fileName="Safe_Manhours_Import_Template"
          columns={SAFE_MANHOURS_IMPORT_COLUMNS}
          createRow={(v) => {
            const idx = contractLookup(v.contract as string, { required: true })!;
            const target = allRows[idx];
            const year = Number(v.year);
            if (!Number.isInteger(year) || year < 1990 || year > 2100) {
              throw new Error(`"${v.year}" is not a usable year`);
            }
            const manhours = Number(v.manhours);
            if (!Number.isFinite(manhours) || manhours < 0) {
              throw new Error(`"${v.manhours}" is not a usable manhours figure`);
            }
            return saveSafeManhours({
              contractId: target.contractId,
              projectId: target.projectId,
              year,
              month: v.month as number,
              workforceType: v.workforceType as WorkforceType,
              manhours,
            });
          }}
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={() =>
            qc.invalidateQueries({ queryKey: ["safe-manhours-entries"] })
          }
        />
      )}

      <BacklogYearDialog
        rows={allRows}
        entryMap={entryMap}
        // Opens on the year before this one — the reason to reach for it is
        // almost always a year that has finished.
        defaultYear={new Date().getFullYear() - 1}
        yearOptions={yearOptions}
        open={backlogOpen}
        onOpenChange={setBacklogOpen}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <ReportTabsList>
          <ReportTab value="dashboard" icon={<LayoutDashboard className="w-3.5 h-3.5" />}>
            Dashboard
          </ReportTab>
          <ReportTab value="grid" icon={<Table2 className="w-3.5 h-3.5" />}>
            Manhour Grid
          </ReportTab>
        </ReportTabsList>

        <TabsContent value="dashboard" className="mt-4">
          <SafeManhoursDashboard rows={rows} entryMap={entryMap} year={year} />
        </TabsContent>

        <TabsContent value="grid" className="mt-4 space-y-4">

      <ReportCard
        title={`Monthly Grid — ${year}`}
        bodyClassName="overflow-x-auto -mx-4 px-4"
      >
        <table className="w-full text-sm border-collapse [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border">
          <thead>
            <tr className="font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <th className="text-left p-2 sticky left-0 z-10 bg-muted border-b-2 min-w-[200px]">Contract</th>
              <th className="text-left p-2 bg-muted border-b-2 min-w-[130px]">Location</th>
              <th className="text-left p-2 bg-muted border-b-2 min-w-[130px]">Sub Location</th>
              <th className="text-left p-2 bg-muted border-b-2 min-w-[120px]">Status</th>
              <th className="text-left p-2 bg-muted border-b-2 min-w-[90px]">Workforce</th>
              {MONTH_LABELS.map((m) => <th key={m} className="p-2 text-center min-w-[90px] bg-muted border-b-2">{m}</th>)}
              <th className="p-2 text-center min-w-[90px] bg-muted border-b-2">Total</th>
              <th className="text-left p-2 bg-muted border-b-2 min-w-[160px]">Remark</th>
            </tr>
          </thead>
          <tbody>
            {(loadingContracts || loadingEntries) && (
              <tr><td colSpan={COLUMN_COUNT} className="text-center text-muted-foreground py-8">Loading...</td></tr>
            )}
            {!loadingContracts && rows.length === 0 && (
              <tr>
                <td colSpan={COLUMN_COUNT} className="text-center text-muted-foreground py-8">
                  {search ? `No contract matches "${search}".` : "No contracts found."}
                </td>
              </tr>
            )}
            {rows.map((row) => {
              const status = row.meta?.projectStatus ?? "ongoing";
              // A cancelled contract takes no new hours. Completed ones stay
              // open — the work finishing is exactly when the last month's
              // figures get entered.
              /**
               * Whether this row accepts entry for the year on screen.
               *
               * Deliberately NOT `row.active`, which asks whether the contract
               * is live *today* — applied to a historical year it locked every
               * contract that has since finished, which is precisely the set
               * whose past hours need keying in. Whether a given month was
               * within the contract term is already decided per cell by
               * `monthInContractRange` below, so the only thing left to block
               * here is a cancelled contract.
               */
              const rowOpen = status !== "cancelled";

              return WORKFORCE_TYPES.map((workforce, wIndex) => {
                const rowTotal = MONTH_LABELS.reduce(
                  (sum, _, i) => sum + (entryMap.get(`${row.key}-${year}-${i + 1}-${workforce}`) ?? 0),
                  0,
                );

                return (
                  <tr
                    key={`${row.key}-${workforce}`}
                    className={`${wIndex === WORKFORCE_TYPES.length - 1 ? "border-b-2" : "border-b border-dashed"} ${!row.active ? "opacity-50" : ""}`}
                  >
                    {/* The row-level cells span all three workforce lines, so
                        one contract still reads as one entity. */}
                    {wIndex === 0 && (
                      <>
                        <td rowSpan={3} className="p-2 sticky left-0 bg-background align-top">
                          <p className="font-medium">{row.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {row.subtitle}
                            {!row.active && " · expired"}
                          </p>
                        </td>
                        <td rowSpan={3} className="p-1.5 align-top">
                          <MetaTextCell row={row} field="location" placeholder="Location" />
                        </td>
                        <td rowSpan={3} className="p-1.5 align-top">
                          <MetaTextCell row={row} field="subLocation" placeholder="Sub location" />
                        </td>
                        <td rowSpan={3} className="p-1.5 align-top">
                          <StatusCell row={row} canEdit={canEditStatus} />
                        </td>
                      </>
                    )}
                    <td className="p-2 text-xs text-muted-foreground whitespace-nowrap">
                      {WORKFORCE_LABELS[workforce]}
                    </td>
                    {MONTH_LABELS.map((_, i) => {
                      const month = i + 1;
                      const inRange = row.contract ? monthInContractRange(row.contract, year, month) : true;
                      return (
                        <td key={month} className="p-1.5 text-center">
                          <EditableCell
                            row={row}
                            year={year}
                            month={month}
                            workforceType={workforce}
                            value={entryMap.get(`${row.key}-${year}-${month}-${workforce}`) ?? null}
                            editable={rowOpen && inRange}
                          />
                        </td>
                      );
                    })}
                    <td className="p-2 text-center font-medium tabular-nums">{rowTotal.toLocaleString()}</td>
                    {wIndex === 0 && (
                      <td rowSpan={3} className="p-1.5 align-top">
                        <MetaTextCell row={row} field="remark" placeholder="Remark" />
                      </td>
                    )}
                  </tr>
                );
              });
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 bg-muted font-semibold tabular-nums">
              <td className="p-2 sticky left-0 bg-muted" colSpan={5}>Monthly total</td>
              {monthTotals.map((t, i) => <td key={i} className="p-2 text-center">{t.toLocaleString()}</td>)}
              <td className="p-2 text-center">{grandTotal.toLocaleString()}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </ReportCard>

      <p className="text-[10px] text-muted-foreground">
        Each contract carries three lines — Internal, Contract and Freelance —
        and each is entered and totalled separately. Cells outside a contract's
        term, every cell on an expired contract, and every cell on a cancelled
        one are read-only. Project status is editable by HSE super admins only;
        everyone else sees it as a badge.
      </p>
        </TabsContent>
      </Tabs>

      <AddContractDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}
