import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  TrendingUp,
  ImagePlus,
  History,
  Upload,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import {
  useChartPalette,
  tooltipStyle,
  gridStyle,
  axisTick,
  legendCaps,
} from "@/lib/chart-palette";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import {
  MultiSelectFilter,
  matchesFilter,
} from "@/components/multi-select-filter";
import {
  IMPROVEMENT_STATUSES,
  listImprovementPlans,
  createImprovementPlan,
  updateImprovementPlan,
  deleteImprovementPlan,
  addImprovementProgress,
  deleteImprovementProgress,
  uploadImprovementImages,
  deleteImprovementImage,
  improvementImageUrl,
  plannedPercentAt,
  sCurveSeries,
  type ImprovementPlan,
  type ImprovementStatus,
} from "@/lib/oebt-api";

/**
 * OEBT → Process Improvement Action Plan.
 *
 * One page: the S-curve over the plans currently in view, then the register
 * itself. The chart is driven by the *filtered* rows rather than by a filter
 * of its own, so narrowing the table to a process narrows the curve with it —
 * "filterable by project" and "search" are the same control for both.
 *
 * Progress is never edited in place. Each update is appended, so the previous
 * figure stays on the record and the curve can be drawn from history; the
 * percentage shown in the table is simply the newest entry.
 */

const STATUS_VARIANTS: Record<
  ImprovementStatus,
  "default" | "secondary" | "outline" | "destructive"
> = {
  "Not Started": "outline",
  "In Progress": "secondary",
  Completed: "default",
  "On Hold": "outline",
  Cancelled: "destructive",
};

const todayIso = () => new Date().toISOString().slice(0, 10);

const formSchema = z
  .object({
    department: z.string().trim().min(1, "Required"),
    processName: z.string().trim().min(1, "Required"),
    specificProcess: z.string().trim().min(1, "Required"),
    recommendation: z.string().trim().min(1, "Required"),
    status: z.enum(IMPROVEMENT_STATUSES),
    remark: z.string().optional(),
    startDate: z.string().min(1, "Required"),
    targetDate: z.string().min(1, "Required"),
  })
  .refine((v) => v.targetDate >= v.startDate, {
    path: ["targetDate"],
    message: "Cannot be before the start date",
  });
type FormValues = z.infer<typeof formSchema>;

const DEPARTMENTS = [
  "Operation",
  "Finance",
  "Project",
  "Sales",
  "Technical",
  "Human Resource",
];

export default function OebtImprovementPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const palette = useChartPalette();

  const [search, setSearch] = useState("");
  const [processFilter, setProcessFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ImprovementPlan | null>(null);
  const [detail, setDetail] = useState<ImprovementPlan | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ImprovementPlan | null>(null);

  const { data: plans, isLoading } = useQuery({
    queryKey: ["oebt-improvement-plans"],
    queryFn: listImprovementPlans,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["oebt-improvement-plans"] });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyForm(user?.department),
  });
  const status = watch("status");

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      createImprovementPlan({ ...values, remark: values.remark || null }),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Action plan registered" });
    },
    onError: (err: unknown) => failed(err, "Failed to save"),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateImprovementPlan(editing!.id, {
        ...values,
        remark: values.remark || null,
      }),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Action plan updated" });
    },
    onError: (err: unknown) => failed(err, "Failed to update"),
  });

  const deleteMutation = useMutation({
    mutationFn: (plan: ImprovementPlan) => deleteImprovementPlan(plan.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "Action plan deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete"),
  });

  function failed(err: unknown, title: string) {
    toast({
      title,
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });
  }

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (plans ?? [])
      .filter((p) => matchesFilter(processFilter, p.processName))
      .filter((p) => matchesFilter(statusFilter, p.status))
      .filter((p) => {
        if (!needle) return true;
        return [
          p.registeredBy,
          p.department,
          p.processName,
          p.specificProcess,
          p.recommendation,
          p.remark,
          p.status,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      });
  }, [plans, search, processFilter, statusFilter]);

  /** Every process in the register — the "projects" the curve filters by. */
  const processOptions = useMemo(() => {
    const names = new Set((plans ?? []).map((p) => p.processName));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [plans]);

  const curve = useMemo(() => sCurveSeries(rows), [rows]);

  function openNew() {
    setEditing(null);
    reset(emptyForm(user?.department));
    setDialogOpen(true);
  }
  function openEdit(plan: ImprovementPlan) {
    setEditing(plan);
    reset({
      department: plan.department,
      processName: plan.processName,
      specificProcess: plan.specificProcess,
      recommendation: plan.recommendation,
      status: plan.status,
      remark: plan.remark ?? "",
      startDate: plan.startDate,
      targetDate: plan.targetDate,
    });
    setDialogOpen(true);
  }
  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  // The detail dialog holds the row it was opened with; refetching replaces
  // the array, so it is re-read from the cache to stay live after an update.
  const liveDetail = detail
    ? ((plans ?? []).find((p) => p.id === detail.id) ?? detail)
    : null;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <TrendingUp className="h-5 w-5" /> Process Improvement Action Plan
          </h1>
          <p className="text-muted-foreground">
            Improvement initiatives registered by process, tracked by monthly
            progress against a planned baseline.
          </p>
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> New action plan
        </Button>
      </div>

      {/* Filters drive the table and the curve together. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search process, recommendation, register…"
            className="pl-8 pr-8"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <MultiSelectFilter
          label="Process"
          className="w-[260px]"
          selected={processFilter}
          onChange={setProcessFilter}
          options={processOptions.map((name) => ({ value: name, label: name }))}
        />
        <MultiSelectFilter
          label="Status"
          className="w-[200px]"
          selected={statusFilter}
          onChange={setStatusFilter}
          options={IMPROVEMENT_STATUSES.map((s) => ({ value: s, label: s }))}
        />

        {(search || processFilter.length > 0 || statusFilter.length > 0) && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setSearch("");
              setProcessFilter([]);
              setStatusFilter([]);
            }}
          >
            <X className="h-3.5 w-3.5" /> Clear filters
          </Button>
        )}
      </div>

      {/* S-curve ---------------------------------------------------------- */}
      <div className="rounded-lg border p-4">
        <div className="flex items-baseline justify-between gap-4 mb-2">
          <div>
            <h2 className="font-semibold">Progress S-curve</h2>
            <p className="text-xs text-muted-foreground">
              {processFilter.length === 1
                ? processFilter[0]
                : `${rows.length} plan${rows.length === 1 ? "" : "s"} in view`}{" "}
              — average completion per month against the planned baseline.
            </p>
          </div>
        </div>
        {curve.length === 0 ? (
          <p className="text-sm text-muted-foreground py-12 text-center">
            No plans in view yet. Register one to start the curve.
          </p>
        ) : (
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={curve}
                margin={{ top: 14, right: 16, left: -18, bottom: 4 }}
              >
                <CartesianGrid {...gridStyle} vertical={false} />
                <XAxis dataKey="label" tick={axisTick} />
                <YAxis domain={[0, 100]} tick={axisTick} unit="%" />
                <RTooltip
                  contentStyle={tooltipStyle}
                  formatter={(v) => (v == null ? "—" : `${v}%`)}
                />
                <Legend formatter={legendCaps} wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="planned"
                  name="Planned"
                  stroke={palette[2]}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  name="Actual"
                  stroke={palette[0]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Register --------------------------------------------------------- */}
      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">No.</TableHead>
              <TableHead>Name Register</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Name of Process</TableHead>
              <TableHead>Specific Process</TableHead>
              <TableHead>Recommendation</TableHead>
              <TableHead className="w-[150px]">Progress</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Remark</TableHead>
              <TableHead className="w-40 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                  {search || processFilter.length > 0 || statusFilter.length > 0
                    ? "No action plans match these filters."
                    : "No action plans registered yet."}
                </TableCell>
              </TableRow>
            )}
            {rows.map((plan, i) => (
              <TableRow key={plan.id}>
                <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                <TableCell className="whitespace-nowrap font-medium">
                  {plan.registeredBy}
                </TableCell>
                <TableCell className="whitespace-nowrap">{plan.department}</TableCell>
                <TableCell className="font-medium">{plan.processName}</TableCell>
                <TableCell className="max-w-[220px]">{plan.specificProcess}</TableCell>
                <TableCell className="max-w-[280px]">{plan.recommendation}</TableCell>
                <TableCell>
                  <ProgressCell plan={plan} />
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANTS[plan.status]}>{plan.status}</Badge>
                </TableCell>
                <TableCell className="max-w-[200px] text-muted-foreground">
                  {plan.remark || "—"}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => setDetail(plan)}
                      title="Progress history and images"
                    >
                      <History className="h-3.5 w-3.5" /> Progress
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => openEdit(plan)}
                      title="Edit record"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setPendingDelete(plan)}
                      title="Delete record"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Create / edit ---------------------------------------------------- */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit action plan" : "New process improvement action plan"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Name Register</Label>
                <Input
                  value={
                    editing
                      ? editing.registeredBy
                      : [user?.firstName, user?.lastName].filter(Boolean).join(" ")
                  }
                  readOnly
                  disabled
                />
                <p className="text-xs text-muted-foreground">
                  Taken from your account when the plan is registered, and not
                  editable afterwards.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Department</Label>
                <Select
                  value={watch("department")}
                  onValueChange={(v) => setValue("department", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select department" />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPARTMENTS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.department && (
                  <p className="text-xs text-destructive">
                    {errors.department.message}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="processName">Name of Process</Label>
              <Input
                id="processName"
                list="oebt-process-names"
                {...register("processName")}
              />
              {/* Existing names are offered so the same process is spelled the
                  same way twice — the curve groups on this string. */}
              <datalist id="oebt-process-names">
                {processOptions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              {errors.processName && (
                <p className="text-xs text-destructive">
                  {errors.processName.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="specificProcess">Specific Process</Label>
              <Textarea id="specificProcess" rows={2} {...register("specificProcess")} />
              {errors.specificProcess && (
                <p className="text-xs text-destructive">
                  {errors.specificProcess.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="recommendation">Recommendation</Label>
              <Textarea id="recommendation" rows={4} {...register("recommendation")} />
              {errors.recommendation && (
                <p className="text-xs text-destructive">
                  {errors.recommendation.message}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="startDate">Start date</Label>
                <Input id="startDate" type="date" {...register("startDate")} />
                {errors.startDate && (
                  <p className="text-xs text-destructive">
                    {errors.startDate.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="targetDate">Target completion</Label>
                <Input id="targetDate" type="date" {...register("targetDate")} />
                {errors.targetDate && (
                  <p className="text-xs text-destructive">
                    {errors.targetDate.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setValue("status", v as ImprovementStatus)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {IMPROVEMENT_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              The two dates are the planned baseline: 0% at the start, 100% at
              the target, which is the dashed line on the S-curve and what each
              progress update is measured against.
            </p>

            <div className="space-y-1.5">
              <Label htmlFor="remark">Remark</Label>
              <Textarea id="remark" rows={2} {...register("remark")} />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {createMutation.isPending || updateMutation.isPending
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Register action plan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {liveDetail && (
        <ProgressDialog
          plan={liveDetail}
          onClose={() => setDetail(null)}
          onChanged={invalidate}
          onError={failed}
        />
      )}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => {
          if (!o) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this action plan?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && (
                <>
                  <strong>{pendingDelete.processName}</strong> —{" "}
                  {pendingDelete.specificProcess}. Its entire progress history
                  ({pendingDelete.progress.length} update
                  {pendingDelete.progress.length === 1 ? "" : "s"}) and{" "}
                  {pendingDelete.images.length} image
                  {pendingDelete.images.length === 1 ? "" : "s"} will be removed
                  with it. This can't be undone.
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
                e.preventDefault();
                if (pendingDelete) deleteMutation.mutate(pendingDelete);
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function emptyForm(department?: string | null): FormValues {
  return {
    department: department || "Operation",
    processName: "",
    specificProcess: "",
    recommendation: "",
    status: "Not Started",
    remark: "",
    startDate: todayIso(),
    targetDate: "",
  };
}

/** Current percentage with the planned figure for today beside it. */
function ProgressCell({ plan }: { plan: ImprovementPlan }) {
  const planned = plannedPercentAt(plan.startDate, plan.targetDate, todayIso());
  const behind = plan.currentPercent + 0.5 < planned;
  return (
    <div className="space-y-1">
      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
        <div
          className={`h-full rounded-full ${behind ? "bg-amber-500" : "bg-primary"}`}
          style={{ width: `${Math.min(100, Math.max(0, plan.currentPercent))}%` }}
        />
      </div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium">{plan.currentPercent}%</span>
        <span className="text-muted-foreground">plan {planned}%</span>
      </div>
    </div>
  );
}

/**
 * Progress history and images for one plan.
 *
 * Updates are appended, never edited — the archive is the point of the table.
 * An entry logged by mistake can be removed, which is the only way a reported
 * figure ever leaves the record.
 */
function ProgressDialog({
  plan,
  onClose,
  onChanged,
  onError,
}: {
  plan: ImprovementPlan;
  onClose: () => void;
  onChanged: () => void;
  onError: (err: unknown, title: string) => void;
}) {
  const { toast } = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [progressDate, setProgressDate] = useState(todayIso());
  const [actualPercent, setActualPercent] = useState("");
  const [note, setNote] = useState("");

  const planned = plannedPercentAt(plan.startDate, plan.targetDate, progressDate);

  const addMutation = useMutation({
    mutationFn: () =>
      addImprovementProgress(plan.id, {
        progressDate,
        actualPercent: Number(actualPercent),
        plannedPercent: planned,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      onChanged();
      setActualPercent("");
      setNote("");
      toast({ title: "Progress logged" });
    },
    onError: (err: unknown) => onError(err, "Failed to log progress"),
  });

  const removeMutation = useMutation({
    mutationFn: (progressId: number) =>
      deleteImprovementProgress(plan.id, progressId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Progress entry removed" });
    },
    onError: (err: unknown) => onError(err, "Failed to remove entry"),
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadImprovementImages(plan.id, files),
    onSuccess: () => {
      onChanged();
      if (fileInput.current) fileInput.current.value = "";
      toast({ title: "Images uploaded" });
    },
    onError: (err: unknown) => onError(err, "Upload failed"),
  });

  const removeImageMutation = useMutation({
    mutationFn: (imageId: number) => deleteImprovementImage(imageId),
    onSuccess: () => {
      onChanged();
      toast({ title: "Image removed" });
    },
    onError: (err: unknown) => onError(err, "Failed to remove image"),
  });

  const valid = Number(actualPercent) >= 0 && Number(actualPercent) <= 100 && actualPercent !== "";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{plan.processName}</DialogTitle>
          <p className="text-sm text-muted-foreground">{plan.specificProcess}</p>
        </DialogHeader>

        <div className="space-y-6 py-2">
          {/* Log an update ------------------------------------------------ */}
          <div className="space-y-3 rounded-md border p-4">
            <p className="text-sm font-medium">Log progress</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="progressDate">As at</Label>
                <Input
                  id="progressDate"
                  type="date"
                  value={progressDate}
                  onChange={(e) => setProgressDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="actualPercent">Actual %</Label>
                <Input
                  id="actualPercent"
                  type="number"
                  min="0"
                  max="100"
                  value={actualPercent}
                  onChange={(e) => setActualPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Planned % at that date</Label>
                <Input value={`${planned}%`} readOnly disabled />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="note">Note</Label>
              <Textarea
                id="note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What moved since the last update?"
              />
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Appended to the history — the previous figure is kept, not
                overwritten. 100% marks the plan Completed.
              </p>
              <Button
                size="sm"
                disabled={!valid || addMutation.isPending}
                onClick={() => addMutation.mutate()}
              >
                {addMutation.isPending ? "Saving…" : "Add update"}
              </Button>
            </div>
          </div>

          {/* History ------------------------------------------------------ */}
          <div className="space-y-2">
            <p className="text-sm font-medium">
              History ({plan.progress.length} update
              {plan.progress.length === 1 ? "" : "s"})
            </p>
            {plan.progress.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing logged yet.
              </p>
            ) : (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>As at</TableHead>
                      <TableHead className="text-right">Actual</TableHead>
                      <TableHead className="text-right">Planned</TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead>Recorded by</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...plan.progress].reverse().map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="whitespace-nowrap">
                          {entry.progressDate}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {entry.actualPercent}%
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {entry.plannedPercent}%
                        </TableCell>
                        <TableCell className="max-w-[260px]">
                          {entry.note || "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {entry.recordedBy}
                        </TableCell>
                        <TableCell>
                          <Button
                            size="icon"
                            variant="ghost"
                            title="Remove this entry"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => removeMutation.mutate(entry.id)}
                            disabled={removeMutation.isPending}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          {/* Images ------------------------------------------------------- */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">
                Images ({plan.images.length})
              </p>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length) uploadMutation.mutate(files);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={uploadMutation.isPending}
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadMutation.isPending ? "Uploading…" : "Upload JPG / PNG"}
                </Button>
              </div>
            </div>
            {plan.images.length === 0 ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <ImagePlus className="h-4 w-4" /> No images yet. JPG and PNG
                only.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {plan.images.map((image) => (
                  <div key={image.id} className="group relative rounded-md border overflow-hidden">
                    <a
                      href={improvementImageUrl(image.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src={improvementImageUrl(image.id)}
                        alt={image.originalName}
                        className="h-32 w-full object-cover"
                      />
                    </a>
                    <div className="flex items-center justify-between gap-1 p-1.5">
                      <span className="truncate text-xs text-muted-foreground">
                        {image.originalName}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive"
                        title="Remove image"
                        onClick={() => removeImageMutation.mutate(image.id)}
                        disabled={removeImageMutation.isPending}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
