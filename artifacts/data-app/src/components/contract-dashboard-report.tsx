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

/** Donuts don't print reliably; the same split reads better as labelled bars. */
function BreakdownBars({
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
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {data.map((d, i) => {
        const pct = Math.round((d.value / total) * 100);
        return (
          <div key={d.name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 9, color: SOFT, width: 120, flexShrink: 0 }}>
              {d.name}
            </span>
            <div
              style={{
                flex: 1,
                height: 12,
                background: "#f1f5f9",
                borderRadius: 2,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  background: colors[i % colors.length],
                }}
              />
            </div>
            <span
              style={{
                fontSize: 9,
                fontWeight: 700,
                color: INK,
                width: 62,
                textAlign: "right",
                flexShrink: 0,
              }}
            >
              {d.value} ({pct}%)
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Th({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      style={{
        fontSize: 9,
        fontWeight: 700,
        color: SOFT,
        textAlign: align,
        padding: "5px 8px",
        borderBottom: `1px solid ${LINE}`,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  align = "left",
  bold,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  bold?: boolean;
}) {
  return (
    <td
      style={{
        fontSize: 10,
        color: INK,
        textAlign: align,
        padding: "5px 8px",
        borderBottom: `1px solid ${LINE}`,
        fontWeight: bold ? 700 : 400,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </td>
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

  const netMax = Math.max(
    1,
    ...(d?.netTransactionMonthly ?? []).map((m) =>
      Math.max(m.poValue, m.invoiceAmount),
    ),
  );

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
            <BreakdownBars data={d.srfStatusDonut} colors={[TEAL, ORANGE, BLUE]} />
          </div>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 8 }}>
              CWC Submission
            </p>
            <BreakdownBars data={d.cwcStatusDonut} colors={[TEAL, ORANGE]} />
          </div>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, marginBottom: 8 }}>
              SC Submission
            </p>
            <BreakdownBars data={d.scStatusDonut} colors={[TEAL, RED]} />
          </div>
        </div>
      </Section>

      <Section title="Contract Net Transaction by Month">
        {d.netTransactionMonthly.length === 0 ? (
          <p style={{ fontSize: 10, color: SOFT }}>No data</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 14, marginBottom: 8, fontSize: 9 }}>
              <span>
                <span
                  style={{
                    display: "inline-block",
                    width: 9,
                    height: 9,
                    background: TEAL,
                    marginRight: 4,
                  }}
                />
                PO Value
              </span>
              <span>
                <span
                  style={{
                    display: "inline-block",
                    width: 9,
                    height: 9,
                    background: BLUE,
                    marginRight: 4,
                  }}
                />
                Invoice Amount
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {d.netTransactionMonthly.map((m) => (
                <div key={m.month} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, color: SOFT, width: 62, flexShrink: 0 }}>
                    {monthLabel(m.month)}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        width: `${(m.poValue / netMax) * 100}%`,
                        height: 9,
                        background: TEAL,
                        marginBottom: 2,
                        minWidth: m.poValue > 0 ? 2 : 0,
                      }}
                    />
                    <div
                      style={{
                        width: `${(m.invoiceAmount / netMax) * 100}%`,
                        height: 9,
                        background: BLUE,
                        minWidth: m.invoiceAmount > 0 ? 2 : 0,
                      }}
                    />
                  </div>
                  <span
                    style={{
                      fontSize: 9,
                      width: 210,
                      textAlign: "right",
                      flexShrink: 0,
                      color: SOFT,
                    }}
                  >
                    {MYR(m.poValue)} / {MYR(m.invoiceAmount)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </Section>

      <Section title="PO Received vs Claim Submission">
        {d.poVsClaimMonthly.length === 0 ? (
          <p style={{ fontSize: 10, color: SOFT }}>No data</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <Th>Month</Th>
                <Th align="right">PO Count</Th>
                <Th align="right">Invoice Count</Th>
              </tr>
            </thead>
            <tbody>
              {d.poVsClaimMonthly.map((m) => (
                <tr key={m.month}>
                  <Td>{monthLabel(m.month)}</Td>
                  <Td align="right">{m.poCount}</Td>
                  <Td align="right">{m.invoiceCount}</Td>
                </tr>
              ))}
              <tr>
                <Td bold>Total</Td>
                <Td align="right" bold>
                  {d.poVsClaimMonthly.reduce((s, m) => s + m.poCount, 0)}
                </Td>
                <Td align="right" bold>
                  {d.poVsClaimMonthly.reduce((s, m) => s + m.invoiceCount, 0)}
                </Td>
              </tr>
            </tbody>
          </table>
        )}
      </Section>

      {jobTypes.length > 0 && (
        <Section title="SRF by Job Type">
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <Th>Month</Th>
                {jobTypes.map((k) => (
                  <Th key={k} align="right">
                    {k}
                  </Th>
                ))}
                <Th align="right">Total</Th>
              </tr>
            </thead>
            <tbody>
              {d.jobTypeMonthly.map((row, i) => {
                const total = jobTypes.reduce(
                  (s, k) => s + (Number(row[k]) || 0),
                  0,
                );
                return (
                  <tr key={i}>
                    <Td>{monthLabel(String(row.month))}</Td>
                    {jobTypes.map((k) => (
                      <Td key={k} align="right">
                        {Number(row[k]) || 0}
                      </Td>
                    ))}
                    <Td align="right" bold>
                      {total}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <Th>Job Type</Th>
                    <Th align="right">Amount</Th>
                  </tr>
                </thead>
                <tbody>
                  {p.jobTypeAmount.map((row) => (
                    <tr key={row.jobType}>
                      <Td>
                        <span
                          style={{
                            display: "inline-block",
                            width: 8,
                            height: 8,
                            marginRight: 6,
                            background: JOB_TYPE_COLORS[row.jobType] || SOFT,
                          }}
                        />
                        {row.jobType}
                      </Td>
                      <Td align="right">{MYR(row.amount)}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
