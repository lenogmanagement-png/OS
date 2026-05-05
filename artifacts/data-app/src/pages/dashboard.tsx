import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetDashboardSummary,
  useGetContractsByStatus,
  useGetContractsByType,
  useGetVarianceTrend,
  useGetTopContracts,
  getGetDashboardSummaryQueryKey,
  getGetContractsByStatusQueryKey,
  getGetContractsByTypeQueryKey,
  getGetVarianceTrendQueryKey,
  getGetTopContractsQueryKey,
} from "@workspace/api-client-react";
import { CSVLink } from "react-csv";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, ComposedChart,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CommonControls } from "@/components/common-controls";
import { CHART_COLORS, CHART_COLOR_LIST, formatCurrency, formatPercent, formatCompact, formatDate } from "@/lib/format";
import { ArrowUpIcon, ArrowDownIcon, Download, ArrowUp, ArrowDown } from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

const DATA_SOURCES = ["CFS DB"];

function KPICard({ title, value, subtext, trend, loading }: { title: string, value: string, subtext?: string, trend?: "up" | "down" | "neutral", loading?: boolean }) {
  return (
    <Card>
      <CardContent className="p-6">
        {loading ? (
          <>
            <Skeleton className="h-4 w-24 mb-2" />
            <Skeleton className="h-8 w-32" />
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="text-2xl font-bold mt-1" style={{ color: CHART_COLORS.blue }}>{value}</p>
            {subtext && (
              <div className="flex items-center gap-1 mt-1">
                {trend === "up" && <ArrowUpIcon className="w-3 h-3 text-green-600" />}
                {trend === "down" && <ArrowDownIcon className="w-3 h-3 text-red-600" />}
                <span className={`text-sm ${trend === 'up' ? 'text-green-600' : trend === 'down' ? 'text-red-600' : 'text-muted-foreground'}`}>{subtext}</span>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div style={{ backgroundColor: "#fff", borderRadius: "6px", padding: "10px 14px", border: "1px solid #e0e0e0", color: "#1a1a1a", fontSize: "13px" }}>
      <div style={{ marginBottom: "6px", fontWeight: 500, display: "flex", alignItems: "center", gap: "6px" }}>{label}</div>
      {payload.map((entry: any, index: number) => (
        <div key={index} style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px" }}>
          {entry.color && entry.color !== "#ffffff" && (
            <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", backgroundColor: entry.color, flexShrink: 0 }} />
          )}
          <span style={{ color: "#444" }}>{entry.name}</span>
          <span style={{ marginLeft: "auto", fontWeight: 600 }}>
            {typeof entry.value === "number" ? formatCurrency(entry.value) : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function CustomLegend({ payload }: any) {
  if (!payload || payload.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "8px 16px", fontSize: "13px", marginTop: "8px" }}>
      {payload.map((entry: any, index: number) => (
        <div key={index} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", backgroundColor: entry.color, flexShrink: 0 }} />
          <span>{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const summaryQuery = useGetDashboardSummary();
  const statusQuery = useGetContractsByStatus();
  const typeQuery = useGetContractsByType();
  const trendQuery = useGetVarianceTrend();
  const topQuery = useGetTopContracts();

  const loading = summaryQuery.isLoading || statusQuery.isLoading || typeQuery.isLoading || trendQuery.isLoading || topQuery.isLoading
    || summaryQuery.isFetching || statusQuery.isFetching || typeQuery.isFetching || trendQuery.isFetching || topQuery.isFetching;

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetContractsByStatusQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetContractsByTypeQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetVarianceTrendQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetTopContractsQueryKey() });
  };

  const isDark = document.documentElement.classList.contains("dark");
  const gridColor = isDark ? "rgba(255,255,255,0.08)" : "#e5e5e5";
  const tickColor = isDark ? "#98999C" : "#71717a";

  const summary = summaryQuery.data;

  return (
    <div className="min-h-screen bg-background px-5 py-4 pt-[32px] pb-[32px] pl-[24px] pr-[24px]">
      <div className="max-w-[1400px] mx-auto">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="pt-2">
            <h1 className="font-bold text-[32px] tracking-tight">Financial Summary</h1>
            <p className="text-muted-foreground mt-1.5 text-[14px]">Contract Operating System Overview</p>
            {DATA_SOURCES.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-[12px] text-muted-foreground shrink-0">Data Sources:</span>
                {DATA_SOURCES.map((source) => (
                  <span
                    key={source}
                    className="text-[12px] font-bold rounded px-2 py-0.5 truncate print:!bg-[rgb(229,231,235)] print:!text-[rgb(75,85,99)]"
                    title={source}
                    style={{
                      maxWidth: "20ch",
                      backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "rgb(229, 231, 235)",
                      color: isDark ? "#c8c9cc" : "rgb(75, 85, 99)",
                    }}
                  >
                    {source}
                  </span>
                ))}
              </div>
            )}
          </div>
          <CommonControls loading={loading} onRefresh={handleRefresh} lastRefreshedDate={summaryQuery.dataUpdatedAt} />
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
          <KPICard title="Total Contracts" value={summary ? summary.totalContracts.toLocaleString() : "--"} subtext={summary ? `${summary.activeContracts} active` : undefined} loading={loading} />
          <KPICard title="Total Contract Value" value={summary ? formatCurrency(summary.totalContractValue) : "--"} loading={loading} />
          <KPICard title="Budget vs Actual" value={summary ? `${formatCurrency(summary.totalBudget)} / ${formatCurrency(summary.totalActualSpend)}` : "--"} loading={loading} />
          <KPICard 
            title="Overall Variance" 
            value={summary ? formatPercent(summary.overallVariancePercent) : "--"} 
            trend={summary ? (summary.overallVariancePercent >= 0 ? "up" : "down") : "neutral"}
            subtext={summary ? formatCurrency(summary.totalVariance) : undefined}
            loading={loading} 
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
          <Card>
            <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Variance Trend</CardTitle>
              {!loading && trendQuery.data && trendQuery.data.length > 0 && (
                <CSVLink data={trendQuery.data} filename="variance-trend.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }}>
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="w-full h-[300px]" /> : trendQuery.data && trendQuery.data.length > 0 ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <ComposedChart data={trendQuery.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <YAxis tickFormatter={formatCompact} tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(0,0,0,0.05)', stroke: 'none' }} />
                    <Legend content={<CustomLegend />} />
                    <Bar dataKey="variance" name="Variance" fill={CHART_COLORS.purple} fillOpacity={0.8} activeBar={{ fillOpacity: 1 }} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    <Line type="monotone" dataKey="budget" name="Budget" stroke={CHART_COLORS.blue} strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="actual" name="Actual" stroke={CHART_COLORS.pink} strokeWidth={2} dot={false} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[300px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Budget vs Actual by Status</CardTitle>
              {!loading && statusQuery.data && statusQuery.data.length > 0 && (
                <CSVLink data={statusQuery.data} filename="budget-vs-actual-by-status.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }}>
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="w-full h-[300px]" /> : statusQuery.data && statusQuery.data.length > 0 ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <BarChart data={statusQuery.data}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                    <XAxis dataKey="status" tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <YAxis tickFormatter={formatCompact} tick={{ fontSize: 12, fill: tickColor }} stroke={tickColor} />
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} cursor={false} />
                    <Legend content={<CustomLegend />} />
                    <Bar dataKey="totalBudget" name="Budget" fill={CHART_COLORS.blue} fillOpacity={0.8} isAnimationActive={false} radius={[2, 2, 0, 0]} />
                    <Bar dataKey="totalActual" name="Actual" fill={CHART_COLORS.purple} fillOpacity={0.8} isAnimationActive={false} radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[300px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
          <Card className="lg:col-span-1">
            <CardHeader className="px-4 pt-4 pb-2 flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Contract Types</CardTitle>
              {!loading && typeQuery.data && typeQuery.data.length > 0 && (
                <CSVLink data={typeQuery.data} filename="contract-types.csv" className="print:hidden flex items-center justify-center w-[26px] h-[26px] rounded-[6px] transition-colors hover:opacity-80" style={{ backgroundColor: isDark ? "rgba(255,255,255,0.1)" : "#F0F1F2", color: isDark ? "#c8c9cc" : "#4b5563" }}>
                  <Download className="w-3.5 h-3.5" />
                </CSVLink>
              )}
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="w-full h-[300px]" /> : typeQuery.data && typeQuery.data.length > 0 ? (
                <ResponsiveContainer width="100%" height={300} debounce={0}>
                  <PieChart>
                    <Pie data={typeQuery.data} dataKey="count" nameKey="contractType" cx="50%" cy="50%" outerRadius={100} innerRadius={60} cornerRadius={2} paddingAngle={2} isAnimationActive={false} stroke="none">
                      {typeQuery.data.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={CHART_COLOR_LIST[index % CHART_COLOR_LIST.length]} />
                      ))}
                    </Pie>
                    <RechartsTooltip content={<CustomTooltip />} isAnimationActive={false} />
                    <Legend content={<CustomLegend />} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-full h-[300px] flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base flex justify-between items-center">
                Top Contracts by Value
                <Link href="/contracts" className="text-sm text-primary hover:underline font-normal">View all</Link>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                </div>
              ) : topQuery.data && topQuery.data.length > 0 ? (
                <div className="rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Contract</TableHead>
                        <TableHead>Vendor/Client</TableHead>
                        <TableHead className="text-right">Value</TableHead>
                        <TableHead className="text-right">Budget / Actual</TableHead>
                        <TableHead className="text-right">Variance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {topQuery.data.map((contract) => {
                        const vPct = contract.variancePercent;
                        const isPos = vPct >= 0;
                        return (
                          <TableRow key={contract.id}>
                            <TableCell className="font-medium">
                              <Link href={`/contracts/${contract.id}`} className="hover:underline">{contract.contractName}</Link>
                            </TableCell>
                            <TableCell>{contract.clientVendor}</TableCell>
                            <TableCell className="text-right">{formatCurrency(contract.contractValue)}</TableCell>
                            <TableCell className="text-right text-muted-foreground text-xs">
                              {formatCompact(contract.budgetAmount)} / {formatCompact(contract.actualSpend)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className={`inline-flex items-center gap-1 ${isPos ? 'text-green-600' : 'text-red-600'}`}>
                                {isPos ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                                {formatPercent(Math.abs(vPct))}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="w-full h-[250px] flex items-center justify-center text-muted-foreground">No top contracts found.</div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
