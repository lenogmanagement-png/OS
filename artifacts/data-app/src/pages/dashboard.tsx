import { useQueryClient, useQuery } from "@tanstack/react-query";
import {
  useGetDashboardSummary,
  useGetByPaymentStatus,
  useGetBySrfStatus,
  useGetBySection,
  useGetMonthlyTrend,
  getGetDashboardSummaryQueryKey,
  getGetByPaymentStatusQueryKey,
  getGetBySrfStatusQueryKey,
  getGetBySectionQueryKey,
  getGetMonthlyTrendQueryKey,
} from "@workspace/api-client-react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, Legend, CartesianGrid,
} from "recharts";
import { CommonControls } from "@/components/common-controls";
import { useState } from "react";
import { useLocation } from "wouter";

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PCT = (n: number | null | undefined) => n == null ? "—" : n.toFixed(1) + "%";

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

type PendingClaim = {
  id: number;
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

const URGENCY_META: Record<string, { label: string; rowBg: string; badge: string; dot: string }> = {
  critical: {
    label: "Critical (60+ days)",
    rowBg: "bg-red-50 hover:bg-red-100 border-l-4 border-l-red-500",
    badge: "bg-red-100 text-red-700 border border-red-200",
    dot: "bg-red-500",
  },
  high: {
    label: "High (30–59 days)",
    rowBg: "bg-orange-50 hover:bg-orange-100 border-l-4 border-l-orange-400",
    badge: "bg-orange-100 text-orange-700 border border-orange-200",
    dot: "bg-orange-400",
  },
  medium: {
    label: "Medium (14–29 days)",
    rowBg: "bg-yellow-50 hover:bg-yellow-100 border-l-4 border-l-yellow-400",
    badge: "bg-yellow-100 text-yellow-700 border border-yellow-200",
    dot: "bg-yellow-400",
  },
  low: {
    label: "Low (0–13 days)",
    rowBg: "bg-blue-50 hover:bg-blue-100 border-l-4 border-l-blue-400",
    badge: "bg-blue-100 text-blue-700 border border-blue-200",
    dot: "bg-blue-400",
  },
};

function KpiCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="bg-card border border-border rounded-lg p-4 flex flex-col gap-1">
      <span className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{label}</span>
      <span className={`text-xl font-bold ${color ?? "text-foreground"}`}>{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

type TooltipPayloadItem = { name: string; value: number; fill?: string; color?: string };
const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: TooltipPayloadItem[]; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-popover border border-border rounded-md shadow-md p-2 text-xs">
      {label && <p className="font-semibold mb-1">{label}</p>}
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.fill ?? p.color ?? "#888" }}>
          {p.name}: {typeof p.value === "number" && p.value > 1000 ? MYR(p.value) : p.value}
        </p>
      ))}
    </div>
  );
};

function PendingClaimsPanel() {
  const [, navigate] = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const { data, isLoading } = useQuery<PendingClaim[]>({
    queryKey: ["dashboard", "pending-claims"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard/pending-claims");
      if (!res.ok) throw new Error("Failed to load pending claims");
      return res.json();
    },
  });

  if (isLoading || !data) return null;
  if (data.length === 0) return (
    <div className="flex items-center gap-2 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-700">
      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
      All claims are up to date — no overdue payments.
    </div>
  );

  const criticalCount = data.filter(d => d.urgency === "critical").length;
  const highCount = data.filter(d => d.urgency === "high").length;
  const displayList = showAll ? data : data.slice(0, 10);

  return (
    <div className="border border-red-200 rounded-lg overflow-hidden shadow-sm">
      {/* Header bar */}
      <div
        className="flex items-center justify-between px-4 py-3 bg-red-50 border-b border-red-200 cursor-pointer select-none"
        onClick={() => setCollapsed(c => !c)}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span className="font-semibold text-sm text-red-800">Pending Claims</span>
          </div>
          <span className="text-xs font-medium bg-red-500 text-white px-2 py-0.5 rounded-full">{data.length}</span>
          {criticalCount > 0 && (
            <span className="text-xs font-medium text-red-700 bg-red-100 border border-red-200 px-2 py-0.5 rounded-full">
              {criticalCount} critical
            </span>
          )}
          {highCount > 0 && (
            <span className="text-xs font-medium text-orange-700 bg-orange-100 border border-orange-200 px-2 py-0.5 rounded-full">
              {highCount} high
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-red-600">
            Jobs ended without payment • sorted by most overdue
          </span>
          <svg className={`w-4 h-4 text-red-500 transition-transform ${collapsed ? "" : "rotate-180"}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>

      {!collapsed && (
        <div className="bg-white">
          {/* Legend */}
          <div className="flex items-center gap-4 px-4 py-2 border-b border-gray-100 text-xs text-muted-foreground">
            {Object.entries(URGENCY_META).map(([k, v]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${v.dot}`} />
                {v.label}
              </span>
            ))}
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-[11px] text-muted-foreground uppercase tracking-wide">
                  <th className="text-left px-4 py-2 font-medium">Quotation No</th>
                  <th className="text-left px-4 py-2 font-medium">Description</th>
                  <th className="text-left px-4 py-2 font-medium">Section</th>
                  <th className="text-left px-4 py-2 font-medium">Requester</th>
                  <th className="text-left px-4 py-2 font-medium">Date End</th>
                  <th className="text-right px-4 py-2 font-medium">Days Overdue</th>
                  <th className="text-left px-4 py-2 font-medium">SRF Status</th>
                  <th className="text-left px-4 py-2 font-medium">Payment</th>
                  <th className="text-right px-4 py-2 font-medium">Invoice Amt</th>
                </tr>
              </thead>
              <tbody>
                {displayList.map(item => {
                  const meta = URGENCY_META[item.urgency];
                  return (
                    <tr
                      key={item.id}
                      className={`${meta.rowBg} cursor-pointer transition-colors`}
                      onClick={() => navigate(`/contracts/${item.id}`)}
                    >
                      <td className="px-4 py-2 font-mono font-medium text-blue-700">{item.quotationNo ?? "—"}</td>
                      <td className="px-4 py-2 max-w-[240px] truncate text-foreground">{item.description ?? "—"}</td>
                      <td className="px-4 py-2 text-muted-foreground">{item.section ?? "—"}</td>
                      <td className="px-4 py-2 text-muted-foreground">{item.requester ?? "—"}</td>
                      <td className="px-4 py-2 text-muted-foreground tabular-nums">{item.dateEnd ?? "—"}</td>
                      <td className="px-4 py-2 text-right">
                        <span className={`inline-block px-2 py-0.5 rounded-full font-bold tabular-nums ${meta.badge}`}>
                          {item.daysOverdue}d
                        </span>
                      </td>
                      <td className="px-4 py-2 text-muted-foreground">{item.srfSubmission ?? "Not started"}</td>
                      <td className="px-4 py-2 text-muted-foreground">{item.paymentStatus}</td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums">
                        {item.invoiceAmount > 0 ? MYR(item.invoiceAmount) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data.length > 10 && (
            <div className="px-4 py-2 border-t border-gray-100 text-center">
              <button
                className="text-xs text-blue-600 hover:underline"
                onClick={e => { e.stopPropagation(); setShowAll(s => !s); }}
              >
                {showAll ? "Show less" : `Show all ${data.length} pending claims`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const qc = useQueryClient();

  const summary   = useGetDashboardSummary({ query: { queryKey: getGetDashboardSummaryQueryKey() } });
  const byPayment = useGetByPaymentStatus({ query: { queryKey: getGetByPaymentStatusQueryKey() } });
  const bySrf     = useGetBySrfStatus({ query: { queryKey: getGetBySrfStatusQueryKey() } });
  const bySection = useGetBySection({ query: { queryKey: getGetBySectionQueryKey() } });
  const trend     = useGetMonthlyTrend({ query: { queryKey: getGetMonthlyTrendQueryKey() } });

  const isLoading = summary.isLoading || byPayment.isLoading || bySrf.isLoading || bySection.isLoading || trend.isLoading;

  function refresh() {
    qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    qc.invalidateQueries({ queryKey: getGetByPaymentStatusQueryKey() });
    qc.invalidateQueries({ queryKey: getGetBySrfStatusQueryKey() });
    qc.invalidateQueries({ queryKey: getGetBySectionQueryKey() });
    qc.invalidateQueries({ queryKey: getGetMonthlyTrendQueryKey() });
    qc.invalidateQueries({ queryKey: ["dashboard", "pending-claims"] });
  }

  const s = summary.data;

  return (
    <div className="p-6 space-y-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Financial Summary</h1>
          <p className="text-muted-foreground text-sm mt-0.5">CFS Operating System — Plant 1 MTCE</p>
        </div>
        <CommonControls loading={isLoading} onRefresh={refresh} lastRefreshedDate={summary.dataUpdatedAt} />
      </div>

      {/* Pending Claims Notification */}
      <PendingClaimsPanel />

      {/* Commercial KPIs */}
      <div>
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Commercial</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <KpiCard label="Total SRFs" value={String(s?.totalRecords ?? "—")} color="text-blue-600" />
          <KpiCard label="Total Quotation" value={s ? MYR(s.totalQuotationValue) : "—"} />
          <KpiCard label="Total PO Value" value={s ? MYR(s.totalPoValue) : "—"} />
          <KpiCard label="Total Invoiced" value={s ? MYR(s.totalInvoiced) : "—"} />
          <KpiCard label="Total Cost" value={s ? MYR(s.totalCost) : "—"} />
        </div>
      </div>

      {/* Profit + Payment KPIs */}
      <div>
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Profit & Payment</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard
            label="Total Profit"
            value={s ? MYR(s.totalProfit) : "—"}
            color={s ? (s.totalProfit >= 0 ? "text-emerald-600" : "text-red-500") : undefined}
          />
          <KpiCard
            label="Avg Margin %"
            value={s ? PCT(s.avgMarginPercent) : "—"}
            color={s ? (s.avgMarginPercent >= 0 ? "text-emerald-600" : "text-red-500") : undefined}
          />
          <KpiCard
            label="Paid"
            value={s ? `${s.paidCount} records` : "—"}
            sub={s ? MYR(s.paidAmount) : undefined}
            color="text-emerald-600"
          />
          <KpiCard
            label="Pending Payment"
            value={s ? `${s.pendingPaymentCount} records` : "—"}
            sub={s ? MYR(s.pendingPaymentAmount) : undefined}
            color="text-amber-500"
          />
        </div>
      </div>

      {/* Claim Progress KPIs */}
      <div>
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Claim Progress</p>
        <div className="grid grid-cols-2 gap-3">
          <KpiCard label="SRF Completed" value={s ? String(s.completedSrfCount) : "—"} color="text-emerald-600"
            sub={s ? `${s.totalRecords ? ((s.completedSrfCount / s.totalRecords) * 100).toFixed(0) : 0}% of total` : undefined} />
          <KpiCard label="SRF Pending" value={s ? String(s.pendingSrfCount) : "—"} color="text-amber-500"
            sub={s ? `${s.totalRecords ? ((s.pendingSrfCount / s.totalRecords) * 100).toFixed(0) : 0}% of total` : undefined} />
        </div>
      </div>

      {/* Payment Status + SRF Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-lg p-4">
          <h3 className="font-semibold text-sm mb-4">Payment Status Breakdown</h3>
          {byPayment.data && byPayment.data.length > 0 ? (
            <div className="flex gap-4 items-center">
              <ResponsiveContainer width="50%" height={180}>
                <PieChart>
                  <Pie data={byPayment.data} dataKey="count" nameKey="paymentStatus"
                    cx="50%" cy="50%" innerRadius={48} outerRadius={76} paddingAngle={2}>
                    {byPayment.data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-col gap-2.5 text-xs flex-1">
                {byPayment.data.map((d, i) => (
                  <div key={d.paymentStatus} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    <span className="text-muted-foreground truncate flex-1">{d.paymentStatus}</span>
                    <span className="font-bold">{d.count}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : <p className="text-muted-foreground text-xs py-8 text-center">No data</p>}
        </div>

        <div className="bg-card border border-border rounded-lg p-4">
          <h3 className="font-semibold text-sm mb-4">SRF Submission Status</h3>
          {bySrf.data && bySrf.data.length > 0 ? (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={bySrf.data} layout="vertical" margin={{ left: 4, right: 20, top: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(0,0,0,0.06)" />
                <XAxis type="number" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="srfSubmission" tick={{ fontSize: 10 }} width={130} tickLine={false} axisLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="count" name="Count" fill="#3b82f6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <p className="text-muted-foreground text-xs py-8 text-center">No data</p>}
        </div>
      </div>

      {/* Section Performance */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="font-semibold text-sm mb-4">Performance by Section</h3>
        {bySection.data && bySection.data.length > 0 ? (
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={bySection.data} margin={{ left: 8, right: 8, top: 4, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
              <XAxis dataKey="section" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} angle={-30} textAnchor="end" interval={0} />
              <YAxis tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
              <Bar dataKey="totalQuotationValue" name="Quotation" fill="#3b82f6" radius={[4,4,0,0]} />
              <Bar dataKey="totalInvoiced" name="Invoiced" fill="#10b981" radius={[4,4,0,0]} />
              <Bar dataKey="totalProfit" name="Profit" fill="#f59e0b" radius={[4,4,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : <p className="text-muted-foreground text-xs py-8 text-center">No data</p>}
      </div>

      {/* Monthly Trend */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="font-semibold text-sm mb-4">Monthly Trend — Quotation / Invoiced / Profit (MYR)</h3>
        {trend.data && trend.data.length > 0 ? (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={trend.data} margin={{ left: 8, right: 8, top: 4, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="quotationValue" name="Quotation" stroke="#3b82f6" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="invoiced" name="Invoiced" stroke="#10b981" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="profit" name="Profit" stroke="#f59e0b" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : <p className="text-muted-foreground text-xs py-8 text-center">No data</p>}
      </div>
    </div>
  );
}
