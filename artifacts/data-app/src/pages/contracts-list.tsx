import { useState, useMemo } from "react";
import { Link } from "wouter";
import { useListContracts } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Search, ArrowRight, Calendar } from "lucide-react";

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

type ContractRow = {
  id: number;
  ctrNumber: string | null;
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

function ContractCard({ r }: { r: ContractRow }) {
  const profitColor = r.profit != null && r.profit >= 0 ? "text-emerald-600" : "text-red-500";
  return (
    <Link href={`/contracts/${r.id}`}>
      <div className="bg-white border border-border rounded-xl p-4 flex flex-col gap-3 hover:shadow-md hover:border-primary/30 transition-all cursor-pointer group">
        {/* Top row: identifier + arrow */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-primary group-hover:underline truncate">
                {r.ctrNumber || r.quotationNo}
              </span>
              {r.section && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-muted/40">
                  {r.section}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2 leading-snug">
              {r.description || "No description"}
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0 mt-0.5 transition-colors" />
        </div>

        {/* Date row */}
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Calendar className="w-3 h-3" />
          <span className="tabular-nums">{r.dateStart || "—"}</span>
          <span>→</span>
          <span className="tabular-nums">{r.dateEnd || "—"}</span>
        </div>

        {/* Financials */}
        <div className="grid grid-cols-3 gap-2 border-t border-border pt-2.5">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Invoice</p>
            <p className="text-xs font-bold tabular-nums">{MYR(r.invoiceAmount)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Profit</p>
            <p className={`text-xs font-bold tabular-nums ${profitColor}`}>{MYR(r.profit)}</p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Margin</p>
            <p className={`text-xs font-bold tabular-nums ${profitColor}`}>
              {r.margin != null ? `${(r.margin * 100).toFixed(1)}%` : "—"}
            </p>
          </div>
        </div>

        {/* Status badges */}
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {r.srfSubmission && (
            <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${SRF_COLORS[r.srfSubmission] ?? "bg-gray-100 text-gray-700 border-gray-200"}`}>
              {r.srfSubmission}
            </Badge>
          )}
          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${PAYMENT_COLORS[r.paymentStatus || ""] ?? PAYMENT_COLORS["Pending"]}`}>
            {r.paymentStatus || "Pending"}
          </Badge>
          {r.jobType && (
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-blue-50 text-blue-700 border-blue-200">
              {r.jobType}
            </Badge>
          )}
        </div>
      </div>
    </Link>
  );
}

export default function ContractsList() {
  const [search, setSearch] = useState("");
  const [filterSection, setFilterSection] = useState("all");
  const [filterPayment, setFilterPayment] = useState("all");

  const { data, isLoading } = useListContracts({});

  const rows: ContractRow[] = useMemo(() => {
    if (!data) return [];
    let list = data as ContractRow[];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        (r.quotationNo || "").toLowerCase().includes(q) ||
        (r.ctrNumber || "").toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q) ||
        (r.srfReference || "").toLowerCase().includes(q) ||
        (r.invoiceNo || "").toLowerCase().includes(q) ||
        (r.requester || "").toLowerCase().includes(q)
      );
    }
    if (filterSection !== "all") list = list.filter(r => r.section === filterSection);
    if (filterPayment !== "all") list = list.filter(r => (r.paymentStatus || "Pending") === filterPayment);
    return list;
  }, [data, search, filterSection, filterPayment]);

  const sections = useMemo(() => {
    if (!data) return [];
    return [...new Set((data as ContractRow[]).map(r => r.section).filter(Boolean))] as string[];
  }, [data]);

  const payments = useMemo(() => {
    if (!data) return [];
    return [...new Set((data as ContractRow[]).map(r => r.paymentStatus || "Pending").filter(Boolean))] as string[];
  }, [data]);

  return (
    <div className="p-6 space-y-5 max-w-[1400px] mx-auto">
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

      {/* Cards Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[200px] rounded-xl" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-muted-foreground text-sm">No records found.</p>
          <Link href="/contracts/new" className="text-primary underline text-sm mt-2 inline-block">
            Add your first record
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {rows.map(r => <ContractCard key={r.id} r={r} />)}
        </div>
      )}
    </div>
  );
}
