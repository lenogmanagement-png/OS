import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, CheckCircle2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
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
    status: r.status,
  };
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

  function onSubmit(values: FormValues) {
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

              <div className="space-y-1.5">
                <Label htmlFor="correctiveAction">Corrective action</Label>
                <Textarea
                  id="correctiveAction"
                  rows={2}
                  {...register("correctiveAction")}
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

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reference</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Severity</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="text-center text-muted-foreground py-8"
                >
                  Loading...
                </TableCell>
              </TableRow>
            )}
            {!isLoading && incidents?.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="text-center text-muted-foreground py-8"
                >
                  No incidents recorded yet.
                </TableCell>
              </TableRow>
            )}
            {incidents?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{r.referenceNo || "—"}</TableCell>
                <TableCell>{r.incidentDate}</TableCell>
                <TableCell>{INCIDENT_TYPE_LABELS[r.incidentType]}</TableCell>
                <TableCell>{r.location}</TableCell>
                <TableCell>
                  <Badge
                    variant={SEVERITY_BADGE[r.severity]}
                    className="capitalize"
                  >
                    {r.severity}
                  </Badge>
                </TableCell>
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
    </div>
  );
}
