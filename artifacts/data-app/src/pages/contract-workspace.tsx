import { SAMUR_HOUR_SOURCES, samurRateUnit } from "@workspace/db/samur-claims";
import { usesCustomSor } from "@/lib/sor-types";
import { useState, useEffect, useMemo, Fragment } from "react";
import { createPortal } from "react-dom";
import { useParams, Link, useLocation, useSearch } from "wouter";
import {
  useGetContract,
  useGetContractChildren,
  getGetContractQueryKey,
  getGetContractChildrenQueryKey,
  useGetManpowerByContract,
  useCreateManpower,
  useUpdateManpower,
  useDeleteManpower,
  useGetSorByContract,
  useCreateSor,
  useUpdateSor,
  useDeleteSor,
} from "@workspace/api-client-react";
import type { Contract } from "@workspace/api-client-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  FileText,
  ClipboardList,
  Plus,
  Users,
  ListChecks,
  Trash2,
  Undo2,
  Loader2,
  Pencil,
  X,
  Check,
  LayoutGrid,
  BarChart3,
  DollarSign,
  Receipt,
  Gauge,
  FileClock,
  Wallet,
  Coins,
  Percent,
  Inbox,
  Loader,
  CheckCircle2,
  XCircle,
  Clock,
  Upload,
  FileOutput,
  Eye,
  EyeOff,
  Search,
  Columns3,
  UserCheck,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useContractRealtime } from "@/lib/realtime";
import { srfStatus, isAwaitingSc, isPaymentReceived } from "@/lib/srf-stages";
import { usePresentationMode } from "@/components/presentation-mode";
import KanbanBoard, { type SrfRecord } from "@/components/kanban-board";
import ManpowerPlanner from "@/components/manpower-planner";
import ManpowerPoSrfTracking from "@/components/manpower-po-srf-tracking";
import { AccrualTable } from "@/components/accrual-table";
import { ManpowerUtilisationTable } from "@/components/manpower-utilisation-table";
import { CommercialDashboard } from "@/pages/dashboard";
import { ContractDashboardReport } from "@/components/contract-dashboard-report";
import { SupportServicesCostPlanTab } from "@/components/support-services-cost-plan";
import ContractInternalAnalysis from "@/components/contract-internal-analysis";
import ContractForm from "@/pages/contract-form";
import SrfList, {
  type ChildRecord as SrfChildRecord,
} from "@/components/srf-list";
import { SrfImportDialog } from "@/components/srf-import-dialog";
import { ManpowerImportDialog } from "@/components/manpower-import-dialog";
import { SorExportButton } from "@/components/sor-export-button";
import { SorImportDialog } from "@/components/sor-import-dialog";
import { SupportServicesSorImportDialog } from "@/components/support-services-sor-import-dialog";
import { DiscardAllSrfsDialog } from "@/components/discard-all-srfs-dialog";
import { DiscardAllDialog } from "@/components/discard-all-dialog";
import {
  contractLifecycleStatus,
  CONTRACT_STATUS_COLORS,
} from "@/lib/contract-status";
import { ContractReportDialog } from "@/components/contract-report-dialog";
import { SrfTransmittalDialog } from "@/components/srf-transmittal-dialog";
import { TransmittalTab } from "@/components/transmittal-tab";
import { ManpowerPersonalDetailsDialog } from "@/components/manpower-personal-details-dialog";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import { useBulkEdit, BulkEditControls } from "@/lib/use-bulk-edit";
import { manpowerContractPeriodError } from "../../../../lib/db/src/manpower-contract-period";

const PARENT_TABS = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "analysis", label: "Analysis", icon: BarChart3 },
  // SRF List is a group: SRF Kanban and Transmittal are views of the same
  // SRFs, so they sit under it as sub-tabs (SRF_SUBTABS) rather than beside it.
  { id: "contract-records", label: "SRF List", icon: FileText },
  { id: "manpower-planner", label: "Manpower Planner", icon: Users },
  { id: "manpower", label: "Active Manpower", icon: Users },
  { id: "sor", label: "Schedule of Rate", icon: ListChecks },
  { id: "accrual", label: "Accrual", icon: Receipt },
  { id: "utilisation", label: "Manpower Utilisation", icon: Gauge },
  // Cost, profit and margin end to end. A tab of the workspace rather than a
  // sub-tab of Analysis: it is a different audience from the commercial
  // dashboard, not a second view of it — and the one tab presentation mode
  // hides outright, which reads better as a tab that is absent than as one
  // that opens on nothing.
  { id: "internal", label: "Internal Analysis", icon: BarChart3 },
  { id: "cost-planning", label: "Cost Planning", icon: Coins },
] as const;
/**
 * The SRF List group's sub-tabs. Their ids are unchanged from when they were
 * top-level tabs, so `#srf-board` / `#transmittal` links and `setTab(...)`
 * calls still land on them — the strip above just shows SRF List as active.
 */
const SRF_SUBTABS = [
  { id: "contract-records", label: "SRF List", icon: FileText },
  { id: "srf-board", label: "SRF Kanban", icon: LayoutGrid },
  { id: "transmittal", label: "Transmittal", icon: FileOutput },
] as const;
type TabId =
  | (typeof PARENT_TABS)[number]["id"]
  | (typeof SRF_SUBTABS)[number]["id"];
const isSrfSubtab = (t: string) => SRF_SUBTABS.some((s) => s.id === t);

const MYR = (n: number | null | undefined) =>
  n == null
    ? "—"
    : "RM " +
      n.toLocaleString("en-MY", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

const RMINT = (n: number | null | undefined) =>
  n == null
    ? "—"
    : n.toLocaleString("en-MY", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });

const PCT = (n: number | null | undefined) =>
  n == null ? "—" : (n * 100).toFixed(1) + "%";

/**
 * Age from a Malaysian IC, whose first six digits are YYMMDD.
 *
 * Mirrors `ageFromNric` in `lib/db/src/schema/manpower.ts` — the server sends
 * the same figure back on every read, but the age has to move as the IC is
 * being typed, before there is anything to read back. The two-digit year is
 * this century unless that would put the birth date in the future.
 */
function ageFromNric(nric: string | null | undefined): number | null {
  if (!nric) return null;
  const digits = String(nric).replace(/\D/g, "");
  if (digits.length < 6) return null;

  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (!mm || mm > 12 || !dd || dd > 31) return null;

  const now = new Date();
  const year = yy <= now.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const dob = new Date(year, mm - 1, dd);
  if (dob.getMonth() !== mm - 1 || dob.getDate() !== dd) return null;

  let age = now.getFullYear() - year;
  const monthsApart = now.getMonth() - (mm - 1);
  if (monthsApart < 0 || (monthsApart === 0 && now.getDate() < dd)) age--;
  return age >= 0 && age < 150 ? age : null;
}

const formInput = (
  key: string,
  placeholder: string,
  formState: Record<string, string>,
  setFormState: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  type = "text",
) => (
  <Input
    type={type}
    value={formState[key] ?? ""}
    onChange={(e) =>
      setFormState((prev) => ({ ...prev, [key]: e.target.value }))
    }
    placeholder={placeholder}
    className="h-7 text-xs px-2"
  />
);

/**
 * A spreadsheet-style cell input, the SRF list's look: no box of its own,
 * fills its table cell, tints on hover and turns yellow while focused. Used
 * by the edit modes of the Schedule of Rate tables and the Active Manpower
 * List, whose tables draw the gridlines.
 */
/**
 * A field HRMS owns on a worker linked to its External Manpower Database
 * (`hrmsLink === "linked"`): shown in the edit grid, not editable — the HRMS
 * sync would overwrite an edit made here, and the server drops it anyway.
 */
const hrmsLockedCell = (value: string | null | undefined) => (
  <div
    className="px-2 py-1.5 text-xs text-muted-foreground cursor-not-allowed"
    title="Comes from HRMS (External Manpower Database). Change it there."
  >
    {value || "—"}
  </div>
);

const gridInput = (
  key: string,
  placeholder: string,
  formState: Record<string, string>,
  setFormState: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  type = "text",
  /** Shown beside the value while editing, e.g. `{ prefix: "RM" }`. */
  unit?: { prefix?: string; suffix?: string; center?: boolean },
) => {
  const input = (
    <input
      type={type}
      value={formState[key] ?? ""}
      onChange={(e) =>
        setFormState((prev) => ({ ...prev, [key]: e.target.value }))
      }
      placeholder={placeholder}
      className={`no-spinner w-full min-w-0 ${unit ? "py-1.5" : "px-2 py-1.5 hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20"} bg-transparent outline-none text-xs placeholder:text-muted-foreground/40 ${type === "number" ? (unit?.center ? "text-center tabular-nums" : "text-right tabular-nums") : ""}`}
    />
  );
  if (!unit) return input;
  // With a unit the hover/focus tint moves to the wrapper, so the unit sits
  // inside the same highlighted cell as the number.
  return (
    <div className="flex items-center gap-1 px-2 hover:bg-muted/40 focus-within:bg-yellow-50 dark:focus-within:bg-yellow-400/20">
      {unit.prefix && (
        <span className="text-[11px] text-muted-foreground shrink-0">
          {unit.prefix}
        </span>
      )}
      {input}
      {unit.suffix && (
        <span className="text-[11px] text-muted-foreground shrink-0">
          {unit.suffix}
        </span>
      )}
    </div>
  );
};

const RM = { prefix: "RM" };

/**
 * A rate and its item code side by side in one grid cell, split by a dashed
 * rule — one line, so an edited row is no taller than a read-only one.
 */
const gridRateCell = (
  rateKey: string,
  codeKey: string,
  formState: Record<string, string>,
  setFormState: React.Dispatch<React.SetStateAction<Record<string, string>>>,
) => (
  <td className="p-0" key={rateKey}>
    <div className="flex items-stretch divide-x divide-dashed divide-border/60">
      <div className="flex-1 min-w-[96px]">
        {gridInput(rateKey, "0.00", formState, setFormState, "number", {
          ...RM,
          center: true,
        })}
      </div>
      <div className="w-20 shrink-0">
        {gridInput(codeKey, "Code", formState, setFormState)}
      </div>
    </div>
  </td>
);

/**
 * A read-only rate in the Schedule of Rate tables: the amount centred, with
 * its item code as a small tag on the same line to keep the rows short.
 */
function SorRateCell({
  value,
  code,
}: {
  value: string | null;
  code?: string | null;
}) {
  return (
    <td className="px-3 py-1.5 text-center tabular-nums whitespace-nowrap">
      {value != null ? (
        <>
          <span className="text-[10px] text-muted-foreground mr-0.5">RM</span>
          <span className="font-medium">{value}</span>
        </>
      ) : (
        <span className="text-muted-foreground/50">—</span>
      )}
      {code && (
        <span className="ml-1.5 rounded bg-muted px-1 py-px text-[10px] text-muted-foreground">
          {code}
        </span>
      )}
    </td>
  );
}

/** Row styling shared by the Schedule of Rate tables: compact and banded. */
const SOR_ROW =
  "border-b border-border/60 last:border-0 even:bg-muted/30 hover:bg-primary/5 transition-colors";

/** Gridlines for a table while it is in edit mode, the SRF list's style. */
const EDIT_GRID =
  "border-collapse [&_td]:border [&_td]:border-border/60";

export default function ContractWorkspace() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const id = params.id ? parseInt(params.id) : null;

  // Opening an SRF used to navigate to /contracts/:id/edit, which unmounted
  // this page and threw away everything the SRF table held in local state —
  // column filters, the date tree, sort, hidden columns, scroll position. So
  // the record opens in a full-screen overlay on top of this page instead,
  // addressed by a query param rather than a path: wouter re-renders on a
  // search-only change but does not remount the route, so the table below
  // survives untouched. Keeping it in the URL (rather than plain state) is
  // what makes Back close the overlay, Forward reopen it, and a refresh or a
  // shared link land back on the same record.
  const srfParam = new URLSearchParams(search).get("srf");
  const openSrfRecord: number | "new" | null =
    srfParam === "new"
      ? "new"
      : srfParam && /^\d+$/.test(srfParam)
        ? Number(srfParam)
        : null;

  const [tab, setTab] = useState<TabId>(() => {
    const hash =
      typeof window !== "undefined"
        ? window.location.hash.replace("#", "")
        : "";
    return (hash as TabId) || "overview";
  });
  const [importOpen, setImportOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [hasUnsavedSrfEdits, setHasUnsavedSrfEdits] = useState(false);

  /** Switch tab (top-level or SRF sub-tab), guarding unsaved SRF list edits. */
  const changeTab = (v: string) => {
    if (v === tab) return;
    if (
      hasUnsavedSrfEdits &&
      !confirm(
        "Some changes on the SRF list haven't finished saving yet. Leave this tab anyway? Unsaved changes may be lost.",
      )
    )
      return;
    setTab(v as TabId);
    if (typeof window !== "undefined") window.location.hash = v;
  };

  // The hash carries the open tab, so it is preserved either way — a refresh
  // with the overlay up comes back to the same tab underneath it. Opening
  // pushes (Back closes the record); closing and record-to-record moves
  // replace, so Back from a closed overlay leaves the page rather than
  // reopening what was just closed.
  const showSrf = (target: number | "new" | null, replace = false) => {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    setLocation(
      target == null
        ? `/contracts/${id}${hash}`
        : `/contracts/${id}?srf=${target}${hash}`,
      { replace },
    );
  };
  // The overlay covers the viewport, so let it own scrolling while it is up.
  useEffect(() => {
    if (openSrfRecord == null) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [openSrfRecord]);

  const openSrf = (target: number | "new") => {
    if (
      hasUnsavedSrfEdits &&
      !confirm(
        "Some changes on the SRF list haven't finished saving yet. Open this record anyway? Unsaved changes may be lost.",
      )
    )
      return;
    showSrf(target);
  };
  const [reportOpen, setReportOpen] = useState(false);
  const [dashboardReportOpen, setDashboardReportOpen] = useState(false);
  const [transmittalOpen, setTransmittalOpen] = useState(false);
  const { user } = useAuth();
  const { presenting } = usePresentationMode();
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: contract, isLoading } = useGetContract(id as number, {
    query: { enabled: !!id, queryKey: getGetContractQueryKey(id as number) },
  });
  const children = useGetContractChildren(id as number, {
    query: {
      enabled: !!id,
      queryKey: getGetContractChildrenQueryKey(id as number),
    },
  });

  useContractRealtime(id, {
    onUpdate: (row, updatedBy) => {
      if (row["id"] === id) {
        qc.setQueryData(getGetContractQueryKey(id as number), row);
      } else {
        // Merge the one SRF that changed straight into the cached list
        // instead of refetching all of them. Every cell edit anyone makes
        // on this contract lands here, and a full refetch per edit meant a
        // GET could overtake an in-flight PATCH and hand the SRF list a
        // row that predates the save — which is how edits appeared to undo
        // themselves. The broadcast already carries the saved row, so
        // there's nothing to go and ask for. A row we don't know about yet
        // (someone just created it) still needs the fetch.
        let known = false;
        qc.setQueryData(
          getGetContractChildrenQueryKey(id as number),
          (prev: unknown) => {
            if (!Array.isArray(prev)) return prev;
            known = prev.some((r: any) => r?.id === row["id"]);
            if (!known) return prev;
            return prev.map((r: any) =>
              r?.id === row["id"] ? { ...r, ...row } : r,
            );
          },
        );
        if (!known) children.refetch();
      }
      if (updatedBy && updatedBy.id !== user?.id) {
        toast({
          title: "Updated live",
          description: `${updatedBy.firstName} ${updatedBy.lastName} just made a change here.`,
        });
      }
    },
    onChildrenChanged: (updatedBy) => {
      children.refetch();
      if (updatedBy && updatedBy.id !== user?.id) {
        toast({
          title: "SRF list updated",
          description: `${updatedBy.firstName} ${updatedBy.lastName} added or removed an SRF.`,
        });
      }
    },
  });

  const { data: manpower, isLoading: mpLoading } = useGetManpowerByContract(
    id as number,
    {
      query: {
        enabled: !!id && !contract?.parentContractId,
        queryKey: ["manpower", id],
      },
    },
  );
  const { data: sor, isLoading: sorLoading } = useGetSorByContract(
    id as number,
    {
      query: {
        enabled: !!id && !contract?.parentContractId,
        queryKey: ["sor", id],
      },
    },
  );
  const isSupportServices = contract?.sorType === "Support Services SoR";
  const isDirectSor = usesCustomSor(contract?.sorType);
  const { data: supportServicesSor, isLoading: supportServicesSorLoading } =
    useQuery({
      queryKey: ["support-services-sor", id],
      queryFn: async () => {
        const res = await fetch(`/api/contracts/${id}/support-services-sor`);
        if (!res.ok) throw new Error("Failed to load Support Services SoR");
        return res.json();
      },
      enabled: !!id && !contract?.parentContractId && isSupportServices,
    });
  const { data: directSor, isLoading: directSorLoading } = useQuery({
    queryKey: ["direct-sor", id],
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${id}/direct-sor`);
      if (!res.ok) throw new Error("Failed to load Direct SoR");
      return res.json();
    },
    enabled: !!id && !contract?.parentContractId && isDirectSor,
  });

  const rollup = useMemo(() => {
    const rows = (children.data ?? []) as any[];
    const active = rows.filter((r) => srfStatus(r) !== "Cancelled");
    const sum = (fn: (r: any) => number | null | undefined) =>
      active.reduce((s, r) => s + (fn(r) ?? 0), 0);
    const totalPo = sum((r) => r.poValue);
    const totalInvoiced = sum((r) => r.invoiceAmount);
    // Money whose Service Confirmation is still owed. One rule, shared with
    // the dashboard card of the same name — see isAwaitingSc. It used to be
    // the SC date alone, which counted every SRF carrying an invoice figure
    // while the job was still being worked, and overstated this card several
    // times over.
    const pendingSc = active
      .filter(isAwaitingSc)
      .reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);
    // Once the SC date is in, the money is no longer waiting on SC — it's
    // waiting on payment, until it is actually received.
    const pendingPayment = active
      .filter((r) => r.scSubmissionDate && !isPaymentReceived(r))
      .reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);
    // Legacy "Paid" counts as received too, or those rows show as neither
    // received nor settled — see isPaymentReceived.
    const paymentReceived = active
      .filter(isPaymentReceived)
      .reduce((s, r) => s + (r.invoiceAmount ?? 0), 0);
    const totalCost = sum((r) => r.totalCost);
    const profitRevenue = sum((r) => r.supportServicesFinancials ? r.supportServicesFinancials.totalCost + r.supportServicesFinancials.profit : r.invoiceAmount);
    const totalProfit = sum((r) => r.profit);
    const margin = isSupportServices
      ? (profitRevenue > 0 ? totalProfit / profitRevenue : null)
      : (totalInvoiced > 0 ? (totalInvoiced - totalCost) / totalInvoiced : null);
    let ongoing = 0,
      closed = 0,
      cancelled = 0;
    for (const r of rows) {
      const s = srfStatus(r);
      if (s === "Ongoing") ongoing++;
      else if (s === "Closed") closed++;
      else cancelled++;
    }
    return {
      totalPo,
      totalInvoiced,
      pendingSc,
      pendingPayment,
      paymentReceived,
      totalCost,
      margin,
      received: rows.length,
      ongoing,
      closed,
      cancelled,
    };
  }, [children.data, isSupportServices]);

  useEffect(() => {
    if (!isLoading && contract && contract.parentContractId) {
      setLocation(`/contracts/${id}/edit`);
    }
  }, [isLoading, contract, id, setLocation]);

  if (isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-[1900px] mx-auto">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (!contract) {
    return (
      <div className="p-6 max-w-[1900px] mx-auto">
        <div className="text-center py-20">
          <p className="text-muted-foreground">Contract not found.</p>
          <Link
            href="/contracts"
            className="text-primary underline text-sm mt-2 inline-block"
          >
            Back to Contract Record
          </Link>
        </div>
      </div>
    );
  }

  const c = contract;

  return (
    <div className="p-6 space-y-5 max-w-[1900px] mx-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
            <Link
              href="/contracts"
              className="hover:text-foreground flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Contract Record
            </Link>
            <span className="text-muted-foreground/40">/</span>
            <span className="text-foreground font-medium">
              {c.ctrNumber || c.srfReference || c.quotationNo}
            </span>
          </div>
          <h1 className="text-xl font-bold">{c.description || "—"}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <span
              className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${CONTRACT_STATUS_COLORS[contractLifecycleStatus(c, rollup.received > 0 && rollup.ongoing === 0 && rollup.closed > 0)]}`}
            >
              {contractLifecycleStatus(
                c,
                rollup.received > 0 &&
                  rollup.ongoing === 0 &&
                  rollup.closed > 0,
              )}
            </span>
            <Badge variant="outline" className="text-[10px]">
              {c.type || "—"}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {c.section || "—"}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {c.jobType || "—"}
            </Badge>
            {c.paymentStatus && (
              <Badge
                className={`text-[10px] ${
                  c.paymentStatus === "Received Payment"
                    ? "bg-emerald-100 text-emerald-800"
                    : c.paymentStatus === "Sent for Payment"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {c.paymentStatus}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setReportOpen(true)}
          >
            <FileOutput className="w-3.5 h-3.5" />
            Generate Report
          </Button>
          <Link href={`/contracts/${c.id}/edit`}>
            <Button size="sm" variant="outline" className="gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Edit Record
            </Button>
          </Link>
        </div>
      </div>
      <ContractReportDialog
        contract={c}
        srfs={(children.data ?? []) as any[]}
        rollup={rollup}
        open={reportOpen}
        onOpenChange={setReportOpen}
      />

      <Tabs
        // The SRF List group's sub-tabs all light up its one trigger here.
        value={isSrfSubtab(tab) ? "contract-records" : tab}
        onValueChange={changeTab}
      >
        <TabsList className="h-9 flex-wrap gap-y-1">
          {PARENT_TABS.filter((t) =>
            (t.id !== "internal" || !presenting) &&
            (t.id !== "cost-planning" || (isSupportServices && !presenting))
          ).map((t) => {
            const Icon = t.icon;
            return (
              <TabsTrigger
                key={t.id}
                value={t.id}
                className="text-xs gap-1.5 px-3"
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="bg-muted/30 px-4 py-2.5 border-b">
              <h3 className="text-sm font-semibold">Contract Details</h3>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <Detail label="Contract Value" value={MYR(c.acv)} />
              <Detail label="Contract Code" value={c.ctrNumber} />
              <Detail label="Contract Details" value={c.description} />
              <Detail label="CTR Number" value={c.ctrNumber} />
              <Detail label="Client" value={c.client} />
              <Detail label="OPU / Plant" value={c.plant} />
              <Detail
                label="Contract Start Date"
                value={c.contractStartDate ?? c.dateStart}
              />
              <Detail
                label="Contract End Date"
                value={c.contractEndDate ?? c.dateEnd}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard
              label="Total PO Value Received"
              value={MYR(rollup.totalPo)}
              icon={DollarSign}
              tone="primary"
            />
            <MetricCard
              label="Total Invoiced"
              value={MYR(rollup.totalInvoiced)}
              icon={Receipt}
              tone="blue"
            />
            <MetricCard
              label="Total Pending SC"
              value={MYR(rollup.pendingSc)}
              icon={FileClock}
              tone="amber"
            />
            <MetricCard
              label="Total Pending Payment"
              value={MYR(rollup.pendingPayment)}
              icon={Clock}
              tone="blue"
            />
            <MetricCard
              label="Total Payment Received"
              value={MYR(rollup.paymentReceived)}
              icon={Wallet}
              tone="emerald"
            />
            {/* Cost and margin are Lenog's, not the client's — see
                presentation-mode.tsx. Left out rather than blanked: an
                obviously-redacted card is still an invitation to ask. */}
            {!presenting && (
              <>
                <MetricCard
                  label="Total Cost"
                  value={MYR(rollup.totalCost)}
                  icon={Coins}
                  tone="rose"
                />
                <MetricCard
                  label="Overall Profit Margin"
                  value={PCT(rollup.margin)}
                  icon={Percent}
                  tone={(rollup.margin ?? 0) >= 0 ? "emerald" : "rose"}
                />
              </>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <MetricCard
              label="Total SRF Received"
              value={rollup.received}
              icon={Inbox}
              tone="primary"
            />
            <MetricCard
              label="Total SRF Ongoing"
              value={rollup.ongoing}
              icon={Loader}
              tone="amber"
            />
            <MetricCard
              label="Total SRF Closed"
              value={rollup.closed}
              icon={CheckCircle2}
              tone="emerald"
            />
            <MetricCard
              label="Total SRF Cancelled"
              value={rollup.cancelled}
              icon={XCircle}
              tone="rose"
            />
          </div>
        </TabsContent>

        {/* The same commercial dashboard as the main one, pinned to this
            contract — its server filter already scopes to the parent row plus
            every SRF underneath it. It fetches its own aggregates, so it does
            not wait on `children`, and with Internal Analysis promoted to a
            tab of its own there is nothing left here to tab between. */}
        <TabsContent value="analysis" className="mt-4 space-y-3">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setDashboardReportOpen(true)}
            >
              <FileText className="w-3.5 h-3.5" />
              Generate Report
            </Button>
          </div>
          <CommercialDashboard lockedContractId={id as number} embedded />
          <ContractDashboardReport
            contractId={id as number}
            contract={c}
            open={dashboardReportOpen}
            onOpenChange={setDashboardReportOpen}
          />
        </TabsContent>

        <TabsContent value="contract-records" className="mt-4">
          {/* SRF List, SRF Kanban and Transmittal: one group, three views. */}
          <Tabs value={tab} onValueChange={changeTab}>
            <TabsList className="h-8">
              {SRF_SUBTABS.map((t) => {
                const Icon = t.icon;
                return (
                  <TabsTrigger key={t.id} value={t.id} className="text-[11px] gap-1.5 px-2.5">
                    <Icon className="w-3 h-3" />
                    {t.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>

            <TabsContent value="contract-records" className="mt-3">
              <div className="bg-card border rounded-lg overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
                  <h3 className="text-sm font-semibold">
                    SRF Records for {c.ctrNumber || c.srfReference || c.quotationNo}
                    {children.data && (
                      <span className="ml-2 text-xs text-muted-foreground font-normal">
                        ({children.data.length} records)
                      </span>
                    )}
                  </h3>
                  <div className="flex items-center gap-2">
                    {isContractSuperAdmin(user) &&
                      children.data &&
                      children.data.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label="Discard all SRF records"
                          title="Discard all SRF records"
                          className="h-7 w-7 p-0 shrink-0 text-destructive border-destructive/40 hover:bg-destructive/10"
                          onClick={() => setDiscardOpen(true)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-7 text-xs"
                      onClick={() => setTransmittalOpen(true)}
                    >
                      <FileOutput className="w-3.5 h-3.5" />
                      Print Transmittal
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-7 text-xs"
                      onClick={() => setImportOpen(true)}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import
                    </Button>
                    <Button
                      size="sm"
                      className="gap-1.5 h-7 text-xs"
                      onClick={() => openSrf("new")}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New SRF
                    </Button>
                  </div>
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
                    <button
                      type="button"
                      onClick={() => openSrf("new")}
                      className="text-primary underline text-xs mt-2 inline-block"
                    >
                      Add a new SRF record
                    </button>
                  </div>
                ) : (
                  <SrfList
                    records={(children.data ?? []) as SrfChildRecord[]}
                    sorType={c.sorType}
                    onRowClick={(rowId) => openSrf(rowId)}
                    // `sections` is the old text[] column, superseded by
                    // sectionsV2 ({ name, ctrCode }[]) and left unused — reading
                    // it here meant the SRF list never received the contract's
                    // registered sections and silently fell back to deriving
                    // them from whatever the child rows happened to contain.
                    sections={c.sectionsV2?.map((s) => s.name) ?? undefined}
                    onUnsavedChange={setHasUnsavedSrfEdits}
                    onSaved={() => children.refetch()}
                  />
                )}
              </div>
              {id && (
                <SrfImportDialog
                  parentContractId={id}
                  open={importOpen}
                  onOpenChange={setImportOpen}
                  onImported={() => children.refetch()}
                />
              )}
              {id && (
                <DiscardAllSrfsDialog
                  contractId={id}
                  ctrNumber={c.ctrNumber}
                  srfCount={children.data?.length ?? 0}
                  open={discardOpen}
                  onOpenChange={setDiscardOpen}
                  onDiscarded={() => children.refetch()}
                />
              )}
              {id && (
                <SrfTransmittalDialog
                  contractId={id}
                  records={(children.data ?? []) as any[]}
                  open={transmittalOpen}
                  onOpenChange={setTransmittalOpen}
                  // Issuing from the SRF list should land you on the register it
                  // was just added to, not leave you wondering where it went.
                  onIssued={() => setTab("transmittal")}
                />
              )}
            </TabsContent>

            <TabsContent value="srf-board" className="mt-3">
              <div className="bg-card border rounded-lg overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
                  <h3 className="text-sm font-semibold">
                    SRF Kanban for {c.ctrNumber || c.srfReference || c.quotationNo}
                    {children.data && (
                      <span className="ml-2 text-xs text-muted-foreground font-normal">
                        ({children.data.length} records)
                      </span>
                    )}
                  </h3>
                  <Button
                    size="sm"
                    className="gap-1.5 h-7 text-xs"
                    onClick={() => openSrf("new")}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New SRF
                  </Button>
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
                    <button
                      type="button"
                      onClick={() => openSrf("new")}
                      className="text-primary underline text-xs mt-2 inline-block"
                    >
                      Add a new SRF record
                    </button>
                  </div>
                ) : (
                  <div className="p-3">
                    <KanbanBoard
                      records={(children.data ?? []) as SrfRecord[]}
                      showParent={false}
                      onOpenRecord={(rowId) => openSrf(rowId)}
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="transmittal" className="mt-3">
              {id ? (
                <TransmittalTab
                  contractId={id}
                  onNew={() => setTransmittalOpen(true)}
                  onOpenSrf={(srfId) => openSrf(srfId)}
                />
              ) : (
                <div className="bg-card border rounded-lg p-8 text-center text-sm text-muted-foreground">
                  Save this contract before issuing a transmittal.
                </div>
              )}
            </TabsContent>
          </Tabs>
        </TabsContent>

        <TabsContent value="manpower-planner" className="mt-4">
          <div className="bg-card border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
              <h3 className="text-sm font-semibold">
                Manpower Planner for{" "}
                {c.ctrNumber || c.srfReference || c.quotationNo}
                {children.data && (
                  <span className="ml-2 text-xs text-muted-foreground font-normal">
                    ({children.data.length} SRFs)
                  </span>
                )}
              </h3>
              <Button
                size="sm"
                className="gap-1.5 h-7 text-xs"
                onClick={() => openSrf("new")}
              >
                <Plus className="w-3.5 h-3.5" />
                New SRF
              </Button>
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

        <TabsContent value="manpower" className="mt-4">
          <Tabs defaultValue="list" className="w-full">
            <TabsList>
              <TabsTrigger value="list">Manpower List</TabsTrigger>
              <TabsTrigger value="by-section">Manpower by Section</TabsTrigger>
              <TabsTrigger value="tracker">PO/SRF Tracker</TabsTrigger>
            </TabsList>
            <TabsContent value="list" className="mt-3">
              <ManpowerTable
                contractId={id as number}
                data={manpower ?? []}
                isLoading={mpLoading}
                sorData={
                  isSupportServices ? (supportServicesSor ?? []) : (sor ?? [])
                }
                contractOwners={(c.contractOwners ?? [])
                  .map((o: any) => o.name)
                  .filter(Boolean)}
              />
            </TabsContent>
            <TabsContent value="by-section" className="mt-3">
              <ManpowerSectionChart
                data={manpower ?? []}
                isLoading={mpLoading}
              />
            </TabsContent>
            <TabsContent value="tracker" className="mt-3">
              <ManpowerPoSrfTracking
                manpower={manpower ?? []}
                srfs={(children.data ?? []) as any[]}
                contractStartDate={c.contractStartDate}
                contractEndDate={c.contractEndDate}
              />
            </TabsContent>
          </Tabs>
        </TabsContent>

        <TabsContent value="sor" className="mt-4">
          {isSupportServices ? (
            <SupportServicesSorTable
              contractId={id as number}
              data={supportServicesSor ?? []}
              isLoading={supportServicesSorLoading}
            />
          ) : isDirectSor ? (
            <DirectSorTable
              sorType={contract.sorType}
              contractId={id as number}
              data={directSor ?? []}
              isLoading={directSorLoading}
            />
          ) : (
            <SorTable
              contractId={id as number}
              data={sor ?? []}
              isLoading={sorLoading}
            />
          )}
        </TabsContent>

        <TabsContent value="accrual" className="mt-4">
          <AccrualTable
            records={(children.data ?? []) as any[]}
            sorType={c.sorType}
            ctrNumber={c.ctrNumber ?? ""}
          />
        </TabsContent>

        <TabsContent value="utilisation" className="mt-4">
          <ManpowerUtilisationTable contractId={id as number} />
        </TabsContent>

        {/* The inward-facing counterpart to Analysis: what the work cost us
            rather than what the client was billed. Same SRF children, so the
            two always describe the same set of records. Guarded as well as
            hidden — the tab strip drops it while presenting, and this makes
            sure a hash link straight to it cannot get round that. */}
        <TabsContent value="internal" className="mt-4">
          {presenting ? null : children.isLoading ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-72 w-full" />
              ))}
            </div>
          ) : !children.data || children.data.length === 0 ? (
            <div className="bg-card border rounded-lg p-10 text-center text-muted-foreground text-sm">
              <BarChart3 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
              <p>No SRF records to analyze yet.</p>
            </div>
          ) : (
            <ContractInternalAnalysis
              records={children.data as any[]}
              contractId={id as number}
            />
          )}
        </TabsContent>
        {isSupportServices && (
          <TabsContent value="cost-planning" forceMount className="mt-4 data-[state=inactive]:hidden">
            <SupportServicesCostPlanTab key={id} contractId={id as number} manpower={manpower ?? []} manpowerLoading={mpLoading} presenting={presenting} />
          </TabsContent>
        )}
      </Tabs>

      {/* The SRF record itself, over the top of this page. Deliberately a
          plain portalled panel rather than a Dialog: the form is full of its
          own dialogs, selects and popovers, and a second focus trap and
          scroll lock wrapped around all of them fights every one. Mounted
          only while open, so the record's realtime lock is released on close
          exactly as it was when this was a page of its own. */}
      {openSrfRecord != null &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="SRF record"
            className="srf-record-overlay fixed inset-0 z-50 overflow-y-auto bg-background"
          >
            <ContractForm
              key={String(openSrfRecord)}
              embed={{
                recordId: openSrfRecord,
                parentId: id,
                onClose: () => {
                  // Always refetch: the record may have been edited or
                  // deleted, and the table underneath is showing its row.
                  children.refetch();
                  showSrf(null, true);
                },
                // No unsaved-edits prompt here — this is the form moving
                // itself onto a record it just created, not the user
                // leaving the list.
                onOpenRecord: (recordId) => showSrf(recordId, true),
              }}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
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
  label,
  value,
  icon: Icon,
  tone = "primary",
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof METRIC_TONES;
}) {
  const t = METRIC_TONES[tone] ?? METRIC_TONES.primary;
  return (
    <div className="bg-card border rounded-lg p-3.5 flex flex-col gap-2">
      <div
        className={`w-8 h-8 rounded-md flex items-center justify-center ${t.bg}`}
      >
        <Icon className={`w-4 h-4 ${t.icon}`} />
      </div>
      <div>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold leading-tight">
          {label}
        </p>
        <p className="text-lg font-bold mt-1 tabular-nums">{value}</p>
      </div>
    </div>
  );
}

/* ───────── Manpower Table ───────── */
/* ───────── Manpower by Section chart ─────────
   Its own sub-tab beside the Manpower List, so the list opens straight onto
   the table rather than below a chart of arbitrary height. Counts every
   manpower row on the contract, active and inactive, by Reporting Section. */
function ManpowerSectionChart({
  data,
  isLoading,
}: {
  data: any[];
  isLoading: boolean;
}) {
  const sectionCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of data) {
      const key = r.reportingSection || "Unassigned";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [data]);
  const maxSectionCount = Math.max(1, ...sectionCounts.map(([, n]) => n));

  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (sectionCounts.length === 0)
    return (
      <div className="bg-card border rounded-lg p-8 text-center text-sm text-muted-foreground">
        No manpower assigned to this contract yet.
      </div>
    );
  return (
    <div className="bg-card border rounded-lg p-4">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
        Manpower by Section
      </p>
      <div className="space-y-2">
        {sectionCounts.map(([section, count]) => (
          <div key={section} className="flex items-center gap-3">
            <span
              className="text-xs w-32 shrink-0 truncate"
              title={section}
            >
              {section}
            </span>
            <div className="flex-1 h-5 bg-muted/40 rounded-sm overflow-hidden">
              <div
                className="h-full bg-primary/70 flex items-center justify-end px-1.5"
                style={{ width: `${(count / maxSectionCount) * 100}%` }}
              >
                <span className="text-[10px] font-semibold text-primary-foreground tabular-nums">
                  {count}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ManpowerTable({
  contractId,
  data,
  isLoading,
  sorData,
  contractOwners,
}: {
  contractId: number;
  data: any[];
  isLoading: boolean;
  sorData: any[];
  contractOwners: string[];
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { presenting } = usePresentationMode();
  const { user } = useAuth();
  // Only super admins change the roster (it drives costing, claims and
  // payroll); everyone else reads. The server enforces the same.
  const canEdit = isContractSuperAdmin(user);
  const [adding, setAdding] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [showClaimMarkup, setShowClaimMarkup] = useState(false);

  const [search, setSearch] = useState("");
  const [filterAttachedTo, setFilterAttachedTo] = useState("__all__");
  const [filterReportingSection, setFilterReportingSection] =
    useState("__all__");
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);

  const [personalDetailsFor, setPersonalDetailsFor] = useState<{
    id: number;
    name: string;
  } | null>(null);

  const createM = useCreateManpower();
  const updateM = useUpdateManpower();
  const deleteM = useDeleteManpower();

  // Discarding manpower is reversible (the rows are hidden, not deleted), so
  // the toolbar carries a standing undo for as long as a discarded batch
  // exists — the toast's own Undo only lives as long as the toast.
  const { data: discardedInfo } = useQuery({
    queryKey: ["manpower-discarded", contractId],
    queryFn: async () => {
      const r = await fetch(`/api/contracts/${contractId}/manpower/discarded`, {
        credentials: "include",
      });
      if (!r.ok) return { discardedAt: null as string | null, count: 0 };
      return r.json() as Promise<{ discardedAt: string | null; count: number }>;
    },
  });

  const restoreManpower = useMutation({
    mutationFn: async () => {
      const r = await fetch(`/api/contracts/${contractId}/manpower/restore`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ discardedAt: discardedInfo?.discardedAt }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`);
      return body as { restored: number };
    },
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ["manpower", contractId] });
      qc.invalidateQueries({ queryKey: ["manpower-discarded", contractId] });
      toast({
        title: `${b.restored} manpower record${b.restored === 1 ? "" : "s"} restored`,
      });
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not undo the discard",
        description: e instanceof Error ? e.message : undefined,
        variant: "destructive",
      }),
  });

  const emptyRow = {
    name: "",
    nric: "",
    position: "",
    attachedTo: "",
    reportingSection: "",
    contractOwner: "",
    contractStartDate: "",
    contractEndDate: "",
    contractItem: "",
    contractItemRate: "",
    claimMarkup: "",
    salary: "",
    basicCosting: "",
    status: "Active",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);

  const sorItems = sorData.map((s: any) => ({
    label: s.itemDescription,
    value: String(s.itemDescription),
    rate:
      s.monthlyRate ??
      s.dailyNormal ??
      s.hourlyNormal ??
      s.basicSalaryRate ??
      null,
  }));

  function formatDuration(start: string, end: string): string {
    if (!start || !end) return "—";
    const s = new Date(start);
    const e = new Date(end);
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return "—";
    let months =
      (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
    let days = e.getDate() - s.getDate();
    if (days < 0) {
      months -= 1;
      const daysInPrevMonth = new Date(
        e.getFullYear(),
        e.getMonth(),
        0,
      ).getDate();
      days += daysInPrevMonth;
    }
    const parts: string[] = [];
    if (months > 0) parts.push(`${months} month${months === 1 ? "" : "s"}`);
    if (days > 0 || parts.length === 0)
      parts.push(`${days} day${days === 1 ? "" : "s"}`);
    return parts.join(" ");
  }

  function claimRateOf(
    itemRate: number | null,
    markup: number | null,
  ): number | null {
    if (itemRate == null && markup == null) return null;
    return (itemRate ?? 0) + (markup ?? 0);
  }
  function totalCostOf(
    salary: number | null,
    basicCosting: number | null,
  ): number | null {
    if (salary == null || basicCosting == null) return null;
    return salary * (basicCosting + 1);
  }

  function buildBody(f: Record<string, string>) {
    const salaryNum = f.salary ? Number(f.salary) : null;
    const basicCostingNum = f.basicCosting ? Number(f.basicCosting) : null;
    const itemRateNum = f.contractItemRate ? Number(f.contractItemRate) : null;
    const claimMarkupNum = f.claimMarkup ? Number(f.claimMarkup) : null;
    const totalCost = totalCostOf(salaryNum, basicCostingNum);
    const claimRate = claimRateOf(itemRateNum, claimMarkupNum);
    const totalProfit =
      claimRate != null && totalCost != null ? claimRate - totalCost : null;
    return {
      name: f.name || null,
      nric: f.nric || null,
      position: f.position,
      attachedTo: f.attachedTo || null,
      reportingSection: f.reportingSection || null,
      contractOwner: f.contractOwner || null,
      contractStartDate: f.contractStartDate || null,
      contractEndDate: f.contractEndDate || null,
      contractItem: f.contractItem || null,
      contractItemRate: itemRateNum,
      claimMarkup: claimMarkupNum,
      salary: salaryNum,
      basicCosting: basicCostingNum,
      profitMargin: totalProfit,
      status: f.status || "Active",
    };
  }

  const handleAdd = async () => {
    if (!form.position.trim()) {
      toast({ title: "Position is required", variant: "destructive" });
      return;
    }
    try {
      await createM.mutateAsync({
        id: contractId,
        data: buildBody(form) as any,
      });
      qc.invalidateQueries({ queryKey: ["manpower", contractId] });
      setForm(emptyRow);
      setAdding(false);
      toast({ title: "Manpower added" });
    } catch {
      toast({ title: "Failed to add manpower", variant: "destructive" });
    }
  };

  const toForm = (row: any): Record<string, string> => ({
      name: row.name || "",
      nric: row.nric || "",
      position: row.position || "",
      attachedTo: row.attachedTo || "",
      reportingSection: row.reportingSection || "",
      contractOwner: row.contractOwner || "",
      contractStartDate: row.contractStartDate || "",
      contractEndDate: row.contractEndDate || "",
      contractItem: row.contractItem || "",
      contractItemRate:
        row.contractItemRate != null ? String(row.contractItemRate) : "",
      claimMarkup: row.claimMarkup != null ? String(row.claimMarkup) : "",
      salary: row.salary != null ? String(row.salary) : "",
      basicCosting: row.basicCosting != null ? String(row.basicCosting) : "",
      status: row.status || "Active",
  });

  const manpowerFieldLabels: Record<string, string> = {
    name: "Name",
    nric: "NRIC",
    position: "Position",
    attachedTo: "Attached To",
    reportingSection: "Reporting Section",
    contractOwner: "Contract Owner",
    contractStartDate: "Contract Start",
    contractEndDate: "Contract End",
    contractItem: "Contract Item",
    contractItemRate: "Contract Item Rate (RM)",
    claimMarkup: "Claim Markup (RM)",
    salary: "Basic Salary (RM)",
    basicCosting: "Cost Mark Up",
    status: "Status",
  };

  async function saveManpower(
    id: number,
    draft: Record<string, string>,
  ): Promise<unknown> {
    // Validate all changed periods before the first row is sent, so a bad
    // range cannot leave earlier rows in the same edit partially saved.
    for (const change of bulk.changes) {
      if (!change.fields.some((field) =>
        field.label === manpowerFieldLabels.contractStartDate ||
        field.label === manpowerFieldLabels.contractEndDate,
      )) continue;
      const row = data.find((item) => item.id === change.id);
      if (!row) {
        throw new Error("The manpower record is no longer available. Refresh and try again.");
      }
      const form = bulk.formFor(row);
      const error = manpowerContractPeriodError(
        form.contractStartDate,
        form.contractEndDate,
      );
      if (error) throw new Error(`${row.name || row.position}: ${error}`);
    }
    const row = data.find((item) => item.id === id);
    if (!row) {
      throw new Error("The manpower record is no longer available. Refresh and try again.");
    }
    const body = buildBody(draft);
    const change = bulk.changes.find((item) => item.id === id);
    const keys = Object.keys(manpowerFieldLabels).filter((key) =>
      change?.fields.some((field) => field.label === manpowerFieldLabels[key]),
    );
    // Date-only edits must not rewrite salary, markup, status or other fields.
    const patch: Record<string, unknown> = Object.fromEntries(
      keys.map((key) => [key, body[key as keyof typeof body]]),
    );
    if (keys.some((key) =>
      ["salary", "basicCosting", "contractItemRate", "claimMarkup"].includes(key),
    )) {
      patch.profitMargin = body.profitMargin;
    }
    return updateM.mutateAsync({ id, data: patch as any });
  }

  const bulk = useBulkEdit({
    rows: data,
    toForm,
    save: saveManpower,
    rowLabel: (r) => r.name || r.position || "",
    fieldLabels: manpowerFieldLabels,
  });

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

  function ContractItemSelect({
    value,
    onChange,
    grid,
  }: {
    value: string;
    /** Borderless, for a cell of the edit-mode grid. */
    grid?: boolean;
    onChange: (v: string, rate: number | null) => void;
  }) {
    return (
      <Select
        value={value}
        onValueChange={(v) => {
          const found = sorItems.find((s: any) => s.value === v);
          onChange(v, found?.rate ?? null);
        }}
      >
        <SelectTrigger
          className={grid ? "h-auto py-1.5 text-xs px-2 border-0 rounded-none shadow-none bg-transparent hover:bg-muted/40 focus:ring-0 focus:ring-offset-0 focus:bg-yellow-50 dark:focus:bg-yellow-400/20" : "h-7 text-xs px-2"}
        >
          <SelectValue placeholder="Select…" />
        </SelectTrigger>
        <SelectContent>
          {sorItems.map((s: any) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  function ContractOwnerSelect({
    value,
    onChange,
    grid,
  }: {
    value: string;
    /** Borderless, for a cell of the edit-mode grid. */
    grid?: boolean;
    onChange: (v: string) => void;
  }) {
    return (
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          className={grid ? "h-auto py-1.5 text-xs px-2 border-0 rounded-none shadow-none bg-transparent hover:bg-muted/40 focus:ring-0 focus:ring-offset-0 focus:bg-yellow-50 dark:focus:bg-yellow-400/20" : "h-7 text-xs px-2"}
        >
          <SelectValue placeholder="Select…" />
        </SelectTrigger>
        <SelectContent>
          {contractOwners.length === 0 && (
            <SelectItem value="__none__" disabled>
              No contract owners registered
            </SelectItem>
          )}
          {contractOwners.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  function StatusSelect({
    value,
    onChange,
    grid,
  }: {
    value: string;
    /** Borderless, for a cell of the edit-mode grid. */
    grid?: boolean;
    onChange: (v: string) => void;
  }) {
    return (
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          className={grid ? "h-auto py-1.5 text-xs px-2 border-0 rounded-none shadow-none bg-transparent hover:bg-muted/40 focus:ring-0 focus:ring-offset-0 focus:bg-yellow-50 dark:focus:bg-yellow-400/20" : "h-7 text-xs px-2"}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Active">Active</SelectItem>
          <SelectItem value="Inactive">Inactive</SelectItem>
        </SelectContent>
      </Select>
    );
  }

  const computedRows = useMemo(() => {
    return data.map((row: any) => {
      const claimRate = claimRateOf(row.contractItemRate, row.claimMarkup);
      const totalCost = totalCostOf(row.salary, row.basicCosting);
      const totalProfit =
        claimRate != null && totalCost != null ? claimRate - totalCost : null;
      return {
        ...row,
        _claimRate: claimRate,
        _totalCost: totalCost,
        _totalProfit: totalProfit,
      };
    });
  }, [data]);



  const attachedToOptions = useMemo(
    () =>
      Array.from(
        new Set(data.map((r) => r.attachedTo).filter(Boolean)),
      ) as string[],
    [data],
  );
  const reportingSectionOptions = useMemo(
    () =>
      Array.from(
        new Set(data.map((r) => r.reportingSection).filter(Boolean)),
      ) as string[],
    [data],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedRows.filter((r) => {
      if (filterAttachedTo !== "__all__" && r.attachedTo !== filterAttachedTo)
        return false;
      if (
        filterReportingSection !== "__all__" &&
        r.reportingSection !== filterReportingSection
      )
        return false;
      if (q) {
        const hay = [
          r.name,
          r.nric,
          r.position,
          r.attachedTo,
          r.reportingSection,
          r.contractOwner,
          r.contractItem,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [computedRows, search, filterAttachedTo, filterReportingSection]);

  const ALL_COLUMNS: { key: string; label: string }[] = [
    { key: "name", label: "Name" },
    { key: "position", label: "Position" },
    { key: "nric", label: "NRIC" },
    { key: "age", label: "Age" },
    { key: "attachedTo", label: "Attached To" },
    { key: "reportingSection", label: "Reporting Section" },
    { key: "contractOwner", label: "Contract Owner" },
    { key: "contractStartDate", label: "Contract Start" },
    { key: "contractEndDate", label: "Contract End" },
    { key: "duration", label: "Duration" },
    { key: "contractItem", label: "Contract Position" },
    { key: "claimMarkup", label: "Claim Markup" },
    { key: "claimRate", label: "Claim Rate" },
    { key: "salary", label: "Basic Salary" },
    { key: "basicCosting", label: "Cost Mark Up" },
    { key: "totalCost", label: "Total Cost" },
    { key: "totalProfit", label: "Total Profit" },
    { key: "status", label: "Status" },
  ];
  // The cost side of the roster: what a person costs, the mark-up on them
  // and the profit that leaves. Hidden with everything else while
  // presenting to a client.
  const CONFIDENTIAL_COLUMNS = [
    "salary",
    "basicCosting",
    "claimMarkup",
    "totalCost",
    "totalProfit",
  ];
  const isColVisible = (key: string) =>
    !hiddenColumns.has(key) &&
    (key !== "claimMarkup" || showClaimMarkup) &&
    !(presenting && CONFIDENTIAL_COLUMNS.includes(key));

  return (
    <div className="space-y-4">
      <div className="bg-card border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30 flex-wrap gap-2">
          <h3 className="text-sm font-semibold">Active Manpower List</h3>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search manpower…"
                className="pl-7 h-7 text-xs w-44"
              />
            </div>
            <Select
              value={filterAttachedTo}
              onValueChange={setFilterAttachedTo}
            >
              <SelectTrigger className="h-7 text-xs w-36">
                <SelectValue placeholder="Attached To" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Attached To</SelectItem>
                {attachedToOptions.map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filterReportingSection}
              onValueChange={setFilterReportingSection}
            >
              <SelectTrigger className="h-7 text-xs w-40">
                <SelectValue placeholder="Reporting Section" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Sections</SelectItem>
                {reportingSectionOptions.map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative">
              <button
                onClick={() => setColumnsMenuOpen((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted transition-colors"
              >
                <Columns3 className="w-3.5 h-3.5" /> Columns
                {hiddenColumns.size > 0
                  ? ` (${hiddenColumns.size} hidden)`
                  : ""}
              </button>
              {columnsMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setColumnsMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-1 z-40 bg-card border border-border rounded-lg shadow-lg p-2 w-52 max-h-80 overflow-y-auto">
                    <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-border">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Show/Hide Columns
                      </span>
                      {hiddenColumns.size > 0 && (
                        <button
                          onClick={() => setHiddenColumns(new Set())}
                          className="text-[10px] text-primary hover:underline"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    {ALL_COLUMNS.map((c) => (
                      <label
                        key={c.key}
                        className="flex items-center gap-2 px-1 py-1 text-xs rounded hover:bg-muted/50 cursor-pointer"
                      >
                        <Checkbox
                          checked={!hiddenColumns.has(c.key)}
                          onCheckedChange={(checked) => {
                            setHiddenColumns((prev) => {
                              const next = new Set(prev);
                              if (checked) next.delete(c.key);
                              else next.add(c.key);
                              return next;
                            });
                          }}
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
            <button
              onClick={() => setShowClaimMarkup((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] border border-border rounded-md px-2 py-1.5 text-muted-foreground hover:bg-muted transition-colors"
            >
              {showClaimMarkup ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}{" "}
              Claim Markup
            </button>
            {canEdit && data.length > 0 && (
              <BulkEditControls
                bulk={bulk}
                disabled={adding}
                onSaved={() =>
                  qc.invalidateQueries({ queryKey: ["manpower", contractId] })
                }
              />
            )}
            {canEdit && !bulk.editing && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs"
              onClick={() => setImportOpen(true)}
            >
              <Upload className="w-3.5 h-3.5" /> Import
            </Button>
            )}
            {canEdit && !bulk.editing && data.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 h-7 text-xs text-destructive border-destructive/40 hover:bg-destructive/10"
                onClick={() => setDiscardOpen(true)}
              >
                <Trash2 className="w-3.5 h-3.5" /> Discard All
              </Button>
            )}
            {/* The toast's Undo disappears with the toast; this keeps the
                last discard recoverable for as long as it stays discarded. */}
            {canEdit && !bulk.editing && (discardedInfo?.count ?? 0) > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 h-7 text-xs border-amber-500/50 text-amber-700 hover:bg-amber-500/10 dark:text-amber-400"
                disabled={restoreManpower.isPending}
                onClick={() => restoreManpower.mutate()}
                title="Put the last discarded batch back on the list"
              >
                {restoreManpower.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Undo2 className="w-3.5 h-3.5" />
                )}
                Undo discard ({discardedInfo!.count})
              </Button>
            )}
            {canEdit && !bulk.editing && !adding && (
              <Button
                size="sm"
                className="gap-1.5 h-7 text-xs"
                onClick={() => setAdding(true)}
              >
                <Plus className="w-3.5 h-3.5" /> Add Manpower
              </Button>
            )}
          </div>
        </div>
        <ManpowerImportDialog
          contractId={contractId}
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={() =>
            qc.invalidateQueries({ queryKey: ["manpower", contractId] })
          }
        />
        <DiscardAllDialog
          endpoint={`/api/contracts/${contractId}/manpower`}
          restoreEndpoint={`/api/contracts/${contractId}/manpower/restore`}
          itemLabel="manpower record"
          count={data.length}
          confirmWord="DELETE"
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          onDiscarded={() => {
            qc.invalidateQueries({ queryKey: ["manpower", contractId] });
            qc.invalidateQueries({ queryKey: ["manpower-discarded", contractId] });
          }}
        />
        {personalDetailsFor && (
          <ManpowerPersonalDetailsDialog
            manpowerId={personalDetailsFor.id}
            manpowerName={personalDetailsFor.name}
            open={!!personalDetailsFor}
            onOpenChange={(v) => {
              if (!v) setPersonalDetailsFor(null);
            }}
          />
        )}

        {adding && (
          <div className="p-3 border-b bg-amber-50/50">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <div className="space-y-0.5">
                <Label className="text-[10px]">Name</Label>
                {formInput("name", "Worker's name", form, setForm)}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Position *</Label>
                {formInput(
                  "position",
                  "e.g. Electrical Technician",
                  form,
                  setForm,
                )}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Attached To</Label>
                {formInput("attachedTo", "Project / site", form, setForm)}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Reporting Section</Label>
                {formInput("reportingSection", "Section", form, setForm)}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Contract Owner</Label>
                <ContractOwnerSelect
                  value={form.contractOwner}
                  onChange={(v) => setForm((p) => ({ ...p, contractOwner: v }))}
                />
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Contract Start Date</Label>
                {formInput("contractStartDate", "", form, setForm, "date")}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Contract End Date</Label>
                {formInput("contractEndDate", "", form, setForm, "date")}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Contract Position (SoR)</Label>
                <ContractItemSelect
                  value={form.contractItem}
                  onChange={(v, rate) =>
                    setForm((p) => ({
                      ...p,
                      contractItem: v,
                      contractItemRate:
                        rate != null ? String(rate) : p.contractItemRate,
                    }))
                  }
                />
              </div>
              {showClaimMarkup && (
                <div className="space-y-0.5">
                  <Label className="text-[10px]">Claim Markup (RM)</Label>
                  {formInput("claimMarkup", "0.00", form, setForm, "number")}
                </div>
              )}
              <div className="space-y-0.5">
                <Label className="text-[10px]">
                  NRIC{" "}
                  <span className="text-muted-foreground">
                    ({ageFromNric(form.nric) ?? "—"} yrs)
                  </span>
                </Label>
                {formInput("nric", "e.g. 900101-14-5678", form, setForm)}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Basic Salary (RM)</Label>
                {formInput("salary", "0.00", form, setForm, "number")}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">
                  Cost Mark Up (e.g. 0.10 = 10%)
                </Label>
                {formInput("basicCosting", "0.10", form, setForm, "number")}
              </div>
              <div className="space-y-0.5">
                <Label className="text-[10px]">Status</Label>
                <StatusSelect
                  value={form.status}
                  onChange={(v) => setForm((p) => ({ ...p, status: v }))}
                />
              </div>
              <div className="flex items-end gap-1">
                <Button size="sm" className="h-7 text-xs" onClick={handleAdd}>
                  <Check className="w-3.5 h-3.5" /> Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => {
                    setAdding(false);
                    setForm(emptyRow);
                  }}
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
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
            {canEdit && !adding && (
              <Button
                size="sm"
                variant="ghost"
                className="text-primary underline text-xs mt-2"
                onClick={() => setAdding(true)}
              >
                Add a manpower record
              </Button>
            )}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            No manpower matches your search/filters.
          </div>
        ) : (
          <div className="overflow-auto" style={{ maxHeight: "420px" }}>
            <table
              className={`w-full text-xs whitespace-nowrap ${bulk.editing ? EDIT_GRID : ""}`}
            >
              <thead className="sticky top-0 z-10 bg-muted">
                <tr className="border-b border-border bg-muted/90">
                  {(isColVisible("name") || isColVisible("position")) && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      Name &amp; Position
                    </th>
                  )}
                  {(isColVisible("nric") || isColVisible("age")) && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      NRIC / Age
                    </th>
                  )}
                  {(isColVisible("attachedTo") ||
                    isColVisible("reportingSection") ||
                    isColVisible("contractOwner")) && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      Attached To / Section / Owner
                    </th>
                  )}
                  {(isColVisible("contractStartDate") ||
                    isColVisible("contractEndDate") ||
                    isColVisible("duration")) && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      Contract Period
                    </th>
                  )}
                  {isColVisible("contractItem") && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      Contract Position
                    </th>
                  )}
                  {isColVisible("claimMarkup") && (
                    <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">
                      Claim Markup
                    </th>
                  )}
                  {(isColVisible("salary") || isColVisible("totalCost")) && (
                    <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">
                      Salary &amp; Total Cost
                    </th>
                  )}
                  {isColVisible("basicCosting") && (
                    <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">
                      Cost Mark Up
                    </th>
                  )}
                  {(isColVisible("claimRate") ||
                    isColVisible("totalProfit")) && (
                    <th className="text-right px-3 py-2.5 font-semibold text-muted-foreground">
                      Claim Rate &amp; Profit
                    </th>
                  )}
                  {isColVisible("status") && (
                    <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground">
                      Status
                    </th>
                  )}
                  <th className="px-3 py-2.5 w-16"></th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row: any, idx: number) => {
                  // In edit mode every row's inputs bind to its own draft.
                  const isEditing = bulk.editing;
                  const editForm = bulk.formFor(row);
                  const setEditForm = bulk.setterFor(row);
                  const f = isEditing ? editForm : null;
                  const fromHrms = row.hrmsLink === "linked";
                  const totalCost = isEditing
                    ? totalCostOf(
                        f!.salary ? Number(f!.salary) : null,
                        f!.basicCosting ? Number(f!.basicCosting) : null,
                      )
                    : row._totalCost;
                  const claimRate = isEditing
                    ? claimRateOf(
                        f!.contractItemRate
                          ? Number(f!.contractItemRate)
                          : null,
                        f!.claimMarkup ? Number(f!.claimMarkup) : null,
                      )
                    : row._claimRate;
                  const totalProfit =
                    claimRate != null && totalCost != null
                      ? claimRate - totalCost
                      : null;
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-border last:border-0 hover:bg-muted/30 transition-colors ${idx % 2 === 1 ? "bg-muted/25" : ""}`}
                    >
                      {isEditing ? (
                        <>
                          {(isColVisible("name") ||
                            isColVisible("position")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("name") && (
                                <div>
                                  {gridInput(
                                    "name",
                                    "Name",
                                    editForm,
                                    setEditForm,
                                  )}
                                </div>
                              )}
                              {isColVisible("position") && (
                                <div>
                                  {fromHrms
                                    ? hrmsLockedCell(editForm.position)
                                    : gridInput(
                                        "position",
                                        "Position",
                                        editForm,
                                        setEditForm,
                                      )}
                                </div>
                              )}
                            </td>
                          )}
                          {(isColVisible("nric") || isColVisible("age")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("nric") && (
                                <div>
                                  {gridInput(
                                    "nric",
                                    "NRIC",
                                    editForm,
                                    setEditForm,
                                  )}
                                </div>
                              )}
                              {isColVisible("age") && (
                                <div
                                  className="px-2 py-1.5 text-muted-foreground text-[11px]"
                                  title="Read from the first six digits of the NRIC"
                                >
                                  {ageFromNric(editForm.nric) ?? "—"} yrs
                                </div>
                              )}
                            </td>
                          )}
                          {(isColVisible("attachedTo") ||
                            isColVisible("reportingSection") ||
                            isColVisible("contractOwner")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("attachedTo") && (
                                <div>
                                  {fromHrms
                                    ? hrmsLockedCell(editForm.attachedTo)
                                    : gridInput(
                                        "attachedTo",
                                        "Attached To",
                                        editForm,
                                        setEditForm,
                                      )}
                                </div>
                              )}
                              {isColVisible("reportingSection") && (
                                <div>
                                  {gridInput(
                                    "reportingSection",
                                    "Reporting Section",
                                    editForm,
                                    setEditForm,
                                  )}
                                </div>
                              )}
                              {isColVisible("contractOwner") && (
                                <div>
                                  {fromHrms ? (
                                    hrmsLockedCell(editForm.contractOwner)
                                  ) : (
                                    <ContractOwnerSelect
                                      grid
                                      value={editForm.contractOwner}
                                      onChange={(v) =>
                                        setEditForm((p) => ({
                                          ...p,
                                          contractOwner: v,
                                        }))
                                      }
                                    />
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                          {(isColVisible("contractStartDate") ||
                            isColVisible("contractEndDate") ||
                            isColVisible("duration")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("contractStartDate") && (
                                <div>
                                  <label className="block">
                                    <span className="sr-only">
                                      Contract Start Date for {row.name || row.position}
                                    </span>
                                    {/* Placement dates are ODOS-owned even when the worker is linked to HRMS. */}
                                    {gridInput(
                                      "contractStartDate",
                                      "Start",
                                      editForm,
                                      setEditForm,
                                      "date",
                                    )}
                                  </label>
                                </div>
                              )}
                              {isColVisible("contractEndDate") && (
                                <div>
                                  <label className="block">
                                    <span className="sr-only">
                                      Contract End Date for {row.name || row.position}
                                    </span>
                                    {gridInput(
                                      "contractEndDate",
                                      "End",
                                      editForm,
                                      setEditForm,
                                      "date",
                                    )}
                                  </label>
                                </div>
                              )}
                              {isColVisible("duration") && (
                                <div className="px-2 py-1.5 text-muted-foreground">
                                  {formatDuration(
                                    editForm.contractStartDate,
                                    editForm.contractEndDate,
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("contractItem") && (
                            <td className="p-0 align-top">
                              <ContractItemSelect
                                grid
                                value={editForm.contractItem}
                                onChange={(v, rate) =>
                                  setEditForm((p) => ({
                                    ...p,
                                    contractItem: v,
                                    contractItemRate:
                                      rate != null
                                        ? String(rate)
                                        : p.contractItemRate,
                                  }))
                                }
                              />
                            </td>
                          )}
                          {isColVisible("claimMarkup") && (
                            <td className="p-0 align-top">
                              {gridInput(
                                "claimMarkup",
                                "0.00",
                                editForm,
                                setEditForm,
                                "number",
                                RM,
                              )}
                            </td>
                          )}
                          {(isColVisible("salary") ||
                            isColVisible("totalCost")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("salary") && (
                                <div>
                                  {gridInput(
                                    "salary",
                                    "0.00",
                                    editForm,
                                    setEditForm,
                                    "number",
                                    RM,
                                  )}
                                </div>
                              )}
                              {isColVisible("totalCost") && (
                                <div className="px-2 py-1.5 text-right text-muted-foreground tabular-nums">
                                  {MYR(totalCost)}
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("basicCosting") && (
                            <td className="p-0 align-top">
                              {gridInput(
                                "basicCosting",
                                "0.10",
                                editForm,
                                setEditForm,
                                "number",
                                // Typed as a fraction (0.10), shown as a
                                // percentage everywhere else — so the unit
                                // is the live conversion, not a bare "%"
                                // that would invite typing 10.
                                {
                                  suffix:
                                    editForm.basicCosting !== "" &&
                                    !isNaN(Number(editForm.basicCosting))
                                      ? `= ${PCT(Number(editForm.basicCosting))}`
                                      : "= %",
                                },
                              )}
                            </td>
                          )}
                          {(isColVisible("claimRate") ||
                            isColVisible("totalProfit")) && (
                            <td className="p-0 align-top divide-y divide-dashed divide-border/60">
                              {isColVisible("claimRate") && (
                                <div className="px-2 py-1.5 text-right text-muted-foreground tabular-nums">
                                  {MYR(claimRate)}
                                </div>
                              )}
                              {isColVisible("totalProfit") && (
                                <div
                                  className={`px-2 py-1.5 text-right tabular-nums ${totalProfit != null ? (totalProfit >= 0 ? "text-emerald-600" : "text-red-500") : "text-muted-foreground"}`}
                                >
                                  {MYR(totalProfit)}
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("status") && (
                            <td className="p-0 align-top">
                              <StatusSelect
                                grid
                                value={editForm.status}
                                onChange={(v) =>
                                  setEditForm((p) => ({ ...p, status: v }))
                                }
                              />
                            </td>
                          )}
                          <td className="p-0 align-top"></td>
                        </>
                      ) : (
                        <>
                          {(isColVisible("name") ||
                            isColVisible("position")) && (
                            <td className="px-3 py-2">
                              {isColVisible("name") && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPersonalDetailsFor({
                                      id: row.id,
                                      name: row.name || row.position,
                                    })
                                  }
                                  className="text-primary hover:underline text-left font-medium block"
                                  title="View / edit personal details"
                                >
                                  {row.name || "—"}
                                </button>
                              )}
                              {row.hrmsLink && (
                                <span
                                  className={`mr-1 inline-block rounded px-1 text-[10px] font-medium ${row.hrmsLink === "linked" ? "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200" : "bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-200"}`}
                                  title={
                                    row.hrmsLink === "linked"
                                      ? "Linked to HRMS's External Manpower Database: position, attached to, contract owner, contract dates, phone and remark come from HRMS"
                                      : "Deleted in HRMS, so this worker was set to Inactive and no longer follows HRMS"
                                  }
                                >
                                  {row.hrmsLink === "linked" ? "HRMS" : "Removed in HRMS"}
                                </span>
                              )}
                              {isColVisible("position") && (
                                <span className="text-muted-foreground text-[11px]">
                                  ({row.position})
                                </span>
                              )}
                            </td>
                          )}
                          {(isColVisible("nric") || isColVisible("age")) && (
                            <td className="px-3 py-2 space-y-0.5">
                              {isColVisible("nric") && (
                                <div className="tabular-nums">
                                  {row.nric || "—"}
                                </div>
                              )}
                              {isColVisible("age") && (
                                <div
                                  className="text-muted-foreground text-[11px]"
                                  title="Calculated from the NRIC — drives the EPF and SOCSO rates on Support Services claims"
                                >
                                  {ageFromNric(row.nric) ?? row.age ?? "—"} yrs
                                </div>
                              )}
                            </td>
                          )}
                          {(isColVisible("attachedTo") ||
                            isColVisible("reportingSection") ||
                            isColVisible("contractOwner")) && (
                            <td className="px-3 py-2 space-y-0.5">
                              {isColVisible("attachedTo") && (
                                <div>{row.attachedTo || "—"}</div>
                              )}
                              {isColVisible("reportingSection") && (
                                <div className="text-muted-foreground text-[11px]">
                                  ({row.reportingSection || "—"})
                                </div>
                              )}
                              {isColVisible("contractOwner") && (
                                <div className="text-muted-foreground text-[11px]">
                                  ({row.contractOwner || "—"})
                                </div>
                              )}
                            </td>
                          )}
                          {(isColVisible("contractStartDate") ||
                            isColVisible("contractEndDate") ||
                            isColVisible("duration")) && (
                            <td className="px-3 py-2 space-y-0.5">
                              {isColVisible("contractStartDate") && (
                                <div>{row.contractStartDate || "—"}</div>
                              )}
                              {isColVisible("contractEndDate") && (
                                <div className="text-muted-foreground text-[11px]">
                                  ({row.contractEndDate || "—"})
                                </div>
                              )}
                              {isColVisible("duration") && (
                                <div className="text-muted-foreground text-[11px]">
                                  {formatDuration(
                                    row.contractStartDate,
                                    row.contractEndDate,
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("contractItem") && (
                            <td className="px-3 py-2">
                              {row.contractItem || "—"}
                            </td>
                          )}
                          {isColVisible("claimMarkup") && (
                            <td className="px-3 py-2 text-right tabular-nums">
                              {MYR(row.claimMarkup)}
                            </td>
                          )}
                          {(isColVisible("salary") ||
                            isColVisible("totalCost")) && (
                            <td className="px-3 py-2 text-right space-y-0.5">
                              {isColVisible("salary") && (
                                <div className="tabular-nums">
                                  {MYR(row.salary)}
                                </div>
                              )}
                              {isColVisible("totalCost") && (
                                <div className="text-muted-foreground text-[11px] tabular-nums">
                                  ({MYR(totalCost)})
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("basicCosting") && (
                            <td className="px-3 py-2 text-right tabular-nums">
                              {row.basicCosting != null
                                ? PCT(row.basicCosting)
                                : "—"}
                            </td>
                          )}
                          {(isColVisible("claimRate") ||
                            isColVisible("totalProfit")) && (
                            <td className="px-3 py-2 text-right space-y-0.5">
                              {isColVisible("claimRate") && (
                                <div className="tabular-nums">
                                  {MYR(claimRate)}
                                </div>
                              )}
                              {isColVisible("totalProfit") && (
                                <div
                                  className={`text-[11px] tabular-nums ${totalProfit != null ? (totalProfit >= 0 ? "text-emerald-600" : "text-red-500") : "text-muted-foreground"}`}
                                >
                                  ({MYR(totalProfit)})
                                </div>
                              )}
                            </td>
                          )}
                          {isColVisible("status") && (
                            <td className="px-3 py-2">
                              <span
                                className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full ${row.status === "Inactive" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}
                              >
                                {row.status || "Active"}
                              </span>
                            </td>
                          )}
                          <td className="px-3 py-2">
                            {canEdit && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 w-6 p-0"
                                onClick={() => handleDelete(row.id)}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-red-500" />
                              </Button>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────── Schedule of Rate Table ───────── */
function SorTable({
  contractId,
  data,
  isLoading,
}: {
  contractId: number;
  data: any[];
  isLoading: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  // Rates feed quotations, MCS claims and manpower costing, so only super
  // admins change them; everyone else reads. The server enforces the same.
  const canEdit = isContractSuperAdmin(user);
  const [adding, setAdding] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [search, setSearch] = useState("");

  const createS = useCreateSor();
  const updateS = useUpdateSor();
  const deleteS = useDeleteSor();

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data;
    return data.filter((r: any) =>
      (r.itemDescription || "").toLowerCase().includes(q),
    );
  }, [data, search]);

  const emptyRow = {
    itemDescription: "",
    hourlyNormal: "",
    hourlyNormalCode: "",
    dailyNormal: "",
    dailyNormalCode: "",
    monthlyRate: "",
    monthlyRateCode: "",
    otHourlyNormal: "",
    otHourlyNormalCode: "",
    otHourlySunday: "",
    otHourlySundayCode: "",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);

  const handleAdd = async () => {
    if (!form.itemDescription.trim()) {
      toast({ title: "Item Description is required", variant: "destructive" });
      return;
    }
    try {
      const body: any = {
        itemDescription: form.itemDescription,
        hourlyNormal: form.hourlyNormal ? Number(form.hourlyNormal) : null,
        hourlyNormalCode: form.hourlyNormalCode || null,
        dailyNormal: form.dailyNormal ? Number(form.dailyNormal) : null,
        dailyNormalCode: form.dailyNormalCode || null,
        monthlyRate: form.monthlyRate ? Number(form.monthlyRate) : null,
        monthlyRateCode: form.monthlyRateCode || null,
        otHourlyNormal: form.otHourlyNormal
          ? Number(form.otHourlyNormal)
          : null,
        otHourlyNormalCode: form.otHourlyNormalCode || null,
        otHourlySunday: form.otHourlySunday
          ? Number(form.otHourlySunday)
          : null,
        otHourlySundayCode: form.otHourlySundayCode || null,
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

  const toForm = (row: any): Record<string, string> => ({
      itemDescription: row.itemDescription || "",
      hourlyNormal: row.hourlyNormal != null ? String(row.hourlyNormal) : "",
      hourlyNormalCode: row.hourlyNormalCode || "",
      dailyNormal: row.dailyNormal != null ? String(row.dailyNormal) : "",
      dailyNormalCode: row.dailyNormalCode || "",
      monthlyRate: row.monthlyRate != null ? String(row.monthlyRate) : "",
      monthlyRateCode: row.monthlyRateCode || "",
      otHourlyNormal:
        row.otHourlyNormal != null ? String(row.otHourlyNormal) : "",
      otHourlyNormalCode: row.otHourlyNormalCode || "",
      otHourlySunday:
        row.otHourlySunday != null ? String(row.otHourlySunday) : "",
      otHourlySundayCode: row.otHourlySundayCode || "",
  });

  const bulk = useBulkEdit({
    rows: data,
    toForm,
    save: (id, editForm) => {
      const body: any = {
        itemDescription: editForm.itemDescription,
        hourlyNormal: editForm.hourlyNormal
          ? Number(editForm.hourlyNormal)
          : null,
        hourlyNormalCode: editForm.hourlyNormalCode || null,
        dailyNormal: editForm.dailyNormal ? Number(editForm.dailyNormal) : null,
        dailyNormalCode: editForm.dailyNormalCode || null,
        monthlyRate: editForm.monthlyRate ? Number(editForm.monthlyRate) : null,
        monthlyRateCode: editForm.monthlyRateCode || null,
        otHourlyNormal: editForm.otHourlyNormal
          ? Number(editForm.otHourlyNormal)
          : null,
        otHourlyNormalCode: editForm.otHourlyNormalCode || null,
        otHourlySunday: editForm.otHourlySunday
          ? Number(editForm.otHourlySunday)
          : null,
        otHourlySundayCode: editForm.otHourlySundayCode || null,
      };
      return updateS.mutateAsync({ id, data: body });
    },
    rowLabel: (r) => r.itemDescription || "",
    fieldLabels: {
      itemDescription: "Item Description",
      hourlyNormal: "Hourly Normal (RM)",
      hourlyNormalCode: "Hourly Normal – item code",
      dailyNormal: "Daily Normal (RM)",
      dailyNormalCode: "Daily Normal – item code",
      monthlyRate: "Monthly (RM)",
      monthlyRateCode: "Monthly – item code",
      otHourlyNormal: "OT Hourly Normal (RM)",
      otHourlyNormalCode: "OT Hourly Normal – item code",
      otHourlySunday: "OT Hourly Sunday/PH (RM)",
      otHourlySundayCode: "OT Hourly Sunday/PH – item code",
    },
  });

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
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search position…"
              className="pl-7 h-7 text-xs w-48"
            />
          </div>
          <SorExportButton
            sorType={"Fixed SoR"}
            contractId={contractId}
            data={data}
            disabled={isLoading || bulk.editing || adding}
          />
          {canEdit && data.length > 0 && (
            <BulkEditControls
              bulk={bulk}
              disabled={adding}
              onSaved={() =>
                qc.invalidateQueries({ queryKey: ["sor", contractId] })
              }
            />
          )}
          {canEdit && !bulk.editing && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 h-7 text-xs"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="w-3.5 h-3.5" /> Import
          </Button>
          )}
          {canEdit && !bulk.editing && data.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs text-destructive border-destructive/40 hover:bg-destructive/10"
              onClick={() => setDiscardOpen(true)}
            >
              <Trash2 className="w-3.5 h-3.5" /> Discard All
            </Button>
          )}
          {canEdit && !bulk.editing && !adding && (
            <Button
              size="sm"
              className="gap-1.5 h-7 text-xs"
              onClick={() => setAdding(true)}
            >
              <Plus className="w-3.5 h-3.5" /> Add Rate
            </Button>
          )}
        </div>
      </div>
      <SorImportDialog
        contractId={contractId}
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() =>
          qc.invalidateQueries({ queryKey: ["sor", contractId] })
        }
      />
      <DiscardAllDialog
        endpoint={`/api/contracts/${contractId}/sor`}
        itemLabel="Schedule of Rate entry"
        count={data.length}
        confirmWord="DELETE"
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        onDiscarded={() =>
          qc.invalidateQueries({ queryKey: ["sor", contractId] })
        }
      />

      {adding && (
        <div className="p-3 border-b bg-amber-50/50">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <div className="space-y-0.5">
              <Label className="text-[10px]">Item Description *</Label>
              {formInput(
                "itemDescription",
                "e.g. Electrical Technician",
                form,
                setForm,
              )}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Hourly Normal</Label>
              {formInput("hourlyNormal", "0.00", form, setForm, "number")}
              {formInput("hourlyNormalCode", "Item code", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Daily Normal</Label>
              {formInput("dailyNormal", "0.00", form, setForm, "number")}
              {formInput("dailyNormalCode", "Item code", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">Monthly Rate</Label>
              {formInput("monthlyRate", "0.00", form, setForm, "number")}
              {formInput("monthlyRateCode", "Item code", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">OT Hourly Normal</Label>
              {formInput("otHourlyNormal", "0.00", form, setForm, "number")}
              {formInput("otHourlyNormalCode", "Item code", form, setForm)}
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">OT Hourly Sunday/PH</Label>
              {formInput("otHourlySunday", "0.00", form, setForm, "number")}
              {formInput("otHourlySundayCode", "Item code", form, setForm)}
            </div>
            <div className="flex items-end gap-1 col-span-full">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}>
                <Check className="w-3.5 h-3.5" /> Save
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => {
                  setAdding(false);
                  setForm(emptyRow);
                }}
              >
                <X className="w-3.5 h-3.5" />
              </Button>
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
      ) : filteredData.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground text-sm">
          <ListChecks className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>
            {data.length === 0
              ? "No Schedule of Rate entries for this contract yet."
              : "No positions match your search."}
          </p>
          {canEdit && !adding && data.length === 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="text-primary underline text-xs mt-2"
              onClick={() => setAdding(true)}
            >
              Add a rate entry
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={`w-full text-xs ${bulk.editing ? EDIT_GRID : ""}`}
          >
            <thead className="bg-emerald-700 text-[10px] uppercase tracking-wide text-white">
              <tr>
                <th
                  className="text-left px-3 py-2 font-semibold align-bottom border-b border-border"
                  rowSpan={2}
                >
                  Item Description
                </th>
                <th
                  colSpan={2}
                  className="text-center px-3 pt-2 pb-1 font-semibold border-b border-white/30"
                >
                  Contract Rate
                </th>
                <th
                  colSpan={3}
                  className="text-center px-3 pt-2 pb-1 font-semibold border-b border-white/30 border-l border-l-white/20"
                >
                  Contract Rate
                </th>
                <th
                  rowSpan={2}
                  className="w-12 border-b border-border"
                ></th>
              </tr>
              <tr className="border-b border-border">
                {[
                  ["Hourly Normal", "Working Days"],
                  ["Daily Normal", "Working Days [A]"],
                  ["Month", "[B]"],
                  ["OT Hourly Normal", "Working Days [C]"],
                  ["OT Hourly (Sun / PH)", "[D]"],
                ].map(([title, sub]) => (
                  <th
                    key={title}
                    className="text-center px-3 py-1.5 font-semibold"
                  >
                    <div className="leading-tight">{title}</div>
                    <div className="font-normal normal-case tracking-normal text-white/75">
                      {sub}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredData.map((row: any, idx: number) => {
                // In edit mode every row's inputs bind to its own draft.
                const editForm = bulk.formFor(row);
                const setEditForm = bulk.setterFor(row);
                return (
                <tr
                  key={row.id}
                  className={SOR_ROW}
                >
                  {bulk.editing ? (
                    <>
                      <td className="p-0 align-top">
                        {gridInput(
                          "itemDescription",
                          "Item description",
                          editForm,
                          setEditForm,
                        )}
                      </td>
                      {(
                        [
                          ["hourlyNormal", "hourlyNormalCode"],
                          ["dailyNormal", "dailyNormalCode"],
                          ["monthlyRate", "monthlyRateCode"],
                          ["otHourlyNormal", "otHourlyNormalCode"],
                          ["otHourlySunday", "otHourlySundayCode"],
                        ] as const
                      ).map(([rate, code]) =>
                        gridRateCell(rate, code, editForm, setEditForm),
                      )}
                      <td className="p-0"></td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-1.5 font-medium">
                        {row.itemDescription}
                      </td>
                      {(
                        [
                          ["hourlyNormal", "hourlyNormalCode"],
                          ["dailyNormal", "dailyNormalCode"],
                          ["monthlyRate", "monthlyRateCode"],
                          ["otHourlyNormal", "otHourlyNormalCode"],
                          ["otHourlySunday", "otHourlySundayCode"],
                        ] as const
                      ).map(([rate, code]) => (
                        <SorRateCell
                          key={rate}
                          value={row[rate] != null ? RMINT(row[rate]) : null}
                          code={row[code]}
                        />
                      ))}
                      <td className="px-2 py-1">
                        {canEdit && (
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0"
                            onClick={() => handleDelete(row.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-500" />
                          </Button>
                        </div>
                        )}
                      </td>
                    </>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ───────── Support Services Schedule of Rate Table ───────── */
function SupportServicesSorTable({
  contractId,
  data,
  isLoading,
}: {
  contractId: number;
  data: any[];
  isLoading: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  // Super admins only, as on the standard Schedule of Rate.
  const canEdit = isContractSuperAdmin(user);
  const [adding, setAdding] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data;
    return data.filter((r: any) =>
      (r.itemDescription || "").toLowerCase().includes(q),
    );
  }, [data, search]);

  const emptyRow = {
    itemDescription: "",
    salaryRangeFrom: "",
    salaryRangeTo: "",
    basicSalaryRate: "",
    basicSalaryCode: "",
    managementFeeRate: "",
    managementFeeCode: "",
    statutoryContributionRate: "",
    statutoryContributionCode: "",
    normalOtRate: "",
    normalOtCode: "",
    sunPhOtRate: "",
    sunPhOtCode: "",
    trainingAllocationRate: "",
    trainingAllocationCode: "",
  };
  const [form, setForm] = useState<Record<string, string>>(emptyRow);

  function buildBody(f: Record<string, string>) {
    return {
      itemDescription: f.itemDescription,
      salaryRangeFrom: f.salaryRangeFrom.trim() ? Number(f.salaryRangeFrom) : null,
      salaryRangeTo: f.salaryRangeTo.trim() ? Number(f.salaryRangeTo) : null,
      basicSalaryRate: f.basicSalaryRate ? Number(f.basicSalaryRate) : null,
      basicSalaryCode: f.basicSalaryCode || null,
      managementFeeRate: f.managementFeeRate
        ? Number(f.managementFeeRate)
        : null,
      managementFeeCode: f.managementFeeCode || null,
      statutoryContributionRate: f.statutoryContributionRate
        ? Number(f.statutoryContributionRate)
        : null,
      statutoryContributionCode: f.statutoryContributionCode || null,
      normalOtRate: f.normalOtRate ? Number(f.normalOtRate) : null,
      normalOtCode: f.normalOtCode || null,
      sunPhOtRate: f.sunPhOtRate ? Number(f.sunPhOtRate) : null,
      sunPhOtCode: f.sunPhOtCode || null,
      trainingAllocationRate: f.trainingAllocationRate
        ? Number(f.trainingAllocationRate)
        : null,
      trainingAllocationCode: f.trainingAllocationCode || null,
    };
  }

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ["support-services-sor", contractId] });

  const handleAdd = async () => {
    if (!form.itemDescription.trim()) {
      toast({ title: "Position is required", variant: "destructive" });
      return;
    }
    try {
      const res = await fetch(
        `/api/contracts/${contractId}/support-services-sor`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildBody(form)),
        },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "Failed to add rate");
      }
      invalidate();
      setForm(emptyRow);
      setAdding(false);
      toast({ title: "Rate added" });
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : "Failed to add rate", variant: "destructive" });
    }
  };

  const toForm = (row: any): Record<string, string> => ({
      itemDescription: row.itemDescription || "",
      salaryRangeFrom: row.salaryRangeFrom != null ? String(row.salaryRangeFrom) : "",
      salaryRangeTo: row.salaryRangeTo != null ? String(row.salaryRangeTo) : "",
      basicSalaryRate:
        row.basicSalaryRate != null ? String(row.basicSalaryRate) : "",
      basicSalaryCode: row.basicSalaryCode || "",
      managementFeeRate:
        row.managementFeeRate != null ? String(row.managementFeeRate) : "",
      managementFeeCode: row.managementFeeCode || "",
      statutoryContributionRate:
        row.statutoryContributionRate != null
          ? String(row.statutoryContributionRate)
          : "",
      statutoryContributionCode: row.statutoryContributionCode || "",
      normalOtRate: row.normalOtRate != null ? String(row.normalOtRate) : "",
      normalOtCode: row.normalOtCode || "",
      sunPhOtRate: row.sunPhOtRate != null ? String(row.sunPhOtRate) : "",
      sunPhOtCode: row.sunPhOtCode || "",
      trainingAllocationRate:
        row.trainingAllocationRate != null
          ? String(row.trainingAllocationRate)
          : "",
      trainingAllocationCode: row.trainingAllocationCode || "",
  });

  const bulk = useBulkEdit({
    rows: data,
    toForm,
    save: async (id, f) => {
      const res = await fetch(`/api/support-services-sor/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(f)),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `Update failed (${res.status})`);
      }
    },
    rowLabel: (r) => r.itemDescription || "",
    fieldLabels: {
      itemDescription: "Position",
      salaryRangeFrom: "Salary Range From (RM)",
      salaryRangeTo: "Salary Range To (RM)",
      basicSalaryRate: "Basic Salary (RM)",
      basicSalaryCode: "Basic Salary – item code",
      managementFeeRate: "Monthly Management Fee (RM)",
      managementFeeCode: "Monthly Management Fee – item code",
      statutoryContributionRate: "Statutory Contribution (RM)",
      statutoryContributionCode: "Statutory Contribution – item code",
      normalOtRate: "Normal OT Hours (RM)",
      normalOtCode: "Normal OT Hours – item code",
      sunPhOtRate: "Sun/PH OT Hours (RM)",
      sunPhOtCode: "Sun/PH OT Hours – item code",
      trainingAllocationRate: "Monthly Training Allocation (RM)",
      trainingAllocationCode: "Monthly Training Allocation – item code",
    },
  });

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this rate entry?")) return;
    try {
      await fetch(`/api/support-services-sor/${id}`, { method: "DELETE" });
      invalidate();
      toast({ title: "Rate deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const RATE_COLUMNS: { key: string; codeKey: string; label: string }[] = [
    {
      key: "basicSalaryRate",
      codeKey: "basicSalaryCode",
      label: "Position (Basic Salary)",
    },
    {
      key: "managementFeeRate",
      codeKey: "managementFeeCode",
      label: "Position (Monthly Management Fee)",
    },
    {
      key: "statutoryContributionRate",
      codeKey: "statutoryContributionCode",
      label: "Position (Statutory Contribution)",
    },
    {
      key: "normalOtRate",
      codeKey: "normalOtCode",
      label: "Position (Normal OT Hours)",
    },
    {
      key: "sunPhOtRate",
      codeKey: "sunPhOtCode",
      label: "Position (Sun/PH OT Hours)",
    },
    {
      key: "trainingAllocationRate",
      codeKey: "trainingAllocationCode",
      label: "Monthly Training Allocation",
    },
  ];

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <div>
          <h3 className="text-sm font-semibold">
            Support Services Schedule of Rate
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Basic Salary and Statutory Contribution rates are typically set to
            RM1 — the quotation multiplies these by the specific person's actual
            salary/contribution when generating line items.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search position…"
              className="pl-7 h-7 text-xs w-48"
            />
          </div>
          <SorExportButton
            sorType={"Support Services SoR"}
            contractId={contractId}
            data={data}
            disabled={isLoading || bulk.editing || adding}
          />
          {canEdit && data.length > 0 && (
            <BulkEditControls
              bulk={bulk}
              disabled={adding}
              onSaved={invalidate}
            />
          )}
          {canEdit && !bulk.editing && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 h-7 text-xs"
            onClick={() => setImportOpen(true)}
          >
            <Upload className="w-3.5 h-3.5" /> Import
          </Button>
          )}
          {canEdit && !bulk.editing && !adding && (
            <Button
              size="sm"
              className="gap-1.5 h-7 text-xs"
              onClick={() => setAdding(true)}
            >
              <Plus className="w-3.5 h-3.5" /> Add Position
            </Button>
          )}
        </div>
      </div>
      <SupportServicesSorImportDialog
        contractId={contractId}
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() =>
          qc.invalidateQueries({
            queryKey: ["support-services-sor", contractId],
          })
        }
      />

      {adding && (
        <div className="p-3 border-b bg-amber-50/50">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-0.5 col-span-2 sm:col-span-4">
              <Label className="text-[10px]">Position *</Label>
              {formInput(
                "itemDescription",
                "e.g. Site Supervisor",
                form,
                setForm,
              )}
            </div>
            <div className="space-y-0.5 col-span-2">
              <Label className="text-[10px]">Salary Range (RM)</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Salary range from (RM)"
                  placeholder="From RM"
                  value={form.salaryRangeFrom}
                  onChange={(e) => setForm((prev) => ({ ...prev, salaryRangeFrom: e.target.value }))}
                  className="h-7 text-xs"
                />
                <span className="text-xs text-muted-foreground">to</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Salary range to (RM)"
                  placeholder="To RM"
                  value={form.salaryRangeTo}
                  onChange={(e) => setForm((prev) => ({ ...prev, salaryRangeTo: e.target.value }))}
                  className="h-7 text-xs"
                />
              </div>
            </div>
            {RATE_COLUMNS.map((c) => (
              <div className="space-y-0.5" key={c.key}>
                <Label className="text-[10px]">{c.label}</Label>
                {formInput(c.key, "0.00", form, setForm, "number")}
                {formInput(c.codeKey, "Item code", form, setForm)}
              </div>
            ))}
            <div className="flex items-end gap-1 col-span-full">
              <Button size="sm" className="h-7 text-xs" onClick={handleAdd}>
                <Check className="w-3.5 h-3.5" /> Save
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => {
                  setAdding(false);
                  setForm(emptyRow);
                }}
              >
                <X className="w-3.5 h-3.5" />
              </Button>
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
      ) : filteredData.length === 0 ? (
        <div className="p-8 text-center text-muted-foreground text-sm">
          <ListChecks className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>
            {data.length === 0
              ? "No Support Services rate entries for this contract yet."
              : "No positions match your search."}
          </p>
          {canEdit && !adding && data.length === 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="text-primary underline text-xs mt-2"
              onClick={() => setAdding(true)}
            >
              Add a rate entry
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={`w-full text-xs ${bulk.editing ? EDIT_GRID : ""}`}
          >
            <thead className="bg-emerald-700 text-[10px] uppercase tracking-wide text-white">
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2 font-semibold">Position</th>
                <th className="text-center px-3 py-2 font-semibold min-w-[240px]">Salary Range (RM)</th>
                {RATE_COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    className="text-center px-3 py-2 font-semibold leading-tight"
                  >
                    {c.label}
                  </th>
                ))}
                <th className="w-12"></th>
              </tr>
            </thead>
            <tbody>
              {filteredData.map((row: any, idx: number) => {
                // In edit mode every row's inputs bind to its own draft.
                const editForm = bulk.formFor(row);
                const setEditForm = bulk.setterFor(row);
                return (
                <tr
                  key={row.id}
                  className={SOR_ROW}
                >
                  {bulk.editing ? (
                    <>
                      <td className="p-0 align-top">
                        {gridInput(
                          "itemDescription",
                          "Position",
                          editForm,
                          setEditForm,
                        )}
                      </td>
                      <td className="p-0">
                        <div className="flex items-center">
                          {(["salaryRangeFrom", "salaryRangeTo"] as const).map((key, index) => (
                            <Fragment key={key}>
                              {index === 1 && <span className="text-muted-foreground text-[11px]">to</span>}
                              <div className="flex-1 min-w-0">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  aria-label={`${row.itemDescription} salary range ${index === 0 ? "from" : "to"} (RM)`}
                                  placeholder={index === 0 ? "From RM" : "To RM"}
                                  value={editForm[key]}
                                  onChange={(e) => setEditForm((prev) => ({ ...prev, [key]: e.target.value }))}
                                  className="w-full min-w-0 px-2 py-1.5 bg-transparent outline-none text-xs text-right tabular-nums hover:bg-muted/40 focus:bg-yellow-50 dark:focus:bg-yellow-400/20"
                                />
                              </div>
                            </Fragment>
                          ))}
                        </div>
                      </td>
                      {RATE_COLUMNS.map((c) =>
                        gridRateCell(c.key, c.codeKey, editForm, setEditForm),
                      )}
                      <td className="p-0"></td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-1.5 font-medium">
                        {row.itemDescription}
                      </td>
                      <td className="px-3 py-1.5 text-center whitespace-nowrap tabular-nums">
                        {row.salaryRangeFrom != null && row.salaryRangeTo != null
                          ? `RM ${Number(row.salaryRangeFrom).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} - RM ${Number(row.salaryRangeTo).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : "—"}
                      </td>
                      {RATE_COLUMNS.map((c) => (
                        <SorRateCell
                          key={c.key}
                          value={
                            row[c.key] != null
                              ? Number(row[c.key]).toFixed(2)
                              : null
                          }
                          code={row[c.codeKey]}
                        />
                      ))}
                      <td className="px-2 py-1">
                        {canEdit && (
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0"
                            onClick={() => handleDelete(row.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-500" />
                          </Button>
                        </div>
                        )}
                      </td>
                    </>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DirectSorTable({
  contractId,
  sorType,
  data,
  isLoading,
}: {
  contractId: number;
  sorType?: string | null;
  data: any[];
  isLoading: boolean;
}) {
  const isSamur = sorType === "Samur SOR";
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  // Super admins only, as on the standard Schedule of Rate.
  const canEdit = isContractSuperAdmin(user);
  const [search, setSearch] = useState("");
  const [addingItem, setAddingItem] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [addingLineFor, setAddingLineFor] = useState<number | null>(null);

  const emptyLine = { label: "", itemCode: "", rate: "", unit: isSamur ? "Hours" : "", mcsHourType: "" };
  const [lineForm, setLineForm] = useState<Record<string, string>>(emptyLine);

  // One edit session covers both the positions and their rate lines. They
  // come from two tables whose ids can collide, so a position is keyed by
  // its negated id and a line by its own — the sign says which endpoint a
  // changed draft is saved to.
  const editRows = useMemo(
    () => [
      ...data.map((item: any) => ({ ...item, id: -item.id, kind: "item" })),
      ...data.flatMap((item: any) =>
        (item.lines ?? []).map((line: any) => ({
          ...line,
          kind: "line",
          // For naming the line in the review of changes.
          parentName: item.itemDescription,
        })),
      ),
    ],
    [data],
  );
  const bulk = useBulkEdit({
    rows: editRows,
    toForm: (r: any): Record<string, string> =>
      r.kind === "item"
        ? { itemDescription: r.itemDescription || "" }
        : {
            label: r.label || "",
            itemCode: r.itemCode || "",
            rate: r.rate != null ? String(r.rate) : "",
            unit: isSamur ? samurRateUnit(r.mcsHourType) : r.unit || "",
            ...(isSamur ? { mcsHourType: r.mcsHourType || "" } : {}),
          },
    save: async (key, f) => {
      const res =
        key < 0
          ? await fetch(`/api/direct-sor/${-key}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ itemDescription: f.itemDescription }),
            })
          : await fetch(`/api/direct-sor-lines/${key}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                label: f.label,
                itemCode: f.itemCode || null,
                rate: f.rate ? Number(f.rate) : null,
                unit: isSamur ? samurRateUnit(f.mcsHourType) : f.unit || null,
                ...(isSamur ? { mcsHourType: f.mcsHourType } : {}),
              }),
            });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `Update failed (${res.status})`);
      }
    },
    rowLabel: (r: any) =>
      r.kind === "item"
        ? r.itemDescription || ""
        : `${r.parentName || "Position"} — ${r.label || "rate line"}`,
    fieldLabels: {
      itemDescription: "Position",
      label: "Label",
      itemCode: "Code",
      rate: "Rate (RM)",
      unit: "Unit",
      mcsHourType: "MCS hours source",
    },
  });
  const itemRow = (item: any) => ({ ...item, id: -item.id, kind: "item" });
  const lineRow = (line: any) => ({ ...line, kind: "line" });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ["direct-sor", contractId] });

  const filteredData = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data;
    return data.filter((item: any) =>
      (item.itemDescription || "").toLowerCase().includes(q),
    );
  }, [data, search]);

  function toggleExpanded(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const handleAddItem = async () => {
    if (!newItemName.trim()) {
      toast({ title: "Position is required", variant: "destructive" });
      return;
    }
    try {
      const res = await fetch(`/api/contracts/${contractId}/direct-sor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemDescription: newItemName }),
      });
      if (!res.ok) throw new Error("Failed to add");
      const created = await res.json();
      invalidate();
      setNewItemName("");
      setAddingItem(false);
      setExpanded((prev) => new Set(prev).add(created.id));
      toast({ title: "Position added" });
    } catch {
      toast({ title: "Failed to add position", variant: "destructive" });
    }
  };

  const handleDeleteItem = async (id: number) => {
    if (!confirm("Delete this position and every rate line under it?")) return;
    try {
      await fetch(`/api/direct-sor/${id}`, { method: "DELETE" });
      invalidate();
      toast({ title: "Position deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const handleAddLine = async (itemId: number) => {
    if (!lineForm.label.trim()) {
      toast({ title: "A label is required", variant: "destructive" });
      return;
    }
    try {
      const res = await fetch(`/api/direct-sor/${itemId}/lines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: lineForm.label,
          itemCode: lineForm.itemCode || null,
          rate: lineForm.rate ? Number(lineForm.rate) : null,
          unit: isSamur ? samurRateUnit(lineForm.mcsHourType) : lineForm.unit || null,
          ...(isSamur ? { mcsHourType: lineForm.mcsHourType } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "Failed to add rate line");
      }
      invalidate();
      setLineForm(emptyLine);
      setAddingLineFor(null);
      toast({ title: "Rate line added" });
    } catch (error) {
      toast({ title: "Failed to add rate line", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    }
  };

  const handleDeleteLine = async (id: number) => {
    if (!confirm("Delete this rate line?")) return;
    try {
      await fetch(`/api/direct-sor-lines/${id}`, { method: "DELETE" });
      invalidate();
      toast({ title: "Rate line deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <div>
          <h3 className="text-sm font-semibold">{isSamur ? "Samur Schedule of Rate" : "Direct Schedule of Rate"}</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {isSamur ? "Choose an MCS hours source, or Monthly (Assign 1 per pax) to charge once per worker in the Final Claim. Leave other rates Not assigned; they contribute no claim amount." : "Each position has its own list of rate lines, each with its own label, code, rate, and unit."}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search position…"
              className="pl-7 h-7 text-xs w-48"
            />
          </div>
          <SorExportButton
            sorType={isSamur ? "Samur SOR" : "Direct SoR"}
            contractId={contractId}
            data={data}
            disabled={isLoading || bulk.editing || addingItem || addingLineFor != null}
          />
          {canEdit && data.length > 0 && (
            <BulkEditControls
              bulk={bulk}
              disabled={addingItem || addingLineFor != null}
              onSaved={invalidate}
            />
          )}
          {canEdit && !bulk.editing && !addingItem && (
            <Button
              size="sm"
              className="gap-1.5 h-7 text-xs"
              onClick={() => setAddingItem(true)}
            >
              <Plus className="w-3.5 h-3.5" /> Add Position
            </Button>
          )}
        </div>
      </div>

      {addingItem && (
        <div className="p-3 border-b bg-amber-50/50 flex items-end gap-2">
          <div className="space-y-0.5 flex-1">
            <Label className="text-[10px]">Position *</Label>
            <Input
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              placeholder="e.g. Project Planner"
              className="h-7 text-xs px-2"
            />
          </div>
          <Button size="sm" className="h-7 text-xs" onClick={handleAddItem}>
            <Check className="w-3.5 h-3.5" /> Save
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => {
              setAddingItem(false);
              setNewItemName("");
            }}
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {isLoading && (
        <div className="p-6 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      )}
      {!isLoading && filteredData.length === 0 && (
        <div className="p-6 text-center text-sm text-muted-foreground">
          {data.length === 0
            ? canEdit
              ? "No positions yet — click Add Position to start."
              : "No positions yet."
            : "No positions match your search."}
        </div>
      )}

      <div className="divide-y">
        {filteredData.map((item: any) => {
          // Edit mode opens every position so all of its lines can be edited.
          const isOpen = bulk.editing || expanded.has(item.id);
          const lines = item.lines ?? [];
          const itemDraft = bulk.formFor(itemRow(item));
          const setItemDraft = bulk.setterFor(itemRow(item));
          return (
            <div key={item.id}>
              {bulk.editing ? (
                <div className="flex items-center gap-2 px-4 py-2 bg-amber-50/40">
                  <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <Input
                    value={itemDraft.itemDescription ?? ""}
                    onChange={(e) =>
                      setItemDraft((p) => ({
                        ...p,
                        itemDescription: e.target.value,
                      }))
                    }
                    className="h-7 text-xs px-2 max-w-sm"
                  />
                  <span className="text-[11px] text-muted-foreground">
                    {lines.length} rate line{lines.length === 1 ? "" : "s"}
                  </span>
                </div>
              ) : (
              <button
                onClick={() => toggleExpanded(item.id)}
                className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-muted/30 transition-colors text-left"
              >
                <div className="flex items-center gap-2">
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  )}
                  <span className="text-sm font-medium">
                    {item.itemDescription}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {lines.length} rate line{lines.length === 1 ? "" : "s"}
                  </span>
                </div>
                {canEdit && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteItem(item.id);
                  }}
                  className="p-1 rounded hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-500" />
                </span>
                )}
              </button>
              )}

              {isOpen && (
                <div className="px-4 pb-3 pl-9 space-y-2">
                  {lines.length > 0 && (
                    <div className="border rounded-md overflow-hidden">
                      <table
                        className={`w-full text-xs ${bulk.editing ? EDIT_GRID : ""}`}
                      >
                        <thead className="bg-emerald-700 text-white">
                          <tr>
                            <th className="px-2 py-1.5 text-left font-semibold">
                              Label
                            </th>
                            <th className="px-2 py-1.5 text-left font-semibold">
                              Code
                            </th>
                            <th className="px-2 py-1.5 text-center font-semibold">
                              Rate
                            </th>
                            <th className="px-2 py-1.5 text-left font-semibold">
                              Unit
                            </th>
                            {isSamur && <th className="px-2 py-1.5 text-left font-semibold">MCS hours source</th>}
                            <th className="px-2 py-1.5 w-16"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {lines.map((line: any) => {
                            // In edit mode each line binds to its own draft.
                            const lineEditForm = bulk.formFor(lineRow(line));
                            const setLineEditForm = bulk.setterFor(lineRow(line));
                            return bulk.editing ? (
                              <tr key={line.id} className={SOR_ROW}>
                                <td className="p-0">
                                  {gridInput("label", "Label", lineEditForm, setLineEditForm)}
                                </td>
                                <td className="p-0">
                                  {gridInput("itemCode", "Code", lineEditForm, setLineEditForm)}
                                </td>
                                <td className="p-0">
                                  {gridInput("rate", "0.00", lineEditForm, setLineEditForm, "number", { ...RM, center: true })}
                                </td>
                                <td className="p-0">
                                  {isSamur ? <span className="px-2">{samurRateUnit(lineEditForm.mcsHourType)}</span> : gridInput("unit", "Unit", lineEditForm, setLineEditForm)}
                                </td>
                                {isSamur && <td className="px-2"><SamurHourSource value={lineEditForm.mcsHourType || ""} onChange={(value) => setLineEditForm((p) => ({ ...p, mcsHourType: value }))} /></td>}
                                <td className="p-0"></td>
                              </tr>
                            ) : (
                              <tr key={line.id} className={SOR_ROW}>
                                <td className="px-2 py-1.5">{line.label}</td>
                                <td className="px-2 py-1.5 text-muted-foreground">
                                  {line.itemCode || "—"}
                                </td>
                                <td className="px-2 py-1.5 text-center tabular-nums">
                                  {line.rate != null ? (
                                    <>
                                      <span className="text-[10px] text-muted-foreground mr-0.5">
                                        RM
                                      </span>
                                      <span className="font-medium">
                                        {Number(line.rate).toFixed(2)}
                                      </span>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td className="px-2 py-1.5 text-muted-foreground">
                                  {isSamur ? samurRateUnit(line.mcsHourType) : line.unit || "—"}
                                </td>
                                {isSamur && <td className="px-2 py-1.5">{SAMUR_HOUR_SOURCES.find((source) => source.value === line.mcsHourType)?.label || "Not assigned"}</td>}
                                <td className="px-2 py-1.5">
                                  {canEdit && (
                                  <div className="flex items-center gap-1">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-6 w-6 p-0"
                                      onClick={() => handleDeleteLine(line.id)}
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                    </Button>
                                  </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {addingLineFor === item.id ? (
                    <div className="flex items-end gap-1.5 p-2 border rounded-md bg-amber-50/40">
                      <div className="space-y-0.5 flex-1">
                        <Label className="text-[10px]">Label *</Label>
                        <Input
                          value={lineForm.label}
                          onChange={(e) =>
                            setLineForm((p) => ({
                              ...p,
                              label: e.target.value,
                            }))
                          }
                          placeholder="e.g. Basic Salary"
                          className="h-7 text-xs px-2"
                        />
                      </div>
                      <div className="space-y-0.5 w-24">
                        <Label className="text-[10px]">Code</Label>
                        <Input
                          value={lineForm.itemCode}
                          onChange={(e) =>
                            setLineForm((p) => ({
                              ...p,
                              itemCode: e.target.value,
                            }))
                          }
                          className="h-7 text-xs px-2"
                        />
                      </div>
                      <div className="space-y-0.5 w-24">
                        <Label className="text-[10px]">Rate</Label>
                        <Input
                          type="number"
                          value={lineForm.rate}
                          onChange={(e) =>
                            setLineForm((p) => ({
                              ...p,
                              rate: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          className="h-7 text-xs px-2"
                        />
                      </div>
                      <div className="space-y-0.5 w-28">
                        <Label className="text-[10px]">Unit</Label>
                        <Input
                          readOnly={isSamur}
                          value={isSamur ? samurRateUnit(lineForm.mcsHourType) : lineForm.unit}
                          onChange={(e) =>
                            setLineForm((p) => ({
                              ...p,
                              unit: e.target.value,
                            }))
                          }
                          placeholder="e.g. RM/Month"
                          className="h-7 text-xs px-2"
                        />
                      </div>
                      {isSamur && <div className="space-y-0.5 w-40"><Label className="text-[10px]">MCS hours source</Label><SamurHourSource value={lineForm.mcsHourType} onChange={(value) => setLineForm((p) => ({ ...p, mcsHourType: value }))} /></div>}
                      <Button
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => handleAddLine(item.id)}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => {
                          setAddingLineFor(null);
                          setLineForm(emptyLine);
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ) : canEdit && !bulk.editing ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-7 text-xs"
                      onClick={() => setAddingLineFor(item.id)}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Rate Line
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SamurHourSource({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <select aria-label="MCS hours source" value={value} onChange={(event) => onChange(event.target.value)} className="h-7 w-full border rounded bg-background text-xs px-1"><option value="">Not assigned</option>{SAMUR_HOUR_SOURCES.map((source) => <option key={source.value} value={source.value}>{source.label}</option>)}</select>;
}
