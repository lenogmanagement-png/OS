import {
  useState,
  useMemo,
  useCallback,
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameMonth,
  parseISO,
  isWithinInterval,
  addMonths,
  subMonths,
  isValid,
} from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Plus,
  Trash2,
  Save,
  Clock,
  Users,
  GripVertical,
  Maximize2,
  Minimize2,
  Filter,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type SrfRecord = {
  id: number;
  parentContractId: number | null;
  srfReference: string | null;
  quotationNo: string | null;
  requester?: string | null;
  description: string | null;
  section: string | null;
  dateStart: string | null;
  dateEnd: string | null;
  jobCompleted: string | null;
  type: string | null;
  jobType: string | null;
  // Support Services stores headcount as pax per position here, not as
  // individually named rows in srf_manpower — see the note on paxCountBySrf.
  manpowerRows?:
    | { position: string; name?: string | null; pax?: number | null }[]
    | null;
  /**
   * An extra SRF for a month its people are already covered for — an OT-only
   * SRF, typically. It stays on the chart; it just stops being counted. See
   * `paxCountBySrf`.
   */
  isAdditionalSrf?: boolean | null;
};

export type SrfManpower = {
  id: number;
  contractId: number;
  srfId: number;
  workerName: string;
  position: string | null;
  hourlyRate: string | null;
  createdAt: string;
  updatedAt: string;
};

const DAY_W = 28; // pixel width per day cell

/** Width of the sticky SRF / Description column. Wide enough that the
 *  expanded worker table fits inside it with a readable Name column.
 *  Shared by the header, every SRF row and the totals footer — they must
 *  stay identical or the Gantt grid stops lining up. */
const LABEL_W = "w-[480px]";

/** Generate a per-SRF color based on its index in the visible list.
 *  Colours sweep from cool blues (start) to warm ambers/roses (end)
 *  via HSL for smooth, distinguishable gradients. */
function srfColor(
  i: number,
  total: number,
): { bg: string; border: string; text: string } {
  if (total <= 1) {
    return {
      bg: "linear-gradient(90deg, hsl(210 80% 45%), hsl(210 80% 55%))",
      border: "hsl(210 80% 35% / 0.5)",
      text: "#fff",
    };
  }
  const t = i / (total - 1); // 0 → 1
  // Hue: 210 (blue) → 340 (rose), Saturation 75%, Lightness 45%
  const hue = Math.round(210 + t * 130);
  const sat = 75;
  const light = 45;
  return {
    bg: `linear-gradient(90deg, hsl(${hue} ${sat}% ${light}%), hsl(${hue} ${sat}% ${Math.min(light + 10, 60)}%))`,
    border: `hsl(${hue} ${sat}% ${Math.max(light - 15, 20)}% / 0.6)`,
    text: "#fff",
  };
}

function parseDate(s: string | null): Date | null {
  if (!s) return null;
  const d = parseISO(s);
  return isValid(d) ? d : null;
}

export default function ManpowerPlanner({
  contractId,
  srfs,
}: {
  contractId: number;
  srfs: SrfRecord[];
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [viewMonth, setViewMonth] = useState<Date>(startOfMonth(new Date()));
  const [viewAll, setViewAll] = useState(false);
  const [jobTypeFilter, setJobTypeFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [editing, setEditing] = useState<Record<number, Partial<SrfManpower>>>(
    {},
  );
  const [addingFor, setAddingFor] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [newWorker, setNewWorker] = useState({
    workerName: "",
    position: "",
    hourlyRate: "",
  });

  // Query existing manpower assignments for this contract
  const { data: assignments, isLoading: assignmentsLoading } = useQuery<
    SrfManpower[]
  >({
    queryKey: ["manpower-planner", contractId],
    queryFn: async () => {
      const r = await fetch(`/api/contracts/${contractId}/manpower-planner`);
      if (!r.ok) throw new Error("Failed to load manpower planner");
      return r.json();
    },
  });

  // Mutations
  const createMut = useMutation({
    mutationFn: async ({
      srfId,
      data,
    }: {
      srfId: number;
      data: Partial<SrfManpower>;
    }) => {
      const r = await fetch(`/api/contracts/srfs/${srfId}/manpower-planner`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, contractId, srfId }),
      });
      if (!r.ok) throw new Error("Create failed");
      return r.json();
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["manpower-planner", contractId] }),
  });

  const updateMut = useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: number;
      data: Partial<SrfManpower>;
    }) => {
      const r = await fetch(`/api/manpower-planner/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw new Error("Update failed");
      return r.json();
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["manpower-planner", contractId] }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`/api/manpower-planner/${id}`, {
        method: "DELETE",
      });
      if (!r.ok) throw new Error("Delete failed");
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["manpower-planner", contractId] }),
  });

  // All unique job types from this contract's SRFs
  const jobTypes = useMemo(() => {
    const set = new Set<string>();
    for (const s of srfs) {
      if (s.jobType) set.add(s.jobType);
    }
    return Array.from(set).sort();
  }, [srfs]);

  // All unique SRF types (the `type` field)
  const srfTypes = useMemo(() => {
    const set = new Set<string>();
    for (const s of srfs) {
      if (s.type) set.add(s.type);
    }
    return Array.from(set).sort();
  }, [srfs]);

  // Filter SRFs to those visible in the selected month(s) + job type + type
  const visibleSrfs = useMemo(() => {
    let filtered = srfs;
    if (jobTypeFilter !== "all") {
      filtered = filtered.filter((s) => s.jobType === jobTypeFilter);
    }
    if (typeFilter !== "all") {
      filtered = filtered.filter((s) => s.type === typeFilter);
    }
    if (viewAll) return filtered;
    const monthStart = viewMonth;
    const monthEnd = endOfMonth(viewMonth);
    return filtered.filter((s) => {
      const start = parseDate(s.dateStart);
      const end = parseDate(s.dateEnd);
      if (!start || !end) return false;
      return (
        isWithinInterval(start, { start: monthStart, end: monthEnd }) ||
        isWithinInterval(end, { start: monthStart, end: monthEnd }) ||
        (start < monthStart && end > monthEnd)
      );
    });
  }, [srfs, viewMonth, viewAll, jobTypeFilter, typeFilter]);

  // Day columns
  const days = useMemo(() => {
    if (viewAll) {
      const allDates = visibleSrfs
        .map((s) => [parseDate(s.dateStart), parseDate(s.dateEnd)])
        .flat()
        .filter(Boolean) as Date[];
      if (allDates.length === 0) return [];
      const min = new Date(Math.min(...allDates.map((d) => d.getTime())));
      const max = new Date(Math.max(...allDates.map((d) => d.getTime())));
      return eachDayOfInterval({ start: min, end: max });
    }
    return eachDayOfInterval({ start: viewMonth, end: endOfMonth(viewMonth) });
  }, [visibleSrfs, viewMonth, viewAll]);

  const assignmentsBySrf = useMemo(() => {
    const map = new Map<number, SrfManpower[]>();
    (assignments ?? []).forEach((a) => {
      const list = map.get(a.srfId) ?? [];
      list.push(a);
      map.set(a.srfId, list);
    });
    return map;
  }, [assignments]);

  // Real headcount per SRF.
  //
  // Every SRF gets one blank placeholder row auto-inserted into
  // srf_manpower on creation (workerName: ""), regardless of type — that's
  // a backend default, not a real worker. Monthly Manpower SRFs add real
  // named rows on top of it, so filtering the blank one out gives the
  // correct count there. Support Services SRFs never add named rows at
  // all — headcount for those lives as `pax` on each manpowerRows entry
  // instead, a completely different field — so when there are no real
  // named workers, fall back to summing manpowerRows pax (each row counts
  // as at least 1 if pax wasn't set).
  //
  // An **additional** SRF counts as nobody. It names people the month's main
  // SRF already covers — an OT-only SRF is the same crew working longer, not
  // a second crew — so counting it would put every one of them on the chart
  // twice and inflate both the daily totals and the peak. It keeps its row and
  // its bar, because the work is real and worth seeing on the timeline; it
  // simply contributes no headcount. Zero here rather than a filter on
  // `visibleSrfs`, so the one number the badge shows is the same number the
  // totals add up.
  const paxCountBySrf = useMemo(() => {
    const map = new Map<number, number>();
    for (const srf of visibleSrfs) {
      if (srf.isAdditionalSrf) {
        map.set(srf.id, 0);
        continue;
      }
      const realWorkers = (assignmentsBySrf.get(srf.id) ?? []).filter(
        (w) => (w.workerName || "").trim() !== "",
      );
      if (realWorkers.length > 0) {
        map.set(srf.id, realWorkers.length);
        continue;
      }
      const rowsPax = (srf.manpowerRows ?? []).reduce(
        (sum, r) => sum + (r.pax && r.pax > 0 ? r.pax : 1),
        0,
      );
      map.set(srf.id, rowsPax);
    }
    return map;
  }, [visibleSrfs, assignmentsBySrf]);

  // Total headcount active on each day — sums, across every visible SRF
  // whose date range covers that day, how many workers are assigned to it.
  // Additional SRFs pass through at zero, by way of `paxCountBySrf`.
  const dailyHeadcount = useMemo(() => {
    return days.map((d) => {
      let count = 0;
      for (const srf of visibleSrfs) {
        const start = parseDate(srf.dateStart);
        const end = parseDate(srf.dateEnd);
        if (start && end && d >= start && d <= end) {
          count += paxCountBySrf.get(srf.id) ?? 0;
        }
      }
      return count;
    });
  }, [days, visibleSrfs, paxCountBySrf]);
  const peakHeadcount =
    dailyHeadcount.length > 0 ? Math.max(...dailyHeadcount) : 0;

  const handleSave = useCallback(
    (id: number) => {
      const patch = editing[id];
      if (!patch) return;
      updateMut.mutate({ id, data: patch });
      setEditing((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast({ title: "Worker updated" });
    },
    [editing, updateMut, toast],
  );

  const handleAdd = useCallback(
    (srfId: number) => {
      if (!newWorker.workerName.trim()) return;
      createMut.mutate({
        srfId,
        data: { ...newWorker, hourlyRate: newWorker.hourlyRate || "0" },
      });
      setNewWorker({ workerName: "", position: "", hourlyRate: "" });
      setAddingFor(null);
      toast({ title: "Worker added" });
    },
    [newWorker, createMut, toast],
  );

  const monthLabel = viewAll ? "All months" : format(viewMonth, "MMMM yyyy");

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          {!viewAll && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setViewMonth((m) => subMonths(m, 1))}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="flex items-center gap-1.5 text-sm font-medium min-w-[140px] justify-center">
                <Calendar className="w-4 h-4 text-muted-foreground" />
                {monthLabel}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setViewMonth((m) => addMonths(m, 1))}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant={viewAll ? "default" : "outline"}
            onClick={() => setViewAll((v) => !v)}
            className="gap-1.5"
          >
            {viewAll ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
            {viewAll ? "View by month" : "View all"}
          </Button>
          {jobTypes.length > 0 && (
            <Select value={jobTypeFilter} onValueChange={setJobTypeFilter}>
              <SelectTrigger className="h-8 w-[160px] text-xs gap-1">
                <Filter className="w-3.5 h-3.5 text-muted-foreground" />
                <SelectValue placeholder="Filter job type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All job types</SelectItem>
                {jobTypes.map((jt) => (
                  <SelectItem key={jt} value={jt}>
                    {jt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {srfTypes.length > 0 && (
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="h-8 w-[150px] text-xs gap-1">
                <Filter className="w-3.5 h-3.5 text-muted-foreground" />
                <SelectValue placeholder="Filter type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {srfTypes.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <Badge variant="secondary" className="text-[11px]">
          {visibleSrfs.length} SRF{visibleSrfs.length !== 1 ? "s" : ""} ·{" "}
          {assignments?.length ?? 0} worker
          {assignments?.length !== 1 ? "s" : ""}
        </Badge>
      </div>

      {/* Content */}
      {assignmentsLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : visibleSrfs.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground text-sm">
          <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          No SRFs with date ranges for this period.
        </div>
      ) : (
        <div className="border rounded-xl overflow-hidden bg-card">
          <div className="overflow-x-auto">
            <div className="min-w-max">
              {/* Header row: day labels */}
              <div className="flex sticky top-0 z-10">
                {/* SRF label column */}
                <div
                  className={`${LABEL_W} shrink-0 bg-muted/40 border-r border-b p-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground sticky left-0 z-20`}
                >
                  SRF / Description
                </div>
                {/* Day columns */}
                {days.map((d) => {
                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                  return (
                    <div
                      key={d.toISOString()}
                      className={`shrink-0 border-r border-b text-center text-[10px] py-1 ${isWeekend ? "bg-muted/30 text-muted-foreground/60" : "bg-muted/20"}`}
                      style={{ width: DAY_W }}
                    >
                      <div className="font-semibold">{format(d, "dd")}</div>
                      <div className="text-[9px] opacity-70">
                        {format(d, "EEE")}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* SRF rows */}
              {visibleSrfs.map((srf, srfIndex) => {
                const color = srfColor(srfIndex, visibleSrfs.length);
                const srfWorkers = assignmentsBySrf.get(srf.id) ?? [];
                const paxCount = paxCountBySrf.get(srf.id) ?? 0;
                const start = parseDate(srf.dateStart);
                const end = parseDate(srf.dateEnd);
                const barStart =
                  start && days.length > 0
                    ? Math.max(
                        0,
                        days.findIndex((d) => d >= start),
                      )
                    : -1;
                const rawEndIdx =
                  end && days.length > 0 ? days.findIndex((d) => d > end) : -1;
                const barEnd =
                  rawEndIdx === -1 ? days.length - 1 : rawEndIdx - 1;
                const barW =
                  barStart >= 0 && barEnd >= barStart
                    ? (barEnd - barStart + 1) * DAY_W
                    : 0;

                const isExpanded = expanded.has(srf.id);

                return (
                  <div key={srf.id} className="flex border-b last:border-b-0">
                    {/* Left: SRF info + workers (collapsible) */}
                    <div
                      className={`${LABEL_W} shrink-0 border-r p-2 sticky left-0 bg-card z-10`}
                    >
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpanded((prev) => {
                              const next = new Set(prev);
                              if (next.has(srf.id)) next.delete(srf.id);
                              else next.add(srf.id);
                              return next;
                            })
                          }
                          className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-semibold text-primary truncate">
                              {srf.srfReference ||
                                srf.quotationNo ||
                                `#${srf.id}`}
                            </p>
                            {srf.requester?.trim() && (
                              <span
                                className="text-[10px] text-muted-foreground truncate"
                                title={`Requester: ${srf.requester}`}
                              >
                                ({srf.requester.trim()})
                              </span>
                            )}
                            {/* Never both: an additional SRF's headcount is
                                deliberately not counted, so showing a pax
                                figure beside it would state a number the
                                totals below disagree with. */}
                            {srf.isAdditionalSrf ? (
                              <span
                                className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-500 shrink-0"
                                title="Marked as an additional SRF in Stage 1 — its people are already counted on the month's main SRF, so it adds no headcount here"
                              >
                                Additional · not counted
                              </span>
                            ) : (
                              paxCount > 0 && (
                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                                  {paxCount} pax
                                </span>
                              )
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {srf.description || "No description"}
                          </p>
                          {isExpanded && (
                            <p className="text-[10px] text-muted-foreground/70">
                              {srf.dateStart ?? "—"} → {srf.dateEnd ?? "—"}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Worker list – only when expanded. Position, Rate and
                          the action column are pinned to fixed widths so the
                          Name column keeps whatever is left over — that's what
                          `table-fixed` buys us here. */}
                      {isExpanded && (
                        <div className="space-y-1.5 mt-2">
                          {srfWorkers.length > 0 && (
                            <table className="w-full text-[10px] border-collapse border border-border table-fixed">
                              <thead>
                                <tr className="text-muted-foreground bg-muted/40">
                                  <th className="text-left font-medium px-2 py-1 border border-border">
                                    Name
                                  </th>
                                  <th className="text-left font-medium px-2 py-1 border border-border w-32">
                                    Position
                                  </th>
                                  <th className="text-right font-medium px-1.5 py-1 border border-border w-16">
                                    Rate/hr
                                  </th>
                                  <th className="w-12 border border-border"></th>
                                </tr>
                              </thead>
                              <tbody>
                                {srfWorkers.map((w) => (
                                  <WorkerRow
                                    key={w.id}
                                    worker={w}
                                    editing={editing[w.id]}
                                    onEdit={(patch) =>
                                      setEditing((prev) => ({
                                        ...prev,
                                        [w.id]: { ...prev[w.id], ...patch },
                                      }))
                                    }
                                    onSave={() => handleSave(w.id)}
                                    onDelete={() => {
                                      deleteMut.mutate(w.id);
                                      toast({ title: "Worker removed" });
                                    }}
                                    isSaving={updateMut.isPending}
                                  />
                                ))}
                              </tbody>
                            </table>
                          )}
                          {addingFor === srf.id ? (
                            <div className="space-y-1 rounded-md border border-dashed border-primary/40 p-1.5">
                              <Input
                                placeholder="Worker name"
                                className="h-7 text-xs"
                                value={newWorker.workerName}
                                onChange={(e) =>
                                  setNewWorker((p) => ({
                                    ...p,
                                    workerName: e.target.value,
                                  }))
                                }
                              />
                              <div className="flex gap-1.5">
                                <Input
                                  placeholder="Position"
                                  className="h-7 text-xs flex-1"
                                  value={newWorker.position}
                                  onChange={(e) =>
                                    setNewWorker((p) => ({
                                      ...p,
                                      position: e.target.value,
                                    }))
                                  }
                                />
                                <Input
                                  placeholder="Rate/hr"
                                  className="h-7 text-xs w-20"
                                  type="number"
                                  step="0.01"
                                  value={newWorker.hourlyRate}
                                  onChange={(e) =>
                                    setNewWorker((p) => ({
                                      ...p,
                                      hourlyRate: e.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="flex gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-6 text-[10px]"
                                  onClick={() => handleAdd(srf.id)}
                                  disabled={
                                    !newWorker.workerName.trim() ||
                                    createMut.isPending
                                  }
                                >
                                  <Save className="w-3 h-3 mr-1" />
                                  Save
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 text-[10px]"
                                  onClick={() => {
                                    setAddingFor(null);
                                    setNewWorker({
                                      workerName: "",
                                      position: "",
                                      hourlyRate: "",
                                    });
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setAddingFor(srf.id)}
                              className="flex items-center gap-1 text-[10px] text-primary hover:underline w-full"
                            >
                              <Plus className="w-3 h-3" /> Add worker
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right: Gantt bar area */}
                    <div
                      className="flex relative h-full"
                      style={{
                        minHeight: isExpanded
                          ? 40 + srfWorkers.length * 36
                          : 28,
                      }}
                    >
                      {days.map((d) => {
                        const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                        return (
                          <div
                            key={d.toISOString()}
                            className={`shrink-0 border-r ${isWeekend ? "bg-muted/20" : ""}`}
                            style={{ width: DAY_W }}
                          />
                        );
                      })}
                      {barStart >= 0 && barW > 0 && (
                        <div
                          className="absolute top-1.5 h-5 rounded-full text-[9px] text-white flex items-center px-1.5 overflow-hidden whitespace-nowrap shadow-sm"
                          style={{
                            left: barStart * DAY_W + 2,
                            width: barW - 4,
                            background: color.bg,
                            border: `1px solid ${color.border}`,
                          }}
                          title={`${srf.dateStart} → ${srf.dateEnd}`}
                        >
                          <Clock className="w-2.5 h-2.5 mr-1 shrink-0" />
                          {srf.dateStart && srf.dateEnd
                            ? `${format(parseDate(srf.dateStart)!, "dd/MM")} – ${format(parseDate(srf.dateEnd)!, "dd/MM")}`
                            : "No dates"}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Total row — headcount active per day, across every visible SRF */}
              <div className="flex border-t-2 border-border bg-muted/30 sticky bottom-0">
                <div
                  className={`${LABEL_W} shrink-0 border-r p-2 sticky left-0 bg-muted/30 z-10 flex items-center justify-between gap-1.5`}
                >
                  <span className="text-xs font-semibold text-foreground">
                    Total Active
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground shrink-0">
                    Peak {peakHeadcount}
                  </span>
                </div>
                <div className="flex">
                  {days.map((d, i) => {
                    const count = dailyHeadcount[i] ?? 0;
                    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                    const intensity =
                      peakHeadcount > 0 ? count / peakHeadcount : 0;
                    return (
                      <div
                        key={d.toISOString()}
                        className={`shrink-0 border-r flex items-center justify-center text-[10px] font-semibold tabular-nums ${isWeekend ? "bg-muted/40" : ""}`}
                        style={{
                          width: DAY_W,
                          height: 28,
                          backgroundColor:
                            count > 0
                              ? `hsl(210 80% 50% / ${0.1 + intensity * 0.35})`
                              : undefined,
                          color:
                            count > 0
                              ? "hsl(210 80% 30%)"
                              : "hsl(var(--muted-foreground))",
                        }}
                        title={`${format(d, "dd MMM yyyy")} — ${count} active`}
                      >
                        {count > 0 ? count : ""}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A cell you can type straight into: reads as plain table text until it is
 *  hovered or focused, so the row still scans as data rather than as a form. */
function CellInput({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <Input
      {...props}
      className={cn(
        "h-6 w-full rounded-sm border-0 bg-transparent px-1.5 shadow-none",
        // Input's base sizing is `text-base md:text-sm`; the md: half survives
        // a plain `text-xs` override, so every size here needs both halves.
        "text-[10px] md:text-[10px]",
        "hover:bg-muted/60 focus-visible:bg-background focus-visible:ring-1",
        // number inputs otherwise render spinners that crowd the narrow cell
        "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
        className,
      )}
    />
  );
}

function WorkerRow({
  worker,
  editing,
  onEdit,
  onSave,
  onDelete,
  isSaving,
}: {
  worker: SrfManpower;
  editing?: Partial<SrfManpower>;
  onEdit: (p: Partial<SrfManpower>) => void;
  onSave: () => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  // There is no edit mode any more — a row is either untouched or has unsaved
  // changes pending, and only the latter shows a Save button.
  const isDirty = !!editing;
  const saveOnEnter = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
      onSave();
    }
  };

  return (
    <tr className="hover:bg-muted/20">
      <td className="px-1 py-0.5 border border-border">
        <CellInput
          className="text-[11px] md:text-[11px] font-semibold"
          value={editing?.workerName ?? worker.workerName}
          onChange={(e) => onEdit({ workerName: e.target.value })}
          onKeyDown={saveOnEnter}
          placeholder="Name"
          title={worker.workerName}
        />
      </td>
      <td className="px-1 py-0.5 border border-border">
        <CellInput
          className="text-muted-foreground"
          value={editing?.position ?? (worker.position || "")}
          onChange={(e) => onEdit({ position: e.target.value })}
          onKeyDown={saveOnEnter}
          placeholder="Position"
        />
      </td>
      <td className="px-1 py-0.5 border border-border">
        <CellInput
          className="text-right tabular-nums text-muted-foreground"
          type="number"
          step="0.01"
          value={editing?.hourlyRate ?? (worker.hourlyRate || "")}
          onChange={(e) => onEdit({ hourlyRate: e.target.value })}
          onKeyDown={saveOnEnter}
          placeholder="—"
        />
      </td>
      <td className="px-1 py-0.5 border border-border">
        <div className="flex items-center justify-end gap-2 pr-1">
          {isDirty && (
            <button
              type="button"
              onClick={onSave}
              disabled={isSaving}
              title="Save changes"
              className="text-emerald-600 hover:text-emerald-700"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            title="Remove worker"
            className="text-muted-foreground hover:text-red-600 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}
