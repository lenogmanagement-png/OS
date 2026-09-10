import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ReportCard } from "@/components/report-ui";
import { cn } from "@/lib/utils";
import {
  listWeeklyActivities,
  weeklyActivityMeta,
} from "@/lib/hse-weekly-activities-api";
import { listToolboxMeetings } from "@/lib/toolbox-api";
import { listInspections } from "@/lib/inspection-api";
import { listAwarenessPrograms } from "@/lib/hse-awareness-api";
import {
  activityState,
  buildCalendarCells,
  toDateKey,
  WEEKDAYS,
  type ActivityState,
} from "@/lib/hse-activity-state";

/**
 * The Monthly Activity Schedule, read-only, at dashboard size.
 *
 * The full calendar on pages/hse-weekly-activity.tsx is the place to plan and
 * edit; this one answers a narrower question — what was planned this month and
 * what actually happened — so a day is a row of status dots rather than a
 * stack of chips. At a third of the dashboard's width a truncated activity
 * title would show about five characters, which is worse than nothing;
 * the full detail lives in each dot's tooltip and one click away on the page.
 *
 * Colour here is status, not activity type: on a dashboard "what was missed"
 * is the actionable fact. The schedule page keeps type as its colour channel.
 */

/** Which month the calendar is showing. Only ever this one or the last one. */
type MonthChoice = "last" | "this";

const DOT: Record<ActivityState, string> = {
  done: "bg-emerald-500",
  pending: "bg-amber-500",
  missed: "bg-red-500",
  none: "bg-slate-400",
};

const DOT_LABEL: Record<ActivityState, string> = {
  done: "done and closed",
  pending: "not done yet",
  missed: "missed or still open",
  none: "no module to check against",
};

/** How many dots fit on one line of a dashboard-width day cell. */
const MAX_DOTS = 4;

export function HsePlanningCalendar({ className }: { className?: string }) {
  const [, setLocation] = useLocation();
  // Opens on the current month, and follows the clock — the cursor is derived
  // from today rather than stored, so a session left open overnight into a new
  // month shows the new month, not a stale one.
  const [choice, setChoice] = useState<MonthChoice>("this");

  const { data: activities } = useQuery({
    queryKey: ["hse-weekly-activities"],
    queryFn: listWeeklyActivities,
  });
  // The three modules a planned activity can be satisfied by — the same
  // sources the schedule page checks against.
  const { data: toolboxMeetings } = useQuery({
    queryKey: ["toolbox-meetings"],
    queryFn: listToolboxMeetings,
  });
  const { data: inspections } = useQuery({
    queryKey: ["inspections"],
    queryFn: listInspections,
  });
  const { data: awarenessPrograms } = useQuery({
    queryKey: ["hse-awareness-programs"],
    queryFn: listAwarenessPrograms,
  });

  const today = new Date();
  const todayKey = toDateKey(today);
  const cursor = useMemo(() => {
    const base = new Date(today.getFullYear(), today.getMonth(), 1);
    if (choice === "last") base.setMonth(base.getMonth() - 1);
    return { year: base.getFullYear(), month: base.getMonth() };
  }, [choice, todayKey]);

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleString(
    "default",
    { month: "long", year: "numeric" },
  );
  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;

  const monthActivities = (activities ?? []).filter((a) =>
    a.activityDate.startsWith(monthPrefix),
  );

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, typeof monthActivities>();
    monthActivities.forEach((a) => {
      map.set(a.activityDate, [...(map.get(a.activityDate) ?? []), a]);
    });
    return map;
  }, [activities, monthPrefix]);

  const stateOf = (a: (typeof monthActivities)[number]) =>
    activityState(a, { toolboxMeetings, inspections, awarenessPrograms, todayKey });

  const tally = monthActivities.reduce(
    (acc, a) => {
      acc[stateOf(a)]++;
      return acc;
    },
    { done: 0, pending: 0, missed: 0, none: 0 } as Record<ActivityState, number>,
  );

  const cells = buildCalendarCells(cursor.year, cursor.month);

  return (
    <ReportCard
      title="Planning Calendar"
      className={cn("flex flex-col", className)}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <p className="font-display text-[11px] font-bold uppercase tracking-[0.12em] truncate">
          {monthLabel}
        </p>
        {/* Two months only, as a segmented pair rather than arrows: there is
            nowhere else to go from here, and a chevron would imply there is. */}
        <div className="flex rounded-md border overflow-hidden shrink-0">
          {(
            [
              ["last", "Last month"],
              ["this", "This month"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setChoice(value)}
              className={cn(
                "px-2 py-1 text-[10px] font-medium transition-colors",
                choice === value
                  ? "bg-primary text-primary-foreground"
                  : "bg-transparent text-muted-foreground hover:bg-muted",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((d) => (
          <div
            key={d}
            className="text-center font-display text-[9px] font-bold uppercase tracking-[0.1em] text-muted-foreground"
          >
            {d.slice(0, 1)}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={i} className="min-h-[44px]" />;
          const key = toDateKey(date);
          const dayActivities = activitiesByDate.get(key) ?? [];
          const isToday = key === todayKey;
          const shown = dayActivities.slice(0, MAX_DOTS);
          const extra = dayActivities.length - shown.length;
          return (
            <div
              key={i}
              role={dayActivities.length ? "button" : undefined}
              tabIndex={dayActivities.length ? 0 : undefined}
              onClick={() => dayActivities.length && setLocation("/hse/weekly-activity")}
              onKeyDown={(e) => {
                if (dayActivities.length && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  setLocation("/hse/weekly-activity");
                }
              }}
              title={
                dayActivities.length
                  ? dayActivities
                      .map((a) =>
                        [
                          key,
                          a.activityTime,
                          `${a.activity} (${weeklyActivityMeta(a.activityType).label})`,
                          DOT_LABEL[stateOf(a)],
                        ]
                          .filter(Boolean)
                          .join(" — "),
                      )
                      .join("\n")
                  : undefined
              }
              className={cn(
                "min-h-[44px] rounded-md border p-1 flex flex-col gap-1",
                isToday ? "border-primary bg-primary/[0.06]" : "bg-muted/30",
                dayActivities.length &&
                  "cursor-pointer transition-colors hover:border-primary/60 hover:bg-primary/[0.04]",
              )}
            >
              <span
                className={cn(
                  "text-[10px] tabular-nums leading-none",
                  isToday ? "font-bold text-primary" : "text-muted-foreground",
                )}
              >
                {date.getDate()}
              </span>
              {shown.length > 0 && (
                <span className="flex items-center gap-[3px] flex-wrap">
                  {shown.map((a) => (
                    <span
                      key={a.id}
                      className={cn("h-1.5 w-1.5 rounded-full", DOT[stateOf(a)])}
                      aria-hidden
                    />
                  ))}
                  {extra > 0 && (
                    <span className="text-[9px] leading-none text-muted-foreground">
                      +{extra}
                    </span>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* The legend doubles as the month's tally — the same three states, each
          with how many of them there are, so the dots below and the numbers
          above can't drift apart. */}
      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2.5">
        {(
          [
            ["done", "Done"],
            ["pending", "Pending"],
            ["missed", "Missed"],
          ] as const
        ).map(([state, label]) => (
          <span
            key={state}
            className="flex items-center gap-1.5 text-[10px] text-muted-foreground"
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", DOT[state])} />
            {label} <span className="tabular-nums font-medium">{tally[state]}</span>
          </span>
        ))}
        {monthActivities.length === 0 && (
          <span className="text-[10px] text-muted-foreground">
            Nothing planned this month.
          </span>
        )}
      </div>
    </ReportCard>
  );
}
