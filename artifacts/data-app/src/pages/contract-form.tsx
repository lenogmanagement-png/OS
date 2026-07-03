import { useEffect, useRef, useMemo, useState, useCallback } from "react";
import { useParams, useLocation, useSearch } from "wouter";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft, Save, Trash, Check, ChevronRight,
  Upload, X, FileText, Eye, Printer, ExternalLink,
} from "lucide-react";
import { CWCCertificate, type CWCContract } from "@/components/cwc-certificate";
import {
  useGetContract, useCreateContract, useUpdateContract, useDeleteContract,
  getGetContractQueryKey, getListContractsQueryKey, getGetDashboardSummaryQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

// ─── Schema ────────────────────────────────────────────────────────────────────
const schema = z.object({
  parentContractId: z.coerce.number().optional().nullable(),
  plant:            z.string().optional().nullable(),
  ctrNumber:        z.string().min(1, "CTR Number is required"),
  requester:        z.string().optional().nullable(),
  contractorName:   z.string().optional().nullable(),
  quotationNo:      z.string().optional().nullable(),
  quotationValue:   z.coerce.number().optional().nullable(),
  quotationDate:    z.string().optional().nullable(),
  poNo:             z.string().optional().nullable(),
  initialPoValue:   z.coerce.number().optional().nullable(),
  poValue:          z.coerce.number().optional().nullable(),
  poDate:           z.string().optional().nullable(),
  srfReference:     z.string().min(1, "SRF Reference is required"),
  srfDate:          z.string().optional().nullable(),
  type:             z.string().min(1, "Type is required"),
  jobType:          z.string().optional().nullable(),
  section:          z.string().optional().nullable(),
  description:      z.string().optional().nullable(),
  dateStart:        z.string().optional().nullable(),
  dateEnd:          z.string().optional().nullable(),
  jobCompleted:     z.string().optional().nullable(),
  tsFromWorker:     z.string().optional().nullable(),
  mcsDocStatus:     z.string().optional().nullable(),
  cwcApproval:      z.string().optional().nullable(),
  srfSubmission:    z.string().optional().nullable(),
  invoiceNo:        z.string().optional().nullable(),
  invoiceDate:      z.string().optional().nullable(),
  scSubmissionDate: z.string().optional().nullable(),
  invoiceAmount:    z.coerce.number().optional().nullable(),
  cost:             z.coerce.number().optional().nullable(),
  miscCost:         z.coerce.number().optional().nullable(),
  erpDate:          z.string().optional().nullable(),
  paymentStatus:    z.string().optional().nullable(),
  expectedPayment:  z.string().optional().nullable(),
  remark:           z.string().optional().nullable(),
});

type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  parentContractId: null,
  plant: "", ctrNumber: "", requester: "", contractorName: "",
  quotationNo: "", quotationValue: null, quotationDate: "",
  poNo: "", initialPoValue: null, poValue: null, poDate: "",
  srfReference: "", srfDate: "",
  type: "", jobType: "", section: "", description: "",
  dateStart: "", dateEnd: "",
  jobCompleted: "", tsFromWorker: "",
  mcsDocStatus: "", cwcApproval: "", srfSubmission: "",
  invoiceNo: "", invoiceDate: "", scSubmissionDate: "", invoiceAmount: null,
  cost: null, miscCost: null,
  erpDate: "", paymentStatus: "", expectedPayment: "",
  remark: "",
};

// ─── Options ───────────────────────────────────────────────────────────────────
const JOB_TYPES      = ["E-Work", "LAP", "Pitstop", "Shutdown", "Turnaround", "Unplanned"];
const TYPES          = ["Manpower Supply", "Service", "Monthly Manpower", "Material"];
const SECTIONS       = [
  "Admin","CCA","Civil","Electrical","GP","HSE","Instrument","Insulation",
  "MTCE","Mech","Mechanical","Operation","P&S","Painting","Reliability",
  "Rotating","Scaffolding","TACS","TSD","Warehouse","Workshop","Others",
];
const MCS_STATUSES   = ["Signed", "Pending Approval", "Approved"];
const SRF_STATUSES   = ["Completed", "Invoiced", "Pending Invoice", "Pending Finance's Creation", "Cancelled"];
const PAYMENT_STATUSES = ["Paid", "Processing", "Payment", "Pending"];
const YES_NO         = ["Yes", "No"];

// ─── Stage definitions ─────────────────────────────────────────────────────────
const STAGES = [
  { id: 1, name: "New Request",     desc: "CTR No, Type & SRF Reference",
    isDone: (v: FormValues) => !!(v.ctrNumber?.trim() && v.type?.trim() && v.srfReference?.trim()) },
  { id: 2, name: "Quotation",       desc: "Quotation No & Value",
    isDone: (v: FormValues) => !!(v.quotationNo?.trim() && v.quotationValue) },
  { id: 3, name: "Purchase Order",  desc: "PO No, Value & Date",
    isDone: (v: FormValues) => !!(v.poNo?.trim() && v.poValue) },
  { id: 4, name: "Job Progress",    desc: "Completion, TS & docs",
    isDone: (v: FormValues) => v.jobCompleted === "Yes" },
  { id: 5, name: "Tech Docs & Cost", desc: "MCS, CWC, cost & margin",
    isDone: (v: FormValues) => !!(v.mcsDocStatus && v.cost != null && String(v.cost) !== "") },
  { id: 6, name: "Invoice",         desc: "Invoice No & Amount",
    isDone: (v: FormValues) => !!(v.invoiceNo?.trim() && v.invoiceAmount != null) },
  { id: 7, name: "Doc Submission",  desc: "SRF submission & print all",
    isDone: (v: FormValues) => !!(v.srfSubmission?.trim()) },
  { id: 8, name: "Payment",         desc: "Payment status & dates",
    isDone: (v: FormValues) => v.paymentStatus === "Paid" },
];

function detectCurrentStage(v: FormValues): number {
  for (const s of STAGES) { if (!s.isDone(v)) return s.id; }
  return 8;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────
function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: getListContractsQueryKey() });
  qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
  qc.invalidateQueries({ queryKey: ["dashboard", "pending-claims"] });
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function uploadFiles(contractId: number, files: File[], category: string) {
  if (!files.length) return;
  const fd = new FormData();
  files.forEach(f => fd.append("files", f));
  fd.append("category", category);
  await fetch(`/api/contracts/${contractId}/attachments`, { method: "POST", body: fd });
}

type Control  = ReturnType<typeof useForm<FormValues>>["control"];
type Register = ReturnType<typeof useForm<FormValues>>["register"];
type Errors   = ReturnType<typeof useForm<FormValues>>["formState"]["errors"];

type Attachment = { id: number; originalName: string; mimeType: string | null; fileSize: number | null; category: string | null; };
type UploadProps = { contractId?: number; pendingFiles: File[]; onPendingFilesChange: (files: File[]) => void; };

// ─── Field wrappers ────────────────────────────────────────────────────────────
function F({ label, children, col2, required }: { label: string; children: React.ReactNode; col2?: boolean; required?: boolean }) {
  return (
    <div className={col2 ? "sm:col-span-2" : ""}>
      <Label className="text-xs text-muted-foreground mb-1 block">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </Label>
      {children}
    </div>
  );
}

function Sel({ label, name, options, control, required }: {
  label: string; name: keyof FormValues; options: string[]; control: Control; required?: boolean;
}) {
  return (
    <F label={label} required={required}>
      <Controller name={name} control={control} render={({ field }) => (
        <Select value={field.value?.toString() ?? ""} onValueChange={v => field.onChange(v === "__none__" ? null : v)}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder={`Select ${label}`} /></SelectTrigger>
          <SelectContent>
            {!required && <SelectItem value="__none__">— None —</SelectItem>}
            {options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
          </SelectContent>
        </Select>
      )} />
    </F>
  );
}

function Inp({ label, name, register, type = "text", placeholder, col2, required }: {
  label: string; name: keyof FormValues; register: Register; type?: string; placeholder?: string; col2?: boolean; required?: boolean;
}) {
  return (
    <F label={label} col2={col2} required={required}>
      <Input className="h-9 text-sm" type={type} step={type === "number" ? "0.01" : undefined} placeholder={placeholder} {...register(name)} />
    </F>
  );
}

// ─── Upload Zone ───────────────────────────────────────────────────────────────
function SrfUploadZone({ category, uploadLabel, contractId, pendingFiles, onPendingFilesChange }: UploadProps & {
  category: string; uploadLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [existing, setExisting] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    if (!contractId) return;
    setLoading(true);
    fetch(`/api/contracts/${contractId}/attachments?category=${encodeURIComponent(category)}`)
      .then(r => r.json())
      .then(d => setExisting(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [contractId, category]);

  useEffect(() => { refresh(); }, [refresh]);

  const addFiles = useCallback((newFiles: File[]) => {
    const unique = newFiles.filter(f => !pendingFiles.some(p => p.name === f.name && p.size === f.size));
    if (unique.length > 0) onPendingFilesChange([...pendingFiles, ...unique]);
  }, [pendingFiles, onPendingFilesChange]);

  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) { e.preventDefault(); addFiles(files); }
    };
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [addFiles]);

  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(false); addFiles(Array.from(e.dataTransfer.files)); };

  const deleteExisting = async (attId: number) => {
    await fetch(`/api/attachments/${attId}`, { method: "DELETE" });
    setExisting(prev => prev.filter(a => a.id !== attId));
  };

  const viewFile = (attId: number, name: string) => {
    window.open(`/api/attachments/${attId}/file`, "_blank", `noopener,noreferrer,width=900,height=700,title=${encodeURIComponent(name)}`);
  };

  return (
    <div className="sm:col-span-2 space-y-3 pt-2 border-t border-border mt-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide pt-1">{uploadLabel}</p>

      {/* Drop zone */}
      <div
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors select-none ${
          isDragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/30"
        }`}
      >
        <Upload className="w-5 h-5 mx-auto mb-1.5 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          Drag & drop, <span className="text-primary font-medium">click to browse</span>, or paste (Ctrl+V)
        </p>
        <p className="text-[11px] text-muted-foreground mt-0.5">PDF, images, Word, Excel — up to 20 MB each</p>
        <input ref={inputRef} type="file" multiple className="hidden"
          onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>

      {/* Pending (queued) files */}
      {pendingFiles.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-amber-600 uppercase tracking-wide">Queued — uploads on Save</p>
          {pendingFiles.map((f, i) => (
            <div key={i} className="flex items-center gap-2.5 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg">
              <FileText className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-xs flex-1 min-w-0 truncate">{f.name}</span>
              <span className="text-[10px] text-muted-foreground shrink-0">{fmtSize(f.size)}</span>
              <button type="button" onClick={e => { e.stopPropagation(); onPendingFilesChange(pendingFiles.filter((_, j) => j !== i)); }}
                className="shrink-0 text-muted-foreground hover:text-destructive transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Uploaded files */}
      {contractId && (loading || existing.length > 0) && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Uploaded Files</p>
          {loading
            ? <p className="text-xs text-muted-foreground">Loading…</p>
            : existing.map(a => {
              const isImage = a.mimeType?.startsWith("image/");
              const url = `/api/attachments/${a.id}/file`;
              return (
                <div key={a.id} className="flex items-center gap-2.5 px-3 py-2 bg-muted/30 border border-border rounded-lg">
                  {isImage
                    ? <img src={url} alt={a.originalName} className="w-8 h-8 object-cover rounded shrink-0 border border-border" />
                    : <FileText className="w-4 h-4 text-primary shrink-0" />}
                  <span className="text-xs flex-1 min-w-0 truncate text-foreground">{a.originalName}</span>
                  {a.fileSize && <span className="text-[10px] text-muted-foreground shrink-0">{fmtSize(a.fileSize)}</span>}
                  <button type="button" title="View file"
                    onClick={e => { e.stopPropagation(); viewFile(a.id, a.originalName); }}
                    className="shrink-0 text-muted-foreground hover:text-primary transition-colors p-0.5">
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" title="Delete file"
                    onClick={e => { e.stopPropagation(); deleteExisting(a.id); }}
                    className="shrink-0 text-muted-foreground hover:text-destructive transition-colors p-0.5">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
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
  if (!win) { alert("Please allow popups to use the print function."); return; }

  const CATEGORY_LABEL: Record<string, string> = {
    srf: "SRF Form", quotation: "Quotation", po: "Purchase Order",
    timesheet: "Timesheet / DO / DN", technical: "MCS / CWC Docs", invoice: "Invoice",
  };

  const items = attachments.map(a => {
    const url = `/api/attachments/${a.id}/file`;
    const catLabel = CATEGORY_LABEL[a.category ?? "srf"] ?? (a.category ?? "");
    const title = `[${catLabel}] ${a.originalName}`;
    if (a.mimeType?.startsWith("image/")) {
      return `<div class="doc-item"><h3>${title}</h3><img src="${url}" /></div>`;
    }
    if (a.mimeType === "application/pdf") {
      return `<div class="doc-item"><h3>${title}</h3><embed src="${url}" type="application/pdf" width="100%" height="900"/></div>`;
    }
    return `<div class="doc-item"><h3>${title}</h3><p class="link-only"><a href="${url}" target="_blank">Open: ${a.originalName}</a></p></div>`;
  }).join("\n");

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
function Stage1({ register, control, errors, up }: {
  register: Register; control: Control; errors: Errors; up: UploadProps;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Plant" name="plant" register={register} placeholder="e.g. P1" />
      <div>
        <Inp label="CTR Number" name="ctrNumber" register={register} placeholder="e.g. CTR-00017475" required />
        {errors.ctrNumber && <p className="text-red-500 text-[11px] mt-1">{errors.ctrNumber.message}</p>}
      </div>
      <div>
        <Sel label="Type" name="type" options={TYPES} control={control} required />
        {errors.type && <p className="text-red-500 text-[11px] mt-1">{errors.type.message}</p>}
      </div>
      <div>
        <Inp label="SRF Reference" name="srfReference" register={register} placeholder="e.g. P1 02525" required />
        {errors.srfReference && <p className="text-red-500 text-[11px] mt-1">{errors.srfReference.message}</p>}
      </div>
      <Inp label="Requester" name="requester" register={register} placeholder="Requester name" />
      <Inp label="Contractor Name" name="contractorName" register={register} placeholder="e.g. LENOG SDN BHD" />
      <Sel label="Section" name="section" options={SECTIONS} control={control} />
      <Sel label="Job Type" name="jobType" options={JOB_TYPES} control={control} />
      <F label="SRF Date"><Input className="h-9 text-sm" type="date" {...register("srfDate")} /></F>
      <F label="Date Start"><Input className="h-9 text-sm" type="date" {...register("dateStart")} /></F>
      <F label="Date End"><Input className="h-9 text-sm" type="date" {...register("dateEnd")} /></F>
      <F label="Description" col2={true}>
        <Textarea className="text-sm resize-none" rows={3} {...register("description")} placeholder="Job description…" />
      </F>
      <SrfUploadZone category="srf" uploadLabel="SRF Form Attachments" {...up} />
    </div>
  );
}

function Stage2({ register, up }: { register: Register; up: UploadProps }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Quotation No" name="quotationNo" register={register} placeholder="e.g. QT-2404_0173" />
      <Inp label="Quotation Value (MYR)" name="quotationValue" register={register} type="number" placeholder="0.00" />
      <F label="Quotation Date"><Input className="h-9 text-sm" type="date" {...register("quotationDate")} /></F>
      <SrfUploadZone category="quotation" uploadLabel="Quotation Documents" {...up} />
    </div>
  );
}

function Stage3({ register, up }: { register: Register; up: UploadProps }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="PO No" name="poNo" register={register} placeholder="e.g. 3400548549" />
      <Inp label="Initial PO Value (MYR)" name="initialPoValue" register={register} type="number" placeholder="0.00" />
      <Inp label="PO Value (MYR)" name="poValue" register={register} type="number" placeholder="0.00" />
      <F label="PO Date"><Input className="h-9 text-sm" type="date" {...register("poDate")} /></F>
      <SrfUploadZone category="po" uploadLabel="Purchase Order Documents" {...up} />
    </div>
  );
}

function Stage4({ register, control, up }: { register: Register; control: Control; up: UploadProps }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="Job Completed" name="jobCompleted" options={YES_NO} control={control} />
      <F label="TS From Worker (Date)">
        <Input className="h-9 text-sm" type="date" {...register("tsFromWorker")} />
      </F>
      <SrfUploadZone category="timesheet" uploadLabel="Timesheet / Delivery Order / Delivery Note" {...up} />
    </div>
  );
}

function Stage5({ register, control, computed, up, contractId }: {
  register: Register; control: Control;
  computed: { totalCost: number | null; profit: number | null; margin: number | null };
  up: UploadProps;
  contractId?: number;
}) {
  const [, navigate] = useLocation();

  const fmt = (n: number | null, pct?: boolean) =>
    n == null ? "—" : pct
      ? (n * 100).toFixed(2) + "%"
      : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const openMCS = () => {
    const now = new Date();
    const params = new URLSearchParams({
      ...(contractId ? { contractId: String(contractId) } : {}),
      month: String(now.getMonth() + 1),
      year: String(now.getFullYear()),
    });
    navigate(`/timesheet-mcs?${params.toString()}`);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="MCS Doc Status" name="mcsDocStatus" options={MCS_STATUSES} control={control} />
      <Sel label="CWC Approval" name="cwcApproval" options={YES_NO} control={control} />
      <Inp label="Cost (MYR)" name="cost" register={register} type="number" placeholder="0.00" />
      <Inp label="Misc Cost Rate (e.g. 0.10 = 10%)" name="miscCost" register={register} type="number" placeholder="0.10" />
      <div className="sm:col-span-2 grid grid-cols-3 gap-3 mt-1">
        {[
          { label: "Total Cost", val: fmt(computed.totalCost) },
          { label: "Profit", val: fmt(computed.profit), color: computed.profit != null ? (computed.profit >= 0 ? "text-emerald-600" : "text-red-500") : "" },
          { label: "Margin %", val: fmt(computed.margin, true), color: computed.margin != null ? (computed.margin >= 0 ? "text-emerald-600" : "text-red-500") : "" },
        ].map(c => (
          <div key={c.label} className="bg-muted/40 border border-border rounded-lg p-3 text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">{c.label}</p>
            <p className={`font-bold text-sm ${c.color ?? ""}`}>{c.val}</p>
          </div>
        ))}
      </div>

      {/* MCS quick-link */}
      {contractId && (
        <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-primary">Manpower Control Sheet (MCS)</p>
            <p className="text-xs text-muted-foreground mt-0.5">View, edit or create the monthly MCS for this contract</p>
          </div>
          <Button type="button" size="sm" onClick={openMCS} className="gap-1.5 bg-primary text-white hover:bg-primary/90 shrink-0">
            <ExternalLink className="w-3.5 h-3.5" /> Open MCS
          </Button>
        </div>
      )}

      <SrfUploadZone category="technical" uploadLabel="MCS / CWC Documents" {...up} />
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

function Stage6({ register, up }: { register: Register; up: UploadProps }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Our Invoice No" name="invoiceNo" register={register} placeholder="e.g. INV-2404_0061" />
      <F label="Invoice Date"><Input className="h-9 text-sm" type="date" {...register("invoiceDate")} /></F>
      <Inp label="Invoice Amount (MYR)" name="invoiceAmount" register={register} type="number" placeholder="0.00" />
      <SrfUploadZone category="invoice" uploadLabel="Invoice Documents" {...up} />
    </div>
  );
}

function Stage7({ register, control, contractId }: {
  register: Register; control: Control; contractId?: number;
}) {
  const [printing, setPrinting] = useState(false);
  const handlePrint = async () => {
    if (!contractId) return;
    setPrinting(true);
    await printAllDocuments(contractId);
    setPrinting(false);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="SRF Submission Status" name="srfSubmission" options={SRF_STATUSES} control={control} />
      <F label="SC Submission Date">
        <Input className="h-9 text-sm" type="date" {...register("scSubmissionDate")} />
      </F>
      {contractId && (
        <div className="sm:col-span-2 pt-2 border-t border-border mt-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Print Package</p>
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
            Opens a print-ready page with all documents (SRF form, quotation, PO, timesheets, MCS/CWC, invoice) grouped by category.
          </p>
        </div>
      )}
    </div>
  );
}

function Stage8({ register, control }: { register: Register; control: Control }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <F label="ERP Date"><Input className="h-9 text-sm" type="date" {...register("erpDate")} /></F>
      <Sel label="Payment Status" name="paymentStatus" options={PAYMENT_STATUSES} control={control} />
      <F label="Expected Payment Date">
        <Input className="h-9 text-sm" type="date" {...register("expectedPayment")} />
      </F>
      <F label="Remarks" col2={true}>
        <Textarea className="text-sm resize-none" rows={3} {...register("remark")} placeholder="Any additional remarks…" />
      </F>
    </div>
  );
}

// ─── Stage Navigator ───────────────────────────────────────────────────────────
function StageNav({ active, stageStatuses, onSelect }: {
  active: number; stageStatuses: ("done" | "current" | "pending")[]; onSelect: (id: number) => void;
}) {
  return (
    <nav className="flex flex-col gap-1">
      {STAGES.map((s, i) => {
        const status = stageStatuses[i];
        const isActive = s.id === active;
        return (
          <button key={s.id} type="button" onClick={() => onSelect(s.id)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all ${isActive ? "bg-primary/10 border border-primary/20" : "hover:bg-muted border border-transparent"}`}>
            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold transition-colors ${
              status === "done" ? "bg-primary text-white" : status === "current" ? "bg-primary/15 border-2 border-primary text-primary" : "bg-muted border-2 border-border text-muted-foreground"
            }`}>
              {status === "done" ? <Check className="w-3.5 h-3.5" /> : s.id}
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-medium leading-none truncate ${isActive ? "text-primary" : status === "pending" ? "text-muted-foreground" : "text-foreground"}`}>{s.name}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{s.desc}</p>
            </div>
            {isActive && <ChevronRight className="w-3.5 h-3.5 text-primary shrink-0" />}
          </button>
        );
      })}
    </nav>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────
export default function ContractForm() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { toast } = useToast();
  const qc = useQueryClient();

  const isNew = !params.id || params.id === "new" || params.id === "edit";
  const id = isNew ? null : parseInt(params.id!);
  const searchParams = new URLSearchParams(search);
  const parentId = isNew ? searchParams.get("parentId") : null;

  const [activeStage, setActiveStage] = useState(1);
  const [pendingByCategory, setPendingByCategory] = useState<Record<string, File[]>>({});

  const { data: record, isLoading } = useGetContract(id as number, {
    query: { enabled: !isNew && !!id, queryKey: getGetContractQueryKey(id as number) },
  });

  const createMutation = useCreateContract();
  const updateMutation = useUpdateContract();
  const deleteMutation = useDeleteContract();

  const { register, control, handleSubmit, watch, reset, formState: { errors, isSubmitting } } =
    useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const initializedFor = useRef<number | null | "new">(null);

  useEffect(() => {
    if (isNew && initializedFor.current !== "new") {
      initializedFor.current = "new";
      reset({ ...EMPTY, parentContractId: parentId ? Number(parentId) : null });
      setActiveStage(1);
      setPendingByCategory({});
    } else if (record && !isNew && initializedFor.current !== id) {
      initializedFor.current = id;
      const vals: FormValues = {
        ...EMPTY, ...record,
        parentContractId: record.parentContractId ?? null,
        ctrNumber: record.ctrNumber ?? "",
        contractorName: record.contractorName ?? "",
        srfReference: record.srfReference ?? "",
        type: record.type ?? "",
        quotationNo: record.quotationNo ?? "",
        quotationDate: record.quotationDate ?? "",
        poDate: record.poDate ?? "",
        srfDate: record.srfDate ?? "",
        dateStart: record.dateStart ?? "",
        dateEnd: record.dateEnd ?? "",
        tsFromWorker: record.tsFromWorker ?? "",
        invoiceDate: record.invoiceDate ?? "",
        scSubmissionDate: record.scSubmissionDate ?? "",
        erpDate: record.erpDate ?? "",
        expectedPayment: record.expectedPayment ?? "",
      };
      reset(vals);
      setActiveStage(detectCurrentStage(vals));
    }
  }, [record, isNew, id, reset]);

  const costVal = watch("cost");
  const miscVal = watch("miscCost");
  const invVal  = watch("invoiceAmount");
  const computed = useMemo(() => {
    const cost = Number(costVal) || 0;
    const misc = Number(miscVal) || 0;
    const inv  = Number(invVal) || 0;
    const totalCost = cost > 0 ? cost * (1 + misc) : null;
    const profit = totalCost !== null && inv > 0 ? inv - totalCost : null;
    const margin = profit !== null && inv > 0 ? profit / inv : null;
    return { totalCost, profit, margin };
  }, [costVal, miscVal, invVal]);

  const vals = watch();
  const stageStatuses = useMemo<("done" | "current" | "pending")[]>(() => {
    const statuses: ("done" | "current" | "pending")[] = [];
    let foundCurrent = false;
    for (const s of STAGES) {
      if (s.isDone(vals)) { statuses.push("done"); }
      else if (!foundCurrent) { statuses.push("current"); foundCurrent = true; }
      else { statuses.push("pending"); }
    }
    return statuses;
  }, [vals]);

  // Helper to build UploadProps for a given category
  const contractId = isNew ? undefined : id ?? undefined;
  const makeUp = (cat: string): UploadProps => ({
    contractId,
    pendingFiles: pendingByCategory[cat] ?? [],
    onPendingFilesChange: (files) => setPendingByCategory(prev => ({ ...prev, [cat]: files })),
  });

  const onSubmit = async (data: FormValues) => {
    try {
      let savedId: number;
      if (isNew) {
        const body = { ...data, quotationNo: data.quotationNo || `AUTO-${Date.now()}`, type: data.type || "Service" } as any;
        const result = await createMutation.mutateAsync({ data: body }) as { id: number };
        savedId = result.id;
      } else {
        const body = { ...data, type: data.type || "Service" } as any;
        await updateMutation.mutateAsync({ id: id!, data: body });
        savedId = id!;
      }
      // Upload all pending files by category
      for (const [cat, files] of Object.entries(pendingByCategory)) {
        if (files.length > 0) await uploadFiles(savedId, files, cat);
      }
      setPendingByCategory({});
      toast({ title: isNew ? "Record created" : "Record saved" });
      invalidate(qc);
      if (isNew) {
        if (parentId) setLocation(`/contracts/${parentId}`);
        else setLocation("/contracts");
      } else { setLocation(`/contracts/${savedId}`); return; }
    } catch {
      toast({ title: "Save failed", variant: "destructive" });
    }
  };

  const onDelete = async () => {
    if (!id || !confirm("Delete this record permanently?")) return;
    try {
      await deleteMutation.mutateAsync({ id });
      toast({ title: "Record deleted" });
      invalidate(qc);
      setLocation("/contracts");
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  if (!isNew && isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-5xl mx-auto">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
      </div>
    );
  }

  const currentStageName = STAGES.find(s => s.id === activeStage)?.name ?? "";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="p-5 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={() => setLocation(isNew ? "/contracts" : `/contracts/${id}`)} className="p-1.5 rounded-lg hover:bg-muted transition-colors">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg font-bold leading-none">
              {isNew ? "New Contract Record" : `Editing: ${record?.ctrNumber ?? record?.quotationNo ?? "…"}`}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isNew ? "Fill in the details stage by stage" : "Click any stage to update its fields"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isNew && (
            <Button type="button" variant="destructive" size="sm" disabled={deleteMutation.isPending} onClick={onDelete}>
              <Trash className="w-3.5 h-3.5 mr-1" /> Delete
            </Button>
          )}
          <Button type="submit" size="sm" disabled={isSubmitting} className="bg-primary hover:bg-primary/90">
            <Save className="w-3.5 h-3.5 mr-1" />
            {isSubmitting ? "Saving…" : "Save All"}
          </Button>
        </div>
      </div>

      {/* 2-col layout */}
      <div className="flex gap-5">
        {/* Stage navigator */}
        <div className="w-56 shrink-0">
          <div className="bg-white border border-border rounded-xl p-3 sticky top-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest px-3 pb-2">Stages</p>
            <StageNav active={activeStage} stageStatuses={stageStatuses} onSelect={setActiveStage} />
            <div className="mt-3 px-3 pt-3 border-t border-border">
              <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
                <span>Progress</span>
                <span>{stageStatuses.filter(s => s === "done").length} / {STAGES.length}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className="h-full bg-primary rounded-full transition-all"
                  style={{ width: `${(stageStatuses.filter(s => s === "done").length / STAGES.length) * 100}%` }} />
              </div>
            </div>
          </div>
        </div>

        {/* Stage content */}
        <div className="flex-1 min-w-0">
          <div className="bg-white border border-border rounded-xl p-5">
            {/* Stage header */}
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0">{activeStage}</div>
                <div>
                  <h2 className="font-semibold text-sm leading-none">{currentStageName}</h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{STAGES.find(s => s.id === activeStage)?.desc}</p>
                </div>
              </div>
              {stageStatuses[activeStage - 1] === "done" && (
                <span className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium">
                  <Check className="w-3 h-3" /> Complete
                </span>
              )}
            </div>

            {/* Stage fields */}
            {activeStage === 1 && <Stage1 register={register} control={control} errors={errors} up={makeUp("srf")} />}
            {activeStage === 2 && <Stage2 register={register} up={makeUp("quotation")} />}
            {activeStage === 3 && <Stage3 register={register} up={makeUp("po")} />}
            {activeStage === 4 && <Stage4 register={register} control={control} up={makeUp("timesheet")} />}
            {activeStage === 5 && (
              <>
                <Stage5 register={register} control={control} computed={computed} up={makeUp("technical")} contractId={contractId} />
                <Stage5CWC record={record} />
              </>
            )}
            {activeStage === 6 && <Stage6 register={register} up={makeUp("invoice")} />}
            {activeStage === 7 && <Stage7 register={register} control={control} contractId={contractId} />}
            {activeStage === 8 && <Stage8 register={register} control={control} />}

            {/* Footer */}
            <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
              <button type="button" disabled={activeStage === 1}
                className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
                onClick={() => activeStage > 1 && setActiveStage(s => s - 1)}>
                ← Previous
              </button>
              {activeStage < 8 ? (
                <button type="button" onClick={() => setActiveStage(s => s + 1)}
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  Next stage <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <Button type="submit" size="sm" disabled={isSubmitting} className="bg-primary hover:bg-primary/90">
                  <Save className="w-3.5 h-3.5 mr-1" />{isSubmitting ? "Saving…" : "Save Record"}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
