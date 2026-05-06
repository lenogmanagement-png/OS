import { useEffect, useRef, useMemo, useState } from "react";
import { useParams, useLocation } from "wouter";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Trash, Check, ChevronRight } from "lucide-react";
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
  plant:            z.string().optional().nullable(),
  ctrNumber:        z.string().optional().nullable(),
  requester:        z.string().optional().nullable(),
  quotationNo:      z.string().min(1, "Required"),
  quotationValue:   z.coerce.number().optional().nullable(),
  quotationDate:    z.string().optional().nullable(),
  poNo:             z.string().optional().nullable(),
  initialPoValue:   z.coerce.number().optional().nullable(),
  poValue:          z.coerce.number().optional().nullable(),
  poDate:           z.string().optional().nullable(),
  srfReference:     z.string().optional().nullable(),
  srfDate:          z.string().optional().nullable(),
  type:             z.string().optional().nullable(),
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
  plant: "", ctrNumber: "", requester: "",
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
const JOB_TYPES  = ["E-Work", "LAP", "Pitstop", "Shutdown", "Turnaround", "Unplanned"];
const TYPES      = ["Manpower Supply", "Service", "Monthly Manpower", "Material"];
const SECTIONS   = [
  "Admin","CCA","Civil","Electrical","GP","HSE","Instrument","Insulation",
  "MTCE","Mech","Mechanical","Operation","P&S","Painting","Reliability",
  "Rotating","Scaffolding","TACS","TSD","Warehouse","Workshop","Others",
];
const MCS_STATUSES   = ["Signed", "Pending Approval", "Approved"];
const SRF_STATUSES   = ["Completed", "Invoiced", "Pending Invoice", "Pending Finance's Creation", "Cancelled"];
const PAYMENT_STATUSES = ["Paid", "Processing", "Payment", "Pending"];
const YES_NO     = ["Yes", "No"];

// ─── Stage definitions ─────────────────────────────────────────────────────────
const STAGES = [
  {
    id: 1, name: "New Request", desc: "Basic info, dates & SRF",
    isDone: (v: FormValues) => !!(v.description?.trim() && v.section),
  },
  {
    id: 2, name: "Quotation", desc: "Quotation No & Value",
    isDone: (v: FormValues) => !!(v.quotationNo?.trim() && v.quotationValue),
  },
  {
    id: 3, name: "Purchase Order", desc: "PO No, Value & Date",
    isDone: (v: FormValues) => !!(v.poNo?.trim() && v.poValue),
  },
  {
    id: 4, name: "Job Progress", desc: "Completion status & TS",
    isDone: (v: FormValues) => v.jobCompleted === "Yes",
  },
  {
    id: 5, name: "Tech Docs & Cost", desc: "MCS, CWC, cost & margin",
    isDone: (v: FormValues) => !!(v.mcsDocStatus && v.cost != null && String(v.cost) !== ""),
  },
  {
    id: 6, name: "Invoice", desc: "Invoice No & Amount",
    isDone: (v: FormValues) => !!(v.invoiceNo?.trim() && v.invoiceAmount != null),
  },
  {
    id: 7, name: "Doc Submission", desc: "SRF submission & SC date",
    isDone: (v: FormValues) => !!(v.srfSubmission?.trim()),
  },
  {
    id: 8, name: "Payment", desc: "Payment status & dates",
    isDone: (v: FormValues) => v.paymentStatus === "Paid",
  },
];

function detectCurrentStage(v: FormValues): number {
  for (const s of STAGES) {
    if (!s.isDone(v)) return s.id;
  }
  return 8;
}

// ─── Small helpers ─────────────────────────────────────────────────────────────
function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: getListContractsQueryKey() });
  qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
  qc.invalidateQueries({ queryKey: ["dashboard", "pending-claims"] });
}

type Control = ReturnType<typeof useForm<FormValues>>["control"];
type Register = ReturnType<typeof useForm<FormValues>>["register"];

function F({ label, children, col2 }: { label: string; children: React.ReactNode; col2?: boolean }) {
  return (
    <div className={col2 ? "sm:col-span-2" : ""}>
      <Label className="text-xs text-muted-foreground mb-1 block">{label}</Label>
      {children}
    </div>
  );
}

function Sel({ label, name, options, control, placeholder }: {
  label: string; name: keyof FormValues; options: string[];
  control: Control; placeholder?: string;
}) {
  return (
    <F label={label}>
      <Controller
        name={name}
        control={control}
        render={({ field }) => (
          <Select
            value={field.value?.toString() ?? ""}
            onValueChange={v => field.onChange(v === "__none__" ? null : v)}
          >
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder={placeholder ?? `Select ${label}`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">— None —</SelectItem>
              {options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      />
    </F>
  );
}

function Inp({ label, name, register, type = "text", placeholder, col2 }: {
  label: string; name: keyof FormValues; register: Register;
  type?: string; placeholder?: string; col2?: boolean;
}) {
  return (
    <F label={label} col2={col2}>
      <Input
        className="h-9 text-sm"
        type={type}
        step={type === "number" ? "0.01" : undefined}
        placeholder={placeholder}
        {...register(name)}
      />
    </F>
  );
}

// ─── Stage content panels ──────────────────────────────────────────────────────
function Stage1({ register, control }: { register: Register; control: Control }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Plant" name="plant" register={register} placeholder="e.g. P1" />
      <Inp label="CTR Number" name="ctrNumber" register={register} placeholder="e.g. CTR-00017475" />
      <Inp label="Requester *" name="requester" register={register} placeholder="Requester name" />
      <Sel label="Section *" name="section" options={SECTIONS} control={control} />
      <Sel label="Type" name="type" options={TYPES} control={control} />
      <Sel label="Job Type" name="jobType" options={JOB_TYPES} control={control} />
      <F label="Date Start"><Input className="h-9 text-sm" type="date" {...register("dateStart")} /></F>
      <F label="Date End"><Input className="h-9 text-sm" type="date" {...register("dateEnd")} /></F>
      <Inp label="SRF Reference" name="srfReference" register={register} placeholder="e.g. P1 02525" />
      <F label="SRF Date"><Input className="h-9 text-sm" type="date" {...register("srfDate")} /></F>
      <F label="Description *" col2={true}>
        <Textarea className="text-sm resize-none" rows={3} {...register("description")} placeholder="Job description…" />
      </F>
    </div>
  );
}

function Stage2({ register }: { register: Register }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Quotation No *" name="quotationNo" register={register} placeholder="e.g. QT-2404_0173" />
      <Inp label="Quotation Value (MYR)" name="quotationValue" register={register} type="number" placeholder="0.00" />
      <F label="Quotation Date"><Input className="h-9 text-sm" type="date" {...register("quotationDate")} /></F>
    </div>
  );
}

function Stage3({ register }: { register: Register }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="PO No" name="poNo" register={register} placeholder="e.g. 3400548549" />
      <Inp label="Initial PO Value (MYR)" name="initialPoValue" register={register} type="number" placeholder="0.00" />
      <Inp label="PO Value (MYR)" name="poValue" register={register} type="number" placeholder="0.00" />
      <F label="PO Date"><Input className="h-9 text-sm" type="date" {...register("poDate")} /></F>
    </div>
  );
}

function Stage4({ register, control }: { register: Register; control: Control }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="Job Completed" name="jobCompleted" options={YES_NO} control={control} />
      <F label="TS From Worker (Date)">
        <Input className="h-9 text-sm" type="date" {...register("tsFromWorker")} />
      </F>
    </div>
  );
}

function Stage5({ register, control, computed }: {
  register: Register; control: Control;
  computed: { totalCost: number | null; profit: number | null; margin: number | null };
}) {
  const fmt = (n: number | null, pct?: boolean) =>
    n == null ? "—" : pct
      ? (n * 100).toFixed(2) + "%"
      : "MYR " + n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="MCS Doc Status" name="mcsDocStatus" options={MCS_STATUSES} control={control} />
      <Sel label="CWC Approval" name="cwcApproval" options={YES_NO} control={control} />
      <Inp label="Cost (MYR)" name="cost" register={register} type="number" placeholder="0.00" />
      <Inp label="Misc Cost Rate (e.g. 0.10 = 10%)" name="miscCost" register={register} type="number" placeholder="0.10" />
      <div className="sm:col-span-2 grid grid-cols-3 gap-3 mt-2">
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
    </div>
  );
}

function Stage6({ register }: { register: Register }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Inp label="Our Invoice No" name="invoiceNo" register={register} placeholder="e.g. INV-2404_0061" />
      <F label="Invoice Date"><Input className="h-9 text-sm" type="date" {...register("invoiceDate")} /></F>
      <Inp label="Invoice Amount (MYR)" name="invoiceAmount" register={register} type="number" placeholder="0.00" />
    </div>
  );
}

function Stage7({ register, control }: { register: Register; control: Control }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <Sel label="SRF Submission Status" name="srfSubmission" options={SRF_STATUSES} control={control} />
      <F label="SC Submission Date">
        <Input className="h-9 text-sm" type="date" {...register("scSubmissionDate")} />
      </F>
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
function StageNav({
  active, stageStatuses, onSelect,
}: {
  active: number;
  stageStatuses: ("done" | "current" | "pending")[];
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
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all ${
              isActive
                ? "bg-primary/10 border border-primary/20"
                : "hover:bg-muted border border-transparent"
            }`}
          >
            {/* Stage circle */}
            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold transition-colors ${
              status === "done"
                ? "bg-primary text-white"
                : status === "current"
                ? "bg-primary/15 border-2 border-primary text-primary"
                : "bg-muted border-2 border-border text-muted-foreground"
            }`}>
              {status === "done" ? <Check className="w-3.5 h-3.5" /> : s.id}
            </div>
            {/* Labels */}
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-medium leading-none truncate ${isActive ? "text-primary" : status === "pending" ? "text-muted-foreground" : "text-foreground"}`}>
                {s.name}
              </p>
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
  const { toast } = useToast();
  const qc = useQueryClient();

  const isNew = !params.id || params.id === "new";
  const id = isNew ? null : parseInt(params.id!);

  const [activeStage, setActiveStage] = useState(1);

  const { data: record, isLoading } = useGetContract(id as number, {
    query: { enabled: !isNew && !!id, queryKey: getGetContractQueryKey(id as number) },
  });

  const createMutation  = useCreateContract();
  const updateMutation  = useUpdateContract();
  const deleteMutation  = useDeleteContract();

  const { register, control, handleSubmit, watch, reset, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const initializedFor = useRef<number | null | "new">(null);

  useEffect(() => {
    if (isNew && initializedFor.current !== "new") {
      initializedFor.current = "new";
      reset(EMPTY);
      setActiveStage(1);
    } else if (record && !isNew && initializedFor.current !== id) {
      initializedFor.current = id;
      const vals: FormValues = {
        ...EMPTY, ...record,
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

  // Live computed preview for stage 5
  const costVal = watch("cost");
  const miscVal = watch("miscCost");
  const invVal  = watch("invoiceAmount");
  const computed = useMemo(() => {
    const cost = Number(costVal) || 0;
    const misc = Number(miscVal) || 0;
    const inv  = Number(invVal)  || 0;
    const totalCost = cost > 0 ? cost * (1 + misc) : null;
    const profit = totalCost !== null && inv > 0 ? inv - totalCost : null;
    const margin = profit !== null && inv > 0 ? profit / inv : null;
    return { totalCost, profit, margin };
  }, [costVal, miscVal, invVal]);

  // Stage completion statuses (watch a subset of fields)
  const vals = watch();
  const stageStatuses = useMemo<("done" | "current" | "pending")[]>(() => {
    const statuses: ("done" | "current" | "pending")[] = [];
    let foundCurrent = false;
    for (const s of STAGES) {
      if (s.isDone(vals)) {
        statuses.push("done");
      } else if (!foundCurrent) {
        statuses.push("current");
        foundCurrent = true;
      } else {
        statuses.push("pending");
      }
    }
    return statuses;
  }, [vals]);

  const currentStageName = STAGES.find(s => s.id === activeStage)?.name ?? "";

  const onSubmit = async (data: FormValues) => {
    try {
      if (isNew) {
        await createMutation.mutateAsync({ data });
        toast({ title: "Record created" });
        invalidate(qc);
        setLocation("/contracts");
      } else {
        await updateMutation.mutateAsync({ id: id!, data });
        toast({ title: "Record saved" });
        invalidate(qc);
        qc.invalidateQueries({ queryKey: getGetContractQueryKey(id!) });
      }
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

  const goNextStage = () => {
    if (activeStage < 8) setActiveStage(s => s + 1);
  };

  if (!isNew && isLoading) {
    return (
      <div className="p-6 space-y-4 max-w-5xl mx-auto">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="p-5 max-w-5xl mx-auto">
      {/* ── Top header ── */}
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLocation("/contracts")}
            className="p-1.5 rounded-lg hover:bg-muted transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg font-bold leading-none">
              {isNew ? "New SRF Record" : `Editing: ${record?.quotationNo ?? "…"}`}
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

      {/* ── Main 2-column layout ── */}
      <div className="flex gap-5">
        {/* Left: Stage navigator */}
        <div className="w-56 shrink-0">
          <div className="bg-white border border-border rounded-xl p-3 sticky top-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest px-3 pb-2">Stages</p>
            <StageNav active={activeStage} stageStatuses={stageStatuses} onSelect={setActiveStage} />

            {/* Progress summary */}
            <div className="mt-3 px-3 pt-3 border-t border-border">
              <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
                <span>Progress</span>
                <span>{stageStatuses.filter(s => s === "done").length} / {STAGES.length}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all"
                  style={{ width: `${(stageStatuses.filter(s => s === "done").length / STAGES.length) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Stage content */}
        <div className="flex-1 min-w-0">
          <div className="bg-white border border-border rounded-xl p-5">
            {/* Stage header */}
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {activeStage}
                </div>
                <div>
                  <h2 className="font-semibold text-sm leading-none">{currentStageName}</h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {STAGES.find(s => s.id === activeStage)?.desc}
                  </p>
                </div>
              </div>
              {stageStatuses[activeStage - 1] === "done" && (
                <span className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-medium">
                  <Check className="w-3 h-3" /> Complete
                </span>
              )}
            </div>

            {/* Fields */}
            {activeStage === 1 && <Stage1 register={register} control={control} />}
            {activeStage === 2 && (
              <>
                <Stage2 register={register} />
                {errors.quotationNo && (
                  <p className="text-red-500 text-xs mt-2">{errors.quotationNo.message}</p>
                )}
              </>
            )}
            {activeStage === 3 && <Stage3 register={register} />}
            {activeStage === 4 && <Stage4 register={register} control={control} />}
            {activeStage === 5 && <Stage5 register={register} control={control} computed={computed} />}
            {activeStage === 6 && <Stage6 register={register} />}
            {activeStage === 7 && <Stage7 register={register} control={control} />}
            {activeStage === 8 && <Stage8 register={register} control={control} />}

            {/* Stage footer actions */}
            <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => activeStage > 1 && setActiveStage(s => s - 1)}
                disabled={activeStage === 1}
              >
                ← Previous
              </button>
              {activeStage < 8 ? (
                <button
                  type="button"
                  onClick={goNextStage}
                  className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Next stage <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <Button type="submit" size="sm" disabled={isSubmitting} className="bg-primary hover:bg-primary/90">
                  <Save className="w-3.5 h-3.5 mr-1" />
                  {isSubmitting ? "Saving…" : "Save Record"}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
