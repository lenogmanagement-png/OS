import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  BarChart3,
  ClipboardList,
  AlertTriangle,
  Loader2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { WeeklyWorkloadCharts } from "@/components/workload-weekly-charts";
import { useCanWrite } from "@/components/module-scope";
import { useToast } from "@/hooks/use-toast";
import {
  getWorkloadCalendar,
  getWorkloadWeek,
  createCalendarActivity,
  editCalendarActivity,
  removeCalendarActivity,
  type WorkloadCalendarActivity,
  type CalendarActivityInput,
} from "@/lib/workload-api";
import {
  employeeColors,
  departmentColor,
  sortWorkloadDepartments,
} from "@/lib/workload-colors";
import {
  calendarGrid,
  shiftWorkloadDate,
  workloadWeekStart,
  workloadDateLabel,
  weeklyWorkload,
} from "@/lib/workload-calendar";
import { formatHours, localWorkloadDate } from "@/lib/workload-summary";

type FormValues = {
  staffId: string;
  workDate: string;
  activity: string;
  estimatedHours: string;
  actualHours: string;
  remarks: string;
};
const blankForm = (date: string, staffId = ""): FormValues => ({
  staffId,
  workDate: date,
  activity: "",
  estimatedHours: "",
  actualHours: "",
  remarks: "",
});
function initialDate() {
  const value = new URLSearchParams(window.location.search).get("date");
  return value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value))
    ? value
    : localWorkloadDate();
}
export default function OebtWorkloadCalendar() {
  const canWrite = useCanWrite();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(initialDate);
  const [month, setMonth] = useState(() => initialDate().slice(0, 7));
  const [department, setDepartment] = useState("all");
  const [employee, setEmployee] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WorkloadCalendarActivity | null>(null);
  const [form, setForm] = useState<FormValues>(() => blankForm(initialDate()));
  const [original, setOriginal] = useState<FormValues>(form);
  const [discarding, setDiscarding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const grid = calendarGrid(month);
  const calendar = useQuery({
    queryKey: ["oebt-workload", "calendar", grid[0], grid[41]],
    queryFn: () => getWorkloadCalendar(grid[0], grid[41]),
    staleTime: 30_000,
  });
  const week = useQuery({
    queryKey: ["oebt-workload", "week", workloadWeekStart(date)],
    queryFn: () => getWorkloadWeek(date),
    staleTime: 30_000,
  });
  const staff = calendar.data?.staff ?? [];
  const departments = [...new Set(staff.map((p) => p.department))].sort(
    sortWorkloadDepartments,
  );
  const eligible = staff.filter(
    (p) => department === "all" || p.department === department,
  );
  const visible = new Set(
    eligible
      .filter((p) => employee === "all" || String(p.id) === employee)
      .map((p) => p.id),
  );
  const events = (calendar.data?.events ?? []).filter(
    (event) =>
      visible.has(event.staffId) &&
      (!search ||
        `${event.activity} ${event.remarks ?? ""} ${staff.find((p) => p.id === event.staffId)?.employee ?? ""}`
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const selectedEvents = events.filter((event) => event.workDate === date);
  const weekly = week.data ? weeklyWorkload(week.data) : [];
  const overloaded = weekly.filter((p) => p.overloaded);
  const dirty = open && JSON.stringify(form) !== JSON.stringify(original);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("date", date);
    window.history.replaceState(null, "", url);
  }, [date]);
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  const failed = (error: unknown) =>
    toast({
      title: "Calendar could not be updated",
      description: error instanceof Error ? error.message : String(error),
      variant: "destructive",
    });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["oebt-workload"] });
  const save = useMutation({
    mutationFn: (value: CalendarActivityInput) =>
      editing
        ? editCalendarActivity(editing.id, value, editing.revision)
        : createCalendarActivity(value),
    onSuccess: (value) => {
      setOpen(false);
      chooseDate(value.workDate);
      invalidate();
      toast({ title: editing ? "Activity updated" : "Activity added" });
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => removeCalendarActivity(editing!.id, editing!.revision),
    onSuccess: () => {
      setRemoving(false);
      setOpen(false);
      invalidate();
      toast({ title: "Activity removed" });
    },
    onError: failed,
  });
  const busy = save.isPending || remove.isPending;
  function chooseDate(value: string) {
    setDate(value);
    setMonth(value.slice(0, 7));
  }
  function moveMonth(amount: number) {
    const value = new Date(`${month}-01T00:00:00Z`);
    value.setUTCMonth(value.getUTCMonth() + amount);
    chooseDate(value.toISOString().slice(0, 10));
  }
  function showActivity(event: WorkloadCalendarActivity | null, onDate = date) {
    const value = event
      ? {
          staffId: String(event.staffId),
          workDate: event.workDate,
          activity: event.activity,
          estimatedHours: String(event.estimatedHours),
          actualHours:
            event.actualHours === null ? "" : String(event.actualHours),
          remarks: event.remarks ?? "",
        }
      : blankForm(onDate, employee === "all" ? "" : employee);
    setEditing(event);
    setForm(value);
    setOriginal(value);
    setOpen(true);
  }
  function closeEditor() {
    if (busy) return;
    if (dirty) setDiscarding(true);
    else setOpen(false);
  }
  function submit() {
    const estimate = Number(form.estimatedHours),
      actual = form.actualHours.trim() === "" ? null : Number(form.actualHours);
    if (
      !form.staffId ||
      !form.workDate ||
      !form.activity.trim() ||
      !form.estimatedHours.trim() ||
      !Number.isFinite(estimate) ||
      estimate < 0 ||
      estimate > 24 ||
      (actual !== null &&
        (!Number.isFinite(actual) || actual < 0 || actual > 24))
    ) {
      failed(
        new Error(
          "Select an employee, date and activity, and enter hours between 0 and 24.",
        ),
      );
      return;
    }
    save.mutate({
      staffId: Number(form.staffId),
      workDate: form.workDate,
      activity: form.activity.trim(),
      estimatedHours: estimate,
      actualHours: actual,
      remarks: form.remarks.trim() || null,
    });
  }
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            OEBT / Workload Tracker
          </p>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <CalendarDays className="h-6 w-6 text-primary" />
            Activity Calendar
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Plan non-routine work and see its impact on everyone's weekly
            workload.
          </p>
        </div>
        <Button
          disabled={!canWrite || !staff.length}
          onClick={() => showActivity(null)}
        >
          <Plus className="mr-2 h-4 w-4" />
          Add activity
        </Button>
      </div>
      <nav
        aria-label="Workload Tracker pages"
        className="flex flex-wrap gap-1 border-b"
      >
        {[
          ["dashboard", "Workload Dashboard", BarChart3],
          ["update", "Update Workload", ClipboardList],
          ["calendar", "Activity Calendar", CalendarDays],
        ].map(([mode, label, Icon]) => {
          const TabIcon = Icon as typeof CalendarDays;
          return (
            <Link
              key={String(mode)}
              href={`/oebt/workload/${mode}?date=${date}`}
              aria-current={mode === "calendar" ? "page" : undefined}
              className={`flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-medium ${mode === "calendar" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              <TabIcon className="h-4 w-4" />
              {String(label)}
            </Link>
          );
        })}
      </nav>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <label className="space-y-1 text-xs">
          Selected date
          <Input
            type="date"
            aria-label="Selected date"
            className="h-9 w-40"
            value={date}
            onChange={(event) => {
              if (event.target.value) chooseDate(event.target.value);
            }}
          />
        </label>
        <label className="space-y-1 text-xs">
          Department
          <select
            aria-label="Calendar department"
            className="block h-9 rounded-md border bg-background px-3 text-sm"
            value={department}
            onChange={(event) => {
              setDepartment(event.target.value);
              setEmployee("all");
            }}
          >
            <option value="all">All departments</option>
            {departments.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          Employee
          <select
            aria-label="Calendar employee"
            className="block h-9 rounded-md border bg-background px-3 text-sm"
            value={employee}
            onChange={(event) => setEmployee(event.target.value)}
          >
            <option value="all">All employees</option>
            {eligible.map((person) => (
              <option key={person.id} value={person.id}>
                {person.employee}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-40 flex-1 space-y-1 text-xs">
          Search activities
          <Input
            aria-label="Search calendar activities"
            placeholder="Activity, employee or remarks…"
            className="h-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <section
        aria-label="Activity calendar"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div>
            <h2 className="text-lg font-semibold">
              {workloadDateLabel(`${month}-01`, {
                month: "long",
                year: "numeric",
              })}
            </h2>
            <p className="text-xs text-muted-foreground">
              Select a day to view or add non-routine work.
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous month"
              onClick={() => moveMonth(-1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              onClick={() => chooseDate(localWorkloadDate())}
            >
              Today
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next month"
              onClick={() => moveMonth(1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {calendar.isLoading ? (
          <p className="flex items-center justify-center gap-2 py-20 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading calendar…
          </p>
        ) : calendar.isError ? (
          <div role="alert" className="p-6 text-sm text-red-700">
            Calendar could not be loaded.{" "}
            <Button variant="outline" onClick={() => calendar.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <div
              role="region"
              aria-label="Monthly activity grid"
              tabIndex={0}
              className="overflow-x-auto"
            >
              <div className="min-w-[700px]">
                <div className="grid grid-cols-7 border-b bg-muted/40">
                  {[
                    "Monday",
                    "Tuesday",
                    "Wednesday",
                    "Thursday",
                    "Friday",
                    "Saturday",
                    "Sunday",
                  ].map((day) => (
                    <div key={day} className="px-3 py-2 text-xs font-semibold">
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {grid.map((day) => {
                    const activities = events.filter(
                      (event) => event.workDate === day,
                    );
                    const selected = day === date;
                    return (
                      <div
                        key={day}
                        data-calendar-date={day}
                        className={`min-h-28 min-w-0 border-b border-r p-2 ${selected ? "bg-primary/5 ring-2 ring-inset ring-primary" : day.startsWith(month) ? "" : "bg-muted/30 text-muted-foreground"}`}
                      >
                        <button
                          aria-label={`Select ${day}`}
                          aria-pressed={selected}
                          className={`mb-2 rounded-full px-2 py-1 text-xs font-semibold hover:bg-muted ${day === localWorkloadDate() ? "bg-primary text-primary-foreground" : ""}`}
                          onClick={() => chooseDate(day)}
                        >
                          {Number(day.slice(8))}
                        </button>
                        <div className="space-y-1">
                          {activities.slice(0, 3).map((event) => {
                            const person = staff.find(
                              (p) => p.id === event.staffId,
                            )!;
                            const shade = employeeColors(person, staff);
                            return (
                              <button
                                key={event.id}
                                title={`${person.employee}: ${event.activity} · ${formatHours(event.estimatedHours)}`}
                                onClick={() => showActivity(event)}
                                className="block w-full rounded border px-1.5 py-1 text-left text-[10px] text-slate-900"
                                style={{
                                  backgroundColor: shade.background,
                                  borderColor: shade.border,
                                }}
                              >
                                <span className="block truncate font-semibold">
                                  {person.employee} ·{" "}
                                  {formatHours(event.estimatedHours)}
                                </span>
                                <span className="block truncate">
                                  {event.activity}
                                </span>
                              </button>
                            );
                          })}
                          {activities.length > 3 && (
                            <button
                              className="text-xs text-primary"
                              onClick={() => chooseDate(day)}
                            >
                              +{activities.length - 3} more
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 px-4 py-3 text-xs text-muted-foreground">
              {departments.map((name) => (
                <span key={name} className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: departmentColor(name) }}
                  />
                  {name}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
      <section
        aria-label="Selected day activities"
        className="rounded-xl border bg-card p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">
            {workloadDateLabel(date, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </h2>
          <Button
            variant="outline"
            size="sm"
            disabled={!canWrite || !staff.length}
            onClick={() => showActivity(null)}
          >
            Add work for this day
          </Button>
        </div>
        {!selectedEvents.length ? (
          <p className="text-sm text-muted-foreground">
            No non-routine activities match the calendar filters for this day.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {selectedEvents.map((event) => {
              const person = staff.find((p) => p.id === event.staffId)!;
              const shade = employeeColors(person, staff);
              return (
                <button
                  key={event.id}
                  onClick={() => showActivity(event)}
                  className="rounded-lg border p-3 text-left text-slate-900"
                  style={{
                    backgroundColor: shade.background,
                    borderColor: shade.border,
                    borderLeft: `4px solid ${shade.accent}`,
                  }}
                >
                  <p className="text-xs font-semibold">
                    {person.employee} · {person.department}
                  </p>
                  <p className="mt-1 font-medium">{event.activity}</p>
                  <p className="mt-2 text-xs">
                    Planned: {formatHours(event.estimatedHours)} · Actual:{" "}
                    {formatHours(event.actualHours)}
                  </p>
                  {event.remarks && (
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                      {event.remarks}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
      <section
        aria-labelledby="weekly-workload-title"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 id="weekly-workload-title" className="text-lg font-semibold">
              Weekly workload · All staff
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {workloadDateLabel(workloadWeekStart(date))} –{" "}
              {workloadDateLabel(
                shiftWorkloadDate(workloadWeekStart(date), 6),
                { day: "numeric", month: "short", year: "numeric" },
              )}{" "}
              · {weekly.length} staff · Calendar filters do not affect this
              overview.
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous week"
              onClick={() => chooseDate(shiftWorkloadDate(date, -7))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => chooseDate(localWorkloadDate())}
            >
              This week
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next week"
              onClick={() => chooseDate(shiftWorkloadDate(date, 7))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <p className="px-4 pb-4 text-xs leading-relaxed text-muted-foreground">
          Routine plans run Monday–Friday. Weekly estimates ÷ 5; monthly
          estimates ÷ 20. Non-routine work is added on its calendar date,
          including weekends. Weekend routine entries count when explicitly
          saved. Weekly capacity is daily capacity × 5. Actual totals include
          recorded hours only.
        </p>
        {week.isLoading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Loading weekly workload…
          </p>
        ) : week.isError ? (
          <div role="alert" className="p-4 text-sm text-red-700">
            Weekly workload could not be loaded.{" "}
            <Button variant="outline" onClick={() => week.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            {overloaded.length > 0 && (
              <div
                role="status"
                className="mx-4 mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  <strong>
                    {overloaded.length}{" "}
                    {overloaded.length === 1
                      ? "employee needs"
                      : "employees need"}{" "}
                    support:
                  </strong>{" "}
                  {overloaded.map((p) => p.employee).join(", ")}. Planned or
                  actual hours exceed daily or weekly capacity.
                </p>
              </div>
            )}
            {week.data && (
              <WeeklyWorkloadCharts week={week.data} weekly={weekly} />
            )}
            <details className="border-t">
              <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-muted-foreground hover:text-foreground">
                View weekly workload totals
              </summary>
              <div
                role="region"
                aria-label="All staff weekly workload"
                tabIndex={0}
                className="relative overflow-x-auto"
              >
                <table className="w-full min-w-[1160px] text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="px-4 py-3 text-left">
                        Employee / Department
                      </th>
                      {week.data?.days.map((day) => (
                        <th key={day.date} className="px-3 py-3 text-right">
                          {workloadDateLabel(day.date, { weekday: "short" })}
                          <span className="block font-normal text-muted-foreground">
                            {workloadDateLabel(day.date)}
                          </span>
                        </th>
                      ))}
                      {[
                        "Routine",
                        "Additional",
                        "Weekly plan",
                        "Actual",
                        "Capacity",
                        "Status",
                      ].map((label) => (
                        <th
                          key={label}
                          className="whitespace-nowrap px-3 py-3 text-right"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {weekly.map((person) => (
                      <tr
                        key={person.id}
                        data-weekly-staff={person.id}
                        className={`border-t ${person.overloaded ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-semibold">
                            {person.employee}
                          </span>
                          <span className="mt-1 block text-[10px] text-muted-foreground">
                            {person.department}
                          </span>
                        </td>
                        {person.days.map((day, index) => (
                          <td
                            key={index}
                            className={`px-3 py-3 text-right tabular-nums ${day.estimatedOverload > 0 || day.actualOverload > 0 ? "font-bold text-red-600" : ""}`}
                          >
                            <Link
                              href={`/oebt/workload/dashboard?date=${week.data!.days[index].date}&employee=${person.id}`}
                              title={`Review ${person.employee} on ${week.data!.days[index].date}`}
                              className="hover:underline"
                            >
                              {formatHours(day.estimatedHours)}
                            </Link>
                          </td>
                        ))}
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatHours(person.routineHours)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatHours(person.additionalHours)}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">
                          {formatHours(person.estimatedHours)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <span>{formatHours(person.actualHours)}</span>
                          {person.actualHours !== null && (
                            <span className="mt-1 block text-[10px] text-muted-foreground">
                              {person.loggedActivities}/{person.activities}{" "}
                              logged
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {formatHours(person.capacity)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span
                            className={`whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium ${person.overloaded ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"}`}
                          >
                            {person.overloaded
                              ? "Overloaded"
                              : "Within capacity"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value) closeEditor();
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? "Edit non-routine activity"
                : "Add non-routine activity"}
            </DialogTitle>
            <DialogDescription>
              Record additional work for one employee on a specific date. These
              hours are added to routine workload.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <fieldset disabled={!canWrite || busy} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  Employee
                  <select
                    required
                    aria-label="Activity employee"
                    value={form.staffId}
                    onChange={(event) =>
                      setForm({ ...form, staffId: event.target.value })
                    }
                    className="block h-10 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="">Select employee</option>
                    {departments.map((name) => (
                      <optgroup key={name} label={name}>
                        {staff
                          .filter((p) => p.department === name)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.employee}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  Date
                  <Input
                    required
                    type="date"
                    aria-label="Activity date"
                    value={form.workDate}
                    onChange={(event) =>
                      setForm({ ...form, workDate: event.target.value })
                    }
                  />
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                Activity
                <Input
                  required
                  maxLength={1000}
                  aria-label="Activity name"
                  placeholder="Meeting, site visit, special project…"
                  value={form.activity}
                  onChange={(event) =>
                    setForm({ ...form, activity: event.target.value })
                  }
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  Estimated hours
                  <Input
                    required
                    type="number"
                    min={0}
                    max={24}
                    step="any"
                    aria-label="Activity estimated hours"
                    value={form.estimatedHours}
                    onChange={(event) =>
                      setForm({ ...form, estimatedHours: event.target.value })
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  Actual hours
                  <Input
                    type="number"
                    min={0}
                    max={24}
                    step="any"
                    aria-label="Activity actual hours"
                    placeholder="Not recorded"
                    value={form.actualHours}
                    onChange={(event) =>
                      setForm({ ...form, actualHours: event.target.value })
                    }
                  />
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                Remarks
                <Textarea
                  rows={3}
                  maxLength={4000}
                  aria-label="Activity remarks"
                  value={form.remarks}
                  onChange={(event) =>
                    setForm({ ...form, remarks: event.target.value })
                  }
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Leave actual hours blank until recorded; 0 means no time was
                spent.
              </p>
            </fieldset>
            {editing && (
              <p className="mt-3 text-[11px] text-muted-foreground">
                Last recorded by {editing.recordedBy}
              </p>
            )}
            <DialogFooter className="mt-5 flex-wrap gap-2">
              {editing && (
                <Button
                  type="button"
                  className="mr-auto text-red-600"
                  variant="outline"
                  disabled={!canWrite || busy}
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Remove activity
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={closeEditor}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!canWrite || busy}>
                {save.isPending ? "Saving…" : "Save activity"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={discarding} onOpenChange={setDiscarding}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Discard this activity's changes?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your unsaved changes will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDiscarding(false);
                setOpen(false);
              }}
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this activity?</AlertDialogTitle>
            <AlertDialogDescription>
              It will be removed from the calendar and workload totals.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>
              Keep activity
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Removing…" : "Remove activity"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
