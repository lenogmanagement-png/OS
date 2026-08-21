import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Download,
  Search,
  X,
  ClipboardCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
import { printArea, whenPrintAssetsReady } from "@/lib/print-utils";
import { CapaReportDocument } from "@/components/capa-report-document";
import {
  CAPA_STATUSES,
  listCapaReports,
  createCapaReport,
  updateCapaReport,
  deleteCapaReport,
  type CapaReport,
  type CapaStatus,
  type CorrectiveAction,
  type PreventiveAction,
} from "@/lib/oebt-api";

/**
 * OEBT → CAPA.
 *
 * The table is the paper log (LENOG-ISO-OPN-F06) column for column, and each
 * row is also the body of its two-page Corrective and Preventive Report — one
 * record, because the log is an index of the reports rather than a register of
 * its own. Download prints the report through the app's usual print-area
 * route.
 *
 * The report's longer narrative fields are edited as plain textareas with one
 * item per line. That is deliberate: the form's lists (PIC names, impacts,
 * root causes, closure bullets) are free prose in the source document, and a
 * repeater UI for each would be more machinery than the form is worth. The
 * two action tables *are* repeaters, because their columns are real fields.
 */

const DEPARTMENTS = [
  "Operation Department",
  "Finance Department",
  "Human Resource Department",
  "Procurement Department",
  "Project Department",
  "Sales Department",
  "Technical Department",
];

const todayIso = () => new Date().toISOString().slice(0, 10);

const formSchema = z
  .object({
    dateIssued: z.string().min(1, "Required"),
    capaType: z.string().trim().min(1, "Required"),
    issuedBy: z.string().trim().min(1, "Required"),
    issuedTo: z.string().trim().min(1, "Required"),
    nonconformityDescription: z.string().trim().min(1, "Required"),
    status: z.enum(CAPA_STATUSES),
    dateClosed: z.string().optional(),

    sourceOfProblem: z.string().optional(),
    reportDate: z.string().optional(),
    problemDescription: z.string().optional(),
    impactDepartment: z.string().optional(),
    errorDetectedBy: z.string().optional(),
    clientPicNames: z.string().optional(),
    dateOfOccurrence: z.string().optional(),
    problemIdentifiedBy: z.string().optional(),
    eventTitle: z.string().optional(),
    eventType: z.string().optional(),
    impactsForClient: z.string().optional(),
    impactsForLenog: z.string().optional(),
    teamTenureCapacity: z.string().optional(),
    executiveSummary: z.string().optional(),
    controlFailures: z.string().optional(),
    rootCause: z.string().optional(),
    closureRemarks: z.string().optional(),
    closureBullets: z.string().optional(),
    approvedByName: z.string().optional(),
    approvedByTitle: z.string().optional(),
    approvedDate: z.string().optional(),
    approverComments: z.string().optional(),
  })
  .refine((v) => v.status !== "Closed" || !!v.dateClosed, {
    path: ["dateClosed"],
    message: "A closed CAPA needs its closing date",
  });
type FormValues = z.infer<typeof formSchema>;

const emptyCorrective = (): CorrectiveAction => ({
  action: "",
  byWhom: "",
  byDate: "",
});
const emptyPreventive = (): PreventiveAction => ({
  action: "",
  specific: "",
  measurable: "",
  achievable: "",
  relevant: "",
  timeBound: "",
  byWhom: "",
  byDate: "",
});

function emptyForm(): FormValues {
  return {
    dateIssued: todayIso(),
    capaType: "",
    issuedBy: "Operation Department",
    issuedTo: "Operation Department",
    nonconformityDescription: "",
    status: "Open",
    dateClosed: "",
    sourceOfProblem: "",
    reportDate: todayIso(),
    problemDescription: "",
    impactDepartment: "",
    errorDetectedBy: "",
    clientPicNames: "",
    dateOfOccurrence: "",
    problemIdentifiedBy: "",
    eventTitle: "",
    eventType: "",
    impactsForClient: "",
    impactsForLenog: "",
    teamTenureCapacity: "",
    executiveSummary: "",
    controlFailures: "",
    rootCause: "",
    closureRemarks: "",
    closureBullets: "",
    approvedByName: "",
    approvedByTitle: "",
    approvedDate: "",
    approverComments: "",
  };
}

function toFormValues(r: CapaReport): FormValues {
  const text = (v: string | null) => v ?? "";
  return {
    dateIssued: r.dateIssued,
    capaType: r.capaType,
    issuedBy: r.issuedBy,
    issuedTo: r.issuedTo,
    nonconformityDescription: r.nonconformityDescription,
    status: r.status,
    dateClosed: text(r.dateClosed),
    sourceOfProblem: text(r.sourceOfProblem),
    reportDate: text(r.reportDate),
    problemDescription: text(r.problemDescription),
    impactDepartment: text(r.impactDepartment),
    errorDetectedBy: text(r.errorDetectedBy),
    clientPicNames: text(r.clientPicNames),
    dateOfOccurrence: text(r.dateOfOccurrence),
    problemIdentifiedBy: text(r.problemIdentifiedBy),
    eventTitle: text(r.eventTitle),
    eventType: text(r.eventType),
    impactsForClient: text(r.impactsForClient),
    impactsForLenog: text(r.impactsForLenog),
    teamTenureCapacity: text(r.teamTenureCapacity),
    executiveSummary: text(r.executiveSummary),
    controlFailures: text(r.controlFailures),
    rootCause: text(r.rootCause),
    closureRemarks: text(r.closureRemarks),
    closureBullets: text(r.closureBullets),
    approvedByName: text(r.approvedByName),
    approvedByTitle: text(r.approvedByTitle),
    approvedDate: text(r.approvedDate),
    approverComments: text(r.approverComments),
  };
}

export default function OebtCapaPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CapaReport | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CapaReport | null>(null);
  const [corrective, setCorrective] = useState<CorrectiveAction[]>([]);
  const [preventive, setPreventive] = useState<PreventiveAction[]>([]);
  const [preventiveRequired, setPreventiveRequired] = useState(false);
  // The record currently rendered into the hidden print area.
  const [printing, setPrinting] = useState<CapaReport | null>(null);
  const [printToken, setPrintToken] = useState(0);

  const { data: reports, isLoading } = useQuery({
    queryKey: ["oebt-capa"],
    queryFn: listCapaReports,
  });

  const canDelete = user?.role === "super_admin";

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["oebt-capa"] });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyForm(),
  });
  const status = watch("status");

  const payload = (values: FormValues) => ({
    ...values,
    dateClosed: values.dateClosed || null,
    reportDate: values.reportDate || null,
    dateOfOccurrence: values.dateOfOccurrence || null,
    approvedDate: values.approvedDate || null,
    // Rows left completely blank are dropped rather than printed as empty
    // numbered lines on the report.
    correctiveActions: corrective.filter((r) => r.action.trim()),
    preventiveActions: preventive.filter((r) => r.action.trim()),
    preventiveRequired,
  });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createCapaReport(payload(values) as any),
    onSuccess: (created) => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "CAPA raised", description: `CAPA No. ${created.capaNo}` });
    },
    onError: (err: unknown) => failed(err, "Failed to save"),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateCapaReport(editing!.id, payload(values) as any),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "CAPA updated" });
    },
    onError: (err: unknown) => failed(err, "Failed to update"),
  });

  const deleteMutation = useMutation({
    mutationFn: (r: CapaReport) => deleteCapaReport(r.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "CAPA deleted" });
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

  function openNew() {
    setEditing(null);
    reset(emptyForm());
    setCorrective([emptyCorrective()]);
    setPreventive([]);
    setPreventiveRequired(false);
    setDialogOpen(true);
  }

  function openEdit(r: CapaReport) {
    setEditing(r);
    reset(toFormValues(r));
    setCorrective(
      r.correctiveActions?.length ? r.correctiveActions : [emptyCorrective()],
    );
    setPreventive(r.preventiveActions ?? []);
    setPreventiveRequired(r.preventiveRequired);
    setDialogOpen(true);
  }

  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  /** Same print route as the offer letters: render hidden, then print. */
  function download(report: CapaReport) {
    setPrinting(report);
    setPrintToken((t) => t + 1);
  }

  useEffect(() => {
    if (!printing || printToken === 0) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      void whenPrintAssetsReady(".capa-report-print-area").then(() => {
        if (cancelled) return;
        printArea("capa-report", {
          fileName: `CAPA ${printing.capaNo} - ${printing.capaType}`,
        });
      });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [printing, printToken]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (reports ?? [])
      .filter((r) => matchesFilter(statusFilter, r.status))
      .filter((r) => matchesFilter(typeFilter, r.capaType))
      .filter((r) => {
        if (!needle) return true;
        return [
          r.capaNo,
          r.capaType,
          r.issuedBy,
          r.issuedTo,
          r.nonconformityDescription,
          r.eventTitle,
          r.problemDescription,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      });
  }, [reports, search, statusFilter, typeFilter]);

  const typeOptions = useMemo(() => {
    const types = new Set((reports ?? []).map((r) => r.capaType));
    return [...types].sort((a, b) => a.localeCompare(b));
  }, [reports]);

  const openCount = (reports ?? []).filter((r) => r.status === "Open").length;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5" /> CAPA
          </h1>
          <p className="text-muted-foreground">
            Corrective and preventive actions. Doc No: LENOG-ISO-OPN-F06 (log),
            Doc No: 001 (report).
            {openCount > 0 && (
              <>
                {" "}
                <span className="font-medium text-foreground">
                  {openCount} open
                </span>
                .
              </>
            )}
          </p>
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> New CAPA
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search CAPA no., type, description…"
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
          label="Type"
          className="w-[220px]"
          selected={typeFilter}
          onChange={setTypeFilter}
          options={typeOptions.map((t) => ({ value: t, label: t }))}
        />
        <MultiSelectFilter
          label="Status"
          className="w-[180px]"
          selected={statusFilter}
          onChange={setStatusFilter}
          options={CAPA_STATUSES.map((s) => ({ value: s, label: s }))}
        />
        {(search || statusFilter.length > 0 || typeFilter.length > 0) && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setSearch("");
              setStatusFilter([]);
              setTypeFilter([]);
            }}
          >
            <X className="h-3.5 w-3.5" /> Clear filters
          </Button>
        )}
      </div>

      {/* The log, column for column with LENOG-ISO-OPN-F06. */}
      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">No.</TableHead>
              <TableHead className="w-20">CAPA No.</TableHead>
              <TableHead className="w-28">Date Issued</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Issued By</TableHead>
              <TableHead>Issued To</TableHead>
              <TableHead className="min-w-[320px]">
                Nonconformity Description
              </TableHead>
              <TableHead className="w-24">Status</TableHead>
              <TableHead className="w-28">Date Closed</TableHead>
              <TableHead className="w-36 text-right">Report</TableHead>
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
                  {search || statusFilter.length > 0 || typeFilter.length > 0
                    ? "No CAPA records match these filters."
                    : "No CAPA records raised yet."}
                </TableCell>
              </TableRow>
            )}
            {rows.map((r, i) => (
              <TableRow key={r.id}>
                <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                <TableCell className="font-medium">{r.capaNo}</TableCell>
                <TableCell className="whitespace-nowrap">{r.dateIssued}</TableCell>
                <TableCell>{r.capaType}</TableCell>
                <TableCell>{r.issuedBy}</TableCell>
                <TableCell>{r.issuedTo}</TableCell>
                <TableCell className="text-sm">
                  {r.nonconformityDescription}
                </TableCell>
                <TableCell>
                  <Badge variant={r.status === "Closed" ? "secondary" : "default"}>
                    {r.status}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {r.dateClosed || "—"}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => download(r)}
                      title="Download the CAPA report"
                    >
                      <Download className="h-3.5 w-3.5" /> Report
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => openEdit(r)}
                      title="Edit record"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {canDelete && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setPendingDelete(r)}
                        title="Delete record"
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

      {/* Create / edit ---------------------------------------------------- */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit CAPA No. ${editing.capaNo}` : "New CAPA"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 py-2">
            {/* Log columns ------------------------------------------------ */}
            <section className="space-y-4">
              <h3 className="text-sm font-semibold">Log entry</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="dateIssued">Date Issued</Label>
                  <Input id="dateIssued" type="date" {...register("dateIssued")} />
                  {errors.dateIssued && (
                    <p className="text-xs text-destructive">
                      {errors.dateIssued.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="capaType">Type</Label>
                  <Input
                    id="capaType"
                    list="capa-types"
                    placeholder="Miscommunication, Data Entry…"
                    {...register("capaType")}
                  />
                  <datalist id="capa-types">
                    {typeOptions.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  {errors.capaType && (
                    <p className="text-xs text-destructive">
                      {errors.capaType.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>CAPA No.</Label>
                  <Input
                    value={editing ? editing.capaNo : "Allocated on save"}
                    readOnly
                    disabled
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Issued By</Label>
                  <Input list="capa-departments" {...register("issuedBy")} />
                  {errors.issuedBy && (
                    <p className="text-xs text-destructive">
                      {errors.issuedBy.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Issued To</Label>
                  <Input list="capa-departments" {...register("issuedTo")} />
                  {errors.issuedTo && (
                    <p className="text-xs text-destructive">
                      {errors.issuedTo.message}
                    </p>
                  )}
                </div>
                <datalist id="capa-departments">
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nonconformityDescription">
                  Nonconformity Description
                </Label>
                <Textarea
                  id="nonconformityDescription"
                  rows={3}
                  {...register("nonconformityDescription")}
                />
                <p className="text-xs text-muted-foreground">
                  The summary that appears in the log — one paragraph.
                </p>
                {errors.nonconformityDescription && (
                  <p className="text-xs text-destructive">
                    {errors.nonconformityDescription.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select
                    value={status}
                    onValueChange={(v) => setValue("status", v as CapaStatus)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CAPA_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dateClosed">Date Closed</Label>
                  <Input id="dateClosed" type="date" {...register("dateClosed")} />
                  {errors.dateClosed && (
                    <p className="text-xs text-destructive">
                      {errors.dateClosed.message}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Report page 1 ---------------------------------------------- */}
            <section className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-semibold">
                Report — problem description
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sourceOfProblem">Source of Problem</Label>
                  <Input id="sourceOfProblem" {...register("sourceOfProblem")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reportDate">Report date</Label>
                  <Input id="reportDate" type="date" {...register("reportDate")} />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="problemDescription">Problem Description</Label>
                <Textarea
                  id="problemDescription"
                  rows={5}
                  {...register("problemDescription")}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="impactDepartment">Impact Department</Label>
                  <Input id="impactDepartment" {...register("impactDepartment")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="errorDetectedBy">Error Detected By</Label>
                  <Input id="errorDetectedBy" {...register("errorDetectedBy")} />
                </div>
              </div>

              <ListField
                id="clientPicNames"
                label="Client/PIC Name (On-site)"
                register={register}
              />

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="dateOfOccurrence">Date of Occurrence</Label>
                  <Input
                    id="dateOfOccurrence"
                    type="date"
                    {...register("dateOfOccurrence")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="problemIdentifiedBy">Problem Identified By</Label>
                  <Input
                    id="problemIdentifiedBy"
                    {...register("problemIdentifiedBy")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="eventTitle">Event Title</Label>
                  <Input id="eventTitle" {...register("eventTitle")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="eventType">Event Type</Label>
                  <Input id="eventType" {...register("eventType")} />
                </div>
              </div>

              <ListField
                id="impactsForClient"
                label="Impacts for Client"
                register={register}
              />
              <ListField
                id="impactsForLenog"
                label="Impact for Lenog Sdn Bhd"
                register={register}
              />

              <div className="space-y-1.5">
                <Label htmlFor="teamTenureCapacity">Team Tenure &amp; Capacity</Label>
                <Input
                  id="teamTenureCapacity"
                  {...register("teamTenureCapacity")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="executiveSummary">Executive Summary</Label>
                <Textarea
                  id="executiveSummary"
                  rows={6}
                  {...register("executiveSummary")}
                />
                <p className="text-xs text-muted-foreground">
                  Leave a blank line between paragraphs — the report keeps them.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="controlFailures">
                  Control Failures During the Event
                </Label>
                <Textarea
                  id="controlFailures"
                  rows={5}
                  placeholder={
                    "Competency and Training Control: the failure suggests…\nCommunication Control: the incident indicates…"
                  }
                  {...register("controlFailures")}
                />
                <p className="text-xs text-muted-foreground">
                  One per line, written "Title: explanation" — the report sets
                  the title in bold, as the form does.
                </p>
              </div>

              <ListField id="rootCause" label="Root Cause" register={register} />
            </section>

            {/* Report page 2 ---------------------------------------------- */}
            <section className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-semibold">Report — action summary</h3>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Corrective Action</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCorrective((rows) => [...rows, emptyCorrective()])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add row
                  </Button>
                </div>
                {corrective.map((row, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 items-start">
                    <Textarea
                      className="col-span-7"
                      rows={2}
                      placeholder="Action"
                      value={row.action}
                      onChange={(e) =>
                        setCorrective((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, action: e.target.value } : r,
                          ),
                        )
                      }
                    />
                    <Input
                      className="col-span-2"
                      placeholder="By whom"
                      value={row.byWhom}
                      onChange={(e) =>
                        setCorrective((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, byWhom: e.target.value } : r,
                          ),
                        )
                      }
                    />
                    <Input
                      className="col-span-2"
                      type="date"
                      value={row.byDate}
                      onChange={(e) =>
                        setCorrective((rows) =>
                          rows.map((r, j) =>
                            j === i ? { ...r, byDate: e.target.value } : r,
                          ),
                        )
                      }
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="col-span-1 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setCorrective((rows) => rows.filter((_, j) => j !== i))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Checkbox
                  id="preventiveRequired"
                  checked={preventiveRequired}
                  onCheckedChange={(v) => setPreventiveRequired(v === true)}
                />
                <Label htmlFor="preventiveRequired" className="font-normal">
                  Preventive action is required — prints YES on the report
                </Label>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Preventive Action (SMART)</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPreventive((rows) => [...rows, emptyPreventive()]);
                      setPreventiveRequired(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add row
                  </Button>
                </div>
                {preventive.map((row, i) => (
                  <div key={i} className="rounded-md border p-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <Input
                        placeholder="Action title"
                        value={row.action}
                        onChange={(e) =>
                          setPreventive((rows) =>
                            rows.map((r, j) =>
                              j === i ? { ...r, action: e.target.value } : r,
                            ),
                          )
                        }
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          setPreventive((rows) => rows.filter((_, j) => j !== i))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {(
                      [
                        ["specific", "Specific"],
                        ["measurable", "Measurable"],
                        ["achievable", "Achievable"],
                        ["relevant", "Relevant"],
                        ["timeBound", "Time-bound"],
                      ] as Array<[keyof PreventiveAction, string]>
                    ).map(([key, label]) => (
                      <div key={key} className="grid grid-cols-12 gap-2 items-center">
                        <Label className="col-span-2 text-xs">{label}</Label>
                        <Input
                          className="col-span-10"
                          value={row[key]}
                          onChange={(e) =>
                            setPreventive((rows) =>
                              rows.map((r, j) =>
                                j === i ? { ...r, [key]: e.target.value } : r,
                              ),
                            )
                          }
                        />
                      </div>
                    ))}
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder="By whom"
                        value={row.byWhom}
                        onChange={(e) =>
                          setPreventive((rows) =>
                            rows.map((r, j) =>
                              j === i ? { ...r, byWhom: e.target.value } : r,
                            ),
                          )
                        }
                      />
                      <Input
                        type="date"
                        value={row.byDate}
                        onChange={(e) =>
                          setPreventive((rows) =>
                            rows.map((r, j) =>
                              j === i ? { ...r, byDate: e.target.value } : r,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="closureRemarks">Closure Remarks</Label>
                <Input
                  id="closureRemarks"
                  placeholder="NC closed"
                  {...register("closureRemarks")}
                />
              </div>
              <ListField
                id="closureBullets"
                label="Closure bullet points"
                register={register}
              />

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="approvedByName">Approved by</Label>
                  <Input id="approvedByName" {...register("approvedByName")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="approvedByTitle">Designation</Label>
                  <Input id="approvedByTitle" {...register("approvedByTitle")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="approvedDate">Approved date</Label>
                  <Input id="approvedDate" type="date" {...register("approvedDate")} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="approverComments">Comments</Label>
                <Textarea id="approverComments" rows={2} {...register("approverComments")} />
              </div>
            </section>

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
                    : "Raise CAPA"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => {
          if (!o) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this CAPA record?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && (
                <>
                  <strong>CAPA No. {pendingDelete.capaNo}</strong> and its report
                  will be removed permanently. Its number is not reissued, so
                  the log will show a gap. This can't be undone.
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

      {/* Portalled to be a direct child of <body>: the print rule hides
          body's other children so the report paginates on its own. */}
      {printing &&
        createPortal(
          <div
            className="capa-report-print-area"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              opacity: 0,
              pointerEvents: "none",
              zIndex: -1,
            }}
          >
            <CapaReportDocument report={printing} />
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * A textarea whose lines become a numbered list on the report. Used for the
 * form's several list fields, which are prose in the source document.
 */
function ListField({
  id,
  label,
  register,
}: {
  id: keyof FormValues;
  label: string;
  register: any;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={3} {...register(id)} />
      <p className="text-xs text-muted-foreground">
        One per line — printed as a numbered list.
      </p>
    </div>
  );
}
