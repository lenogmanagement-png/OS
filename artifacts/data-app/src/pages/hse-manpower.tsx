import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, ShieldAlert, Users, UserCheck, Timer, AlertTriangle, FileText, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { HseImportDialog } from "@/components/hse-import-dialog";
import { HSE_MANPOWER_IMPORT_COLUMNS, canImportHse } from "@/lib/hse-import-columns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import {
  SectionHeader,
  ReportCard,
  KpiRow,
  KpiTile,
  StatusBadge,
} from "@/components/report-ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  listHseManpower,
  createHseManpower,
  updateHseManpower,
  deleteHseManpower,
  getExpiryStatus,
  SPECIFICATION_LABEL,
  type HseManpower,
  type HseSpecification,
  type ExpiryStatus,
} from "@/lib/hse-api";

const SPECIFICATIONS: HseSpecification[] = ["plant_entry", "wah", "confined_space", "all"];

const formSchema = z
  .object({
    name: z.string().min(1, "Required"),
    nric: z.string().min(1, "Required"),
    phone: z.string().min(1, "Required"),
    contractAttachedTo: z.string().optional().nullable(),
    position: z.string().min(1, "Required"),
    specification: z.enum(["plant_entry", "wah", "confined_space", "all"]),
    ogspValidity: z.string().optional().nullable(),
    cidbValidity: z.string().optional().nullable(),
    medicalValidity: z.string().optional().nullable(),
    eVettingValidity: z.string().optional().nullable(),
    safetyBriefingValidity: z.string().optional().nullable(),
    workLeaderValidity: z.string().optional().nullable(),
    receivingAuthorityValidity: z.string().optional().nullable(),
    confinedSpaceValidity: z.string().optional().nullable(),
    wahValidity: z.string().optional().nullable(),
    shocValidity: z.string().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    const need = (field: keyof typeof val, label: string) => {
      if (!val[field]) ctx.addIssue({ code: "custom", path: [field], message: `${label} is required for this specification` });
    };
    if (val.specification === "wah" || val.specification === "all") need("wahValidity", "WAH validity");
    if (val.specification === "confined_space" || val.specification === "all") need("confinedSpaceValidity", "Confined Space validity");
    if (val.specification === "all") {
      need("workLeaderValidity", "Work Leader validity");
      need("receivingAuthorityValidity", "Receiving Authority validity");
      need("shocValidity", "SHOC validity");
    }
  });

type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  name: "", nric: "", phone: "", contractAttachedTo: "", position: "",
  specification: "plant_entry",
  ogspValidity: "", cidbValidity: "", medicalValidity: "", eVettingValidity: "", safetyBriefingValidity: "",
  workLeaderValidity: "", receivingAuthorityValidity: "", confinedSpaceValidity: "", wahValidity: "", shocValidity: "",
};

/**
 * Validity date with its own state beneath it. The date alone doesn't say
 * whether it still counts, and "no PIMS validity at all" is a third state that
 * must not read as valid.
 */
function ValidityCell({ date }: { date: string | null }) {
  const status: ExpiryStatus = getExpiryStatus(date);
  return (
    <div className="flex flex-col gap-1 items-start">
      <span className="text-xs tabular-nums">{date ?? "—"}</span>
      <StatusBadge
        status={
          date == null
            ? "Incomplete"
            : status === "expired"
              ? "Expired"
              : status === "expiring_soon"
                ? "Expiring"
                : "Valid"
        }
      />
    </div>
  );
}

type CertKey = Extract<keyof HseManpower, `${string}Validity`>;

/**
 * Every validity date the register holds, in the order HSE reads them: the
 * five PIMS inputs first, then the five independent certificates.
 *
 * `requiredFor` marks which specifications actually oblige a certificate —
 * it mirrors the superRefine in `insertHseManpowerSchema`. The five PIMS
 * inputs have none because they are expected of everyone; a gap in any of
 * them is what makes PIMS validity "Incomplete".
 */
const CERT_COLUMNS: { key: CertKey; label: string; requiredFor?: HseSpecification[] }[] = [
  { key: "ogspValidity", label: "OGSP" },
  { key: "cidbValidity", label: "CIDB" },
  { key: "medicalValidity", label: "Medical" },
  { key: "eVettingValidity", label: "E-Vetting" },
  { key: "safetyBriefingValidity", label: "Safety Briefing" },
  { key: "wahValidity", label: "WAH", requiredFor: ["wah", "all"] },
  { key: "confinedSpaceValidity", label: "Confined Space", requiredFor: ["confined_space", "all"] },
  { key: "shocValidity", label: "SHOC", requiredFor: ["all"] },
  { key: "workLeaderValidity", label: "Work Leader", requiredFor: ["all"] },
  { key: "receivingAuthorityValidity", label: "Receiving Authority", requiredFor: ["all"] },
];

/**
 * One certificate date. Compact by necessity — sixteen columns share the
 * width — so the state rides on the colour of the date itself rather than a
 * badge, and a blank is only called out in red where that specification
 * actually requires the certificate.
 */
function CertCell({ date, applicable }: { date: string | null; applicable: boolean }) {
  if (!date) {
    return applicable
      ? <span className="text-[11px] text-destructive">Missing</span>
      : <span className="text-[11px] text-muted-foreground/40">—</span>;
  }
  const status = getExpiryStatus(date);
  return (
    <span
      className={cn(
        "text-[11px] tabular-nums whitespace-nowrap",
        status === "expired" && "text-destructive font-medium",
        status === "expiring_soon" && "text-amber-600 font-medium",
      )}
    >
      {date}
    </span>
  );
}

function ManpowerFormFields({ register, watch, control, errors }: { register: ReturnType<typeof useForm<FormValues>>["register"]; watch: ReturnType<typeof useForm<FormValues>>["watch"]; control: ReturnType<typeof useForm<FormValues>>["control"]; errors: ReturnType<typeof useForm<FormValues>>["formState"]["errors"] }) {
  const specification = watch("specification");
  const showWah = specification === "wah" || specification === "all";
  const showConfinedSpace = specification === "confined_space" || specification === "all";
  const showAllExtras = specification === "all";

  const field = (label: string, name: keyof FormValues, type: "text" | "date" = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} type={type} {...register(name as any)} />
      {errors[name] && <p className="text-xs text-destructive">{errors[name]?.message as string}</p>}
    </div>
  );

  return (
    <div className="grid grid-cols-2 gap-4 py-2">
      {field("Full name", "name")}
      {field("NRIC", "nric")}
      {field("Phone number", "phone")}
      {field("Contract attached to", "contractAttachedTo")}
      {field("Position", "position")}

      <div className="space-y-1.5">
        <Label>Specification</Label>
        <Controller
          control={control}
          name="specification"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {SPECIFICATIONS.map((s) => <SelectItem key={s} value={s}>{SPECIFICATION_LABEL[s]}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="col-span-2 border-t pt-3 mt-1">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">PIMS inputs (earliest of these five becomes the PIMS validity)</p>
      </div>
      {field("OGSP validity", "ogspValidity", "date")}
      {field("CIDB validity", "cidbValidity", "date")}
      {field("Medical validity", "medicalValidity", "date")}
      {field("E-Vetting validity", "eVettingValidity", "date")}
      {field("Safety Briefing validity", "safetyBriefingValidity", "date")}

      <div className="col-span-2 border-t pt-3 mt-1">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Independent certificates (not part of PIMS)</p>
      </div>
      {showAllExtras && field("Work Leader validity", "workLeaderValidity", "date")}
      {showAllExtras && field("Receiving Authority validity", "receivingAuthorityValidity", "date")}
      {showConfinedSpace && field("Confined Space validity", "confinedSpaceValidity", "date")}
      {showWah && field("WAH validity", "wahValidity", "date")}
      {showAllExtras && field("SHOC validity", "shocValidity", "date")}
    </div>
  );
}

export default function HseManpowerPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<HseManpower | null>(null);

  const { data: records, isLoading } = useQuery({ queryKey: ["hse-manpower"], queryFn: listHseManpower });

  const { register, control, handleSubmit, watch, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["hse-manpower"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createHseManpower(values as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Manpower registered" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) => updateHseManpower(editing!.id, values as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Record updated" }); },
    onError: (err: unknown) => toast({ title: "Failed to update", description: String(err), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteHseManpower(id),
    onSuccess: () => { invalidate(); toast({ title: "Record removed" }); },
    onError: (err: unknown) => toast({ title: "Failed to remove", description: String(err), variant: "destructive" }),
  });

  function openCreate() {
    setEditing(null);
    reset(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(record: HseManpower) {
    setEditing(record);
    reset({ ...EMPTY_FORM, ...record });
    setDialogOpen(true);
  }

  function onSubmit(raw: FormValues) {
    // Strip empty strings so optional date fields become null/undefined
    // (PostgreSQL date columns reject "", only accept null or a valid date)
    const values = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, v === "" ? null : v])
    ) as FormValues;

    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  /** Roster readiness, counted from the PIMS validity the server computes. */
  const counts = (records ?? []).reduce(
    (acc, r) => {
      const s = r.pimsValidity == null ? "incomplete" : getExpiryStatus(r.pimsValidity);
      acc[s === "not_applicable" ? "incomplete" : s]++;
      return acc;
    },
    { valid: 0, expiring_soon: 0, expired: 0, incomplete: 0 } as Record<string, number>,
  );

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <ShieldAlert className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          Manpower Plant Entry Monitoring
        </h1>
        <span className="text-[11px] text-muted-foreground">
          HSE registry of manpower certification and access validity.
        </span>
        {/* The import button lives outside the Dialog: inside a DialogTrigger
            asChild it would be a second child and blow up React.Children.only. */}
        <div className="ml-auto flex items-center gap-2">
        {canImportHse(user?.role) && (
          <Button variant="outline" onClick={() => setImportOpen(true)} className="gap-1.5">
            <Upload className="h-4 w-4" /> Import
          </Button>
        )}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> Register manpower</Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing ? "Edit manpower record" : "Register manpower"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)}>
              <ManpowerFormFields register={register} watch={watch} control={control} errors={errors} />
              <DialogFooter>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                  {editing ? "Save changes" : "Register"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <SectionHeader>Roster Readiness</SectionHeader>

      <KpiRow cols={5}>
        <KpiTile
          label="Total Personnel"
          value={records?.length ?? 0}
          sub="On the HSE roster"
          accent="teal"
          icon={<Users className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Valid"
          value={counts.valid}
          sub="Beyond 30 days"
          accent="green"
          icon={<UserCheck className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Expiring Soon"
          value={counts.expiring_soon}
          sub="Within 30 days"
          accent="amber"
          icon={<Timer className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Expired"
          value={counts.expired}
          sub="Immediate renewal"
          accent="red"
          icon={<AlertTriangle className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Incomplete"
          value={counts.incomplete}
          sub="Missing a certificate"
          accent="orange"
          icon={<FileText className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <ReportCard title="Manpower Register" bodyClassName="overflow-x-auto -mx-4 px-4">
        <Table>
          <TableHeader>
            {/* Two header rows: at sixteen columns the certificate dates need
                telling apart, and which five feed PIMS is the distinction
                that actually matters when reading a row. */}
            <TableRow>
              <TableHead rowSpan={2} className="sticky left-0 bg-card z-10 min-w-[150px]">Name</TableHead>
              <TableHead rowSpan={2}>NRIC</TableHead>
              <TableHead rowSpan={2}>Position</TableHead>
              <TableHead rowSpan={2}>Contract</TableHead>
              <TableHead rowSpan={2}>Specification</TableHead>
              <TableHead rowSpan={2}>PIMS validity</TableHead>
              <TableHead colSpan={5} className="text-center border-l text-[10px] uppercase tracking-wide">
                PIMS inputs
              </TableHead>
              <TableHead colSpan={5} className="text-center border-l text-[10px] uppercase tracking-wide">
                Independent certificates
              </TableHead>
              <TableHead rowSpan={2} className="w-20 border-l"></TableHead>
            </TableRow>
            <TableRow>
              {CERT_COLUMNS.map((c, i) => (
                <TableHead
                  key={c.key}
                  className={cn(
                    "text-[10px] whitespace-nowrap",
                    (i === 0 || i === 5) && "border-l",
                  )}
                >
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={17} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && records?.length === 0 && (
              <TableRow><TableCell colSpan={17} className="text-center text-muted-foreground py-8">No manpower registered yet.</TableCell></TableRow>
            )}
            {records?.map((r) => (
              <TableRow key={r.id} className="group">
                <TableCell className="font-medium sticky left-0 bg-card group-hover:bg-muted/50 z-10">{r.name}</TableCell>
                <TableCell className="whitespace-nowrap">{r.nric}</TableCell>
                <TableCell>{r.position}</TableCell>
                <TableCell>{r.contractAttachedTo || "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{SPECIFICATION_LABEL[r.specification]}</TableCell>
                <TableCell><ValidityCell date={r.pimsValidity} /></TableCell>
                {CERT_COLUMNS.map((c, i) => (
                  <TableCell key={c.key} className={cn((i === 0 || i === 5) && "border-l")}>
                    <CertCell
                      date={r[c.key]}
                      applicable={!c.requiredFor || c.requiredFor.includes(r.specification)}
                    />
                  </TableCell>
                ))}
                <TableCell className="border-l">
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => deleteMutation.mutate(r.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <p className="text-[10px] text-muted-foreground">
        PIMS validity is the earliest of the five base certificates and is never
        stored — it is recomputed on every read. Anyone missing any of the five
        has no PIMS validity at all, shown as "Incomplete" rather than as a date.
        In the certificate columns a red date is expired, amber expires within
        30 days, "Missing" means the specification requires it and it is blank,
        and a grey dash means that specification does not require it.
      </p>

      {canImportHse(user?.role) && (
        <HseImportDialog
          title="Import Manpower Records"
          description="Download the template, fill in one row per person, then upload it here. Rows are created one by one, so a bad row is skipped and reported rather than failing the file."
          fileName="HSE_Manpower_Import_Template"
          columns={HSE_MANPOWER_IMPORT_COLUMNS}
          createRow={(v) => createHseManpower(v as any)}
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={invalidate}
        />
      )}
    </div>
  );
}
