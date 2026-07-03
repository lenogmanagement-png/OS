import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useListContracts } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Search, ChevronUp, ChevronDown } from "lucide-react";

const MYR = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : (n * 100).toFixed(1) + "%";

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

type SortDir = "asc" | "desc";
type SortKey = "quotationNo" | "section" | "invoiceAmount" | "profit" | "margin" | "paymentStatus";

type ContractRow = {
  id: number;
  quotationNo: string;
  description?: string | null;
  section?: string | null;
  jobType?: string | null;
  type?: string | null;
  requester?: string | null;
  srfReference?: string | null;
  poNo?: string | null;
  invoiceNo?: string | null;
  invoiceAmount?: number | null;
  cost?: number | null;
  totalCost?: number | null;
  profit?: number | null;
  margin?: number | null;
  srfSubmission?: string | null;
  paymentStatus?: string | null;
  dateStart?: string | null;
  dateEnd?: string | null;
};

export default function ContractsList() {
  const [search, setSearch] = useState("");
  const [filterSection, setFilterSection] = useState("all");
  const [filterPayment, setFilterPayment] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("quotationNo");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const { data, isLoading } = useListContracts({});

  const rows: ContractRow[] = useMemo(() => {
    if (!data) return [];
    let list = data as ContractRow[];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        (r.quotationNo || "").toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q) ||
        (r.srfReference || "").toLowerCase().includes(q) ||
        (r.invoiceNo || "").toLowerCase().includes(q) ||
        (r.requester || "").toLowerCase().includes(q)
      );
    }
    if (filterSection !== "all") list = list.filter(r => r.section === filterSection);
    if (filterPayment !== "all") list = list.filter(r => (r.paymentStatus || "Pending") === filterPayment);

    return [...list].sort((a, b) => {
      let av: string | number = a[sortKey] ?? "";
      let bv: string | number = b[sortKey] ?? "";
      if (typeof av === "string") av = av.toLowerCase();
      if (typeof bv === "string") bv = bv.toLowerCase();
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [data, search, filterSection, filterPayment, sortKey, sortDir]);

  const sections = useMemo(() => {
    if (!data) return [];
    return [...new Set((data as ContractRow[]).map(r => r.section).filter(Boolean))] as string[];
  }, [data]);

  const payments = useMemo(() => {
    if (!data) return [];
    return [...new Set((data as ContractRow[]).map(r => r.paymentStatus || "Pending").filter(Boolean))] as string[];
  }, [data]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("asc"); }
  }

  const SortIcon = ({ k }: { k: SortKey }) =>
    sortKey === k
      ? (sortDir === "asc" ? <ChevronUp className="w-3.5 h-3.5 inline ml-0.5" /> : <ChevronDown className="w-3.5 h-3.5 inline ml-0.5" />)
      : null;

  return (
    <div className="p-6 space-y-4 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Contract Record</h1>
          <p className="text-muted-foreground text-sm mt-0.5">{isLoading ? "Loading…" : `${rows.length} records`}</p>
        </div>
        <Link href="/contracts/new">
          <Button size="sm" className="gap-1.5">
            <Plus className="w-4 h-4" />
            New Record
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-[340px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input className="pl-8 h-8 text-sm" placeholder="Search quotation, contract, invoice, description…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={filterSection} onValueChange={setFilterSection}>
          <SelectTrigger className="h-8 text-sm w-[150px]"><SelectValue placeholder="All Sections" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Sections</SelectItem>
            {sections.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterPayment} onValueChange={setFilterPayment}>
          <SelectTrigger className="h-8 text-sm w-[170px]"><SelectValue placeholder="Payment Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {payments.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40">
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap w-8">#</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("quotationNo")}>
                Quotation No <SortIcon k="quotationNo" />
              </th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">Description</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("section")}>
                Section <SortIcon k="section" />
              </th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">Job Type</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">SRF Ref</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">PO No</th>
              <th className="text-right px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("invoiceAmount")}>
                Invoice Amt <SortIcon k="invoiceAmount" />
              </th>
              <th className="text-right px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">Total Cost</th>
              <th className="text-right px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("profit")}>
                Profit <SortIcon k="profit" />
              </th>
              <th className="text-right px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("margin")}>
                Margin <SortIcon k="margin" />
              </th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap">SRF Status</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground" onClick={() => toggleSort("paymentStatus")}>
                Payment <SortIcon k="paymentStatus" />
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="border-b border-border last:border-0">
                  {Array.from({ length: 12 }).map((_, j) => (
                    <td key={j} className="px-3 py-2.5"><Skeleton className="h-4 w-full" /></td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-3 py-10 text-center text-muted-foreground text-sm">
                  No records found.{" "}
                  <Link href="/contracts/new" className="text-primary underline">Add your first record</Link>
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={r.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                  <td className="px-3 py-2 text-xs text-muted-foreground">{idx + 1}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link href={`/contracts/${r.id}`} className="font-medium text-primary hover:underline text-xs">
                      {r.quotationNo}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-xs max-w-[220px] truncate text-muted-foreground">{r.description || "—"}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{r.section || "—"}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">{r.jobType || "—"}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">
                    {r.srfReference
                      ? <Link href={`/contracts/${r.id}`} className="font-medium text-primary hover:underline">{r.srfReference}</Link>
                      : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">
                    {r.poNo
                      ? <Link href={`/contracts/${r.id}`} className="font-medium text-primary hover:underline">{r.poNo}</Link>
                      : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-right font-medium whitespace-nowrap">{MYR(r.invoiceAmount)}</td>
                  <td className="px-3 py-2 text-xs text-right text-muted-foreground whitespace-nowrap">{MYR(r.totalCost)}</td>
                  <td className={`px-3 py-2 text-xs text-right font-medium whitespace-nowrap ${r.profit != null && r.profit >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                    {MYR(r.profit)}
                  </td>
                  <td className={`px-3 py-2 text-xs text-right font-medium whitespace-nowrap ${r.margin != null && r.margin >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                    {PCT(r.margin)}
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
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
