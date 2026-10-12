import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  CalendarDays,
  Clock,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { useCanWrite } from "@/components/module-scope";
import { WorkloadKanban } from "@/components/workload-kanban";
import { WorkloadAllocationChart } from "@/components/workload-allocation-chart";
import { useToast } from "@/hooks/use-toast";
import {
  addWorkloadActivity,
  getWorkloadDay,
  saveWorkloadEntries,
  updateWorkloadCapacity,
  WORKLOAD_FREQUENCIES,
  type WorkloadFrequency,
  type WorkloadRow,
  type WorkloadStaff,
  type WorkloadEntryInput,
} from "@/lib/workload-api";
import {
  summarizeWorkload,
  dailyEstimatedHours,
  formatHours,
  localWorkloadDate,
  type EmployeeWorkload,
} from "@/lib/workload-summary";

type Draft = {
  estimatedHours: string;
  actualHours: string;
  remarks: string;
  revision: number | null;
};
type LeaveAction = { date: string } | { href: string } | { reload: true };

const selectClass =
  "h-9 rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";
const cellClass = "px-3 py-3 text-left align-top border-b border-border/60";

function Metric({
  icon,
  label,
  value,
  detail,
  warning = false,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  detail: string;
  warning?: boolean;
}) {
  return (
    <Card className={warning ? "border-red-200 dark:border-red-900" : ""}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          <span className="text-xs font-medium">{label}</span>
          {icon}
        </div>
        <div
          className={`mt-2 text-2xl font-semibold tabular-nums ${warning ? "text-red-600 dark:text-red-400" : ""}`}
        >
          {value}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}

function Status({ person }: { person: EmployeeWorkload }) {
  const style =
    person.status === "Overloaded"
      ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300"
      : person.status === "At capacity"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
        : person.status === "Not logged"
          ? "bg-muted text-muted-foreground"
          : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300";
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-medium ${style}`}
    >
      {person.status}
    </span>
  );
}

function CapacityBar({
  value,
  capacity,
  actual = false,
}: {
  value: number | null;
  capacity: number;
  actual?: boolean;
}) {
  if (value === null)
    return <span className="text-xs text-muted-foreground">Not logged</span>;
  const over = value > capacity;
  return (
    <div className="min-w-28">
      <div className="mb-1 flex justify-between gap-3 text-xs tabular-nums">
        <span
          className={
            over
              ? "font-semibold text-red-600 dark:text-red-400"
              : "font-medium"
          }
        >
          {formatHours(value)}
        </span>
        <span className="text-muted-foreground">
          {Math.round((value / capacity) * 100)}%
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label={actual ? "Actual workload" : "Estimated workload"}
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={Math.min(value, capacity)}
        aria-valuetext={`${value} of ${capacity} hours`}
      >
        <div
          className={`h-full rounded-full ${over ? "bg-red-500" : actual ? "bg-emerald-500" : "bg-primary/70"}`}
          style={{ width: `${Math.min((value / capacity) * 100, 100)}%` }}
        />
      </div>
    </div>
  );
}

function toDraft(row: WorkloadRow): Draft {
  return {
    estimatedHours: String(row.estimatedHours),
    actualHours: row.actualHours === null ? "" : String(row.actualHours),
    remarks: row.remarks ?? "",
    revision: row.revision,
  };
}

function initialDate() {
  const value = new URLSearchParams(window.location.search).get("date");
  return value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value))
    ? value
    : localWorkloadDate();
}

export default function OebtWorkloadDashboard() {
  return <WorkloadPage update={false} />;
}
export function OebtWorkloadUpdate() {
  return <WorkloadPage update />;
}

function WorkloadPage({ update }: { update: boolean }) {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(initialDate);
  const [department, setDepartment] = useState("all");
  const [employee, setEmployee] = useState(
    () => new URLSearchParams(window.location.search).get("employee") ?? "all",
  );
  const [search, setSearch] = useState("");
  const [onlyOverloaded, setOnlyOverloaded] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null);
  const [adding, setAdding] = useState(false);
  const [capacityPerson, setCapacityPerson] = useState<WorkloadStaff | null>(
    null,
  );
  const [editingStaff, setEditingStaff] = useState<WorkloadStaff | null>(null);
  const [capacityValue, setCapacityValue] = useState("");
  const [exporting, setExporting] = useState(false);
  const dirtyCount = Object.keys(drafts).length;

  const query = useQuery({
    queryKey: ["oebt-workload", date],
    queryFn: () => getWorkloadDay(date),
    staleTime: 30_000,
  });
  const staff = query.data?.staff ?? [];
  const rows = query.data?.rows ?? [];
  const calendarEvents = query.data?.calendarEvents ?? [];
  const departments = useMemo(
    () => [...new Set(staff.map((p) => p.department))],
    [staff],
  );
  const eligibleStaff = staff.filter(
    (p) => department === "all" || p.department === department,
  );
  const visibleStaff = eligibleStaff.filter(
    (p) =>
      (employee === "all" || String(p.id) === employee) &&
      (!search ||
        `${p.employee} ${p.position} ${p.department}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const staffIds = new Set(visibleStaff.map((p) => p.id));
  const visibleRows = rows.filter((r) => staffIds.has(r.staffId));
  const summary = summarizeWorkload(visibleStaff, rows, calendarEvents).sort(
    (a, b) =>
      Math.max(b.estimatedOverload, b.actualOverload) -
        Math.max(a.estimatedOverload, a.actualOverload) ||
      a.department.localeCompare(b.department) ||
      a.employee.localeCompare(b.employee),
  );
  const overloaded = summary.filter((p) => p.status === "Overloaded");
  const tableSummary = onlyOverloaded ? overloaded : summary;
  const actualTotal = summary.reduce(
    (total, p) => total + (p.actualHours ?? 0),
    0,
  );
  const loggedCount = summary.reduce(
    (total, p) => total + p.loggedActivities,
    0,
  );
  const totalCount = summary.reduce((total, p) => total + p.activities, 0);
  const estimateTotal = summary.reduce(
    (total, p) => total + p.estimatedHours,
    0,
  );
  const totalCapacity = summary.reduce(
    (total, p) => total + p.dailyCapacity,
    0,
  );
  const staffById = new Map(staff.map((p) => [p.id, p]));

  useEffect(() => {
    if (!dirtyCount) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyCount]);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("date", date);
    if (employee === "all") url.searchParams.delete("employee");
    else url.searchParams.set("employee", employee);
    window.history.replaceState(null, "", url);
  }, [date, employee]);

  const failed = (error: unknown) =>
    toast({
      title: "Workload could not be saved",
      description: error instanceof Error ? error.message : String(error),
      variant: "destructive",
    });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["oebt-workload"] });
  const save = useMutation({
    mutationFn: (values: WorkloadEntryInput[]) =>
      saveWorkloadEntries(date, values),
    onSuccess: (result) => {
      setDrafts({});
      setEditingStaff(null);
      invalidate();
      toast({
        title: "Workload saved",
        description: `${result.saved} ${result.saved === 1 ? "activity" : "activities"} updated for ${date}.`,
      });
    },
    onError: failed,
  });
  const capacity = useMutation({
    mutationFn: () =>
      updateWorkloadCapacity(capacityPerson!.id, Number(capacityValue)),
    onSuccess: () => {
      setCapacityPerson(null);
      invalidate();
      toast({ title: "Daily capacity updated" });
    },
    onError: failed,
  });

  function performLeave(action: LeaveAction) {
    setDrafts({});
    setLeaveAction(null);
    if ("date" in action) setDate(action.date);
    else if ("href" in action) navigate(action.href);
    else query.refetch();
  }
  function requestLeave(action: LeaveAction) {
    if (save.isPending) return;
    if (dirtyCount) setLeaveAction(action);
    else performLeave(action);
  }
  function href(mode: "dashboard" | "update" | "calendar", person?: number) {
    return `/oebt/workload/${mode}?date=${date}${person ? `&employee=${person}` : ""}`;
  }

  function changeDraft(
    row: WorkloadRow,
    field: keyof Omit<Draft, "revision">,
    value: string,
  ) {
    setDrafts((previous) => {
      const next = { ...previous };
      const draft = {
        ...(previous[row.activityId] ?? toDraft(row)),
        [field]: value,
      };
      const original = toDraft(row);
      if (
        draft.estimatedHours === original.estimatedHours &&
        draft.actualHours === original.actualHours &&
        draft.remarks === original.remarks
      )
        delete next[row.activityId];
      else next[row.activityId] = draft;
      return next;
    });
  }

  function saveChanges() {
    const values: WorkloadEntryInput[] = [];
    for (const [id, draft] of Object.entries(drafts)) {
      const estimatedHours = Number(draft.estimatedHours);
      const actualHours =
        draft.actualHours.trim() === "" ? null : Number(draft.actualHours);
      if (
        !draft.estimatedHours.trim() ||
        !Number.isFinite(estimatedHours) ||
        estimatedHours < 0 ||
        estimatedHours > 24 ||
        (actualHours !== null &&
          (!Number.isFinite(actualHours) ||
            actualHours < 0 ||
            actualHours > 24))
      ) {
        toast({
          title: "Check the hours",
          description:
            "Estimated and actual hours must be between 0 and 24. Actual hours may be left blank.",
          variant: "destructive",
        });
        return;
      }
      if (draft.remarks.length > 4000) {
        toast({
          title: "Remarks are too long",
          description: "Use at most 4,000 characters per activity.",
          variant: "destructive",
        });
        return;
      }
      values.push({
        activityId: Number(id),
        estimatedHours,
        actualHours,
        remarks: draft.remarks.trim() || null,
        revision: draft.revision,
      });
    }
    if (values.length) save.mutate(values);
  }

  async function exportExcel() {
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      for (const dept of [...new Set(visibleStaff.map((p) => p.department))]) {
        const sheetBase =
          Array.from(dept)
            .map((char) => ("\\/*?:[]".includes(char) ? " " : char))
            .join("")
            .trim()
            .replace(/^'+|'+$/g, "")
            .slice(0, 31) || "Department";
        let sheetName = sheetBase;
        let suffix = 1;
        while (
          workbook.worksheets.some(
            (sheet) => sheet.name.toLowerCase() === sheetName.toLowerCase(),
          )
        ) {
          const ending = ` (${suffix++})`;
          sheetName = sheetBase.slice(0, 31 - ending.length) + ending;
        }
        const sheet = workbook.addWorksheet(sheetName);
        sheet.mergeCells("A1:H1");
        sheet.getCell("A1").value =
          `${dept.toUpperCase()} | DAILY WORKLOAD TRACKER`;
        sheet.getCell("A1").font = { bold: true, size: 14 };
        sheet.addRow([]);
        sheet.addRow([
          "Date",
          "Employee",
          "Position",
          "Activity / Daily Workload",
          "Frequency",
          "Est. Hours / Day",
          "Actual Hours",
          "Remarks",
        ]);
        for (const row of visibleRows.filter(
          (r) => staffById.get(r.staffId)?.department === dept,
        )) {
          const person = staffById.get(row.staffId)!;
          sheet.addRow([
            date,
            person.employee,
            person.position,
            row.activity,
            row.frequency,
            row.estimatedHours,
            row.actualHours,
            row.remarks,
          ]);
        }
        sheet.columns.forEach((column, index) => {
          column.width = [14, 18, 25, 65, 14, 19, 16, 45][index];
        });
        sheet.getRow(3).font = { bold: true, color: { argb: "FFFFFFFF" } };
        sheet.getRow(3).eachCell((cell) => {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF183550" },
          };
        });
        sheet.eachRow((row) => {
          row.alignment = { vertical: "top", wrapText: true };
        });
        sheet.views = [{ state: "frozen", ySplit: 3 }];
        sheet.autoFilter = `A3:H${sheet.rowCount}`;
      }
      const extras = calendarEvents.filter((event) =>
        staffIds.has(event.staffId),
      );
      if (extras.length) {
        let name = "Activity Calendar";
        let suffix = 1;
        while (
          workbook.worksheets.some(
            (sheet) => sheet.name.toLowerCase() === name.toLowerCase(),
          )
        )
          name = `Activity Calendar (${suffix++})`;
        const sheet = workbook.addWorksheet(name);
        sheet.addRow([
          "Date",
          "Employee",
          "Department",
          "Activity",
          "Estimated Hours",
          "Actual Hours",
          "Remarks",
        ]);
        for (const event of extras) {
          const person = staffById.get(event.staffId)!;
          sheet.addRow([
            event.workDate,
            person.employee,
            person.department,
            event.activity,
            event.estimatedHours,
            event.actualHours,
            event.remarks,
          ]);
        }
        sheet.getRow(1).font = { bold: true };
        sheet.columns.forEach((column, index) => {
          column.width = [14, 18, 25, 65, 19, 16, 45][index];
        });
        sheet.views = [{ state: "frozen", ySplit: 1 }];
        sheet.autoFilter = `A1:G${sheet.rowCount}`;
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer as ArrayBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `LENOG_Daily_Workload_${date}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast({
        title: "Export failed",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            OEBT / Workload Tracker
          </p>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {update ? (
              <ClipboardList className="h-6 w-6 text-primary" />
            ) : (
              <BarChart3 className="h-6 w-6 text-primary" />
            )}
            {update ? "Update Workload" : "Workload Dashboard"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {update
              ? "Record daily hours and remarks for each employee’s activities."
              : "See each employee’s workload and who needs support."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={exportExcel}
            disabled={
              (!visibleRows.length && !calendarEvents.length) ||
              exporting ||
              !!dirtyCount
            }
          >
            <Download className="mr-2 h-4 w-4" />
            {exporting ? "Exporting…" : "Export Excel"}
          </Button>
          {update ? (
            <Button
              disabled={
                !canWrite || !dirtyCount || save.isPending || query.isFetching
              }
              onClick={saveChanges}
            >
              {save.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save changes{dirtyCount ? ` (${dirtyCount})` : ""}
            </Button>
          ) : (
            <Button asChild>
              <Link href={href("update")}>
                <ClipboardList className="mr-2 h-4 w-4" />
                Update workload
              </Link>
            </Button>
          )}
        </div>
      </div>

      <nav
        aria-label="Workload Tracker pages"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {(
          [
            ["dashboard", "Workload Dashboard", BarChart3],
            ["update", "Update Workload", ClipboardList],
            ["calendar", "Activity Calendar", CalendarDays],
          ] as const
        ).map(([mode, label, Icon]) => (
          <Link
            key={mode}
            href={href(mode)}
            aria-current={
              mode === (update ? "update" : "dashboard") ? "page" : undefined
            }
            onClick={(event) => {
              if (dirtyCount) {
                event.preventDefault();
                requestLeave({ href: href(mode) });
              }
            }}
            className={`flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium transition-colors ${mode === (update ? "update" : "dashboard") ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <div className="space-y-1">
          <Label htmlFor="workload-date" className="text-xs">
            Workload date
          </Label>
          <Input
            id="workload-date"
            type="date"
            value={date}
            className="h-9 w-40"
            disabled={save.isPending}
            onChange={(event) => {
              if (event.target.value)
                requestLeave({ date: event.target.value });
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="workload-department" className="block text-xs">
            Department
          </Label>
          <select
            id="workload-department"
            className={`${selectClass} w-48`}
            value={department}
            onChange={(event) => {
              setDepartment(event.target.value);
              setEmployee("all");
            }}
          >
            {["all", ...departments].map((dept) => (
              <option key={dept} value={dept}>
                {dept === "all" ? "All departments" : dept}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="workload-employee" className="block text-xs">
            Employee
          </Label>
          <select
            id="workload-employee"
            className={`${selectClass} w-44`}
            value={employee}
            onChange={(event) => setEmployee(event.target.value)}
          >
            <option value="all">All employees</option>
            {eligibleStaff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.employee}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-44 flex-1 space-y-1">
          <Label htmlFor="workload-search" className="text-xs">
            Search employees
          </Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              id="workload-search"
              placeholder="Name, position or department…"
              className="h-9 pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          title="Reload latest workload"
          aria-label="Reload latest workload"
          disabled={query.isFetching || save.isPending}
          onClick={() => requestLeave({ reload: true })}
        >
          <RefreshCw
            className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`}
          />
        </Button>
      </div>

      {query.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading workload…
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
        >
          <p className="font-semibold">Workload could not be loaded</p>
          <p className="mt-1">
            {query.error instanceof Error
              ? query.error.message
              : "Please try again."}
          </p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => query.refetch()}
          >
            Try again
          </Button>
        </div>
      ) : update ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Daily workload board</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {visibleRows.length} activities · {visibleStaff.length}{" "}
                employees · {date}
              </p>
            </div>
            <div className="flex gap-2">
              {employee !== "all" && staffById.has(Number(employee)) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canWrite || save.isPending}
                  onClick={() => {
                    const person = staffById.get(Number(employee))!;
                    setCapacityPerson(person);
                    setCapacityValue(String(person.dailyCapacity));
                  }}
                >
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                  Daily capacity
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={!canWrite || !!dirtyCount || save.isPending}
                onClick={() => setAdding(true)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add activity
              </Button>
            </div>
          </div>
          <div className="rounded-lg border bg-muted/30 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            Estimates start from the spreadsheet’s reference hours. Adjust them
            for the selected date; use 0 for activities not planned today. Enter
            Weekly and Monthly estimates as total hours for that period; the
            dashboard divides them by 5 and 20 working days respectively. Actual
            hours are for the selected date. Leave actual hours blank until
            recorded, or enter 0 when no time was spent. Reference plans run
            Monday–Friday; weekend estimates start at 0. Open a person's card to
            update activities, or use their settings button to set capacity.
          </div>
          {!!dirtyCount && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <span>
                {dirtyCount} unsaved{" "}
                {dirtyCount === 1 ? "activity" : "activities"} for {date}
                {Object.keys(drafts).some(
                  (id) => !visibleRows.some((r) => r.activityId === Number(id)),
                )
                  ? " (including entries hidden by filters)"
                  : ""}
                . Save changes to refresh the dashboard.
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => requestLeave({ reload: true })}
              >
                Discard changes
              </Button>
            </div>
          )}
          <WorkloadKanban
            staff={visibleStaff}
            roster={staff}
            rows={rows}
            calendarEvents={calendarEvents}
            date={date}
            draftFor={(row) => drafts[row.activityId] ?? toDraft(row)}
            dirtyIds={Object.keys(drafts).map(Number)}
            onChange={changeDraft}
            editing={editingStaff}
            onOpen={setEditingStaff}
            onClose={() => setEditingStaff(null)}
            onSave={saveChanges}
            onCapacity={(person) => {
              setCapacityPerson(person);
              setCapacityValue(String(person.dailyCapacity));
            }}
            canWrite={canWrite}
            saving={save.isPending}
            refreshing={query.isFetching}
          />
          <div className="flex justify-end">
            <Button
              disabled={
                !canWrite || !dirtyCount || save.isPending || query.isFetching
              }
              onClick={saveChanges}
            >
              <Save className="mr-2 h-4 w-4" />
              {save.isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric
              icon={<Users className="h-4 w-4" />}
              label="Employees tracked"
              value={summary.length}
              detail={`${visibleStaff.length ? new Set(visibleStaff.map((p) => p.department)).size : 0} departments in view`}
            />
            <Metric
              icon={<AlertTriangle className="h-4 w-4" />}
              label="Overloaded employees"
              value={overloaded.length}
              warning={overloaded.length > 0}
              detail="Estimated or actual hours exceed capacity"
            />
            <Metric
              icon={<Clock className="h-4 w-4" />}
              label="Estimated workload"
              value={formatHours(estimateTotal)}
              detail={`${formatHours(totalCapacity)} total daily capacity`}
            />
            <Metric
              icon={<CheckCircle2 className="h-4 w-4" />}
              label="Actual hours logged"
              value={loggedCount ? formatHours(actualTotal) : "Not logged"}
              detail={`${loggedCount} of ${totalCount} activities recorded`}
            />
          </div>

          <WorkloadAllocationChart
            calendarEvents={calendarEvents}
            staff={visibleStaff}
            rows={rows}
            onEmployeeSelect={(id) => navigate(href("update", id))}
          />

          <section
            aria-labelledby="workload-warning-title"
            className={`rounded-lg border p-4 ${overloaded.length ? "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20" : "border-emerald-200 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20"}`}
          >
            <h2
              id="workload-warning-title"
              className="flex items-center gap-2 text-sm font-semibold"
            >
              {overloaded.length ? (
                <AlertTriangle className="h-4 w-4 text-red-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
              {overloaded.length
                ? `${overloaded.length} ${overloaded.length === 1 ? "employee needs" : "employees need"} workload review`
                : "No overloads in the current view"}
            </h2>
            {overloaded.length ? (
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                {overloaded.map((person) => (
                  <div
                    key={person.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200/70 bg-card/80 p-3 dark:border-red-900/70"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        {person.employee}{" "}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {person.department}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {person.position} · {formatHours(person.dailyCapacity)}{" "}
                        capacity
                      </p>
                      {person.estimatedOverload > 0 && (
                        <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
                          Estimated: {formatHours(person.estimatedHours)} ·{" "}
                          {formatHours(person.estimatedOverload)} over capacity
                        </p>
                      )}
                      {person.actualOverload > 0 && (
                        <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
                          Actual: {formatHours(person.actualHours)} ·{" "}
                          {formatHours(person.actualOverload)} over capacity
                          {person.loggedActivities < person.activities
                            ? " (partial log)"
                            : ""}
                        </p>
                      )}
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={href("update", person.id)}>
                        Review workload
                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Estimated and recorded hours are within the configured daily
                capacities. Blank actual hours still need to be recorded.
              </p>
            )}
          </section>

          <section className="overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold">Employee workload</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {date} · Estimated workload and recorded actual hours
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={onlyOverloaded}
                  onChange={(event) => setOnlyOverloaded(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Show overloaded only
              </label>
            </div>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[930px] text-xs">
                <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                  <tr>
                    {[
                      "Employee",
                      "Department",
                      "Daily capacity",
                      "Estimated hours",
                      "Actual hours",
                      "Entries logged",
                      "Status",
                      "",
                    ].map((label, i) => (
                      <th
                        key={i}
                        scope="col"
                        className={`${cellClass} font-semibold`}
                      >
                        {label || <span className="sr-only">Actions</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableSummary.map((person) => (
                    <tr
                      key={person.id}
                      className={
                        person.status === "Overloaded"
                          ? "bg-red-50/40 dark:bg-red-500/5"
                          : "hover:bg-muted/20"
                      }
                    >
                      <td className={cellClass}>
                        <p className="font-semibold">{person.employee}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {person.position}
                        </p>
                      </td>
                      <td className={`${cellClass} text-muted-foreground`}>
                        {person.department}
                      </td>
                      <td
                        className={`${cellClass} whitespace-nowrap tabular-nums`}
                      >
                        {formatHours(person.dailyCapacity)}
                      </td>
                      <td className={cellClass}>
                        <CapacityBar
                          value={person.estimatedHours}
                          capacity={person.dailyCapacity}
                        />
                      </td>
                      <td className={cellClass}>
                        <CapacityBar
                          value={person.actualHours}
                          capacity={person.dailyCapacity}
                          actual
                        />
                        {person.actualHours !== null &&
                          person.loggedActivities < person.activities && (
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              Partial log
                            </p>
                          )}
                      </td>
                      <td
                        className={`${cellClass} whitespace-nowrap tabular-nums`}
                      >
                        <span className="font-medium">
                          {person.loggedActivities}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          / {person.activities}
                        </span>
                      </td>
                      <td className={cellClass}>
                        <Status person={person} />
                      </td>
                      <td className={cellClass}>
                        <Button size="sm" variant="ghost" asChild>
                          <Link href={href("update", person.id)}>
                            View
                            <ArrowRight className="ml-1 h-3 w-3" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!tableSummary.length && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {onlyOverloaded
                  ? "No overloaded employees match these filters."
                  : "No employees match these filters."}
              </p>
            )}
          </section>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Overload means estimated or logged actual hours are greater than an
            employee’s daily capacity (default: 8 hours). Estimates use all
            reference activities until adjusted for this date. Weekly estimates
            are divided by 5 working days and monthly estimates by 20; daily and
            ad hoc estimates are shown as entered. Actual hours are logged for
            the selected date. Blank actual hours mean not logged. Partial logs
            show only recorded hours.
          </p>
        </>
      )}

      <AddActivityDialog
        open={adding}
        onClose={() => setAdding(false)}
        staff={staff}
        date={date}
        defaultEmployee={employee}
        onAdded={() => {
          invalidate();
          setDepartment("all");
          setEmployee("all");
        }}
      />
      <Dialog
        open={!!capacityPerson}
        onOpenChange={(open) => {
          if (!capacity.isPending && !open) setCapacityPerson(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Daily capacity · {capacityPerson?.employee}
            </DialogTitle>
            <DialogDescription>
              This capacity is used whenever this employee’s workload is
              assessed, including earlier dates.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              capacity.mutate();
            }}
          >
            <Label htmlFor="workload-capacity">Hours per day</Label>
            <Input
              id="workload-capacity"
              className="mt-2"
              type="number"
              required
              min="0.01"
              max="24"
              step="any"
              value={capacityValue}
              disabled={capacity.isPending}
              onChange={(event) => setCapacityValue(event.target.value)}
            />
            <DialogFooter className="mt-5">
              <Button
                type="button"
                variant="outline"
                disabled={capacity.isPending}
                onClick={() => setCapacityPerson(null)}
              >
                Cancel
              </Button>
              <Button disabled={!canWrite || capacity.isPending} type="submit">
                {capacity.isPending ? "Saving…" : "Save capacity"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!leaveAction}
        onOpenChange={(open) => {
          if (!open) setLeaveAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Discard unsaved workload changes?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dirtyCount}{" "}
              {dirtyCount === 1 ? "activity has" : "activities have"} unsaved
              changes for {date}. Save them first to keep your updates.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => leaveAction && performLeave(leaveAction)}
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AddActivityDialog({
  open,
  onClose,
  staff,
  date,
  defaultEmployee,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  staff: WorkloadStaff[];
  date: string;
  defaultEmployee: string;
  onAdded: () => void;
}) {
  const { toast } = useToast();
  const canWrite = useCanWrite();
  const [employee, setEmployee] = useState("");
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [department, setDepartment] = useState("OEBT");
  const [capacity, setCapacity] = useState("8");
  const [activity, setActivity] = useState("");
  const [frequency, setFrequency] = useState<WorkloadFrequency>("Daily");
  const [estimate, setEstimate] = useState("1");
  useEffect(() => {
    if (open) {
      setEmployee(
        defaultEmployee !== "all"
          ? defaultEmployee
          : staff[0]
            ? String(staff[0].id)
            : "new",
      );
      setName("");
      setPosition("");
      setDepartment("OEBT");
      setCapacity("8");
      setActivity("");
      setFrequency("Daily");
      setEstimate("1");
    }
  }, [open]);
  const add = useMutation({
    mutationFn: () =>
      addWorkloadActivity({
        ...(employee === "new"
          ? {
              newStaff: {
                employee: name,
                position,
                department,
                dailyCapacity: Number(capacity),
              },
            }
          : { staffId: Number(employee) }),
        activity,
        frequency,
        estimatedHours: Number(estimate),
        startDate: date,
      }),
    onSuccess: () => {
      onClose();
      onAdded();
      toast({ title: "Reference activity added" });
    },
    onError: (error) =>
      toast({
        title: "Activity could not be added",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !add.isPending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add workload activity</DialogTitle>
          <DialogDescription>
            Add an ongoing reference assignment starting {date}. Earlier dates
            stay unchanged.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            add.mutate();
          }}
          className="space-y-4"
        >
          <fieldset className="space-y-4" disabled={add.isPending || !canWrite}>
            <div className="space-y-1.5">
              <Label htmlFor="workload-add-employee">Employee</Label>
              <select
                id="workload-add-employee"
                className={`${selectClass} w-full`}
                value={employee}
                onChange={(event) => setEmployee(event.target.value)}
              >
                {staff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.employee} · {person.department}
                  </option>
                ))}
                <option value="new">+ New employee</option>
              </select>
            </div>
            {employee === "new" && (
              <div className="grid grid-cols-2 gap-3 rounded-lg border p-3">
                <div className="space-y-1.5">
                  <Label htmlFor="workload-new-name">Employee name</Label>
                  <Input
                    id="workload-new-name"
                    required
                    maxLength={150}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="workload-new-position">Position</Label>
                  <Input
                    id="workload-new-position"
                    required
                    maxLength={150}
                    value={position}
                    onChange={(event) => setPosition(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="workload-new-department">Department</Label>
                  <Input
                    id="workload-new-department"
                    list="workload-departments"
                    required
                    maxLength={150}
                    value={department}
                    onChange={(event) => setDepartment(event.target.value)}
                  />
                  <datalist id="workload-departments">
                    {[...new Set(staff.map((p) => p.department))].map(
                      (value) => (
                        <option key={value} value={value} />
                      ),
                    )}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="workload-new-capacity">
                    Daily capacity (h)
                  </Label>
                  <Input
                    id="workload-new-capacity"
                    required
                    type="number"
                    min="0.01"
                    max="24"
                    step="any"
                    value={capacity}
                    onChange={(event) => setCapacity(event.target.value)}
                  />
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="workload-add-activity">
                Activity / Daily Workload
              </Label>
              <Textarea
                id="workload-add-activity"
                required
                maxLength={1000}
                value={activity}
                onChange={(event) => setActivity(event.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="workload-add-frequency">Frequency</Label>
                <select
                  id="workload-add-frequency"
                  className={`${selectClass} w-full`}
                  value={frequency}
                  onChange={(event) =>
                    setFrequency(event.target.value as WorkloadFrequency)
                  }
                >
                  {WORKLOAD_FREQUENCIES.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="workload-add-estimate">
                  {frequency === "Weekly"
                    ? "Estimated hours / week"
                    : frequency === "Monthly"
                      ? "Estimated hours / month"
                      : "Estimated hours"}
                </Label>
                <Input
                  id="workload-add-estimate"
                  required
                  type="number"
                  min="0"
                  max="24"
                  step="any"
                  value={estimate}
                  onChange={(event) => setEstimate(event.target.value)}
                />
                {(frequency === "Weekly" || frequency === "Monthly") && (
                  <p className="text-xs text-muted-foreground">
                    The dashboard divides {frequency.toLowerCase()} hours by{" "}
                    {frequency === "Weekly" ? 5 : 20}.
                  </p>
                )}
              </div>
            </div>
          </fieldset>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={add.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending || !canWrite}>
              {add.isPending ? "Adding…" : "Add activity"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
