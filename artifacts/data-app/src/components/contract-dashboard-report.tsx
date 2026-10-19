import { useState } from "react";
import { usePresentationMode } from "@/components/presentation-mode";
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
  ComposedChart,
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
import {
  CHART_PALETTE_LIGHT,
  jobTypeColorFrom,
  orderJobTypes,
  legendCaps,
} from "@/lib/chart-palette";

/**
 * Series hues come from `lib/chart-palette.ts` — the same validated run the
 * Analysis dashboard draws on, so the report and the screen are one document in
 * two media rather than two that drifted apart. The light run specifically:
 * this is printed, and print has no theme.
 *
 * The names below are positional aliases onto that module's slot order, which
 * is load-bearing and must not be resorted — see the note there.
 */
/**
 * Slot aliases for the shared categorical run. These are POSITIONS, not colour
 * names — the palette was re-stepped to clear the all-pairs separation check
 * and slot 1 is no longer orange — so they are named after what each slot is
 * used for here rather than after the hue that happens to fill it.
 */
const [TEAL, ORANGE, BLUE, GOLD, PURPLE, RED] = CHART_PALETTE_LIGHT;

/** Ink and surfaces. The canvas is what makes cards read as cards. */
const INK = "#111827";
const SOFT = "#667085";
const MUTED = "#98a2b3";
const LINE = "#e4e7ec";
const CANVAS = "#eef1f5";
const CARD = "#ffffff";
const TRACK = "#eaecf0";

/**
 * A job type's colour, from the shared map. This file previously carried its
 * own — listing types the SRF form does not offer, so all but one real type
 * missed it and fell through to a fallback that coloured by position.
 */
const jobTypeColor = (name: string, i: number) =>
  jobTypeColorFrom(CHART_PALETTE_LIGHT, name, i);

/** The dashboard's own summary shape — see CommercialSummary in pages/dashboard.tsx. */
type Summary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    pendingPayment: number;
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
  poVsClaimMonthly: { month: string; poCount: number; submissionCount: number }[];
  netTransactionMonthly: {
    month: string;
    poValue: number;
    invoiceAmount: number;
  }[];
  costMarginMonthly: {
    month: string;
    cost: number;
    revenue: number;
    profit: number;
    /** Whole percent, already summed-profit over summed-revenue. */
    margin: number;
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

/** Compact ringgit, for axis ticks and hero sub-lines where a full amount collides. */
const MYRc = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `RM${(n / 1_000_000).toFixed(1)}M`
    : Math.abs(n) >= 1000
      ? `RM${Math.round(n / 1000)}k`
      : `RM${Math.round(n)}`;

function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString("en-MY", {
    month: "short",
    year: "numeric",
  });
}

/* ── The dashboard's furniture ─────────────────────────────────────────────
 *
 * A card on a canvas, rather than a ruled section on a page. The difference is
 * the whole brief: a report separates with rules and uppercase headings, a
 * dashboard separates with surfaces and space, and the reader's eye lands on
 * figures instead of on structure.
 *
 * Everything is inline-styled for the same reason the charts are fixed-width —
 * this subtree is portalled and printed, where class-based theme tokens do not
 * survive.
 */

function Card({
  title,
  caption,
  children,
  style,
}: {
  title?: string;
  caption?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: CARD,
        border: `1px solid ${LINE}`,
        borderRadius: 12,
        padding: 16,
        boxShadow: "0 1px 2px rgba(16,24,40,0.06)",
        breakInside: "avoid",
        pageBreakInside: "avoid",
        ...style,
      }}
    >
      {title && (
        <p style={{ fontSize: 12.5, fontWeight: 700, color: INK, letterSpacing: 0.1 }}>
          {title}
        </p>
      )}
      {caption && (
        <p style={{ fontSize: 9.5, color: MUTED, marginTop: 2, lineHeight: 1.5 }}>
          {caption}
        </p>
      )}
      {(title || caption) && <div style={{ height: 12 }} />}
      {children}
    </div>
  );
}

/**
 * The one figure the dashboard leads with. Deliberately much larger than
 * anything else on the page — a headline number is a form in its own right,
 * not a tile that happens to be first.
 */
function Hero({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  accent: string;
}) {
  return (
    <div
      style={{
        background: CARD,
        border: `1px solid ${LINE}`,
        borderRadius: 12,
        padding: "16px 18px",
        boxShadow: "0 1px 2px rgba(16,24,40,0.06)",
        borderTop: `3px solid ${accent}`,
        breakInside: "avoid",
      }}
    >
      <p style={{ fontSize: 10, color: SOFT, letterSpacing: 0.3, textTransform: "uppercase" }}>
        {label}
      </p>
      <p
        style={{
          fontSize: 29,
          fontWeight: 700,
          color: INK,
          lineHeight: 1.15,
          marginTop: 6,
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </p>
      {sub && <div style={{ fontSize: 10, color: SOFT, marginTop: 6 }}>{sub}</div>}
    </div>
  );
}

/** One figure. The dot carries identity; the text stays in ink, never the hue. */
function Stat({
  label,
  value,
  sub,
  accent,
  size = 20,
}: {
  label: string;
  value: string;
  sub?: string;
  accent: string;
  /** Counts get the full size; a ringgit figure is longer and needs less. */
  size?: number;
}) {
  return (
    <div
      style={{
        background: CARD,
        border: `1px solid ${LINE}`,
        borderRadius: 10,
        padding: "11px 12px",
        breakInside: "avoid",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: 999,
            background: accent,
            flexShrink: 0,
          }}
        />
        <p style={{ fontSize: 9.5, color: SOFT, lineHeight: 1.3 }}>{label}</p>
      </div>
      <p
        style={{
          fontSize: size,
          fontWeight: 700,
          color: INK,
          marginTop: 4,
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </p>
      {sub && <p style={{ fontSize: 9, color: MUTED, marginTop: 1 }}>{sub}</p>}
    </div>
  );
}

/**
 * A ratio against its total.
 *
 * This replaces a two-slice donut, which is the form the anti-pattern list
 * names outright: a pie of two slices asks the reader to compare two arcs when
 * the answer is one number. The track states the same thing in a tenth of the
 * space and can be read at a glance down a column.
 */
/**
 * A status hue, keyed to what the segment MEANS rather than to where it lands
 * in the array — the same rule, and the same three hues, as the donuts on the
 * Analysis dashboard (`STATUS_COLORS` in pages/dashboard.tsx). Colouring by
 * index instead is what let the report and the screen disagree about which
 * colour "Pending Submission" was, on two charts of the same numbers.
 */
const STATUS_HUE: Record<string, string> = {
  submitted: TEAL,
  completed: TEAL,
  yes: TEAL,
  // Outstanding — see OUTSTANDING_RED in pages/dashboard.tsx. The same hue
  // here so the printed pies and the screen's donuts read alike.
  "pending submission": "#ef4444",
  pending: "#ef4444",
  no: "#ef4444",
  "ongoing job": ORANGE,
  ongoing: ORANGE,
  "not started": MUTED,
};
const statusHue = (name: string, i: number) =>
  STATUS_HUE[name.trim().toLowerCase()] ??
  CHART_PALETTE_LIGHT[i % CHART_PALETTE_LIGHT.length];

/**
 * Part-to-whole as a donut, with the population it divides sitting in the
 * hole.
 *
 * These three were a share bar and two meters, on the reasoning that a
 * two-slice pie is a number pretending to be a chart. That reasoning still
 * holds in the abstract and is overruled here on purpose: the report is read
 * beside the dashboard, and the same three questions answered in two different
 * forms cost the reader more than an honest two-slice donut does.
 *
 * The centre is the total the slices divide, which is also what makes the
 * two-slice case worth drawing — the ring gives the split, the middle gives
 * the size of what was split, and a meter could only ever show one of those.
 * Note it is each chart's OWN total: the SC donut is drawn over completed
 * SRFs alone, so its middle is smaller than the SRF Status one beside it, and
 * that difference is the point rather than an inconsistency.
 */
function StatusPie({
  data,
  size = 128,
}: {
  data: { name: string; value: number }[];
  size?: number;
}) {
  const total = data.reduce((s2, x) => s2 + x.value, 0);
  if (total === 0) return <p style={{ fontSize: 10, color: MUTED }}>No data</p>;
  // Recharts draws a zero-value slice as a hairline at the 12 o'clock seam;
  // the legend below still lists it, so nothing is hidden by leaving it out.
  const shown = data.filter((x) => x.value > 0);
  return (
    <div style={{ breakInside: "avoid" }}>
      <div
        style={{
          position: "relative",
          width: size,
          height: size,
          margin: "0 auto",
        }}
      >
        <PieChart width={size} height={size}>
          <Pie
            data={shown}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={size * 0.3}
            outerRadius={size * 0.5}
            paddingAngle={2}
            stroke="none"
            isAnimationActive={false}
          >
            {shown.map((x, i) => (
              <Cell key={x.name} fill={statusHue(x.name, data.indexOf(x))} />
            ))}
          </Pie>
        </PieChart>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span style={{ fontSize: 19, fontWeight: 700, color: INK, lineHeight: 1 }}>
            {total}
          </span>
          <span style={{ fontSize: 8.5, color: MUTED, marginTop: 2 }}>SRFs</span>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          marginTop: 10,
        }}
      >
        {data.map((x, i) => (
          <div key={x.name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: statusHue(x.name, i),
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 9.5, color: SOFT, flex: 1 }}>{x.name}</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, color: INK }}>
              {x.value}
              <span style={{ color: MUTED, fontWeight: 400 }}>
                {" "}
                ({Math.round((x.value / total) * 100)}%)
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Charts are sized explicitly rather than wrapped in ResponsiveContainer.
// The container measures its parent at run time, which is what misbehaves
// when the page is handed to the printer; a fixed width and height renders
// the same SVG on screen and on paper.
const CHART_W = 966;
const CHART_HALF = 455;
const AXIS = { fontSize: 9, fill: SOFT };
const GRID = <CartesianGrid stroke={LINE} vertical={false} />;


export function ContractDashboardReport({
  contractId,
  contract,
  filters,
  title,
  subtitle,
  open,
  onOpenChange,
}: {
  /** Pins the report to one contract family. Omit for the whole register. */
  contractId?: number;
  contract?: {
    ctrNumber?: string | null;
    description?: string | null;
    client?: string | null;
    contractStartDate?: string | null;
    contractEndDate?: string | null;
  };
  /**
   * What to report on when it is not pinned to a contract — the Commercial
   * Summary dashboard's own live filters, passed straight through to the same
   * endpoint the screen reads. A report of a filtered dashboard has to be the
   * filtered figures, or the page and the paper say different things.
   */
  filters?: {
    activeOnly?: string;
    contractId?: string;
    sectionName?: string;
    fromDate?: string;
    toDate?: string;
  };
  /** Header line when there is no single contract to name. */
  title?: string;
  subtitle?: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [generated, setGenerated] = useState(false);
  const today = new Date().toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  // Same endpoint and same scoping the on-screen dashboard uses, so the report
  // can never drift from what the page shows — a pinned contract id when the
  // Analysis tab opens it, that dashboard's live filters otherwise.
  const qs = (() => {
    const p = new URLSearchParams();
    if (contractId != null) {
      p.set("contractId", String(contractId));
      return p.toString();
    }
    // "__all__" is the dashboard's own "no filter" sentinel, not a value.
    for (const [k, v] of Object.entries(filters ?? {})) {
      if (v && v !== "__all__") p.set(k, v);
    }
    return p.toString();
  })();

  const { presenting } = usePresentationMode();

  const summary = useQuery<Summary>({
    queryKey: ["dashboard", "commercial-summary", "report", qs],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/commercial-summary?${qs}`);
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

  // Months with neither a cost nor a claim carry no information here and only
  // stretch the axis — the two charts above already show that nothing
  // happened in them.
  const costMargin = (d?.costMarginMonthly ?? [])
    .filter((m) => m.cost > 0 || m.revenue > 0)
    .map((m) => ({ ...m, label: monthLabel(m.month) }));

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

  // Fixed order so the stack never puts orange beside yellow; anything the
  // contract uses that the canonical list doesn't name follows behind.
  const orderedJobTypes = orderJobTypes(jobTypes);

  // Plants as one horizontal stacked bar apiece rather than a donut apiece —
  // stacked bars share a baseline, so plants can be compared with each other,
  // which a column of separate pies cannot do.
  const plantRows = (d?.plants ?? []).map((p) => {
    const row: Record<string, string | number> = {
      plant: p.plant,
      __po: p.poReceived,
    };
    for (const j of p.jobTypeAmount) row[j.jobType] = j.amount;
    return row;
  });
  const plantJobTypes = Array.from(
    new Set((d?.plants ?? []).flatMap((p) => p.jobTypeAmount.map((j) => j.jobType))),
  );
  const orderedPlantJobTypes = orderJobTypes(plantJobTypes);

  const srfTotal = (d?.srfStatusDonut ?? []).reduce((s2, x) => s2 + x.value, 0);
  const billed =
    d && d.kpis.totalPoAmount > 0
      ? Math.round((d.kpis.totalInvoiceAmount / d.kpis.totalPoAmount) * 100)
      : null;

  const documentContent = !d ? null : (
    <div
      style={{
        width: "1050px",
        padding: 24,
        background: CANVAS,
        fontFamily:
          "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
        color: INK,
        // Backgrounds are the layout here, not decoration — without this the
        // printer drops every card and the header goes white on white.
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
    >
      {/* Header. No letterhead: this is a dashboard, and a company header
          turns it back into correspondence. Identity is carried by the
          contract itself. */}
      <div
        style={{
          background: INK,
          borderRadius: 12,
          padding: "18px 22px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 24,
        }}
      >
        <div>
          <p
            style={{
              fontSize: 9.5,
              letterSpacing: 1.4,
              textTransform: "uppercase",
              color: "#9aa4b2",
            }}
          >
            {contractId != null ? "Contract Dashboard" : "Commercial Summary"}
          </p>
          <p
            style={{
              fontSize: 21,
              fontWeight: 700,
              color: "#ffffff",
              marginTop: 5,
              lineHeight: 1.25,
            }}
          >
            {contract?.description ||
              contract?.ctrNumber ||
              title ||
              (contractId != null ? `Contract ${contractId}` : "All Contracts")}
          </p>
          <p style={{ fontSize: 10.5, color: "#c8cfd9", marginTop: 4 }}>
            {[contract?.ctrNumber, contract?.client].filter(Boolean).join("  ·  ") ||
              subtitle ||
              "—"}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          {[
            {
              k: "Period",
              // The contract's own term when there is one, otherwise whatever
              // date range the dashboard is filtered to. Neither means the
              // report covers everything on record, which is what "All time"
              // says rather than an em dash that reads as missing data.
              v:
                contract?.contractStartDate || contract?.contractEndDate
                  ? `${contract.contractStartDate || "—"} → ${contract.contractEndDate || "—"}`
                  : filters?.fromDate || filters?.toDate
                    ? `${filters.fromDate || "—"} → ${filters.toDate || "—"}`
                    : contractId != null
                      ? "—"
                      : "All time",
            },
            { k: "Generated", v: today },
          ].map((chip) => (
            <div
              key={chip.k}
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(255,255,255,0.14)",
                borderRadius: 8,
                padding: "7px 11px",
              }}
            >
              <p style={{ fontSize: 8.5, color: "#9aa4b2", letterSpacing: 0.4 }}>
                {chip.k.toUpperCase()}
              </p>
              <p style={{ fontSize: 10.5, color: "#ffffff", fontWeight: 600, marginTop: 2 }}>
                {chip.v}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* The money, led by one figure rather than four equal tiles. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1.45fr 1fr 1fr 1fr",
          gap: 12,
          marginTop: 14,
        }}
      >
        <Hero
          label="Total PO Amount"
          value={MYR(d.kpis.totalPoAmount)}
          accent={BLUE}
          sub={
            billed == null ? null : (
              <>
                {MYRc(d.kpis.totalInvoiceAmount)} invoiced —{" "}
                <strong style={{ color: INK }}>{billed}%</strong> of PO value
              </>
            )
          }
        />
        <Stat
          label="Total Invoice Amount"
          size={16.5}
          value={MYR(d.kpis.totalInvoiceAmount)}
          accent={TEAL}
        />
        <Stat
          label="Pending to SC"
          size={16.5}
          value={MYR(d.kpis.pendingToScAmount)}
          sub={`${d.kpis.pendingToSc} SRF${d.kpis.pendingToSc === 1 ? "" : "s"}`}
          accent={ORANGE}
        />
        <Stat
          label="Pending Payment"
          size={16.5}
          value={MYR(d.kpis.pendingPaymentAmount)}
          sub={`${d.kpis.pendingPayment} SRF${d.kpis.pendingPayment === 1 ? "" : "s"}`}
          accent={GOLD}
        />
      </div>

      {/* Counts, split into the two things they actually describe. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "0.85fr 1.15fr",
          gap: 12,
          marginTop: 12,
        }}
      >
        <Card title="Job pipeline">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
            <Stat label="SRF Received" value={String(d.kpis.srfReceived)} accent={BLUE} />
            <Stat label="PO Received" value={String(d.kpis.poReceived)} accent={TEAL} />
            <Stat label="On-Going Job" value={String(d.kpis.onGoingJob)} accent={PURPLE} />
            <Stat label="Completed Job" value={String(d.kpis.completedJob)} accent={TEAL} />
          </div>
        </Card>
        <Card title="Payment progress" caption="SRF counts at each stage, left to right.">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            <Stat label="Pending to SC" value={String(d.kpis.pendingToSc)} accent={ORANGE} />
            <Stat label="Pending Payment" value={String(d.kpis.pendingPayment)} accent={GOLD} />
            <Stat label="Sent for Payment" value={String(d.kpis.sentForPayment)} accent={BLUE} />
            <Stat label="Paid" value={String(d.kpis.paid)} accent={TEAL} />
          </div>
        </Card>
      </div>

      {/* Status. The same three donuts the Analysis dashboard shows, in the
          same hues and each carrying its own total in the middle — the report
          is read beside the screen, and one form for one question is worth
          more here than the stricter chart choice this row used to make. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 12,
          marginTop: 12,
        }}
      >
        <Card title="SRF Status">
          <StatusPie data={d.srfStatusDonut} />
        </Card>
        <Card title="CWC Submission">
          <StatusPie data={d.cwcStatusDonut} />
        </Card>
        <Card title="SC Submission">
          <StatusPie data={d.scStatusDonut} />
        </Card>
      </div>

      <div style={{ marginTop: 12 }}>
        <Card
          title="Contract Net Transaction"
          caption="PO value raised against invoice amount and the value actually claimed, by month."
        >
          {net.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED }}>No data</p>
          ) : (
            <AreaChart width={CHART_W} height={220} data={net}>
              <defs>
                <linearGradient id="rptPoGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={BLUE} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={BLUE} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis
                tickFormatter={MYRc}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={58}
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              <Area
                type="monotone"
                dataKey="poValue"
                name="PO Value"
                stroke={BLUE}
                fill="url(#rptPoGrad)"
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="invoiceAmount"
                name="Invoice Amount"
                stroke={ORANGE}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 2, stroke: CARD }}
                isAnimationActive={false}
              />
              {/* The invoiced value that has actually been submitted as a
                  claim — a subset of the line above, so the gap between the
                  two is what has been raised but not yet claimed. */}
              <Line
                type="monotone"
                dataKey="claimAmount"
                name="Claimed Value"
                stroke={PURPLE}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 2, stroke: CARD }}
                isAnimationActive={false}
              />
            </AreaChart>
          )}
        </Card>
      </div>

      <div style={{ marginTop: 12 }}>
        <Card
          title="Forecast vs Actual"
          caption={`Cumulative actual PO value against the projected amount — a one-step-ahead Holt's linear estimate, carried to the latest contract end date. The projection is plotted ${HOLT_SHIFT_MONTHS} months earlier than it is calculated, to line the curves up for reading; the values themselves are unchanged.`}
        >
          {forecast.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED }}>
              Not enough monthly history — Holt's linear method needs at least 2
              months of PO data before it can estimate.
            </p>
          ) : (
            <LineChart width={CHART_W} height={220} data={forecast}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis
                tickFormatter={MYRc}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={58}
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              <Line
                type="monotone"
                dataKey="actual"
                name="Actual (PO Value)"
                stroke={INK}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 2, stroke: CARD }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="holt"
                name="Projected Amount"
                stroke={TEAL}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          )}
        </Card>
      </div>

      {/* Cost, profit and margin — left out of the printed report entirely
          while presenting to a client. */}
      <div style={{ marginTop: 12, display: presenting ? "none" : undefined }}>
        <Card
          title="Cost vs Revenue vs Margin"
          caption="Total cost (the entered cost plus its misc-cost percentage) against invoiced revenue, and the margin the two produce. Margin is the month's summed profit over its summed revenue, not an average of the individual SRF margins. A month with revenue but no cost keyed yet reads 100% — the cost has not been entered, not that the work was free."
        >
          {costMargin.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED }}>
              No cost or revenue recorded for this selection.
            </p>
          ) : (
            <ComposedChart width={CHART_W} height={220} data={costMargin} barGap={2}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis
                yAxisId="money"
                tickFormatter={MYRc}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={58}
              />
              <YAxis
                yAxisId="pct"
                orientation="right"
                tickFormatter={(v) => `${v}%`}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={38}
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              <Bar
                yAxisId="money"
                dataKey="cost"
                name="Total Cost"
                fill={ORANGE}
                maxBarSize={18}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                yAxisId="money"
                dataKey="revenue"
                name="Revenue"
                fill={BLUE}
                maxBarSize={18}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Line
                yAxisId="pct"
                type="monotone"
                dataKey="margin"
                name="Margin"
                stroke={TEAL}
                strokeWidth={2}
                dot={{ r: 2.5, strokeWidth: 2, stroke: CARD }}
                isAnimationActive={false}
              />
            </ComposedChart>
          )}
        </Card>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 12,
          marginTop: 12,
        }}
      >
        <Card title="PO Received vs Claim Submission" caption="Counts per month.">
          {poVsClaim.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED }}>No data</p>
          ) : (
            <BarChart width={CHART_HALF} height={200} data={poVsClaim} barGap={2}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={30} />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              <Bar
                dataKey="poCount"
                name="PO Count"
                fill={BLUE}
                maxBarSize={18}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="submissionCount"
                name="Submission Count"
                fill={TEAL}
                maxBarSize={18}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          )}
        </Card>
        <Card title="SRF by Job Type" caption="Stacked count per month.">
          {orderedJobTypes.length === 0 ? (
            <p style={{ fontSize: 10, color: MUTED }}>No data</p>
          ) : (
            <BarChart width={CHART_HALF} height={200} data={jobTypeRows}>
              {GRID}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={30} />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              {orderedJobTypes.map((k, i) => (
                <Bar
                  key={k}
                  dataKey={k}
                  stackId="a"
                  fill={jobTypeColor(k, i)}
                  maxBarSize={20}
                  // Segments are separated by 2px of the surface colour, so
                  // neighbouring hues read apart without a visible outline
                  // around them. Recharts draws it as a stroke; painting it in
                  // the card colour is what makes it read as a gap.
                  stroke={CARD}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </Card>
      </div>

      {plantRows.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <Card
            title="Job Type Analysis by Plant"
            caption="PO amount by job type. One baseline, so plants can be compared with each other."
          >
            <BarChart
              width={CHART_W}
              height={Math.max(120, plantRows.length * 44 + 46)}
              data={plantRows}
              layout="vertical"
              margin={{ left: 8, right: 16 }}
            >
              <CartesianGrid stroke={LINE} horizontal={false} />
              <XAxis
                type="number"
                tickFormatter={MYRc}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                type="category"
                dataKey="plant"
                tick={{ fontSize: 10, fill: INK }}
                tickLine={false}
                axisLine={false}
                width={132}
              />
              <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 10, color: SOFT }} />
              {orderedPlantJobTypes.map((k, i) => (
                <Bar
                  key={k}
                  dataKey={k}
                  stackId="p"
                  fill={jobTypeColor(k, i)}
                  maxBarSize={22}
                  stroke={CARD}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "4px 18px",
                marginTop: 8,
                paddingTop: 8,
                borderTop: `1px solid ${LINE}`,
              }}
            >
              {d.plants.map((p) => (
                <div key={p.plant} style={{ fontSize: 9.5, color: SOFT }}>
                  <strong style={{ color: INK }}>{p.plant}</strong> — {p.poReceived} PO ·{" "}
                  {MYR(p.jobTypeAmount.reduce((s2, j) => s2 + j.amount, 0))}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <p
        style={{
          marginTop: 14,
          fontSize: 8.5,
          color: MUTED,
          textAlign: "center",
        }}
      >
        Generated from live system data as of {today}. Cancelled SRFs are excluded
        from every figure above.
      </p>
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
