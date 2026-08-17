import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  CheckCircle2,
  ListTodo,
  AlertOctagon,
  Search,
  X,
  CircleDot,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { KpiRow, KpiTile } from "@/components/report-ui";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  listOpenActionItems,
  createOpenActionItem,
  closeOpenActionItem,
  effectiveDueDate,
  type OpenActionItem,
} from "@/lib/open-action-items-api";

// Corrective and preventive action are no longer asked for here. An action
// item is one thing to do, one owner, one date — items raised from an
// inspection or a BOC still carry their source record's corrective and
// preventive detail, and it is shown in the description rather than as its
// own pair of fields nobody was filling in.
const formSchema = z.object({
  title: z.string().min(1, "Required"),
  description: z.string().optional(),
  itemAction: z.string().min(1, "Required"),
  pic: z.string().optional(),
  dueDate: z.string().min(1, "Required"),
});
type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  title: "",
  description: "",
  itemAction: "",
  pic: "",
  dueDate: "",
};

const SOURCE_LABEL: Record<OpenActionItem["sourceType"], string> = {
  inspection: "Inspection",
  boc: "BOC",
  toolbox_meeting: "Toolbox",
  manual: "Manual",
};

export default function OpenActionItemsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: items, isLoading } = useQuery({ queryKey: ["open-action-items"], queryFn: listOpenActionItems });

  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["open-action-items"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createOpenActionItem(values),
    onSuccess: () => { invalidate(); setDialogOpen(false); reset(EMPTY_FORM); toast({ title: "Action item created" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });
  const closeMutation = useMutation({
    mutationFn: (id: number) => closeOpenActionItem(id),
    onSuccess: () => { invalidate(); toast({ title: "Action item closed" }); },
    onError: (err: unknown) => toast({ title: "Failed to close", description: String(err), variant: "destructive" }),
  });

  // ── Filters ──────────────────────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("__all__");
  const [statusFilter, setStatusFilter] = useState("__all__");
  const [picFilter, setPicFilter] = useState("__all__");
  const [dueFilter, setDueFilter] = useState("__all__");

  const all = items ?? [];
  const pics = Array.from(
    new Set(all.map((i) => i.pic).filter((p): p is string => !!p?.trim())),
  ).sort();

  const needle = search.trim().toLowerCase();
  const filtered = all.filter((i) => {
    if (sourceFilter !== "__all__" && i.sourceType !== sourceFilter) return false;
    if (statusFilter !== "__all__" && i.status !== statusFilter) return false;
    if (picFilter !== "__all__" && i.pic !== picFilter) return false;
    // Overdue is computed server-side per read; "due" here just reads it back.
    if (dueFilter === "overdue" && !i.overdue) return false;
    if (dueFilter === "on_track" && (i.overdue || i.status !== "open")) return false;
    if (!needle) return true;
    return [i.title, i.description, i.itemAction, i.pic, i.correctiveAction]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(needle));
  });

  const filtersActive =
    needle !== "" ||
    sourceFilter !== "__all__" ||
    statusFilter !== "__all__" ||
    picFilter !== "__all__" ||
    dueFilter !== "__all__";

  function clearFilters() {
    setSearch("");
    setSourceFilter("__all__");
    setStatusFilter("__all__");
    setPicFilter("__all__");
    setDueFilter("__all__");
  }

  const counts = {
    total: filtered.length,
    open: filtered.filter((i) => i.status === "open").length,
    closed: filtered.filter((i) => i.status === "closed").length,
    overdue: filtered.filter((i) => i.overdue).length,
    unassigned: filtered.filter((i) => i.status === "open" && !i.pic?.trim()).length,
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><ListTodo className="h-5 w-5" /> Open Action Item</h1>
          <p className="text-muted-foreground">
            One thing to do, one owner, one date — raised here or from an inspection, BOC or toolbox meeting.
          </p>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => reset(EMPTY_FORM)}><Plus className="h-4 w-4 mr-1" /> New action item</Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>New Open Action Item</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit((v) => createMutation.mutate(v))} className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label>Title</Label>
                <Input {...register("title")} />
                {errors.title && <p className="text-xs text-destructive">{errors.title.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Textarea rows={2} {...register("description")} />
              </div>
              <div className="space-y-1.5">
                <Label>Item action</Label>
                <Textarea rows={2} placeholder="What has to be done" {...register("itemAction")} />
                {errors.itemAction && <p className="text-xs text-destructive">{errors.itemAction.message}</p>}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>PIC</Label>
                  <Input placeholder="Person in charge" {...register("pic")} />
                </div>
                <div className="space-y-1.5">
                  <Label>Due date</Label>
                  <Input type="date" {...register("dueDate")} />
                  {errors.dueDate && <p className="text-xs text-destructive">{errors.dueDate.message}</p>}
                </div>
              </div>
              <DialogFooter><Button type="submit" disabled={createMutation.isPending}>Create</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search title, action, PIC…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-[260px] pl-8"
          />
        </div>
        <Select value={sourceFilter} onValueChange={setSourceFilter}>
          <SelectTrigger className="h-9 w-[150px]"><SelectValue placeholder="Source" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All sources</SelectItem>
            {(Object.keys(SOURCE_LABEL) as OpenActionItem["sourceType"][]).map((s) => (
              <SelectItem key={s} value={s}>{SOURCE_LABEL[s]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={picFilter} onValueChange={setPicFilter}>
          <SelectTrigger className="h-9 w-[160px]"><SelectValue placeholder="PIC" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All PICs</SelectItem>
            {pics.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={dueFilter} onValueChange={setDueFilter}>
          <SelectTrigger className="h-9 w-[150px]"><SelectValue placeholder="Due" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Any due date</SelectItem>
            <SelectItem value="overdue">Overdue</SelectItem>
            <SelectItem value="on_track">Open, on track</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-[130px]"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All statuses</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-1 h-9">
            <X className="h-3.5 w-3.5" /> Clear
          </Button>
        )}
        <span className="text-xs text-muted-foreground ml-auto">
          {filtered.length} of {all.length}
        </span>
      </div>

      <KpiRow cols={5}>
        <KpiTile
          label="Total Items"
          value={counts.total}
          sub={filtersActive ? "Matching filters" : "All records"}
          accent="teal"
          icon={<ListTodo className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Open"
          value={counts.open}
          sub="Action item status"
          accent="amber"
          icon={<CircleDot className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Overdue"
          value={counts.overdue}
          sub="Past the due date"
          accent="red"
          icon={<AlertOctagon className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="No PIC"
          value={counts.unassigned}
          sub="Open with no owner"
          accent="orange"
          icon={<User className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Closed"
          value={counts.closed}
          sub="Action item status"
          accent="green"
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Item action</TableHead>
              <TableHead>PIC</TableHead>
              <TableHead>Due date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-16"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
            {!isLoading && all.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No open action items yet.</TableCell></TableRow>
            )}
            {!isLoading && all.length > 0 && filtered.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">No action items match these filters.</TableCell></TableRow>
            )}
            {filtered.map((i) => (
              <TableRow key={i.id}>
                <TableCell><Badge variant="outline">{SOURCE_LABEL[i.sourceType]}</Badge></TableCell>
                <TableCell className="max-w-xs truncate" title={i.title}>{i.title}</TableCell>
                <TableCell className="max-w-[280px]">
                  {/* Items raised before this field existed still hold their
                      corrective action — show that rather than a dash. */}
                  {(() => {
                    const action = i.itemAction ?? i.correctiveAction;
                    return action
                      ? <span className="line-clamp-2" title={action}>{action}</span>
                      : "—";
                  })()}
                </TableCell>
                <TableCell className="whitespace-nowrap">{i.pic || "—"}</TableCell>
                <TableCell>
                  <span className={i.overdue ? "text-destructive font-medium flex items-center gap-1" : "whitespace-nowrap"}>
                    {i.overdue && <AlertOctagon className="h-3.5 w-3.5" />} {effectiveDueDate(i) ?? "—"}
                  </span>
                </TableCell>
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
