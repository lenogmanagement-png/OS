import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, ListPlus, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { listBocReports, createBocReport, updateBocReport, createActionItemFromBoc, BOC_CATEGORIES, type BocReport } from "@/lib/boc-api";

const formSchema = z.object({
  bocDate: z.string().min(1, "Required"),
  workerName: z.string().min(1, "Required"),
  workerIc: z.string().min(1, "Required"),
  area: z.string().min(1, "Required"),
  unit: z.string().min(1, "Required"),
  location: z.string().min(1, "Required"),
  bocTime: z.string().min(1, "Required"),
  behaviour: z.enum(["desired", "undesired"]),
  category: z.enum(BOC_CATEGORIES),
});
type FormValues = z.infer<typeof formSchema>;

const actionItemSchema = z.object({
  correctiveAction: z.string().min(1, "Required"),
  correctiveActionDueDate: z.string().min(1, "Required"),
  preventiveAction: z.string().optional(),
  preventiveActionDueDate: z.string().optional(),
});
type ActionItemValues = z.infer<typeof actionItemSchema>;

export default function BocPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<BocReport | null>(null);
  const [actionItemFor, setActionItemFor] = useState<BocReport | null>(null);

  const { data: reports, isLoading } = useQuery({ queryKey: ["boc-reports"], queryFn: listBocReports });

  const { register, control, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { bocDate: "", workerName: "", workerIc: "", area: "", unit: "", location: "", bocTime: "", behaviour: "undesired", category: "General HSE" },
  });

  const actionItemForm = useForm<ActionItemValues>({
    resolver: zodResolver(actionItemSchema),
    defaultValues: { correctiveAction: "", correctiveActionDueDate: "", preventiveAction: "", preventiveActionDueDate: "" },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["boc-reports"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createBocReport(values),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "BOC recorded" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: (values: FormValues) => updateBocReport(editing!.id, values),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "BOC updated" }); },
    onError: (err: unknown) => toast({ title: "Failed to update", description: String(err), variant: "destructive" }),
  });
  const createActionItemMutation = useMutation({
    mutationFn: (values: ActionItemValues) => createActionItemFromBoc(actionItemFor!.id, values),
    onSuccess: () => { invalidate(); setActionItemFor(null); queryClient.invalidateQueries({ queryKey: ["open-action-items"] }); toast({ title: "Open Action Item created" }); },
    onError: (err: unknown) => toast({ title: "Failed to create action item", description: String(err), variant: "destructive" }),
  });

  function openCreate() {
    setEditing(null);
    reset({ bocDate: "", workerName: "", workerIc: "", area: "", unit: "", location: "", bocTime: "", behaviour: "undesired", category: "General HSE" });
    setDialogOpen(true);
  }
  function openEdit(r: BocReport) {
    setEditing(r);
    reset(r);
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
          <h1 className="text-2xl font-semibold flex items-center gap-2"><Scale className="h-5 w-5" /> BOC Record</h1>
          <p className="text-muted-foreground">Client issued Balance of Consequence submissions.</p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> Record BOC</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{editing ? "Edit BOC record" : "Record BOC"}</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5"><Label htmlFor="bocDate">Date of BOC</Label><Input id="bocDate" type="date" {...register("bocDate")} />{errors.bocDate && <p className="text-xs text-destructive">{errors.bocDate.message}</p>}</div>
                <div className="space-y-1.5"><Label htmlFor="bocTime">Time BOC</Label><Input id="bocTime" type="time" {...register("bocTime")} />{errors.bocTime && <p className="text-xs text-destructive">{errors.bocTime.message}</p>}</div>
                <div className="space-y-1.5"><Label htmlFor="workerName">Name of BOC's worker</Label><Input id="workerName" {...register("workerName")} />{errors.workerName && <p className="text-xs text-destructive">{errors.workerName.message}</p>}</div>
                <div className="space-y-1.5"><Label htmlFor="workerIc">IC number</Label><Input id="workerIc" {...register("workerIc")} />{errors.workerIc && <p className="text-xs text-destructive">{errors.workerIc.message}</p>}</div>
                <div className="space-y-1.5"><Label htmlFor="area">Area</Label><Input id="area" {...register("area")} />{errors.area && <p className="text-xs text-destructive">{errors.area.message}</p>}</div>
                <div className="space-y-1.5"><Label htmlFor="unit">Unit</Label><Input id="unit" {...register("unit")} />{errors.unit && <p className="text-xs text-destructive">{errors.unit.message}</p>}</div>
                <div className="space-y-1.5 col-span-2"><Label htmlFor="location">Location</Label><Input id="location" {...register("location")} />{errors.location && <p className="text-xs text-destructive">{errors.location.message}</p>}</div>
                <div className="space-y-1.5">
                  <Label>Behaviour</Label>
                  <Controller control={control} name="behaviour" render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="desired">Desired</SelectItem><SelectItem value="undesired">Undesired</SelectItem></SelectContent>
                    </Select>
                  )} />
                </div>
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Controller control={control} name="category" render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{BOC_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                    </Select>
                  )} />
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>{editing ? "Save changes" : "Record BOC"}</Button>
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
              <TableHead>Worker</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Behaviour</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Case</TableHead>
              <TableHead className="w-28"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && reports?.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No BOC records yet.</TableCell></TableRow>
            )}
            {reports?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.bocDate}</TableCell>
                <TableCell>{r.workerName}</TableCell>
                <TableCell>{r.category}</TableCell>
                <TableCell>
                  <Badge variant={r.behaviour === "undesired" ? "destructive" : "default"} className="capitalize">{r.behaviour}</Badge>
                </TableCell>
                <TableCell>{r.location}</TableCell>
                <TableCell>
                  {r.caseStatus ? <Badge variant={r.caseStatus === "open" ? "secondary" : "default"} className="capitalize">{r.caseStatus}</Badge> : <span className="text-xs text-muted-foreground">No action item</span>}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                    {!r.caseStatus && (
                      <Button size="icon" variant="ghost" title="Create Open Action Item" onClick={() => { setActionItemFor(r); actionItemForm.reset(); }}>
                        <ListPlus className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!actionItemFor} onOpenChange={(open) => !open && setActionItemFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Open Action Item</DialogTitle></DialogHeader>
          <form onSubmit={actionItemForm.handleSubmit((v) => createActionItemMutation.mutate(v))} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Corrective action</Label>
              <Textarea rows={2} {...actionItemForm.register("correctiveAction")} />
              {actionItemForm.formState.errors.correctiveAction && <p className="text-xs text-destructive">{actionItemForm.formState.errors.correctiveAction.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Corrective action due date</Label>
              <Input type="date" {...actionItemForm.register("correctiveActionDueDate")} />
              {actionItemForm.formState.errors.correctiveActionDueDate && <p className="text-xs text-destructive">{actionItemForm.formState.errors.correctiveActionDueDate.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Preventive action (optional)</Label>
              <Textarea rows={2} {...actionItemForm.register("preventiveAction")} />
            </div>
            <div className="space-y-1.5">
              <Label>Preventive action due date (optional)</Label>
              <Input type="date" {...actionItemForm.register("preventiveActionDueDate")} />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={createActionItemMutation.isPending}>Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
