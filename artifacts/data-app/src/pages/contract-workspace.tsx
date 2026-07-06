import { useState, useEffect, useMemo, Fragment } from "react";
import { useParams, Link, useLocation } from "wouter";
import {
  useGetContract, useGetContractChildren,
  getGetContractQueryKey, getGetContractChildrenQueryKey,
  useGetManpowerByContract, useCreateManpower, useUpdateManpower, useDeleteManpower,
  useGetSorByContract, useCreateSor, useUpdateSor, useDeleteSor,
} from "@workspace/api-client-react";
import type { Contract } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, FileText, ClipboardList, Plus,
  Users, ListChecks, Trash2, Pencil, X, Check,
  LayoutGrid, BarChart3, DollarSign, Receipt, FileClock,
  Wallet, Coins, Percent, Inbox, Loader, CheckCircle2, XCircle,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { detectCurrentStage, completedStages, isFullyComplete, srfStatus, SRF_STAGES, TOTAL_STAGES, REQUIRED_STAGES } from "@/lib/srf-stages";
import KanbanBoard, { type SrfRecord } from "@/components/kanban-board";
import ManpowerPlanner from "@/components/manpower-planner";
import ContractAnalysis from "@/components/contract-analysis";

const PARENT_TABS = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "analysis", label: "Analysis", icon: BarChart3 },
  { id: "contract-records", label: "SRF List", icon: FileText },
  { id: "srf-board", label: "SRF Kanban", icon: LayoutGrid },
  { id: "manpower-planner", label: "Manpower Planner", icon: Users },
  { id: "manpower", label: "Active Manpower", icon: Users },
  { id: "sor", label: "Schedule of Rate", icon: ListChecks },
] as const;
type TabId = typeof PARENT_TABS[number]["id"];

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "RM " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const RMINT = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : (n * 100).toFixed(1) + "%";

const formInput = (key: string, placeholder: string, formState: Record<string, string>, setFormState: React.Dispatch<React.SetStateAction<Record<string, string>>>, type = "text") => (
  <Input type={type} value={formState[key] ?? ""} onChange={e => setFormState(prev => ({ ...prev, [key]: e.target.value }))} placeholder={placeholder} className="h-7 text-xs px-2" />
);

const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-primary/15 text-primary border-primary/30",
  Processing: "bg-accent/20 text-accent-foreground border-accent/30",
  Payment: "bg-secondary/20 text-secondary-foreground border-secondary/30",
  Pending: "bg-muted/40 text-muted-foreground border-border",
};

type ChildRecord = {
  id: number;
  quotationNo: string;
  quotationValue: number | null;
  description: string | null;
  section: string | null;
  jobType: string | null;
  srfReference: string | null;
  poNo: string | null;
  poValue: number | null;
  invoiceNo: string | null;
  invoiceAmount: number | null;
  cost: number | null;
  totalCost: number | null;
  profit: number | null;
  margin: number | null;
  srfSubmission: string | null;
  paymentStatus: string | null;
  scStatus: string | null;
  erpDate: string | null;
  expectedPayment: string | null;
  mcsApproved: boolean | null;
  invoiceApproved: boolean | null;
  cwcApproval: string | null;
  subSrfForm: boolean | null;
  subCwc: boolean | null;
  subMcs: boolean | null;
  subInvoice: boolean | null;
  subSupportingDocs: boolean | null;
  subTransmittal: boolean | null;
  dateStart: string | null;
  dateEnd: string | null;
};

function docApprovalStatus(r: ChildRecord): string {
  const mcs = r.mcsApproved;
  const cwc = r.cwcApproval === "Yes";
  const inv = r.invoiceApproved;
  const anySet = mcs || cwc || inv;
  if (!anySet) return "Blank";
  const allSet = mcs && cwc && inv;
  if (!allSet) return "Pending";
  // Stage 8 submission complete?
  const subComplete =
    r.subSrfForm && r.subCwc && r.subMcs &&
    r.subInvoice && r.subSupportingDocs && r.subTransmittal;
  return subComplete ? "Completed" : "Approved";
}

function docSubmissionStatus(r: ChildRecord): { label: string; variant: string } {
  const items = [
    r.subSrfForm, r.subCwc, r.subMcs,
    r.subInvoice, r.subSupportingDocs, r.subTransmittal,
  ];
  const done = items.filter(Boolean).length;
  if (done === items.length) return { label: "Complete", variant: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30" };
  if (done > 0) return { label: "Ongoing", variant: "bg-amber-500/15 text-amber-700 border-amber-500/30" };
  return { label: "Pending", variant: "bg-muted/40 text-muted-foreground border-border" };
}

function StageTile({ stageId, isDone }: { stageId: number; isDone: boolean }) {
  return (
    <div
      className={`w-5 h-5 rounded-sm flex items-center justify-center text-[9px] font-bold transition-all ${
        isDone
          ? "bg-emerald-500 text-white shadow-[0_0_6px_rgba(16,185,129,0.5)]"
          : "bg-muted border border-border text-muted-foreground"
      }`}
      title={SRF_STAGES.find(s => s.id === stageId)?.name}
    >
      {stageId}
    </div>
  );
}

function StageTiles({ r }: { r: ChildRecord }) {
  const current = detectCurrentStage(r);
  const done = completedStages(r);
  const complete = isFullyComplete(r);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-0.5">
        {SRF_STAGES.filter(s => !s.optional).map(s => (
          <StageTile key={s.id} stageId={s.id} isDone={s.id < current || (s.id === current && s.isDone(r))} />
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
          <div
            className={`h-full rounded-full ${complete ? "bg-emerald-500" : "bg-primary"}`}
            style={{ width: `${complete ? 100 : (done / REQUIRED_STAGES) * 100}%` }}
          />
        </div>
        <span className="text-[9px] tabular-nums text-muted-foreground shrink-0">
          {complete ? `${REQUIRED_STAGES}/${REQUIRED_STAGES}` : `${done}/${REQUIRED_STAGES}`}
        </span>
      </div>
    </div>
  );
}

function StageBadge({ r }: { r: ChildRecord }) {
  const current = detectCurrentStage(r);
  const done = completedStages(r);
  const complete = isFullyComplete(r);
  return (
    <div className="flex items-center gap-1.5 min-w-[70px]">
      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full ${complete ? "bg-emerald-500" : "bg-primary"}`}
          style={{ width: `${complete ? 100 : (done / REQUIRED_STAGES) * 100}%` }}
        />
      </div>
      <span className={`text-[9px] tabular-nums shrink-0 ${complete ? "text-emerald-600" : "text-muted-foreground"}`}>
        {complete ? `${REQUIRED_STAGES}/${REQUIRED_STAGES}` : `${done}/${REQUIRED_STAGES}`}
      </span>
    </div>
  );
}

export default function ContractWorkspace() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const id = params.id ? parseInt(params.id) : null;
  const [tab, setTab] = useState<TabId>(() => {
    const hash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
    return (hash as TabId) || "overview";
  });
  const [srfSearch, setSrfSearch] = useState("");

  const { data: contract, isLoading } = useGetContract(id as number, {
    query: { enabled: !!id, queryKey: getGetContractQueryKey(id as number) },
  });
  const children = useGetContractChildren(id as number, {
    query: { enabled: !!id, queryKey: getGetContractChildrenQueryKey(id as number) },
  });

  const { data: manpower, isLoading: mpLoading } = useGetManpowerByContract(id as number, {
    query: { enabled: !!id && !contract?.parentContractId, queryKey: ["manpower", id] },
  });
  const { data: sor, isLoading: sorLoading } = useGetSorByContract(id as number, {
    query: { enabled: !!id && !contract?.parentContractId, queryKey: ["sor", id] },
  });

  // Aggregate rollups across all SRF children for the Overview metric cards.
  const rollup = useMemo(() => {
    const rows = (children.data ?? []) as any[];
    // Money rollups exclude cancelled SRFs (their revenue/cost never realizes);
    // the count cards below still tally every SRF including cancelled ones.
    const active = rows.filter(r => srfStatus(r) !== "Cancelled");
    const sum = (fn: (r: any) => number | null | undefined) =>
      active.reduce((s, r) => s + (fn(r) ?? 0), 0);
    const totalPo = sum(r => r.poValue);
    const totalInvoiced = sum(r => r.invoiceAmount);
    const pendingSc = active
      .filter(r => r.scStatus !== "Submitted")
      .reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);
    const paymentReceived = active
      .filter(r => r.paymentStatus === "Paid")
      .reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);
    const totalCost = sum(r => r.totalCost);
    const margin = totalInvoiced > 0 ? (totalInvoiced - totalCost) / totalInvoiced : null;
    let ongoing = 0, closed = 0, cancelled = 0;
    for (const r of rows) {
      const s = srfStatus(r);
      if (s === "Ongoing") ongoing++;
      else if (s === "Closed") closed++;
      else cancelled++;
    }
    return {
      totalPo, totalInvoiced, pendingSc, paymentReceived, totalCost, margin,
      received: rows.length, ongoing, closed, cancelled,
    };
  }, [children.data]);

  // Redirect SRF records to the stage-based detail page (must be after all hooks)
  useEffect(() => {
    if (!isLoading && contract && contract.parentContractId) {
      setLocation(`/contracts/${id}/edit`);
    }
  }, [isLoading, contract, id, setLocation]);

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-[1200px] mx-auto">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (!contract) {
    return (
      <div className="p-6 max-w-[1200px] mx-auto">
        <div className="text-center py-20">
          <p className="text-muted-foreground">Contract not found.</p>
          <Link href="/contracts" className="text-primary underline text-sm mt-2 inline-block">
            Back to Contract Record
          </Link>
        </div>
      </div>
    );
  }

  const c = contract;

  return (
    <div className="p-6 space-y-5 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
            <Link href="/contracts" className="hover:text-foreground flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              Contract Record
            </Link>
            <span className="text-muted-foreground/40">/</span>
            <span className="text-foreground font-medium">{c.ctrNumber || c.srfReference || c.quotationNo}</span>
          </div>
          <h1 className="text-xl font-bold">{c.description || "—"}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <Badge variant="outline" className="text-[10px]">{c.type || "—"}</Badge>
            <Badge variant="outline" className="text-[10px]">{c.section || "—"}</Badge>
            <Badge variant="outline" className="text-[10px]">{c.jobType || "—"}</Badge>
            {c.paymentStatus && (
              <Badge className={`text-[10px] ${
                c.paymentStatus === "Paid" ? "bg-emerald-100 text-emerald-800" :
                c.paymentStatus === "Processing" ? "bg-blue-100 text-blue-800" :
                "bg-amber-100 text-amber-800"
              }`}>{c.paymentStatus}</Badge>
            )}
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Link href={`/contracts/${c.id}/edit`}>
            <Button size="sm" variant="outline" className="gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Edit Record
            </Button>
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={v => { setTab(v as TabId); if (typeof window !== "undefined") window.location.hash = v; }}>
        <TabsList className="h-9 flex-wrap gap-y-1">
          {PARENT_TABS.map(t => {
            const Icon = t.icon;
            return (
              <TabsTrigger key={t.id} value={t.id} className="text-xs gap-1.5 px-3">
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-4 space-y-4">
          {/* Contract Details */}
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="bg-muted/30 px-4 py-2.5 border-b">
              <h3 className="text-sm font-semibold">Contract Details</h3>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <Detail label="Contract Value" value={MYR(c.poValue ?? c.quotationValue ?? c.initialPoValue)} />
              <Detail label="Contract Code" value={c.ctrNumber} />
              <Detail label="Contract Details" value={c.description} />
              <Detail label="CTR Number" value={c.ctrNumber} />
              <Detail label="OPU / Plant" value={c.plant} />
              <Detail label="Contract Start Date" value={c.dateStart} />
              <Detail label="Contract End Date" value={c.dateEnd} />
            </div>
          </div>

          {/* Financial rollups */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <MetricCard label="Total PO Value Received" value={MYR(rollup.totalPo)} icon={DollarSign} tone="primary" />
            <MetricCard label="Total Invoiced" value={MYR(rollup.totalInvoiced)} icon={Receipt} tone="blue" />
            <MetricCard label="Total Pending SC" value={MYR(rollup.pendingSc)} icon={FileClock} tone="amber" />
            <MetricCard label="Total Payment Received" value={MYR(rollup.paymentReceived)} icon={Wallet} tone="emerald" />
            <MetricCard label="Total Cost" value={MYR(rollup.totalCost)} icon={Coins} tone="rose" />
            <MetricCard
              label="Overall Profit Margin"
              value={PCT(rollup.margin)}
              icon={Percent}
              tone={(rollup.margin ?? 0) >= 0 ? "emerald" : "rose"}
            />
          </div>

          {/* SRF count rollups */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard label="Total SRF Received" value={rollup.received} icon={Inbox} tone="primary" />
            <MetricCard label="Total SRF Ongoing" value={rollup.ongoing} icon={Loader} tone="amber" />
            <MetricCard label="Total SRF Closed" value={rollup.closed} icon={CheckCircle2} tone="emerald" />
            <MetricCard label="Total SRF Cancelled" value={rollup.cancelled} icon={XCircle} tone="rose" />
          </div>
        </TabsContent>

        {/* Analysis */}
        <TabsContent value="analysis" className="mt-4">
          {children.isLoading ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-72 w-full" />)}
            </div>
          ) : !children.data || children.data.length === 0 ? (
            <div className="bg-card border rounded-lg p-10 text-center text-muted-foreground text-sm">
              <BarChart3 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
              <p>No SRF records to analyze yet.</p>
            </div>
          ) : (
            <ContractAnalysis records={children.data as any[]} />
          )}
        </TabsContent>

        {/* Contract Records */}
        <TabsContent value="contract-records" className="mt-4">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                SRF Records for {c.ctrNumber || c.srfReference || c.quotationNo}
                {children.data && <span className="ml-2 text-xs text-muted-foreground font-normal">({children.data.length} records)</span>}
              </h3>
              <Link href={`/contracts/new?parentId=${id}`}>
                <Button size="sm" className="gap-1.5 h-7 text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  New SRF
                </Button>
              </Link>
            </div>
            {children.isLoading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : !children.data || children.data.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                <FileText className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                <p>No SRF records under this contract yet.</p>
                <Link href={`/contracts/new?parentId=${id}`} className="text-primary underline text-xs mt-2 inline-block">
                  Add a new SRF record
                </Link>
              </div>
            ) : (
              <div className="flex flex-col">
                <div className="px-3 py-2 border-b">
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                    <Input
                      value={srfSearch}
                      onChange={e => setSrfSearch(e.target.value)}
                      placeholder="Search SRF No, Description, QT, PO, Invoice No..."
                      className="pl-7 h-7 text-xs"
                    />
                  </div>
                </div>
                <table className="w-full text-[11px]" style={{ tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '6%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '6%' }} />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">No</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">SRF No</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Description</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">QT No</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">QT Val</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">PO No</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">PO Val</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Stage</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Doc App</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Doc Sub</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Inv No</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">Inv Val</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">Cost</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">Total</th>
                      <th className="text-right px-1.5 py-2 font-semibold text-muted-foreground">Margin</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">ERP</th>
                      <th className="text-left px-1.5 py-2 font-semibold text-muted-foreground">Expected</th>
                    </tr>
                  </thead>
                  {(() => {
                    const q = srfSearch.toLowerCase().trim();
                    const rows = (children.data as ChildRecord[]).filter((r: any) => {
                      if (!q) return true;
                      const hay = [
                        r.srfReference, r.description, r.quotationNo, r.poNo,
                        r.invoiceNo, r.scStatus, r.paymentStatus,
                      ].filter(Boolean).join(" ").toLowerCase();
                      return hay.includes(q);
                    });
                    return (
                      <>
                        <tbody>
                          {rows.map((r: any, idx: number) => {
                            const docApp = docApprovalStatus(r);
                            const docAppColor =
                              docApp === "Completed" ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30" :
                              docApp === "Approved" ? "bg-primary/15 text-primary border-primary/30" :
                              docApp === "Pending" ? "bg-amber-500/15 text-amber-700 border-amber-500/30" :
                              "bg-muted/40 text-muted-foreground border-border";
                            const docSub = docSubmissionStatus(r);
                            return (
                              <tr
                                key={r.id}
                                className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors cursor-pointer"
                                onClick={() => setLocation(`/contracts/${r.id}`)}
                              >
                                <td className="px-1.5 py-1 text-center tabular-nums text-muted-foreground">{idx + 1}</td>
                                <td className="px-1.5 py-1 truncate font-medium text-primary">{r.srfReference || "—"}</td>
                                <td className="px-1.5 py-1 truncate text-muted-foreground" title={r.description || ""}>{r.description || "—"}</td>
                                <td className="px-1.5 py-1 truncate">{r.quotationNo || "—"}</td>
                                <td className="px-1.5 py-1 text-right tabular-nums">{MYR(r.quotationValue)}</td>
                                <td className="px-1.5 py-1 truncate">{r.poNo || "—"}</td>
                                <td className="px-1.5 py-1 text-right tabular-nums">{MYR(r.poValue)}</td>
                                <td className="px-1.5 py-1"><StageBadge r={r} /></td>
                                <td className="px-1.5 py-1">
                                  <Badge variant="outline" className={`text-[10px] px-1 py-0 ${docAppColor}`}>
                                    {docApp}
                                  </Badge>
                                </td>
                                <td className="px-1.5 py-1">
                                  <Badge variant="outline" className={`text-[10px] px-1 py-0 ${docSub.variant}`}>
                                    {docSub.label}
                                  </Badge>
                                </td>
                                <td className="px-1.5 py-1 truncate">{r.invoiceNo || "—"}</td>
                                <td className="px-1.5 py-1 text-right tabular-nums">{MYR(r.invoiceAmount)}</td>
                                <td className="px-1.5 py-1 text-right tabular-nums">{MYR(r.cost)}</td>
                                <td className="px-1.5 py-1 text-right tabular-nums">{MYR(r.totalCost)}</td>
                                <td className={`px-1.5 py-1 text-right tabular-nums ${(r.margin ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                                  {PCT(r.margin)}
                                </td>
                                <td className="px-1.5 py-1">
                                  <Badge variant="outline" className={`text-[10px] px-1 py-0 ${PAYMENT_COLORS[r.paymentStatus || ""] ?? PAYMENT_COLORS["Pending"]}`}>
                                    {r.paymentStatus || "Pending"}
                                  </Badge>
                                </td>
                                <td className="px-1.5 py-1 truncate text-muted-foreground">{r.expectedPayment || "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                            <td className="px-1.5 py-2" colSpan={10}>Total ({rows.length} SRF records)</td>
                            <td className="px-1.5 py-2 text-right tabular-nums">
                              {MYR(rows.reduce((sum: number, r: any) => sum + (r.invoiceAmount ?? 0), 0))}
                            </td>
                            <td className="px-1.5 py-2 text-right tabular-nums">
                              {MYR(rows.reduce((sum: number, r: any) => sum + (r.cost ?? 0), 0))}
                            </td>
                            <td className="px-1.5 py-2 text-right tabular-nums">
                              {MYR(rows.reduce((sum: number, r: any) => sum + (r.totalCost ?? 0), 0))}
                            </td>
                            <td className="px-1.5 py-2 text-right tabular-nums text-emerald-700">
                              {(() => {
                                const totalInv = rows.reduce((sum: number, r: any) => sum + (r.invoiceAmount ?? 0), 0);
                                const totalCost = rows.reduce((sum: number, r: any) => sum + (r.totalCost ?? 0), 0);
                                return totalInv > 0 ? PCT((totalInv - totalCost) / totalInv) : "—";
                              })()}
                            </td>
                            <td className="px-1.5 py-2" colSpan={3} />
                          </tr>
                        </tfoot>
                      </>
                    );
                  })()}
                </table>
              </div>
            )}
          </div>
        </TabsContent>

        {/* SRF Kanban Tab */}
        <TabsContent value="srf-board" className="mt-4">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                SRF Kanban for {c.ctrNumber || c.srfReference || c.quotationNo}
                {children.data && <span className="ml-2 text-xs text-muted-foreground font-normal">({children.data.length} records)</span>}
              </h3>
              <Link href={`/contracts/new?parentId=${id}`}>
                <Button size="sm" className="gap-1.5 h-7 text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  New SRF
                </Button>
              </Link>
            </div>
            {children.isLoading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : !children.data || children.data.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                <FileText className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                <p>No SRF records under this contract yet.</p>
                <Link href={`/contracts/new?parentId=${id}`} className="text-primary underline text-xs mt-2 inline-block">
                  Add a new SRF record
                </Link>
              </div>
            ) : (
              <div className="p-3">
                <KanbanBoard
                  records={(children.data ?? []) as SrfRecord[]}
                  showParent={false}
                />
              </div>
            )}
          </div>
        </TabsContent>

        {/* Manpower Planner Tab */}
        <TabsContent value="manpower-planner" className="mt-4">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                Manpower Planner for {c.ctrNumber || c.srfReference || c.quotationNo}
                {children.data && <span className="ml-2 text-xs text-muted-foreground font-normal">({children.data.length} SRFs)</span>}
              </h3>
              <Link href={`/contracts/new?parentId=${id}`}>
                <Button size="sm" className="gap-1.5 h-7 text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  New SRF
                </Button>
              </Link>
            </div>
            {children.isLoading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : (
              <div className="p-3">
                <ManpowerPlanner
                  contractId={id as number}
                  srfs={(children.data ?? []) as SrfRecord[]}
                />
              </div>
            )}
          </div>
        </TabsContent>

        {/* Active Manpower Tab */}
        <TabsContent value="manpower" className="mt-4">
          <ManpowerTable contractId={id as number} data={manpower ?? []} isLoading={mpLoading} sorData={sor ?? []} />
        </TabsContent>

        {/* Schedule of Rate Tab */}
        <TabsContent value="sor" className="mt-4">
          <SorTable contractId={id as number} data={sor ?? []} isLoading={sorLoading} />
        </TabsContent>

      </Tabs>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</p>
      <p className="text-sm mt-0.5">{value || "—"}</p>
    </div>
  );
}

const METRIC_TONES: Record<string, { icon: string; bg: string }> = {
  primary: { icon: "text-primary", bg: "bg-primary/10" },
  blue: { icon: "text-blue-600", bg: "bg-blue-500/10" },
  amber: { icon: "text-amber-600", bg: "bg-amber-500/10" },
  emerald: { icon: "text-emerald-600", bg: "bg-emerald-500/10" },
  rose: { icon: "text-rose-600", bg: "bg-rose-500/10" },
};

function MetricCard({
  label, value, icon: Icon, tone = "primary",
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof METRIC_TONES;
}) {
  const t = METRIC_TONES[tone] ?? METRIC_TONES.primary;
  return (
    <div className="bg-card border rounded-lg p-3.5 flex flex-col gap-2">
      <div className={`w-8 h-8 rounded-md flex items-center justify-center ${t.bg}`}>
        <Icon className={`w-4 h-4 ${t.icon}`} />
      </div>
      <div>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold leading-tight">{label}</p>
        <p className="text-lg font-bold mt-1 tabular-nums">{value}</p>
      </div>
    </div>
  );
}

/* ───────── Manpower Table ───────── */
function ManpowerTable({ contractId, data, isLoading, sorData }: { contractId: number; data: any[]; isLoading: boolean; sorData: any[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const createM = useCreateManpower();
  const updateM = useUpdateManpower();
  const deleteM = useDeleteManpower();

  const emptyRow = {
    position: "", reportingSection: "", reportingDepartment: "", contractDuration: "",
    contractItem: "", contractItemRate: "", salary: "", basicCosting: "", profitMargin: "",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);
  const [editForm, setEditForm] = useState<Record<string, string>>(emptyRow);

  const sorItems = sorData.map((s: any) => ({ label: s.itemDescription, value: String(s.itemDescription), rate: s.monthlyRate ?? s.dailyNormal ?? s.hourlyNormal ?? null }));

  const handleAdd = async () => {
    if (!form.position.trim()) { toast({ title: "Position is required", variant: "destructive" }); return; }
    try {
      const body: any = {
        position: form.position,
        reportingSection: form.reportingSection || null,
        reportingDepartment: form.reportingDepartment || null,
        contractDuration: form.contractDuration || null,
        contractItem: form.contractItem || null,
        contractItemRate: form.contractItemRate ? Number(form.contractItemRate) : null,
        salary: form.salary ? Number(form.salary) : null,
        basicCosting: form.basicCosting ? Number(form.basicCosting) : null,
        profitMargin: form.profitMargin ? Number(form.profitMargin) : null,
      };
      await createM.mutateAsync({ id: contractId, data: body });
      qc.invalidateQueries({ queryKey: ["manpower", contractId] });
      setForm(emptyRow);
      setAdding(false);
      toast({ title: "Manpower added" });
    } catch {
      toast({ title: "Failed to add manpower", variant: "destructive" });
    }
  };

  const startEdit = (row: any) => {
    setEditingId(row.id);
    setEditForm({
      position: row.position || "",
      reportingSection: row.reportingSection || "",
      reportingDepartment: row.reportingDepartment || "",
      contractDuration: row.contractDuration || "",
      contractItem: row.contractItem || "",
      contractItemRate: row.contractItemRate != null ? String(row.contractItemRate) : "",
      salary: row.salary != null ? String(row.salary) : "",
      basicCosting: row.basicCosting != null ? String(row.basicCosting) : "",
      profitMargin: row.profitMargin != null ? String(row.profitMargin) : "",
    });
  };

  const handleUpdate = async (id: number) => {
    try {
      const body: any = {
        position: editForm.position,
        reportingSection: editForm.reportingSection || null,
        reportingDepartment: editForm.reportingDepartment || null,
        contractDuration: editForm.contractDuration || null,
        contractItem: editForm.contractItem || null,
        contractItemRate: editForm.contractItemRate ? Number(editForm.contractItemRate) : null,
        salary: editForm.salary ? Number(editForm.salary) : null,
        basicCosting: editForm.basicCosting ? Number(editForm.basicCosting) : null,
        profitMargin: editForm.profitMargin ? Number(editForm.profitMargin) : null,
      };
      await updateM.mutateAsync({ id, data: body });
      qc.invalidateQueries({ queryKey: ["manpower", contractId] });
      setEditingId(null);
      toast({ title: "Manpower updated" });
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this manpower record?")) return;
    try {
      await deleteM.mutateAsync({ id });
      qc.invalidateQueries({ queryKey: ["manpower", contractId] });
      toast({ title: "Manpower deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-sm font-semibold">Active Manpower List</h3>
        {!adding && (
          <Button size="sm" className="gap-1.5 h-7 text-xs" onClick={() => setAdding(true)}>
            <Plus className="w-3.5 h-3.5" /> Add Manpower
          </Button>
        )}
      </div>

      {adding && (
        <div className="p-3 border-b bg-amber-50/50">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[10px]">Position *</Label>
              {formInput("position", "e.g. Electrical Technician", form, setForm, "text")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Reporting Section</Label>
              {formInput("reportingSection", "Section", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Department</Label>
              {formInput("reportingDepartment", "Dept", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Contract Duration</Label>
              {formInput("contractDuration", "e.g. Jan - Dec 2024", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Contract Item</Label>
              <Select
                value={form.contractItem}
                onValueChange={v => {
                  const found = sorItems.find((s: any) => s.value === v);
                  setForm(prev => ({ ...prev, contractItem: v, contractItemRate: found?.rate != null ? String(found.rate) : prev.contractItemRate }));
                }}
              >
                <SelectTrigger className="h-7 text-xs px-2">
                  <SelectValue placeholder="Select item…" />
                </SelectTrigger>
                <SelectContent>
                  {sorItems.map((s: any) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Item Rate (RM)</Label>
              {formInput("contractItemRate", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Salary (RM)</Label>
              {formInput("salary", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Basic Costing</Label>
              {formInput("basicCosting", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Profit Margin</Label>
              {formInput("profitMargin", "0.00", form, setForm, "number")}
            </div>
            <div className="flex items-end gap-1">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}><Check className="w-3.5 h-3.5" /> Save</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAdding(false); setForm(emptyRow); }}><X className="w-3.5 h-3.5" /></Button>
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground text-sm">
          <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>No active manpower assigned to this contract yet.</p>
          {!adding && (
            <Button size="sm" variant="ghost" className="text-primary underline text-xs mt-2" onClick={() => setAdding(true)}>
              Add a manpower record
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Position</th>
                <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Reporting Section</th>
                <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Department</th>
                <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Duration</th>
                <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Contract Item</th>
                <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Item Rate</th>
                <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Salary</th>
                <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Basic Costing</th>
                <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Profit Margin</th>
                <th className="px-3 py-2.5 w-16"></th>
              </tr>
            </thead>
            <tbody>
              {data.map((row: any) => (
                <tr key={row.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                  {editingId === row.id ? (
                    <>
                      <td className="px-3 py-2">{formInput("position", "", editForm, setEditForm)}</td>
                      <td className="px-3 py-2">{formInput("reportingSection", "", editForm, setEditForm)}</td>
                      <td className="px-3 py-2">{formInput("reportingDepartment", "", editForm, setEditForm)}</td>
                      <td className="px-3 py-2">{formInput("contractDuration", "", editForm, setEditForm)}</td>
                      <td className="px-3 py-2">
                        <Select
                          value={editForm.contractItem}
                          onValueChange={v => {
                            const found = sorItems.find((s: any) => s.value === v);
                            setEditForm(prev => ({ ...prev, contractItem: v, contractItemRate: found?.rate != null ? String(found.rate) : prev.contractItemRate }));
                          }}
                        >
                          <SelectTrigger className="h-7 text-xs px-2">
                            <SelectValue placeholder="Select item…" />
                          </SelectTrigger>
                          <SelectContent>
                            {sorItems.map((s: any) => (
                              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="px-3 py-2">{formInput("contractItemRate", "", editForm, setEditForm, "number")}</td>
                      <td className="px-3 py-2">{formInput("salary", "", editForm, setEditForm, "number")}</td>
                      <td className="px-3 py-2">{formInput("basicCosting", "", editForm, setEditForm, "number")}</td>
                      <td className="px-3 py-2">{formInput("profitMargin", "", editForm, setEditForm, "number")}</td>
                      <td className="px-3 py-2 flex gap-1">
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleUpdate(row.id)}><Check className="w-3.5 h-3.5 text-emerald-600" /></Button>
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => setEditingId(null)}><X className="w-3.5 h-3.5 text-red-500" /></Button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2 font-medium">{row.position}</td>
                      <td className="px-3 py-2">{row.reportingSection || "—"}</td>
                      <td className="px-3 py-2">{row.reportingDepartment || "—"}</td>
                      <td className="px-3 py-2">{row.contractDuration || "—"}</td>
                      <td className="px-3 py-2">{row.contractItem || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.contractItemRate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.salary)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.basicCosting)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.profitMargin)}</td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1">
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => startEdit(row)}><Pencil className="w-3.5 h-3.5" /></Button>
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleDelete(row.id)}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ───────── Schedule of Rate Table ───────── */
function SorTable({ contractId, data, isLoading }: { contractId: number; data: any[]; isLoading: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const createS = useCreateSor();
  const updateS = useUpdateSor();
  const deleteS = useDeleteSor();

  const emptyRow = { itemDescription: "", hourlyNormal: "", dailyNormal: "", monthlyRate: "", otHourlyNormal: "", otHourlySunday: "" };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);
  const [editForm, setEditForm] = useState<Record<string, string>>(emptyRow);

  const handleAdd = async () => {
    if (!form.itemDescription.trim()) { toast({ title: "Item Description is required", variant: "destructive" }); return; }
    try {
      const body: any = {
        itemDescription: form.itemDescription,
        hourlyNormal: form.hourlyNormal ? Number(form.hourlyNormal) : null,
        dailyNormal: form.dailyNormal ? Number(form.dailyNormal) : null,
        monthlyRate: form.monthlyRate ? Number(form.monthlyRate) : null,
        otHourlyNormal: form.otHourlyNormal ? Number(form.otHourlyNormal) : null,
        otHourlySunday: form.otHourlySunday ? Number(form.otHourlySunday) : null,
      };
      await createS.mutateAsync({ id: contractId, data: body });
      qc.invalidateQueries({ queryKey: ["sor", contractId] });
      setForm(emptyRow);
      setAdding(false);
      toast({ title: "Schedule of Rate added" });
    } catch {
      toast({ title: "Failed to add SoR", variant: "destructive" });
    }
  };

  const startEdit = (row: any) => {
    setEditingId(row.id);
    setEditForm({
      itemDescription: row.itemDescription || "",
      hourlyNormal: row.hourlyNormal != null ? String(row.hourlyNormal) : "",
      dailyNormal: row.dailyNormal != null ? String(row.dailyNormal) : "",
      monthlyRate: row.monthlyRate != null ? String(row.monthlyRate) : "",
      otHourlyNormal: row.otHourlyNormal != null ? String(row.otHourlyNormal) : "",
      otHourlySunday: row.otHourlySunday != null ? String(row.otHourlySunday) : "",
    });
  };

  const handleUpdate = async (id: number) => {
    try {
      const body: any = {
        itemDescription: editForm.itemDescription,
        hourlyNormal: editForm.hourlyNormal ? Number(editForm.hourlyNormal) : null,
        dailyNormal: editForm.dailyNormal ? Number(editForm.dailyNormal) : null,
        monthlyRate: editForm.monthlyRate ? Number(editForm.monthlyRate) : null,
        otHourlyNormal: editForm.otHourlyNormal ? Number(editForm.otHourlyNormal) : null,
        otHourlySunday: editForm.otHourlySunday ? Number(editForm.otHourlySunday) : null,
      };
      await updateS.mutateAsync({ id, data: body });
      qc.invalidateQueries({ queryKey: ["sor", contractId] });
      setEditingId(null);
      toast({ title: "SoR updated" });
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this SoR entry?")) return;
    try {
      await deleteS.mutateAsync({ id });
      qc.invalidateQueries({ queryKey: ["sor", contractId] });
      toast({ title: "SoR deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <h3 className="text-sm font-semibold">Schedule of Rate</h3>
        {!adding && (
          <Button size="sm" className="gap-1.5 h-7 text-xs" onClick={() => setAdding(true)}>
            <Plus className="w-3.5 h-3.5" /> Add Rate
          </Button>
        )}
      </div>

      {adding && (
        <div className="p-3 border-b bg-amber-50/50">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[10px]">Item Description *</Label>
              {formInput("itemDescription", "e.g. Electrical Technician", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Hourly Normal</Label>
              {formInput("hourlyNormal", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Daily Normal</Label>
              {formInput("dailyNormal", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Monthly Rate</Label>
              {formInput("monthlyRate", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">OT Hourly Normal</Label>
              {formInput("otHourlyNormal", "0.00", form, setForm, "number")}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">OT Hourly Sunday/PH</Label>
              {formInput("otHourlySunday", "0.00", form, setForm, "number")}
            </div>
            <div className="flex items-end gap-1 col-span-full">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}><Check className="w-3.5 h-3.5" /> Save</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAdding(false); setForm(emptyRow); }}><X className="w-3.5 h-3.5" /></Button>
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground text-sm">
          <ListChecks className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>No Schedule of Rate entries for this contract yet.</p>
          {!adding && (
            <Button size="sm" variant="ghost" className="text-primary underline text-xs mt-2" onClick={() => setAdding(true)}>
              Add a rate entry
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2.5 font-semibold text-primary-foreground bg-primary" rowSpan={2}>
                  ITEM DESCRIPTION
                </th>
                <th colSpan={2} className="text-center px-3 py-1.5 font-semibold text-primary-foreground bg-emerald-700 border-b border-emerald-600">
                  Contract Rate
                </th>
                <th colSpan={3} className="text-center px-3 py-1.5 font-semibold text-primary-foreground bg-primary border-b border-primary/60">
                  Contract Rate
                </th>
              </tr>
              <tr className="border-b border-border">
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-emerald-700">
                  <div className="leading-tight">Hourly Normal</div>
                  <div className="font-normal opacity-90">Working Days</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-emerald-700">
                  <div className="leading-tight">Daily Normal</div>
                  <div className="font-normal opacity-90">Working Days [A]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary">
                  <div className="leading-tight">Month</div>
                  <div className="font-normal opacity-90">[B]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary">
                  <div className="leading-tight">OT Hourly Normal</div>
                  <div className="font-normal opacity-90">Working Days [C]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary">
                  <div className="leading-tight">OT Hourly (Sunday / PH Days)</div>
                  <div className="font-normal opacity-90">[D]</div>
                </th>
                <th className="px-3 py-2 w-16 bg-muted/40"></th>
              </tr>
            </thead>
            <tbody>
              {data.map((row: any) => (
                <tr key={row.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                  {editingId === row.id ? (
                    <>
                      <td className="px-2 py-2">{formInput("itemDescription", "", editForm, setEditForm)}</td>
                      <td className="px-2 py-2">{formInput("hourlyNormal", "", editForm, setEditForm, "number")}</td>
                      <td className="px-2 py-2">{formInput("dailyNormal", "", editForm, setEditForm, "number")}</td>
                      <td className="px-2 py-2">{formInput("monthlyRate", "", editForm, setEditForm, "number")}</td>
                      <td className="px-2 py-2">{formInput("otHourlyNormal", "", editForm, setEditForm, "number")}</td>
                      <td className="px-2 py-2">{formInput("otHourlySunday", "", editForm, setEditForm, "number")}</td>
                      <td className="px-2 py-2 flex gap-1">
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleUpdate(row.id)}><Check className="w-3.5 h-3.5 text-emerald-600" /></Button>
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => setEditingId(null)}><X className="w-3.5 h-3.5 text-red-500" /></Button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2 font-medium bg-sky-50/40">{row.itemDescription}</td>
                      <td className="px-3 py-2 text-right tabular-nums bg-teal-50/20">
                        {row.hourlyNormal != null ? <>RM <span className="font-medium">{RMINT(row.hourlyNormal)}</span></> : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums bg-teal-50/20">
                        {row.dailyNormal != null ? <>RM <span className="font-medium">{RMINT(row.dailyNormal)}</span></> : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums bg-amber-50/20">
                        {row.monthlyRate != null ? <>RM <span className="font-medium">{RMINT(row.monthlyRate)}</span></> : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums bg-amber-50/20">
                        {row.otHourlyNormal != null ? <>RM <span className="font-medium">{RMINT(row.otHourlyNormal)}</span></> : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums bg-amber-50/20">
                        {row.otHourlySunday != null ? <>RM <span className="font-medium">{RMINT(row.otHourlySunday)}</span></> : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1">
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => startEdit(row)}><Pencil className="w-3.5 h-3.5" /></Button>
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleDelete(row.id)}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
