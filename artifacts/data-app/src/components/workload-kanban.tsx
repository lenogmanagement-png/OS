import { Settings2, Save } from "lucide-react";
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
  departmentColor,
  employeeColors,
  mixColor,
  sortWorkloadDepartments,
} from "@/lib/workload-colors";
import {
  dailyEstimatedHours,
  summarizeWorkload,
  formatHours,
} from "@/lib/workload-summary";
import type {
  WorkloadStaff,
  WorkloadRow,
  WorkloadCalendarActivity,
} from "@/lib/workload-api";

export type WorkloadDraft = {
  estimatedHours: string;
  actualHours: string;
  remarks: string;
  revision: number | null;
};
export function WorkloadKanban({
  staff,
  roster,
  rows,
  calendarEvents,
  date,
  draftFor,
  dirtyIds,
  onChange,
  editing,
  onOpen,
  onClose,
  onSave,
  onCapacity,
  canWrite,
  saving,
  refreshing,
}: {
  staff: WorkloadStaff[];
  roster: WorkloadStaff[];
  rows: WorkloadRow[];
  calendarEvents: WorkloadCalendarActivity[];
  date: string;
  draftFor: (row: WorkloadRow) => WorkloadDraft;
  dirtyIds: number[];
  onChange: (
    row: WorkloadRow,
    field: keyof Omit<WorkloadDraft, "revision">,
    value: string,
  ) => void;
  editing: WorkloadStaff | null;
  onOpen: (person: WorkloadStaff) => void;
  onClose: () => void;
  onSave: () => void;
  onCapacity: (person: WorkloadStaff) => void;
  canWrite: boolean;
  saving: boolean;
  refreshing: boolean;
}) {
  const preview = rows.map((row) => {
    const draft = draftFor(row);
    const valid = (value: string) =>
      value.trim() !== "" &&
      Number.isFinite(Number(value)) &&
      Number(value) >= 0 &&
      Number(value) <= 24;
    return {
      ...row,
      estimatedHours: valid(draft.estimatedHours)
        ? Number(draft.estimatedHours)
        : row.estimatedHours,
      actualHours:
        draft.actualHours.trim() === ""
          ? null
          : valid(draft.actualHours)
            ? Number(draft.actualHours)
            : row.actualHours,
    };
  });
  const totals = summarizeWorkload(roster, preview, calendarEvents);
  const departments = [...new Set(staff.map((p) => p.department))].sort(
    sortWorkloadDepartments,
  );
  return (
    <>
      <div
        role="region"
        aria-label="Department workload Kanban board"
        tabIndex={0}
        className="overflow-x-auto pb-3"
      >
        <div
          className="grid grid-flow-col items-start gap-4"
          style={{ gridAutoColumns: "min(340px, calc(100vw - 3rem))" }}
        >
          {departments.map((department) => {
            const color = departmentColor(department);
            const people = staff
              .filter((p) => p.department === department)
              .sort((a, b) => a.id - b.id);
            return (
              <section
                key={department}
                aria-label={`${department} workload section`}
                className="rounded-xl border border-slate-200 p-3 text-slate-900"
                style={{
                  backgroundColor: mixColor(color, "white", 0.95),
                  borderTop: `4px solid ${color}`,
                }}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="font-semibold">{department}</h3>
                  <span className="rounded-full bg-white px-2 py-1 text-xs">
                    {people.length} staff
                  </span>
                </div>
                <div className="space-y-3">
                  {people.map((person) => {
                    const shade = employeeColors(person, roster);
                    const total = totals.find((p) => p.id === person.id)!;
                    const assignments = rows.filter(
                      (r) => r.staffId === person.id,
                    );
                    const dirty = assignments.filter((r) =>
                      dirtyIds.includes(r.activityId),
                    ).length;
                    return (
                      <article
                        key={person.id}
                        aria-label={`${person.employee} workload card`}
                        data-staff-id={person.id}
                        data-department={department}
                        className="rounded-lg border p-3 shadow-sm"
                        style={{
                          backgroundColor: shade.background,
                          borderColor: shade.border,
                          borderLeft: `4px solid ${shade.accent}`,
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-semibold">{person.employee}</h4>
                            <p className="text-xs text-slate-600">
                              {person.position}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            disabled={!canWrite || saving}
                            aria-label={`Daily capacity for ${person.employee}`}
                            onClick={() => onCapacity(person)}
                          >
                            <Settings2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="my-4 grid grid-cols-3 gap-2 text-xs">
                          {[
                            ["Daily plan", formatHours(total.estimatedHours)],
                            ["Actual", formatHours(total.actualHours)],
                            ["Capacity", formatHours(total.dailyCapacity)],
                          ].map(([label, value]) => (
                            <div key={label}>
                              <p className="text-slate-600">{label}</p>
                              <p className="mt-1 text-base font-semibold">
                                {value}
                              </p>
                            </div>
                          ))}
                        </div>
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>
                            {total.loggedActivities}/{total.activities} logged
                          </span>
                          <span
                            className={`rounded-full px-2 py-1 font-medium ${total.status === "Overloaded" ? "bg-red-100 text-red-800" : "bg-white/80 text-slate-700"}`}
                          >
                            {total.status}
                          </span>
                        </div>
                        {dirty > 0 && (
                          <p className="mb-2 text-xs font-semibold text-amber-800">
                            {dirty} unsaved {dirty === 1 ? "change" : "changes"}
                          </p>
                        )}
                        <Button
                          className="w-full bg-white text-slate-900 hover:bg-white/80"
                          variant="outline"
                          onClick={() => onOpen(person)}
                        >
                          {canWrite ? "Update workload" : "View workload"}
                        </Button>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {!staff.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No employees match these filters.
        </p>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open && !saving) onClose();
        }}
      >
        <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
          {editing && (
            <>
              <DialogHeader>
                <DialogTitle>{editing.employee} · Update workload</DialogTitle>
                <DialogDescription>
                  {editing.department} · {editing.position} · {date}. Weekly ÷ 5
                  and monthly ÷ 20 for daily plans. Actual hours are entered for
                  this date.
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 overflow-y-auto pr-1">
                {calendarEvents.some((e) => e.staffId === editing.id) && (
                  <p className="mb-3 rounded-md bg-muted p-3 text-sm">
                    Totals include this employee's non-routine work. Manage
                    those entries in Activity Calendar.
                  </p>
                )}
                <fieldset disabled={!canWrite || saving} className="space-y-3">
                  {rows
                    .filter((row) => row.staffId === editing.id)
                    .map((row) => {
                      const draft = draftFor(row);
                      return (
                        <section
                          key={row.activityId}
                          className="rounded-lg border p-4"
                          style={{
                            borderLeft: `4px solid ${employeeColors(editing, roster).accent}`,
                          }}
                        >
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <h3 className="text-sm font-semibold">
                              {row.activity}
                            </h3>
                            <span className="shrink-0 rounded bg-muted px-2 py-1 text-xs">
                              {row.frequency}
                            </span>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              Estimated hours{" "}
                              {row.frequency === "Weekly"
                                ? "/ week"
                                : row.frequency === "Monthly"
                                  ? "/ month"
                                  : "/ day"}
                              <Input
                                type="number"
                                min={0}
                                max={24}
                                step="0.05"
                                value={draft.estimatedHours}
                                aria-label={`Estimated hours: ${editing.employee}, ${row.activity}`}
                                onChange={(event) =>
                                  onChange(
                                    row,
                                    "estimatedHours",
                                    event.target.value,
                                  )
                                }
                              />
                              <span className="block text-muted-foreground">
                                Daily equivalent:{" "}
                                {formatHours(
                                  dailyEstimatedHours({
                                    ...row,
                                    estimatedHours:
                                      Number(draft.estimatedHours) || 0,
                                  }),
                                )}
                              </span>
                            </label>
                            <label className="space-y-1 text-xs">
                              Actual hours today
                              <Input
                                type="number"
                                min={0}
                                max={24}
                                step="0.05"
                                placeholder="Not recorded"
                                value={draft.actualHours}
                                aria-label={`Actual hours: ${editing.employee}, ${row.activity}`}
                                onChange={(event) =>
                                  onChange(
                                    row,
                                    "actualHours",
                                    event.target.value,
                                  )
                                }
                              />
                            </label>
                          </div>
                          <label className="mt-3 block space-y-1 text-xs">
                            Remarks
                            <Textarea
                              rows={2}
                              maxLength={4000}
                              value={draft.remarks}
                              aria-label={`Remarks: ${editing.employee}, ${row.activity}`}
                              onChange={(event) =>
                                onChange(row, "remarks", event.target.value)
                              }
                            />
                          </label>
                          {row.recordedBy && (
                            <p className="mt-2 text-[11px] text-muted-foreground">
                              Last recorded by {row.recordedBy}
                            </p>
                          )}
                        </section>
                      );
                    })}
                </fieldset>
              </div>
              <DialogFooter className="flex-wrap gap-2">
                <span className="mr-auto self-center text-xs text-muted-foreground">
                  {dirtyIds.length} unsaved changes across the board
                </span>
                <Button variant="outline" disabled={saving} onClick={onClose}>
                  Done
                </Button>
                <Button
                  disabled={
                    !canWrite || !dirtyIds.length || saving || refreshing
                  }
                  onClick={onSave}
                >
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? "Saving…" : "Save all changes"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
