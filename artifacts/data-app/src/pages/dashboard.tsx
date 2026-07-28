import { useQuery } from "@tanstack/react-query";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  AreaChart,
  Area,
  Line,
} from "recharts";
import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import {
  RefreshCw,
  X,
  Calendar,
  FileText,
  Briefcase,
  CheckCircle2,
  Hourglass,
  CreditCard,
  Send,
  Wallet,
  Receipt,
  DollarSign,
  type LucideIcon,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

// ─── Theme-aware structural colors — these follow the app's own light/dark
// toggle via CSS variables. Accent/chart colors stay fixed across themes,
// which is normal for data visualization (a status shouldn't change hue
// just because the user switched themes). ──────────────────────────────
const BG = "hsl(var(--background))";
const PANEL = "hsl(var(--card))";
const BORDER = "hsl(var(--border))";
const TEXT = "hsl(var(--foreground))";
const MUTED = "hsl(var(--muted-foreground))";
const TEAL = "#1fbf9f";
const TEAL_DIM = "#0f6b5a";
const ORANGE = "#f5934a";
const BLUE = "#4f9be0";
const RED = "#e85c5c";
const YELLOW = "#e0c34f";
const PURPLE = "#7c6fe0";
const GOLD = "#c9973d";
const BLUE_DIM = "#123f63";
const ORANGE_DIM = "#6b3d14";
const DONUT_FALLBACK = [TEAL, BLUE, ORANGE, PURPLE, RED, YELLOW];

// ─── Status names are matched case-insensitively so a segment's color is
// tied to what it means, not to where it lands in the array. This is
// deliberate: an earlier version colored donut segments by index, and the
// second-position color (a near-black navy) became invisible the moment
// "Pending Submission" — usually small — became the dominant category in
// real data. Naming the color instead of positioning it prevents that
// failure mode from recurring if category order or count ever changes. ──
const STATUS_COLORS: Record<string, string> = {
  submitted: TEAL,
  completed: TEAL,
  yes: TEAL,
  "pending submission": BLUE,
  pending: BLUE,
  no: BLUE,
  "ongoing job": ORANGE,
  ongoing: ORANGE,
};
function statusColor(name: string, fallbackIndex: number) {
  return (
    STATUS_COLORS[name.trim().toLowerCase()] ??
    DONUT_FALLBACK[fallbackIndex % DONUT_FALLBACK.length]
  );
}

const JOB_TYPE_COLORS: Record<string, string> = {
  "E-Work": TEAL,
  LAP: BLUE,
  Pitstop: "#7c6fe0",
  Shutdown: RED,
  Turnaround: ORANGE,
  Unplanned: YELLOW,
  Unspecified: MUTED,
};

const MYR = (n: number | null | undefined, compact = true) => {
  if (n == null) return "—";
  if (compact && Math.abs(n) >= 1_000_000)
    return "RM" + (n / 1_000_000).toFixed(2) + "M";
  if (compact && Math.abs(n) >= 1_000)
    return "RM" + (n / 1_000).toFixed(1) + "K";
  return "RM" + n.toLocaleString("en-MY", { maximumFractionDigits: 0 });
};

const YEAR_OPTIONS = [
  { id: "__all__", label: "All Years" },
  { id: "2024", label: "2024" },
  { id: "2025", label: "2025" },
  { id: "2026", label: "2026" },
];

function buildQs(params: Record<string, string>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v !== "__all__") qs.set(k, v);
  });
  return qs.toString();
}

function monthLabel(ym: string) {
  const [y, m] = ym.split("-");
  const dt = new Date(Number(y), Number(m) - 1, 1);
  return dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}

type ContractOption = {
  id: number;
  ctrNumber: string | null;
  description: string | null;
};

type CommercialSummary = {
  kpis: {
    srfReceived: number;
    poReceived: number;
    onGoingJob: number;
    completedJob: number;
    pendingToSc: number;
    processingPayment: number;
    sentForPayment: number;
    paid: number;
    totalPoAmount: number;
    totalInvoiceAmount: number;
    pendingToScAmount: number;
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
  departmentAmounts: {
    mtce: { section: string; claimed: number; planned: number }[];
    nonMtce: { section: string; claimed: number; planned: number }[];
  };
  plants: {
    plant: string;
    jobTypeAmount: { jobType: string; amount: number }[];
    monthlyByJobType: Record<string, number | string>[];
    poReceived: number;
  }[];
};

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-xl border p-4"
      style={{ backgroundColor: PANEL, borderColor: BORDER }}
    >
      <h3 className="text-[13px] font-semibold mb-3" style={{ color: TEXT }}>
        {title}
      </h3>
      {children}
    </div>
  );
}

function KpiTile({
  label,
  value,
  icon: Icon,
  color,
  accentValue = false,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: string;
  // Only a couple of cards (Pending to SC in the reference design) get a
  // colored number — the rest stay neutral so the icon carries the color
  // signal and the row doesn't turn into a wall of mixed hues.
  accentValue?: boolean;
}) {
  return (
    <div
      className="rounded-xl border px-3 py-3 flex items-center gap-2.5 min-w-0"
      style={{ backgroundColor: PANEL, borderColor: BORDER }}
    >
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: color + "26" }}
      >
        <Icon className="w-4 h-4" style={{ color }} />
      </div>
      <div className="flex flex-col gap-0.5 min-w-0">
        <span
          className="text-[9px] font-semibold uppercase tracking-wider truncate"
          style={{ color: MUTED }}
        >
          {label}
        </span>
        <span
          className="text-xl font-bold tabular-nums truncate"
          style={{ color: accentValue ? color : TEXT }}
        >
          {value}
        </span>
      </div>
    </div>
  );
}

function AmountCard({
  label,
  value,
  icon: Icon,
  variant,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  variant: "teal" | "blue" | "orange";
}) {
  const bg = { teal: TEAL_DIM, blue: BLUE_DIM, orange: ORANGE_DIM }[variant];
  const labelColor = {
    teal: "#a8e6da",
    blue: "#a9cdec",
    orange: "#f3caa0",
  }[variant];
  return (
    <div
      className="rounded-xl px-4 py-3 flex items-center justify-between gap-3"
      style={{ backgroundColor: bg }}
    >
      <div className="flex flex-col gap-1 min-w-0">
        <span
          className="text-[9px] font-semibold uppercase tracking-wider truncate"
          style={{ color: labelColor }}
        >
          {label}
        </span>
        <span className="text-lg font-bold text-white truncate">{value}</span>
      </div>
      <Icon
        className="w-5 h-5 shrink-0 opacity-70"
        style={{ color: labelColor }}
      />
    </div>
  );
}

function StatusDonut({
  data,
  size = 160,
}: {
  data: { name: string; value: number }[];
  size?: number;
}) {
  const total = data.reduce((s, dd) => s + dd.value, 0);
  if (total === 0)
    return (
      <p className="text-xs py-8 text-center" style={{ color: MUTED }}>
        No data
      </p>
    );
  return (
    <div className="flex items-center gap-3">
      <ResponsiveContainer width={size} height={size}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={size * 0.28}
            outerRadius={size * 0.5}
            paddingAngle={2}
            stroke="none"
          >
            {data.map((dd, i) => (
              <Cell key={i} fill={statusColor(dd.name, i)} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: PANEL,
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              fontSize: 11,
              color: TEXT,
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="flex flex-col gap-1.5 text-[11px] min-w-0 flex-1">
        {data.map((dd, i) => (
          <div key={dd.name} className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: statusColor(dd.name, i) }}
            />
            <span className="truncate flex-1" style={{ color: MUTED }}>
              {dd.name}
            </span>
            <span className="font-bold tabular-nums" style={{ color: TEXT }}>
              {dd.value}{" "}
              <span style={{ color: MUTED }}>
                ({total > 0 ? Math.round((dd.value / total) * 100) : 0}%)
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GroupedTaskList<T extends { id: number; contractTitle: string }>({
  items,
  onRowClick,
  renderRow,
}: {
  items: T[];
  onRowClick: (item: T) => void;
  renderRow: (item: T) => React.ReactNode;
}) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.contractTitle || "Unassigned";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return (
    <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
      {Array.from(groups.entries()).map(([title, groupItems]) => (
        <div key={title}>
          <p
            className="text-[10px] font-semibold uppercase tracking-wide mb-1.5 truncate"
            style={{ color: MUTED }}
          >
            {title} <span className="opacity-70">({groupItems.length})</span>
          </p>
          <div className="space-y-1.5">
            {groupItems.map((item) => (
              <div
                key={item.id}
                onClick={() => onRowClick(item)}
                className="flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors text-[11px] hover:opacity-80"
                style={{ backgroundColor: "hsl(var(--muted))" }}
              >
                {renderRow(item)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function DeptPanel({
  title,
  rows,
}: {
  title: string;
  rows: { section: string; claimed: number; planned: number }[];
}) {
  return (
    <Panel title={title}>
      {rows.length > 0 ? (
        <ResponsiveContainer
          width="100%"
          height={Math.max(160, rows.length * 26)}
        >
          <BarChart
            data={rows}
            layout="vertical"
            margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              horizontal={false}
              stroke={BORDER}
            />
            <XAxis
              type="number"
              tickFormatter={(v) => MYR(v)}
              tick={{ fontSize: 10, fill: MUTED }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              type="category"
              dataKey="section"
              tick={{ fontSize: 10, fill: MUTED }}
              width={80}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: PANEL,
                border: `1px solid ${BORDER}`,
                borderRadius: 8,
                fontSize: 11,
              }}
              formatter={(v: number) => MYR(v, false)}
            />
            <Legend wrapperStyle={{ fontSize: 10, color: MUTED }} />
            <Bar
              dataKey="claimed"
              name="Claimed Amount"
              fill={TEAL}
              radius={[0, 3, 3, 0]}
            />
            <Bar
              dataKey="planned"
              name="Planned PO Amount"
              fill={BLUE}
              radius={[0, 3, 3, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <p className="text-xs py-16 text-center" style={{ color: MUTED }}>
          No data
        </p>
      )}
    </Panel>
  );
}

export default function Dashboard() {
  const [, navigate] = useLocation();
  const [year, setYear] = useState("__all__");
  const [ctrNumber, setCtrNumber] = useState("__all__");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts"],
    queryFn: async () => (await fetch("/api/dashboard/contracts")).json(),
    staleTime: 60_000,
  });

  const filters = useMemo(
    () => ({ year, ctrNumber, fromDate, toDate }),
    [year, ctrNumber, fromDate, toDate],
  );
  const qs = useMemo(() => buildQs(filters), [filters]);

  const summary = useQuery<CommercialSummary>({
    queryKey: ["dashboard", "commercial-summary", filters],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/commercial-summary?${qs}`);
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // response wasn't JSON — keep the generic status message
        }
        throw new Error(message);
      }
      return res.json();
    },
  });

  const pendingClaims = useQuery<
    {
      id: number;
      srfReference: string | null;
      description: string | null;
      daysOverdue: number;
      urgency: string;
      invoiceAmount: number;
      contractTitle: string;
    }[]
  >({
    queryKey: ["dashboard", "pending-claims", filters],
    queryFn: async () =>
      (await fetch(`/api/dashboard/pending-claims?${qs}`)).json(),
  });

  const agingInvoices = useQuery<
    {
      id: number;
      srfReference: string | null;
      invoiceNo: string | null;
      description: string | null;
      daysAging: number;
      bucket: "30" | "60" | "90" | "100+";
      invoiceAmount: number;
      contractTitle: string;
    }[]
  >({
    queryKey: ["dashboard", "aging-invoices", filters],
    queryFn: async () =>
      (await fetch(`/api/dashboard/aging-invoices?${qs}`)).json(),
  });

  const hasFilters =
    year !== "__all__" || ctrNumber !== "__all__" || !!fromDate || !!toDate;
  const activeContract = contracts.data?.find((c) => c.ctrNumber === ctrNumber);
  const contractOptions = contracts.data ?? [];
  const d = summary.data;
  const today = new Date().toLocaleDateString("en-GB");

  const jobTypeKeys = useMemo(() => {
    if (!d?.jobTypeMonthly) return [];
    const keys = new Set<string>();
    d.jobTypeMonthly.forEach((row) =>
      Object.keys(row).forEach((k) => {
        if (k !== "month") keys.add(k);
      }),
    );
    return Array.from(keys);
  }, [d]);

  return (
    <div className="min-h-full dot-grid-bg" style={{ backgroundColor: BG }}>
      <div className="max-w-[1900px] mx-auto p-5 space-y-4">
        {/* Header bar */}
        <div
          className="rounded-xl border flex items-center justify-between px-5 py-3 gap-4 flex-wrap"
          style={{ backgroundColor: PANEL, borderColor: BORDER }}
        >
          <h1
            className="text-lg font-bold tracking-wide"
            style={{ color: TEXT }}
          >
            {activeContract
              ? `${activeContract.ctrNumber}${activeContract.description ? ` — ${activeContract.description}` : ""}`
              : "COMMERCIAL SUMMARY DASHBOARD"}
          </h1>
          <img src={logoUrl} alt="Lenog" className="h-6 object-contain" />
        </div>

        {/* Filters */}
        <div className="flex items-center gap-2 flex-wrap justify-between">
          <p className="text-[11px]" style={{ color: MUTED }}>
            {hasFilters
              ? `Filtered by${year !== "__all__" ? ` Year: ${year}` : ""}${ctrNumber !== "__all__" ? ` · Contract: ${activeContract?.ctrNumber}` : ""}${fromDate || toDate ? ` · ${fromDate || "…"} to ${toDate || "…"}` : ""}`
              : "All contracts across all years"}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger
                className="h-8 text-xs w-[110px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              >
                <SelectValue placeholder="All Years" />
              </SelectTrigger>
              <SelectContent>
                {YEAR_OPTIONS.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {y.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={ctrNumber} onValueChange={setCtrNumber}>
              <SelectTrigger
                className="h-8 text-xs w-[200px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              >
                <SelectValue placeholder="All Contracts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Contracts</SelectItem>
                {contractOptions.map((c) => (
                  <SelectItem key={c.id} value={c.ctrNumber ?? String(c.id)}>
                    {c.ctrNumber ?? `ID ${c.id}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 text-xs w-[135px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
              <span style={{ color: MUTED }} className="text-[11px]">
                to
              </span>
              <Input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 text-xs w-[135px]"
                style={{
                  backgroundColor: PANEL,
                  borderColor: BORDER,
                  color: TEXT,
                }}
              />
            </div>
            {hasFilters && (
              <button
                onClick={() => {
                  setYear("__all__");
                  setCtrNumber("__all__");
                  setFromDate("");
                  setToDate("");
                }}
                className="flex items-center gap-1 text-[10px] border rounded-md px-2 py-1.5 transition-colors"
                style={{
                  borderColor: BORDER,
                  color: MUTED,
                  backgroundColor: PANEL,
                }}
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
            <div
              className="flex items-center gap-1.5 text-[11px] border rounded-md px-2.5 py-1.5"
              style={{
                borderColor: BORDER,
                color: MUTED,
                backgroundColor: PANEL,
              }}
            >
              <Calendar className="w-3 h-3" /> {today}
            </div>
          </div>
        </div>

        {summary.isError ? (
          <div className="py-16 text-center space-y-2">
            <p className="text-sm font-semibold" style={{ color: RED }}>
              Couldn't load the dashboard
            </p>
            <p className="text-xs" style={{ color: MUTED }}>
              {summary.error instanceof Error
                ? summary.error.message
                : "Unknown error"}
            </p>
            <button
              onClick={() => summary.refetch()}
              className="text-xs underline mt-2"
              style={{ color: TEAL }}
            >
              Try again
            </button>
          </div>
        ) : !d ? (
          <div className="py-20 text-center" style={{ color: MUTED }}>
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading…
          </div>
        ) : (
          <>
            {/* KPI row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <KpiTile
                label="SRF Received"
                value={String(d.kpis.srfReceived)}
                icon={FileText}
                color={TEAL}
              />
              <KpiTile
                label="PO Received"
                value={String(d.kpis.poReceived)}
                icon={Briefcase}
                color={BLUE}
              />
              <KpiTile
                label="On-Going Job"
                value={String(d.kpis.onGoingJob)}
                icon={Briefcase}
                color={PURPLE}
              />
              <KpiTile
                label="Completed Job"
                value={String(d.kpis.completedJob)}
                icon={CheckCircle2}
                color={TEAL}
              />
              <KpiTile
                label="Pending to SC"
                value={String(d.kpis.pendingToSc)}
                icon={Hourglass}
                color={ORANGE}
                accentValue
              />
              <KpiTile
                label="Processing Payment"
                value={String(d.kpis.processingPayment)}
                icon={CreditCard}
                color={GOLD}
              />
              <KpiTile
                label="Sent for Payment"
                value={String(d.kpis.sentForPayment)}
                icon={Send}
                color={BLUE}
              />
              <KpiTile
                label="Paid"
                value={String(d.kpis.paid)}
                icon={Wallet}
                color={TEAL}
              />
            </div>

            {/* Amount cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <AmountCard
                label="Total PO Amount (RM)"
                value={MYR(d.kpis.totalPoAmount, false)}
                icon={DollarSign}
                variant="teal"
              />
              <AmountCard
                label="Total Invoice Amount (RM)"
                value={MYR(d.kpis.totalInvoiceAmount, false)}
                icon={Receipt}
                variant="blue"
              />
              <AmountCard
                label="Pending to SC (RM)"
                value={MYR(d.kpis.pendingToScAmount, false)}
                icon={Hourglass}
                variant="orange"
              />
            </div>

            {/* Status donuts */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Panel title="SRF Status">
                <StatusDonut data={d.srfStatusDonut} />
              </Panel>
              <Panel title="CWC Submission Status">
                <StatusDonut data={d.cwcStatusDonut} />
              </Panel>
              <Panel title="SC Submission Status">
                <StatusDonut data={d.scStatusDonut} />
              </Panel>
            </div>

            {/* Job type by month + PO vs Claim */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <Panel title="SRF Based on Job Type">
                {d.jobTypeMonthly.length > 0 ? (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={d.jobTypeMonthly}
                      layout="vertical"
                      margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        horizontal={false}
                        stroke={BORDER}
                      />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="month"
                        tickFormatter={monthLabel}
                        tick={{ fontSize: 10, fill: MUTED }}
                        width={48}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: PANEL,
                          border: `1px solid ${BORDER}`,
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                        labelFormatter={monthLabel}
                      />
                      <Legend wrapperStyle={{ fontSize: 10, color: MUTED }} />
                      {jobTypeKeys.map((k) => (
                        <Bar
                          key={k}
                          dataKey={k}
                          stackId="a"
                          fill={JOB_TYPE_COLORS[k] || MUTED}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p
                    className="text-xs py-16 text-center"
                    style={{ color: MUTED }}
                  >
                    No data
                  </p>
                )}
              </Panel>

              <Panel title="PO Received vs Claim Submission">
                {d.poVsClaimMonthly.length > 0 ? (
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart
                      data={d.poVsClaimMonthly}
                      margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={BORDER}
                      />
                      <XAxis
                        dataKey="month"
                        tickFormatter={monthLabel}
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: MUTED }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: PANEL,
                          border: `1px solid ${BORDER}`,
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                        labelFormatter={monthLabel}
                      />
                      <Legend wrapperStyle={{ fontSize: 10, color: MUTED }} />
                      <Bar
                        dataKey="poCount"
                        name="PO Count"
                        fill={TEAL}
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="invoiceCount"
                        name="Invoice Count"
                        fill={BLUE}
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p
                    className="text-xs py-16 text-center"
                    style={{ color: MUTED }}
                  >
                    No data
                  </p>
                )}
              </Panel>
            </div>

            {/* Net transaction */}
            <Panel title="Contract Net Transaction">
              {d.netTransactionMonthly.length > 0 ? (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart
                    data={d.netTransactionMonthly}
                    margin={{ left: 4, right: 8, top: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="poGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={TEAL} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={TEAL} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={BORDER}
                    />
                    <XAxis
                      dataKey="month"
                      tickFormatter={monthLabel}
                      tick={{ fontSize: 10, fill: MUTED }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => MYR(v)}
                      tick={{ fontSize: 10, fill: MUTED }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: PANEL,
                        border: `1px solid ${BORDER}`,
                        borderRadius: 8,
                        fontSize: 11,
                      }}
                      labelFormatter={monthLabel}
                      formatter={(v: number) => MYR(v, false)}
                    />
                    <Legend wrapperStyle={{ fontSize: 10, color: MUTED }} />
                    <Area
                      type="monotone"
                      dataKey="poValue"
                      name="PO Value"
                      stroke={TEAL}
                      fill="url(#poGrad)"
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="invoiceAmount"
                      name="Invoice Amount"
                      stroke={TEXT}
                      strokeWidth={2}
                      dot={{ r: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <p
                  className="text-xs py-16 text-center"
                  style={{ color: MUTED }}
                >
                  No data
                </p>
              )}
            </Panel>

            {/* Department amounts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <DeptPanel
                title="MTCE Department Amount"
                rows={d.departmentAmounts.mtce}
              />
              <DeptPanel
                title="Non-MTCE Department Amount"
                rows={d.departmentAmounts.nonMtce}
              />
            </div>

            {/* Job type by plant */}
            {d.plants.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {d.plants.map((p) => (
                  <Panel
                    key={p.plant}
                    title={`${p.plant} — Job Type Analysis (${p.poReceived} PO received)`}
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <ResponsiveContainer width="100%" height={160}>
                        <PieChart>
                          <Pie
                            data={p.jobTypeAmount}
                            dataKey="amount"
                            nameKey="jobType"
                            cx="50%"
                            cy="50%"
                            innerRadius={40}
                            outerRadius={60}
                            paddingAngle={2}
                            stroke="none"
                          >
                            {p.jobTypeAmount.map((row, i) => (
                              <Cell
                                key={i}
                                fill={
                                  JOB_TYPE_COLORS[row.jobType] ||
                                  DONUT_FALLBACK[i % DONUT_FALLBACK.length]
                                }
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              backgroundColor: PANEL,
                              border: `1px solid ${BORDER}`,
                              borderRadius: 8,
                              fontSize: 11,
                            }}
                            formatter={(v: number) => MYR(v, false)}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="flex flex-col justify-center gap-1 text-[10px]">
                        {p.jobTypeAmount.map((row) => (
                          <div
                            key={row.jobType}
                            className="flex items-center gap-1.5"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{
                                backgroundColor:
                                  JOB_TYPE_COLORS[row.jobType] || MUTED,
                              }}
                            />
                            <span
                              className="truncate flex-1"
                              style={{ color: MUTED }}
                            >
                              {row.jobType}
                            </span>
                            <span
                              className="font-bold tabular-nums"
                              style={{ color: TEXT }}
                            >
                              {MYR(row.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </Panel>
                ))}
              </div>
            )}

            {/* Pending claims — grouped by contract, contract description as the group title */}
            <Panel
              title={`Pending Claims (${pendingClaims.data?.length ?? 0})`}
            >
              {pendingClaims.data && pendingClaims.data.length > 0 ? (
                <GroupedTaskList
                  items={pendingClaims.data}
                  onRowClick={(item) => navigate(`/contracts/${item.id}`)}
                  renderRow={(item) => (
                    <>
                      <span
                        className="font-mono font-semibold"
                        style={{ color: TEAL }}
                      >
                        {item.srfReference ?? "—"}
                      </span>
                      <span
                        className="truncate flex-1 mx-3"
                        style={{ color: MUTED }}
                      >
                        {item.description ?? "—"}
                      </span>
                      <span
                        className="font-bold"
                        style={{
                          color: item.urgency === "critical" ? RED : ORANGE,
                        }}
                      >
                        {item.daysOverdue}d overdue
                      </span>
                    </>
                  )}
                />
              ) : (
                <p
                  className="text-xs py-6 text-center"
                  style={{ color: MUTED }}
                >
                  No pending claims right now.
                </p>
              )}
            </Panel>

            {/* Aging invoices without Service Confirmation — grouped by contract */}
            <Panel
              title={`Aging Invoices Without SC (${agingInvoices.data?.length ?? 0})`}
            >
              {agingInvoices.data && agingInvoices.data.length > 0 ? (
                <GroupedTaskList
                  items={agingInvoices.data}
                  onRowClick={(item) => navigate(`/contracts/${item.id}`)}
                  renderRow={(item) => (
                    <>
                      <span
                        className="font-mono font-semibold"
                        style={{ color: TEAL }}
                      >
                        {item.invoiceNo || item.srfReference || "—"}
                      </span>
                      <span
                        className="truncate flex-1 mx-3"
                        style={{ color: MUTED }}
                      >
                        {item.description ?? "—"}
                      </span>
                      <span
                        className="font-bold px-2 py-0.5 rounded-full text-[10px] shrink-0"
                        style={{
                          color: "#fff",
                          backgroundColor:
                            item.bucket === "100+"
                              ? RED
                              : item.bucket === "90"
                                ? "#e0703a"
                                : item.bucket === "60"
                                  ? ORANGE
                                  : YELLOW,
                        }}
                      >
                        {item.bucket === "100+"
                          ? "100+ days"
                          : `${item.bucket}+ days`}
                      </span>
                    </>
                  )}
                />
              ) : (
                <p
                  className="text-xs py-6 text-center"
                  style={{ color: MUTED }}
                >
                  No aging invoices without a Service Confirmation right now.
                </p>
              )}
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
