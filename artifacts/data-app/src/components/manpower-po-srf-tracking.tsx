import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Check,
  X as XIcon,
} from "lucide-react";

type SrfLite = {
  id: number;
  type: string | null;
  // Matched by name below rather than by id — see the note on `lookup`.
  manpowerRows?: { position: string; name?: string | null }[] | null;
  dateStart?: string | null;
  srfDate?: string | null;
  poNo?: string | null;
  srfReference?: string | null;
  cancelled?: boolean | null;
};
type ManpowerLite = {
  id: number;
  name: string | null;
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

export default function ManpowerPoSrfTracking({
  manpower,
  srfs,
}: {
  manpower: ManpowerLite[];
  srfs: SrfLite[];
}) {
  const [expanded, setExpanded] = useState(false);

  const now = new Date();
  const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const nextKey = shiftMonth(currentKey, 1);

  const monthlySrfs = useMemo(
    () => srfs.filter((s) => s.type === "Monthly Manpower" && !s.cancelled),
    [srfs],
  );

  // person id -> month key -> { hasSrf, hasPo }
  //
  // Matched by name, not id: Stage 1's Manpower Details table (manpowerRows)
  // only ever saves the selected person's name as a string — there is no
  // manpower id stored on the SRF row to join against directly. The field
  // this used to key off, monthlyManpowerIds, is never written by either
  // the form or the API, so it was always empty. Name matching is what
  // Stage 1 actually gives us; it's a real limitation if two different
  // active people ever share an identical name, in which case both would
  // be credited for the same SRF/PO. Worth a proper id-based link later if
  // that turns out to matter in practice.
  const lookup = useMemo(() => {
    const map = new Map<
      number,
      Map<string, { hasSrf: boolean; hasPo: boolean }>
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
        const existing = byMonth.get(mk) ?? { hasSrf: false, hasPo: false };
        byMonth.set(mk, {
          hasSrf: existing.hasSrf || !!s.srfReference,
          hasPo: existing.hasPo || !!s.poNo,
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

  const missingCurrentPo = activeManpower.filter(
    (m) => !lookup.get(m.id)?.get(currentKey)?.hasPo,
  );
  const missingNextPo = activeManpower.filter(
    (m) => !lookup.get(m.id)?.get(nextKey)?.hasPo,
  );

  function cellFor(personId: number, monthKey: string) {
    return (
      lookup.get(personId)?.get(monthKey) ?? { hasSrf: false, hasPo: false }
    );
  }

  return (
    <div className="space-y-4">
      {missingCurrentPo.length > 0 && (
        <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3 text-sm text-red-500">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            <span className="font-semibold">{missingCurrentPo.length}</span>{" "}
            {missingCurrentPo.length === 1 ? "person" : "people"} still don't
            have a PO for{" "}
            <span className="font-semibold">{monthLabel(currentKey)}</span>{" "}
            (current month):{" "}
            {missingCurrentPo.map((m) => m.name || m.position).join(", ")}
          </p>
        </div>
      )}
      {missingNextPo.length > 0 && (
        <div className="flex items-start gap-2 bg-orange-500/10 border border-orange-500/30 rounded-lg px-4 py-3 text-sm text-orange-500">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            <span className="font-semibold">{missingNextPo.length}</span>{" "}
            {missingNextPo.length === 1 ? "person" : "people"} still don't have
            a PO for{" "}
            <span className="font-semibold">{monthLabel(nextKey)}</span> (next
            month): {missingNextPo.map((m) => m.name || m.position).join(", ")}
          </p>
        </div>
      )}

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
                        <td key={mk} className="px-3 py-2 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${cell.hasSrf ? "bg-emerald-500/15 text-emerald-500" : "bg-muted text-muted-foreground"}`}
                              title="SRF"
                            >
                              {cell.hasSrf ? (
                                <Check className="w-2.5 h-2.5" />
                              ) : (
                                <XIcon className="w-2.5 h-2.5" />
                              )}{" "}
                              SRF
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${cell.hasPo ? "bg-emerald-500/15 text-emerald-500" : "bg-red-500/15 text-red-500"}`}
                              title="PO"
                            >
                              {cell.hasPo ? (
                                <Check className="w-2.5 h-2.5" />
                              ) : (
                                <XIcon className="w-2.5 h-2.5" />
                              )}{" "}
                              PO
                            </span>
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
