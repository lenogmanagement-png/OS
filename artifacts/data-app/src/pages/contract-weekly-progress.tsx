import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FileDown,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClassicStyle } from "@/lib/style-scope";
import {
  greenRamp,
  SheetLegend,
  SheetMoneyCard,
  SheetPanel,
  SheetPanelTitle,
  useSheetPalette,
  type SheetPalette,
} from "@/components/commercial-sheet-kit";
import {
  CommercialDarkReport,
  Sheet,
  Panel,
  PanelTitle,
  MYR as darkMoney,
  CANVAS_W,
  INK,
  LINE,
  MUTED as DARK_MUTED,
  TEAL,
} from "@/components/commercial-dark-report";
import { CommercialDashboard, MultiSelectFilter } from "@/pages/dashboard";
import {
  getPendingPo,
  getNextMonthPo,
  type NextMonthPo,
  getWeeklyProgress,
  shiftWeeks,
  weekStartOf,
  type PendingPoRow,
  type WeeklyProgress,
} from "@/lib/weekly-progress-api";
import logoUrl from "@assets/Lenog Company Header (Labuan)_page-0001 - Copy111.jpg";

/**
 * Weekly Contract Progress Update.
 *
 * Pages in the Commercial Summary Dashboard's styling and exported as
 * its dark landscape sheets, in this order:
 *
 *   1. Weekly Summary — SRFs closed, SCs submitted and payments received in
 *      the Saturday–Friday week, by day and by contract.
 *   2. Pending PO — SRFs with no PO No. whose job is running or starts within
 *      five days.
 *   3. Overall Summary — the dashboard's own Overview, embedded (not copied),
 *      so the two can never drift apart.
 *   4. Next Month PO — active manpower's PO/SRF coverage for next month, per
 *      contract, and who is still missing one (the PO/SRF Tracker's rule).
 *
 *   5. Cumulative Amounts — closure, SC and paid invoice amounts by month.
 *
 * One contract filter drives every page; the selected contracts are listed in
 * the page's header line and in every exported sheet's header.
 */

const BG = "hsl(var(--background))";
const PANEL = "hsl(var(--card))";
const BORDER = "hsl(var(--border))";
const TEXT = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";

type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
  parentContractId: number | null;
};

const contractName = (c: ContractOption) =>
  c.description || c.ctrNumber || `ID ${c.id}`;

const dayLabel = (iso: string, opts?: Intl.DateTimeFormatOptions) =>
  new Date(iso + "T00:00:00").toLocaleDateString(
    "en-MY",
    opts ?? { day: "numeric", month: "short", year: "numeric" },
  );

const weekdayLabel = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-MY", {
    weekday: "short",
    day: "numeric",
  });

const money = (n: number) => "RM " + Math.round(n).toLocaleString("en-MY");

/**
 * A contract's short code for the weekly charts: the bracketed tag its title
 * starts with ("[OS1] Term Contract…" → "OS1"). Two contracts can share a CTR
 * number (OS1/OS2, WS1/WS2), so the tag is what tells their bars apart. Falls
 * back to the CTR number, then the id, for a title without one.
 */
function contractCode(r: {
  description: string | null;
  ctrNumber: string | null;
  contractId: number;
}): string {
  const tag = r.description?.match(/^\s*\[([^\]]+)\]/)?.[1]?.trim();
  return tag || r.ctrNumber || `#${r.contractId}`;
}

/** The three weekly measures, in the order they happen to an SRF. */
const MEASURES = [
  { key: "closed", label: "Closed", count: "closureCount", amount: "closureAmount" },
  { key: "sc", label: "SC Submitted", count: "scCount", amount: "scAmount" },
  { key: "paid", label: "Paid", count: "paidCount", amount: "paidAmount" },
] as const;

/** Pending PO rows per exported sheet — the table has ~620px under the header. */
const PENDING_PO_ROWS_PER_SHEET = 24;

export default function ContractWeeklyProgress() {
  return (
    <ClassicStyle>
      <WeeklyProgressPage />
    </ClassicStyle>
  );
}

function WeeklyProgressPage() {
  const sheet = useSheetPalette();
  const [contractIds, setContractIds] = useState<string[]>([]);
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [reportOpen, setReportOpen] = useState(false);

  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts"],
    queryFn: async () => (await fetch("/api/dashboard/contracts")).json(),
    staleTime: 60_000,
  });
  const contractOptions = (contracts.data ?? []).filter(
    (c) => !c.parentContractId,
  );
  const selectedNames = contractIds
    .map((id) => contractOptions.find((c) => String(c.id) === id))
    .filter((c): c is ContractOption => !!c)
    .map(contractName);

  const weekly = useQuery({
    queryKey: ["weekly-progress", "with-calendar-cumulative", weekStart, contractIds.join(",")],
    queryFn: () => getWeeklyProgress(weekStart, contractIds),
    placeholderData: keepPreviousData,
  });
  const pendingPo = useQuery({
    queryKey: ["weekly-progress", "pending-po", contractIds.join(",")],
    queryFn: () => getPendingPo(contractIds),
    placeholderData: keepPreviousData,
  });

  // Next month by default; the page's arrows move it.
  const [poMonth, setPoMonth] = useState<string | undefined>(undefined);
  const nextMonthPo = useQuery({
    queryKey: ["weekly-progress", "next-month-po", contractIds.join(","), poMonth ?? ""],
    queryFn: () => getNextMonthPo(contractIds, poMonth),
    placeholderData: keepPreviousData,
  });

  const w = weekly.data;
  const weekText = w
    ? `Sat ${dayLabel(w.weekStart, { day: "numeric", month: "short" })} – Fri ${dayLabel(w.weekEnd)}`
    : "";
  const thisWeek = weekStartOf(new Date());

  return (
    <div className="min-h-full dot-grid-bg" style={{ backgroundColor: BG }}>
      <div className="max-w-[1900px] mx-auto p-5 space-y-4">
        {/* Title box, as the dashboard's. */}
        <div
          className="rounded-xl border flex items-center justify-between px-5 py-3 gap-4 flex-wrap"
          style={{ backgroundColor: PANEL, borderColor: BORDER }}
        >
          <h1 className="text-lg font-bold tracking-wide" style={{ color: TEXT }}>
            Weekly Contract Progress Update
          </h1>
          <img src={logoUrl} alt="Lenog" className="h-8 object-contain" />
        </div>

        {/* Scope line and controls. */}
        <div className="flex items-end gap-2 flex-wrap justify-between">
          <div className="text-[11px] space-y-0.5 min-w-0" style={{ color: MUTED }}>
            <p>
              <span className="font-semibold" style={{ color: TEXT }}>
                {weekText || "Loading week…"}
              </span>{" "}
              (Saturday to Friday)
            </p>
            <p className="max-w-[900px]">
              {selectedNames.length === 0
                ? "All contracts"
                : `${selectedNames.length} contract${selectedNames.length === 1 ? "" : "s"}: ${selectedNames.join("  ·  ")}`}
            </p>
          </div>
          <div className="flex items-end gap-2 flex-wrap">
            <MultiSelectFilter
              label="Contract"
              placeholder="All Contracts"
              options={contractOptions.map((c) => ({
                value: String(c.id),
                label: contractName(c),
              }))}
              selected={contractIds}
              onChange={setContractIds}
            />
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-medium" style={{ color: MUTED }}>
                Week
              </span>
              <div
                className="flex items-center gap-1 border rounded-md px-1 h-[30px]"
                style={{ borderColor: BORDER, backgroundColor: PANEL }}
              >
                <button
                  className="p-1 rounded hover:bg-muted/50"
                  onClick={() => setWeekStart((s) => shiftWeeks(s, -1))}
                  title="Previous week"
                >
                  <ChevronLeft className="w-3.5 h-3.5" style={{ color: TEXT }} />
                </button>
                <input
                  type="date"
                  value={weekStart}
                  onChange={(e) =>
                    e.target.value &&
                    setWeekStart(weekStartOf(new Date(e.target.value + "T00:00:00")))
                  }
                  className="bg-transparent text-[11px] outline-none"
                  style={{ color: TEXT }}
                  title="Any day in the week"
                />
                <button
                  className="p-1 rounded hover:bg-muted/50 disabled:opacity-30"
                  onClick={() => setWeekStart((s) => shiftWeeks(s, 1))}
                  disabled={weekStart >= thisWeek}
                  title="Next week"
                >
                  <ChevronRight className="w-3.5 h-3.5" style={{ color: TEXT }} />
                </button>
              </div>
            </div>
            <button
              onClick={() => setReportOpen(true)}
              className="flex items-center gap-1.5 text-[10px] border rounded-md px-2.5 py-1.5 h-[30px] transition-colors"
              style={{ borderColor: BORDER, color: TEXT, backgroundColor: PANEL }}
              title="Export the weekly report as dark landscape sheets"
              disabled={weekly.isFetching || !w || weekly.isError}
            >
              <FileDown className="w-3 h-3" /> Export Report
            </button>
          </div>
        </div>

        <Tabs defaultValue="weekly" className="w-full">
          <TabsList className="h-auto min-h-9 flex-wrap">
            <TabsTrigger value="weekly" className="text-xs px-3">
              Weekly Summary
            </TabsTrigger>
            <TabsTrigger value="pending-po" className="text-xs px-3">
              Pending PO
              {pendingPo.data ? ` (${pendingPo.data.rows.length})` : ""}
            </TabsTrigger>
            <TabsTrigger value="overall" className="text-xs px-3">
              Overall Summary
            </TabsTrigger>
            <TabsTrigger value="next-month-po" className="text-xs px-3">
              Next Month PO
              {nextMonthPo.data ? ` (${nextMonthPo.data.missing.length})` : ""}
            </TabsTrigger>
            <TabsTrigger value="cumulative" className="text-xs px-3">
              Cumulative Amounts
            </TabsTrigger>
          </TabsList>

          <TabsContent value="weekly" className="mt-3">
            {!w ? (
              <Loading />
            ) : (
              <WeeklySummary w={w} p={sheet} />
            )}
          </TabsContent>

          <TabsContent value="pending-po" className="mt-3">
            {!pendingPo.data ? (
              <Loading />
            ) : (
              <PendingPoPanel data={pendingPo.data} p={sheet} />
            )}
          </TabsContent>

          <TabsContent value="overall" className="mt-3">
            <CommercialDashboard embedded overviewOnly contractIds={contractIds} />
          </TabsContent>

          <TabsContent value="next-month-po" className="mt-3">
            {!nextMonthPo.data ? (
              <Loading />
            ) : (
              <NextMonthPoPanel
                data={nextMonthPo.data}
                p={sheet}
                onMonth={(delta) =>
                  setPoMonth(shiftMonth(nextMonthPo.data!.month, delta))
                }
              />
            )}
          </TabsContent>
          <TabsContent value="cumulative" className="mt-3">
            {weekly.isError ? (
              <p className="text-sm text-destructive py-10 text-center">Could not load cumulative amounts. Please refresh.</p>
            ) : !w ? <Loading /> : (
              <SheetPanel p={sheet}>
                <SheetPanelTitle p={sheet}>Cumulative Amounts</SheetPanelTitle>
                <CumulativeContent w={w} p={sheet} />
              </SheetPanel>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <CommercialDarkReport
        open={reportOpen}
        onOpenChange={setReportOpen}
        headline="WEEKLY CONTRACT PROGRESS UPDATE"
        description='Weekly Summary, Pending PO, Overall Summary, Next Month PO and Cumulative Amounts as dark landscape sheets. Use "Save as PDF" in the print dialog.'
        filters={{ contractId: contractIds.join(",") }}
        title={selectedNames.length === 1 ? selectedNames[0] : undefined}
        contractNames={selectedNames}
        sheets={["one"]}
        sheetOneSubject="OVERALL SUMMARY"
        extraSheetsFirst
        extraSheets={
          w && pendingPo.data
            ? [
                <WeeklySheet key="weekly" w={w} weekText={weekText} />,
                ...pendingPoSheets(pendingPo.data),
              ]
            : []
        }
        trailingSheets={
          [
            ...(nextMonthPo.data ? nextMonthPoSheets(nextMonthPo.data) : []),
            ...(w ? [<CumulativeSheet key="cumulative" w={w} />] : []),
          ]
        }
      />
    </div>
  );
}

const CUMULATIVE_LINES = [
  { key: "scAmount", label: "SC Amount", colour: TEAL, dash: undefined },
  { key: "closureAmount", label: "SRF Closed Amount", colour: "#D99A20", dash: "8 4" },
  { key: "paidAmount", label: "Paid Amount", colour: "#5795E5", dash: "3 3" },
] as const;

function CumulativeContent({ w, p, forPrint = false }: {
  w: WeeklyProgress;
  p: Pick<SheetPalette, "ink" | "muted" | "line">;
  forPrint?: boolean;
}) {
  if (!w.cumulative || w.cumulative.series.some((row) => !row.date)) {
    return (
      <p role="alert" style={{ color: p.muted, padding: "40px 0", textAlign: "center" }}>
        Cumulative data is unavailable. Refresh the report to load the latest data.
      </p>
    );
  }
  const { series, totalMonths } = w.cumulative;
  // Retain a compact monthly summary while the graph plots every calendar day.
  const monthlyRows = [...new Map(series.map((row) => [row.month, row])).values()];
  const monthTicks = series.filter((row, index) => index === 0 || row.month !== series[index - 1].month).map((row) => row.date);
  const compactMoney = (value: number) =>
    `RM ${Intl.NumberFormat("en-MY", { notation: "compact", maximumFractionDigits: 1 }).format(value)}`;
  const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-MY", { month: "short", year: "2-digit" });
  const chart = (
    <LineChart
      width={forPrint ? CANVAS_W - 52 : undefined}
      height={forPrint ? 350 : undefined}
      data={series}
      margin={{ top: 20, right: 28, bottom: 10, left: 24 }}
    >
      <CartesianGrid stroke={p.line} strokeDasharray="3 3" />
      <XAxis dataKey="date" ticks={monthTicks} tickFormatter={(date) => monthLabel(String(date).slice(0, 7))} interval={0} tick={{ fill: p.muted, fontSize: 11 }} stroke={p.line} />
      <YAxis tickFormatter={compactMoney} width={82} tick={{ fill: p.muted, fontSize: 10 }} stroke={p.line} />
      <Tooltip
        labelFormatter={(label) => dayLabel(String(label))}
        formatter={(value: number) => money(value)}
        contentStyle={{ background: forPrint ? "#131A1B" : PANEL, borderColor: p.line, color: p.ink, fontSize: 11 }}
        labelStyle={{ color: p.ink }}
      />
      {CUMULATIVE_LINES.map((line) => (
        <Line
          key={line.key}
          type="monotone"
          dataKey={line.key}
          name={line.label}
          stroke={line.colour}
          strokeWidth={2.5}
          strokeDasharray={line.dash}
          dot={false}
          activeDot={false}
          isAnimationActive={false}
        />
      ))}
    </LineChart>
  );
  return (
    <div style={{ color: p.ink, fontSize: forPrint ? 10 : 12 }}>
      <p style={{ color: p.muted, margin: "4px 0 10px" }}>
        Daily cumulative invoice amounts through {dayLabel(w.weekEnd)}. Every calendar day is included; hover the line for its date
        {totalMonths > 6 ? ` · Latest 6 of ${totalMonths} months` : ` · ${totalMonths} month${totalMonths === 1 ? "" : "s"}`}.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 18, marginBottom: 6 }}>
        {CUMULATIVE_LINES.map((line) => (
          <span key={line.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 22, borderTop: `3px ${line.dash ? "dashed" : "solid"} ${line.colour}` }} />
            {line.label}
          </span>
        ))}
      </div>
      {series.length === 0 ? (
        <p style={{ textAlign: "center", padding: "100px 0", color: p.muted }}>No dated closure, SC or payment activity for the selected contracts through this week.</p>
      ) : (
        <>
          {forPrint ? chart : <ResponsiveContainer width="100%" height={380}>{chart}</ResponsiveContainer>}
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: forPrint ? 10 : 11 }}>
            <thead>
              <tr style={{ color: p.muted }}>
                {["Month", ...CUMULATIVE_LINES.map((line) => line.label)].map((label, index) => (
                  <th key={label} style={{ padding: "5px 8px", textAlign: index === 0 ? "left" : "right", borderBottom: `1px solid ${p.line}` }}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthlyRows.map((row) => (
                <tr key={row.month}>
                  <td style={{ padding: "5px 8px", borderBottom: `1px solid ${p.line}` }}>{monthLabel(row.month)}</td>
                  {CUMULATIVE_LINES.map((line) => (
                    <td key={line.key} style={{ padding: "5px 8px", textAlign: "right", fontVariantNumeric: "tabular-nums", borderBottom: `1px solid ${p.line}` }}>{money(row[line.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p style={{ color: p.muted, fontSize: forPrint ? 9 : 10, margin: "10px 0 0" }}>
        Each SRF uses the same invoice amount at closure, SC and payment. Closure uses the recorded closure date, then its status timestamp, SC date or invoice date when missing. Payments without a recorded receipt date are excluded.
      </p>
    </div>
  );
}

function CumulativeSheet({ w }: { w: WeeklyProgress }) {
  return (
    <Sheet today={new Date().toLocaleDateString("en-GB")} subject="CUMULATIVE AMOUNTS">
      <Panel style={{ flex: 1, minHeight: 0 }}>
        <PanelTitle>SC, SRF Closed and Paid — Cumulative Amounts</PanelTitle>
        <CumulativeContent w={w} p={{ ink: INK, muted: DARK_MUTED, line: LINE }} forPrint />
      </Panel>
    </Sheet>
  );
}

function Loading() {
  return (
    <div className="py-20 text-center" style={{ color: MUTED }}>
      <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading…
    </div>
  );
}

/* ── Page 2 on screen ─────────────────────────────────────────────────── */

function WeeklySummary({ w, p }: { w: WeeklyProgress; p: SheetPalette }) {
  const ramp = greenRamp(3, p);
  const colour = { closed: ramp[0], sc: ramp[1], paid: ramp[2] } as const;
  const active = w.rows.filter(
    (r) => r.closureCount + r.scCount + r.paidCount > 0,
  );
  const byContract = active.map((r) => ({
    name: contractCode(r),
    fullName: r.description || r.ctrNumber || `#${r.contractId}`,
    closed: r.closureCount,
    sc: r.scCount,
    paid: r.paidCount,
  }));
  const daily = w.daily.map((d) => ({ ...d, label: weekdayLabel(d.date) }));
  const axis = { fontSize: 10, fill: p.muted } as const;
  const legend = MEASURES.map((m) => ({ name: m.label, colour: colour[m.key] }));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <SheetMoneyCard
          p={p}
          label={`Closed this week · ${w.totals.closureCount} SRF`}
          value={money(w.totals.closureAmount)}
          icon={CheckCircle2}
        />
        <SheetMoneyCard
          p={p}
          label={`SC submitted this week · ${w.totals.scCount} SRF`}
          value={money(w.totals.scAmount)}
          icon={FileCheck2}
        />
        <SheetMoneyCard
          p={p}
          label={`Paid this week · ${w.totals.paidCount} SRF`}
          value={money(w.totals.paidAmount)}
          icon={Wallet}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <SheetPanel p={p}>
          <SheetPanelTitle p={p}>By Day (Saturday – Friday)</SheetPanelTitle>
          <SheetLegend p={p} items={legend} />
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 16, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={p.line} vertical={false} />
                <XAxis dataKey="label" tick={axis} stroke={p.line} />
                <YAxis allowDecimals={false} tick={axis} stroke={p.line} />
                <Tooltip cursor={{ fill: "transparent" }} />
                {MEASURES.map((m) => (
                  <Bar key={m.key} dataKey={m.key} name={m.label} fill={colour[m.key]} radius={[3, 3, 0, 0]}>
                    <LabelList dataKey={m.key} position="top" style={{ fontSize: 9, fill: p.ink }} formatter={(v: any) => (v ? v : "")} />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SheetPanel>

        <SheetPanel p={p}>
          <SheetPanelTitle p={p}>By Contract</SheetPanelTitle>
          <SheetLegend p={p} items={legend} />
          {byContract.length === 0 ? (
            <p className="text-xs text-center py-16" style={{ color: p.muted }}>
              Nothing closed, SC'd or paid this week.
            </p>
          ) : (
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byContract} margin={{ top: 16, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke={p.line} vertical={false} />
                  <XAxis dataKey="name" tick={axis} stroke={p.line} interval={0} />
                  <YAxis allowDecimals={false} tick={axis} stroke={p.line} />
                  <Tooltip
                    cursor={{ fill: "transparent" }}
                    labelFormatter={(_, items) =>
                      (items?.[0]?.payload as { fullName?: string })?.fullName ?? ""
                    }
                  />
                  {MEASURES.map((m) => (
                    <Bar key={m.key} dataKey={m.key} name={m.label} fill={colour[m.key]} radius={[3, 3, 0, 0]}>
                      <LabelList dataKey={m.key} position="top" style={{ fontSize: 9, fill: p.ink }} formatter={(v: any) => (v ? v : "")} />
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SheetPanel>
      </div>

      <SheetPanel p={p}>
        <SheetPanelTitle p={p}>Per Contract</SheetPanelTitle>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse" style={{ color: p.ink }}>
            <thead>
              <tr style={{ color: p.muted }}>
                <th className="text-left px-2 py-1.5 font-semibold" style={{ borderBottom: `1px solid ${p.line}` }}>Contract</th>
                {MEASURES.map((m) => (
                  <th key={m.key} colSpan={2} className="text-center px-2 py-1.5 font-semibold" style={{ borderBottom: `1px solid ${p.line}` }}>
                    {m.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {w.rows.map((r) => (
                <tr key={r.contractId}>
                  <td className="px-2 py-1.5" style={{ borderBottom: `1px solid ${p.line}` }}>
                    <Link href={`/contracts/${r.contractId}`} className="hover:underline">
                      {r.description || r.ctrNumber || `#${r.contractId}`}
                    </Link>
                  </td>
                  {MEASURES.map((m) => (
                    <FragmentCells key={m.key} count={r[m.count]} amount={r[m.amount]} line={p.line} muted={p.muted} />
                  ))}
                </tr>
              ))}
              <tr className="font-bold">
                <td className="px-2 py-1.5">Total</td>
                {MEASURES.map((m) => (
                  <FragmentCells key={m.key} count={w.totals[m.count]} amount={w.totals[m.amount]} line="transparent" muted={p.muted} />
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[10px] mt-2" style={{ color: p.muted }}>
          Paid counts SRFs marked Received Payment during the week; payments
          recorded before 25 Sep 2026 carry no date and are not counted.
        </p>
      </SheetPanel>
    </div>
  );
}

function FragmentCells({
  count,
  amount,
  line,
  muted,
}: {
  count: number;
  amount: number;
  line: string;
  muted: string;
}) {
  return (
    <>
      <td className="px-2 py-1.5 text-center tabular-nums" style={{ borderBottom: `1px solid ${line}`, color: count ? undefined : muted }}>
        {count}
      </td>
      <td className="px-2 py-1.5 text-right tabular-nums" style={{ borderBottom: `1px solid ${line}`, color: amount ? undefined : muted }}>
        {amount ? money(amount) : "—"}
      </td>
    </>
  );
}

/* ── Page 3 on screen ─────────────────────────────────────────────────── */

function PendingPoPanel({
  data,
  p,
}: {
  data: { today: string; horizon: string; rows: PendingPoRow[] };
  p: SheetPalette;
}) {
  return (
    <SheetPanel p={p}>
      <SheetPanelTitle p={p}>
        Pending PO ({data.rows.length}) — job ongoing or starting by{" "}
        {dayLabel(data.horizon)}
      </SheetPanelTitle>
      {data.rows.length === 0 ? (
        <p className="text-xs text-center py-10" style={{ color: p.muted }}>
          Every running or upcoming SRF has a PO.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse" style={{ color: p.ink }}>
            <thead>
              <tr style={{ color: p.muted }}>
                {["Contract", "SRF Ref", "Description", "Section", "Quotation", "Start", "End", "Status"].map((h) => (
                  <th key={h} className="text-left px-2 py-1.5 font-semibold whitespace-nowrap" style={{ borderBottom: `1px solid ${p.line}` }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-1.5 max-w-[220px] truncate" style={{ borderBottom: `1px solid ${p.line}`, color: p.muted }} title={r.contractTitle}>
                    {r.contractTitle}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap font-semibold" style={{ borderBottom: `1px solid ${p.line}`, color: p.teal }}>
                    <Link href={`/contracts/${r.id}/edit`} className="hover:underline">
                      {r.srfReference || `#${r.id}`}
                    </Link>
                  </td>
                  <td className="px-2 py-1.5 max-w-[360px] truncate" style={{ borderBottom: `1px solid ${p.line}` }} title={r.description ?? ""}>
                    {r.description || "—"}
                  </td>
                  <td className="px-2 py-1.5" style={{ borderBottom: `1px solid ${p.line}`, color: p.muted }}>
                    {r.sectionFreeText || "—"}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap" style={{ borderBottom: `1px solid ${p.line}` }}>
                    {r.quotationNo || "—"}
                    {r.quotationValue != null && (
                      <span style={{ color: p.muted }}> · {money(r.quotationValue)}</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap" style={{ borderBottom: `1px solid ${p.line}` }}>
                    {r.dateStart ? dayLabel(r.dateStart) : "—"}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap" style={{ borderBottom: `1px solid ${p.line}` }}>
                    {r.dateEnd ? dayLabel(r.dateEnd) : "—"}
                  </td>
                  <td className="px-2 py-1.5 whitespace-nowrap font-semibold" style={{ borderBottom: `1px solid ${p.line}`, color: r.status === "Ongoing" ? "#F59E0B" : p.teal }}>
                    {r.status === "Ongoing"
                      ? "Ongoing"
                      : `Starts in ${r.daysToStart} day${r.daysToStart === 1 ? "" : "s"}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[10px] mt-2 flex items-center gap-1" style={{ color: p.muted }}>
        <CalendarRange className="w-3 h-3" /> SRFs with no PO No., not closed or
        cancelled, whose job has started and is not completed (no start date
        counts as started) or starts within five days.
      </p>
    </SheetPanel>
  );
}

/* ── Pages 2 and 3 as exported sheets ─────────────────────────────────── */

const darkCell: React.CSSProperties = {
  padding: "0 6px",
  height: 20,
  borderBottom: `1px solid ${LINE}`,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontSize: 9,
};
const darkHead: React.CSSProperties = {
  ...darkCell,
  height: 22,
  fontWeight: 700,
  color: DARK_MUTED,
  textAlign: "left",
  background: "#0E1415",
};
const DARK_RAMP = { closed: "#0B6B55", sc: TEAL, paid: "#A7EBDC" } as const;

function WeeklySheet({ w, weekText }: { w: WeeklyProgress; weekText: string }) {
  const today = new Date().toLocaleDateString("en-GB");
  const daily = w.daily.map((d) => ({ ...d, label: weekdayLabel(d.date) }));
  const byContract = w.rows
    .filter((r) => r.closureCount + r.scCount + r.paidCount > 0)
    .map((r) => ({
      name: contractCode(r),
    fullName: r.description || r.ctrNumber || `#${r.contractId}`,
      closed: r.closureCount,
      sc: r.scCount,
      paid: r.paidCount,
    }));
  const axis = { fontSize: 8.5, fill: DARK_MUTED } as const;
  const bars = MEASURES.map((m) => (
    <Bar key={m.key} dataKey={m.key} name={m.label} fill={DARK_RAMP[m.key]} isAnimationActive={false} radius={[3, 3, 0, 0]}>
      <LabelList dataKey={m.key} position="top" style={{ fontSize: 8, fill: INK }} formatter={(v: any) => (v ? v : "")} />
    </Bar>
  ));
  const legend = (
    <div style={{ display: "flex", justifyContent: "center", gap: 12, fontSize: 9, color: DARK_MUTED }}>
      {MEASURES.map((m) => (
        <span key={m.key} style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: DARK_RAMP[m.key] }} />
          {m.label}
        </span>
      ))}
    </div>
  );
  const chartW = (CANVAS_W - 16 - 6) / 2 - 16;

  return (
    <Sheet today={today} subject={`WEEKLY SUMMARY · ${weekText.toUpperCase()}`}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {MEASURES.map((m) => (
          <Panel key={m.key} style={{ textAlign: "center", padding: "10px 8px" }}>
            <p style={{ fontSize: 10, color: TEAL, fontWeight: 700, margin: 0 }}>
              {m.label.toUpperCase()} THIS WEEK
            </p>
            <p style={{ fontSize: 22, fontWeight: 800, margin: "2px 0 0" }}>
              {w.totals[m.count]}{" "}
              <span style={{ fontSize: 11, color: DARK_MUTED, fontWeight: 600 }}>SRF</span>
            </p>
            <p style={{ fontSize: 12, fontWeight: 700, margin: 0, color: DARK_MUTED }}>
              {darkMoney(w.totals[m.amount])}
            </p>
          </Panel>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <Panel>
          <PanelTitle>By Day (Saturday – Friday)</PanelTitle>
          {legend}
          <BarChart width={chartW} height={230} data={daily} margin={{ top: 14, right: 6, left: -22, bottom: 0 }}>
            <CartesianGrid stroke={LINE} vertical={false} />
            <XAxis dataKey="label" tick={axis} stroke={LINE} />
            <YAxis allowDecimals={false} tick={axis} stroke={LINE} />
            {bars}
          </BarChart>
        </Panel>
        <Panel>
          <PanelTitle>By Contract</PanelTitle>
          {legend}
          {byContract.length === 0 ? (
            <p style={{ fontSize: 10, color: DARK_MUTED, textAlign: "center", paddingTop: 90 }}>
              Nothing closed, SC'd or paid this week.
            </p>
          ) : (
            <BarChart width={chartW} height={230} data={byContract} margin={{ top: 14, right: 6, left: -22, bottom: 0 }}>
              <CartesianGrid stroke={LINE} vertical={false} />
              <XAxis dataKey="name" tick={axis} stroke={LINE} interval={0} />
              <YAxis allowDecimals={false} tick={axis} stroke={LINE} />
              {bars}
            </BarChart>
          )}
        </Panel>
      </div>
      <Panel style={{ flex: 1, minHeight: 0 }}>
        <PanelTitle>Per Contract</PanelTitle>
        <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", color: INK }}>
          <colgroup>
            <col />
            {MEASURES.flatMap((m) => [<col key={`${m.key}c`} style={{ width: 56 }} />, <col key={`${m.key}a`} style={{ width: 104 }} />])}
          </colgroup>
          <thead>
            <tr>
              <th style={darkHead}>Contract</th>
              {MEASURES.map((m) => (
                <th key={m.key} colSpan={2} style={{ ...darkHead, textAlign: "center" }}>{m.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {w.rows
              .filter((r) => r.closureCount + r.scCount + r.paidCount > 0)
              .slice(0, 9)
              .map((r) => (
                <tr key={r.contractId}>
                  <td style={{ ...darkCell, color: DARK_MUTED }}>{r.description || r.ctrNumber}</td>
                  {MEASURES.map((m) => [
                    <td key={`${m.key}c`} style={{ ...darkCell, textAlign: "center" }}>{r[m.count]}</td>,
                    <td key={`${m.key}a`} style={{ ...darkCell, textAlign: "right" }}>{r[m.amount] ? darkMoney(r[m.amount]) : "—"}</td>,
                  ])}
                </tr>
              ))}
            <tr>
              <td style={{ ...darkCell, fontWeight: 800, color: TEAL, borderBottom: "none" }}>Total</td>
              {MEASURES.map((m) => [
                <td key={`${m.key}c`} style={{ ...darkCell, textAlign: "center", fontWeight: 800, borderBottom: "none" }}>{w.totals[m.count]}</td>,
                <td key={`${m.key}a`} style={{ ...darkCell, textAlign: "right", fontWeight: 800, borderBottom: "none" }}>{darkMoney(w.totals[m.amount])}</td>,
              ])}
            </tr>
          </tbody>
        </table>
      </Panel>
    </Sheet>
  );
}

function pendingPoSheets(data: {
  today: string;
  horizon: string;
  rows: PendingPoRow[];
}): React.ReactNode[] {
  const today = new Date().toLocaleDateString("en-GB");
  const pages: PendingPoRow[][] = [];
  for (let i = 0; i < data.rows.length; i += PENDING_PO_ROWS_PER_SHEET)
    pages.push(data.rows.slice(i, i + PENDING_PO_ROWS_PER_SHEET));
  if (pages.length === 0) pages.push([]);
  return pages.map((page, i) => (
    <Sheet key={`pending-po-${i}`} today={today} subject="PENDING PO">
      <Panel style={{ flex: 1, minHeight: 0 }}>
        <PanelTitle>
          {`Pending PO (${data.rows.length}) — job ongoing or starting by ${dayLabel(data.horizon)}`}
          {pages.length > 1 ? ` — page ${i + 1} of ${pages.length}` : ""}
        </PanelTitle>
        {page.length === 0 ? (
          <p style={{ fontSize: 11, color: DARK_MUTED, textAlign: "center", paddingTop: 40 }}>
            Every running or upcoming SRF has a PO.
          </p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", color: INK, marginTop: 4 }}>
            <colgroup>
              <col style={{ width: 190 }} />
              <col style={{ width: 96 }} />
              <col />
              <col style={{ width: 92 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 74 }} />
              <col style={{ width: 74 }} />
              <col style={{ width: 90 }} />
            </colgroup>
            <thead>
              <tr>
                {["Contract", "SRF Ref", "Description", "Section", "Quotation", "Start", "End", "Status"].map((h) => (
                  <th key={h} style={darkHead}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.map((r) => (
                <tr key={r.id}>
                  <td style={{ ...darkCell, color: DARK_MUTED }}>{r.contractTitle}</td>
                  <td style={{ ...darkCell, color: TEAL, fontWeight: 700 }}>{r.srfReference ?? "—"}</td>
                  <td style={darkCell}>{r.description ?? "—"}</td>
                  <td style={{ ...darkCell, color: DARK_MUTED }}>{r.sectionFreeText ?? "—"}</td>
                  <td style={darkCell}>{r.quotationNo ?? "—"}</td>
                  <td style={darkCell}>{r.dateStart ? new Date(r.dateStart).toLocaleDateString("en-GB") : "—"}</td>
                  <td style={darkCell}>{r.dateEnd ? new Date(r.dateEnd).toLocaleDateString("en-GB") : "—"}</td>
                  <td style={{ ...darkCell, fontWeight: 700, color: r.status === "Ongoing" ? "#F59E0B" : TEAL }}>
                    {r.status === "Ongoing" ? "Ongoing" : `Starts in ${r.daysToStart}d`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </Sheet>
  ));
}

/* ── Page 4: next month's PO / SRF for active manpower ────────────────── */

const monthText = (ym: string) =>
  new Date(ym + "-01T00:00:00").toLocaleDateString("en-MY", {
    month: "long",
    year: "numeric",
  });

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** The three states a person can be in for the month, in chart order. */
const COVERAGE = [
  { key: "withPo", label: "With PO" },
  { key: "srfNoPo", label: "SRF, no PO" },
  { key: "noSrf", label: "No SRF" },
] as const;

function NextMonthPoPanel({
  data,
  p,
  onMonth,
}: {
  data: NextMonthPo;
  p: SheetPalette;
  onMonth: (delta: number) => void;
}) {
  const colour = { withPo: p.teal, srfNoPo: "#F59E0B", noSrf: "#EF4444" } as const;
  const axis = { fontSize: 10, fill: p.muted } as const;
  const t = data.totals;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button
          className="p-1 rounded border hover:bg-muted/50"
          style={{ borderColor: BORDER }}
          onClick={() => onMonth(-1)}
          title="Previous month"
        >
          <ChevronLeft className="w-3.5 h-3.5" style={{ color: TEXT }} />
        </button>
        <span className="text-sm font-semibold" style={{ color: TEXT }}>
          {monthText(data.month)}
        </span>
        <button
          className="p-1 rounded border hover:bg-muted/50"
          style={{ borderColor: BORDER }}
          onClick={() => onMonth(1)}
          title="Next month"
        >
          <ChevronRight className="w-3.5 h-3.5" style={{ color: TEXT }} />
        </button>
        <span className="text-[11px]" style={{ color: MUTED }}>
          {t.active} active manpower · {t.withPo} with PO · {t.srfNoPo} SRF
          without PO · {t.noSrf} without SRF
        </span>
      </div>

      <SheetPanel p={p}>
        <SheetPanelTitle p={p}>
          PO coverage for {monthText(data.month)} — active manpower per contract
        </SheetPanelTitle>
        <SheetLegend
          p={p}
          items={COVERAGE.map((c) => ({ name: c.label, colour: colour[c.key] }))}
        />
        {data.byContract.length === 0 ? (
          <p className="text-xs text-center py-16" style={{ color: p.muted }}>
            No active manpower on the selected contracts.
          </p>
        ) : (
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byContract} margin={{ top: 16, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={p.line} vertical={false} />
                <XAxis dataKey="code" tick={axis} stroke={p.line} interval={0} />
                <YAxis allowDecimals={false} tick={axis} stroke={p.line} />
                <Tooltip
                  cursor={{ fill: "transparent" }}
                  labelFormatter={(_, items) =>
                    (items?.[0]?.payload as { title?: string })?.title ?? ""
                  }
                />
                {COVERAGE.map((c, i) => (
                  <Bar
                    key={c.key}
                    dataKey={c.key}
                    name={c.label}
                    stackId="cover"
                    fill={colour[c.key]}
                    radius={i === COVERAGE.length - 1 ? [3, 3, 0, 0] : undefined}
                  >
                    <LabelList dataKey={c.key} position="center" style={{ fontSize: 9, fill: "#fff", fontWeight: 700 }} formatter={(v: any) => (v ? v : "")} />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </SheetPanel>

      <SheetPanel p={p}>
        <SheetPanelTitle p={p}>
          Without PO for {monthText(data.month)} ({data.missing.length})
        </SheetPanelTitle>
        {data.missing.length === 0 ? (
          <p className="text-xs text-center py-10" style={{ color: p.muted }}>
            Every active manpower has a PO for the month.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse" style={{ color: p.ink }}>
              <thead>
                <tr style={{ color: p.muted }}>
                  {["Contract", "Name", "Position", "SRF", "Status"].map((h) => (
                    <th key={h} className="text-left px-2 py-1.5 font-semibold" style={{ borderBottom: `1px solid ${p.line}` }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.missing.map((m) => (
                  <tr key={m.manpowerId}>
                    <td className="px-2 py-1.5 font-semibold" style={{ borderBottom: `1px solid ${p.line}` }} title={m.contractTitle}>
                      {m.contractCode}
                    </td>
                    <td className="px-2 py-1.5" style={{ borderBottom: `1px solid ${p.line}` }}>
                      {m.name || "—"}
                    </td>
                    <td className="px-2 py-1.5" style={{ borderBottom: `1px solid ${p.line}`, color: p.muted }}>
                      {m.position}
                    </td>
                    <td className="px-2 py-1.5" style={{ borderBottom: `1px solid ${p.line}` }}>
                      {m.srfs.length === 0
                        ? "—"
                        : m.srfs.map((s, i) => (
                            <span key={s.id}>
                              {i > 0 && ", "}
                              <Link href={`/contracts/${s.id}/edit`} className="hover:underline" style={{ color: p.teal }}>
                                {s.srfReference || `#${s.id}`}
                              </Link>
                            </span>
                          ))}
                    </td>
                    <td className="px-2 py-1.5 font-semibold whitespace-nowrap" style={{ borderBottom: `1px solid ${p.line}`, color: m.status === "No SRF" ? "#EF4444" : "#F59E0B" }}>
                      {m.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[10px] mt-2" style={{ color: p.muted }}>
          Same rule as the contract PO/SRF Tracker: a person is covered when a
          Monthly Manpower SRF dated in the month lists them by name; it has a
          PO when that SRF has a PO No.
        </p>
      </SheetPanel>
    </div>
  );
}

/** Missing-PO rows per exported sheet: the first sheet also carries the chart. */
const NEXT_PO_ROWS_FIRST = 12;
const NEXT_PO_ROWS_MORE = 26;

function nextMonthPoSheets(data: NextMonthPo): React.ReactNode[] {
  const today = new Date().toLocaleDateString("en-GB");
  const colour = { withPo: TEAL, srfNoPo: "#F59E0B", noSrf: "#EF4444" } as const;
  const axis = { fontSize: 8.5, fill: DARK_MUTED } as const;
  const pages: NextMonthPo["missing"][] = [data.missing.slice(0, NEXT_PO_ROWS_FIRST)];
  for (let i = NEXT_PO_ROWS_FIRST; i < data.missing.length; i += NEXT_PO_ROWS_MORE)
    pages.push(data.missing.slice(i, i + NEXT_PO_ROWS_MORE));
  const subject = `NEXT MONTH PO · ${monthText(data.month).toUpperCase()}`;
  const t = data.totals;

  const table = (rows: NextMonthPo["missing"]) => (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", color: INK, marginTop: 4 }}>
      <colgroup>
        <col style={{ width: 70 }} />
        <col />
        <col style={{ width: 240 }} />
        <col style={{ width: 200 }} />
        <col style={{ width: 90 }} />
      </colgroup>
      <thead>
        <tr>
          {["Contract", "Name", "Position", "SRF", "Status"].map((h) => (
            <th key={h} style={darkHead}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.manpowerId}>
            <td style={{ ...darkCell, fontWeight: 700 }}>{m.contractCode}</td>
            <td style={darkCell}>{m.name || "—"}</td>
            <td style={{ ...darkCell, color: DARK_MUTED }}>{m.position}</td>
            <td style={{ ...darkCell, color: TEAL }}>
              {m.srfs.map((s) => s.srfReference || `#${s.id}`).join(", ") || "—"}
            </td>
            <td style={{ ...darkCell, fontWeight: 700, color: m.status === "No SRF" ? "#EF4444" : "#F59E0B" }}>
              {m.status}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return pages.map((rows, i) => (
    <Sheet key={`next-po-${i}`} today={today} subject={subject}>
      {i === 0 && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {[
              { label: "ACTIVE MANPOWER", value: t.active, colour: INK },
              { label: "WITH PO", value: t.withPo, colour: TEAL },
              { label: "SRF, NO PO", value: t.srfNoPo, colour: "#F59E0B" },
              { label: "NO SRF", value: t.noSrf, colour: "#EF4444" },
            ].map((k) => (
              <Panel key={k.label} style={{ textAlign: "center", padding: "8px" }}>
                <p style={{ fontSize: 10, color: TEAL, fontWeight: 700, margin: 0 }}>{k.label}</p>
                <p style={{ fontSize: 22, fontWeight: 800, margin: "2px 0 0", color: k.colour }}>{k.value}</p>
              </Panel>
            ))}
          </div>
          <Panel>
            <PanelTitle>PO coverage per contract — {monthText(data.month)}</PanelTitle>
            <div style={{ display: "flex", justifyContent: "center", gap: 12, fontSize: 9, color: DARK_MUTED }}>
              {COVERAGE.map((c) => (
                <span key={c.key} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: colour[c.key] }} />
                  {c.label}
                </span>
              ))}
            </div>
            <BarChart width={CANVAS_W - 16 - 16} height={220} data={data.byContract} margin={{ top: 14, right: 6, left: -22, bottom: 0 }}>
              <CartesianGrid stroke={LINE} vertical={false} />
              <XAxis dataKey="code" tick={axis} stroke={LINE} interval={0} />
              <YAxis allowDecimals={false} tick={axis} stroke={LINE} />
              {COVERAGE.map((c) => (
                <Bar key={c.key} dataKey={c.key} stackId="cover" fill={colour[c.key]} isAnimationActive={false}>
                  <LabelList dataKey={c.key} position="center" style={{ fontSize: 8, fill: "#fff", fontWeight: 700 }} formatter={(v: any) => (v ? v : "")} />
                </Bar>
              ))}
            </BarChart>
          </Panel>
        </>
      )}
      <Panel style={{ flex: 1, minHeight: 0 }}>
        <PanelTitle>
          {`Without PO for ${monthText(data.month)} (${data.missing.length})`}
          {pages.length > 1 ? ` — page ${i + 1} of ${pages.length}` : ""}
        </PanelTitle>
        {rows.length === 0 ? (
          <p style={{ fontSize: 11, color: DARK_MUTED, textAlign: "center", paddingTop: 30 }}>
            Every active manpower has a PO for the month.
          </p>
        ) : (
          table(rows)
        )}
      </Panel>
    </Sheet>
  ));
}
