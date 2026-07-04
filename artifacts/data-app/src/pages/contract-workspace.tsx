import { useState, useEffect, useMemo, Fragment } from "react";
import { useParams, Link, useLocation } from "wouter";
import {
  useGetContract, useGetContractChildren,
  getGetContractQueryKey, getGetContractChildrenQueryKey,
  useGetManpowerByContract, useCreateManpower, useUpdateManpower, useDeleteManpower,
  useGetSorByContract, useCreateSor, useUpdateSor, useDeleteSor,
  useGetProposalsByContract, useCreateProposal, useUpdateProposal, useDeleteProposal,
} from "@workspace/api-client-react";
import type { Contract } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, FileText, ClipboardList, Plus,
  Users, ListChecks, Trash2, Pencil, X, Check, Calculator,
  LayoutGrid
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { detectCurrentStage, totalCompletedStages, isFullyComplete, SRF_STAGES, TOTAL_STAGES } from "@/lib/srf-stages";
import KanbanBoard, { type SrfRecord } from "@/components/kanban-board";
import ManpowerPlanner from "@/components/manpower-planner";

const PARENT_TABS = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "contract-records", label: "SRF List", icon: FileText },
  { id: "srf-board", label: "SRF Kanban", icon: LayoutGrid },
  { id: "manpower-planner", label: "Manpower Planner", icon: Users },
  { id: "manpower", label: "Active Manpower", icon: Users },
  { id: "sor", label: "Schedule of Rate", icon: ListChecks },
  { id: "proposals", label: "Manpower Proposal", icon: Calculator },
] as const;
type TabId = typeof PARENT_TABS[number]["id"];

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "RM " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const RMINT = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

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
  description: string | null;
  section: string | null;
  jobType: string | null;
  srfReference: string | null;
  poNo: string | null;
  invoiceAmount: number | null;
  totalCost: number | null;
  profit: number | null;
  margin: number | null;
  srfSubmission: string | null;
  paymentStatus: string | null;
  dateStart: string | null;
  dateEnd: string | null;
};

export default function ContractWorkspace() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const id = params.id ? parseInt(params.id) : null;
  const [tab, setTab] = useState<TabId>(() => {
    const hash = typeof window !== "undefined" ? window.location.hash.replace("#", "") : "";
    return (hash as TabId) || "overview";
  });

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
  const { data: proposals, isLoading: propLoading } = useGetProposalsByContract(id as number, {
    query: { enabled: !!id && !contract?.parentContractId, queryKey: ["proposals", id] },
  });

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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-card border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Quotation Value</p>
              <p className="text-lg font-bold mt-1">{MYR(c.quotationValue)}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">PO: {c.poNo || "—"}</p>
            </div>
            <div className="bg-card border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Invoice Amount</p>
              <p className="text-lg font-bold mt-1">{MYR(c.invoiceAmount)}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Inv: {c.invoiceNo || "—"}</p>
            </div>
            <div className="bg-card border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Profit / Margin</p>
              <p className={`text-lg font-bold mt-1 ${(c.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                {MYR(c.profit)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {c.margin != null ? `${(c.margin * 100).toFixed(1)}%` : "—"}
              </p>
            </div>
          </div>
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="bg-muted/30 px-4 py-2.5 border-b">
              <h3 className="text-sm font-semibold">Contract Details</h3>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <Detail label="CTR Number" value={c.ctrNumber} />
              <Detail label="Requester" value={c.requester} />
              <Detail label="Plant" value={c.plant} />
              <Detail label="SRF Reference" value={c.srfReference} />
              <Detail label="SRF Date" value={c.srfDate} />
              <Detail label="Date Start" value={c.dateStart} />
              <Detail label="Date End" value={c.dateEnd} />
              <Detail label="Job Completed" value={c.jobCompleted} />
              <Detail label="MCS Doc Status" value={c.mcsDocStatus} />
              <Detail label="CWC Approval" value={c.cwcApproval} />
              <Detail label="SRF Submission" value={c.srfSubmission} />
              <Detail label="Payment Status" value={c.paymentStatus} />
            </div>
          </div>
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
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">SRF No</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Description</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Section</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground min-w-[150px]">Workflow Stage</th>
                      <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Invoice</th>
                      <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Profit</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {children.data.map((r: any) => {
                      const stage = detectCurrentStage(r);
                      const done = totalCompletedStages(r);
                      const complete = isFullyComplete(r);
                      const stageName = SRF_STAGES.find(s => s.id === stage)?.name ?? "—";
                      return (
                        <tr
                          key={r.id}
                          className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors cursor-pointer"
                          onClick={() => setLocation(`/contracts/${r.id}`)}
                        >
                          <td className="px-3 py-2 whitespace-nowrap font-medium text-primary">
                            {r.srfReference || r.quotationNo || "—"}
                          </td>
                          <td className="px-3 py-2 max-w-[240px] truncate text-muted-foreground">{r.description || "—"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.section || "—"}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2 min-w-[140px]">
                              <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${complete ? "bg-emerald-500" : "bg-primary"}`}
                                  style={{ width: `${complete ? 100 : (done / TOTAL_STAGES) * 100}%` }}
                                />
                              </div>
                              <span className="text-[10px] tabular-nums text-muted-foreground shrink-0">{done}/{TOTAL_STAGES}</span>
                            </div>
                            <span className={`text-[10px] mt-0.5 block ${complete ? "text-emerald-600 font-medium" : "text-muted-foreground"}`}>
                              {complete ? "Completed" : stageName}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium">{MYR(r.invoiceAmount)}</td>
                          <td className={`px-3 py-2 text-right tabular-nums font-medium ${(r.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                            {MYR(r.profit)}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${PAYMENT_COLORS[r.paymentStatus || ""] ?? PAYMENT_COLORS["Pending"]}`}>
                              {r.paymentStatus || "Pending"}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                      <td className="px-3 py-2.5" colSpan={4}>Total ({children.data.length} SRF records)</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {MYR(children.data.reduce((sum: number, r: any) => sum + (r.invoiceAmount ?? 0), 0))}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">
                        {MYR(children.data.reduce((sum: number, r: any) => sum + (r.profit ?? 0), 0))}
                      </td>
                      <td className="px-3 py-2.5" />
                    </tr>
                  </tfoot>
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

        {/* Manpower Proposal Tab */}
        <TabsContent value="proposals" className="mt-4">
          <ProposalTable contractId={id as number} data={proposals ?? []} isLoading={propLoading} sorData={sor ?? []} />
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

/* ───────── Proposal Table (QT / Invoice style) ───────── */
function ProposalTable({ contractId, data, isLoading, sorData }: { contractId: number; data: any[]; isLoading: boolean; sorData: any[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [addingLineFor, setAddingLineFor] = useState<string | null>(null);

  const createP = useCreateProposal();
  const updateP = useUpdateProposal();
  const deleteP = useDeleteProposal();

  // SoR lookup map: itemDescription -> { hourly, daily, monthly, otHourly, otSunday }
  const sorMap = useMemo(() => {
    const map: Record<string, { hourly?: number; daily?: number; monthly?: number; otHourly?: number; otSunday?: number }> = {};
    for (const s of sorData) {
      if (s.itemDescription) map[s.itemDescription] = {
        hourly: s.hourlyNormal, daily: s.dailyNormal, monthly: s.monthlyRate,
        otHourly: s.otHourlyNormal, otSunday: s.otHourlySunday,
      };
    }
    return map;
  }, [sorData]);

  const sorItems = sorData.map((s: any) => s.itemDescription).filter(Boolean);

  // Group proposals by parentPosition (or legacy position as fallback)
  const grouped = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const row of data) {
      const key = row.parentPosition || row.position || "(no group)";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return Array.from(map.entries());
  }, [data]);

  // Empty form for parent group creation
  const emptyParent = {
    parentPosition: "", itemCode: "", rateType: "Daily Normal", qty: "2", uom: "Pax",
    duration: "2", durationUnit: "Day", unitPrice: "", contractItem: "", proposedSalary: "",
    epfRate: "12.00", socsoRate: "1.75", eisRate: "0.20",
    managementFeeRate: "10.00", adminFeeRate: "5.00", overheadRate: "1.00",
  };
  // Empty form for adding a line to an existing group
  const emptyLine = {
    parentPosition: "", itemCode: "", rateType: "Daily Normal", qty: "2", uom: "Pax",
    duration: "2", durationUnit: "Day", unitPrice: "", contractItem: "", proposedSalary: "",
    epfRate: "12.00", socsoRate: "1.75", eisRate: "0.20",
    managementFeeRate: "10.00", adminFeeRate: "5.00", overheadRate: "1.00",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyParent);
  const [editForm, setEditForm] = useState<Record<string, string>>(emptyLine);

  const rateTypeOptions = [
    { label: "Daily Normal", key: "daily", unit: "Day" },
    { label: "Month", key: "monthly", unit: "Month" },
    { label: "Hourly Normal", key: "hourly", unit: "Hours" },
    { label: "OT Normal", key: "otHourly", unit: "Hours" },
    { label: "OT Sun/PH", key: "otSunday", unit: "Hours" },
  ];

  const autoPrice = (parentPosition: string, rateType: string) => {
    const sor = sorMap[parentPosition];
    if (!sor) return "";
    const match = rateTypeOptions.find(r => r.label === rateType);
    if (!match) return "";
    const val = sor[match.key as keyof typeof sor];
    return val != null ? String(val) : "";
  };

  const buildBody = (f: Record<string, string>): any => {
    const item = sorMap[f.parentPosition || f.contractItem || ""];
    const unitPriceNum = f.unitPrice ? Number(f.unitPrice) : (item ? Number(autoPrice(f.parentPosition || f.contractItem || "", f.rateType || "Daily Normal")) : 0);
    const qtyNum = f.qty ? Number(f.qty) : 1;
    const durNum = f.duration ? Number(f.duration) : 1;
    return {
      position: f.parentPosition || f.contractItem || "",
      parentPosition: f.parentPosition || "",
      contractItem: f.contractItem || f.parentPosition || "",
      contractItemRate: unitPriceNum,
      proposedSalary: f.proposedSalary ? Number(f.proposedSalary) : null,
      itemCode: f.itemCode || null,
      rateType: f.rateType || null,
      qty: String(qtyNum),
      uom: f.uom || "Pax",
      duration: f.duration ? String(durNum) : null,
      durationUnit: f.durationUnit || null,
      unitPrice: String(unitPriceNum),
      epfRate: f.epfRate ? Number(f.epfRate) : undefined,
      socsoRate: f.socsoRate ? Number(f.socsoRate) : undefined,
      eisRate: f.eisRate ? Number(f.eisRate) : undefined,
      managementFeeRate: f.managementFeeRate ? Number(f.managementFeeRate) : undefined,
      adminFeeRate: f.adminFeeRate ? Number(f.adminFeeRate) : undefined,
      overheadRate: f.overheadRate ? Number(f.overheadRate) : undefined,
    };
  };

  const handleAdd = async () => {
    if (!form.parentPosition.trim()) { toast({ title: "Position is required", variant: "destructive" }); return; }
    try {
      await createP.mutateAsync({ id: contractId, data: buildBody(form) });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      setForm(emptyParent);
      setAdding(false);
      toast({ title: "Line item added" });
    } catch {
      toast({ title: "Failed to add line", variant: "destructive" });
    }
  };

  const handleAddLine = async (parent: string) => {
    const body = buildBody({ ...editForm, parentPosition: parent });
    if (!body.parentPosition) { toast({ title: "Position is required", variant: "destructive" }); return; }
    try {
      await createP.mutateAsync({ id: contractId, data: body });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      setAddingLineFor(null);
      setEditForm(emptyLine);
      toast({ title: "Line item added" });
    } catch {
      toast({ title: "Failed to add line", variant: "destructive" });
    }
  };

  const startEdit = (row: any) => {
    setEditingId(row.id);
    setEditForm({
      parentPosition: row.parentPosition || row.position || "",
      itemCode: row.itemCode || "",
      rateType: row.rateType || "Daily Normal",
      qty: row.qty != null ? String(row.qty) : "2",
      uom: row.uom || "Pax",
      duration: row.duration != null ? String(row.duration) : "2",
      durationUnit: row.durationUnit || "Day",
      unitPrice: row.unitPrice != null ? String(row.unitPrice) : autoPrice(row.parentPosition || row.position || "", row.rateType || "Daily Normal"),
      contractItem: row.contractItem || "",
      proposedSalary: row.proposedSalary != null ? String(row.proposedSalary) : "",
      epfRate: row.epfRate != null ? String(row.epfRate) : "12.00",
      socsoRate: row.socsoRate != null ? String(row.socsoRate) : "1.75",
      eisRate: row.eisRate != null ? String(row.eisRate) : "0.20",
      managementFeeRate: row.managementFeeRate != null ? String(row.managementFeeRate) : "10.00",
      adminFeeRate: row.adminFeeRate != null ? String(row.adminFeeRate) : "5.00",
      overheadRate: row.overheadRate != null ? String(row.overheadRate) : "1.00",
    });
  };

  const handleUpdate = async () => {
    if (!editForm.parentPosition.trim()) { toast({ title: "Position is required", variant: "destructive" }); return; }
    try {
      await updateP.mutateAsync({ id: editingId!, data: buildBody(editForm) });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      setEditingId(null);
      toast({ title: "Line updated" });
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this line item?")) return;
    try {
      await deleteP.mutateAsync({ id });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      toast({ title: "Deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const numCell = (n: number | null | undefined) =>
    n == null || isNaN(Number(n)) ? "—" : Number(n).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formNumber = (key: string, placeholder: string, state: Record<string, string>, setState: React.Dispatch<React.SetStateAction<Record<string, string>>>) => (
    <Input type="number" step="0.01" value={state[key] ?? ""} onChange={e => setState(p => ({ ...p, [key]: e.target.value }))} placeholder={placeholder} className="h-7 text-xs px-2" />
  );

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Manpower Proposal (QT Style)</h3>
        {!adding && (
          <Button size="sm" className="h-7 text-xs gap-1" onClick={() => { setAdding(true); setForm(emptyParent); }}><Plus className="w-3.5 h-3.5" /> New Position</Button>
        )}
      </div>

      {/* ── Add new position row ── */}
      {adding && (
        <div className="p-3 border-b bg-slate-50/60">
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-3 space-y-0.5">
              <Label className="text-[10px]">Position (from SoR) *</Label>
              <Select value={form.parentPosition} onValueChange={v => {
                const price = autoPrice(v, form.rateType);
                setForm(p => ({ ...p, parentPosition: v, contractItem: v, unitPrice: price }));
              }}>
                <SelectTrigger className="h-7 text-xs px-2"><SelectValue placeholder="Select position…" /></SelectTrigger>
                <SelectContent>{sorItems.map((s: string) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-0.5">
              <Label className="text-[10px]">Item Code</Label>
              <Input className="h-7 text-xs px-2" placeholder="4503xxx" value={form.itemCode} onChange={e => setForm(p => ({ ...p, itemCode: e.target.value }))} />
            </div>
            <div className="col-span-2 space-y-0.5">
              <Label className="text-[10px]">Rate Type</Label>
              <Select value={form.rateType} onValueChange={v => {
                const price = autoPrice(form.parentPosition, v);
                const unit = rateTypeOptions.find(r => r.label === v)?.unit || "Day";
                setForm(p => ({ ...p, rateType: v, unitPrice: price, durationUnit: unit }));
              }}>
                <SelectTrigger className="h-7 text-xs px-2"><SelectValue /></SelectTrigger>
                <SelectContent>{rateTypeOptions.map(r => (<SelectItem key={r.label} value={r.label}>{r.label}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div className="col-span-1 space-y-0.5">
              <Label className="text-[10px]">Qty</Label>
              {formNumber("qty", "2", form, setForm)}
            </div>
            <div className="col-span-1 space-y-0.5">
              <Label className="text-[10px]">UOM</Label>
              <Input className="h-7 text-xs px-2" value={form.uom} onChange={e => setForm(p => ({ ...p, uom: e.target.value }))} />
            </div>
            <div className="col-span-1 space-y-0.5">
              <Label className="text-[10px]">Duration</Label>
              {formNumber("duration", "2", form, setForm)}
            </div>
            <div className="col-span-1 space-y-0.5">
              <Label className="text-[10px]">Unit Price</Label>
              {formNumber("unitPrice", "0.00", form, setForm)}
            </div>
            <div className="col-span-1 flex items-end gap-1">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}><Check className="w-3.5 h-3.5" /></Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAdding(false); setForm(emptyParent); }}><X className="w-3.5 h-3.5" /></Button>
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="p-4 space-y-2"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6" /></div>
      ) : data.length === 0 ? (
        <div className="p-8 text-center">
          <Calculator className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
          <h4 className="text-sm font-semibold text-muted-foreground">No proposals yet</h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">Add a manpower position to build your quotation.</p>
          <button className="mt-3 text-xs text-emerald-700 hover:underline" onClick={() => { setAdding(true); setForm(emptyParent); }}>Create first position</button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary w-10">Item</th>
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary w-24">Code</th>
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary">Description</th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary w-14">Qty</th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary w-16">UOM</th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary w-28">Duration (Days/Hours)</th>
                <th className="text-right px-3 py-2 font-semibold text-primary-foreground bg-primary w-24">Unit Price (RM)</th>
                <th className="text-right px-3 py-2 font-semibold text-primary-foreground bg-primary w-24">Total (RM)</th>
                <th className="px-3 py-2 w-16 bg-primary"></th>
              </tr>
            </thead>
            <tbody>
              {grouped.map(([parent, rows]) => (
                <Fragment key={parent}>
                  {/* Parent header row */}
                  <tr className="border-b border-border/60 bg-sky-50/30">
                    <td className="px-3 py-1.5 font-bold text-primary text-[11px]" colSpan={9}>
                      {parent}
                    </td>
                  </tr>
                  {/* Child line items */}
                  {rows.map((row: any, idx: number) => (
                    <tr key={row.id} className="border-b border-border/40 hover:bg-muted/20">
                      {editingId === row.id ? (
                        <td className="px-2 py-1.5" colSpan={9}>
                          <div className="grid grid-cols-12 gap-2 items-end">
                            <div className="col-span-1">{formNumber("itemCode", "Code", editForm, setEditForm)}</div>
                            <div className="col-span-2">
                              <Select value={editForm.rateType} onValueChange={v => {
                                const price = autoPrice(editForm.parentPosition || "", v);
                                const unit = rateTypeOptions.find(r => r.label === v)?.unit || "Day";
                                setEditForm(p => ({ ...p, rateType: v, unitPrice: price, durationUnit: unit }));
                              }}>
                                <SelectTrigger className="h-7 text-xs px-2"><SelectValue /></SelectTrigger>
                                <SelectContent>{rateTypeOptions.map(r => (<SelectItem key={r.label} value={r.label}>{r.label}</SelectItem>))}</SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-1">{formNumber("qty", "Qty", editForm, setEditForm)}</div>
                            <div className="col-span-1">
                              <Input className="h-7 text-xs px-2" value={editForm.uom} onChange={e => setEditForm(p => ({ ...p, uom: e.target.value }))} />
                            </div>
                            <div className="col-span-1">{formNumber("duration", "Dur", editForm, setEditForm)}</div>
                            <div className="col-span-1">
                              <Select value={editForm.durationUnit} onValueChange={v => setEditForm(p => ({ ...p, durationUnit: v }))}>
                                <SelectTrigger className="h-7 text-xs px-2"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="Day">Day</SelectItem><SelectItem value="Month">Month</SelectItem><SelectItem value="Hours">Hours</SelectItem></SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-1">{formNumber("unitPrice", "Price", editForm, setEditForm)}</div>
                            <div className="col-span-4 flex gap-1 items-end">
                              <Button size="sm" className="h-7 text-xs" onClick={handleUpdate}><Check className="w-3.5 h-3.5" /></Button>
                              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditingId(null)}><X className="w-3.5 h-3.5" /></Button>
                            </div>
                          </div>
                        </td>
                      ) : (
                        <>
                          <td className="px-3 py-1.5 text-center tabular-nums">{idx + 1}</td>
                          <td className="px-3 py-1.5 tabular-nums">{row.itemCode || "—"}</td>
                          <td className="px-3 py-1.5">
                            <span className="font-medium">{parent}</span>
                            <span className="text-muted-foreground"> ({row.rateType || ""})</span>
                          </td>
                          <td className="px-3 py-1.5 text-center tabular-nums">{numCell(row.qty)}</td>
                          <td className="px-3 py-1.5 text-center">{row.uom || "—"}</td>
                          <td className="px-3 py-1.5 text-center tabular-nums">
                            {row.duration != null ? `${numCell(row.duration)} ${row.durationUnit || ""}` : "—"}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{numCell(row.unitPrice)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums font-semibold">{numCell(row.totalAmount)}</td>
                          <td className="px-3 py-1.5">
                            <div className="flex gap-1">
                              <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => startEdit(row)}><Pencil className="w-3.5 h-3.5" /></Button>
                              <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleDelete(row.id)}><Trash2 className="w-3.5 h-3.5 text-red-500" /></Button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  {/* Add line row */}
                  {addingLineFor === parent && (
                    <tr className="border-b border-border/40 bg-amber-50/30">
                      <td className="px-2 py-1.5" colSpan={9}>
                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-1">{formNumber("itemCode", "Code", editForm, setEditForm)}</div>
                          <div className="col-span-2">
                            <Select value={editForm.rateType} onValueChange={v => {
                              const price = autoPrice(parent, v);
                              const unit = rateTypeOptions.find(r => r.label === v)?.unit || "Day";
                              setEditForm(p => ({ ...p, rateType: v, unitPrice: price, durationUnit: unit }));
                            }}>
                              <SelectTrigger className="h-7 text-xs px-2"><SelectValue /></SelectTrigger>
                              <SelectContent>{rateTypeOptions.map(r => (<SelectItem key={r.label} value={r.label}>{r.label}</SelectItem>))}</SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-1">{formNumber("qty", "Qty", editForm, setEditForm)}</div>
                          <div className="col-span-1">
                            <Input className="h-7 text-xs px-2" value={editForm.uom} onChange={e => setEditForm(p => ({ ...p, uom: e.target.value }))} />
                          </div>
                          <div className="col-span-1">{formNumber("duration", "Dur", editForm, setEditForm)}</div>
                          <div className="col-span-1">
                            <Select value={editForm.durationUnit} onValueChange={v => setEditForm(p => ({ ...p, durationUnit: v }))}>
                              <SelectTrigger className="h-7 text-xs px-2"><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="Day">Day</SelectItem><SelectItem value="Month">Month</SelectItem><SelectItem value="Hours">Hours</SelectItem></SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-1">{formNumber("unitPrice", "Price", editForm, setEditForm)}</div>
                          <div className="col-span-4 flex gap-1 items-end">
                            <Button size="sm" className="h-7 text-xs" onClick={() => handleAddLine(parent)}><Check className="w-3.5 h-3.5" /></Button>
                            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAddingLineFor(null); setEditForm(emptyLine); }}><X className="w-3.5 h-3.5" /></Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!addingLineFor && (
                    <tr className="border-b border-border/60">
                      <td className="px-3 py-1" colSpan={9}>
                        <button className="text-[10px] text-primary hover:underline flex items-center gap-1" onClick={() => { setAddingLineFor(parent); setEditForm(emptyLine); }}>
                          <Plus className="w-3 h-3" /> Add line for {parent}
                        </button>
                      </td>
                    </tr>
                  )}
                </Fragment>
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
