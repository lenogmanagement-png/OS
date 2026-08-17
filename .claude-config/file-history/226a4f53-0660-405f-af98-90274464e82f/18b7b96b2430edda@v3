import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer, FileText, Loader2 } from "lucide-react";
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import { buildHoltSeries, HOLT_SHIFT_MONTHS } from "@/lib/forecast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { printArea } from "@/lib/print-utils";
import lenogHeader from "@/assets/lenog-header.jpg";

// Print palette. Deliberately the same hues as the on-screen dashboard so the
// report reads as the same document, but declared here as plain hex — the
// dashboard's colours come from CSS variables that don't survive printing.
const TEAL = "#1fbf9f";
const BLUE = "#4f9be0";
const ORANGE = "#f5934a";
const PURPLE = "#7c6fe0";
const GOLD = "#c9973d";
const RED = "#e85c5c";
const INK = "#1a1a1a";
const SOFT = "#6b7280";
const LINE = "#d4d4d8";

const JOB_TYPE_COLORS: Record<string, string> = {
  Corrective: ORANGE,
  Preventive: TEAL,
  Project: BLUE,
  Shutdown: PURPLE,
  Others: GOLD,
};
/** For job types the map above doesn't name — the list is user-entered. */
const FALLBACK = [TEAL, BLUE, ORANGE, PURPLE, RED, GOLD];

/** The dashboard's own summary shape — see CommercialSummary in pages/dashboard.tsx. */
type Summary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    pendingPayment: number;
    processingPayment: number;
    sentForPayment: number;
    paid: number;
    totalPoAmount: number;
    totalInvoiceAmount: number;
    pendingToScAmount: number;
    pendingPaymentAmount: number;
  };
  srfStatusDonut: { name: string; value: number }[];
  cwcStatusDonut: { name: string; value: number }[];
  scStatusDonut: { name: string; value: number }[];
  jobTypeMonthly: Record<string, number | string>[];
  poVsClaimMonthly: { month: string; poCount: number; invoiceCount: number }[];
  netTransactionMonthly: {
    month: string;
    poValue: number;
    invoiceAmount: number;
  }[];
  latestContractEndDate: string | null;
  plants: {
    plant: string;
    jobTypeAmount: { jobType: string; amount: number }[];
    poReceived: number;
  }[];
};

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", {
    month: "short",
    year: "numeric",
  });
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    // break-inside avoid keeps a section from being split across two sheets.
    <div style={{ marginTop: 18, breakInside: "avoid", pageBreakInside: "avoid" }}>
      <p
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: 0.6,
          textTransform: "uppercase",
          color: INK,
          borderBottom: `2px solid ${INK}`,
          paddingBottom: 4,
          marginBottom: 10,
        }}
      >
        {title}
      </p>
      {children}
    </div>
  );
}

function Tile({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div
      style={{
        border: `1px solid ${LINE}`,
        borderLeft: `4px solid ${color}`,
        borderRadius: 4,
        padding: "8px 10px",
      }}
    >
      <p style={{ fontSize: 9, color: SOFT, marginBottom: 3 }}>{label}</p>
      <p style={{ fontSize: 16, fontWeight: 700, color: INK }}>{value}</p>
    </div>
  );
}

// Charts are sized explicitly rather than wrapped in ResponsiveContainer.
// The container measures its parent at run time, which is what misbehaves
// when the page is handed to the printer; a fixed width and height renders
// the same SVG on screen and on paper.
const CHART_W = 986;
const AXIS = { fontSize: 9, fill: SOFT };

/** Compact ringgit, for axis ticks where a full amount would collide. */
const MYRc = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `RM${(n / 1_000_000).toFixed(1)}M`
    : Math.abs(n) >= 1000
      ? `RM${Math.round(n / 1000)}k`
      : `RM${Math.round(n)}`;

function Donut({
  data,
  colors,
}: {
  data: { name: string; value: number }[];
  colors: string[];
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) {
    return <p style={{ fontSize: 10, color: SOFT }}>No data</p>;
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <PieChart width={120} height={120}>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius={34}
          outerRadius={55}
          paddingAngle={data.length > 1 ? 2 : 0}
          stroke="none"
          isAnimationActive={false}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={colors[i % colors.length]} />
          ))}
        </Pie>
      </PieChart>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
        {data.map((d, i) => (
          <div key={d.name} style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span
              style={{
                width: 8,
                height: 8,
                background: colors[i % colors.length],
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 9, color: SOFT, flex: 1 }}>{d.name}</span>
            <span style={{ fontSize: 9, fontWeight: 700, color: INK }}>
              {d.value} ({Math.round((d.value / total) * 100)}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContractDashboardReport({
  contractId,
  contract,
  open,
  onOpenChange,
}: {
  contractId: number;
  contract: {
    ctrNumber?: string | null;
    description?: string | null;
    client?: string | null;
    contractStartDate?: string | null;
    contractEndDate?: string | null;
  };
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [generated, setGenerated] = useState(false);
  const today = new Date().toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  // Same endpoint and same contract scoping the on-screen dashboard uses, so
  // the report can never drift from what the Analysis tab shows.
  const summary = useQuery<Summary>({
    queryKey: ["dashboard", "commercial-summary", "report", contractId],
    queryFn: async () => {
      const res = await fetch(
        `/api/dashboard/commercial-summary?contractId=${contractId}`,
      );
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.json();
    },
    enabled: open,
  });

  const d = summary.data;

  const jobTypeKeys = new Set<string>();
  (d?.jobTypeMonthly ?? []).forEach((row) =>
    Object.keys(row).forEach((k) => {
      if (k !== "month") jobTypeKeys.add(k);
    }),
  );
  const jobTypes = Array.from(jobTypeKeys);

  // Every series carries a pre-formatted `label`, because the charts render
  // at a fixed size with no tick formatter to lean on for the x axis.
  const net = (d?.netTransactionMonthly ?? []).map((m) => ({
    ...m,
    label: monthLabel(m.month),
  }));

  // Identical helper to the on-screen panel's, so the printed curve and the
  // one in the Analysis tab cannot diverge.
  const forecast = buildHoltSeries(
    d?.netTransactionMonthly ?? [],
    d?.latestContractEndDate ?? null,
  ).map((r) => ({ ...r, label: monthLabel(r.month) }));

  const poVsClaim = (d?.poVsClaimMonthly ?? []).map((m) => ({
    ...m,
    label: monthLabel(m.month),
  }));

  const jobTypeRows = (d?.jobTypeMonthly ?? []).map((row) => ({
    ...row,
    label: monthLabel(String(row.month)),
  }));

  const documentContent = !d ? null : (
    <div
      className="bg-white"
      style={{ width: "1050px", padding: 28, fontFamily: "Arial, sans-serif", color: INK }}
    >
      {/* Letterhead */}
      <img
        src={lenogHeader}
        alt="Lenog"
        style={{ width: "100%", objectFit: "contain", marginBottom: 14 }}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          borderBottom: `2px solid ${INK}`,
          paddingBottom: 8,
        }}
      >
        <div>
          <p style={{ fontSize: 17, fontWeight: 700, letterSpacing: 0.5 }}>
            CONTRACT DASHBOARD REPORT
          </p>
          <p style={{ fontSize: 11, color: SOFT, marginTop: 2 }}>
            {contract.description || contract.ctrNumber || `Contract ${contractId}`}
          </p>
        </div>
        <div style={{ textAlign: "right", fontSize: 9.5, color: SOFT, lineHeight: 1.6 }}>
          {contract.ctrNumber && (
            <p>
              <strong style={{ color: INK }}>CTR No:</strong> {contract.ctrNumber}
            </p>
          )}
          {contract.client && (
            <p>
              <strong style={{ color: INK }}>Client:</strong> {contract.client}
            </p>
          )}
          {(contract.contractStartDate || contract.contractEndDate) && (
            <p>
              <strong style={{ color: INK }}>Period:</strong>{" "}
              {contract.contractStartDate || "—"} to {contract.contractEndDate || "—"}
            </p>
          )}
          <p>
            <strong style={{ color: INK }}>Generated:</strong> {today}
          </p>
        </div>
      </div>

      <Section title="Key Figures">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
          <Tile label="SRF Received" value={String(d.kpis.srfReceived)} color={TEAL} />
          <Tile label="PO Received" value={String(d.kpis.poReceived)} color={BLUE} />
          <Tile label="On-Going Job" value={String(d.kpis.onGoingJob)} color={PURPLE} />
          <Tile label="Completed Job" value={String(d.kpis.completedJob)} color={TEAL} />
          <Tile label="Pending to SC" value={String(d.kpis.pendingToSc)} color={ORANGE} />
          <Tile label="Pending Payment" value={String(d.kpis.pendingPayment)} color={GOLD} />
          <Tile
            label="Processing Payment"
            value={String(d.kpis.processingPayment)}
            color={GOLD}
          />
          <Tile label="Sent for Payment" value={String(d.kpis.sentForPayment)} color={BLUE} />
          <Tile label="Paid" value={String(d.kpis.paid)} color={TEAL} />
        </div>
      </Section>

      <Section title="Financial Summary">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          <Tile label="Total PO Amount" value={MYR(d.kpis.totalPoAmount)} color={TEAL} />
          <Tile
            label="Total Invoice Amount"
            value={MYR(d.kpis.totalInvoiceAmount)}
            color={BLUE}
          />
          <Tile
            label="Pending to SC"
            value={MYR(d.kpis.pendingToScAmount)}
            color={ORANGE}
          />
          <Tile
            label="Pending Payment"
            value={MYR(d.kpis.pendingPaymentAmount)}
            color={GOLD}
          />
        </div>
      </Section>

      <Section title="Status Breakdown">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 20 }}>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 8 }}>SRF Status</p>
            <Donut data={d.srfStatusDonut} colors={[TEAL, ORANGE, BLUE]} />
          </div>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 8 }}>
              CWC Submission
            </p>
            <Donut data={d.cwcStatusDonut} colors={[TEAL, ORANGE]} />
          </div>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 8 }}>
              SC Submission
            </p>
            <Donut data={d.scStatusDonut} colors={[TEAL, RED]} />
          </div>
        </div>
      </Section>

      <Section title="Contract Net Transaction">
        {net.length === 0 ? (
          <p style={{ fontSize: 10, color: SOFT }}>No data</p>
        ) : (
          <AreaChart width={CHART_W} height={230} data={net}>
            <defs>
              <linearGradient id="rptPoGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={TEAL} stopOpacity={0.35} />
                <stop offset="100%" stopColor={TEAL} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis
              tickFormatter={MYRc}
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={58}
            />
            <Legend wrapperStyle={{ fontSize: 10, color: SOFT }} />
            <Area
              type="monotone"
              dataKey="poValue"
              name="PO Value"
              stroke={TEAL}
              fill="url(#rptPoGrad)"
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="invoiceAmount"
              name="Invoice Amount"
              stroke={BLUE}
              strokeWidth={2}
              dot={{ r: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        )}
      </Section>

      <Section title="Contract Forecast vs Actual">
        {forecast.length === 0 ? (
          <p style={{ fontSize: 10, color: SOFT }}>
            Not enough monthly history — Holt's linear method needs at least 2
            months of PO data before it can estimate.
          </p>
        ) : (
          <>
            <p style={{ fontSize: 8.5, color: SOFT, marginTop: -4, marginBottom: 6 }}>
              Cumulative actual PO value against a one-step-ahead Holt's linear
              (double exponential smoothing) estimate, projected to the latest
              contract end date. The estimate is plotted {HOLT_SHIFT_MONTHS}{" "}
              months earlier than it is calculated, to line the curves up for
              reading; the values themselves are unchanged.
            </p>
            <LineChart width={CHART_W} height={230} data={forecast}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis
                tickFormatter={MYRc}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={58}
              />
              <Legend wrapperStyle={{ fontSize: 10, color: SOFT }} />
              <Line
                type="monotone"
                dataKey="actual"
                name="Actual (PO Value)"
                stroke={INK}
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="holt"
                name="Holt's Linear Estimate"
                stroke={TEAL}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </>
        )}
      </Section>

      <Section title="PO Received vs Claim Submission">
        {poVsClaim.length === 0 ? (
          <p style={{ fontSize: 10, color: SOFT }}>No data</p>
        ) : (
          <BarChart width={CHART_W} height={210} data={poVsClaim}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={34} />
            <Legend wrapperStyle={{ fontSize: 10, color: SOFT }} />
            <Bar
              dataKey="poCount"
              name="PO Count"
              fill={TEAL}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="invoiceCount"
              name="Invoice Count"
              fill={BLUE}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        )}
      </Section>

      {jobTypes.length > 0 && (
        <Section title="SRF by Job Type">
          <BarChart width={CHART_W} height={210} data={jobTypeRows}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={34} />
            <Legend wrapperStyle={{ fontSize: 10, color: SOFT }} />
            {jobTypes.map((k, i) => (
              <Bar
                key={k}
                dataKey={k}
                stackId="a"
                fill={JOB_TYPE_COLORS[k] || FALLBACK[i % FALLBACK.length]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </Section>
      )}

      {d.plants.length > 0 && (
        <Section title="Job Type Analysis by Plant">
          {d.plants.map((p) => (
            <div key={p.plant} style={{ marginBottom: 12 }}>
              <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 5 }}>
                {p.plant}{" "}
                <span style={{ fontWeight: 400, color: SOFT }}>
                  ({p.poReceived} PO received)
                </span>
              </p>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <PieChart width={140} height={140}>
                  <Pie
                    data={p.jobTypeAmount}
                    dataKey="amount"
                    nameKey="jobType"
                    innerRadius={40}
                    outerRadius={64}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {p.jobTypeAmount.map((row, i) => (
                      <Cell
                        key={i}
                        fill={
                          JOB_TYPE_COLORS[row.jobType] ||
                          FALLBACK[i % FALLBACK.length]
                        }
                      />
                    ))}
                  </Pie>
                </PieChart>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    flex: 1,
                  }}
                >
                  {p.jobTypeAmount.map((row, i) => (
                    <div
                      key={row.jobType}
                      style={{ display: "flex", alignItems: "center", gap: 6 }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          flexShrink: 0,
                          background:
                            JOB_TYPE_COLORS[row.jobType] ||
                            FALLBACK[i % FALLBACK.length],
                        }}
                      />
                      <span style={{ fontSize: 9.5, color: SOFT, flex: 1 }}>
                        {row.jobType}
                      </span>
                      <span style={{ fontSize: 9.5, fontWeight: 700, color: INK }}>
                        {MYR(row.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </Section>
      )}

      <div
        style={{
          marginTop: 22,
          paddingTop: 8,
          borderTop: `1px solid ${LINE}`,
          fontSize: 8.5,
          color: SOFT,
          textAlign: "center",
        }}
      >
        Prepared by LENOG SDN BHD — generated from live system data as of {today}.
        Cancelled SRFs are excluded from every figure above.
      </div>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setGenerated(false);
      }}
    >
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Contract Dashboard Report</DialogTitle>
          <DialogDescription>
            The Analysis dashboard for this contract as a printable document.
            Use "Save as PDF" in the print dialog to share it.
          </DialogDescription>
        </DialogHeader>

        {summary.isError ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-semibold text-destructive">
              Couldn't load the dashboard data
            </p>
            <p className="text-xs text-muted-foreground">
              {summary.error instanceof Error
                ? summary.error.message
                : "Unknown error"}
            </p>
            <Button variant="outline" size="sm" onClick={() => summary.refetch()}>
              Try again
            </Button>
          </div>
        ) : !generated ? (
          <div className="flex flex-col items-center justify-center py-10 gap-3">
            <FileText className="w-10 h-10 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground text-center max-w-md">
              Pulls this contract's KPIs, financial totals, status breakdowns,
              monthly net transaction, PO vs claim counts and job type analysis
              into one printable report.
            </p>
            <Button
              onClick={() => setGenerated(true)}
              disabled={summary.isLoading || !d}
              className="gap-2"
            >
              {summary.isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              Generate Report
            </Button>
          </div>
        ) : (
          <>
            <div className="flex justify-end">
              <Button
                onClick={() => printArea("contract-dashboard")}
                className="gap-2"
              >
                <Printer className="w-4 h-4" /> Print / Save as PDF
              </Button>
            </div>
            <div className="border border-border rounded-lg overflow-auto bg-muted/20 p-4">
              <div
                style={{
                  transform: "scale(0.7)",
                  transformOrigin: "top left",
                  width: "1050px",
                }}
              >
                {documentContent}
              </div>
            </div>
            {/* Mounted off-screen at full size; the print stylesheet is what
                reveals it, exactly as the other printable documents do. */}
            {createPortal(
              <div
                className="contract-dashboard-print-area"
                style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  opacity: 0,
                  pointerEvents: "none",
                  zIndex: -1,
                }}
              >
                {documentContent}
              </div>,
              document.body,
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
