import {
  getSupportProfitability,
  supportProfitabilityKey,
} from "@/lib/support-services-cost-plan-api";
import { usesCustomSor, SOR_TYPES } from "@/lib/sor-types";
import { useEffect, useRef, useMemo, useState, useCallback } from "react";
import { useParams, useLocation, useSearch } from "wouter";
import { useForm, Controller, useFieldArray, useWatch } from "react-hook-form";
import { InvoiceStageBox } from "@/components/invoice-stage-box";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import { usePresentationMode } from "@/components/presentation-mode";
import { useContractRealtime, type RealtimeUser } from "@/lib/realtime";
import { SearchableSelect } from "@/components/searchable-select";
import {
  ArrowLeft,
  Save,
  Trash,
  Check,
  ChevronRight,
  Loader2,
  Lock,
  Upload,
  X,
  FileText,
  Eye,
  Printer,
  Ban,
  RotateCcw,
  MessageSquare,
} from "lucide-react";
import { CWCCertificate, type CWCContract } from "@/components/cwc-certificate";
import { JCTTicket, type JCTContract } from "@/components/jct-ticket";
import MCSEditor from "@/components/mcs-pages";
import { SupportServicesClaim } from "@/components/support-services-claim";
import {
  getClaim,
  getPayrollSummary,
} from "@/lib/support-services-claim-api";
import ProposalTable from "@/components/proposal-table";
import { QuotationDocument } from "@/components/quotation-document";
import { InvoiceDocument } from "@/components/invoice-document";
import {
  useGetContract,
  useGetContractChildren,
  useCreateContract,
  useUpdateContract,
  useDeleteContract,
  getGetContractQueryKey,
  getGetContractChildrenQueryKey,
  getGetDashboardSummaryQueryKey,
  useGetProposalsByContract,
  getGetProposalsByContractQueryKey,
  useGetManpowerByContract,
  useGetSorByContract,
  type ContractIcpPayroll,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentApprovalBar } from "@/components/document-approval";
import {
  SRF_STAGES as STAGES,
  SRF_SUBMISSION_STATUSES,
  detectCurrentStage,
  completedStages,
  REQUIRED_STAGES,
  isFullyComplete,
  TOTAL_STAGES,
} from "@/lib/srf-stages";

// ─── Schema ────────────────────────────────────────────────────────────────────
const schema = z.object({
  parentContractId: z.coerce.number().optional().nullable(),
  plant: z.string().optional().nullable(),
  ctrNumber: z.string().min(1, "CTR Number is required"),
  requester: z.string().optional().nullable(),
  contractorName: z.string().optional().nullable(),
  client: z.string().optional().nullable(),
  clientAddress: z.string().optional().nullable(),
  subLocation: z.string().optional().nullable(),
  quotationNo: z.string().optional().nullable(),
  quotationValue: z.coerce.number().optional().nullable(),
  quotationDate: z.string().optional().nullable(),
  quotationStatus: z.string().optional().nullable(),
  quotationReviewStatus: z.string().optional().nullable(),
  quotationSubmissionStatus: z.string().optional().nullable(),
  quotationRevision: z.number().optional().nullable(),
  quotationRevisionHistory: z
    .array(
      z.object({
        revision: z.number(),
        quotationNo: z.string(),
        quotationValue: z.number().nullable(),
        quotationDate: z.string().nullable(),
        archivedAt: z.string(),
      }),
    )
    .optional()
    .nullable(),
  invoiceStatus: z.string().optional().nullable(),
  invoiceRevision: z.number().optional().nullable(),
  invoiceRevisionHistory: z
    .array(
      z.object({
        revision: z.number(),
        invoiceNo: z.string().nullable(),
        invoiceAmount: z.number().nullable(),
        invoiceDate: z.string().nullable(),
        archivedAt: z.string(),
      }),
    )
    .optional()
    .nullable(),
  // Who the quotation is addressed to — filled in Stage 2, printed on the Quotation document.
  quotationAttention: z.string().optional().nullable(),
  quotationShowNames: z.boolean().optional().nullable(),
  poNo: z.string().optional().nullable(),
  poFocal: z.string().optional().nullable(),
  initialPoValue: z.coerce.number().optional().nullable(),
  poValue: z.coerce.number().optional().nullable(),
  poDate: z.string().optional().nullable(),
  // Stage 6 — the PO as it stands at submission, which the accrual report's
  // Actual PO column reads and which gates the SC Submission Date.
  actualPoNo: z.string().optional().nullable(),
  actualPoAmount: z.coerce.number().optional().nullable(),
  srfReference: z.string().min(1, "SRF Reference is required"),
  runningNumber: z.string().optional().nullable(),
  srfDate: z.string().optional().nullable(),
  loaDate: z.string().optional().nullable(),
  contractStartDate: z.string().optional().nullable(),
  contractEndDate: z.string().optional().nullable(),
  acv: z.coerce.number().optional().nullable(),
  acvTopups: z
    .array(
      z.object({
        amount: z.number(),
        date: z.string(),
        note: z.string().nullable(),
      }),
    )
    .optional()
    .nullable(),
  sorType: z.string().optional().nullable(),
  type: z.string().optional().nullable(),
  jobType: z.string().optional().nullable(),
  section: z.string().optional().nullable(),
  sectionFreeText: z.string().optional().nullable(),
  manpowerDetails: z.string().optional().nullable(),
  otEstimation: z.boolean().optional().nullable(),
  isAdditionalSrf: z.boolean().optional().nullable(),
  manpowerRows: z
    .array(
      z.object({
        position: z.string(),
        name: z.string().optional().nullable(),
        pax: z.coerce.number().optional().nullable(),
        otEstimation: z.boolean(),
      }),
    )
    .optional()
    .nullable(),
  // Direct SoR per-person cost breakdown — see CostListingField.
  costListing: z
    .array(
      z.object({
        name: z.string(),
        basicSalary: z.coerce.number().optional().nullable(),
        epfSocsoEis: z.coerce.number().optional().nullable(),
        ot: z.coerce.number().optional().nullable(),
        transportation: z.coerce.number().optional().nullable(),
        accommodation: z.coerce.number().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
  description: z.string().optional().nullable(),
  dateStart: z.string().optional().nullable(),
  dateEnd: z.string().optional().nullable(),
  // Parent contract owners
  contractOwners: z
    .array(
      z.object({
        name: z.string().optional().nullable(),
        contact: z.string().optional().nullable(),
        email: z.string().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
  sectionsV2: z
    .array(
      z.object({
        name: z.string(),
        ctrCode: z.string(),
        attentionTo: z.string().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
  jobCompleted: z.string().optional().nullable(),
  tsFromWorker: z.string().optional().nullable(),
  mcsDocStatus: z.string().optional().nullable(),
  cwcApproval: z.string().optional().nullable(),
  srfSubmission: z.string().optional().nullable(),
  srfClosureDate: z.string().optional().nullable(),
  returnCloseDate: z.string().optional().nullable(),
  invoiceNo: z.string().optional().nullable(),
  invoiceDate: z.string().optional().nullable(),
  scSubmissionDate: z.string().optional().nullable(),
  invoiceAmount: z.coerce.number().optional().nullable(),
  cost: z.coerce.number().optional().nullable(),
  miscCost: z.coerce.number().optional().nullable(),
  erpDate: z.string().optional().nullable(),
  paymentStatus: z.string().optional().nullable(),
  expectedPayment: z.string().optional().nullable(),
  // Parent contract payment term (drives Stage 9 expected payment)
  paymentTermDays: z.coerce.number().optional().nullable(),
  // Stage 5 / 6 approval gates
  mcsApproved: z.boolean().optional(),
  invoiceApproved: z.boolean().optional(),
  // Server-derived (read-only in the form) — whether the linked Manpower Control Sheet has OT hours
  mcsHasOt: z.boolean().optional(),
  // Server-derived (read-only in the form) — final Manpower Control Sheet claim cross-referenced with SoR
  mcsClaimValue: z.coerce.number().optional().nullable(),
  // Stage 7 supporting documents checklist
  docTimesheet: z.boolean().optional(),
  docAttendance: z.boolean().optional(),
  docOtForm: z.boolean().optional(),
  // Stage 8 submission checklist
  subSrfForm: z.boolean().optional(),
  subCwc: z.boolean().optional(),
  subMcs: z.boolean().optional(),
  subInvoice: z.boolean().optional(),
  subSupportingDocs: z.boolean().optional(),
  subOtForm: z.boolean().optional(),
  subTransmittal: z.boolean().optional(),
  // Stage 9 service confirmation
  scStatus: z.string().optional().nullable(),
  // Stage 10 (optional)
  remark: z.string().optional().nullable(),
  invoiceRemark: z.string().optional().nullable(),
  remarkPriority: z.string().optional().nullable(),
  // Lifecycle
  cancelled: z.boolean().optional(),
});

// Stage 1's job period is compulsory on an SRF (a child record — it has a
// parentContractId). Master contracts don't carry a job period of their
// own, so the rule is conditional rather than baked into the field.
const formSchema = schema.superRefine((v, ctx) => {
  if (v.parentContractId == null) return;
  if (!v.dateStart) {
    ctx.addIssue({
      code: "custom",
      path: ["dateStart"],
      message: "Date Start is required",
    });
  }
  if (!v.dateEnd) {
    ctx.addIssue({
      code: "custom",
      path: ["dateEnd"],
      message: "Date End is required",
    });
  }
  if (v.dateStart && v.dateEnd && v.dateEnd < v.dateStart) {
    ctx.addIssue({
      code: "custom",
      path: ["dateEnd"],
      message: "Date End can't be before Date Start",
    });
  }
});

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  parentContractId: null,
  plant: "",
  ctrNumber: "",
  requester: "",
  contractorName: "",
  clientAddress: "",
  subLocation: "",
  quotationNo: "",
  quotationValue: null,
  quotationDate: "",
  quotationAttention: "",
  quotationShowNames: true,
  poNo: "",
  poFocal: "",
  initialPoValue: null,
  poValue: null,
  poDate: "",
  actualPoNo: "",
  actualPoAmount: null,
  srfReference: "",
  runningNumber: "",
  srfDate: "",
  loaDate: "",
  contractStartDate: "",
  contractEndDate: "",
  acv: null,
  acvTopups: [],
  sorType: "Fixed SoR",
  manpowerDetails: "",
  otEstimation: false,
  isAdditionalSrf: false,
  manpowerRows: [],
  costListing: [],
  quotationStatus: "Draft",
  quotationReviewStatus: "Pending",
  quotationSubmissionStatus: "Pending",
  quotationRevision: 0,
  quotationRevisionHistory: [],
  invoiceStatus: "Draft",
  invoiceRevision: 0,
  invoiceRevisionHistory: [],
  type: "",
  jobType: "",
  section: "",
  sectionFreeText: "",
  description: "",
  dateStart: "",
  dateEnd: "",
  contractOwners: [],
  sectionsV2: [],
  jobCompleted: "",
  tsFromWorker: "",
  mcsDocStatus: "",
  cwcApproval: "",
  srfSubmission: "",
  srfClosureDate: "",
  returnCloseDate: "",
  invoiceNo: "",
  invoiceDate: "",
  scSubmissionDate: "",
  invoiceAmount: null,
  cost: null,
  // Same standing 10% the database column defaults to, so a new SRF shows
  // the rate it will actually be costed at rather than a blank that reads
  // as 0%.
  miscCost: 0.1,
  erpDate: "",
  paymentStatus: "",
  expectedPayment: "",
  paymentTermDays: null,
  mcsApproved: false,
  invoiceApproved: false,
  mcsHasOt: false,
  mcsClaimValue: null,
  docTimesheet: false,
  docAttendance: false,
  docOtForm: false,
  subSrfForm: false,
  subCwc: false,
  subMcs: false,
  subInvoice: false,
  subSupportingDocs: false,
  subOtForm: false,
  subTransmittal: false,
  scStatus: "",
  remark: "",
  invoiceRemark: "",
  remarkPriority: "",
  cancelled: false,
};

// ─── Options ───────────────────────────────────────────────────────────────────
const JOB_TYPES = [
  "E-Work",
  "LAP",
  "Pitstop",
  "Shutdown",
  "Turnaround",
  "Unplanned",
];
const TYPES = [
  "Daily Manpower",
  "Monthly Manpower",
  "Material Supply",
  "Project/Other Services",
];

const MCS_STATUSES = ["Signed", "Pending Approval", "Approved"];

/**
 * Today in Malaysian local time, as YYYY-MM-DD — what an <input type="date">
 * expects and what the server stamps a closure with.
 *
 * Pinned to the timezone rather than read off the browser: the same SRF must
 * not close on a different day depending on where it was marked complete
 * from, and the Weekly Contract Progress Update buckets by Malaysian weeks.
 * en-CA is the locale that formats as YYYY-MM-DD.
 */
function todayLocalStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Mirrors the backend's hasModuleAccess("contract_management") exactly —
// super admin always passes, a user whose moduleAccess is still null has
// never been restricted, and everyone else needs the module explicitly
// granted. Used to gate amending locked quotation/invoice fields — the one
// remaining super-admin-exclusive action is Discard All, on the contract
// workspace page, not here.
function canAmendContract(
  user?: { role?: string; moduleAccess?: string[] | null } | null,
): boolean {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  if (user.role === "dc_super_admin") return true;
  if (user.moduleAccess == null) return true;
  return user.moduleAccess.includes("contract_management");
}
const PAYMENT_STATUSES = ["Processing", "Sent for Payment", "Received Payment"];
const PRIORITIES = ["None", "Low", "High", "Critical"];
const PAYMENT_TERMS = ["1", "5", "30", "45", "60", "90"];
const YES_NO = ["Yes", "No"];

// ─── Helpers ───────────────────────────────────────────────────────────────────
// Catches every cache entry for contract/SRF data, regardless of which page created
// it or what shape its query key has (generated `/api/contracts...` keys, and the
// ad hoc ["srfs", "board"] / ["srfs", "performance"] / ["contracts", "list"] keys
// used by board.tsx and performance.tsx). A save or delete anywhere must invalidate
// all of these, or a page reading through a different key shows stale/deleted rows.
function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({
    predicate: (query) => {
      const key0 = query.queryKey[0];
      return (
        typeof key0 === "string" &&
        (key0.includes("contract") || key0 === "srfs")
      );
    },
  });
  qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
  qc.invalidateQueries({ queryKey: ["dashboard", "pending-claims"] });
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function uploadFiles(
  contractId: number,
  files: File[],
  category: string,
) {
  if (!files.length) return;
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  fd.append("category", category);
  await fetch(`/api/contracts/${contractId}/attachments`, {
    method: "POST",
    body: fd,
  });
}

type Control = ReturnType<typeof useForm<FormValues>>["control"];
type Register = ReturnType<typeof useForm<FormValues>>["register"];
type Errors = ReturnType<typeof useForm<FormValues>>["formState"]["errors"];

type Attachment = {
  id: number;
  originalName: string;
  mimeType: string | null;
  fileSize: number | null;
  category: string | null;
};
type UploadProps = {
  contractId?: number;
  pendingFiles: File[];
  onPendingFilesChange: (files: File[]) => void;
};

// ─── Field wrappers ────────────────────────────────────────────────────────────
function F({
  label,
  children,
  col2,
  required,
}: {
  label: string;
  children: React.ReactNode;
  col2?: boolean;
  required?: boolean;
}) {
  return (
    <div className={col2 ? "sm:col-span-2" : ""}>
      <Label className="text-xs text-muted-foreground mb-1 block">
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </Label>
      {children}
    </div>
  );
}

function Sel({
  label,
  name,
  options,
  control,
  required,
}: {
  label: string;
  name: keyof FormValues;
  options: string[];
  control: Control;
  required?: boolean;
}) {
  return (
    <F label={label} required={required}>
      <Controller
        name={name}
        control={control}
        render={({ field }) => {
          const current = field.value?.toString() ?? "";
          return (
          <Select
            value={current}
            onValueChange={(v) => field.onChange(v === "__none__" ? null : v)}
          >
            <SelectTrigger className="h-9 text-sm">
              {/* The label is passed as children rather than left to
                  Radix's item-text portal, so a stored value that is not in
                  the option list still shows rather than leaving an empty
                  box — Payment Term is 0 on contracts saved before the empty
                  -value bug in ui/select.tsx was fixed, and 0 is not one of
                  the offered terms. Every option list here is plain strings
                  whose label is the value, so the value is the label. */}
              <SelectValue placeholder={`Select ${label}`}>
                {current || undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {!required && <SelectItem value="__none__">— None —</SelectItem>}
              {options.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          );
        }}
      />
    </F>
  );
}

function Inp({
  label,
  name,
  register,
  type = "text",
  placeholder,
  col2,
  required,
  disabled,
}: {
  label: string;
  name: keyof FormValues;
  register: Register;
  type?: string;
  placeholder?: string;
  col2?: boolean;
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <F label={label} col2={col2} required={required}>
      <Input
        className={`h-9 text-sm ${disabled ? "bg-muted/50 cursor-not-allowed" : ""}`}
        type={type}
        step={type === "number" ? "0.01" : undefined}
        placeholder={placeholder}
        disabled={disabled}
        {...register(name)}
      />
    </F>
  );
}

function Chk({
  label,
  name,
  control,
  hint,
}: {
  label: string;
  name: keyof FormValues;
  control: Control;
  hint?: string;
}) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-border hover:bg-muted/40 cursor-pointer transition-colors">
          <Checkbox
            checked={!!field.value}
            onCheckedChange={(c) => field.onChange(c === true)}
            className="mt-0.5"
          />
          <span className="min-w-0">
            <span className="text-sm font-medium text-foreground block leading-tight">
              {label}
            </span>
            {hint && (
              <span className="text-[11px] text-muted-foreground">{hint}</span>
            )}
          </span>
        </label>
      )}
    />
  );
}

function ContractOwnersField({ control }: { control: Control }) {
  const { fields, append, remove } = useFieldArray({
    control,
    name: "contractOwners",
  });

  const addOwner = () => append({ name: "", contact: "", email: "" });

  return (
    <F label="Contract Owner" col2={true}>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground w-[40%]">
                Name
              </th>
              <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground w-[30%]">
                Contact Number
              </th>
              <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground w-[25%]">
                Email
              </th>
              <th className="px-2 py-1.5 w-8"></th>
            </tr>
          </thead>
          <tbody>
            {fields.length === 0 && (
              <tr>
                <td
                  colSpan={4}
                  className="px-3 py-3 text-center text-xs text-muted-foreground italic"
                >
                  No owners added. Click "+ Add Owner" below.
                </td>
              </tr>
            )}
            {fields.map((field, index) => (
              <tr key={field.id} className="border-t border-border">
                <td className="px-3 py-2">
                  <Controller
                    name={`contractOwners.${index}.name`}
                    control={control}
                    render={({ field: f }) => (
                      <Input
                        className="h-8 text-sm"
                        placeholder="Owner name"
                        value={f.value ?? ""}
                        onChange={f.onChange}
                      />
                    )}
                  />
                </td>
                <td className="px-3 py-2">
                  <Controller
                    name={`contractOwners.${index}.contact`}
                    control={control}
                    render={({ field: f }) => (
                      <Input
                        className="h-8 text-sm"
                        placeholder="+60 12-345 6789"
                        value={f.value ?? ""}
                        onChange={f.onChange}
                      />
                    )}
                  />
                </td>
                <td className="px-3 py-2">
                  <Controller
                    name={`contractOwners.${index}.email`}
                    control={control}
                    render={({ field: f }) => (
                      <Input
                        className="h-8 text-sm"
                        placeholder="email@example.com"
                        value={f.value ?? ""}
                        onChange={f.onChange}
                      />
                    )}
                  />
                </td>
                <td className="px-2 py-2">
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    className="text-muted-foreground hover:text-red-500 transition-colors"
                    title="Remove owner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-3 py-2 border-t border-border bg-muted/20">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addOwner}
            className="h-7 text-xs"
          >
            + Add Owner
          </Button>
        </div>
      </div>
    </F>
  );
}

function AcvTopupsField({
  control,
  setValue,
}: {
  control: Control;
  setValue: (name: keyof FormValues, value: any, options?: any) => void;
}) {
  const topups: { amount: number; date: string; note: string | null }[] =
    useWatch({ control, name: "acvTopups" as any }) ?? [];
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(
    () => new Date().toISOString().split("T")[0],
  );

  function addTopup() {
    const amt = Number(amount);
    if (!amt || amt <= 0 || !date) return;
    setValue(
      "acvTopups" as any,
      [...topups, { amount: amt, date, note: null }],
      { shouldDirty: true },
    );
    setAmount("");
  }
  function removeTopup(idx: number) {
    setValue(
      "acvTopups" as any,
      topups.filter((_, i) => i !== idx),
      { shouldDirty: true },
    );
  }
  const total = topups.reduce((s, t) => s + t.amount, 0);

  return (
    <F label="ACV Top-ups" col2={true}>
      <p className="text-[11px] text-muted-foreground mb-1.5">
        Additional budget added to the original ACV over time. Total top-ups:
        MYR {total.toLocaleString("en-MY", { minimumFractionDigits: 2 })}.
      </p>
      <div className="flex gap-2 mb-2">
        <Input
          className="h-9 text-sm w-40"
          type="number"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount (MYR)"
        />
        <Input
          className="h-9 text-sm w-40"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Button type="button" variant="outline" size="sm" onClick={addTopup}>
          Add Top-up
        </Button>
      </div>
      <div className="space-y-1">
        {topups.length === 0 && (
          <p className="text-xs text-muted-foreground italic">
            No top-ups recorded yet.
          </p>
        )}
        {topups.map((t, i) => (
          <div
            key={i}
            className="flex items-center justify-between text-xs bg-muted/40 border border-border rounded-md px-2.5 py-1.5"
          >
            <span className="font-medium">
              MYR{" "}
              {t.amount.toLocaleString("en-MY", { minimumFractionDigits: 2 })}
            </span>
            <span className="text-muted-foreground">{t.date}</span>
            <button
              type="button"
              onClick={() => removeTopup(i)}
              className="text-muted-foreground hover:text-destructive"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </F>
  );
}

function SectionsField({
  control,
  setValue,
}: {
  control: Control;
  setValue: (name: keyof FormValues, value: any, options?: any) => void;
}) {
  const sections: {
    name: string;
    ctrCode: string;
    attentionTo?: string | null;
  }[] = useWatch({ control, name: "sectionsV2" as any }) ?? [];
  const [draftName, setDraftName] = useState("");
  const [draftCode, setDraftCode] = useState("");
  const [draftAttention, setDraftAttention] = useState("");

  function addSection() {
    const name = draftName.trim();
    const ctrCode = draftCode.trim();
    const attentionTo = draftAttention.trim();
    if (!name || !ctrCode || sections.some((s) => s.name === name)) {
      return;
    }
    setValue(
      "sectionsV2" as any,
      [...sections, { name, ctrCode, attentionTo: attentionTo || null }],
      { shouldDirty: true },
    );
    setDraftName("");
    setDraftCode("");
    setDraftAttention("");
  }
  function removeSection(name: string) {
    setValue(
      "sectionsV2" as any,
      sections.filter((s) => s.name !== name),
      { shouldDirty: true },
    );
  }

  return (
    <F label="Sub-CTR & CTR Codes" col2={true}>
      <p className="text-[11px] text-muted-foreground mb-1.5">
        Each Sub-CTR has its own CTR Code and Attention To contact, assigned by
        the client. Sub-CTRs registered here appear in the "Sub-CTR" dropdown
        for every SRF under this contract — picking one automatically sets that
        SRF's CTR Code and Attention To (shown later on the Quotation and
        Invoice) to match.
      </p>
      <div className="flex gap-2 mb-2">
        <Input
          className="h-9 text-sm flex-1"
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          placeholder="Sub-CTR name — e.g. Mechanical"
        />
        <Input
          className="h-9 text-sm w-36"
          value={draftCode}
          onChange={(e) => setDraftCode(e.target.value)}
          placeholder="CTR Code"
        />
        <Input
          className="h-9 text-sm w-44"
          value={draftAttention}
          onChange={(e) => setDraftAttention(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addSection();
            }
          }}
          placeholder="Attention To (optional)"
        />
        <Button type="button" variant="outline" size="sm" onClick={addSection}>
          Add
        </Button>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        {sections.length === 0 ? (
          <p className="text-xs text-muted-foreground italic px-3 py-3">
            No Sub-CTRs registered yet.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground">
                  Sub-CTR
                </th>
                <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground">
                  CTR Code
                </th>
                <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground">
                  Attention To
                </th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <tr key={s.name} className="border-t border-border">
                  <td className="px-3 py-2">{s.name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{s.ctrCode}</td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {s.attentionTo || "—"}
                  </td>
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      onClick={() => removeSection(s.name)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      title="Remove Sub-CTR"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </F>
  );
}
function SrfUploadZone({
  category,
  uploadLabel,
  contractId,
  pendingFiles,
  onPendingFilesChange,
}: UploadProps & {
  category: string;
  uploadLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [existing, setExisting] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    if (!contractId) return;
    setLoading(true);
    fetch(
      `/api/contracts/${contractId}/attachments?category=${encodeURIComponent(category)}`,
    )
      .then((r) => r.json())
      .then((d) => setExisting(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [contractId, category]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addFiles = useCallback(
    (newFiles: File[]) => {
      const unique = newFiles.filter(
        (f) =>
          !pendingFiles.some((p) => p.name === f.name && p.size === f.size),
      );
      if (unique.length > 0) onPendingFilesChange([...pendingFiles, ...unique]);
    },
    [pendingFiles, onPendingFilesChange],
  );

  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [addFiles]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const deleteExisting = async (attId: number) => {
    await fetch(`/api/attachments/${attId}`, { method: "DELETE" });
    setExisting((prev) => prev.filter((a) => a.id !== attId));
  };

  const viewFile = (attId: number, name: string) => {
    window.open(
      `/api/attachments/${attId}/file`,
      "_blank",
      `noopener,noreferrer,width=900,height=700,title=${encodeURIComponent(name)}`,
    );
  };

  return (
    <div className="sm:col-span-2 space-y-3 pt-2 border-t border-border mt-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide pt-1">
        {uploadLabel}
      </p>

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors select-none ${
          isDragging
            ? "border-primary bg-primary/5"
            : "border-border hover:border-primary/50 hover:bg-muted/30"
        }`}
      >
        <Upload className="w-5 h-5 mx-auto mb-1.5 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          Drag & drop,{" "}
          <span className="text-primary font-medium">click to browse</span>, or
          paste (Ctrl+V)
        </p>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          PDF, images, Word, Excel — up to 20 MB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>

      {/* Pending (queued) files */}
      {pendingFiles.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-amber-600 uppercase tracking-wide">
            Queued — uploads on Save
          </p>
          {pendingFiles.map((f, i) => (
            <div
              key={i}
              className="flex items-center gap-2.5 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg"
            >
              <FileText className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-xs flex-1 min-w-0 truncate">{f.name}</span>
              <span className="text-[10px] text-muted-foreground shrink-0">
                {fmtSize(f.size)}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPendingFilesChange(pendingFiles.filter((_, j) => j !== i));
                }}
                className="shrink-0 text-muted-foreground hover:text-destructive transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Uploaded files */}
      {contractId && (loading || existing.length > 0) && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
            Uploaded Files
          </p>
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : (
            existing.map((a) => {
              const isImage = a.mimeType?.startsWith("image/");
              const url = `/api/attachments/${a.id}/file`;
              return (
                <div
                  key={a.id}
                  className="flex items-center gap-2.5 px-3 py-2 bg-muted/30 border border-border rounded-lg"
                >
                  {isImage ? (
                    <img
                      src={url}
                      alt={a.originalName}
                      className="w-8 h-8 object-cover rounded shrink-0 border border-border"
                    />
                  ) : (
                    <FileText className="w-4 h-4 text-primary shrink-0" />
                  )}
                  <span className="text-xs flex-1 min-w-0 truncate text-foreground">
                    {a.originalName}
                  </span>
                  {a.fileSize && (
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {fmtSize(a.fileSize)}
                    </span>
                  )}
                  <button
                    type="button"
                    title="View file"
                    onClick={(e) => {
                      e.stopPropagation();
                      viewFile(a.id, a.originalName);
                    }}
                    className="shrink-0 text-muted-foreground hover:text-primary transition-colors p-0.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete file"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteExisting(a.id);
                    }}
                    className="shrink-0 text-muted-foreground hover:text-destructive transition-colors p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

// ─── Print All Documents ───────────────────────────────────────────────────────
async function printAllDocuments(contractId: number) {
  const resp = await fetch(`/api/contracts/${contractId}/attachments`);
  const attachments: Attachment[] = await resp.json();
  if (!attachments.length) {
    alert("No documents have been uploaded for this SRF yet.");
    return;
  }
  const win = window.open("", "_blank");
  if (!win) {
    alert("Please allow popups to use the print function.");
    return;
  }

  const CATEGORY_LABEL: Record<string, string> = {
    srf: "SRF Form",
    quotation: "Quotation",
    po: "Purchase Order",
    timesheet: "Timesheet / DO / DN",
    technical: "Manpower Control Sheet / CWC Docs",
    invoice: "Invoice",
  };

  const items = attachments
    .map((a) => {
      const url = `/api/attachments/${a.id}/file`;
      const catLabel = CATEGORY_LABEL[a.category ?? "srf"] ?? a.category ?? "";
      const title = `[${catLabel}] ${a.originalName}`;
      if (a.mimeType?.startsWith("image/")) {
        return `<div class="doc-item"><h3>${title}</h3><img src="${url}" /></div>`;
      }
      if (a.mimeType === "application/pdf") {
        return `<div class="doc-item"><h3>${title}</h3><embed src="${url}" type="application/pdf" width="100%" height="900"/></div>`;
      }
      return `<div class="doc-item"><h3>${title}</h3><p class="link-only"><a href="${url}" target="_blank">Open: ${a.originalName}</a></p></div>`;
    })
    .join("\n");

  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8">
<title>SRF Documents — Contract #${contractId}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, sans-serif; margin: 24px; color: #1a1a1a; }
  .toolbar { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 2px solid #0C7159; }
  .btn-print { background: #0C7159; color: #fff; border: none; padding: 10px 22px; border-radius: 6px; font-size: 14px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 8px; }
  .btn-print:hover { background: #0a5e4b; }
  .count { color: #666; font-size: 13px; }
  .header { margin-bottom: 28px; }
  .header h1 { color: #0C7159; margin: 0 0 4px; font-size: 20px; }
  .header p { color: #888; font-size: 12px; margin: 0; }
  .doc-item { margin-bottom: 36px; }
  .doc-item h3 { background: #f4faf8; border-left: 4px solid #0C7159; padding: 8px 12px; margin: 0 0 10px; font-size: 13px; color: #0C7159; }
  img { max-width: 100%; height: auto; border: 1px solid #ddd; border-radius: 4px; }
  embed { border: 1px solid #ddd; border-radius: 4px; display: block; }
  .link-only { color: #555; font-size: 13px; }
  @media print { .toolbar { display: none !important; } .doc-item { page-break-inside: avoid; } }
</style>
</head><body>
<div class="toolbar">
  <button class="btn-print" onclick="window.print()">🖨️ Print All</button>
  <span class="count">${attachments.length} document(s) attached</span>
</div>
<div class="header">
  <h1>SRF Attached Documents</h1>
  <p>Contract ID: ${contractId} &nbsp;|&nbsp; Generated: ${new Date().toLocaleString()}</p>
</div>
${items}
</body></html>`);
  win.document.close();
}

// ─── Stage content panels ──────────────────────────────────────────────────────
function Stage1({
  register,
  control,
  errors,
  isParent,
  parentSections,
  id,
  runningNumber,
  contractId,
  parentContractId,
  onOpenRecord,
  setValue,
  parentManpower,
  sorPositions,
}: {
  register: Register;
  control: Control;
  errors: Errors;
  isParent: boolean;
  parentSections: {
    name: string;
    ctrCode: string;
    attentionTo?: string | null;
  }[];
  id?: number | null;
  runningNumber?: string | null;
  contractId?: number;
  parentContractId?: number | null;
  onOpenRecord?: (id: number) => void;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  parentManpower?: { id: number; name?: string | null; position: string }[];
  sorPositions?: string[];
}) {
  const { toast } = useToast();
  const [openingPartial, setOpeningPartial] = useState(false);
  const isAdditionalSrf: boolean =
    useWatch({ control, name: "isAdditionalSrf" as any }) ?? false;

  async function handleOpenPartialClaim() {
    if (!id) return;
    if (!runningNumber) {
      toast({
        title: "Set a running number first",
        description:
          "A running number is required before opening a partial claim.",
        variant: "destructive",
      });
      return;
    }
    if (
      !confirm(
        `Open a partial claim against SRF ${runningNumber}? This creates a new SRF copying the PO, Quotation, and identity details — the description and everything else starts fresh.`,
      )
    )
      return;
    setOpeningPartial(true);
    try {
      const res = await fetch(`/api/contracts/${id}/partial-claim`, {
        method: "POST",
      });
      const body = await res.json();
      if (!res.ok)
        throw new Error(body?.error || "Failed to open partial claim");
      toast({ title: `Partial claim ${body.runningNumber} created` });
      onOpenRecord?.(body.id);
    } catch (err) {
      toast({
        title: "Failed to open partial claim",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      setOpeningPartial(false);
    }
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {!isParent && (
        <div className="sm:col-span-2 flex items-end gap-3">
          <div className="flex-1">
            <Inp
              label="Running No"
              name="runningNumber"
              register={register}
              placeholder="e.g. 176"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Partial claims append a decimal — e.g. 176.1, 176.2 — handled
              automatically by the button alongside.
            </p>
          </div>
          {id && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={openingPartial}
              onClick={handleOpenPartialClaim}
              className="mb-0.5 shrink-0"
            >
              {openingPartial ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              ) : null}
              Open Partial Claim
            </Button>
          )}
        </div>
      )}
      {/* Additional SRF.
          Beneath the partial claim because it answers the neighbouring
          question — this is the other reason one month ends up with two SRFs
          against the same people. The usual case is overtime: the month's
          manpower sits on the main SRF and a second one is raised for OT
          alone. Both name the same people, so the PO/SRF Tracker matched two
          SRFs to one cell and kept whichever it read last, showing the OT
          SRF's numbers as the month's. Marking the extra one takes it out of
          that match and nothing else — it stays a normal SRF everywhere,
          with its own quotation, PO, claim and money. */}
      {!isParent && (
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
          <Button
            type="button"
            size="sm"
            variant={isAdditionalSrf ? "default" : "outline"}
            onClick={() =>
              setValue?.("isAdditionalSrf", !isAdditionalSrf, {
                shouldDirty: true,
              })
            }
            className="shrink-0"
          >
            {isAdditionalSrf ? "Additional SRF" : "Mark as Additional SRF"}
          </Button>
          <p className="text-[11px] text-muted-foreground flex-1 min-w-[16rem]">
            {isAdditionalSrf
              ? "This SRF is an extra one for the month — an OT-only SRF, or another raised alongside the main one. It will not be shown against its manpower in the PO/SRF Tracker, so the month's main SRF keeps that row."
              : "Mark this if the month's manpower is already covered by another SRF and this one is an extra — an OT-only SRF, for instance. Two SRFs naming the same people in one month otherwise compete for the same row of the PO/SRF Tracker."}
          </p>
        </div>
      )}
      <F label="Description" col2={true}>
        <Textarea
          className="text-sm resize-none"
          rows={3}
          {...register("description")}
          placeholder="Job description…"
        />
      </F>
      {isParent ? (
        <Inp
          label="Plant"
          name="plant"
          register={register}
          placeholder="e.g. P1"
        />
      ) : (
        <F label="Plant">
          <Input
            className="h-9 text-sm bg-muted/50 cursor-not-allowed"
            value={undefined}
            {...register("plant")}
            readOnly
            disabled
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            Locked — follows the parent contract's Plant.
          </p>
        </F>
      )}
      {isParent ? (
        <div>
          <Inp
            label="CTR Number"
            name="ctrNumber"
            register={register}
            placeholder="e.g. CTR-00017475"
            required
          />
          {errors.ctrNumber && (
            <p className="text-red-500 text-[11px] mt-1">
              {errors.ctrNumber.message}
            </p>
          )}
        </div>
      ) : (
        <F label="CTR Code" required>
          <Input
            className="h-9 text-sm bg-muted/50 cursor-not-allowed"
            {...register("ctrNumber")}
            readOnly
            disabled
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            {parentSections.length > 0
              ? "Locked — follows the CTR Code of the Sub-CTR selected below."
              : "Register Sub-CTRs with their CTR Codes on the parent contract first."}
          </p>
          {errors.ctrNumber && (
            <p className="text-red-500 text-[11px] mt-1">
              {errors.ctrNumber.message}
            </p>
          )}
        </F>
      )}
      <div>
        <Sel
          label="Type"
          name="type"
          options={TYPES}
          control={control}
          required
        />
        {errors.type && (
          <p className="text-red-500 text-[11px] mt-1">{errors.type.message}</p>
        )}
      </div>
      <div>
        <Inp
          label="SRF Reference"
          name="srfReference"
          register={register}
          placeholder="e.g. P1 02525"
          required
        />
        {errors.srfReference && (
          <p className="text-red-500 text-[11px] mt-1">
            {errors.srfReference.message}
          </p>
        )}
      </div>
      <Inp
        label="Requester"
        name="requester"
        register={register}
        placeholder="Requester name"
      />
      {isParent ? (
        <Inp
          label="Contractor Name"
          name="contractorName"
          register={register}
          placeholder="e.g. LENOG SDN BHD"
        />
      ) : (
        <F label="Contractor Name">
          <Input
            className="h-9 text-sm bg-muted/50 cursor-not-allowed"
            {...register("contractorName")}
            readOnly
            disabled
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            Locked to LENOG SDN BHD.
          </p>
        </F>
      )}
      {isParent ? (
        <Inp
          label="Client"
          name="client"
          register={register}
          placeholder="e.g. PETRONAS"
        />
      ) : (
        <F label="Client">
          <Input
            className="h-9 text-sm bg-muted/50 cursor-not-allowed"
            {...register("client")}
            readOnly
            disabled
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            Locked — follows the parent contract's Client.
          </p>
        </F>
      )}
      <Inp
        label="Sub Location"
        name="subLocation"
        register={register}
        placeholder="e.g. Area 3"
      />
      {/* Sub-CTR is an SRF-only tag: it names one of the Sub-CTRs registered
          on the parent contract, and picking it is what sets this SRF's CTR
          Code and Attention To. A master contract has no Sub-CTR of its own —
          it owns the registry instead — so nothing renders here for one. */}
      {isParent ? null : parentSections.length > 0 ? (
        <F label="Sub-CTR">
          <Controller
            name="section"
            control={control}
            render={({ field }) => {
              const current = field.value?.toString() ?? "";
              // An SRF whose Sub-CTR isn't in the parent's registry — which is
              // most of the imported ones, tagged long before the registry was
              // keyed in — used to render as the bare "Select Sub-CTR"
              // placeholder, because Radix shows nothing for a value with no
              // matching item. The value was still stored and still saved; it
              // just looked like the SRF had no Sub-CTR at all. Keep it as an
              // option of its own, flagged, so it displays as what it is and
              // picking a registered Sub-CTR stays one click away.
              const unregistered =
                current !== "" && !parentSections.some((s) => s.name === current);
              return (
              <Select
                value={current}
                onValueChange={(v) => {
                  if (v === "__none__") {
                    field.onChange(null);
                    return;
                  }
                  field.onChange(v);
                  const matched = parentSections.find((s) => s.name === v);
                  if (matched) {
                    setValue?.("ctrNumber", matched.ctrCode, {
                      shouldDirty: true,
                    });
                    if (matched.attentionTo) {
                      setValue?.("quotationAttention", matched.attentionTo, {
                        shouldDirty: true,
                      });
                    }
                  }
                }}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Select Sub-CTR" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— None —</SelectItem>
                  {unregistered && (
                    <SelectItem value={current}>
                      {current} (not registered on the contract)
                    </SelectItem>
                  )}
                  {parentSections.map((s) => (
                    <SelectItem key={s.name} value={s.name}>
                      {s.name} ({s.ctrCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              );
            }}
          />
        </F>
      ) : (
        <F label="Sub-CTR">
          <Controller
            name="section"
            control={control}
            render={({ field }) => (
              // Same reasoning as above for a parent with no Sub-CTRs keyed in
              // at all: show the SRF's stored Sub-CTR rather than an empty box
              // that reads as missing data.
              <Input
                className="h-9 text-sm bg-muted/50 cursor-not-allowed"
                value={field.value?.toString() ?? ""}
                placeholder="No Sub-CTRs registered on the parent contract yet"
                readOnly
                disabled
              />
            )}
          />
        </F>
      )}
      {/* Free text, and deliberately unconstrained — unlike Sub-CTR above,
          nothing is derived from it. */}
      {!isParent && (
        <Inp
          label="Section"
          name="sectionFreeText"
          register={register}
          placeholder="e.g. Mechanical"
        />
      )}
      <Sel
        label="Job Type"
        name="jobType"
        options={JOB_TYPES}
        control={control}
      />
      {isParent && (
        <Sel
          label="Payment Term (days)"
          name="paymentTermDays"
          options={PAYMENT_TERMS}
          control={control}
        />
      )}
      <F label="SRF Date">
        <Input className="h-9 text-sm" type="date" {...register("srfDate")} />
      </F>
      <F label="Date Start" required={!isParent}>
        <Input className="h-9 text-sm" type="date" {...register("dateStart")} />
        {errors.dateStart && (
          <p className="text-red-500 text-[11px] mt-1">
            {errors.dateStart.message}
          </p>
        )}
      </F>
      <F label="Date End" required={!isParent}>
        <Input className="h-9 text-sm" type="date" {...register("dateEnd")} />
        {errors.dateEnd && (
          <p className="text-red-500 text-[11px] mt-1">
            {errors.dateEnd.message}
          </p>
        )}
      </F>
      <ManpowerRowsField
        control={control}
        setValue={setValue}
        sorPositions={sorPositions ?? []}
        parentManpower={parentManpower ?? []}
      />
    </div>
  );
}

function ManpowerRowsField({
  control,
  setValue,
  sorPositions,
  parentManpower,
}: {
  control: Control;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  sorPositions: string[];
  parentManpower: { id: number; name?: string | null; position: string }[];
}) {
  const rows: {
    position: string;
    name: string | null;
    pax: number | null;
    otEstimation: boolean;
  }[] = useWatch({ control, name: "manpowerRows" as any }) ?? [];
  const type = useWatch({ control, name: "type" as any });
  const isMonthly = type === "Monthly Manpower";

  function addRow() {
    setValue?.(
      "manpowerRows" as any,
      [...rows, { position: "", name: "", pax: 1, otEstimation: false }],
      { shouldDirty: true },
    );
  }
  function updateRow(
    idx: number,
    patch: Partial<{
      position: string;
      name: string | null;
      pax: number | null;
      otEstimation: boolean;
    }>,
  ) {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    setValue?.("manpowerRows" as any, next, { shouldDirty: true });
  }
  function removeRow(idx: number) {
    setValue?.(
      "manpowerRows" as any,
      rows.filter((_, i) => i !== idx),
      { shouldDirty: true },
    );
  }

  return (
    <F label="Manpower Details" col2={true}>
      <div className="border border-border rounded-lg overflow-hidden">
        {/* Scrolls on its own rather than with the page: a long roster used to
            push every field below it out of reach. The header row stays put,
            and the "+ Add Manpower" bar sits outside the scroll. */}
        <div className="max-h-[50vh] overflow-auto overscroll-contain">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-muted">
            <tr>
              <th
                className={`px-3 py-1.5 text-left text-xs font-medium text-muted-foreground ${isMonthly ? "w-[30%]" : "w-[45%]"}`}
              >
                Manpower Position
              </th>
              {isMonthly && (
                <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground w-[30%]">
                  Manpower Name
                </th>
              )}
              <th className="px-3 py-1.5 text-center text-xs font-medium text-muted-foreground w-[15%]">
                No. of Pax
              </th>
              <th className="px-3 py-1.5 text-center text-xs font-medium text-muted-foreground w-[17%]">
                OT Estimation
              </th>
              <th className="px-2 py-1.5 w-8"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={isMonthly ? 5 : 4}
                  className="px-3 py-3 text-center text-xs text-muted-foreground italic"
                >
                  No manpower added yet. Click "+ Add Manpower" below.
                </td>
              </tr>
            )}
            {rows.map((row, idx) => (
              <tr key={idx} className="border-t border-border">
                <td className="px-2 py-1.5">
                  <SearchableSelect
                    value={row.position}
                    onChange={(v) => updateRow(idx, { position: v })}
                    options={sorPositions.map((p) => ({ value: p, label: p }))}
                    placeholder="Select position…"
                    searchPlaceholder="Search positions…"
                    emptyText="No matching position."
                  />
                </td>
                {isMonthly && (
                  <td className="px-2 py-1.5">
                    <SearchableSelect
                      value={row.name ?? ""}
                      onChange={(v) => updateRow(idx, { name: v })}
                      options={parentManpower.map((m) => ({
                        value: m.name ?? "",
                        label: `${m.name || "(unnamed)"} — ${m.position}`,
                      }))}
                      placeholder="Select manpower (optional)…"
                      searchPlaceholder="Search by name or position…"
                      emptyText="No matching manpower."
                    />
                  </td>
                )}
                <td className="px-2 py-1.5">
                  <Input
                    className="h-8 text-sm text-center"
                    type="number"
                    min={1}
                    value={row.pax ?? ""}
                    onChange={(e) =>
                      updateRow(idx, {
                        pax: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="1"
                  />
                </td>
                <td className="px-2 py-1.5 text-center">
                  <Checkbox
                    checked={row.otEstimation}
                    onCheckedChange={(c) =>
                      updateRow(idx, { otEstimation: c === true })
                    }
                  />
                </td>
                <td className="px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    className="text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="px-3 py-2 border-t border-border bg-muted/20">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addRow}
            className="h-7 text-xs"
          >
            + Add Manpower
          </Button>
        </div>
      </div>
    </F>
  );
}

// ─── Direct SoR cost listing ───────────────────────────────────────────────────
// What it actually costs us to run this SRF, person by person. Only Direct SoR
// contracts get this: their SRFs are priced off free-form rate lines rather
// than a fixed rate card, so there is no other place the real payroll cost of
// a job is captured. Every other SoR type still types Cost (MYR) in by hand on
// the Invoice stage.
//
// Names come from Stage 1's registered manpower rather than being typed again
// here — the same people the SRF was raised for are the people it costs — and
// the sum of every row is what drives Cost (MYR) on Stage 5, and through it
// Total Cost, Profit and Margin.
export type CostListingRow = {
  name: string;
  basicSalary?: number | null;
  epfSocsoEis?: number | null;
  ot?: number | null;
  transportation?: number | null;
  accommodation?: number | null;
};

const COST_LISTING_COLUMNS: {
  key: keyof Omit<CostListingRow, "name">;
  label: string;
}[] = [
  { key: "basicSalary", label: "Basic Salary" },
  { key: "epfSocsoEis", label: "EPF / SOCSO / EIS Total" },
  { key: "ot", label: "OT" },
  { key: "transportation", label: "Transportation Cost Total" },
  { key: "accommodation", label: "Accommodation Cost Total" },
];

function costRowTotal(row: CostListingRow): number {
  return COST_LISTING_COLUMNS.reduce(
    (sum, c) => sum + (Number(row[c.key]) || 0),
    0,
  );
}

export function costListingTotal(rows: CostListingRow[] | null | undefined) {
  if (!rows || rows.length === 0) return null;
  return rows.reduce((sum, r) => sum + costRowTotal(r), 0);
}

const money = (n: number) =>
  n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function CostListingField({
  control,
  setValue,
  manpowerRows,
}: {
  control: Control;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  manpowerRows: {
    position: string;
    name?: string | null;
    pax?: number | null;
  }[];
}) {
  const rows: CostListingRow[] =
    useWatch({ control, name: "costListing" as any }) ?? [];

  // Stage 1 registers a position and, for Monthly Manpower, a person's name.
  // Whichever of the two identifies the row is what this listing is keyed on,
  // so a Daily Manpower SRF (position only, no name column in Stage 1) still
  // has something to cost against.
  const stage1Names = useMemo(() => {
    const seen: string[] = [];
    for (const r of manpowerRows) {
      const label = (r.name || "").trim() || (r.position || "").trim();
      if (label && !seen.includes(label)) seen.push(label);
    }
    return seen;
  }, [manpowerRows]);

  const total = rows.reduce((sum, r) => sum + costRowTotal(r), 0);

  function write(next: CostListingRow[]) {
    setValue?.("costListing" as any, next, { shouldDirty: true });
  }
  function updateRow(idx: number, patch: Partial<CostListingRow>) {
    write(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }
  function removeRow(idx: number) {
    write(rows.filter((_, i) => i !== idx));
  }
  function addRow() {
    write([...rows, { name: "" }]);
  }
  // Pulls in every Stage 1 name that isn't already listed, leaving the rows
  // already costed exactly as they are.
  function addFromStage1() {
    const missing = stage1Names.filter((n) => !rows.some((r) => r.name === n));
    if (missing.length === 0) return;
    write([...rows, ...missing.map((name) => ({ name }))]);
  }

  return (
    <div className="sm:col-span-2">
      <div className="flex items-end justify-between gap-3 mb-1">
        <div>
          <Label className="text-xs text-muted-foreground block">
            Cost Listing
          </Label>
          <p className="text-[11px] text-muted-foreground">
            Cost per person for this SRF. The total below becomes Cost (MYR) on
            the Invoice stage, which drives Total Cost, Profit and Margin.
          </p>
        </div>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <div className="max-h-[50vh] overflow-auto overscroll-contain">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-muted">
              <tr>
                <th className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground w-[24%]">
                  Name
                </th>
                {COST_LISTING_COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    className="px-3 py-1.5 text-right text-xs font-medium text-muted-foreground"
                  >
                    {c.label}
                  </th>
                ))}
                <th className="px-3 py-1.5 text-right text-xs font-medium text-muted-foreground w-[13%]">
                  Row Total
                </th>
                <th className="px-2 py-1.5 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={COST_LISTING_COLUMNS.length + 3}
                    className="px-3 py-3 text-center text-xs text-muted-foreground italic"
                  >
                    {stage1Names.length === 0
                      ? "Register the manpower for this SRF in Stage 1 first, then add it here."
                      : 'No cost added yet. Click "+ Add from Stage 1" below.'}
                  </td>
                </tr>
              )}
              {rows.map((row, idx) => (
                <tr key={idx} className="border-t border-border">
                  <td className="px-2 py-1.5">
                    <SearchableSelect
                      value={row.name ?? ""}
                      onChange={(v) => updateRow(idx, { name: v })}
                      options={(row.name && !stage1Names.includes(row.name)
                        ? [row.name, ...stage1Names]
                        : stage1Names
                      ).map((n) => ({ value: n, label: n }))}
                      placeholder="Select name…"
                      searchPlaceholder="Search Stage 1 manpower…"
                      emptyText="Nothing registered in Stage 1 yet."
                    />
                  </td>
                  {COST_LISTING_COLUMNS.map((c) => (
                    <td key={c.key} className="px-2 py-1.5">
                      <Input
                        className="h-8 text-sm text-right"
                        type="number"
                        step="0.01"
                        value={row[c.key] ?? ""}
                        onChange={(e) =>
                          updateRow(idx, {
                            [c.key]: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        placeholder="0.00"
                      />
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right text-sm font-medium tabular-nums">
                    {money(costRowTotal(row))}
                  </td>
                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      title="Remove row"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-border bg-muted/30">
                  <td className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Total Cost Listing
                  </td>
                  {COST_LISTING_COLUMNS.map((c) => (
                    <td
                      key={c.key}
                      className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground"
                    >
                      {money(
                        rows.reduce((sum, r) => sum + (Number(r[c.key]) || 0), 0),
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right text-sm font-bold tabular-nums">
                    MYR {money(total)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="px-3 py-2 border-t border-border bg-muted/20 flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addFromStage1}
            disabled={stage1Names.length === 0}
            className="h-7 text-xs"
          >
            + Add from Stage 1
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addRow}
            className="h-7 text-xs"
          >
            + Add Row
          </Button>
        </div>
      </div>
    </div>
  );
}

function QuotationRevisionHistory({
  history,
  id,
  setValue,
}: {
  history: {
    revision: number;
    quotationNo: string;
    quotationValue: number | null;
    quotationDate: string | null;
    archivedAt: string;
  }[];
  id?: number;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
}) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const { user } = useAuth();
  const { toast } = useToast();
  const isSuperAdmin = isContractSuperAdmin(user);

  if (history.length === 0) return null;

  async function handleDelete(revision: number) {
    if (!id || !setValue) return;
    if (
      !confirm(
        `Permanently remove revision R${revision} from the history? This can't be undone.`,
      )
    )
      return;
    setDeleting(revision);
    try {
      const res = await fetch(
        `/api/contracts/${id}/quotation-revision-history/${revision}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error("Failed to delete revision");
      const body = await res.json();
      setValue(
        "quotationRevisionHistory",
        body.quotationRevisionHistory ?? [],
        {
          shouldDirty: false,
        },
      );
      toast({ title: `Revision R${revision} removed` });
    } catch {
      toast({ title: "Failed to remove revision", variant: "destructive" });
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40"
      >
        <span>Previous revisions ({history.length})</span>
        <ChevronRight
          className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="divide-y divide-border border-t border-border">
          {history
            .slice()
            .reverse()
            .map((h) => (
              <div
                key={h.revision}
                className="px-3 py-2 text-xs flex items-center justify-between gap-3 bg-muted/20"
              >
                <span className="font-mono">
                  {h.quotationNo}
                  {h.revision > 0 ? ` R${h.revision}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {h.quotationDate || "—"}
                </span>
                <span className="font-medium">
                  {h.quotationValue != null
                    ? `MYR ${h.quotationValue.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                    : "—"}
                </span>
                <span className="text-muted-foreground">
                  Archived {new Date(h.archivedAt).toLocaleDateString()}
                </span>
                {isSuperAdmin && (
                  <button
                    type="button"
                    disabled={deleting === h.revision}
                    onClick={() => handleDelete(h.revision)}
                    className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
                    title="Remove this revision (super admin only)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

const QUOTATION_STATUS_COLORS: Record<string, string> = {
  Draft: "bg-muted text-muted-foreground border-border",
  Finalised: "bg-amber-50 text-amber-700 border-amber-300",
  Approved: "bg-emerald-50 text-emerald-700 border-emerald-300",
};

const FLOW_COLORS: Record<"green" | "yellow" | "red", string> = {
  green:
    "border-emerald-400 bg-emerald-50 text-emerald-700 shadow-[0_0_0_3px_rgba(16,185,129,0.15)]",
  yellow:
    "border-amber-400 bg-amber-50 text-amber-700 shadow-[0_0_0_3px_rgba(245,158,11,0.15)]",
  red: "border-red-400 bg-red-50 text-red-700 shadow-[0_0_0_3px_rgba(239,68,68,0.15)]",
};

function FlowCard({
  label,
  status,
  color,
}: {
  label: string;
  status: string;
  color: "green" | "yellow" | "red";
}) {
  return (
    <div
      className={`flex-1 rounded-xl border p-4 text-center transition-colors ${FLOW_COLORS[color]}`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
        {label}
      </p>
      <p className="text-sm font-bold mt-1">{status}</p>
    </div>
  );
}

function Stage2({
  register,
  control,
  id,
  contractId,
  parentContractId,
  onTotalChange,
  quotationNo,
  quotationDate,
  quotationAttention,
  quotationShowNames,
  quotationValue,
  quotationReviewStatus,
  quotationSubmissionStatus,
  quotationRevision,
  quotationRevisionHistory,
  srfReference,
  ctrNumber,
  description,
  setValue,
  sorPositions,
  parentManpower,
  sorType,
}: {
  register: Register;
  control: Control;
  id?: number;
  contractId?: number;
  parentContractId?: number | null;
  onTotalChange?: (total: number) => void;
  quotationNo?: string | null;
  quotationDate?: string | null;
  quotationAttention?: string | null;
  quotationShowNames?: boolean | null;
  quotationValue?: number | null;
  quotationReviewStatus?: string | null;
  quotationSubmissionStatus?: string | null;
  quotationRevision?: number | null;
  quotationRevisionHistory?:
    | {
        revision: number;
        quotationNo: string;
        quotationValue: number | null;
        quotationDate: string | null;
        archivedAt: string;
      }[]
    | null;
  srfReference?: string | null;
  ctrNumber?: string | null;
  description?: string | null;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  sorPositions?: string[];
  parentManpower?: { id: number; name?: string | null; position: string }[];
  sorType?: string | null;
}) {
  const sorContractId = parentContractId || contractId;
  const { user } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [generatingNo, setGeneratingNo] = useState(false);
  const canAmend = canAmendContract(user);
  const isSupportServices = sorType === "Support Services SoR";

  // Only fires when the button is clicked — no longer automatic. Registers
  // the next running number against this SRF and fills the field in.
  async function handleGenerateQuotationNo() {
    if (!srfReference || !setValue) return;
    setGeneratingNo(true);
    try {
      const res = await fetch("/api/quotation-running-numbers/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ srfReference }),
      });
      if (!res.ok) throw new Error("Failed to generate");
      const row = await res.json();
      setValue("quotationNo", row.quotationNo, { shouldDirty: true });
      toast({ title: `Generated ${row.quotationNo}` });
    } catch {
      toast({
        title: "Failed to generate quotation number",
        variant: "destructive",
      });
    } finally {
      setGeneratingNo(false);
    }
  }

  // The Draft stage is "complete" once Quotation No and Value are both
  // filled in — the moment that happens (whether the number arrived via
  // auto-generation above or was typed in by hand), stamp today's date if
  // one isn't already set. Never overwrites an existing date.
  useEffect(() => {
    if (!setValue) return;
    if (quotationDate) return;
    if (!quotationNo || !quotationValue) return;
    setValue("quotationDate", new Date().toISOString().split("T")[0], {
      shouldDirty: false,
    });
  }, [quotationNo, quotationValue, quotationDate, setValue]);

  const draftStatus: "Pending" | "Complete" =
    quotationNo && quotationValue ? "Complete" : "Pending";
  const reviewStatus = quotationReviewStatus || "Pending";
  const submissionStatus = quotationSubmissionStatus || "Pending";
  const revision = quotationRevision || 0;
  const nameLocked = !!quotationNo && !canAmend;
  const locked = submissionStatus === "Complete" && !canAmend;
  const displayQuotationNo =
    (quotationNo || "") + (revision > 0 ? ` R${revision}` : "");

  const draftColor: "green" | "yellow" =
    draftStatus === "Complete" ? "green" : "yellow";
  const reviewColor: "green" | "yellow" | "red" =
    reviewStatus === "Complete"
      ? "green"
      : reviewStatus === "Rejected"
        ? "red"
        : "yellow";
  const submissionColor: "green" | "yellow" | "red" =
    submissionStatus === "Complete"
      ? "green"
      : submissionStatus === "Require Revision"
        ? "red"
        : "yellow";

  async function runAction(action: string, successMsg: string, reason?: string) {
    if (!id) return;
    setBusy(action);
    try {
      const res = await fetch(`/api/contracts/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reason ? { reason } : {}),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Action failed");
      setValue?.("quotationReviewStatus", body.quotationReviewStatus, {
        shouldDirty: false,
      });
      setValue?.("quotationSubmissionStatus", body.quotationSubmissionStatus, {
        shouldDirty: false,
      });
      setValue?.("quotationRevision", body.quotationRevision, {
        shouldDirty: false,
      });
      setValue?.(
        "quotationRevisionHistory",
        body.quotationRevisionHistory ?? [],
        { shouldDirty: false },
      );
      toast({ title: successMsg });
    } catch (err) {
      toast({
        title: "Action failed",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Draft -> Reviewal -> Submission flow */}
      <div className="flex items-stretch gap-2">
        <FlowCard label="Draft" status={draftStatus} color={draftColor} />
        <div className="flex items-center shrink-0">
          <ChevronRight className="w-5 h-5 text-muted-foreground" />
        </div>
        <FlowCard label="Reviewal" status={reviewStatus} color={reviewColor} />
        <div className="flex items-center shrink-0">
          <ChevronRight className="w-5 h-5 text-muted-foreground" />
        </div>
        <FlowCard
          label="Submission"
          status={submissionStatus}
          color={submissionColor}
        />
      </div>

      {id && (
        <div className="flex items-center justify-between gap-3 flex-wrap bg-muted/30 border border-border rounded-lg px-4 py-3">
          <p className="text-[11px] text-muted-foreground">
            {locked
              ? "This quotation has been submitted and is locked — request a revision to change it."
              : draftStatus !== "Complete"
                ? "Fill in Quotation No and Value to complete the Draft."
                : reviewStatus === "Pending"
                  ? "Waiting on Finance to review this quotation."
                  : reviewStatus === "Rejected"
                    ? "Rejected — edit the quotation, it will automatically go back to Pending review."
                    : submissionStatus !== "Complete"
                      ? "Reviewed — ready to submit to the client."
                      : "Submitted — awaiting client feedback."}
          </p>
          <div className="flex items-center gap-2">
            {draftStatus === "Complete" && reviewStatus !== "Complete" && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-red-600 border-red-300 hover:bg-red-50"
                  disabled={busy !== null}
                  onClick={() =>
                    runAction(
                      "quotation-review-reject",
                      "Quotation review rejected",
                    )
                  }
                >
                  {busy === "quotation-review-reject" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : null}
                  Reject
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  disabled={busy !== null}
                  onClick={() =>
                    runAction(
                      "quotation-review-accept",
                      "Quotation review accepted",
                    )
                  }
                >
                  {busy === "quotation-review-accept" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Check className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Accept Review
                </Button>
              </>
            )}
            {id && (
              <DocumentApprovalBar
                contractId={id}
                kind="quotation"
                showRevise={false}
              />
            )}
            {reviewStatus === "Complete" && submissionStatus !== "Complete" && (
              <Button
                type="button"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700"
                disabled={busy !== null}
                onClick={() =>
                  runAction("quotation-submit", "Quotation submitted")
                }
              >
                {busy === "quotation-submit" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Check className="w-3.5 h-3.5 mr-1.5" />
                )}
                Mark Submitted
              </Button>
            )}
            {submissionStatus === "Complete" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => {
                  // The reason is required by the server and stored on the
                  // revision. Asked for here rather than confirmed away,
                  // because a history that says only "R2 happened" is what
                  // this replaced.
                  const why = prompt(
                    `Why is the client asking for a revision?\n\nR${revision} is archived exactly as submitted and stays viewable; the quotation reopens as R${revision + 1}.`,
                  );
                  if (why && why.trim().length >= 3)
                    runAction(
                      "quotation-request-revision",
                      `Revision R${revision + 1} started`,
                      why.trim(),
                    );
                  else if (why !== null)
                    toast({
                      title: "A reason is required",
                      description: "Say what is changing, in a few words at least.",
                      variant: "destructive",
                    });
                }}
              >
                {busy === "quotation-request-revision" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : null}
                Client Requested Revision
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {nameLocked ? (
          <F label="Quotation No (QT)">
            <Input
              className="h-9 text-sm bg-muted/50 cursor-not-allowed"
              value={displayQuotationNo}
              readOnly
              disabled
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Locked once set — only a super admin can change the quotation
              number.
            </p>
          </F>
        ) : (
          <F label="Quotation No (QT)">
            <div className="flex gap-2">
              <Input
                className="h-9 text-sm flex-1"
                placeholder="e.g. QT-2404_0173"
                {...register("quotationNo")}
              />
              {srfReference && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={generatingNo}
                  onClick={handleGenerateQuotationNo}
                  className="shrink-0"
                >
                  {generatingNo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : null}
                  Generate
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Generate assigns the next running number automatically, or type
              one in directly.
            </p>
          </F>
        )}
        <F label="Quotation Date">
          <Input
            className="h-9 text-sm bg-muted/50 cursor-not-allowed"
            type="date"
            value={quotationDate ?? ""}
            readOnly={!canAmend}
            disabled={!canAmend}
            {...(canAmend ? register("quotationDate") : {})}
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            {canAmend
              ? "Manual override — normally set automatically when the quotation is created."
              : "Set automatically to the day this quotation was created."}
          </p>
        </F>
        <F label="Attention To" col2={true}>
          <Input
            className="h-9 text-sm"
            disabled={locked}
            {...register("quotationAttention")}
            placeholder="e.g. Zailin/Yakim/Zaidi"
          />
        </F>
      </div>

      {quotationRevisionHistory && quotationRevisionHistory.length > 0 && (
        <QuotationRevisionHistory
          history={quotationRevisionHistory}
          id={id}
          setValue={setValue}
        />
      )}

      <ManpowerRowsField
        control={control}
        setValue={setValue}
        sorPositions={sorPositions ?? []}
        parentManpower={parentManpower ?? []}
      />
      {contractId && sorContractId ? (
        <ProposalTable
          contractId={contractId}
          sorContractId={sorContractId}
          onTotalChange={onTotalChange}
          sorType={sorType}
          parentManpower={parentManpower}
        />
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          Save this SRF first, then add quotation line items from the parent
          contract's Schedule of Rates.
        </div>
      )}
      {contractId && isSupportServices && (
        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
          <div>
            <p className="text-sm font-medium">
              Show worker names on quotation
            </p>
            <p className="text-[11px] text-muted-foreground">
              On: each line shows the position and the individual worker's name.
              Off: position only, no names printed.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={quotationShowNames === false ? "outline" : "default"}
            onClick={() =>
              setValue?.("quotationShowNames", !(quotationShowNames ?? true), {
                shouldDirty: true,
              })
            }
          >
            {quotationShowNames === false ? "Names Hidden" : "Names Shown"}
          </Button>
        </div>
      )}
      {contractId && (
        <QuotationDocument
          contractId={contractId}
          parentContractId={parentContractId}
          quotationNo={displayQuotationNo}
          quotationDate={quotationDate}
          quotationAttention={quotationAttention}
          srfReference={srfReference}
          ctrNumber={ctrNumber}
          description={description}
          sorType={sorType}
          showWorkerNames={quotationShowNames ?? true}
        />
      )}
    </div>
  );
}

function Stage3({ register }: { register: Register }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp
        label="PO No"
        name="poNo"
        register={register}
        placeholder="e.g. 3400548549"
      />
      <Inp
        label="PO Focal"
        name="poFocal"
        register={register}
        placeholder="PO focal person"
      />
      <Inp
        label="PO Value (MYR)"
        name="poValue"
        register={register}
        type="number"
        placeholder="0.00"
      />
      <F label="PO Date">
        <Input className="h-9 text-sm" type="date" {...register("poDate")} />
      </F>
    </div>
  );
}

function Stage5({
  register,
  control,
  contractId,
  parentContractId,
  id,
  mcsDocStatus,
  setValue,
  sorType,
  srfDateStart,
  srfDateEnd,
  srfType,
  srfReference,
  invoiceStatus,
  parentManpower,
  manpowerRows,
}: {
  register: Register;
  control: Control;
  contractId?: number;
  parentContractId?: number | null;
  id?: number;
  mcsDocStatus?: string | null;
  /**
   * Parent roster — the claim's prorate calculator reads monthly salary from
   * it, and the quotation's Statutory Contribution calculator reads the age
   * (which sets the EPF rate and the SOCSO category).
   */
  parentManpower?: {
    name?: string | null;
    position: string;
    salary?: number | null;
    nric?: string | null;
    age?: number | null;
  }[];
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  sorType?: string | null;
  /** Printed on the Payroll Summary head; Support Services only. */
  srfReference?: string | null;
  /** Blocks the claim's "Send to invoice" once the invoice is approved. */
  invoiceStatus?: string | null;
  // Stage 1's job period and SRF type — they set the MCS's default month
  // and date range instead of it opening on the current month.
  srfDateStart?: string | null;
  srfDateEnd?: string | null;
  srfType?: string | null;
  /** Stage 1's registered manpower — the names the Direct SoR cost listing costs against. */
  manpowerRows?: {
    position: string;
    name?: string | null;
    pax?: number | null;
  }[];
}) {
  const isSupportServices = sorType === "Support Services SoR";
  const isDirectSor = usesCustomSor(sorType);
  const sorContractId = parentContractId || contractId;
  const { user } = useAuth();

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel
        label="Job Completed"
        name="jobCompleted"
        options={YES_NO}
        control={control}
      />
      <F label="TS From Worker (Date)">
        <Input
          className="h-9 text-sm"
          type="date"
          {...register("tsFromWorker")}
        />
      </F>
      {isSupportServices && (
        <Sel
          label="CWC Approval"
          name="cwcApproval"
          options={YES_NO}
          control={control}
        />
      )}

      {/* Direct SoR only, and deliberately above the Manpower Control Sheet:
          the sheet is what we bill the client for the month, this is what
          the same month costs us, and the two get read together when the
          sheet is approved. Its total is carried to Cost (MYR) on Stage 5. */}
      {isDirectSor && (
        <CostListingField
          control={control}
          setValue={setValue}
          manpowerRows={manpowerRows ?? []}
        />
      )}

      {/* Embedded Manpower Control Sheet Editor — Support Services
          contracts don't use this at all (no OCR timesheet workflow, no
          MCS document to approve), only CWC applies to them. */}
      {!isSupportServices && contractId && (
        <div className="sm:col-span-2">
          <MCSEditor
            contractId={contractId}
            sorContractId={sorContractId ?? undefined}
            sorType={sorType}
            srfDateStart={srfDateStart}
            srfDateEnd={srfDateEnd}
            srfType={srfType}
            // The stage box changes fields this form holds; write back
            // whichever it reports so the form shows and saves current values.
            onMcsStageChange={(r) => {
              const opts = { shouldDirty: false };
              if ("mcsDocStatus" in r)
                setValue?.("mcsDocStatus", r.mcsDocStatus ?? "", opts);
              if ("mcsApproved" in r)
                setValue?.("mcsApproved", !!r.mcsApproved, opts);
              if ("cwcApproval" in r)
                setValue?.("cwcApproval", r.cwcApproval ?? "", opts);
              if (r.srfSubmission)
                setValue?.("srfSubmission", r.srfSubmission, opts);
            }}
          />
        </div>
      )}

      {/* What Support Services gets instead of the MCS: the job completion
          claim (prefilled from the quoted manpower) and the Payroll Summary
          Report generated from it. This is what gives them per-line invoice
          figures, which they had no source for before. */}
      {isSupportServices && id && (
        <div className="sm:col-span-2">
          <SupportServicesClaim
            contractId={id}
            invoiceLocked={invoiceStatus === "Approved" && !canAmendContract(user)}
            srfReference={srfReference}
            parentManpower={parentManpower}
            // Approving the claim moves the SRF the same way approving a
            // Manpower Control Sheet does above, and the form's own fields
            // have to follow it — a cache invalidation cannot reach state
            // react-hook-form is holding. The server's answer is written
            // rather than assumed: an SRF already past Pending Invoice keeps
            // the status it had.
            onClaimApproved={(result) => {
              setValue?.("mcsDocStatus", result.mcsDocStatus ?? "Approved", {
                shouldDirty: false,
              });
              setValue?.("mcsApproved", true, { shouldDirty: false });
              if (result.srfSubmission)
                setValue?.("srfSubmission", result.srfSubmission, {
                  shouldDirty: false,
                });
            }}
          />
        </div>
      )}
    </div>
  );
}

function Stage5CWC({ record }: { record?: CWCContract }) {
  return (
    <div className="sm:col-span-2 mt-4">
      <CWCCertificate contract={record ?? {}} />
    </div>
  );
}

// Direct SoR contracts issue a Job Completion Ticket instead of a CWC, so
// Stage 5 renders one or the other. Everything on the ticket comes from the
// SRF, its PO and its accepted MCS Final Claim; the Contract Title is the one
// field that lives on the master contract rather than the SRF.
function buildJctRecord(
  record: FormValues & { mcsClaimValue?: number | null },
  contractId: number | undefined,
  contractTitle: string | null | undefined,
): JCTContract {
  return {
    contractId,
    runningNumber: record.runningNumber,
    srfReference: record.srfReference,
    client: record.client,
    plant: record.plant,
    subLocation: record.subLocation,
    requester: record.requester,
    contractTitle: contractTitle ?? record.description,
    description: record.description,
    poNo: record.poNo,
    poValue: record.poValue,
    dateStart: record.dateStart,
    dateEnd: record.dateEnd,
    tsFromWorker: record.tsFromWorker,
    remark: record.remark,
    mcsClaimValue: record.mcsClaimValue,
    invoiceAmount: record.invoiceAmount,
    quotationValue: record.quotationValue,
    docOtForm: record.docOtForm,
  };
}

function buildCwcRecord(
  record: FormValues & { mcsClaimValue?: number | null },
  claimTotal?: number | null,
  mcs?: { contractId?: number; usesMcs: boolean },
): CWCContract {
  return {
    contractId: mcs?.contractId,
    usesMcs: mcs?.usesMcs,
    claimTotal: claimTotal ?? null,
    srfReference: record.srfReference,
    description: record.description,
    dateEnd: record.dateEnd,
    tsFromWorker: record.tsFromWorker,
    ctrNumber: record.ctrNumber,
    poNo: record.poNo,
    mcsClaimValue: record.mcsClaimValue,
    invoiceAmount: record.invoiceAmount,
    quotationValue: record.quotationValue,
    contractorName: record.contractorName,
  };
}

function InvoiceRevisionHistory({
  history,
}: {
  history: {
    revision: number;
    invoiceNo: string | null;
    invoiceAmount: number | null;
    invoiceDate: string | null;
    archivedAt: string;
  }[];
}) {
  const [open, setOpen] = useState(false);
  if (history.length === 0) return null;
  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40"
      >
        <span>Previous revisions ({history.length})</span>
        <ChevronRight
          className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open && (
        <div className="divide-y divide-border border-t border-border">
          {history
            .slice()
            .reverse()
            .map((h) => (
              <div
                key={h.revision}
                className="px-3 py-2 text-xs flex items-center justify-between gap-3 bg-muted/20"
              >
                <span className="font-mono">
                  {h.invoiceNo || "—"}
                  {h.revision > 0 ? ` R${h.revision}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {h.invoiceDate || "—"}
                </span>
                <span className="font-medium">
                  {h.invoiceAmount != null
                    ? `MYR ${h.invoiceAmount.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                    : "—"}
                </span>
                <span className="text-muted-foreground">
                  Archived {new Date(h.archivedAt).toLocaleDateString()}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

const ICP_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ICP_REVENUE_LABEL: Record<string, string> = {
  approved_invoice: "approved invoice",
  invoice: "invoice",
  mcs_claim: "MCS final claim",
};

/**
 * Independent Contractor Payroll from HRMS, next to the SRF's own Cost and
 * never in place of it (Jason, 15 Dec 2026). Read only: HRMS owns the
 * payroll, and this is what it last sent (server lib/icpSrfCosts.ts).
 * Only Approved and Paid count as cost; In preparation is shown for HR's
 * benefit and counts for nothing. Hidden while presenting to a client.
 */
function IcpPayrollPanel({
  icp,
  fmt,
}: {
  icp: ContractIcpPayroll;
  fmt: (n: number | null, pct?: boolean) => string;
}) {
  const marginLow = icp.actualMargin != null && icp.actualMargin < 0.05;
  return (
    <div className="sm:col-span-2 rounded-lg border border-sky-300/60 bg-sky-50/60 dark:bg-sky-400/10 p-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">Independent Contractor Payroll (from HRMS)</p>
        <span className="text-xs rounded-full border px-2 py-0.5">
          Contractor Payroll: {icp.status}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div className="rounded border bg-background p-2">
          <p className="text-[10px] uppercase text-muted-foreground">Approved, not paid</p>
          <p className="font-bold">{fmt(icp.approved)}</p>
        </div>
        <div className="rounded border bg-background p-2">
          <p className="text-[10px] uppercase text-muted-foreground">Paid to contractors</p>
          <p className="font-bold">{fmt(icp.paid)}</p>
        </div>
        <div className="rounded border bg-background p-2">
          <p className="text-[10px] uppercase text-muted-foreground">
            ICP Cost (+{(icp.miscRate * 100).toFixed(0)}% misc)
          </p>
          <p className="font-bold">{icp.payrollCost > 0 ? fmt(icp.actualTotalCost) : "—"}</p>
        </div>
        <div className="rounded border bg-background p-2">
          <p className="text-[10px] uppercase text-muted-foreground">ICP Margin</p>
          <p className={`font-bold ${icp.actualMargin == null ? "" : marginLow ? "text-red-500" : "text-emerald-600"}`}>
            {icp.payrollCost <= 0
              ? "—"
              : icp.actualMargin == null
                ? "Not yet prepared"
                : fmt(icp.actualMargin, true)}
          </p>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {icp.revenueSource
          ? `Margin is measured against the ${ICP_REVENUE_LABEL[icp.revenueSource] ?? icp.revenueSource} (${fmt(icp.revenue)}).`
          : "Margin shows once the SRF claim is plotted: an approved invoice, an invoice or the MCS final claim."}
        {icp.preparing > 0 && ` ${fmt(icp.preparing)} is still being prepared in HRMS and is not counted yet.`}
        {marginLow && " Below the 5% margin floor."}
      </p>
      {icp.groups.length > 0 && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1">HRMS payroll group</th>
              <th>Month</th>
              <th className="text-right">Workers</th>
              <th className="text-right">Approved</th>
              <th className="text-right">Paid</th>
            </tr>
          </thead>
          <tbody>
            {icp.groups.map((g) => (
              <tr key={g.groupId} className="border-t">
                <td className="py-1">
                  {g.reference}
                  {g.additional && (
                    <span className="ml-1 rounded bg-amber-100 dark:bg-amber-400/20 px-1 text-[10px]">
                      additional payment
                    </span>
                  )}
                </td>
                <td>{ICP_MONTHS[g.month - 1]} {g.year}</td>
                <td className="text-right">{g.workers}</td>
                <td className="text-right">{fmt(Number(g.approved))}</td>
                <td className="text-right">{fmt(Number(g.paid))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Stage6({
  register,
  control,
  id,
  parentContractId,
  contractId,
  quotationValue,
  mcsClaimValue,
  setValue,
  ctrNumber,
  invoiceNo,
  invoiceDate,
  srfReference,
  poNo,
  description,
  quotationAttention,
  computed,
  profitabilityError,
  retryProfitability,
  costLockedBy,
  invoiceStatus,
  invoiceRevision,
  invoiceRevisionHistory,
  sorType,
  parentManpower,
  icpPayroll,
}: {
  register: Register;
  control: Control;
  id?: number;
  parentContractId?: number | null;
  contractId?: number;
  quotationValue?: number | null;
  mcsClaimValue?: number | null;
  setValue?: (name: keyof FormValues, value: any, options?: any) => void;
  /** The SRF's own CTR Code, printed on the invoice as Contract No. */
  ctrNumber?: string | null;
  invoiceNo?: string | null;
  invoiceDate?: string | null;
  srfReference?: string | null;
  poNo?: string | null;
  description?: string | null;
  quotationAttention?: string | null;
  profitabilityError?: string;
  retryProfitability?: () => void;
  computed: {
    totalCost: number | null;
    profit: number | null;
    margin: number | null;
    managementFee?: number | null;
    assignedCost?: number | null;
  };
  /**
   * Where Cost comes from when it is not typed in.
   * "listing" — Direct SoR, totalling the Stage 4 cost listing.
   * "payroll" — Support Services SoR, totalling the Payroll Summary Report.
   * null      — no source; Cost is an ordinary editable field.
   */
  costLockedBy?: "listing" | "payroll" | "mcs" | null;
  invoiceStatus?: string | null;
  invoiceRevision?: number | null;
  invoiceRevisionHistory?:
    | {
        revision: number;
        invoiceNo: string | null;
        invoiceAmount: number | null;
        invoiceDate: string | null;
        archivedAt: string;
      }[]
    | null;
  sorType?: string | null;
  parentManpower?: { id: number; name?: string | null; position: string }[];
  /** HRMS Independent Contractor Payroll on this SRF; see IcpPayrollPanel. */
  icpPayroll?: ContractIcpPayroll | null;
}) {
  const sorContractId = parentContractId || contractId;
  const { user } = useAuth();
  const { toast } = useToast();
  const canAmend = canAmendContract(user);
  const isSupportServices = sorType === "Support Services SoR";
  const status = invoiceStatus || "Draft";
  const revision = invoiceRevision || 0;
  // Finalise and Approve both lock the invoice, for everyone; Revise is the
  // way back in (the server enforces the same).
  const locked = status !== "Draft";
  const nameLocked = locked || (!!invoiceNo && !canAmend);
  const invoiceAmount = useWatch({ control, name: "invoiceAmount" as any });
  const { presenting } = usePresentationMode();
  const fmt = (n: number | null, pct?: boolean) =>
    n == null
      ? "—"
      : pct
        ? (n * 100).toFixed(2) + "%"
        : "MYR " +
          n.toLocaleString("en-MY", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });

  return (
    <div className="space-y-5">
      {/* Import / Finalise / Approve / Revise live in the InvoiceStageBox
          above Our Invoice No — the one place the invoice's status moves. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* The cost inputs themselves — hidden, not just disabled, while
            presenting to a client: an empty box labelled "Cost" still says
            what is being tracked. The figures they feed (Total Cost, Profit,
            Margin) drop out of the row below at the same time. */}
        {presenting || isSupportServices ? null : costLockedBy ? (
          <F label="Cost (MYR)">
            <Controller
              name="cost"
              control={control}
              render={({ field }) => (
                <Input
                  className="h-9 text-sm bg-muted/50 cursor-not-allowed"
                  value={
                    field.value == null
                      ? ""
                      : Number(field.value).toLocaleString("en-MY", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })
                  }
                  placeholder="0.00"
                  readOnly
                  disabled
                />
              )}
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {costLockedBy === "mcs"
                ? "Locked — the Final Cost accepted on the Manpower Control Sheet. Click Revise Cost there to change it."
                : costLockedBy === "payroll"
                  ? "Locked — totals the Total Cost column of the Payroll Summary Report. Edit the payroll figures there to change it."
                  : "Locked — totals the Cost Listing entered in Stage 4. Edit the listing there to change it."}
            </p>
          </F>
        ) : (
          <Inp
            label="Cost (MYR)"
            name="cost"
            register={register}
            type="number"
            placeholder="0.00"
            disabled={locked}
          />
        )}
        {!presenting && !isSupportServices && (
          <Inp
            label="Misc Cost Rate (e.g. 0.10 = 10%)"
            name="miscCost"
            register={register}
            type="number"
            placeholder="0.10"
            disabled={locked}
          />
        )}
        {isSupportServices && !presenting && (
          <div className="sm:col-span-2 rounded-lg border bg-muted/30 p-3 space-y-1 text-sm">
            {profitabilityError && (
              <div role="alert" className="text-destructive">
                <p>{profitabilityError}</p>
                <Button type="button" variant="outline" size="sm" onClick={retryProfitability}>
                  Retry cost calculation
                </Button>
              </div>
            )}
            <p className="font-medium">
              Management Fee: {fmt(computed.managementFee ?? null)}
            </p>
            <p className="text-xs text-muted-foreground">
              Assigned Cost: {fmt(computed.assignedCost ?? null)}
            </p>
            <p className="text-xs text-muted-foreground">
              Total Cost = Basic Salary + Statutory Contribution + All OT + Assigned Cost.
              Total Profit = (Total Cost + Management Fee) − Total Cost.
              Margin = Total Profit / (Total Cost + Total Profit).
            </p>
            {computed.totalCost === 0 && computed.profit === 0 && (
              <p className="text-xs text-muted-foreground">
                Total cost plus total profit is zero; margin is not calculated.
              </p>
            )}
          </div>
        )}
        <div className="sm:col-span-2 grid grid-cols-4 gap-3 mb-1">
          {[
            {
              label: "Final Claim Amount",
              val: fmt(mcsClaimValue ?? null),
              color: "text-blue-600",
              desc: isSupportServices
                ? "Totalled from the Stage 4 job completion claim"
                : "Accepted from the Manpower Control Sheet's Final Claim panel",
            },
            { label: "Total Cost", val: fmt(computed.totalCost), secret: true },
            {
              label: "Profit",
              secret: true,
              val: fmt(computed.profit),
              color:
                computed.profit != null
                  ? computed.profit >= 0
                    ? "text-emerald-600"
                    : "text-red-500"
                  : "",
            },
            {
              label: "Margin %",
              secret: true,
              val: fmt(computed.margin, true),
              color:
                computed.margin != null
                  ? computed.margin >= 0
                    ? "text-emerald-600"
                    : "text-red-500"
                  : "",
            },
          ]
            // Cost, profit and margin come off the screen while presenting to
            // a client; the Final Claim Amount beside them is what the client
            // is billed and stays.
            .filter((c) => !((c as { secret?: boolean }).secret && presenting))
            .map((c) => (
            <div
              key={c.label}
              className="bg-muted/40 border border-border rounded-lg p-3 text-center"
            >
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">
                {c.label}
              </p>
              <p className={`font-bold text-sm ${c.color ?? ""}`}>{c.val}</p>
              {c.desc && (
                <p className="text-[10px] text-muted-foreground mt-1">
                  {c.desc}
                </p>
              )}
            </div>
          ))}
        </div>
        {!presenting && icpPayroll && <IcpPayrollPanel icp={icpPayroll} fmt={fmt} />}
        {id && (
          <InvoiceStageBox
            contractId={id}
            currentFields={() => ({
              invoiceNo: invoiceNo ?? null,
              invoiceDate: invoiceDate ?? null,
            })}
            onRecord={(r) => {
              if (!setValue) return;
              const opts = { shouldDirty: false };
              setValue("invoiceStatus", r.invoiceStatus, opts);
              setValue("invoiceApproved", !!r.invoiceApproved, opts);
              setValue("invoiceRevision", r.invoiceRevision, opts);
              setValue(
                "invoiceRevisionHistory",
                r.invoiceRevisionHistory ?? [],
                opts,
              );
              setValue("invoiceAmount", r.invoiceAmount, opts);
              setValue("invoiceDate", r.invoiceDate ?? "", opts);
              setValue("invoiceNo", r.invoiceNo ?? "", opts);
              if (r.srfSubmission)
                setValue("srfSubmission", r.srfSubmission, opts);
            }}
          />
        )}
        {nameLocked ? (
          <F label="Our Invoice No">
            <Input
              className="h-9 text-sm bg-muted/50 cursor-not-allowed"
              value={(invoiceNo || "") + (revision > 0 ? ` R${revision}` : "")}
              readOnly
              disabled
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              {locked
                ? "Locked with the invoice — Revise to change it."
                : "Locked once set — only a super admin can change the invoice number."}
            </p>
          </F>
        ) : (
          <Inp
            label="Our Invoice No"
            name="invoiceNo"
            register={register}
            placeholder="e.g. INV-2404_0061"
          />
        )}
        <F label="Invoice Date">
          <Input
            className="h-9 text-sm"
            type="date"
            disabled={locked}
            {...register("invoiceDate")}
          />
        </F>
        <div className="sm:col-span-2">
          <F label="Invoice Amount (MYR)">
            <Input
              className="h-9 text-sm bg-muted/50 cursor-not-allowed"
              value={
                invoiceAmount != null && invoiceAmount !== ""
                  ? Number(invoiceAmount).toLocaleString("en-MY", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })
                  : ""
              }
              placeholder="0.00"
              readOnly
              disabled
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              The total of the invoice line items, set by Import from the job
              completion document.
            </p>
          </F>
        </div>
        <div className="sm:col-span-2">
          <F label="Remark">
            <Textarea
              className="text-sm resize-none"
              rows={2}
              {...register("invoiceRemark")}
              placeholder="Any notes about this invoice…"
            />
          </F>
        </div>
      </div>
      {invoiceRevisionHistory && invoiceRevisionHistory.length > 0 && (
        <InvoiceRevisionHistory history={invoiceRevisionHistory} />
      )}
      {contractId && sorContractId ? (
        <ProposalTable
          contractId={contractId}
          sorContractId={sorContractId}
          variant="invoice"
          sorType={sorType}
          parentManpower={parentManpower}
        />
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          Save this SRF first, then add invoice line items from the parent
          contract's Schedule of Rates.
        </div>
      )}
      {contractId && (
        <InvoiceDocument
          contractId={contractId}
          parentContractId={parentContractId}
          ctrNumber={ctrNumber}
          invoiceNo={invoiceNo}
          invoiceDate={invoiceDate}
          srfReference={srfReference}
          poNo={poNo}
          description={description}
          quotationAttention={quotationAttention}
          sorType={sorType}
        />
      )}
    </div>
  );
}

function Stage9({
  register,
  control,
  contractId,
  srfSubmission,
  srfClosureDate,
  closureDateLocked,
  expectedPayment,
  scSubmissionDate,
  erpDate,
  paymentStatus,
  actualPoNo,
  actualPoAmount,
}: {
  register: Register;
  control: Control;
  contractId?: number;
  srfSubmission?: string | null;
  srfClosureDate?: string | null;
  closureDateLocked?: boolean;
  expectedPayment?: string | null;
  scSubmissionDate?: string | null;
  erpDate?: string | null;
  paymentStatus?: string | null;
  /** The PO as it stands at submission — see the pre-submission card below. */
  actualPoNo?: string | null;
  actualPoAmount?: number | null;
}) {
  const submissionDone = srfSubmission === "Complete";
  const submissionReturned = srfSubmission === "Returned";
  const closureDated = !!srfClosureDate;
  const scDone = !!scSubmissionDate;
  // The service confirmation is what gets billed against the PO, so the PO it
  // will be billed against has to exist first. Both halves are required: an
  // amount with no number cannot be matched to anything on the client's side,
  // and a number with no amount tells the accrual report nothing.
  const actualPoDone =
    !!actualPoNo?.trim() && actualPoAmount != null && Number(actualPoAmount) > 0;
  const erpDone = !!erpDate;
  const paidDone = paymentStatus === "Received Payment";
  const [printing, setPrinting] = useState(false);
  const handlePrint = async () => {
    if (!contractId) return;
    setPrinting(true);
    await printAllDocuments(contractId);
    setPrinting(false);
  };

  const cardClass = (done: boolean) =>
    `rounded-xl border p-4 flex-1 transition-colors ${
      done
        ? "border-emerald-400 bg-card shadow-[0_0_0_3px_rgba(16,185,129,0.25)]"
        : "border-border bg-card"
    }`;

  return (
    <div className="space-y-4">
      <div className={cardClass(submissionDone)}>
        <div className="flex items-center gap-1.5 mb-2">
          {submissionDone && <Check className="w-4 h-4 text-emerald-600" />}
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            SRF Submission Status
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Sel
            label="Status"
            name="srfSubmission"
            options={SRF_SUBMISSION_STATUSES}
            control={control}
          />
          <F label="Closure Date">
            <Input
              className="h-9 text-sm"
              type="date"
              readOnly={closureDateLocked}
              title={closureDateLocked ? "The first closure date is permanent." : undefined}
              {...register("srfClosureDate")}
            />
          </F>
          <F label="Return Close Date">
            <Controller
              name="returnCloseDate"
              control={control}
              render={({ field }) => (
                <Input
                  className="h-9 text-sm"
                  type={field.value ? "date" : "text"}
                  placeholder="No return closure date"
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  onBlur={(event) => {
                    field.onBlur();
                    if (!event.target.value) event.target.type = "text";
                  }}
                  onFocus={(event) => { event.target.type = "date"; }}
                />
              )}
            />
          </F>
        </div>
        <p className="text-[11px] text-muted-foreground mt-1.5">
          {submissionReturned
            ? "Returned by the client. Fix the SRF before marking it Complete again."
            : submissionDone
              ? closureDated
                ? "Complete \u2014 reported as closed in the week of this date."
                : "Complete \u2014 enter the closure date so this SRF is reported in the right week."
              : "Marked complete once set to \u201cComplete\u201d. The closure date fills in automatically then and is permanent once saved."}
        </p>
        <p className="text-[11px] text-muted-foreground mt-1.5">
          Return Close Date records when a returned SRF is closed again.
        </p>
      </div>
      <div className={cardClass(actualPoDone)}>
        <div className="flex items-center gap-1.5 mb-2">
          {actualPoDone && <Check className="w-4 h-4 text-emerald-600" />}
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Pre-submission PO
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Inp
            label="PO Number"
            name="actualPoNo"
            register={register}
            placeholder="e.g. 3400548549"
          />
          <Inp
            label="PO Amount (MYR)"
            name="actualPoAmount"
            register={register}
            type="number"
            placeholder="0.00"
          />
        </div>
        <p className="text-[11px] text-muted-foreground mt-1.5">
          {actualPoDone
            ? "Complete — this amount is the Actual PO on the accrual report."
            : "The PO this SRF will actually be billed against. Required before the SC Submission Date, and it is what the accrual report shows as Actual PO."}
        </p>
      </div>
      <div className="flex items-stretch gap-2">
        <div className={cardClass(scDone)}>
          <div className="flex items-center gap-1.5 mb-2">
            {scDone && <Check className="w-4 h-4 text-emerald-600" />}
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              SC Submission Date
            </p>
          </div>
          <F label="SC Date">
            <Input
              className={`h-9 text-sm ${!actualPoDone && !scDone ? "bg-muted/50 cursor-not-allowed" : ""}`}
              type="date"
              // Blocked until the PO above is filled in. The server refuses
              // the same write, so a second tab or a stale page cannot get
              // an SC date in without one either.
              disabled={!actualPoDone && !scDone}
              {...register("scSubmissionDate")}
            />
          </F>
          <p className="text-[11px] text-muted-foreground mt-1.5">
            {scDone
              ? "Complete"
              : actualPoDone
                ? "Marked complete once a date is entered."
                : "Fill in the pre-submission PO number and amount first."}
          </p>
        </div>

        <div className="flex items-center justify-center shrink-0">
          <ChevronRight className="w-5 h-5 text-muted-foreground" />
        </div>

        <div className={cardClass(erpDone)}>
          <div className="flex items-center gap-1.5 mb-2">
            {erpDone && <Check className="w-4 h-4 text-emerald-600" />}
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Sent for Payment Date
            </p>
          </div>
          <F label="Sent for Payment Date">
            <Input
              className="h-9 text-sm"
              type="date"
              {...register("erpDate")}
            />
          </F>
          <p className="text-[11px] text-muted-foreground mt-1.5">
            {erpDone
              ? `Status: ${paymentStatus || "Sent for Payment"}`
              : "Expected Payment Date fills in and status moves to Sent for Payment (from blank or Processing) once entered."}
          </p>
        </div>

        <div className="flex items-center justify-center shrink-0">
          <ChevronRight className="w-5 h-5 text-muted-foreground" />
        </div>

        <div className={cardClass(paidDone)}>
          <div className="flex items-center gap-1.5 mb-2">
            {paidDone && <Check className="w-4 h-4 text-emerald-600" />}
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Receive Payment Date
            </p>
          </div>
          <F label="Expected Payment Date">
            <Input
              className="h-9 text-sm bg-muted/50 cursor-not-allowed"
              type="date"
              value={expectedPayment ?? ""}
              readOnly
              disabled
            />
          </F>
          <Sel
            label="Payment Status"
            name="paymentStatus"
            options={PAYMENT_STATUSES}
            control={control}
          />
          <p className="text-[11px] text-muted-foreground mt-1.5">
            {paidDone
              ? "Complete"
              : "Processing → Sent for Payment → Received Payment. Received Payment is set manually once payment actually arrives — it never changes on its own, even after the expected date passes."}
          </p>
        </div>
      </div>

      {contractId && (
        <div className="pt-2 border-t border-border mt-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
            Print Package
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={printing}
            onClick={handlePrint}
            className="gap-2 border-primary text-primary hover:bg-primary/10"
          >
            <Printer className="w-4 h-4" />
            {printing ? "Preparing…" : "Print All Attached Documents"}
          </Button>
          <p className="text-[11px] text-muted-foreground mt-2">
            Opens a print-ready page with all documents (SRF form, quotation,
            PO, timesheets, Manpower Control Sheet/CWC, invoice) grouped by
            category.
          </p>
        </div>
      )}
    </div>
  );
}

function Stage10({
  register,
  control,
}: {
  register: Register;
  control: Control;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel
        label="Priority"
        name="remarkPriority"
        options={PRIORITIES}
        control={control}
      />
      <div className="hidden sm:block" />
      <F label="Remarks" col2={true}>
        <Textarea
          className="text-sm resize-none"
          rows={4}
          {...register("remark")}
          placeholder="Any additional remarks…"
        />
      </F>
      <p className="sm:col-span-2 text-[11px] text-muted-foreground">
        This stage is optional — it never blocks completion. An SRF is
        considered complete once Stage 7 (Payment) is done.
      </p>
    </div>
  );
}

// ─── Stage Navigator ───────────────────────────────────────────────────────────
type StageStatus = "done" | "current" | "pending" | "optional";

function StageNav({
  active,
  stageStatuses,
  onSelect,
}: {
  active: number;
  stageStatuses: StageStatus[];
  onSelect: (id: number) => void;
}) {
  return (
    <nav className="flex flex-col gap-1">
      {STAGES.map((s, i) => {
        const status = stageStatuses[i];
        const isActive = s.id === active;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onSelect(s.id)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all ${isActive ? "bg-primary/10 border border-primary/20" : "hover:bg-muted border border-transparent"}`}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold transition-colors ${
                status === "done"
                  ? "bg-primary text-primary-foreground"
                  : status === "current"
                    ? "bg-primary/15 border-2 border-primary text-primary"
                    : status === "optional"
                      ? "bg-muted border-2 border-dashed border-border text-muted-foreground"
                      : "bg-muted border-2 border-border text-muted-foreground"
              }`}
            >
              {status === "done" ? (
                <Check className="w-3.5 h-3.5" />
              ) : s.optional ? (
                <MessageSquare className="w-3.5 h-3.5" />
              ) : (
                s.id
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p
                className={`text-sm font-medium leading-none truncate ${isActive ? "text-primary" : status === "pending" || status === "optional" ? "text-muted-foreground" : "text-foreground"}`}
              >
                {s.name}
                {s.optional && (
                  <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                    (optional)
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                {s.desc}
              </p>
            </div>
            {isActive && (
              <ChevronRight className="w-3.5 h-3.5 text-primary shrink-0" />
            )}
          </button>
        );
      })}
    </nav>
  );
}

// How a host renders this form inside its own page instead of on its own
// route — see ContractWorkspace, which opens SRFs in a full-screen overlay so
// the SRF table underneath keeps its filters, sort and scroll position. When
// `embed` is absent the form behaves exactly as the /contracts/:id/edit and
// /contracts/new routes always have: it reads the record from the URL and
// navigates on its own.
export type ContractFormEmbed = {
  // Which record to show, independent of the route.
  recordId: number | "new";
  // Parent for a new child SRF; ignored for an existing record.
  parentId?: number | null;
  // Every way out of the form — the back/close button and a successful
  // delete. The host decides what closing lands on.
  onClose: (reason: "back" | "deleted") => void;
  // Swap onto a different record without closing — after the first save of a
  // new record, and after a partial claim spawns one.
  onOpenRecord: (id: number) => void;
};

// ─── Main Component ────────────────────────────────────────────────────────────
export default function ContractForm({ embed }: { embed?: ContractFormEmbed }) {
  const params = useParams();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { user: currentUser } = useAuth();

  const routeIsNew = !params.id || params.id === "new" || params.id === "edit";
  const isNew = embed ? embed.recordId === "new" : routeIsNew;
  const id = embed
    ? embed.recordId === "new"
      ? null
      : embed.recordId
    : routeIsNew
      ? null
      : parseInt(params.id!);
  const searchParams = new URLSearchParams(search);
  // Embedded, the host owns the URL — the parent comes down as a prop rather
  // than out of a query string that belongs to the host's own page.
  const parentId = !isNew
    ? null
    : embed
      ? embed.parentId != null
        ? String(embed.parentId)
        : null
      : searchParams.get("parentId");

  // The single exit point. Embedded, leaving means closing the overlay; the
  // host decides where that lands, and the page behind it never unmounted.
  // Nothing here autosaves, and leaving discards whatever was typed — which
  // is easy to do by accident now that closing is a single click on top of
  // the page you came from, so an unsaved form asks first.
  const exitTo = (path: string, reason: "back" | "deleted" = "back") => {
    if (
      reason === "back" &&
      hasUnsavedEdits &&
      !confirm(
        "This record has changes that haven't been saved. Leave without saving them?",
      )
    )
      return;
    if (embed) embed.onClose(reason);
    else setLocation(path);
  };
  // Point the form at another record, staying inside the overlay if embedded.
  const openRecord = (recordId: number) => {
    if (embed) embed.onOpenRecord(recordId);
    else setLocation(`/contracts/${recordId}/edit`);
  };

  // Live-edit awareness — this form holds react-hook-form state that the
  // person may be mid-edit on. The whole-record lock below guarantees
  // nobody else can be actively editing this SRF at the same time, so an
  // incoming update can only be this same person's own other tab, or a
  // super admin override — both are genuinely newer, valid data. Rather
  // than resetting the entire form (which would disrupt whatever field is
  // currently focused), only the specific plain fields the SRF list table
  // can itself edit are merged in live; workflow fields driven by wizard
  // action buttons (quotation/invoice review-submit-approve state,
  // revision history) and server-computed fields are left alone here —
  // those already refresh correctly through their own dedicated paths.
  const LIST_SYNCED_FIELDS: (keyof FormValues)[] = [
    "runningNumber",
    "quotationNo",
    "quotationValue",
    "quotationDate",
    "poNo",
    "poValue",
    "poDate",
    "initialPoValue",
    "srfDate",
    "type",
    "jobType",
    "section",
    "sectionFreeText",
    "description",
    "requester",
    "dateStart",
    "dateEnd",
    "jobCompleted",
    "tsFromWorker",
    "mcsDocStatus",
    "cwcApproval",
    "srfSubmission",
    "srfClosureDate",
    "returnCloseDate",
    "invoiceNo",
    "invoiceDate",
    "invoiceAmount",
    "scSubmissionDate",
    "cost",
    "miscCost",
    "erpDate",
    "paymentStatus",
    "remark",
    "remarkPriority",
  ];
  const [liveUpdateNotice, setLiveUpdateNotice] = useState<string | null>(null);
  // Whole-record hard lock — whoever opens this record first holds it
  // until they leave. Everyone else's form goes read-only, with a clear
  // banner naming who has it. null = not yet known (assume unlocked while
  // waiting for the server's initial lock-status reply, rather than
  // flashing a false "locked" state for a moment on every page load).
  const [lockedBy, setLockedBy] = useState<RealtimeUser | null>(null);
  useContractRealtime(id, {
    onUpdate: (row, updatedBy) => {
      for (const field of LIST_SYNCED_FIELDS) {
        if (field in row) {
          setValue(field, (row as any)[field], { shouldDirty: false });
        }
      }
      if (updatedBy && updatedBy.id !== currentUser?.id) {
        setLiveUpdateNotice(
          `${updatedBy.firstName} ${updatedBy.lastName} just updated this record — the fields above have refreshed live.`,
        );
      }
    },
    onLockChange: (status) => {
      setLockedBy(status.locked && !status.isMine ? status.holder : null);
    },
  });
  const isLocked = !!lockedBy && !isContractSuperAdmin(currentUser);

  const urlStage = searchParams.get("stage");
  const [activeStage, setActiveStage] = useState<number>(() => {
    const s = urlStage ? parseInt(urlStage) : NaN;
    return s >= 1 && s <= TOTAL_STAGES ? s : 1;
  });
  // Once the user opens Stage 5, keep MCSEditor mounted (just hidden) on later stage
  // switches instead of unmounting it — see the render block below for why.
  const visitedStage5 = useRef(activeStage === 4);
  useEffect(() => {
    if (activeStage === 4) visitedStage5.current = true;
  }, [activeStage]);
  const [pendingByCategory, setPendingByCategory] = useState<
    Record<string, File[]>
  >({});

  const { data: record, isLoading } = useGetContract(id as number, {
    query: {
      enabled: !isNew && !!id,
      queryKey: getGetContractQueryKey(id as number),
    },
  });

  // Load the parent contract for both new child SRFs (to inherit CTR number)
  // and existing ones (to lock Plant/Client/Section to the parent's values).
  const parentNum = parentId ? Number(parentId) : null;
  const effectiveParentId = isNew
    ? parentNum
    : (record?.parentContractId ?? null);
  const { data: parentContract } = useGetContract(effectiveParentId as number, {
    query: {
      enabled: !!effectiveParentId,
      queryKey: getGetContractQueryKey(effectiveParentId as number),
    },
  });
  // Active manpower roster under the parent contract — used by Stage 1's
  // "Assigned Manpower" picker when this SRF's Type is "Monthly Manpower".
  const { data: parentManpower } = useGetManpowerByContract(
    effectiveParentId as number,
    {
      query: {
        enabled: !!effectiveParentId,
        queryKey: ["manpower", effectiveParentId],
      },
    },
  );
  // Schedule of Rates under the parent contract — Manpower Position options
  // for the manpower rows table (Stage 1 and Stage 2).
  const { data: parentSor } = useGetSorByContract(effectiveParentId as number, {
    query: {
      enabled: !!effectiveParentId,
      queryKey: ["sor", effectiveParentId],
    },
  });
  const sorPositions = useMemo(
    () =>
      Array.from(
        new Set(
          (parentSor ?? []).map((s: any) => s.itemDescription).filter(Boolean),
        ),
      ) as string[],
    [parentSor],
  );

  const createMutation = useCreateContract();
  const updateMutation = useUpdateContract();
  const deleteMutation = useDeleteContract();

  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setValue,
    getValues,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY,
  });

  // What counts as an unsaved change, for the exit guard above. Not
  // `isDirty`: react-hook-form derives that by deep-comparing the whole form
  // against the values it was last reset to, so every field the app fills in
  // for you — scStatus, invoice amount and date, quotation date — flipped it
  // on load, before anyone had touched anything. dirtyFields only carries
  // writes that asked to be marked dirty, which are the user-driven ones.
  const hasUnsavedEdits = Object.keys(dirtyFields).length > 0;

  const initializedFor = useRef<number | null | "new">(null);

  // Only fetched when creating a brand new SRF under a parent contract —
  // used purely to suggest the next running number below.
  const siblingsForSuggestion = useGetContractChildren(
    parentId ? Number(parentId) : (0 as number),
    {
      query: {
        enabled: isNew && !!parentId,
        queryKey: getGetContractChildrenQueryKey(
          parentId ? Number(parentId) : 0,
        ),
      },
    },
  );

  useEffect(() => {
    if (isNew && initializedFor.current !== "new") {
      initializedFor.current = "new";
      reset({ ...EMPTY, parentContractId: parentId ? Number(parentId) : null });
      const s = urlStage ? parseInt(urlStage) : NaN;
      setActiveStage(s >= 1 && s <= TOTAL_STAGES ? s : 1);
      setPendingByCategory({});
    } else if (record && !isNew && initializedFor.current !== id) {
      initializedFor.current = id;
      const vals: FormValues = {
        ...EMPTY,
        ...record,
        parentContractId: record.parentContractId ?? null,
        ctrNumber: record.ctrNumber ?? "",
        contractorName: record.contractorName ?? "",
        subLocation: record.subLocation ?? "",
        srfReference: record.srfReference ?? "",
        runningNumber: record.runningNumber ?? "",
        type: record.type ?? "",
        quotationNo: record.quotationNo ?? "",
        quotationDate: record.quotationDate ?? "",
        quotationAttention: record.quotationAttention ?? "",
        quotationShowNames: record.quotationShowNames ?? true,
        isAdditionalSrf: record.isAdditionalSrf ?? false,
        poNo: record.poNo ?? "",
        poFocal: record.poFocal ?? "",
        poDate: record.poDate ?? "",
        actualPoNo: record.actualPoNo ?? "",
        actualPoAmount: record.actualPoAmount ?? null,
        srfDate: record.srfDate ?? "",
        loaDate: record.loaDate ?? "",
        contractStartDate: record.contractStartDate ?? "",
        contractEndDate: record.contractEndDate ?? "",
        acv: record.acv ?? null,
        sorType: record.sorType ?? "Fixed SoR",
        acvTopups: record.acvTopups ?? [],
        manpowerDetails: record.manpowerDetails ?? "",
        otEstimation: record.otEstimation ?? false,
        manpowerRows: record.manpowerRows ?? [],
        costListing: record.costListing ?? [],
        quotationStatus: record.quotationStatus ?? "Draft",
        quotationReviewStatus: record.quotationReviewStatus ?? "Pending",
        quotationSubmissionStatus:
          record.quotationSubmissionStatus ?? "Pending",
        quotationRevision: record.quotationRevision ?? 0,
        quotationRevisionHistory: record.quotationRevisionHistory ?? [],
        invoiceStatus: record.invoiceStatus ?? "Draft",
        invoiceRevision: record.invoiceRevision ?? 0,
        invoiceRevisionHistory: record.invoiceRevisionHistory ?? [],
        dateStart: record.dateStart ?? "",
        dateEnd: record.dateEnd ?? "",
        contractOwners: record.contractOwners ?? [],
        sectionsV2: record.sectionsV2 ?? [],
        sectionFreeText: record.sectionFreeText ?? "",
        tsFromWorker: record.tsFromWorker ?? "",
        invoiceDate: record.invoiceDate ?? "",
        srfClosureDate: record.srfClosureDate ?? "",
        returnCloseDate: record.returnCloseDate ?? "",
        scSubmissionDate: record.scSubmissionDate ?? "",
        erpDate: record.erpDate ?? "",
        expectedPayment: record.expectedPayment ?? "",
        paymentTermDays:
          record.paymentTermDays == null
            ? null
            : Number(record.paymentTermDays),
        scStatus: record.scStatus ?? "",
        remark: record.remark ?? "",
        invoiceRemark: record.invoiceRemark ?? "",
        remarkPriority: record.remarkPriority ?? "",
        // Approval / checklist gates (booleans default false server-side)
        mcsApproved: record.mcsApproved ?? false,
        invoiceApproved: record.invoiceApproved ?? false,
        mcsHasOt: record.mcsHasOt ?? false,
        mcsClaimValue: record.mcsClaimValue ?? null,
        docTimesheet: record.docTimesheet ?? false,
        docAttendance: record.docAttendance ?? false,
        docOtForm: record.docOtForm ?? false,
        subSrfForm: record.subSrfForm ?? false,
        subCwc: record.subCwc ?? false,
        subMcs: record.subMcs ?? false,
        subInvoice: record.subInvoice ?? false,
        subSupportingDocs: record.subSupportingDocs ?? false,
        subOtForm: record.subOtForm ?? false,
        subTransmittal: record.subTransmittal ?? false,
        cancelled: record.cancelled ?? false,
      };
      reset(vals);
      const s = urlStage ? parseInt(urlStage) : NaN;
      setActiveStage(
        s >= 1 && s <= TOTAL_STAGES
          ? s
          : detectCurrentStage({
              ...vals,
              // Same rule as effectiveSorType below: the parent's type for an
              // SRF, the record's own for a master contract.
              sorType: vals.parentContractId
                ? parentContract?.sorType
                : vals.sorType,
            }),
      );
    }
  }, [record, isNew, id, reset, parentContract?.sorType]);

  // Suggest the next running number for a brand new SRF — highest whole
  // number among the parent's existing SRFs, plus one. Only touches the
  // field while it's still empty, so it never overwrites something the
  // person already typed (e.g. if they started typing before this loads).
  useEffect(() => {
    if (!isNew || !parentId || !siblingsForSuggestion.data) return;
    if (getValues("runningNumber")) return;
    let maxWhole = 0;
    for (const s of siblingsForSuggestion.data as {
      runningNumber?: string | null;
    }[]) {
      if (!s.runningNumber) continue;
      const whole = parseInt(s.runningNumber.split(".")[0], 10);
      if (Number.isFinite(whole) && whole > maxWhole) maxWhole = whole;
    }
    setValue("runningNumber", String(maxWhole + 1), { shouldDirty: false });
  }, [isNew, parentId, siblingsForSuggestion.data, getValues, setValue]);

  // mcsClaimValue is server-derived and read-only; the reset above only seeds it
  // once per record. After the Manpower Control Sheet editor recomputes and persists it (and the
  // contract query refetches), keep the form field in sync so the Stage 5 card and
  // Stage 6 "Use Manpower Control Sheet Claim" button reflect the latest value without clobbering edits.
  const recordMcsClaim = record?.mcsClaimValue ?? null;
  useEffect(() => {
    if (!isNew) setValue("mcsClaimValue", recordMcsClaim);
  }, [recordMcsClaim, isNew, setValue]);

  useEffect(() => {
    if (isNew || !record) return;
    const opts = { shouldDirty: false };
    setValue("mcsDocStatus", record.mcsDocStatus ?? "", opts);
    setValue("mcsApproved", !!record.mcsApproved, opts);
    setValue("invoiceStatus", record.invoiceStatus ?? "Draft", opts);
    setValue("invoiceApproved", !!record.invoiceApproved, opts);
    setValue("invoiceRevision", record.invoiceRevision ?? 0, opts);
    setValue("invoiceRevisionHistory", record.invoiceRevisionHistory ?? [], opts);
    setValue("invoiceAmount", record.invoiceAmount ?? null, opts);
  }, [record, isNew, setValue]);

  // Note: child SRFs no longer blindly inherit the parent's own CTR Number.
  // Each section/department registered on the parent carries its own CTR
  // Code, and picking a Section in Stage 1 sets the SRF's CTR Code to match
  // — see the Section Select's onValueChange handler in Stage1 above.

  // Plant and Client are locked to the parent contract's values for every
  // child SRF (not user-editable — see the disabled inputs in Stage1), and
  // Contractor Name is always "LENOG SDN BHD" for SRFs regardless of parent.
  // Kept in sync whenever the parent contract loads, for both new and
  // existing SRFs, so the saved value always matches the parent's current data.
  useEffect(() => {
    if (isNew ? !parentId : !record?.parentContractId) return; // parent contract itself — leave untouched
    setValue("contractorName", "LENOG SDN BHD", { shouldDirty: false });
    if (parentContract) {
      setValue("plant", parentContract.plant ?? "", { shouldDirty: false });
      setValue("client", parentContract.client ?? "", { shouldDirty: false });
    }
  }, [isNew, parentId, record?.parentContractId, parentContract, setValue]);

  // Stage 1's CTR Code follows the Section, always — not just at the moment
  // the Section is picked. It used to be copied once in the Section select's
  // onChange and then left alone, so an SRF kept whatever code was current
  // when it was tagged; correcting a code on the parent afterwards never
  // reached it. Re-deriving here means opening the SRF shows the right code
  // straight away, and the server derives it again on write.
  const sectionVal = watch("section");
  useEffect(() => {
    if (isNew ? !parentId : !record?.parentContractId) return;
    if (!parentContract || !sectionVal) return;
    const matched = (parentContract.sectionsV2 ?? []).find(
      (s) => s?.name === sectionVal,
    );
    const code = matched?.ctrCode?.trim();
    // No match means a renamed or removed section — leave the stored code
    // alone rather than blanking a required field.
    if (code && code !== getValues("ctrNumber")) {
      setValue("ctrNumber", code, { shouldDirty: false });
    }
  }, [
    isNew,
    parentId,
    record?.parentContractId,
    parentContract,
    sectionVal,
    setValue,
    getValues,
  ]);

  // Stage 9 — SC Submission Date auto-ticks as its date fills in, and the
  // Sent for Payment Date auto-sets both Expected Payment Date (server-
  // derived elsewhere from paymentTermDays) and the status once entered —
  // moving it on from blank or Processing, never back from Received Payment.
  // Received Payment is deliberately NOT automatic — it never flips on its
  // own just because the expected date has passed; someone has to
  // confirm it manually.
  const scSubmissionDateVal = watch("scSubmissionDate");
  const erpDateVal = watch("erpDate");
  const paymentStatusVal = watch("paymentStatus");

  // shouldDirty is false on every derivation below: the app is filling these
  // in for you, not recording an edit you made. Marking them dirty made the
  // form claim unsaved changes the moment a record was opened — this one in
  // particular fires on load for any record whose stored scStatus disagrees
  // with its SC date, which is most imported rows.
  useEffect(() => {
    setValue("scStatus", scSubmissionDateVal ? "Submitted" : "Yet to Submit", {
      shouldDirty: false,
    });
  }, [scSubmissionDateVal, setValue]);

  useEffect(() => {
    if (erpDateVal && (!paymentStatusVal || paymentStatusVal === "Processing")) {
      setValue("paymentStatus", "Sent for Payment", { shouldDirty: false });
    }
  }, [erpDateVal, paymentStatusVal, setValue]);

  // Stage 6 — the closure date follows the submission status, so the date is
  // already there when someone marks an SRF Complete and they only have to
  // touch it if the SRF actually closed on some other day.
  //
  // Only the transition writes, tracked against the previous value so
  // loading or re-saving a Complete record does not invent a return date.
  // The original date survives reopening; completing it again dates the return.
  // The same rule runs
  // on the server (routes/contracts.ts), which is what covers the SRF list's
  // inline edit, bulk update and the AI assistant — this only makes the form
  // show the date before it is saved.
  const srfSubmissionVal = watch("srfSubmission");
  const prevSubmissionRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const prev = prevSubmissionRef.current;
    prevSubmissionRef.current = srfSubmissionVal;
    if (prev === undefined) return; // first pass — the record's loaded value
    const wasComplete = prev === "Complete";
    const nowComplete = srfSubmissionVal === "Complete";
    if (nowComplete && !wasComplete) {
      if (!getValues("srfClosureDate")) {
        setValue("srfClosureDate", todayLocalStr(), { shouldDirty: true });
      }
    }
    if (nowComplete && !wasComplete && record?.srfClosureDate) {
      setValue("returnCloseDate", todayLocalStr(), { shouldDirty: true });
    }
  }, [srfSubmissionVal, setValue, getValues, record?.srfClosureDate]);

  const costVal = watch("cost");
  const miscVal = watch("miscCost");
  const invVal = watch("invoiceAmount");
  const mcsClaimVal = watch("mcsClaimValue");

  const vals = watch();
  const isParentRecord = !vals.parentContractId;
  // Which Schedule of Rates this record actually runs on. An SRF inherits it
  // from the contract it hangs off — it is not on the SRF's own fields — but
  // a master contract carries its own, in the Stage 1 field right above.
  // Reading only the parent meant a master contract's own edit page fell back
  // to Fixed SoR everywhere (quotation table, MCS, invoice, stage detection)
  // however its Schedule of Rate Type was set, since a master has no parent
  // to read from: the setting saved fine but nothing downstream honoured it.
  const effectiveSorType = isParentRecord
    ? (vals.sorType ?? null)
    : (parentContract?.sorType ?? null);
  /**
   * Support Services SoR total from the Stage 4 job completion claim.
   *
   * These contracts have no Manpower Control Sheet, so `mcsClaimValue` — the
   * figure that drives the CWC's Final Value and Invoice Amount for every
   * other SoR type — is always null for them. The claim is their equivalent,
   * so it is read here and fed into both, keeping the two paths symmetrical.
   */
  // Direct SoR SRFs cost themselves from the Stage 4 cost listing instead of
  // someone typing a figure in here, so Cost (MYR) follows that total — the
  // same one-way sync Invoice Amount already has with the MCS Final Claim.
  // Only once the listing actually has a row: an empty listing leaves Cost a
  // normal editable field, so records raised before this existed don't lose
  // the figure already on them.
  // Cost follows the Final Cost accepted on the Manpower Control Sheet.
  //
  // Third source for the same field, alongside the Direct SoR cost listing and
  // the Support Services payroll report. The server already writes it onto the
  // record when the cost is accepted; this reads the sheets only to know
  // whether it is *locked* — an accepted cost is revision-controlled at the
  // MCS end, so letting it be typed over here would put two figures behind one
  // number. Summed across sheets: an SRF spanning two periods has two.
  const { data: mcsSheetsForCost } = useQuery({
    queryKey: ["mcs-cost", id],
    queryFn: async () => {
      const res = await fetch(`/api/mcs?contractId=${id}`);
      if (!res.ok) throw new Error("Failed to load Manpower Control Sheets");
      return (await res.json()) as {
        costAcceptedAt: string | null;
        costEstimate: { total: number } | null;
      }[];
    },
    enabled: !!id && !isParentRecord,
  });
  const mcsAcceptedCost = useMemo(() => {
    const accepted = (mcsSheetsForCost ?? []).filter((sh) => sh.costAcceptedAt);
    if (accepted.length === 0) return null;
    const total = accepted.reduce(
      (sum, sh) => sum + (sh.costEstimate?.total ?? 0),
      0,
    );
    // Zero locks nothing, same rule the payroll total follows below.
    return total > 0 ? Math.round(total * 100) / 100 : null;
  }, [mcsSheetsForCost]);
  useEffect(() => {
    if (mcsAcceptedCost == null) return;
    if (Number(vals.cost) === mcsAcceptedCost) return;
    setValue("cost", mcsAcceptedCost, { shouldDirty: false });
  }, [mcsAcceptedCost, vals.cost, setValue]);

  const costListingSum = useMemo(
    () => costListingTotal(vals.costListing as CostListingRow[] | null),
    [vals.costListing],
  );
  const costFollowsListing =
    usesCustomSor(effectiveSorType) && costListingSum != null;
  useEffect(() => {
    if (!costFollowsListing) return;
    // An accepted MCS cost is a deliberate, revision-controlled decision and
    // outranks a derived listing — without this the two effects would write
    // over each other on every render.
    if (mcsAcceptedCost != null) return;
    if (Number(vals.cost) === costListingSum) return;
    setValue("cost", costListingSum, { shouldDirty: false });
  }, [costFollowsListing, costListingSum, mcsAcceptedCost, vals.cost, setValue]);

  const isSupportServicesRecord =
    effectiveSorType === "Support Services SoR" && !isParentRecord && !!id;
  // Same key and same fetcher as the Stage 4 claim table, so the two share
  // one cache entry: editing a quantity there refreshes the figures here.
  const { data: supportServicesClaim } = useQuery({
    queryKey: ["ss-claim", id],
    queryFn: () => getClaim(id!),
    enabled: isSupportServicesRecord,
  });
  const supportServicesClaimTotal = isSupportServicesRecord
    ? (supportServicesClaim?.total ?? null)
    : null;

  const supportProfitability = useQuery({
    queryKey: supportProfitabilityKey(id as number),
    queryFn: () => getSupportProfitability(id!),
    enabled: isSupportServicesRecord,
  });
  const computed = useMemo(() => {
    if (isSupportServicesRecord) {
      const financials = supportProfitability.data;
      return {
        totalCost: financials?.totalCost ?? null,
        profit: financials?.profit ?? null,
        margin: financials?.margin ?? null,
        managementFee: financials?.managementFee ?? null,
        assignedCost: financials?.assignedCost ?? null,
      };
    }
    const cost = Number(costVal) || 0;
    const misc = Number(miscVal) || 0;
    const inv = Number(invVal) || 0;
    const mcsClaim = Number(mcsClaimVal) || 0;
    // Invoice Amount isn't filled in until Stage 6, but the Final Claim Amount
    // is already known once accepted in Stage 5 — use whichever revenue figure
    // is actually available yet, so Profit/Margin aren't dead until Stage 6.
    const revenue = inv > 0 ? inv : mcsClaim;
    const totalCost = cost > 0 ? cost * (1 + misc) : null;
    const profit =
      totalCost !== null && revenue > 0 ? revenue - totalCost : null;
    const margin = profit !== null && revenue > 0 ? profit / revenue : null;
    return { totalCost, profit, margin };
  }, [costVal, miscVal, invVal, mcsClaimVal, isSupportServicesRecord, supportProfitability.data]);

  // Invoice Amount used to follow the claim total here. It no longer does:
  // the invoice takes the claim only through Import in the invoice stage.

  // Final Claim Amount follows the job completion claim as well.
  //
  // For every other SoR type this field is the accepted MCS Final Claim.
  // Support Services contracts have no MCS, so it sat empty and Stage 5 read
  // as though no claim had been made — while the claim table two stages back
  // held the figure all along. The claim IS their final claim, so the same
  // total drives both this and Invoice Amount, and the two cannot disagree.
  useEffect(() => {
    if (!isSupportServicesRecord) return;
    if (supportServicesClaimTotal == null) return;
    if (Number(vals.mcsClaimValue) === supportServicesClaimTotal) return;
    setValue("mcsClaimValue", supportServicesClaimTotal, { shouldDirty: false });
  }, [
    isSupportServicesRecord,
    supportServicesClaimTotal,
    vals.mcsClaimValue,
    setValue,
  ]);

  // Cost follows the Payroll Summary Report's Total Cost.
  //
  // Same one-way sync Direct SoR has with its cost listing: what the work
  // actually costs on a Support Services contract is payroll — wages plus the
  // employer-side statutory contributions — and that total is already derived
  // per worker in the report. Typing it again here is a second copy that goes
  // stale the moment a payroll figure changes.
  //
  // Only once payroll actually has rows. An SRF with no payroll keyed in
  // leaves Cost an ordinary editable field, so records raised before this
  // existed do not lose the figure already on them.
  const { data: supportServicesPayroll } = useQuery({
    queryKey: ["ss-payroll", id],
    queryFn: () => getPayrollSummary(id!),
    enabled: isSupportServicesRecord,
  });
  // A total of zero does not lock anything. Payroll rows can exist with no
  // figures against them yet, and locking Cost to 0 would silently replace a
  // real cost already on the record with nothing.
  const payrollTotalCostRaw =
    isSupportServicesRecord && (supportServicesPayroll?.rows?.length ?? 0) > 0
      ? (supportServicesPayroll?.totals?.["totalCost"] ?? null)
      : null;
  const payrollTotalCost =
    payrollTotalCostRaw != null && payrollTotalCostRaw > 0
      ? payrollTotalCostRaw
      : null;
  useEffect(() => {
    if (payrollTotalCost == null) return;
    if (Number(vals.cost) === payrollTotalCost) return;
    setValue("cost", payrollTotalCost, { shouldDirty: false });
  }, [payrollTotalCost, vals.cost, setValue]);

  const costLockedBy: "listing" | "payroll" | "mcs" | null =
    mcsAcceptedCost != null
      ? "mcs"
      : costFollowsListing
        ? "listing"
        : payrollTotalCost != null
          ? "payroll"
          : null;

  // Merged in once so every stage-related computation below sees it (needed
  // for Stage 4's Support Services exception, see srf-stages.ts).
  const stageVals = useMemo(
    () => ({ ...vals, sorType: effectiveSorType }),
    [vals, effectiveSorType],
  );
  const stageStatuses = useMemo<StageStatus[]>(() => {
    const statuses: StageStatus[] = [];
    let foundCurrent = false;
    for (const s of STAGES) {
      if (s.optional) {
        statuses.push(s.isDone(stageVals) ? "done" : "optional");
        continue;
      }
      if (s.isDone(stageVals)) {
        statuses.push("done");
      } else if (!foundCurrent) {
        statuses.push("current");
        foundCurrent = true;
      } else {
        statuses.push("pending");
      }
    }
    return statuses;
  }, [stageVals]);
  const totalCompleted = useMemo(() => completedStages(stageVals), [stageVals]);
  const srfComplete = useMemo(() => isFullyComplete(vals), [vals]);

  // Helper to build UploadProps for a given category
  const contractId = isNew ? undefined : (id ?? undefined);
  const makeUp = (cat: string): UploadProps => ({
    contractId,
    pendingFiles: pendingByCategory[cat] ?? [],
    onPendingFilesChange: (files) =>
      setPendingByCategory((prev) => ({ ...prev, [cat]: files })),
  });

  // Same protection for the browser's own exits — tab close, reload, or a
  // link out of the app — which never reach exitTo.
  useEffect(() => {
    if (!hasUnsavedEdits) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedEdits]);

  const onSubmit = async (data: FormValues) => {
    try {
      let savedId: number;
      // expectedPayment is server-derived; mcsHasOt & mcsClaimValue are server-owned.
      const {
        expectedPayment: _ep,
        mcsHasOt: _ot,
        mcsClaimValue: _cv,
        ...clean
      } = data;
      // Force this to a genuine number (or null) right here rather than
      // trusting it arrived as one — this is the only number-backed Select
      // in the whole form (every other dropdown is a plain string), and it
      // was silently not surviving a save, so this removes any dependency
      // on the coercion happening correctly earlier in the pipeline.
      clean.paymentTermDays =
        clean.paymentTermDays == null ? null : Number(clean.paymentTermDays);
      if (isNew) {
        const body = { ...clean, type: clean.type || "Daily Manpower" } as any;
        const result = (await createMutation.mutateAsync({ data: body })) as {
          id: number;
        };
        savedId = result.id;
      } else {
        const body = { ...clean, type: clean.type || "Daily Manpower" } as any;
        await updateMutation.mutateAsync({ id: id!, data: body });
        savedId = id!;
      }
      // Upload all pending files by category
      for (const [cat, files] of Object.entries(pendingByCategory)) {
        if (files.length > 0) await uploadFiles(savedId, files, cat);
      }
      setPendingByCategory({});
      // Re-baseline on what was just saved. react-hook-form measures "dirty"
      // against the values the form was last reset to, so without this every
      // edit stayed marked as unsaved for the rest of the session and the
      // exit guard fired on a record that was already safely on the server.
      reset(data);
      toast({ title: isNew ? "Record created" : "Record saved" });
      invalidate(qc);
      if (isNew) {
        // Stay on this record instead of bouncing to the contract overview.
        // The form now points at the newly created id, so the rest of the
        // stages can be filled in without losing place — same behaviour an
        // existing-record save already has, just extended to the first save.
        openRecord(savedId);
        return;
      }
      // Existing record: stay on the edit page after saving, don't navigate away.
    } catch {
      toast({ title: "Save failed", variant: "destructive" });
    }
  };

  const onDelete = async () => {
    if (!id || !confirm("Delete this record permanently?")) return;
    const deletedParentId = record?.parentContractId ?? null;
    try {
      await deleteMutation.mutateAsync({ id });
      toast({ title: "Record deleted" });
      invalidate(qc);
      if (deletedParentId)
        exitTo(`/contracts/${deletedParentId}#contract-records`, "deleted");
      else exitTo("/contracts", "deleted");
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message.includes("child records")) {
        toast({
          title: "Delete the SRFs under this contract first",
          description:
            "This contract still has SRF records linked to it. Open each one and delete it, or move it to a different contract, before deleting this contract.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Delete failed",
          description: message || undefined,
          variant: "destructive",
        });
      }
    }
  };

  const onToggleCancelled = async () => {
    if (!id) return;
    const next = !getValues("cancelled");
    if (
      next &&
      !confirm(
        "Mark this SRF as cancelled? It will be excluded from ongoing work but kept for records.",
      )
    )
      return;
    try {
      await updateMutation.mutateAsync({
        id,
        data: { cancelled: next } as any,
      });
      setValue("cancelled", next, { shouldDirty: false });
      toast({ title: next ? "SRF cancelled" : "SRF reactivated" });
      invalidate(qc);
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  if (!isNew && isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-[1800px] mx-auto">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const currentStageName = STAGES.find((s) => s.id === activeStage)?.name ?? "";

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="p-5 max-w-[1800px] mx-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            title={embed ? "Close" : "Back"}
            onClick={() => {
              const backParentId =
                record?.parentContractId ?? (isNew ? parentId : null);
              if (backParentId)
                exitTo(`/contracts/${backParentId}#contract-records`);
              else if (!isNew && id) exitTo(`/contracts/${id}`);
              else exitTo("/contracts");
            }}
            className="p-1.5 rounded-lg hover:bg-muted transition-colors"
          >
            {/* Embedded there is nowhere to go "back" to — the page it came
                from is still right there behind the overlay. */}
            {embed ? (
              <X className="w-4 h-4" />
            ) : (
              <ArrowLeft className="w-4 h-4" />
            )}
          </button>
          <div>
            <h1 className="text-lg font-bold leading-none flex items-center gap-2">
              {isNew
                ? parentId
                  ? "New SRF Record"
                  : "New Contract"
                : isParentRecord
                  ? `Edit Contract: ${record?.ctrNumber ?? record?.srfReference ?? "…"}`
                  : `Editing: ${record?.ctrNumber ?? record?.srfReference ?? record?.quotationNo ?? "…"}`}
              {vals.cancelled && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 border border-red-500/30">
                  Cancelled
                </span>
              )}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isNew
                ? parentId
                  ? "Fill in the details stage by stage"
                  : "Fill in the contract header details"
                : isParentRecord
                  ? "Update contract header details"
                  : "Click any stage to update its fields"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isNew && !isParentRecord && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updateMutation.isPending}
              onClick={onToggleCancelled}
              className={
                vals.cancelled
                  ? "text-emerald-600 border-emerald-500/40 hover:bg-emerald-500/10"
                  : "text-red-600 border-red-500/40 hover:bg-red-500/10"
              }
            >
              {vals.cancelled ? (
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
              ) : (
                <Ban className="w-3.5 h-3.5 mr-1" />
              )}
              {vals.cancelled ? "Reactivate" : "Cancel SRF"}
            </Button>
          )}
          {!isNew && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={onDelete}
            >
              <Trash className="w-3.5 h-3.5 mr-1" /> Delete
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={isSubmitting || isLocked}
            className="bg-primary hover:bg-primary/90"
          >
            <Save className="w-3.5 h-3.5 mr-1" />
            {isSubmitting ? "Saving…" : "Save All"}
          </Button>
        </div>
      </div>

      {lockedBy && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-300 rounded-lg px-4 py-3 mb-4 text-sm">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="text-amber-800">
            <span className="font-semibold">
              {lockedBy.firstName} {lockedBy.lastName}
            </span>{" "}
            currently has this record open.
            {isContractSuperAdmin(currentUser)
              ? " As a super admin you can still edit and save, but changes may conflict with theirs."
              : " It's read-only here until they leave. This updates automatically the moment they're done."}
          </p>
        </div>
      )}

      {liveUpdateNotice && (
        <div className="flex items-center justify-between gap-3 bg-blue-50 border border-blue-200 rounded-lg px-4 py-2.5 mb-4 text-sm">
          <p className="text-blue-800">
            {liveUpdateNotice} Your unsaved changes here are safe, but the saved
            values on screen may be out of date.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
            <button
              type="button"
              onClick={() => setLiveUpdateNotice(null)}
              className="text-blue-400 hover:text-blue-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <fieldset
        disabled={isLocked}
        className={isLocked ? "opacity-60 pointer-events-none select-none" : ""}
      >
        {/* ── Parent Contract mode (new or edit — no stage wizard) ── */}
        {isParentRecord ? (
          <div className="bg-card border border-border rounded-xl p-5">
            <h2 className="font-semibold text-sm mb-4">Contract Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <F label="Description" col2={true}>
                <Textarea
                  className="text-sm resize-none"
                  rows={3}
                  {...register("description")}
                  placeholder="Job description…"
                />
              </F>
              <Inp
                label="Plant"
                name="plant"
                register={register}
                placeholder="e.g. P1"
              />
              <Inp
                label="Client"
                name="client"
                register={register}
                placeholder="e.g. PETRONAS"
              />
              {/* Printed verbatim on the Quotation, Invoice and CWC issued
                  under this contract, one line per newline — hence a tall
                  textarea rather than a single input. */}
              <F label="Client Address" col2={true}>
                <Textarea
                  className="text-sm resize-y min-h-[7.5rem]"
                  rows={5}
                  {...register("clientAddress")}
                  placeholder={"e.g.\nKawasan Perindustrian Rancha-Rancha,\nP.O. Box 80079,\n87010, Federal Territory Labuan"}
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Appears on the Quotation, Invoice and CWC for every SRF
                  under this contract. Leave blank to keep the default
                  PC Methanol address.
                </p>
              </F>
              <div>
                <Inp
                  label="CTR Number"
                  name="ctrNumber"
                  register={register}
                  placeholder="e.g. CTR-00017475"
                  required
                />
                {errors.ctrNumber && (
                  <p className="text-red-500 text-[11px] mt-1">
                    {errors.ctrNumber.message}
                  </p>
                )}
              </div>
              <div>
                <Inp
                  label="Contract Reference"
                  name="srfReference"
                  register={register}
                  placeholder="e.g. P1 02525"
                  required
                />
                {errors.srfReference && (
                  <p className="text-red-500 text-[11px] mt-1">
                    {errors.srfReference.message}
                  </p>
                )}
              </div>
              <Inp
                label="Sub Location"
                name="subLocation"
                register={register}
                placeholder="e.g. Area 3"
              />
              <Inp
                label="ACV — Accumulated Contract Value (RM)"
                name="acv"
                register={register}
                type="number"
                placeholder="e.g. 5000000.00"
              />
              <AcvTopupsField control={control} setValue={setValue} />
              <Sel
                label="Schedule of Rate Type"
                name="sorType"
                options={SOR_TYPES}
                control={control}
              />
              <Sel
                label="Payment Term (days)"
                name="paymentTermDays"
                options={PAYMENT_TERMS}
                control={control}
              />
              <F label="LOA Date">
                <Input
                  className="h-9 text-sm"
                  type="date"
                  {...register("loaDate")}
                />
              </F>
              <F label="Contract Start Date">
                <Input
                  className="h-9 text-sm"
                  type="date"
                  {...register("contractStartDate")}
                />
              </F>
              <F label="Contract End Date">
                <Input
                  className="h-9 text-sm"
                  type="date"
                  {...register("contractEndDate")}
                />
              </F>
              {/* Contract Owners (parent only) */}
              <ContractOwnersField control={control} />
              <SectionsField control={control} setValue={setValue} />
            </div>
          </div>
        ) : (
          /* ── SRF edit / new mode (10-stage wizard) ── */
          <div className="flex gap-5 items-start">
            {/* Stage navigator */}
            <div className="w-56 shrink-0 sticky top-4 self-start">
              <div className="bg-card border border-border rounded-xl p-3">
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest px-3 pb-2">
                  Stages
                </p>
                <StageNav
                  active={activeStage}
                  stageStatuses={stageStatuses}
                  onSelect={setActiveStage}
                />
                <div className="mt-3 px-3 pt-3 border-t border-border">
                  <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
                    <span>Progress</span>
                    <span>
                      {totalCompleted} / {REQUIRED_STAGES}
                    </span>
                  </div>
                  <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all"
                      style={{
                        width: `${srfComplete ? 100 : (totalCompleted / REQUIRED_STAGES) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Stage content */}
            <div className="flex-1 min-w-0">
              <div className="bg-card border border-border rounded-xl p-5">
                {/* Stage header */}
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold shrink-0">
                      {activeStage}
                    </div>
                    <div>
                      <h2 className="font-semibold text-sm leading-none">
                        {currentStageName}
                      </h2>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {STAGES.find((s) => s.id === activeStage)?.desc}
                      </p>
                    </div>
                  </div>
                  {stageStatuses[activeStage - 1] === "done" && (
                    <span className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium">
                      <Check className="w-3 h-3" /> Complete
                    </span>
                  )}
                </div>

                {/* Stage fields */}
                {activeStage === 1 && (
                  <>
                    <Stage1
                      register={register}
                      control={control}
                      errors={errors}
                      isParent={isParentRecord}
                      parentSections={parentContract?.sectionsV2 ?? []}
                      id={id}
                      runningNumber={vals.runningNumber}
                      contractId={contractId}
                      parentContractId={vals.parentContractId}
                      onOpenRecord={openRecord}
                      setValue={setValue}
                      parentManpower={parentManpower ?? []}
                      sorPositions={sorPositions}
                    />
                    <SrfUploadZone
                      category="stage1"
                      uploadLabel="Stage 1 Attachments"
                      {...makeUp("stage1")}
                    />
                  </>
                )}
                {activeStage === 2 && (
                  <Stage2
                    register={register}
                    control={control}
                    id={id ?? undefined}
                    contractId={contractId}
                    parentContractId={vals.parentContractId}
                    onTotalChange={(t) =>
                      setValue("quotationValue", t, { shouldDirty: false })
                    }
                    quotationNo={vals.quotationNo}
                    quotationDate={vals.quotationDate}
                    quotationAttention={vals.quotationAttention}
                    quotationShowNames={vals.quotationShowNames}
                    quotationValue={vals.quotationValue}
                    quotationReviewStatus={vals.quotationReviewStatus}
                    quotationSubmissionStatus={vals.quotationSubmissionStatus}
                    quotationRevision={vals.quotationRevision}
                    quotationRevisionHistory={vals.quotationRevisionHistory}
                    srfReference={vals.srfReference}
                    ctrNumber={vals.ctrNumber}
                    description={vals.description}
                    setValue={setValue}
                    sorPositions={sorPositions}
                    parentManpower={parentManpower ?? []}
                    sorType={effectiveSorType}
                  />
                )}
                {activeStage === 3 && <Stage3 register={register} />}
                {/* This stage stays mounted once first visited (instead of unmounting like the
                  other stages) because MCSEditor keeps its Manpower Control Sheet grid in local
                  component state, not in the shared react-hook-form state like every other
                  stage. Unmounting it on stage switch was silently discarding unsaved MCS
                  entries the moment the user navigated to a different stage. */}
                {(activeStage === 4 || visitedStage5.current) && (
                  <div className={activeStage === 4 ? "" : "hidden"}>
                    <Stage5
                      register={register}
                      control={control}
                      contractId={contractId}
                      parentContractId={vals.parentContractId}
                      id={id ?? undefined}
                      mcsDocStatus={vals.mcsDocStatus}
                      setValue={setValue}
                      sorType={effectiveSorType}
                      srfDateStart={vals.dateStart}
                      srfDateEnd={vals.dateEnd}
                      srfType={vals.type}
                      srfReference={vals.srfReference}
                      invoiceStatus={vals.invoiceStatus}
                      parentManpower={parentManpower ?? []}
                      manpowerRows={vals.manpowerRows ?? []}
                    />
                    {usesCustomSor(effectiveSorType) ? (
                      <div className="sm:col-span-2 mt-4">
                        <JCTTicket
                          sorType={effectiveSorType}
                          contract={buildJctRecord(
                            vals,
                            contractId,
                            parentContract?.description,
                          )}
                        />
                      </div>
                    ) : (
                      <Stage5CWC record={buildCwcRecord(vals, supportServicesClaimTotal, { contractId, usesMcs: effectiveSorType !== "Support Services SoR" })} />
                    )}
                  </div>
                )}
                {activeStage === 5 && (
                  <Stage6
                    register={register}
                    control={control}
                    id={id ?? undefined}
                    contractId={contractId}
                    parentContractId={vals.parentContractId}
                    quotationValue={vals.quotationValue}
                    mcsClaimValue={vals.mcsClaimValue}
                    setValue={setValue}
                    ctrNumber={vals.ctrNumber}
                    invoiceNo={vals.invoiceNo}
                    invoiceDate={vals.invoiceDate}
                    srfReference={vals.srfReference}
                    poNo={vals.poNo}
                    description={vals.description}
                    quotationAttention={vals.quotationAttention}
                    computed={computed}
                    profitabilityError={isSupportServicesRecord && supportProfitability.isError ? supportProfitability.error.message : undefined}
                    retryProfitability={() => { void supportProfitability.refetch(); }}
                    costLockedBy={costLockedBy}
                    invoiceStatus={vals.invoiceStatus}
                    invoiceRevision={vals.invoiceRevision}
                    invoiceRevisionHistory={vals.invoiceRevisionHistory}
                    sorType={effectiveSorType}
                    parentManpower={parentManpower ?? []}
                    icpPayroll={record?.icpPayroll ?? null}
                  />
                )}
                {activeStage === 6 && (
                  <Stage9
                    register={register}
                    control={control}
                    contractId={contractId}
                    srfSubmission={vals.srfSubmission}
                    srfClosureDate={vals.srfClosureDate}
                    closureDateLocked={!!record?.srfClosureDate}
                    expectedPayment={vals.expectedPayment}
                    scSubmissionDate={vals.scSubmissionDate}
                    erpDate={vals.erpDate}
                    paymentStatus={vals.paymentStatus}
                    actualPoNo={vals.actualPoNo}
                    actualPoAmount={vals.actualPoAmount}
                  />
                )}
                {activeStage === 7 && (
                  <Stage10 register={register} control={control} />
                )}

                {/* Footer */}
                <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
                  <button
                    type="button"
                    disabled={activeStage === 1}
                    className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
                    onClick={() =>
                      activeStage > 1 && setActiveStage((s) => s - 1)
                    }
                  >
                    ← Previous
                  </button>
                  {activeStage < TOTAL_STAGES ? (
                    <button
                      type="button"
                      onClick={() => setActiveStage((s) => s + 1)}
                      className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Next stage <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isSubmitting}
                      className="bg-primary hover:bg-primary/90"
                    >
                      <Save className="w-3.5 h-3.5 mr-1" />
                      {isSubmitting ? "Saving…" : "Save Record"}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </fieldset>
    </form>
  );
}
