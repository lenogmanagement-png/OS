import { useEffect, useRef, useMemo } from "react";
import { useParams, useLocation } from "wouter";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Trash } from "lucide-react";
import {
  useGetContract,
  useCreateContract,
  useUpdateContract,
  useDeleteContract,
  getGetContractQueryKey,
  getListContractsQueryKey,
  getGetDashboardSummaryQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

const schema = z.object({
  plant:            z.string().optional().nullable(),
  ctrNumber:        z.string().optional().nullable(),
  requester:        z.string().optional().nullable(),
  quotationNo:      z.string().min(1, "Quotation No is required"),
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

const JOB_TYPES = ["E-Work", "Unplanned", "LAP", "Turnaround", "Shutdown", "Pitstop"];
const TYPES = ["Manpower Supply", "Service", "Monthly Manpower", "Material"];
const SECTIONS = ["Mechanical", "Electrical", "Rotating", "Instrument", "Workshop", "Civil", "Others"];
const MCS_STATUSES = ["Signed", "Pending Approval", "Approved", "[Blank]"];
const SRF_STATUSES = ["Completed", "Pending Invoice", "Pending Finance's Creation", "[Blank]"];
const PAYMENT_STATUSES = ["Paid", "Processing", "Payment", "Pending"];
const YES_NO = ["Yes", "No"];

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: getListContractsQueryKey() });
  qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-lg p-5">
      <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-4">{title}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{children}</div>
    </div>
  );
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${wide ? "sm:col-span-2 lg:col-span-3" : ""}`}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

type SelectFieldProps = {
  label: string;
  name: keyof FormValues;
  options: string[];
  placeholder?: string;
  control: ReturnType<typeof useForm<FormValues>>["control"];
};
function SelectField({ label, name, options, placeholder, control }: SelectFieldProps) {
  return (
    <Field label={label}>
      <Controller
        name={name}
        control={control}
        render={({ field }) => (
          <Select
            value={field.value?.toString() ?? ""}
            onValueChange={val => field.onChange(val === "__none__" ? null : val)}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder={placeholder ?? `Select ${label}`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">— None —</SelectItem>
              {options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      />
    </Field>
  );
}

export default function ContractForm() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();

  const isNew = !params.id || params.id === "new";
  const id = isNew ? null : parseInt(params.id!);

  const { data: record, isLoading } = useGetContract(id as number, {
    query: { enabled: !isNew && !!id, queryKey: getGetContractQueryKey(id as number) },
  });

  const createMutation = useCreateContract();
  const updateMutation = useUpdateContract();
  const deleteMutation = useDeleteContract();

  const { register, control, handleSubmit, watch, reset, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });

  const initializedFor = useRef<number | null | "new">(null);

  useEffect(() => {
    if (isNew && initializedFor.current !== "new") {
      initializedFor.current = "new";
      reset(EMPTY);
    } else if (record && !isNew && initializedFor.current !== id) {
      initializedFor.current = id;
      reset({
        ...EMPTY,
        ...record,
        quotationDate:    record.quotationDate ?? "",
        poDate:           record.poDate ?? "",
        srfDate:          record.srfDate ?? "",
        dateStart:        record.dateStart ?? "",
        dateEnd:          record.dateEnd ?? "",
        tsFromWorker:     record.tsFromWorker ?? "",
        invoiceDate:      record.invoiceDate ?? "",
        scSubmissionDate: record.scSubmissionDate ?? "",
        erpDate:          record.erpDate ?? "",
        expectedPayment:  record.expectedPayment ?? "",
      });
    }
  }, [record, isNew, id, reset]);

  // Live computed preview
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

  const onSubmit = async (data: FormValues) => {
    try {
      if (isNew) {
        await createMutation.mutateAsync({ data });
        toast({ title: "Record created" });
        invalidate(qc);
        setLocation("/contracts");
      } else {
        await updateMutation.mutateAsync({ id: id!, data });
        toast({ title: "Record updated" });
        invalidate(qc);
        qc.invalidateQueries({ queryKey: getGetContractQueryKey(id!) });
      }
    } catch {
      toast({ title: "Save failed", variant: "destructive" });
    }
  };

  const onDelete = async () => {
    if (!id || !confirm("Delete this record?")) return;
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
      <div className="p-6 space-y-4 max-w-4xl mx-auto">
        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-lg" />)}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-5 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => setLocation("/contracts")}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold">{isNew ? "New SRF Record" : "Edit SRF Record"}</h1>
            <p className="text-xs text-muted-foreground mt-0.5">{isNew ? "Fill in all known details" : `Editing: ${record?.quotationNo}`}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {!isNew && (
            <Button type="button" variant="destructive" size="sm" disabled={deleteMutation.isPending} onClick={onDelete}>
              <Trash className="w-3.5 h-3.5 mr-1" /> Delete
            </Button>
          )}
          <Button type="submit" size="sm" disabled={isSubmitting}>
            <Save className="w-3.5 h-3.5 mr-1" /> {isSubmitting ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      {/* 1. Basic Info */}
      <Section title="Basic Info">
        <Field label="Plant">
          <Input className="h-8 text-sm" {...register("plant")} placeholder="e.g. P1" />
        </Field>
        <Field label="CTR Number">
          <Input className="h-8 text-sm" {...register("ctrNumber")} placeholder="e.g. CTR-00017475" />
        </Field>
        <Field label="Requester">
          <Input className="h-8 text-sm" {...register("requester")} placeholder="Name" />
        </Field>
      </Section>

      {/* 2. Quotation */}
      <Section title="Quotation">
        <Field label="Quotation No *">
          <Input className={`h-8 text-sm ${errors.quotationNo ? "border-red-500" : ""}`} {...register("quotationNo")} placeholder="e.g. QT-2404_0173" />
          {errors.quotationNo && <span className="text-red-500 text-xs">{errors.quotationNo.message}</span>}
        </Field>
        <Field label="Quotation Value (MYR)">
          <Input className="h-8 text-sm" type="number" step="0.01" {...register("quotationValue")} placeholder="0.00" />
        </Field>
        <Field label="Quotation Date">
          <Input className="h-8 text-sm" type="date" {...register("quotationDate")} />
        </Field>
      </Section>

      {/* 3. Purchase Order */}
      <Section title="Purchase Order">
        <Field label="PO No">
          <Input className="h-8 text-sm" {...register("poNo")} placeholder="e.g. 3400548549" />
        </Field>
        <Field label="Initial PO Value (MYR)">
          <Input className="h-8 text-sm" type="number" step="0.01" {...register("initialPoValue")} placeholder="0.00" />
        </Field>
        <Field label="PO Value (MYR)">
          <Input className="h-8 text-sm" type="number" step="0.01" {...register("poValue")} placeholder="0.00" />
        </Field>
        <Field label="PO Date">
          <Input className="h-8 text-sm" type="date" {...register("poDate")} />
        </Field>
      </Section>

      {/* 4. SRF Details */}
      <Section title="SRF Details">
        <Field label="SRF Reference">
          <Input className="h-8 text-sm" {...register("srfReference")} placeholder="e.g. P1 02525" />
        </Field>
        <Field label="SRF Date">
          <Input className="h-8 text-sm" type="date" {...register("srfDate")} />
        </Field>
      </Section>

      {/* 5. Job Details */}
      <Section title="Job Details">
        <SelectField label="Type" name="type" options={TYPES} control={control} />
        <SelectField label="Job Type" name="jobType" options={JOB_TYPES} control={control} />
        <SelectField label="Section" name="section" options={SECTIONS} control={control} />
        <Field label="Date Start">
          <Input className="h-8 text-sm" type="date" {...register("dateStart")} />
        </Field>
        <Field label="Date End">
          <Input className="h-8 text-sm" type="date" {...register("dateEnd")} />
        </Field>
        <Field label="Description" wide>
          <Textarea className="text-sm resize-none" rows={2} {...register("description")} placeholder="Job description…" />
        </Field>
      </Section>

      {/* 6. Job Progress */}
      <Section title="Job Progress">
        <SelectField label="Job Completed" name="jobCompleted" options={YES_NO} control={control} />
        <Field label="TS From Worker (Date)">
          <Input className="h-8 text-sm" type="date" {...register("tsFromWorker")} />
        </Field>
        <SelectField label="MCS Doc Status" name="mcsDocStatus" options={MCS_STATUSES} control={control} />
        <SelectField label="CWC Approval" name="cwcApproval" options={YES_NO} control={control} />
        <SelectField label="SRF Submission" name="srfSubmission" options={SRF_STATUSES} control={control} />
      </Section>

      {/* 7. Invoice / Claim */}
      <Section title="Invoice / Claim">
        <Field label="Our Invoice No">
          <Input className="h-8 text-sm" {...register("invoiceNo")} placeholder="e.g. INV-2404_0061" />
        </Field>
        <Field label="Invoice Date">
          <Input className="h-8 text-sm" type="date" {...register("invoiceDate")} />
        </Field>
        <Field label="SC Submission Date">
          <Input className="h-8 text-sm" type="date" {...register("scSubmissionDate")} />
        </Field>
        <Field label="Invoice Amount (MYR)">
          <Input className="h-8 text-sm" type="number" step="0.01" {...register("invoiceAmount")} placeholder="0.00" />
        </Field>
      </Section>

      {/* 8. Cost & Margin */}
      <Section title="Cost & Margin">
        <Field label="Cost (MYR)">
          <Input className="h-8 text-sm" type="number" step="0.01" {...register("cost")} placeholder="0.00" />
        </Field>
        <Field label="Misc Cost (rate, e.g. 0.1 = 10%)">
          <Input className="h-8 text-sm" type="number" step="0.0001" {...register("miscCost")} placeholder="0.10" />
        </Field>
        {/* Computed preview */}
        <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-3 gap-3 pt-1">
          <div className="bg-muted/40 border border-border rounded p-3 text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Total Cost</p>
            <p className="font-bold text-sm">
              {computed.totalCost != null
                ? "MYR " + computed.totalCost.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : "—"}
            </p>
          </div>
          <div className="bg-muted/40 border border-border rounded p-3 text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Profit</p>
            <p className={`font-bold text-sm ${computed.profit != null ? (computed.profit >= 0 ? "text-emerald-600" : "text-red-500") : ""}`}>
              {computed.profit != null
                ? "MYR " + computed.profit.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : "—"}
            </p>
          </div>
          <div className="bg-muted/40 border border-border rounded p-3 text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Margin %</p>
            <p className={`font-bold text-sm ${computed.margin != null ? (computed.margin >= 0 ? "text-emerald-600" : "text-red-500") : ""}`}>
              {computed.margin != null
                ? (computed.margin * 100).toFixed(2) + "%"
                : "—"}
            </p>
          </div>
        </div>
      </Section>

      {/* 9. Payment */}
      <Section title="Payment">
        <Field label="ERP Date">
          <Input className="h-8 text-sm" type="date" {...register("erpDate")} />
        </Field>
        <SelectField label="Payment Status" name="paymentStatus" options={PAYMENT_STATUSES} control={control} />
        <Field label="Expected Payment Date">
          <Input className="h-8 text-sm" type="date" {...register("expectedPayment")} />
        </Field>
      </Section>

      {/* 10. Remarks */}
      <div className="bg-card border border-border rounded-lg p-5">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-4">Remarks</h3>
        <Textarea className="text-sm resize-none" rows={3} {...register("remark")} placeholder="Any additional remarks…" />
      </div>

      {/* Save bottom */}
      <div className="flex justify-end gap-2 pb-6">
        <Button type="button" variant="outline" size="sm" onClick={() => setLocation("/contracts")}>Cancel</Button>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          <Save className="w-3.5 h-3.5 mr-1" /> {isSubmitting ? "Saving…" : "Save Record"}
        </Button>
      </div>
    </form>
  );
}
