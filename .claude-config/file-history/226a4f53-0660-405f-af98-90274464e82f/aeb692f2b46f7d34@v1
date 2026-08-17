import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, CheckCircle2, ListTodo, AlertOctagon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { listOpenActionItems, createOpenActionItem, closeOpenActionItem, type OpenActionItem } from "@/lib/open-action-items-api";

const formSchema = z.object({
  title: z.string().min(1, "Required"),
  description: z.string().optional(),
  correctiveAction: z.string().min(1, "Required"),
  correctiveActionDueDate: z.string().min(1, "Required"),
  preventiveAction: z.string().optional(),
  preventiveActionDueDate: z.string().optional(),
});
type FormValues = z.infer<typeof formSchema>;

const SOURCE_LABEL: Record<OpenActionItem["sourceType"], string> = {
  inspection: "Inspection",
  boc: "BOC",
  manual: "Manual",
};

export default function OpenActionItemsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: items, isLoading } = useQuery({ queryKey: ["open-action-items"], queryFn: listOpenActionItems });

  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { title: "", description: "", correctiveAction: "", correctiveActionDueDate: "", preventiveAction: "", preventiveActionDueDate: "" },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["open-action-items"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createOpenActionItem(values),
    onSuccess: () => { invalidate(); setDialogOpen(false); reset(); toast({ title: "Action item created" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });
  const closeMutation = useMutation({
    mutationFn: (id: number) => closeOpenActionItem(id),
    onSuccess: () => { invalidate(); toast({ title: "Action item closed" }); },
    onError: (err: unknown) => toast({ title: "Failed to close", description: String(err), variant: "destructive" }),
  });

  const openItems = items?.filter((i) => i.status === "open") ?? [];
  const overdueCount = openItems.filter((i) => i.overdue).length;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><ListTodo className="h-5 w-5" /> Open Action Item</h1>
          <p className="text-muted-foreground">
            {openItems.length} open{overdueCount > 0 && <span className="text-destructive font-medium"> · {overdueCount} overdue</span>}
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => reset()}><Plus className="h-4 w-4 mr-1" /> New action item</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>New Open Action Item</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit((v) => createMutation.mutate(v))} className="space-y-4 py-2">
              <div className="space-y-1.5"><Label>Title</Label><Input {...register("title")} />{errors.title && <p className="text-xs text-destructive">{errors.title.message}</p>}</div>
              <div className="space-y-1.5"><Label>Description</Label><Textarea rows={2} {...register("description")} /></div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5"><Label>Corrective action</Label><Textarea rows={2} {...register("correctiveAction")} />{errors.correctiveAction && <p className="text-xs text-destructive">{errors.correctiveAction.message}</p>}</div>
                <div className="space-y-1.5"><Label>Corrective due date</Label><Input type="date" {...register("correctiveActionDueDate")} />{errors.correctiveActionDueDate && <p className="text-xs text-destructive">{errors.correctiveActionDueDate.message}</p>}</div>
                <div className="space-y-1.5"><Label>Preventive action (optional)</Label><Textarea rows={2} {...register("preventiveAction")} /></div>
                <div className="space-y-1.5"><Label>Preventive due date (optional)</Label><Input type="date" {...register("preventiveActionDueDate")} /></div>
              </div>
              <DialogFooter><Button type="submit" disabled={createMutation.isPending}>Create</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Corrective due</TableHead>
              <TableHead>Preventive due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-16"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && items?.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">No open action items yet.</TableCell></TableRow>
            )}
            {items?.map((i) => (
              <TableRow key={i.id}>
                <TableCell><Badge variant="outline">{SOURCE_LABEL[i.sourceType]}</Badge></TableCell>
                <TableCell className="max-w-xs truncate" title={i.title}>{i.title}</TableCell>
                <TableCell>
                  <span className={i.overdue ? "text-destructive font-medium flex items-center gap-1" : ""}>
                    {i.overdue && <AlertOctagon className="h-3.5 w-3.5" />} {i.correctiveActionDueDate}
                  </span>
                </TableCell>
                <TableCell>{i.preventiveActionDueDate ?? "—"}</TableCell>
                <TableCell><Badge variant={i.status === "open" ? "secondary" : "default"} className="capitalize">{i.status}</Badge></TableCell>
                <TableCell>
                  {i.status === "open" && (
                    <Button size="icon" variant="ghost" title="Close" onClick={() => closeMutation.mutate(i.id)}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
