import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  SectionHeader,
  ReportCard,
  KpiRow,
  KpiTile,
  CardTitle,
} from "@/components/report-ui";
import { useAccents } from "@/lib/chart-palette";
import {
  getCompetencyMatrix,
  type CompetencyStatus,
} from "@/lib/hse-ms-api";

/**
 * Cell rendering. Every status carries a glyph as well as a colour — the
 * matrix is dense enough that colour alone would be unreadable for anyone who
 * cannot separate the hues, and "expired" versus "valid" is exactly the
 * distinction that must not depend on that.
 */
const CELL: Record<CompetencyStatus, { glyph: string; label: string; accent: string }> = {
  valid: { glyph: "✓", label: "Valid", accent: "green" },
  expiring: { glyph: "!", label: "Expiring", accent: "amber" },
  expired: { glyph: "✕", label: "Expired", accent: "red" },
  pending: { glyph: "◐", label: "In progress", accent: "blue" },
  missing: { glyph: "—", label: "Not held", accent: "orange" },
  unlinked: { glyph: "?", label: "No course linked", accent: "purple" },
};

export default function HseCompetencyPage() {
  const accents = useAccents();
  const [search, setSearch] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["hse-competency-matrix"],
    queryFn: getCompetencyMatrix,
  });

  const people = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.people;
    return data.people.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        (p.role ?? "").toLowerCase().includes(q) ||
        (p.empCode ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  // Only modules some person actually has a cell for — the full 56-column grid
  // is unreadable and mostly empty for any given crew.
  const visibleModules = useMemo(() => {
    if (!data) return [];
    const used = new Set<number>();
    for (const p of data.people) {
      for (const k of Object.keys(p.cells)) used.add(Number(k));
    }
    return data.modules.filter((m) => used.has(m.id));
  }, [data]);

  if (isLoading || !data) {
    return (
      <div className="p-6 max-w-[1700px] mx-auto">
        <p className="text-sm text-muted-foreground">Loading competency matrix…</p>
      </div>
    );
  }

  const s = data.summary;

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <BookOpen className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          Training and Competency
        </h1>
        <Badge variant="outline" className="text-[10px]">
          Derived from HRMS training
        </Badge>
      </div>

      <SectionHeader>Competency Overview</SectionHeader>

      <KpiRow>
        <KpiTile label="Personnel" value={s.people} accent="teal" />
        <KpiTile
          label="Compliance"
          value={s.complianceRate != null ? `${s.complianceRate}%` : "—"}
          sub="Compulsory modules held"
          accent={
            s.complianceRate == null
              ? "blue"
              : s.complianceRate >= 90
                ? "green"
                : s.complianceRate >= 70
                  ? "amber"
                  : "red"
          }
        />
        <KpiTile label="Compulsory Cells" value={s.compulsoryCells} accent="blue" />
        <KpiTile label="Compliant" value={s.compliantCells} accent="green" />
        <KpiTile label="Modules" value={data.modules.length} accent="purple" />
        <KpiTile
          label="Unlinked Modules"
          value={s.unlinkedModules}
          sub="No HRMS course yet"
          accent={s.unlinkedModules > 0 ? "orange" : "green"}
        />
      </KpiRow>

      {s.unlinkedModules > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {s.unlinkedModules} of {data.modules.length} modules have no HRMS
          course linked to them, so no one's status can be resolved for those.
          They show as "?" rather than being assumed valid — link each module to
          the course that satisfies it to fill them in.
        </p>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, code, role…"
          className="h-9 max-w-xs"
        />
        <div className="flex gap-3 flex-wrap text-[10px] text-muted-foreground">
          {Object.entries(CELL).map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span
                className="inline-flex w-4 h-4 items-center justify-center rounded font-bold"
                style={{
                  color: accents[v.accent as keyof typeof accents],
                  border: `1px solid ${accents[v.accent as keyof typeof accents]}`,
                }}
              >
                {v.glyph}
              </span>
              {v.label}
            </span>
          ))}
        </div>
      </div>

      <ReportCard
        title={`Matrix — ${people.length} personnel × ${visibleModules.length} modules`}
        bodyClassName="overflow-auto max-h-[620px] -mx-4 px-4"
      >
        {people.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-10">
            {data.people.length === 0
              ? "No competency records yet. The matrix fills in once employees have a position matching a role in the requirement matrix, and HRMS training records for the linked courses."
              : "No one matches that search."}
          </p>
        ) : (
          <table className="border-collapse text-xs" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 bg-muted border-b-2 px-2.5 py-2 text-left font-display text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  Personnel
                </th>
                {visibleModules.map((m) => (
                  <th
                    key={m.id}
                    title={m.name}
                    className="sticky top-0 z-10 bg-muted border-b-2 px-1 py-2 text-[9px] font-semibold text-muted-foreground"
                    style={{ writingMode: "vertical-rl", height: 140 }}
                  >
                    {m.short_name ?? m.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.employeeId} className="hover:bg-primary/[0.06]">
                  <td className="sticky left-0 z-10 bg-card border-b px-2.5 py-1.5 whitespace-nowrap">
                    <div className="font-medium">{p.fullName}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {p.role ?? "No position set"}
                    </div>
                  </td>
                  {visibleModules.map((m) => {
                    const cell = p.cells[m.id];
                    if (!cell) {
                      return <td key={m.id} className="border-b text-center text-muted-foreground/30">·</td>;
                    }
                    const v = CELL[cell.status];
                    return (
                      <td
                        key={m.id}
                        className="border-b text-center"
                        title={`${m.name} — ${v.label}${cell.requirement === "C" ? " (compulsory)" : cell.requirement === "O" ? " (optional)" : ""}`}
                      >
                        <span
                          className="inline-flex w-5 h-5 items-center justify-center rounded font-bold text-[10px]"
                          style={{
                            color: accents[v.accent as keyof typeof accents],
                            border:
                              cell.requirement === "C"
                                ? `1px solid ${accents[v.accent as keyof typeof accents]}`
                                : "1px solid transparent",
                          }}
                        >
                          {v.glyph}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ReportCard>

      <div className="space-y-1">
        <CardTitle>How this is derived</CardTitle>
        <p className="text-[10px] text-muted-foreground">
          Nothing on this page is stored as competency data. Each HSE module
          points at the HRMS course that satisfies it, and every cell is
          resolved from that person's HRMS training record — expired past its
          expiry date, expiring within {s.horizonDays} days, valid otherwise.
          A bordered cell is compulsory for that role; an unbordered one is
          optional. Compliance counts only the compulsory cells, so holding an
          extra certificate neither flatters nor penalises the figure.
        </p>
      </div>
    </div>
  );
}
