import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Users,
  BadgeCheck,
  AlertCircle,
  XCircle,
  Layers,
  Link2Off,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
  Cell as RCell,
  LabelList,
} from "recharts";
import {
  SectionHeader,
  ReportCard,
  ChartCard,
  KpiRow,
  KpiTile,
  CardTitle,
  StatusBadge,
} from "@/components/report-ui";
import { useAccents, tooltipStyle, gridStyle, axisTick } from "@/lib/chart-palette";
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

  /** Cell counts per status, for the distribution bar. */
  const statusCounts = useMemo(() => {
    if (!data) return [];
    const counts: Record<string, number> = {};
    for (const p of data.people) {
      for (const c of Object.values(p.cells)) {
        counts[c.status] = (counts[c.status] ?? 0) + 1;
      }
    }
    return (Object.keys(CELL) as CompetencyStatus[])
      .map((k) => ({ name: CELL[k].label, status: k, value: counts[k] ?? 0 }))
      .filter((r) => r.value > 0);
  }, [data]);

  /**
   * Everything that needs a renewal, compulsory first — the matrix shows the
   * whole picture but buries the handful of cells anyone can act on today.
   */
  const actionRequired = useMemo(() => {
    if (!data) return [];
    const moduleName = new Map(data.modules.map((m) => [m.id, m.short_name ?? m.name]));
    const out: {
      person: string;
      role: string | null;
      module: string;
      status: CompetencyStatus;
      compulsory: boolean;
    }[] = [];
    for (const p of data.people) {
      for (const [id, c] of Object.entries(p.cells)) {
        if (c.status !== "expired" && c.status !== "expiring") continue;
        out.push({
          person: p.fullName,
          role: p.role,
          module: moduleName.get(Number(id)) ?? `Module ${id}`,
          status: c.status,
          compulsory: c.requirement === "C",
        });
      }
    }
    return out.sort((a, b) => {
      if (a.compulsory !== b.compulsory) return a.compulsory ? -1 : 1;
      if (a.status !== b.status) return a.status === "expired" ? -1 : 1;
      return a.person.localeCompare(b.person);
    });
  }, [data]);

  if (isLoading || !data) {
    return (
      <div className="p-6 max-w-[1700px] mx-auto">
        <p className="text-sm text-muted-foreground">Loading competency matrix…</p>
      </div>
    );
  }

  const s = data.summary;
  const expiredCount = actionRequired.filter((a) => a.status === "expired").length;
  const expiringCount = actionRequired.filter((a) => a.status === "expiring").length;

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
        <KpiTile
          label="Personnel"
          value={s.people}
          sub={`Across ${data.modules.length} modules`}
          accent="teal"
          icon={<Users className="w-3.5 h-3.5" />}
        />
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
          icon={<BadgeCheck className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Expiring Soon"
          value={expiringCount}
          sub={`Renewal within ${s.horizonDays} days`}
          accent={expiringCount > 0 ? "amber" : "green"}
          icon={<AlertCircle className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Expired"
          value={expiredCount}
          sub="Immediate renewal needed"
          accent={expiredCount > 0 ? "red" : "green"}
          icon={<XCircle className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Compulsory Cells"
          value={s.compulsoryCells}
          sub={`${s.compliantCells} compliant`}
          accent="blue"
          icon={<Layers className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Unlinked Modules"
          value={s.unlinkedModules}
          sub="No HRMS course yet"
          accent={s.unlinkedModules > 0 ? "orange" : "green"}
          icon={<Link2Off className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <ChartCard
          title="Competency Cells by Status"
          height={230}
          table={
            <table className="w-full text-xs">
              <tbody>
                {statusCounts.map((r) => (
                  <tr key={r.status}>
                    <td className="px-2.5 py-2 border-b">{r.name}</td>
                    <td className="px-2.5 py-2 border-b text-right tabular-nums">
                      {r.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          {statusCounts.length === 0 ? (
            <div className="h-full grid place-items-center px-6">
              <p className="text-xs text-muted-foreground text-center">
                No competency cells resolved yet.
              </p>
            </div>
          ) : (
            <ResponsiveContainer>
              <BarChart data={statusCounts} layout="vertical" margin={{ top: 4, right: 32, left: 92, bottom: 4 }}>
                <CartesianGrid {...gridStyle} horizontal={false} />
                <XAxis type="number" tick={axisTick} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={{ ...axisTick, fontSize: 9 }} width={90} />
                <RTooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
                <Bar dataKey="value" name="Cells" radius={[0, 4, 4, 0]} maxBarSize={18}>
                  {statusCounts.map((r) => (
                    <RCell
                      key={r.status}
                      fill={accents[CELL[r.status].accent as keyof typeof accents]}
                    />
                  ))}
                  <LabelList dataKey="value" position="right" style={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ReportCard
          title={`Action Required — ${actionRequired.length} ${actionRequired.length === 1 ? "entry" : "entries"}`}
          bodyClassName="max-h-[230px] overflow-y-auto"
        >
          {actionRequired.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-14">
              Nothing expired or expiring — every resolved cell is current.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {actionRequired.map((a, i) => (
                <div
                  key={i}
                  className="border rounded-lg px-3 py-2 bg-muted/40 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium truncate">{a.person}</p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {a.module}
                      {a.compulsory ? " · compulsory" : ""}
                    </p>
                  </div>
                  <StatusBadge status={a.status === "expired" ? "Expired" : "Expiring"} />
                </div>
              ))}
            </div>
          )}
        </ReportCard>
      </div>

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
