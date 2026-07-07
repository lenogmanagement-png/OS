import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  listInspections,
  listInspectionContracts,
  createInspection,
  updateInspection,
  type InspectionRecord,
} from "@/lib/inspection-api";

const formSchema = z.object({
  contractId: z.coerce.number().min(1, "Select a contract"),
  inspectionDate: z.string().min(1, "Required"),
  workActivity: z.string().min(1, "Required"),
  location: z.string().optional().nullable(),
  inspectedBy: z.string().optional().nullable(),
  finding: z.string().min(1, "Required"),
  result: z.enum(["pass", "fail"]),
  correctiveActionImmediate: z.string().optional().nullable(),
  correctiveActionDueDate: z.string().optional().nullable(),
  preventiveAction: z.string().optional().nullable(),
  preventiveActionDueDate: z.string().optional().nullable(),
}).superRefine((val, ctx) => {
  if (val.result === "fail") {
    const need = (field: keyof typeof val, label: string) => {
      if (!val[field]) ctx.addIssue({ code: "custom", path: [field], message: `${label} is required` });
    };
    need("correctiveActionImmediate", "Corrective action");
    need("correctiveActionDueDate", "Corrective action due date");
    need("preventiveAction", "Preventive action");
    need("preventiveActionDueDate", "Preventive action due date");
  }
});
type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  contractId: 0, inspectionDate: "", workActivity: "", location: "", inspectedBy: "",
  finding: "", result: "pass",
  correctiveActionImmediate: "", correctiveActionDueDate: "", preventiveAction: "", preventiveActionDueDate: "",
};

function toFormValues(r: InspectionRecord): FormValues {
  return {
    contractId: r.contractId, inspectionDate: r.inspectionDate, workActivity: r.workActivity,
    location: r.location ?? "", inspectedBy: r.inspectedBy ?? "", finding: r.finding, result: r.result,
    correctiveActionImmediate: r.correctiveActionImmediate ?? "", correctiveActionDueDate: r.correctiveActionDueDate ?? "",
    preventiveAction: r.preventiveAction ?? "", preventiveActionDueDate: r.preventiveActionDueDate ?? "",
  };
}

export default function InspectionSchedulePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InspectionRecord | null>(null);

  const { data: inspections, isLoading } = useQuery({ queryKey: ["inspections"], queryFn: listInspections });
  const { data: contracts } = useQuery({ queryKey: ["inspection-contracts"], queryFn: listInspectionContracts });

  const { register, control, handleSubmit, watch, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });
  const result = watch("result");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["inspections"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createInspection(values as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Inspection recorded" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: (values: FormValues) => updateInspection(editing!.id, values as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Inspection updated" }); },
    onError: (err: unknown) => toast({ title: "Failed to update", description: String(err), variant: "destructive" }),
  });

  function openCreate() {
    setEditing(null);
    reset(EMPTY_FORM);
    setDialogOpen(true);
  }
  function openEdit(r: InspectionRecord) {
    setEditing(r);
    reset(toFormValues(r));
    setDialogOpen(true);
  }
  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><ClipboardCheck className="h-5 w-5" /> Inspection Schedule</h1>
          <p className="text-muted-foreground">Planned inspections of ongoing work activity on active contracts.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> Record inspection</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editing ? "Edit inspection" : "Record inspection"}</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Contract</Label>
                  <Controller control={control} name="contractId" render={({ field }) => (
                    <Select value={field.value ? String(field.value) : ""} onValueChange={(v) => field.onChange(Number(v))}>
                      <SelectTrigger><SelectValue placeholder="Select contract" /></SelectTrigger>
                      <SelectContent>
                        {contracts?.map((c) => (
                          <SelectItem key={c.id} value={String(c.id)}>{c.ctrNumber || `Contract #${c.id}`}{c.cancelled ? " (cancelled)" : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )} />
                  {errors.contractId && <p className="text-xs text-destructive">{errors.contractId.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inspectionDate">Inspection date</Label>
                  <Input id="inspectionDate" type="date" {...register("inspectionDate")} />
                  {errors.inspectionDate && <p className="text-xs text-destructive">{errors.inspectionDate.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location">Location</Label>
                  <Input id="location" {...register("location")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inspectedBy">Inspected by</Label>
                  <Input id="inspectedBy" {...register("inspectedBy")} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="workActivity">Work activity inspected</Label>
                <Input id="workActivity" {...register("workActivity")} />
                {errors.workActivity && <p className="text-xs text-destructive">{errors.workActivity.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="finding">Finding</Label>
                <Textarea id="finding" rows={2} {...register("finding")} />
                {errors.finding && <p className="text-xs text-destructive">{errors.finding.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label>Result</Label>
                <Controller control={control} name="result" render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pass">Pass</SelectItem>
                      <SelectItem value="fail">Fail</SelectItem>
                    </SelectContent>
                  </Select>
                )} />
              </div>

              {result === "fail" && (
                <div className="space-y-4 border-t pt-4">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Corrective and preventive action</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5 col-span-2">
                      <Label htmlFor="correctiveActionImmediate">Corrective action (immediate)</Label>
                      <Textarea id="correctiveActionImmediate" rows={2} {...register("correctiveActionImmediate")} />
                      {errors.correctiveActionImmediate && <p className="text-xs text-destructive">{errors.correctiveActionImmediate.message}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="correctiveActionDueDate">Corrective action due date</Label>
                      <Input id="correctiveActionDueDate" type="date" {...register("correctiveActionDueDate")} />
                      {errors.correctiveActionDueDate && <p className="text-xs text-destructive">{errors.correctiveActionDueDate.message}</p>}
                    </div>
                    <div className="space-y-1.5 col-span-2">
                      <Label htmlFor="preventiveAction">Preventive action</Label>
                      <Textarea id="preventiveAction" rows={2} {...register("preventiveAction")} />
                      {errors.preventiveAction && <p className="text-xs text-destructive">{errors.preventiveAction.message}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="preventiveActionDueDate">Preventive action due date</Label>
                      <Input id="preventiveActionDueDate" type="date" {...register("preventiveActionDueDate")} />
                      {errors.preventiveActionDueDate && <p className="text-xs text-destructive">{errors.preventiveActionDueDate.message}</p>}
                    </div>
                  </div>
                </div>
              )}

              <DialogFooter>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                  {editing ? "Save changes" : "Record inspection"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Contract</TableHead>
              <TableHead>Work activity</TableHead>
              <TableHead>Result</TableHead>
              <TableHead>Case</TableHead>
              <TableHead>Corrective due</TableHead>
              <TableHead>Preventive due</TableHead>
              <TableHead className="w-16"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && inspections?.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-8">No inspections recorded yet.</TableCell></TableRow>
            )}
            {inspections?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.inspectionDate}</TableCell>
                <TableCell>{r.ctrNumber || `#${r.contractId}`}</TableCell>
                <TableCell>{r.workActivity}</TableCell>
                <TableCell><Badge variant={r.result === "pass" ? "default" : "destructive"} className="capitalize">{r.result}</Badge></TableCell>
                <TableCell>
                  {r.caseStatus ? <Badge variant={r.caseStatus === "open" ? "secondary" : "default"} className="capitalize">{r.caseStatus}</Badge> : <span className="text-xs text-muted-foreground">—</span>}
                </TableCell>
                <TableCell>{r.correctiveActionDueDate ?? "—"}</TableCell>
                <TableCell>{r.preventiveActionDueDate ?? "—"}</TableCell>
                <TableCell><Button size="icon" variant="ghost" onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
