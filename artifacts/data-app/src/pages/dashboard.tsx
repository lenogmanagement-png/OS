import { useQueryClient } from "@tanstack/react-query";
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

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PCT = (n: number | null | undefined) => n == null ? "—" : n.toFixed(1) + "%";

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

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
        {/* Payment Status Donut */}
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

        {/* SRF Submission Status */}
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
