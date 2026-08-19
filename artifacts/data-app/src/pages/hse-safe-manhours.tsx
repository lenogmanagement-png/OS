import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, MapPin, Clock, Plus, Search, X, LayoutDashboard, Table2 } from "lucide-react";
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
  const canEditStatus = user?.role === "super_admin" || user?.role === "hse_super_admin";

  const [year, setYear] = useState(new Date().getFullYear());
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

  const yearOptions = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 3 + i);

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
              const rowOpen = row.active && status !== "cancelled";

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
