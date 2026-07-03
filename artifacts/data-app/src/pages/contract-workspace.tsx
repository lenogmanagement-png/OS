import { useState } from "react";
import { useParams, Link } from "wouter";
import { useGetContract, useGetContractChildren, getGetContractQueryKey, getGetContractChildrenQueryKey } from "@workspace/api-client-react";
import {
  ArrowLeft, FileText, FolderOpen, ClipboardList, Plus
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const TABS = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "contract-records", label: "Contract Records", icon: FileText },
  { id: "docs", label: "Document Preparation", icon: FolderOpen },
] as const;

type TabId = typeof TABS[number]["id"];

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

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
  const [tab, setTab] = useState<TabId>("overview");

  const { data: contract, isLoading } = useGetContract(id as number, {
    query: { enabled: !!id, queryKey: getGetContractQueryKey(id as number) },
  });

  const children = useGetContractChildren(id as number, {
    query: { enabled: !!id, queryKey: getGetContractChildrenQueryKey(id as number) },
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
      <Tabs value={tab} onValueChange={v => setTab(v as TabId)}>
        <TabsList className="h-9">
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

        {/* Overview Tab */}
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

        {/* Contract Records Tab (Child SRF Records) */}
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
                    {children.data.map(r => (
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

        {/* Document Preparation Tab */}
        <TabsContent value="docs" className="mt-4">
          <div className="bg-white border rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">Document Preparation — {c.ctrNumber || c.quotationNo}</h3>
            </div>
            <div className="p-8">
              <div className="border border-dashed border-border rounded-xl p-8 text-center">
                <FolderOpen className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
                <h4 className="text-sm font-semibold text-muted-foreground">Document Preparation</h4>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                  This section will contain contract-specific document templates, checklists, and preparation workflows.
                </p>
                <p className="text-[10px] text-muted-foreground/60 mt-3 uppercase tracking-wider">Coming Soon</p>
              </div>
            </div>
          </div>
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
