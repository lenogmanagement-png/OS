import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  CheckCircle2,
  ShieldAlert,
  Upload,
  Search,
  X,
  Flame,
  HeartPulse,
  TriangleAlert,
  CircleDot,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { KpiRow, KpiTile } from "@/components/report-ui";
import { useAuth } from "@/components/auth-provider";
import { HseImportDialog } from "@/components/hse-import-dialog";
import { INCIDENT_IMPORT_COLUMNS, canImportHse } from "@/lib/hse-import-columns";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  listIncidents,
  createIncident,
  updateIncident,
  INCIDENT_TYPES,
  INCIDENT_TYPE_LABELS,
  type IncidentRegister,
} from "@/lib/incident-register-api";

const formSchema = z.object({
  referenceNo: z.string().optional().nullable(),
  incidentDate: z.string().min(1, "Required"),
  incidentType: z.enum(INCIDENT_TYPES),
  location: z.string().min(1, "Required"),
  severity: z.enum(["low", "medium", "high"]),
  description: z.string().min(1, "Required"),
  investigator: z.string().optional().nullable(),
  correctiveAction: z.string().optional().nullable(),
  projectName: z.string().optional().nullable(),
  incidentTime: z.string().optional().nullable(),
  immediateAction: z.string().optional().nullable(),
  preventiveAction: z.string().optional().nullable(),
  personnelInvolved: z.string().optional().nullable(),
  activityPerformed: z.string().optional().nullable(),
  propertyInvolved: z.string().optional().nullable(),
  injuries: z.string().optional().nullable(),
  status: z.enum(["open", "closed"]),
});

type FormValues = z.infer<typeof formSchema>;

const EMPTY_FORM: FormValues = {
  referenceNo: "",
  incidentDate: "",
  incidentType: "near_miss",
  location: "",
  severity: "low",
  description: "",
  investigator: "",
  correctiveAction: "",
  projectName: "",
  incidentTime: "",
  immediateAction: "",
  preventiveAction: "",
  personnelInvolved: "",
  activityPerformed: "",
  propertyInvolved: "",
  injuries: "",
  status: "open",
};

function toFormValues(r: IncidentRegister): FormValues {
  return {
    referenceNo: r.referenceNo ?? "",
    incidentDate: r.incidentDate,
    incidentType: r.incidentType,
    location: r.location,
    severity: r.severity,
    description: r.description,
    investigator: r.investigator ?? "",
    correctiveAction: r.correctiveAction ?? "",
    projectName: r.projectName ?? "",
    incidentTime: r.incidentTime ?? "",
    immediateAction: r.immediateAction ?? "",
    preventiveAction: r.preventiveAction ?? "",
    personnelInvolved: r.personnelInvolved ?? "",
    activityPerformed: r.activityPerformed ?? "",
    propertyInvolved: r.propertyInvolved ?? "",
    injuries: r.injuries ?? "",
    status: r.status,
  };
}

/** Empty optional text reaches the API as null, never "". */
const nullifyBlanks = (v: FormValues): FormValues =>
  Object.fromEntries(
    Object.entries(v).map(([k, val]) => [k, val === "" ? null : val]),
  ) as FormValues;

/**
 * A long free-text cell. Seventeen columns of prose would otherwise let one
 * wordy description set the height of every row, so each is clamped to two
 * lines with the full text on hover.
 */
function Clamped({ text }: { text: string | null }) {
  if (!text?.trim()) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="line-clamp-2" title={text}>
      {text}
    </span>
  );
}

const SEVERITY_BADGE: Record<string, "secondary" | "default" | "destructive"> =
  {
    low: "secondary",
    medium: "default",
    high: "destructive",
  };

export default function IncidentRegisterPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [importOpen, setImportOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<IncidentRegister | null>(null);

  const { data: incidents, isLoading } = useQuery({
    queryKey: ["incident-register"],
    queryFn: listIncidents,
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY_FORM,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["incident-register"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createIncident(values as any),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Incident recorded" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to save",
        description: String(err),
        variant: "destructive",
      }),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateIncident(editing!.id, values as any),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Incident updated" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update",
        description: String(err),
        variant: "destructive",
      }),
  });

  const closeMutation = useMutation({
    mutationFn: (r: IncidentRegister) =>
      updateIncident(r.id, { status: "closed" }),
    onSuccess: () => {
      invalidate();
      toast({ title: "Incident closed" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to close",
        description: String(err),
        variant: "destructive",
      }),
  });

  function openCreate() {
    setEditing(null);
    reset(EMPTY_FORM);
    setDialogOpen(true);
  }

  function openEdit(r: IncidentRegister) {
    setEditing(r);
    reset(toFormValues(r));
    setDialogOpen(true);
  }

  // ── Filters ──────────────────────────────────────────────────────────
  // Everything filters client-side off the one loaded list. The register is
  // a few hundred rows at most, so a round trip per filter change would buy
  // nothing, and the KPI cards below read the *filtered* set — filter to a
  // month and the counts are that month's, which is the whole point of them.
  const [search, setSearch] = useState("");
  const [monthFilter, setMonthFilter] = useState("__all__");
  const [typeFilter, setTypeFilter] = useState("__all__");
  const [severityFilter, setSeverityFilter] = useState("__all__");
  const [statusFilter, setStatusFilter] = useState("__all__");

  const all = incidents ?? [];
  const months = Array.from(
    new Set(all.map((r) => r.incidentDate.slice(0, 7))),
  ).sort((a, b) => b.localeCompare(a));

  const needle = search.trim().toLowerCase();
  const filtered = all.filter((r) => {
    if (monthFilter !== "__all__" && !r.incidentDate.startsWith(monthFilter))
      return false;
    if (typeFilter !== "__all__" && r.incidentType !== typeFilter) return false;
    if (severityFilter !== "__all__" && r.severity !== severityFilter)
      return false;
    if (statusFilter !== "__all__" && r.status !== statusFilter) return false;
    if (!needle) return true;
    return [
      r.referenceNo,
      r.projectName,
      r.location,
      r.description,
      r.personnelInvolved,
      r.activityPerformed,
      r.propertyInvolved,
      r.injuries,
      r.investigator,
    ]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(needle));
  });

  const filtersActive =
    needle !== "" ||
    monthFilter !== "__all__" ||
    typeFilter !== "__all__" ||
    severityFilter !== "__all__" ||
    statusFilter !== "__all__";

  function clearFilters() {
    setSearch("");
    setMonthFilter("__all__");
    setTypeFilter("__all__");
    setSeverityFilter("__all__");
    setStatusFilter("__all__");
  }

  const counts = {
    total: filtered.length,
    open: filtered.filter((r) => r.status === "open").length,
    closed: filtered.filter((r) => r.status === "closed").length,
    high: filtered.filter((r) => r.severity === "high").length,
    injuries: filtered.filter((r) => (r.injuries ?? "").trim() !== "").length,
    nearMiss: filtered.filter((r) => r.incidentType === "near_miss").length,
  };

  function onSubmit(raw: FormValues) {
    const values = nullifyBlanks(raw);
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" /> Incident Register
          </h1>
          <p className="text-muted-foreground">
            General HSE case log — feeds the HSE General Indicator and Incident
            Reporting dashboards.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canImportHse(user?.role) && (
            <Button
              variant="outline"
              onClick={() => setImportOpen(true)}
              className="gap-1.5"
            >
              <Upload className="h-4 w-4" /> Import
            </Button>
          )}
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4 mr-1" /> Record incident
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editing ? "Edit incident" : "Record incident"}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="referenceNo">Reference no.</Label>
                  <Input
                    id="referenceNo"
                    placeholder="e.g. NM-2026-001"
                    {...register("referenceNo")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="incidentDate">Date</Label>
                  <Input
                    id="incidentDate"
                    type="date"
                    {...register("incidentDate")}
                  />
                  {errors.incidentDate && (
                    <p className="text-xs text-destructive">
                      {errors.incidentDate.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="projectName">Project name</Label>
                  <Input
                    id="projectName"
                    placeholder="e.g. PCMSB Turnaround 2026"
                    {...register("projectName")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="incidentTime">Time</Label>
                  <Input
                    id="incidentTime"
                    placeholder="e.g. 0930"
                    {...register("incidentTime")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Incident type</Label>
                  <Controller
                    control={control}
                    name="incidentType"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {INCIDENT_TYPES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {INCIDENT_TYPE_LABELS[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Severity</Label>
                  <Controller
                    control={control}
                    name="severity"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="high">High</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="location">Location</Label>
                  <Input id="location" {...register("location")} />
                  {errors.location && (
                    <p className="text-xs text-destructive">
                      {errors.location.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="investigator">Investigator</Label>
                  <Input id="investigator" {...register("investigator")} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="personnelInvolved">Personnel involved</Label>
                  <Input
                    id="personnelInvolved"
                    placeholder="Names, comma separated"
                    {...register("personnelInvolved")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="activityPerformed">
                    Activity / task being performed
                  </Label>
                  <Input
                    id="activityPerformed"
                    {...register("activityPerformed")}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="description">Description</Label>
                <Textarea
                  id="description"
                  rows={3}
                  {...register("description")}
                />
                {errors.description && (
                  <p className="text-xs text-destructive">
                    {errors.description.message}
                  </p>
                )}
              </div>

              {/* Both are "if yes, please state" questions on the paper form —
                  left blank means no, so there is no separate yes/no toggle to
                  fall out of step with the text beside it. */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="propertyInvolved">
                    Property / equipment / tools / asset involved
                  </Label>
                  <Textarea
                    id="propertyInvolved"
                    rows={2}
                    placeholder="Leave blank if none"
                    {...register("propertyInvolved")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="injuries">Any injuries? State where</Label>
                  <Textarea
                    id="injuries"
                    rows={2}
                    placeholder="Leave blank if none"
                    {...register("injuries")}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="immediateAction">Immediate action</Label>
                <Textarea
                  id="immediateAction"
                  rows={2}
                  {...register("immediateAction")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="correctiveAction">Corrective action</Label>
                <Textarea
                  id="correctiveAction"
                  rows={2}
                  {...register("correctiveAction")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="preventiveAction">Preventive action</Label>
                <Textarea
                  id="preventiveAction"
                  rows={2}
                  {...register("preventiveAction")}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Status</Label>
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="closed">Closed</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <DialogFooter>
                <Button
                  type="submit"
                  disabled={
                    createMutation.isPending || updateMutation.isPending
                  }
                >
                  {editing ? "Save changes" : "Record incident"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Search reference, project, people, description…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-[300px] pl-8"
          />
        </div>
        <Select value={monthFilter} onValueChange={setMonthFilter}>
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue placeholder="Month" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All months</SelectItem>
            {months.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="h-9 w-[210px]">
            <SelectValue placeholder="Incident type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All incident types</SelectItem>
            {INCIDENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {INCIDENT_TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="h-9 w-[140px]">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All severities</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="high">High</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-[130px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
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

      <KpiRow cols={6}>
        <KpiTile
          label="Total Incidents"
          value={counts.total}
          sub={filtersActive ? "Matching filters" : "All records"}
          accent="teal"
          icon={<ShieldAlert className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="High Severity"
          value={counts.high}
          sub="Severity"
          accent="red"
          icon={<Flame className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="With Injuries"
          value={counts.injuries}
          sub="Injury stated"
          accent="orange"
          icon={<HeartPulse className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Near Miss"
          value={counts.nearMiss}
          sub="Incident type"
          accent="amber"
          icon={<TriangleAlert className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Open"
          value={counts.open}
          sub="Case status"
          accent="blue"
          icon={<CircleDot className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Closed"
          value={counts.closed}
          sub="Case status"
          accent="green"
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reference</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Time</TableHead>
              <TableHead>Project Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Severity</TableHead>
              <TableHead>Personnel Involved</TableHead>
              <TableHead>Activity / Task</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Property Involved</TableHead>
              <TableHead>Injuries</TableHead>
              <TableHead>Immediate Action</TableHead>
              <TableHead>Corrective Action</TableHead>
              <TableHead>Preventive Action</TableHead>
              <TableHead>Investigator</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell
                  colSpan={18}
                  className="text-center text-muted-foreground py-8"
                >
                  Loading...
                </TableCell>
              </TableRow>
            )}
            {!isLoading && all.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={18}
                  className="text-center text-muted-foreground py-8"
                >
                  No incidents recorded yet.
                </TableCell>
              </TableRow>
            )}
            {!isLoading && all.length > 0 && filtered.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={18}
                  className="text-center text-muted-foreground py-8"
                >
                  No incidents match these filters.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{r.referenceNo || "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{r.incidentDate}</TableCell>
                <TableCell className="whitespace-nowrap">{r.incidentTime || "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{r.projectName || "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{INCIDENT_TYPE_LABELS[r.incidentType]}</TableCell>
                <TableCell>{r.location}</TableCell>
                <TableCell>
                  <Badge
                    variant={SEVERITY_BADGE[r.severity]}
                    className="capitalize"
                  >
                    {r.severity}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-[160px]">
                  <Clamped text={r.personnelInvolved} />
                </TableCell>
                <TableCell className="max-w-[180px]">
                  <Clamped text={r.activityPerformed} />
                </TableCell>
                <TableCell className="max-w-[240px]">
                  <Clamped text={r.description} />
                </TableCell>
                <TableCell className="max-w-[180px]">
                  <Clamped text={r.propertyInvolved} />
                </TableCell>
                <TableCell className="max-w-[180px]">
                  <Clamped text={r.injuries} />
                </TableCell>
                <TableCell className="max-w-[200px]">
                  <Clamped text={r.immediateAction} />
                </TableCell>
                <TableCell className="max-w-[200px]">
                  <Clamped text={r.correctiveAction} />
                </TableCell>
                <TableCell className="max-w-[200px]">
                  <Clamped text={r.preventiveAction} />
                </TableCell>
                <TableCell className="whitespace-nowrap">{r.investigator || "—"}</TableCell>
                <TableCell>
                  <Badge
                    variant={r.status === "open" ? "secondary" : "default"}
                    className="capitalize"
                  >
                    {r.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => openEdit(r)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {r.status === "open" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => closeMutation.mutate(r)}
                        title="Close incident"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {canImportHse(user?.role) && (
        <HseImportDialog
          title="Import Incidents"
          description="Download the template, fill in one row per incident, then upload it here. Rows are created one by one, so a bad row is skipped and reported rather than failing the file."
          fileName="Incident_Register_Import_Template"
          columns={INCIDENT_IMPORT_COLUMNS}
          createRow={(v) => createIncident(v as any)}
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={() =>
            queryClient.invalidateQueries({ queryKey: ["incident-register"] })
          }
        />
      )}
    </div>
  );
}
