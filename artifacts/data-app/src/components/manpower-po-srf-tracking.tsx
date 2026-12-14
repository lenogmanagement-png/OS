import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Filter, X } from "lucide-react";
import { activeInMonth, leaverLabel } from "@workspace/db/manpower-activity";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type SrfLite = {
  id: number;
  type: string | null;
  // Matched by name below rather than by id — see the note on `lookup`.
  manpowerRows?: { position: string; name?: string | null }[] | null;
  dateStart?: string | null;
  srfDate?: string | null;
  poNo?: string | null;
  srfReference?: string | null;
  quotationNo?: string | null;
  cancelled?: boolean | null;
  /** An extra SRF for the month — OT-only, usually. Shown, badged, after the main one. */
  isAdditionalSrf?: boolean | null;
};

/** One SRF a person is on in a month, with the three numbers it carries. */
type TrackedSrf = {
  srfId: number;
  quotationNo: string | null;
  srfReference: string | null;
  poNo: string | null;
  isAdditional: boolean;
};

/** Shared empty result, so an unmatched cell is not a new array each render. */
const EMPTY: TrackedSrf[] = [];
// `name` is optional to match the generated Manpower type, where it is
// `name?: string | null`. Declaring it required here made every real
// Manpower[] fail to assign.
type ManpowerLite = {
  id: number;
  name?: string | null;
  position: string;
  status?: string | null;
  /** Day after the last working day (YYYY-MM-DD), when there is one. */
  inactiveFrom?: string | null;
  inactiveSource?: string | null;
};

function monthKeyOf(srf: SrfLite): string | null {
  const raw = srf.dateStart || srf.srfDate;
  if (!raw) return null;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "YYYY-MM" for a stored date string, or null when blank/unparseable. */
function monthKeyOfDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", {
    month: "short",
    year: "numeric",
  });
}

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Each of PO / SRF / Quotation filters independently on whether the number
 *  exists in any visible month — "none" is as useful as "has" here, since the
 *  point of the tracker is spotting the months nobody raised a PO for. */
type Availability = "any" | "has" | "none";

function matchesAvailability(filter: Availability, present: boolean): boolean {
  if (filter === "any") return true;
  return filter === "has" ? present : !present;
}

function AvailabilityFilter({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Availability;
  onChange: (v: Availability) => void;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Availability)}>
      <SelectTrigger
        className={`h-8 w-[130px] text-xs gap-1 ${value !== "any" ? "border-primary/50 text-primary" : ""}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="any">{label}: Any</SelectItem>
        <SelectItem value="has">Has {label}</SelectItem>
        <SelectItem value="none">No {label}</SelectItem>
      </SelectContent>
    </Select>
  );
}

/** The three numbers tracked per SRF, one sub-column each under a month. */
const TRACKED_FIELDS: {
  label: string;
  get: (e: TrackedSrf) => string | null;
}[] = [
  { label: "Quo", get: (e) => e.quotationNo },
  { label: "SRF", get: (e) => e.srfReference },
  { label: "PO", get: (e) => e.poNo },
];

/**
 * One number in a month's sub-column. A missing number still prints a dash
 * — an empty cell would read as "not loaded" rather than "nothing raised",
 * and spotting the latter is the whole point of the tracker. A present one
 * opens the SRF it came from.
 */
function TrackedValue({
  value,
  label,
  additional,
  onOpen,
}: {
  value: string | null;
  label: string;
  additional: boolean;
  onOpen: () => void;
}) {
  return (
    <div className="flex items-center justify-center gap-1 leading-5">
      {value ? (
        <button
          type="button"
          onClick={onOpen}
          title={`Open ${label} — opens the SRF this came from`}
          className="text-primary hover:underline decoration-dotted"
        >
          {value}
        </button>
      ) : (
        <span className="text-muted-foreground/50">—</span>
      )}
      {additional && (
        <span className="rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-600 dark:text-amber-500">
          Add'l
        </span>
      )}
    </div>
  );
}

export default function ManpowerPoSrfTracking({
  manpower,
  srfs,
  contractStartDate,
  contractEndDate,
}: {
  manpower: ManpowerLite[];
  srfs: SrfLite[];
  /** The tracker's first column is this month; nothing earlier is shown. */
  contractStartDate?: string | null;
  contractEndDate?: string | null;
}) {
  const [, setLocation] = useLocation();
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [quoFilter, setQuoFilter] = useState<Availability>("any");
  const [srfFilter, setSrfFilter] = useState<Availability>("any");
  const [poFilter, setPoFilter] = useState<Availability>("any");

  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const nextKey = shiftMonth(currentKey, 1);

  // Additional SRFs used to be excluded here. They were excluded because a
  // cell could only show one SRF, and an additional one — an extra SRF raised
  // against people the month's main SRF already covers, usually OT-only —
  // would have displaced the SRF that actually carries the month. A cell now
  // shows every SRF a person is on, so there is nothing left to displace and
  // hiding them would only lose the OT paperwork. They are sorted last and
  // badged instead, so "which one carries the month" is still readable.
  const monthlySrfs = useMemo(
    () => srfs.filter((s) => s.type === "Monthly Manpower" && !s.cancelled),
    [srfs],
  );

  // person id -> month key -> every SRF that month put them on
  //
  // Matched by name, not id: Stage 1's Manpower Details table (manpowerRows)
  // only ever saves the selected person's name as a string — there is no
  // manpower id stored on the SRF row to join against directly. The field
  // this used to key off, monthlyManpowerIds, is never written by either
  // the form or the API, so it was always empty. Name matching is what
  // Stage 1 actually gives us; it's a real limitation if two different
  // active people ever share an identical name, in which case both would
  // be credited for the same SRF/PO/quotation. Worth a proper id-based
  // link later if that turns out to matter in practice.
  //
  // A person legitimately lands on more than one SRF in a month — an OT-only
  // additional SRF beside the main one, or a re-raised SRF — and each carries
  // its own quotation, SRF reference and PO. This used to keep the first match
  // and drop the rest, which quietly hid a PO that had genuinely been raised.
  // Every match is kept now; the cell stacks them.
  const lookup = useMemo(() => {
    const map = new Map<number, Map<string, TrackedSrf[]>>();
    for (const s of monthlySrfs) {
      const mk = monthKeyOf(s);
      if (!mk) continue;
      const rowNames = new Set(
        (s.manpowerRows ?? [])
          .map((r) => (r.name || "").trim().toLowerCase())
          .filter(Boolean),
      );
      if (rowNames.size === 0) continue;
      for (const person of manpower) {
        const personName = (person.name || "").trim().toLowerCase();
        if (!personName || !rowNames.has(personName)) continue;
        const byMonth = map.get(person.id) ?? new Map<string, TrackedSrf[]>();
        const list = byMonth.get(mk) ?? [];
        list.push({
          srfId: s.id,
          quotationNo: s.quotationNo || null,
          srfReference: s.srfReference || null,
          poNo: s.poNo || null,
          isAdditional: !!s.isAdditionalSrf,
        });
        byMonth.set(mk, list);
        map.set(person.id, byMonth);
      }
    }
    // The SRF carrying the month reads first; additional ones follow. Ties
    // break on id so the order is stable rather than however the children
    // happened to come back from the API.
    for (const byMonth of map.values()) {
      for (const list of byMonth.values()) {
        list.sort(
          (a, b) =>
            Number(a.isAdditional) - Number(b.isAdditional) || a.srfId - b.srfId,
        );
      }
    }
    return map;
  }, [monthlySrfs, manpower]);

  // Every month of the contract so far, from its start month. The last
  // column is next month (so the month about to be raised is always on
  // screen) — or the contract's end month if it has already ended — pushed
  // later if an SRF is dated beyond that. With no start date on the contract
  // it starts at the earliest SRF instead, or at the current month.
  const monthKeys = useMemo(() => {
    const dataKeys = monthlySrfs
      .map(monthKeyOf)
      .filter((k): k is string => !!k)
      .sort();
    const startKey =
      monthKeyOfDate(contractStartDate) ?? dataKeys[0] ?? currentKey;
    const endKey = monthKeyOfDate(contractEndDate);
    let last = endKey && endKey < nextKey ? endKey : nextKey;
    const latestData = dataKeys[dataKeys.length - 1];
    if (latestData && latestData > last) last = latestData;
    if (last < startKey) last = startKey;
    const keys: string[] = [];
    for (let k = startKey; k <= last; k = shiftMonth(k, 1)) keys.push(k);
    return keys;
  }, [monthlySrfs, contractStartDate, contractEndDate, currentKey, nextKey]);

  // Everyone Active in at least one month the table spans. A leaver keeps
  // their row, and their months, up to their last working day
  // (`activeInMonth`, lib/db/src/manpowerActivity.ts); someone made Inactive
  // with no date is left out, as before.
  const activeManpower = useMemo(
    () => manpower.filter((m) => monthKeys.some((mk) => activeInMonth(m, mk))),
    [manpower, monthKeys],
  );

  /** Every SRF this person is on in this month, in reading order. */
  function cellFor(personId: number, monthKey: string): TrackedSrf[] {
    return lookup.get(personId)?.get(monthKey) ?? EMPTY;
  }

  // The dropdown offers exactly the months the table spans.
  const monthOptions = monthKeys;

  // Picking a month narrows the table to that single column; otherwise it
  // shows the whole range.
  const visibleMonthKeys = useMemo(
    () => (monthFilter === "all" ? monthKeys : [monthFilter]),
    [monthFilter, monthKeys],
  );

  // Availability is judged across the visible months only, so it always
  // answers the question the columns on screen are asking.
  const rows = useMemo(() => {
    // Only the months on screen in which the person still worked count.
    const shown = activeManpower.filter((m) =>
      visibleMonthKeys.some((mk) => activeInMonth(m, mk)),
    );
    if (quoFilter === "any" && srfFilter === "any" && poFilter === "any") {
      return shown;
    }
    return shown.filter((m) => {
      const cells = visibleMonthKeys
        .filter((mk) => activeInMonth(m, mk))
        .flatMap((mk) => cellFor(m.id, mk));
      return (
        matchesAvailability(
          quoFilter,
          cells.some((c) => !!c.quotationNo),
        ) &&
        matchesAvailability(
          srfFilter,
          cells.some((c) => !!c.srfReference),
        ) &&
        matchesAvailability(
          poFilter,
          cells.some((c) => !!c.poNo),
        )
      );
    });
    // cellFor reads `lookup`, which is what actually changes the outcome.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeManpower,
    visibleMonthKeys,
    lookup,
    quoFilter,
    srfFilter,
    poFilter,
  ]);

  const openSrf = (id: number) => setLocation(`/contracts/${id}/edit`);

  const filtersActive =
    monthFilter !== "all" ||
    quoFilter !== "any" ||
    srfFilter !== "any" ||
    poFilter !== "any";

  function clearFilters() {
    setMonthFilter("all");
    setQuoFilter("any");
    setSrfFilter("any");
    setPoFilter("any");
  }

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">
            PO / SRF by Month
            <span className="ml-2 text-xs text-muted-foreground font-normal">
              ({rows.length}
              {rows.length !== activeManpower.length
                ? ` of ${activeManpower.length}`
                : ""}{" "}
              {activeManpower.length === 1 ? "person" : "people"})
            </span>
          </h3>
        </div>

        <div className="flex items-center gap-2 flex-wrap px-4 py-2 border-b bg-card">
          <Select value={monthFilter} onValueChange={setMonthFilter}>
            <SelectTrigger
              className={`h-8 w-[170px] text-xs gap-1 ${monthFilter !== "all" ? "border-primary/50 text-primary" : ""}`}
            >
              <Filter className="w-3.5 h-3.5 opacity-60" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All months shown</SelectItem>
              {monthOptions.map((mk) => (
                <SelectItem key={mk} value={mk}>
                  {monthLabel(mk)}
                  {mk === currentKey ? " (current)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <AvailabilityFilter
            label="Quo"
            value={quoFilter}
            onChange={setQuoFilter}
          />
          <AvailabilityFilter
            label="SRF"
            value={srfFilter}
            onChange={setSrfFilter}
          />
          <AvailabilityFilter
            label="PO"
            value={poFilter}
            onChange={setPoFilter}
          />

          {filtersActive && (
            <button
              onClick={clearFilters}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors px-1.5 py-1"
            >
              <X className="w-3 h-3" />
              Clear
            </button>
          )}
        </div>

        {activeManpower.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            No active manpower to track yet.
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            <p>No manpower matches these filters.</p>
            <button
              onClick={clearFilters}
              className="text-primary underline text-xs mt-2"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {/* Bordered grid in the SRF list's style: each month is a group
                of Quo / SRF / PO sub-columns. A person on several SRFs in a
                month gets one line per SRF, in the same order in all three
                sub-columns, so a line reads straight across. */}
            <table className="text-[11px] whitespace-nowrap border-collapse [&_th]:border [&_th]:border-border/60 [&_td]:border [&_td]:border-border/60">
              <thead className="bg-muted">
                <tr>
                  <th
                    rowSpan={2}
                    className="text-left px-3 py-2 font-semibold text-muted-foreground sticky left-0 z-10 bg-muted"
                  >
                    Name
                  </th>
                  {visibleMonthKeys.map((mk) => (
                    <th
                      key={mk}
                      colSpan={3}
                      className={`text-center px-2 py-1.5 font-semibold ${mk === currentKey ? "text-primary" : "text-muted-foreground"}`}
                    >
                      {monthLabel(mk)}
                      {mk === currentKey ? " (current)" : ""}
                    </th>
                  ))}
                </tr>
                <tr>
                  {visibleMonthKeys.flatMap((mk) =>
                    TRACKED_FIELDS.map((f) => (
                      <th
                        key={`${mk}-${f.label}`}
                        className="text-center px-2 py-1 font-semibold text-muted-foreground min-w-[90px]"
                      >
                        {f.label}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((m, idx) => (
                  <tr
                    key={m.id}
                    className={idx % 2 === 1 ? "bg-muted/20" : undefined}
                  >
                    <td className="px-3 py-1.5 align-top sticky left-0 z-10 bg-card">
                      <div className="font-medium leading-tight">
                        {m.name || "—"}
                      </div>
                      <div className="text-[10px] text-muted-foreground font-normal leading-tight mt-0.5">
                        {m.position || "—"}
                      </div>
                      {leaverLabel(m) && (
                        <div className="text-[10px] font-medium leading-tight mt-0.5 text-amber-700">
                          {leaverLabel(m)}
                        </div>
                      )}
                    </td>
                    {visibleMonthKeys.flatMap((mk) => {
                      const entries = cellFor(m.id, mk);
                      const worked = activeInMonth(m, mk);
                      return TRACKED_FIELDS.map((f) => (
                        <td
                          key={`${mk}-${f.label}`}
                          className={`px-2 py-1.5 text-center align-top ${worked ? "" : "bg-muted/60"}`}
                          title={worked ? undefined : "Left before this month"}
                        >
                          {entries.length === 0 ? (
                            <span className="text-muted-foreground/50">
                              {worked ? "—" : "Left"}
                            </span>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {entries.map((entry) => (
                                <TrackedValue
                                  key={entry.srfId}
                                  value={f.get(entry)}
                                  label={f.label}
                                  // The badge rides on the SRF number, the
                                  // one column that names the SRF itself.
                                  additional={
                                    f.label === "SRF" && entry.isAdditional
                                  }
                                  onOpen={() => openSrf(entry.srfId)}
                                />
                              ))}
                            </div>
                          )}
                        </td>
                      ));
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
