import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown, ChevronUp, Filter, X } from "lucide-react";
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
};

function monthKeyOf(srf: SrfLite): string | null {
  const raw = srf.dateStart || srf.srfDate;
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

function TrackedNumber({
  label,
  value,
  srfId,
  onOpen,
}: {
  label: string;
  value: string | null;
  srfId: number | null;
  onOpen: (srfId: number) => void;
}) {
  if (!value || srfId == null) {
    return (
      <div className="flex items-center justify-between gap-2 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
        <span className="font-semibold">{label}</span>
        <span>—</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(srfId)}
      title={`Open ${label} — opens the SRF this came from`}
      className="w-full flex items-center justify-between gap-2 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 transition-colors text-left"
    >
      <span className="font-semibold shrink-0">{label}</span>
      <span className="truncate underline decoration-dotted">{value}</span>
    </button>
  );
}

/**
 * The Quo / SRF / PO trio for a single SRF. `entry` is null for a month the
 * person is on no SRF at all, which still prints the three dashes — an empty
 * cell would read as "not loaded" rather than "nothing raised", and spotting
 * the latter is the whole point of the tracker.
 */
function SrfNumbers({
  entry,
  onOpen,
}: {
  entry: TrackedSrf | null;
  onOpen: (srfId: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      {entry?.isAdditional && (
        <span className="self-start rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-600 dark:text-amber-500">
          Additional
        </span>
      )}
      <TrackedNumber
        label="Quo"
        value={entry?.quotationNo ?? null}
        srfId={entry?.srfId ?? null}
        onOpen={onOpen}
      />
      <TrackedNumber
        label="SRF"
        value={entry?.srfReference ?? null}
        srfId={entry?.srfId ?? null}
        onOpen={onOpen}
      />
      <TrackedNumber
        label="PO"
        value={entry?.poNo ?? null}
        srfId={entry?.srfId ?? null}
        onOpen={onOpen}
      />
    </div>
  );
}

export default function ManpowerPoSrfTracking({
  manpower,
  srfs,
}: {
  manpower: ManpowerLite[];
  srfs: SrfLite[];
}) {
  const [, setLocation] = useLocation();
  const [expanded, setExpanded] = useState(false);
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

  const activeManpower = useMemo(
    () => manpower.filter((m) => (m.status || "Active") === "Active"),
    [manpower],
  );

  // Default: current + next month. Expanded: also the 6 months before that.
  const monthKeys = useMemo(() => {
    const base = [currentKey, nextKey];
    if (!expanded) return base;
    const past = Array.from({ length: 6 }, (_, i) =>
      shiftMonth(currentKey, -6 + i),
    );
    return [...past, ...base];
  }, [expanded, currentKey, nextKey]);

  /** Every SRF this person is on in this month, in reading order. */
  function cellFor(personId: number, monthKey: string): TrackedSrf[] {
    return lookup.get(personId)?.get(monthKey) ?? EMPTY;
  }

  // Every month that has data, plus current and next so the dropdown always
  // offers the two the table opens on.
  const monthOptions = useMemo(() => {
    const set = new Set<string>([currentKey, nextKey]);
    for (const s of monthlySrfs) {
      const mk = monthKeyOf(s);
      if (mk) set.add(mk);
    }
    return Array.from(set).sort();
  }, [monthlySrfs, currentKey, nextKey]);

  // Picking a month narrows the table to that single column; otherwise the
  // expand toggle decides the range.
  const visibleMonthKeys = useMemo(
    () => (monthFilter === "all" ? monthKeys : [monthFilter]),
    [monthFilter, monthKeys],
  );

  // Availability is judged across the visible months only, so it always
  // answers the question the columns on screen are asking.
  const rows = useMemo(() => {
    if (quoFilter === "any" && srfFilter === "any" && poFilter === "any") {
      return activeManpower;
    }
    return activeManpower.filter((m) => {
      const cells = visibleMonthKeys.flatMap((mk) => cellFor(m.id, mk));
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
          {/* The expand toggle only means anything while the month range is
              in play — a single picked month ignores it entirely. */}
          {monthFilter === "all" && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted transition-colors"
            >
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              {expanded ? "Show current + next only" : "Show previous months"}
            </button>
          )}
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
            <table className="text-xs whitespace-nowrap">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted/50">
                    Name
                  </th>
                  {visibleMonthKeys.map((mk) => (
                    <th
                      key={mk}
                      className="text-center px-3 py-2 font-semibold text-muted-foreground"
                    >
                      {monthLabel(mk)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((m, idx) => (
                  <tr
                    key={m.id}
                    className={`border-t border-border ${idx % 2 === 1 ? "bg-muted/20" : ""}`}
                  >
                    <td className="px-3 py-2 align-top sticky left-0 bg-card">
                      <div className="font-medium leading-tight">
                        {m.name || "—"}
                      </div>
                      <div className="text-[10px] text-muted-foreground font-normal leading-tight mt-0.5">
                        {m.position || "—"}
                      </div>
                    </td>
                    {visibleMonthKeys.map((mk) => {
                      const entries = cellFor(m.id, mk);
                      return (
                        <td
                          key={mk}
                          className="px-2 py-2 text-center align-top"
                        >
                          <div className="flex flex-col gap-1.5 w-32 mx-auto">
                            {entries.length === 0 ? (
                              <SrfNumbers
                                entry={null}
                                onOpen={openSrf}
                              />
                            ) : (
                              entries.map((entry, i) => (
                                <div
                                  key={entry.srfId}
                                  className={
                                    i > 0
                                      ? "pt-1.5 border-t border-dashed border-border"
                                      : undefined
                                  }
                                >
                                  <SrfNumbers
                                    entry={entry}
                                    onOpen={openSrf}
                                  />
                                </div>
                              ))
                            )}
                          </div>
                        </td>
                      );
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
