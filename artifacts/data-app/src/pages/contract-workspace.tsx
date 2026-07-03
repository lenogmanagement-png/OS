import { useState } from "react";
import { useParams, Link } from "wouter";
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
  ArrowLeft, FileText, FolderOpen, ClipboardList, Plus,
  Users, ListChecks, Trash2, Pencil, X, Check, Calculator, Printer
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import petronasLogo from "@/assets/petronas-logo.png";

const TABS = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "contract-records", label: "Contract Records", icon: FileText },
  { id: "manpower", label: "Active Manpower", icon: Users },
  { id: "sor", label: "Schedule of Rate", icon: ListChecks },
  { id: "proposals", label: "Manpower Proposal", icon: Calculator },
  { id: "docs", label: "Document Preparation", icon: FolderOpen },
] as const;
type TabId = typeof TABS[number]["id"];

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "RM " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const RMINT = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const formInput = (key: string, placeholder: string, formState: Record<string, string>, setFormState: React.Dispatch<React.SetStateAction<Record<string, string>>>, type = "text") => (
  <Input type={type} value={formState[key] ?? ""} onChange={e => setFormState(prev => ({ ...prev, [key]: e.target.value }))} placeholder={placeholder} className="h-7 text-xs px-2" />
);

const PAYMENT_COLORS: Record<string, string> = {
  Paid: "bg-emerald-100 text-emerald-800 border-emerald-200",
  Processing: "bg-blue-100 text-blue-800 border-blue-200",
  Payment: "bg-purple-100 text-purple-800 border-purple-200",
  Pending: "bg-amber-100 text-amber-800 border-amber-200",
};
const SRF_COLORS: Record<string, string> = {
  Completed: "bg-emerald-100 text-emerald-800 border-emerald-200",
  "Pending Invoice": "bg-amber-100 text-amber-800 border-amber-200",
  "Pending Finance's Creation": "bg-orange-100 text-orange-800 border-orange-200",
  "Not Started": "bg-gray-100 text-gray-700 border-gray-200",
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
    query: { enabled: !!id, queryKey: ["manpower", id] },
  });
  const { data: sor, isLoading: sorLoading } = useGetSorByContract(id as number, {
    query: { enabled: !!id, queryKey: ["sor", id] },
  });
  const { data: proposals, isLoading: propLoading } = useGetProposalsByContract(id as number, {
    query: { enabled: !!id, queryKey: ["proposals", id] },
  });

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
            <span className="text-foreground font-medium">{c.ctrNumber || c.quotationNo}</span>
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
          {TABS.map(t => {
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
            <div className="bg-white border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Quotation Value</p>
              <p className="text-lg font-bold mt-1">{MYR(c.quotationValue)}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">PO: {c.poNo || "—"}</p>
            </div>
            <div className="bg-white border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Invoice Amount</p>
              <p className="text-lg font-bold mt-1">{MYR(c.invoiceAmount)}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">Inv: {c.invoiceNo || "—"}</p>
            </div>
            <div className="bg-white border rounded-lg p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Profit / Margin</p>
              <p className={`text-lg font-bold mt-1 ${(c.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                {MYR(c.profit)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {c.margin != null ? `${(c.margin * 100).toFixed(1)}%` : "—"}
              </p>
            </div>
          </div>
          <div className="bg-white border rounded-lg overflow-hidden">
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
          <div className="bg-white border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                SRF Records for {c.ctrNumber || c.quotationNo}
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
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Quotation No</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Description</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Section</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">SRF Ref</th>
                      <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Invoice</th>
                      <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">Profit</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">SRF Status</th>
                      <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {children.data.map((r: any) => (
                      <tr key={r.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Link href={`/contracts/${r.id}`} className="font-medium text-primary hover:underline">
                            {r.quotationNo}
                          </Link>
                        </td>
                        <td className="px-3 py-2 max-w-[240px] truncate text-muted-foreground">{r.description || "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.section || "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.srfReference || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">{MYR(r.invoiceAmount)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums font-medium ${(r.profit ?? 0) >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                          {MYR(r.profit)}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${SRF_COLORS[r.srfSubmission || ""] ?? "bg-gray-100 text-gray-700 border-gray-200"}`}>
                            {r.srfSubmission || "—"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${PAYMENT_COLORS[r.paymentStatus || ""] ?? PAYMENT_COLORS["Pending"]}`}>
                            {r.paymentStatus || "Pending"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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

        {/* Document Preparation */}
        <TabsContent value="docs" className="mt-4">
          <CWCCertificate contract={c} />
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
    <div className="bg-white border rounded-lg overflow-hidden">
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

/* ───────── Proposal Table ───────── */
function ProposalTable({ contractId, data, isLoading, sorData }: { contractId: number; data: any[]; isLoading: boolean; sorData: any[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showRates, setShowRates] = useState(false);

  const createP = useCreateProposal();
  const updateP = useUpdateProposal();
  const deleteP = useDeleteProposal();

  const emptyRow = {
    position: "", contractItem: "", contractItemRate: "", proposedSalary: "",
    epfRate: "12.00", socsoRate: "1.75", eisRate: "0.20",
    managementFeeRate: "10.00", adminFeeRate: "5.00", overheadRate: "1.00",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);
  const [editForm, setEditForm] = useState<Record<string, string>>(emptyRow);

  const sorItems = sorData.map((s: any) => ({ label: s.itemDescription, value: String(s.itemDescription), rate: s.monthlyRate ?? s.dailyNormal ?? s.hourlyNormal ?? null }));

  const rateInput = (key: string, label: string, state: Record<string, string>, setState: React.Dispatch<React.SetStateAction<Record<string, string>>>, placeholder?: string) => (
    <div className="space-y-0.5">
      <Label className="text-[10px]">{label}</Label>
      <Input type="number" step="0.01" className="h-6 text-xs px-2" placeholder={placeholder || "%"} value={state[key] ?? ""} onChange={e => setState(prev => ({ ...prev, [key]: e.target.value }))} />
    </div>
  );

  const buildBody = (f: Record<string, string>): any => {
    const item = sorItems.find((s: any) => s.value === f.contractItem);
    return {
      position: f.position,
      contractItem: f.contractItem,
      contractItemRate: f.contractItemRate ? Number(f.contractItemRate) : (item?.rate ?? 0),
      proposedSalary: f.proposedSalary ? Number(f.proposedSalary) : null,
      epfRate: f.epfRate ? Number(f.epfRate) : undefined,
      socsoRate: f.socsoRate ? Number(f.socsoRate) : undefined,
      eisRate: f.eisRate ? Number(f.eisRate) : undefined,
      managementFeeRate: f.managementFeeRate ? Number(f.managementFeeRate) : undefined,
      adminFeeRate: f.adminFeeRate ? Number(f.adminFeeRate) : undefined,
      overheadRate: f.overheadRate ? Number(f.overheadRate) : undefined,
    };
  };

  const handleAdd = async () => {
    if (!form.position.trim()) { toast({ title: "Position is required", variant: "destructive" }); return; }
    if (!form.contractItem.trim()) { toast({ title: "Contract item is required", variant: "destructive" }); return; }
    if (!form.proposedSalary.trim()) { toast({ title: "Proposed salary is required", variant: "destructive" }); return; }
    try {
      await createP.mutateAsync({ id: contractId, data: buildBody(form) });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      setForm(emptyRow);
      setAdding(false);
      toast({ title: "Proposal added" });
    } catch {
      toast({ title: "Failed to add proposal", variant: "destructive" });
    }
  };

  const startEdit = (row: any) => {
    setEditingId(row.id);
    setEditForm({
      position: row.position || "",
      contractItem: row.contractItem || "",
      contractItemRate: row.contractItemRate != null ? String(row.contractItemRate) : "",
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
    if (!editForm.position.trim()) { toast({ title: "Position is required", variant: "destructive" }); return; }
    try {
      await updateP.mutateAsync({ id: editingId!, data: buildBody(editForm) });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      setEditingId(null);
      toast({ title: "Proposal updated" });
    } catch {
      toast({ title: "Failed to update proposal", variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this proposal?")) return;
    try {
      await deleteP.mutateAsync({ id });
      qc.invalidateQueries({ queryKey: ["proposals", contractId] });
      toast({ title: "Proposal deleted" });
    } catch {
      toast({ title: "Failed to delete proposal", variant: "destructive" });
    }
  };

  return (
    <div className="bg-white border rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Manpower Proposals</h3>
        <Button size="sm" className="h-7 text-xs gap-1" onClick={() => { setAdding(true); setForm(emptyRow); }}><Plus className="w-3.5 h-3.5" /> New Proposal</Button>
      </div>

      {adding && (
        <div className="p-3 border-b bg-slate-50/60">
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-2 space-y-0.5">
              <Label className="text-[10px]">Position</Label>
              <Input className="h-7 text-xs px-2" placeholder="e.g. Technician" value={form.position} onChange={e => setForm(prev => ({ ...prev, position: e.target.value }))} />
            </div>
            <div className="col-span-3 space-y-0.5">
              <Label className="text-[10px]">Contract Item (from SoR)</Label>
              <Select value={form.contractItem} onValueChange={v => {
                const found = sorItems.find((s: any) => s.value === v);
                setForm(prev => ({ ...prev, contractItem: v, contractItemRate: found?.rate != null ? String(found.rate) : prev.contractItemRate }));
              }}>
                <SelectTrigger className="h-7 text-xs px-2"><SelectValue placeholder="Select item…" /></SelectTrigger>
                <SelectContent>{sorItems.map((s: any) => (<SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-0.5">
              <Label className="text-[10px]">Item Rate (RM)</Label>
              <Input type="number" step="0.01" className="h-7 text-xs px-2" placeholder="0.00" value={form.contractItemRate} onChange={e => setForm(prev => ({ ...prev, contractItemRate: e.target.value }))} />
            </div>
            <div className="col-span-2 space-y-0.5">
              <Label className="text-[10px]">Proposed Salary (RM)</Label>
              <Input type="number" step="0.01" className="h-7 text-xs px-2" placeholder="0.00" value={form.proposedSalary} onChange={e => setForm(prev => ({ ...prev, proposedSalary: e.target.value }))} />
            </div>
            <div className="col-span-3 flex items-end gap-1">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}><Check className="w-3.5 h-3.5" /> Save</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setAdding(false); setForm(emptyRow); }}><X className="w-3.5 h-3.5" /></Button>
            </div>
          </div>
          <div className="mt-2">
            <button className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1" onClick={() => setShowRates(v => !v)}>
              {showRates ? "▼" : "▶"} Rate Settings (EPF, SOCSO, EIS, Fees)
            </button>
            {showRates && (
              <div className="grid grid-cols-6 gap-2 mt-2">
                {rateInput("epfRate", "EPF %", form, setForm)}
                {rateInput("socsoRate", "SOCSO %", form, setForm)}
                {rateInput("eisRate", "EIS %", form, setForm)}
                {rateInput("managementFeeRate", "Mgmt Fee %", form, setForm)}
                {rateInput("adminFeeRate", "Admin Fee %", form, setForm)}
                {rateInput("overheadRate", "Overhead %", form, setForm)}
              </div>
            )}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="p-4 space-y-2"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6" /></div>
      ) : data.length === 0 ? (
        <div className="p-8 text-center">
          <Calculator className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
          <h4 className="text-sm font-semibold text-muted-foreground">No proposals yet</h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">Add a manpower proposal to check if the contract rate covers salary + statutory + fees.</p>
          <button className="mt-3 text-xs text-emerald-700 hover:underline" onClick={() => { setAdding(true); setForm(emptyRow); }}>Create first proposal</button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-muted/40 text-left">
                <th className="px-3 py-2 font-semibold w-28">Position</th>
                <th className="px-3 py-2 font-semibold">Item</th>
                <th className="px-3 py-2 font-semibold text-right">Rate</th>
                <th className="px-3 py-2 font-semibold text-right">Salary</th>
                <th className="px-3 py-2 font-semibold text-right">Total Cost</th>
                <th className="px-3 py-2 font-semibold text-right">Margin</th>
                <th className="px-3 py-2 font-semibold text-right">Margin %</th>
                <th className="px-3 py-2 font-semibold text-center w-16">Viable?</th>
                <th className="px-3 py-2 font-semibold w-20"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.map((row: any) => (
                <tr key={row.id} className="hover:bg-muted/20">
                  {editingId === row.id ? (
                    <>
                      <td className="px-3 py-2" colSpan={9}>
                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-2">{formInput("position", "Position", editForm, setEditForm)}</div>
                          <div className="col-span-3">
                            <Select value={editForm.contractItem} onValueChange={v => {
                              const found = sorItems.find((s: any) => s.value === v);
                              setEditForm(prev => ({ ...prev, contractItem: v, contractItemRate: found?.rate != null ? String(found.rate) : prev.contractItemRate }));
                            }}>
                              <SelectTrigger className="h-7 text-xs px-2"><SelectValue placeholder="Select item…" /></SelectTrigger>
                              <SelectContent>{sorItems.map((s: any) => (<SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>))}</SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-2">{formInput("contractItemRate", "Rate", editForm, setEditForm, "number")}</div>
                          <div className="col-span-2">{formInput("proposedSalary", "Salary", editForm, setEditForm, "number")}</div>
                          <div className="col-span-3 flex gap-1">
                            <Button size="sm" className="h-7 text-xs" onClick={handleUpdate}><Check className="w-3.5 h-3.5" /></Button>
                            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditingId(null)}><X className="w-3.5 h-3.5" /></Button>
                          </div>
                        </div>
                        <div className="mt-1 grid grid-cols-6 gap-2">
                          {rateInput("epfRate", "EPF %", editForm, setEditForm)}
                          {rateInput("socsoRate", "SOCSO %", editForm, setEditForm)}
                          {rateInput("eisRate", "EIS %", editForm, setEditForm)}
                          {rateInput("managementFeeRate", "Mgmt %", editForm, setEditForm)}
                          {rateInput("adminFeeRate", "Admin %", editForm, setEditForm)}
                          {rateInput("overheadRate", "OH %", editForm, setEditForm)}
                        </div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2 font-medium">{row.position}</td>
                      <td className="px-3 py-2 text-muted-foreground">{row.contractItem}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.contractItemRate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{MYR(row.proposedSalary)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">{MYR(row.totalCost)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums font-semibold ${row.margin >= 0 ? "text-emerald-600" : "text-red-500"}`}>{MYR(row.margin)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${row.marginPercent >= 0 ? "text-emerald-600" : "text-red-500"}`}>{row.marginPercent != null ? row.marginPercent.toFixed(2) + "%" : "—"}</td>
                      <td className="px-3 py-2 text-center">
                        <Badge className={`text-[10px] ${row.isViable ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" : "bg-red-100 text-red-700 hover:bg-red-100"}`}>
                          {row.isViable ? "Yes" : "No"}
                        </Badge>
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

/* ───────── CWC Certificate ───────── */
function formatMYDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function CWCCertificate({ contract }: { contract: Contract }) {
  const c = contract;

  const srfNo = c.srfReference || "—";
  const desc = c.description || "—";
  const dateComplete = formatMYDate(c.dateEnd ?? c.tsFromWorker);
  const ctrNo = c.ctrNumber || "—";
  const poNo = c.poNo || "—";
  const finalValue = c.invoiceAmount != null ? MYR(c.invoiceAmount) : (c.quotationValue != null ? MYR(c.quotationValue) : "—");
  const contractor = c.contractorName || "—";
  const blank = (v: string) => (v === "—" ? "" : v);

  const checklistItems = [
    "All WORK as specified in this specification has been successfully completed to PC Methanol satisfaction.",
    "All WORK are free from any defects and pass all PC Methanol inspection requirement.",
    "All tools, equipment and material loaned from PC Methanol has been returned in good condition and serviceable condition.",
    "All Housekeeping including cleaning and disposing of all rubbish, left over materials, etc. Has been done by CONTRACTOR to PC Methanol satisfaction.",
    "All CONTRACTOR's belonging has been completely demobilized from the WORKSITE.",
    "All damages to PC Methanol property done by CONTRACTOR has been rectified to PC Methanol satisfaction.",
    "Final close out report has been submitted, reviewed and accepted by PC Methanol.",
  ];

  const certContent = (
    <div className="cwc-print-area bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[13px] leading-tight">
      {/* Header box */}
      <div className="flex border border-black">
        <div className="w-[160px] flex items-center justify-center border-r border-black p-2">
          <img src={petronasLogo} alt="PETRONAS" className="h-14 object-contain" />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-2 py-3">
          <h2 className="font-bold text-[13px]">PETRONAS CHEMICALS METHANOL SDN. BHD. (PCMSB)</h2>
          <h3 className="font-bold text-[15px] mt-1">[ Certificate of Work Completion (CWC) ]</h3>
        </div>
      </div>

      {/* Main box */}
      <div className="border border-black mt-2">
        {/* SRF / Description / Date table */}
        <table className="w-full border-collapse text-[12px]">
          <tbody>
            <tr className="bg-gray-200">
              <td className="border-r border-b border-black px-2 py-1 font-bold w-[18%]">SRF NO.</td>
              <td className="border-r border-b border-black px-2 py-1 font-bold">DESCRIPTION OF WORK</td>
              <td className="border-b border-black px-2 py-1 font-bold w-[26%]">DATE OF COMPLETION</td>
            </tr>
            <tr>
              <td className="border-r border-b border-black px-2 py-2 align-top h-12">{blank(srfNo)}</td>
              <td className="border-r border-b border-black px-2 py-2 align-top">{blank(desc)}</td>
              <td className="border-b border-black px-2 py-2 align-top">{blank(dateComplete)}</td>
            </tr>
          </tbody>
        </table>

        {/* Section I header */}
        <div className="bg-gray-200 border-b border-black px-2 py-1 font-bold text-[12px]">
          I. NOTICE OF COMPLETION (BY CONTRACTOR)
        </div>

        {/* Section I body */}
        <div className="px-3 py-3 border-b border-black">
          <p className="mb-3">This is to certified that the work covered by :-</p>
          <div className="space-y-3">
            <div className="flex gap-8">
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(i) * Contractor:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">{blank(contractor)}</span>
              </div>
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(ii)* Contract No:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">{blank(ctrNo)}</span>
              </div>
            </div>
            <div className="flex gap-8">
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(iii)* PO / RO No.:</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">{blank(poNo)}</span>
              </div>
              <div className="flex items-end gap-1 flex-1">
                <span className="whitespace-nowrap">(iv)* Final Value (RM):</span>
                <span className="border-b border-black flex-1 px-1 font-semibold">{blank(finalValue)}</span>
              </div>
            </div>
          </div>

          <p className="mt-3 mb-2">Has been completed as specified below:</p>
          <ul className="space-y-1.5 text-[12px] pl-8">
            {checklistItems.map((item, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="inline-block w-3 h-3 border border-black shrink-0 mt-[3px]"></span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px]">And in accordance with the Terms, Conditions and Work specification set forth in the said contract.</p>

          <div className="mt-5 grid grid-cols-2 gap-8 items-end">
            <div className="flex flex-col items-center">
              <div className="h-24 w-full"></div>
              <p className="font-bold text-[12px]">CONTRACTOR'S STAMP</p>
            </div>
            <div className="space-y-4">
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Signature:</span>
                <span className="border-b border-black flex-1"></span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Name:</span>
                <span className="border-b border-black flex-1"></span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Title:</span>
                <span className="border-b border-black flex-1"></span>
              </div>
              <div className="flex items-end gap-2">
                <span className="whitespace-nowrap">Date:</span>
                <span className="border-b border-black flex-1"></span>
              </div>
            </div>
          </div>

          <p className="mt-4 italic text-[11px]">*Delete or ✓ or N/A if not applicable.</p>
        </div>

        {/* Section II header */}
        <div className="bg-gray-200 border-b border-black px-2 py-1 font-bold text-[12px]">
          II. ACCEPTANCE OF WORK (BY PC METHANOL)
        </div>

        {/* Section II body */}
        <div className="px-3 py-3">
          <p className="mb-3 text-[12px]">This is to certify that work described above has been inspected under our supervision and is hereby recommended for acceptance.</p>

          <table className="w-full border border-black border-collapse text-[12px]">
            <thead>
              <tr className="bg-gray-200">
                <th className="border border-black px-2 py-1 text-left font-bold w-[40%]">Action Parties</th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">Name</th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">Signature</th>
                <th className="border border-black px-2 py-1 text-center font-bold">Date</th>
              </tr>
            </thead>
            <tbody>
              {["MWC Services/ Requestor", "MFP Services"].map((party, i) => (
                <tr key={i}>
                  <td className="border border-black px-2 py-3 font-semibold">{party}</td>
                  <td className="border border-black"></td>
                  <td className="border border-black"></td>
                  <td className="border border-black"></td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="mt-3 text-[12px]">Based upon the above certification, the work hereby accepted subject to terms and conditions of the contract.</p>
          <p className="mt-2 font-bold text-[12px]">By Company representative for PETRONAS Chemicals Methanol Sdn. Bhd.</p>

          <table className="w-full border border-black border-collapse text-[12px] mt-1">
            <thead>
              <tr className="bg-gray-200">
                <th className="border border-black px-2 py-1 text-left font-bold w-[40%]">Action Parties</th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">Name</th>
                <th className="border border-black px-2 py-1 text-center font-bold w-[22%]">Signature</th>
                <th className="border border-black px-2 py-1 text-center font-bold">Date</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black px-2 py-3 font-semibold">MAC Services</td>
                <td className="border border-black"></td>
                <td className="border border-black"></td>
                <td className="border border-black"></td>
              </tr>
            </tbody>
          </table>

          <p className="mt-3 font-bold text-[12px]">**Note: DO NOT process any payment without MAC's approval.</p>
        </div>
      </div>

      {/* Footer */}
      <div className="grid grid-cols-3 items-center text-[11px] mt-2 px-1">
        <span></span>
        <span className="text-center">Page 1 of 1</span>
        <span className="text-right">PCMSB/CWC (<span className="text-red-600 italic">Ver.4</span>)</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Certificate of Work Completion (CWC)</h3>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => window.print()}>
            <Printer className="w-3.5 h-3.5" /> Print / Save PDF
          </Button>
        </div>
        <div className="p-4 bg-slate-50/50">{certContent}</div>
      </div>

      <div className="bg-white border rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b bg-muted/30">
          <h3 className="text-sm font-semibold">Auto-Filled Fields</h3>
        </div>
        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">SRF No.</p>
            <p className="font-medium">{srfNo}</p>
            <p className="text-[10px] text-muted-foreground">Source: SRF Reference</p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">Description of Work</p>
            <p className="font-medium">{desc}</p>
            <p className="text-[10px] text-muted-foreground">Source: Description</p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">Date of Completion</p>
            <p className="font-medium">{dateComplete}</p>
            <p className="text-[10px] text-muted-foreground">Source: Date End / TS from Worker</p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">Contract No.</p>
            <p className="font-medium">{ctrNo}</p>
            <p className="text-[10px] text-muted-foreground">Source: CTR Number</p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">PO / RO No.</p>
            <p className="font-medium">{poNo}</p>
            <p className="text-[10px] text-muted-foreground">Source: PO Number</p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase text-muted-foreground font-semibold">Final Value (RM)</p>
            <p className="font-medium">{finalValue}</p>
            <p className="text-[10px] text-muted-foreground">Source: Invoice Amount → Quotation Value</p>
          </div>
        </div>
      </div>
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
    <div className="bg-white border rounded-lg overflow-hidden">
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
                <th className="text-left px-3 py-2.5 font-semibold text-white bg-sky-700" rowSpan={2}>
                  ITEM DESCRIPTION
                </th>
                <th colSpan={2} className="text-center px-3 py-1.5 font-semibold text-white bg-teal-700 border-b border-teal-600">
                  Contract Rate
                </th>
                <th colSpan={3} className="text-center px-3 py-1.5 font-semibold text-white bg-sky-600 border-b border-sky-500">
                  Contract Rate
                </th>
              </tr>
              <tr className="border-b border-border">
                <th className="text-center px-3 py-2 font-semibold text-white bg-teal-700">
                  <div className="leading-tight">Hourly Normal</div>
                  <div className="font-normal opacity-90">Working Days</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-white bg-teal-700">
                  <div className="leading-tight">Daily Normal</div>
                  <div className="font-normal opacity-90">Working Days [A]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-white bg-sky-600">
                  <div className="leading-tight">Month</div>
                  <div className="font-normal opacity-90">[B]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-white bg-sky-600">
                  <div className="leading-tight">OT Hourly Normal</div>
                  <div className="font-normal opacity-90">Working Days [C]</div>
                </th>
                <th className="text-center px-3 py-2 font-semibold text-white bg-sky-600">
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
