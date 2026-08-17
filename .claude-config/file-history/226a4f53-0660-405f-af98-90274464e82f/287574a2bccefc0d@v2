import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, CheckCircle2, AlertTriangle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/components/auth-provider";
import { useToast } from "@/hooks/use-toast";
import { listUaucReports, createUaucReport, updateUaucReport, deleteUaucReport, type UaucReport } from "@/lib/uauc-api";

const formSchema = z.object({
  observationDate: z.string().min(1, "Required"),
  company: z.string().min(1, "Required"),
  reporter: z.string().min(1, "Required"),
  activityDuringObservation: z.string().min(1, "Required"),
  location: z.string().min(1, "Required"),
  observation: z.string().min(1, "Required"),
  stopWork: z.enum(["yes", "no"]),
  correctiveActionImmediate: z.string().optional().nullable(),
  status: z.enum(["open", "closed"]),
  dateReportClosed: z.string().optional().nullable(),
}).superRefine((val, ctx) => {
  if (val.status === "closed" && !val.dateReportClosed) {
    ctx.addIssue({ code: "custom", path: ["dateReportClosed"], message: "Required when status is closed" });
  }
});

type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  observationDate: "", company: "", reporter: "", activityDuringObservation: "",
  location: "", observation: "", stopWork: "no", correctiveActionImmediate: "",
  status: "open", dateReportClosed: "",
};

function toFormValues(r: UaucReport): FormValues {
  return {
    observationDate: r.observationDate, company: r.company, reporter: r.reporter,
    activityDuringObservation: r.activityDuringObservation, location: r.location, observation: r.observation,
    stopWork: r.stopWork ? "yes" : "no", correctiveActionImmediate: r.correctiveActionImmediate ?? "",
    status: r.status, dateReportClosed: r.dateReportClosed ?? "",
  };
}

export default function UaucPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<UaucReport | null>(null);
  const [pendingDelete, setPendingDelete] = useState<UaucReport | null>(null);

  const { data: reports, isLoading } = useQuery({ queryKey: ["uauc-reports"], queryFn: listUaucReports });

  const { register, control, handleSubmit, watch, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });
  const status = watch("status");

  // Mirrors requireHseSuperAdmin on the server, which is what actually
  // enforces this — the button is hidden for everyone else so a deletion
  // they can't perform is never offered.
  const canDelete =
    user?.role === "super_admin" || user?.role === "hse_super_admin";

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["uauc-reports"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createUaucReport({ ...values, stopWork: values.stopWork === "yes" } as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "UAUC report recorded" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) => updateUaucReport(editing!.id, { ...values, stopWork: values.stopWork === "yes" } as any),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Report updated" }); },
    onError: (err: unknown) => toast({ title: "Failed to update", description: String(err), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (r: UaucReport) => deleteUaucReport(r.id),
    onSuccess: () => { invalidate(); setPendingDelete(null); toast({ title: "Report deleted" }); },
    onError: (err: unknown) => toast({ title: "Failed to delete", description: err instanceof Error ? err.message : String(err), variant: "destructive" }),
  });

  const closeMutation = useMutation({
    mutationFn: (r: UaucReport) => updateUaucReport(r.id, { status: "closed", dateReportClosed: new Date().toISOString().slice(0, 10) }),
    onSuccess: () => { invalidate(); toast({ title: "Report closed" }); },
    onError: (err: unknown) => toast({ title: "Failed to close", description: String(err), variant: "destructive" }),
  });

  function openCreate() {
    setEditing(null);
    reset(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(r: UaucReport) {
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
          <h1 className="text-2xl font-semibold flex items-center gap-2"><AlertTriangle className="h-5 w-5" /> UAUC Submission Record</h1>
          <p className="text-muted-foreground">Unsafe Act, Unsafe Condition reports transcribed from physical forms.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> Record submission</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing ? "Edit UAUC report" : "Record UAUC submission"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="observationDate">Observation date</Label>
                  <Input id="observationDate" type="date" {...register("observationDate")} />
                  {errors.observationDate && <p className="text-xs text-destructive">{errors.observationDate.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="company">Company</Label>
                  <Input id="company" {...register("company")} />
                  {errors.company && <p className="text-xs text-destructive">{errors.company.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reporter">Reporter</Label>
                  <Input id="reporter" {...register("reporter")} />
                  {errors.reporter && <p className="text-xs text-destructive">{errors.reporter.message}</p>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location">Location</Label>
                  <Input id="location" {...register("location")} />
                  {errors.location && <p className="text-xs text-destructive">{errors.location.message}</p>}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="activityDuringObservation">Activity during observation</Label>
                <Input id="activityDuringObservation" {...register("activityDuringObservation")} />
                {errors.activityDuringObservation && <p className="text-xs text-destructive">{errors.activityDuringObservation.message}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="observation">Observation</Label>
                <Textarea id="observation" rows={3} {...register("observation")} />
                {errors.observation && <p className="text-xs text-destructive">{errors.observation.message}</p>}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Stop work</Label>
                  <Controller control={control} name="stopWork" render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="no">No</SelectItem>
                        <SelectItem value="yes">Yes</SelectItem>
                      </SelectContent>
                    </Select>
                  )} />
                </div>
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Controller control={control} name="status" render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="closed">Closed</SelectItem>
                      </SelectContent>
                    </Select>
                  )} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="correctiveActionImmediate">Corrective action (immediate)</Label>
                <Textarea id="correctiveActionImmediate" rows={2} {...register("correctiveActionImmediate")} />
              </div>

              {status === "closed" && (
                <div className="space-y-1.5">
                  <Label htmlFor="dateReportClosed">Date report closed</Label>
                  <Input id="dateReportClosed" type="date" {...register("dateReportClosed")} />
                  {errors.dateReportClosed && <p className="text-xs text-destructive">{errors.dateReportClosed.message}</p>}
                </div>
              )}

              <DialogFooter>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                  {editing ? "Save changes" : "Record submission"}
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
              <TableHead>Company</TableHead>
              <TableHead>Reporter</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Stop work</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && reports?.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No submissions recorded yet.</TableCell></TableRow>
            )}
            {reports?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.observationDate}</TableCell>
                <TableCell>{r.company}</TableCell>
                <TableCell>{r.reporter}</TableCell>
                <TableCell>{r.location}</TableCell>
                <TableCell>{r.stopWork ? <Badge variant="destructive">Yes</Badge> : "No"}</TableCell>
                <TableCell>
                  <Badge variant={r.status === "open" ? "secondary" : "default"} className="capitalize">{r.status}</Badge>
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                    {r.status === "open" && (
                      <Button size="icon" variant="ghost" onClick={() => closeMutation.mutate(r)} title="Close report">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setPendingDelete(r)}
                        title="Delete report"
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Deletion is permanent and there is no audit trail behind it, so the
          confirmation names the exact record rather than asking in general. */}
      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => {
          if (!o) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this UAUC report?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && (
                <>
                  The report by <strong>{pendingDelete.reporter}</strong> at{" "}
                  <strong>{pendingDelete.location}</strong> on{" "}
                  <strong>{pendingDelete.observationDate}</strong> will be
                  removed permanently. This can't be undone. If the observation
                  simply no longer needs action, close the report instead.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Keep the dialog up until the request settles, so a failure
                // surfaces against the record it belongs to.
                e.preventDefault();
                if (pendingDelete) deleteMutation.mutate(pendingDelete);
              }}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete report"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
