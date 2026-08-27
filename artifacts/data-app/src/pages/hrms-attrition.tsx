import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  UserMinus,
  Search,
  Upload,
  Undo2,
  Pencil,
  TrendingDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import { useCanWrite } from "@/components/module-scope";
import { SpreadsheetImportDialog } from "@/components/spreadsheet-import-dialog";
import {
  canImportHrms,
  makeLookup,
  EXIT_IMPORT_COLUMNS,
} from "@/lib/hrms-import-columns";
import {
  getAttrition,
  listEmployees,
  exitEmployee,
  reinstateEmployee,
  formatTenure,
  type ExitedEmployee,
} from "@/lib/hrms-api";

function Tile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="bg-card border rounded-lg p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className={`text-xl font-bold mt-0.5 tabular-nums ${tone ?? ""}`}>
        {value}
      </p>
      {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

/**
 * Resignations and exits.
 *
 * Its own screen rather than a filter on the directory because it answers a
 * different question. The directory is "who works here" and deliberately hides
 * anyone who has left; this is "who left, when, from where, and how long did
 * they stay" — and the people on it are, by definition, the ones the directory
 * is built to exclude.
 *
 * Nobody is deleted to get here. An exit is a date on the employee record, so
 * every row below is still a full employee with their history, training and
 * certificates intact — which is what makes headcount-at-a-past-date and
 * tenure answerable at all.
 */
export default function HrmsAttritionPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const canWrite = useCanWrite();
  const mayImport = canImportHrms(user?.role) && canWrite;

  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("__all__");
  const [deptFilter, setDeptFilter] = useState("__all__");
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<ExitedEmployee | null>(null);
  const [draft, setDraft] = useState({ exitDate: "", exitReason: "" });

  // The error is kept and shown: this page is served by an endpoint added
  // after the API bundle currently running may have been built, and silent
  // zeros would read as "nobody has ever left" rather than "not reachable".
  const { data, isLoading, error } = useQuery({
    queryKey: ["hrms-attrition"],
    queryFn: getAttrition,
  });

  // Everyone, exited included — the import records an exit against people who
  // are still active, so the active list is the one it has to match against.
  const { data: allEmployees } = useQuery({
    queryKey: ["hrms-employees-all"],
    queryFn: () => listEmployees(true),
    enabled: importOpen,
  });

  const employeeLookup = useMemo(
    () =>
      makeLookup(
        allEmployees,
        (e) => [e.empCode, e.nric, e.fullName],
        "Employee",
      ),
    [allEmployees],
  );

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["hrms-attrition"] });
    qc.invalidateQueries({ queryKey: ["hrms-employees"] });
    qc.invalidateQueries({ queryKey: ["hrms-dashboard"] });
  };

  const saveExit = useMutation({
    mutationFn: () =>
      exitEmployee(editing!.id, draft.exitDate, draft.exitReason || undefined),
    onSuccess: () => {
      setEditing(null);
      refresh();
      toast({ title: "Exit updated" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const reinstate = useMutation({
    mutationFn: (id: number) => reinstateEmployee(id),
    onSuccess: () => {
      refresh();
      toast({
        title: "Exit cleared",
        description:
          "They are back in the active directory. The employment period that closed on the exit stays closed — a return is a new period.",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not reinstate", description: e.message, variant: "destructive" }),
  });

  const years = useMemo(
    () => (data?.byYear ?? []).map((r) => String(r.year)).reverse(),
    [data],
  );

  const rows = useMemo(() => {
    let list = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.fullName.toLowerCase().includes(q) ||
          r.empCode.toLowerCase().includes(q) ||
          (r.position ?? "").toLowerCase().includes(q) ||
          (r.exitReason ?? "").toLowerCase().includes(q),
      );
    }
    if (yearFilter !== "__all__")
      list = list.filter((r) => (r.exitDate ?? "").startsWith(yearFilter));
    if (deptFilter !== "__all__")
      list = list.filter((r) => (r.departmentName ?? "Unassigned") === deptFilter);
    return list;
  }, [data, search, yearFilter, deptFilter]);

  const s = data?.summary;

  return (
    <div className="p-4 space-y-4 max-w-[1700px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <UserMinus className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-semibold">Resigned &amp; Attrition</h1>
          <Badge variant="outline" className="text-[10px]">
            HRMS
          </Badge>
        </div>
        {mayImport && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="w-4 h-4" /> Import Exits
          </Button>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
          <TrendingDown className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-destructive">
              The attrition report could not be loaded
            </p>
            <p className="text-destructive/80 mt-0.5">
              {error.message} — the figures below are not real until this
              succeeds. If this says the endpoint was not found, the API server
              is running a build from before this screen existed and needs
              restarting.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="Total Exits" value={s?.totalExits ?? 0} />
        <Tile
          label="Exits, Last 12 Months"
          value={s?.exitsLast12Months ?? 0}
          tone="text-rose-600"
        />
        <Tile
          label="Attrition Rate"
          value={s?.attritionRate != null ? `${s.attritionRate}%` : "—"}
          sub="Last 12 months over current headcount"
          tone="text-amber-600"
        />
        <Tile
          label="Average Tenure"
          value={formatTenure(
            s?.avgTenureMonths != null ? Math.round(s.avgTenureMonths) : null,
          )}
          sub="At the point of leaving"
        />
        <Tile label="Active Headcount" value={s?.activeHeadcount ?? 0} />
      </div>

      {/* Two small breakdowns rather than charts — with a handful of exits a
          year, a bar chart of them is a table with extra steps. */}
      {(data?.byReason?.length ?? 0) > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-card border rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              By Reason
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(data?.byReason ?? []).map((r) => (
                <Badge key={r.name} variant="outline" className="text-[10px]">
                  {r.name} · {r.value}
                </Badge>
              ))}
            </div>
          </div>
          <div className="bg-card border rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">
              By Department
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(data?.byDepartment ?? []).map((r) => (
                <Badge key={r.name} variant="outline" className="text-[10px]">
                  {r.name} · {r.value}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap items-center">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, code, position, reason…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9 w-72"
          />
        </div>
        <Select value={yearFilter} onValueChange={setYearFilter}>
          <SelectTrigger className="h-9 w-36">
            <SelectValue placeholder="All years" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All years</SelectItem>
            {years.map((y) => (
              <SelectItem key={y} value={y}>
                {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={deptFilter} onValueChange={setDeptFilter}>
          <SelectTrigger className="h-9 w-52">
            <SelectValue placeholder="All departments" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All departments</SelectItem>
            {(data?.byDepartment ?? []).map((d) => (
              <SelectItem key={d.name} value={d.name}>
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground ml-auto">
          {rows.length} of {data?.rows?.length ?? 0}
        </span>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Code</TableHead>
              <TableHead className="text-xs">Name</TableHead>
              <TableHead className="text-xs">Department</TableHead>
              <TableHead className="text-xs">Sub-Department</TableHead>
              <TableHead className="text-xs">Position</TableHead>
              <TableHead className="text-xs">Type</TableHead>
              <TableHead className="text-xs">Joined</TableHead>
              <TableHead className="text-xs">Exited</TableHead>
              <TableHead className="text-xs">Tenure</TableHead>
              <TableHead className="text-xs">Reason</TableHead>
              <TableHead className="text-xs w-20"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-xs py-8 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-xs py-8 text-muted-foreground">
                  {(data?.rows?.length ?? 0) === 0
                    ? "Nobody has left yet. Recording an exit from the Employee Directory adds them here."
                    : "No exits match these filters."}
                </TableCell>
              </TableRow>
            )}
            {rows.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs font-mono">{e.empCode}</TableCell>
                <TableCell className="text-xs font-medium">{e.fullName}</TableCell>
                <TableCell className="text-xs">{e.departmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.subDepartmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.position ?? "—"}</TableCell>
                <TableCell className="text-xs">
                  <Badge variant="outline" className="text-[10px]">
                    {e.employmentType}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">{e.joinDate ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.exitDate ?? "—"}</TableCell>
                <TableCell className="text-xs tabular-nums">
                  {formatTenure(e.tenureMonths)}
                </TableCell>
                <TableCell className="text-xs max-w-[220px] truncate" title={e.exitReason ?? ""}>
                  {e.exitReason ?? (
                    <span className="text-muted-foreground">Not recorded</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <button
                      onClick={() => {
                        setEditing(e);
                        setDraft({
                          exitDate: e.exitDate ?? "",
                          exitReason: e.exitReason ?? "",
                        });
                      }}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Edit exit date and reason"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        if (
                          confirm(
                            `Clear the exit for ${e.fullName}? They return to the active directory and to headcount.`,
                          )
                        )
                          reinstate.mutate(e.id);
                      }}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Clear the exit — they did not leave, or they came back"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
        <TrendingDown className="w-3 h-3 shrink-0 mt-0.5" />
        Tenure runs from the join date, which is continuous service — an intern
        who converted to FTE has one tenure spanning both, because that is what
        a long-service calculation asks for. The split is in their employment
        history.
      </p>

      <Dialog open={editing != null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Exit — {editing?.fullName}</DialogTitle>
            <DialogDescription className="text-xs">
              The exit date is what removes them from headcount, and every
              historical chart reads it, so correcting it here moves those too.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Exit Date</Label>
              <Input
                type="date"
                className="h-9"
                value={draft.exitDate}
                onChange={(e) => setDraft({ ...draft, exitDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Reason</Label>
              <Input
                className="h-9"
                placeholder="Resignation — better offer"
                value={draft.exitReason}
                onChange={(e) => setDraft({ ...draft, exitReason: e.target.value })}
              />
              <p className="text-[10px] text-muted-foreground">
                Free text. It is grouped as-is in the breakdown above, so
                keeping the wording consistent is what makes that grouping
                useful.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!draft.exitDate || saveExit.isPending}
              onClick={() => saveExit.mutate()}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {mayImport && (
        <SpreadsheetImportDialog
          title="Import Exits"
          description="One row per person who has left. This records an exit against someone already in the directory — it does not create anyone, so a code that matches nobody is reported rather than adding a person by accident."
          fileName="HRMS_Exit_Import_Template"
          columns={EXIT_IMPORT_COLUMNS}
          createRow={(v) =>
            exitEmployee(
              employeeLookup(v.employee as string, { required: true })!,
              v.exitDate as string,
              (v.exitReason as string) ?? undefined,
            )
          }
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={refresh}
        />
      )}
    </div>
  );
}
