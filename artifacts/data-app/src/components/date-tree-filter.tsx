import { useMemo, useState, useEffect } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type DayNode = { day: string; date: string }; // date = full "YYYY-MM-DD"
type MonthNode = { month: string; label: string; days: DayNode[] };
type YearNode = { year: string; months: MonthNode[] };

function buildTree(dates: string[]): YearNode[] {
  // year -> month -> day strings, built from whatever's actually in the
  // data rather than a fixed calendar — a month with no records in it
  // simply doesn't appear, same as Excel only showing dates present in
  // the column.
  const byYear = new Map<string, Map<string, Set<string>>>();
  for (const raw of dates) {
    if (!raw) continue;
    // Defensive: only "YYYY-MM-DD" (or a prefix parseable as one) is
    // trusted directly; anything else is reparsed via Date so odd
    // legacy formats don't silently disappear from the filter.
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    let y: string, mo: string, d: string;
    if (m) {
      [, y, mo, d] = m;
    } else {
      const parsed = new Date(raw);
      if (isNaN(parsed.getTime())) continue;
      y = String(parsed.getFullYear());
      mo = String(parsed.getMonth() + 1).padStart(2, "0");
      d = String(parsed.getDate()).padStart(2, "0");
    }
    const full = `${y}-${mo}-${d}`;
    if (!byYear.has(y)) byYear.set(y, new Map());
    const months = byYear.get(y)!;
    if (!months.has(mo)) months.set(mo, new Set());
    months.get(mo)!.add(full);
  }
  const years: YearNode[] = Array.from(byYear.entries())
    .sort((a, b) => Number(b[0]) - Number(a[0])) // newest year first, matches the reference
    .map(([year, months]) => ({
      year,
      months: Array.from(months.entries())
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([month, daySet]) => ({
          month,
          label: MONTH_NAMES[Number(month) - 1] ?? month,
          days: Array.from(daySet)
            .sort()
            .map((full) => ({ day: full.slice(8, 10), date: full })),
        })),
    }));
  return years;
}

type CheckState = "checked" | "unchecked" | "indeterminate";
function stateOf(all: string[], selected: Set<string>): CheckState {
  if (all.length === 0) return "unchecked";
  const n = all.filter((d) => selected.has(d)).length;
  if (n === 0) return "unchecked";
  if (n === all.length) return "checked";
  return "indeterminate";
}

/** Rows with no date at all are carried as "" — the "(Blanks)" entry. */
export const BLANK_DATE = "";

/**
 * selected === null means "no filter applied" (everything passes).
 * Once the user touches anything, it materializes into an explicit Set
 * of the exact dates that should pass — same model Excel uses: checking
 * a Year or Month is shorthand for checking every date under it.
 */
export function DateTreeFilter({
  label,
  dates,
  selected,
  onChange,
}: {
  label: string;
  dates: (string | null)[];
  selected: Set<string> | null;
  onChange: (next: Set<string> | null) => void;
}) {
  const tree = useMemo(
    () => buildTree(dates.filter((d): d is string => !!d)),
    [dates],
  );
  // Rows with nothing in the column get their own entry above the tree,
  // so "which of these has no ERP date yet?" is a tick rather than
  // something you have to eyeball down the column.
  const hasBlanks = useMemo(
    () => dates.some((d) => !d || !d.trim()),
    [dates],
  );
  const allDates = useMemo(
    () => [
      ...(hasBlanks ? [BLANK_DATE] : []),
      ...tree.flatMap((y) => y.months.flatMap((m) => m.days.map((d) => d.date))),
    ],
    [tree, hasBlanks],
  );
  const [open, setOpen] = useState(false);
  // Local draft so navigating the tree doesn't refilter the table on
  // every click — only Apply commits it, same as Excel's OK button.
  const [draft, setDraft] = useState<Set<string>>(
    () => selected ?? new Set(allDates),
  );
  const [expandedYears, setExpandedYears] = useState<Set<string>>(new Set());
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) setDraft(selected ?? new Set(allDates));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const isFiltered = selected !== null;

  function toggleYear(y: YearNode) {
    const allYearDates = y.months.flatMap((m) => m.days.map((d) => d.date));
    const state = stateOf(allYearDates, draft);
    const next = new Set(draft);
    if (state === "checked") allYearDates.forEach((d) => next.delete(d));
    else allYearDates.forEach((d) => next.add(d));
    setDraft(next);
  }
  function toggleMonth(m: MonthNode) {
    const allMonthDates = m.days.map((d) => d.date);
    const state = stateOf(allMonthDates, draft);
    const next = new Set(draft);
    if (state === "checked") allMonthDates.forEach((d) => next.delete(d));
    else allMonthDates.forEach((d) => next.add(d));
    setDraft(next);
  }
  function toggleDay(d: DayNode) {
    const next = new Set(draft);
    if (next.has(d.date)) next.delete(d.date);
    else next.add(d.date);
    setDraft(next);
  }
  function toggleAll() {
    if (draft.size === allDates.length) setDraft(new Set());
    else setDraft(new Set(allDates));
  }
  function toggleExpandYear(y: string) {
    setExpandedYears((prev) => {
      const next = new Set(prev);
      next.has(y) ? next.delete(y) : next.add(y);
      return next;
    });
  }
  function toggleExpandMonth(key: string) {
    setExpandedMonths((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }

  const selectAllState = stateOf(allDates, draft);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`shrink-0 p-0.5 rounded hover:bg-muted transition-colors ${isFiltered ? "text-primary" : "text-muted-foreground/60"}`}
          title={`Filter ${label} by date`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="start">
        <div className="px-2 py-1.5 border-b border-border text-[11px] font-semibold text-muted-foreground">
          {label}
        </div>
        {allDates.length === 0 ? (
          <div className="px-2 py-4 text-[11px] text-center text-muted-foreground">
            No dates to filter yet.
          </div>
        ) : (
          <>
            <div className="px-2 py-1.5 border-b border-border">
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <Checkbox
                  checked={
                    selectAllState === "checked"
                      ? true
                      : selectAllState === "indeterminate"
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={toggleAll}
                  className="h-3.5 w-3.5"
                />
                (Select All)
              </label>
            </div>
            <ScrollArea className="h-56">
              <div className="px-2 py-1">
                {hasBlanks && (
                  <label className="flex items-center gap-1.5 text-xs cursor-pointer py-0.5 italic text-muted-foreground">
                    <Checkbox
                      checked={draft.has(BLANK_DATE)}
                      onCheckedChange={() =>
                        setDraft((prev) => {
                          const next = new Set(prev);
                          if (next.has(BLANK_DATE)) next.delete(BLANK_DATE);
                          else next.add(BLANK_DATE);
                          return next;
                        })
                      }
                      className="h-3.5 w-3.5"
                    />
                    (Blanks)
                  </label>
                )}
                {tree.map((y) => {
                  const yearDates = y.months.flatMap((m) =>
                    m.days.map((d) => d.date),
                  );
                  const yState = stateOf(yearDates, draft);
                  const yOpen = expandedYears.has(y.year);
                  return (
                    <div key={y.year}>
                      <div className="flex items-center gap-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => toggleExpandYear(y.year)}
                          className="p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          {yOpen ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                        </button>
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer flex-1">
                          <Checkbox
                            checked={
                              yState === "checked"
                                ? true
                                : yState === "indeterminate"
                                  ? "indeterminate"
                                  : false
                            }
                            onCheckedChange={() => toggleYear(y)}
                            className="h-3.5 w-3.5"
                          />
                          {y.year}
                        </label>
                      </div>
                      {yOpen &&
                        y.months.map((m) => {
                          const monthKey = `${y.year}-${m.month}`;
                          const mDates = m.days.map((d) => d.date);
                          const mState = stateOf(mDates, draft);
                          const mOpen = expandedMonths.has(monthKey);
                          return (
                            <div key={monthKey} className="ml-4">
                              <div className="flex items-center gap-1 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => toggleExpandMonth(monthKey)}
                                  className="p-0.5 text-muted-foreground hover:text-foreground"
                                >
                                  {mOpen ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                </button>
                                <label className="flex items-center gap-1.5 text-xs cursor-pointer flex-1">
                                  <Checkbox
                                    checked={
                                      mState === "checked"
                                        ? true
                                        : mState === "indeterminate"
                                          ? "indeterminate"
                                          : false
                                    }
                                    onCheckedChange={() => toggleMonth(m)}
                                    className="h-3.5 w-3.5"
                                  />
                                  {m.label}
                                </label>
                              </div>
                              {mOpen &&
                                m.days.map((d) => (
                                  <label
                                    key={d.date}
                                    className="ml-4 flex items-center gap-1.5 text-xs cursor-pointer py-0.5"
                                  >
                                    <Checkbox
                                      checked={draft.has(d.date)}
                                      onCheckedChange={() => toggleDay(d)}
                                      className="h-3.5 w-3.5"
                                    />
                                    {d.day}
                                  </label>
                                ))}
                            </div>
                          );
                        })}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </>
        )}
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 text-[11px] px-2"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            Clear
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-6 text-[11px] px-3"
            onClick={() => {
              onChange(draft.size === allDates.length ? null : new Set(draft));
              setOpen(false);
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
