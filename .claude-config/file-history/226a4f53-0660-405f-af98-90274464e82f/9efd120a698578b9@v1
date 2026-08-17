import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown, ChevronUp } from "lucide-react";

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
};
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

export default function ManpowerPoSrfTracking({
  manpower,
  srfs,
}: {
  manpower: ManpowerLite[];
  srfs: SrfLite[];
}) {
  const [, setLocation] = useLocation();
  const [expanded, setExpanded] = useState(false);

  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const nextKey = shiftMonth(currentKey, 1);

  const monthlySrfs = useMemo(
    () => srfs.filter((s) => s.type === "Monthly Manpower" && !s.cancelled),
    [srfs],
  );

  // person id -> month key -> matched SRF's trackable numbers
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
  const lookup = useMemo(() => {
    const map = new Map<
      number,
      Map<
        string,
        {
          srfId: number;
          quotationNo: string | null;
          srfReference: string | null;
          poNo: string | null;
        }
      >
    >();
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
        const byMonth = map.get(person.id) ?? new Map();
        byMonth.set(mk, {
          srfId: s.id,
          quotationNo: s.quotationNo || null,
          srfReference: s.srfReference || null,
          poNo: s.poNo || null,
        });
        map.set(person.id, byMonth);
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

  function cellFor(personId: number, monthKey: string) {
    return (
      lookup.get(personId)?.get(monthKey) ?? {
        srfId: null as number | null,
        quotationNo: null as string | null,
        srfReference: null as string | null,
        poNo: null as string | null,
      }
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">PO / SRF by Month</h3>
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
        </div>
        {activeManpower.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            No active manpower to track yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-xs whitespace-nowrap">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted/50">
                    Name
                  </th>
                  {monthKeys.map((mk) => (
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
                {activeManpower.map((m, idx) => (
                  <tr
                    key={m.id}
                    className={`border-t border-border ${idx % 2 === 1 ? "bg-muted/20" : ""}`}
                  >
                    <td className="px-3 py-2 font-medium sticky left-0 bg-card">
                      {m.name || "—"}
                      <span className="text-muted-foreground font-normal">
                        {" "}
                        ({m.position})
                      </span>
                    </td>
                    {monthKeys.map((mk) => {
                      const cell = cellFor(m.id, mk);
                      return (
                        <td
                          key={mk}
                          className="px-2 py-2 text-center align-top"
                        >
                          <div className="flex flex-col gap-1 w-32 mx-auto">
                            <TrackedNumber
                              label="Quo"
                              value={cell.quotationNo}
                              srfId={cell.srfId}
                              onOpen={(id) =>
                                setLocation(`/contracts/${id}/edit`)
                              }
                            />
                            <TrackedNumber
                              label="SRF"
                              value={cell.srfReference}
                              srfId={cell.srfId}
                              onOpen={(id) =>
                                setLocation(`/contracts/${id}/edit`)
                              }
                            />
                            <TrackedNumber
                              label="PO"
                              value={cell.poNo}
                              srfId={cell.srfId}
                              onOpen={(id) =>
                                setLocation(`/contracts/${id}/edit`)
                              }
                            />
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
