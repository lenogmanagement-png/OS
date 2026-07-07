import { useQueryClient, useQuery } from "@tanstack/react-query";
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import { RefreshCw, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : n.toFixed(1) + "%";

const COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "hsl(var(--primary))",
];

const YEAR_OPTIONS = [
  { id: "__all__", label: "All Years" },
  { id: "2024", label: "2024" },
  { id: "2025", label: "2025" },
  { id: "2026", label: "2026" },
];

function buildQs(params: Record<string, string>) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v && v !== "__all__") qs.set(k, v); });
  return qs.toString();
}

type SummaryData = {
  totalRecords: number;
  totalContracts: number;
  totalQuotationValue: number;
  totalPoValue: number;
  totalInvoiced: number;
  totalCost: number;
  totalProfit: number;
  avgMarginPercent: number;
  paidCount: number;
  paidAmount: number;
  pendingPaymentCount: number;
  pendingPaymentAmount: number;
  completedSrfCount: number;
  pendingSrfCount: number;
};

type PaymentStatusData = { paymentStatus: string; count: number; totalInvoiced: number; totalProfit: number }[];
type SrfStatusData = { srfSubmission: string; count: number; totalInvoiced: number }[];

type ContractOption = { id: number; ctrNumber: string | null; description: string | null };

type PendingClaim = {
  id: number;
  srfReference: string | null;
  quotationNo: string | null;
  description: string | null;
  section: string | null;
  requester: string | null;
  dateEnd: string | null;
  daysOverdue: number;
  urgency: "critical" | "high" | "medium" | "low";
  srfSubmission: string | null;
  paymentStatus: string;
  invoiceAmount: number;
};

const URGENCY = {
  critical: { row: "border-l-4 border-l-red-500 bg-red-500/10 hover:bg-red-500/15", badge: "bg-red-500/15 text-red-600 dark:text-red-400 font-bold" },
  high:     { row: "border-l-4 border-l-orange-400 bg-orange-400/10 hover:bg-orange-400/15", badge: "bg-orange-400/15 text-orange-600 dark:text-orange-400 font-bold" },
  medium:   { row: "border-l-4 border-l-yellow-400 bg-yellow-400/10 hover:bg-yellow-400/15", badge: "bg-yellow-400/15 text-yellow-600 dark:text-yellow-400 font-bold" },
  low:      { row: "border-l-4 border-l-blue-400 bg-blue-400/10 hover:bg-blue-400/15", badge: "bg-blue-400/15 text-blue-600 dark:text-blue-400 font-bold" },
};

function KpiCard({ label, value, sub, accent = "text-foreground" }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4 relative overflow-hidden flex flex-col justify-between h-[84px]">
      <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary rounded-l-lg" />
      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</span>
      <span className={`text-xl font-bold ${accent}`}>{value}</span>
      {sub && <span className="text-[11px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

export default function Dashboard() {
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const [year, setYear] = useState("__all__");
  const [ctrNumber, setCtrNumber] = useState("__all__");

  const contracts = useQuery<ContractOption[]>({
    queryKey: ["dashboard", "contracts"],
    queryFn: async () => {
      const r = await fetch("/api/dashboard/contracts");
      return r.json();
    },
    staleTime: 60_000,
  });

  const filters = useMemo(() => ({ year, ctrNumber }), [year, ctrNumber]);
  const qs = useMemo(() => buildQs(filters), [filters]);

  const summary = useQuery<SummaryData>({
    queryKey: ["dashboard", "summary", filters],
    queryFn: async () => {
      const r = await fetch(`/api/dashboard/summary?${qs}`);
      return r.json();
    },
  });

  const byPayment = useQuery<PaymentStatusData>({
    queryKey: ["dashboard", "by-payment", filters],
    queryFn: async () => {
      const r = await fetch(`/api/dashboard/by-payment-status?${qs}`);
      return r.json();
    },
  });

  const bySrf = useQuery<SrfStatusData>({
    queryKey: ["dashboard", "by-srf", filters],
    queryFn: async () => {
      const r = await fetch(`/api/dashboard/by-srf-status?${qs}`);
      return r.json();
    },
  });

  const pendingClaims = useQuery<PendingClaim[]>({
    queryKey: ["dashboard", "pending-claims", filters],
    queryFn: async () => {
      const r = await fetch(`/api/dashboard/pending-claims?${qs}`);
      return r.json();
    },
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ["dashboard", "contracts"] });
    qc.invalidateQueries({ queryKey: ["dashboard", "summary", filters] });
    qc.invalidateQueries({ queryKey: ["dashboard", "by-payment", filters] });
    qc.invalidateQueries({ queryKey: ["dashboard", "by-srf", filters] });
    qc.invalidateQueries({ queryKey: ["dashboard", "pending-claims", filters] });
  }

  const s = summary.data;
  const hasFilters = year !== "__all__" || ctrNumber !== "__all__";
  const activeContract = contracts.data?.find(c => c.ctrNumber === ctrNumber);
  const contractOptions = contracts.data ?? [];

  return (
    <div className="p-5 space-y-5 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground">
            {activeContract ? `${activeContract.ctrNumber}${activeContract.description ? ` - ${activeContract.description}` : ""}` : "Overall Contract Dashboard"}
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {hasFilters
              ? `Filtered by${year !== "__all__" ? ` Year: ${year}` : ""}${ctrNumber !== "__all__" ? ` Contract: ${activeContract?.ctrNumber}` : ""}`
              : "All contracts across all years"}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="h-8 text-xs w-[110px] border-border bg-card">
              <SelectValue placeholder="All Years" />
            </SelectTrigger>
            <SelectContent>
              {YEAR_OPTIONS.map(y => <SelectItem key={y.id} value={y.id}>{y.label}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={ctrNumber} onValueChange={setCtrNumber}>
            <SelectTrigger className="h-8 text-xs w-[220px] border-border bg-card">
              <SelectValue placeholder="All Contracts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Contracts</SelectItem>
              {contractOptions.map(c => (
                <SelectItem key={c.id} value={c.ctrNumber ?? String(c.id)}>
                  {c.ctrNumber ?? `ID ${c.id}`}{c.description ? ` - ${c.description}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasFilters && (
            <button
              onClick={() => { setYear("__all__"); setCtrNumber("__all__"); }}
              className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground border border-border rounded-md px-2 py-1.5 hover:bg-muted transition-colors bg-card"
            >
              <X className="w-3 h-3" />
              Clear
            </button>
          )}

          <button
            onClick={refresh}
            disabled={summary.isLoading}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-md px-3 py-1.5 hover:bg-muted transition-colors bg-card"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${summary.isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard label="Total Contracts" value={s ? String(s.totalContracts) : "—"} accent="text-primary" />
        <KpiCard label="Total SRFs" value={s ? String(s.totalRecords - (s.totalContracts ?? 0)) : "—"} />
        <KpiCard label="Total Invoiced" value={s ? MYR(s.totalInvoiced) : "—"} />
        <KpiCard
          label="Total Profit"
          value={s ? MYR(s.totalProfit) : "—"}
          accent={s ? (s.totalProfit >= 0 ? "text-emerald-600" : "text-red-500") : undefined}
        />
        <KpiCard
          label="Avg Margin"
          value={s ? PCT(s.avgMarginPercent) : "—"}
          accent={s ? (s.avgMarginPercent >= 0 ? "text-emerald-600" : "text-red-500") : undefined}
        />
        <KpiCard
          label="Paid"
          value={s ? `${s.paidCount} records` : "—"}
          sub={s ? MYR(s.paidAmount) : undefined}
          accent="text-emerald-600"
        />
      </div>

      {/* Pending Claims */}
      <PendingClaimsPanel data={pendingClaims.data} navigate={navigate} />

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-xl p-4">
          <h3 className="font-semibold text-sm mb-4 text-foreground">Payment Status</h3>
          {byPayment.data && byPayment.data.length > 0 ? (
            <div className="flex gap-4 items-center">
              <ResponsiveContainer width="45%" height={160}>
                <PieChart>
                  <Pie data={byPayment.data} dataKey="count" nameKey="paymentStatus"
                    cx="50%" cy="50%" innerRadius={44} outerRadius={68} paddingAngle={2}>
                    {byPayment.data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v) => [v, "Records"]} />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-col gap-2 text-xs flex-1">
                {byPayment.data.map((d, i) => (
                  <div key={d.paymentStatus} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    <span className="text-muted-foreground flex-1">{d.paymentStatus || "—"}</span>
                    <span className="font-bold tabular-nums">{d.count}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : <p className="text-muted-foreground text-xs py-10 text-center">No data</p>}
        </div>

        <div className="bg-card border border-border rounded-xl p-4">
          <h3 className="font-semibold text-sm mb-4 text-foreground">SRF Submission Status</h3>
          {bySrf.data && bySrf.data.length > 0 ? (
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={bySrf.data} layout="vertical" margin={{ left: 4, right: 24, top: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                <XAxis type="number" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="srfSubmission" tick={{ fontSize: 10 }} width={120} tickLine={false} axisLine={false}
                  tickFormatter={v => v || "Not started"} />
                <Tooltip formatter={(v) => [v, "Records"]} />
                <Bar dataKey="count" name="Records" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <p className="text-muted-foreground text-xs py-10 text-center">No data</p>}
        </div>
      </div>
    </div>
  );
}

function PendingClaimsPanel({ data, navigate }: { data?: PendingClaim[]; navigate: (path: string) => void }) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  if (!data) return null;

  if (data.length === 0) return (
    <div className="flex items-center gap-2 px-4 py-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-sm text-emerald-600 dark:text-emerald-400">
      <span className="w-2 h-2 rounded-full bg-emerald-500" />
      All claims settled — no outstanding overdue payments.
    </div>
  );

  const critical = data.filter(d => d.urgency === "critical").length;
  const high = data.filter(d => d.urgency === "high").length;
  const list = showAll ? data : data.slice(0, 8);

  return (
    <div className="border border-red-500/30 rounded-xl overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-3 bg-red-500/10 border-b border-red-500/30 hover:bg-red-500/15 transition-colors"
        onClick={() => setCollapsed(c => !c)}
      >
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
          <span className="font-semibold text-sm text-red-600 dark:text-red-400">Pending Claims</span>
          <span className="text-xs font-bold bg-red-500 text-primary-foreground px-2 py-0.5 rounded-full">{data.length}</span>
          {critical > 0 && <span className="text-xs text-red-600 dark:text-red-400 bg-red-500/15 border border-red-500/30 px-2 py-0.5 rounded-full">{critical} critical</span>}
          {high > 0 && <span className="text-xs text-orange-600 dark:text-orange-400 bg-orange-400/15 border border-orange-400/30 px-2 py-0.5 rounded-full">{high} high</span>}
        </div>
        <span className="text-xs text-red-500">{collapsed ? "Show ▾" : "Hide ▴"}</span>
      </button>

      {!collapsed && (
        <div className="bg-card">
          <div className="flex gap-5 px-4 py-2 border-b border-border text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"/>Critical 60+d</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-400"/>High 30–59d</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400"/>Medium 14–29d</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-400"/>Low 0–13d</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-muted text-[11px] text-muted-foreground uppercase tracking-wide border-b border-border">
                  <th className="text-left px-4 py-2 font-medium">SRF No</th>
                  <th className="text-left px-4 py-2 font-medium">Description</th>
                  <th className="text-left px-4 py-2 font-medium">Section</th>
                  <th className="text-left px-4 py-2 font-medium">Requester</th>
                  <th className="text-left px-4 py-2 font-medium">Date End</th>
                  <th className="text-right px-4 py-2 font-medium">Overdue</th>
                  <th className="text-left px-4 py-2 font-medium">SRF Status</th>
                  <th className="text-left px-4 py-2 font-medium">Payment</th>
                  <th className="text-right px-4 py-2 font-medium">Invoice</th>
                </tr>
              </thead>
              <tbody>
                {list.map(item => (
                  <tr
                    key={item.id}
                    className={`${URGENCY[item.urgency].row} cursor-pointer transition-colors`}
                    onClick={() => navigate(`/contracts/${item.id}`)}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-primary">{item.srfReference ?? item.quotationNo ?? "—"}</td>
                    <td className="px-4 py-2 max-w-[200px] truncate">{item.description ?? "—"}</td>
                    <td className="px-4 py-2 text-muted-foreground">{item.section ?? "—"}</td>
                    <td className="px-4 py-2 text-muted-foreground">{item.requester ?? "—"}</td>
                    <td className="px-4 py-2 tabular-nums text-muted-foreground">{item.dateEnd ?? "—"}</td>
                    <td className="px-4 py-2 text-right">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs tabular-nums ${URGENCY[item.urgency].badge}`}>{item.daysOverdue}d</span>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">{item.srfSubmission ?? "Not started"}</td>
                    <td className="px-4 py-2 text-muted-foreground">{item.paymentStatus}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-medium">{item.invoiceAmount > 0 ? MYR(item.invoiceAmount) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.length > 8 && (
            <div className="px-4 py-2.5 border-t border-border text-center">
              <button className="text-xs text-primary hover:underline" onClick={e => { e.stopPropagation(); setShowAll(s => !s); }}>
                {showAll ? "Show less" : `Show all ${data.length} pending claims`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
