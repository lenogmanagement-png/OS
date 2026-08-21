import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Download,
  FileSignature,
  Search,
  X,
  ChevronRight,
  ArrowLeft,
  Wrench,
  Users,
} from "lucide-react";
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
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/components/auth-provider";
import { printArea, whenPrintAssetsReady } from "@/lib/print-utils";
import {
  MultiSelectFilter,
  matchesFilter,
  NONE_VALUE,
} from "@/components/multi-select-filter";
import { OfferLetterDocument } from "@/components/offer-letter-document";
import {
  listOfferLetters,
  listOfferLetterContracts,
  createOfferLetter,
  updateOfferLetter,
  deleteOfferLetter,
  offerLetterRefNo,
  OFFER_LETTER_TYPE_LABELS,
  type OfferLetter,
  type OfferLetterType,
} from "@/lib/offer-letter-api";

/**
 * Offer Letter Register — the two fixed-term employment offer letters HR
 * issues, listed and generated.
 *
 * One page, two views. The register front page offers the two letter types as
 * cards; picking one enters that type's list. They are separate URLs rather
 * than local state so the browser's Back button and a bookmarked list both
 * work, and so the sidebar can link straight at the front page.
 */

/** URL segment ⇄ stored letter type. The URL keeps the readable half. */
const SLUG_TO_TYPE: Record<string, OfferLetterType> = {
  fixed: "fixed_sor",
  "support-service": "support_service_sor",
};
const TYPE_TO_SLUG: Record<OfferLetterType, string> = {
  fixed_sor: "fixed",
  support_service_sor: "support-service",
};

const formSchema = z
  .object({
    letterDate: z.string().min(1, "Required"),
    employeeName: z.string().trim().min(1, "Required"),
    nric: z.string().trim().min(1, "Required"),
    address: z.string().trim().min(1, "Required"),
    position: z.string().trim().min(1, "Required"),
    placeOfWork: z.string().trim().min(1, "Required"),
    reportingTo: z.string().trim().min(1, "Required"),
    monthlySalary: z
      .string()
      .min(1, "Required")
      .refine((v) => Number(v) > 0, "Must be above 0"),
    employmentStartDate: z.string().min(1, "Required"),
    employmentEndDate: z.string().min(1, "Required"),
    // "" is the "not attached" option — the picker cannot hold null.
    contractId: z.string().optional(),
  })
  .refine((v) => v.employmentEndDate >= v.employmentStartDate, {
    path: ["employmentEndDate"],
    message: "Cannot be before the start date",
  });
type FormValues = z.infer<typeof formSchema>;

const NO_CONTRACT = "__none__";

/**
 * Who the manpower is placed with. Prefilled because every letter issued so
 * far names the same client, but editable — it is now a field on the letter.
 */
const DEFAULT_CLIENT = "Petronas Chemicals Methanol Labuan Sdn Bhd";

const todayIso = () => new Date().toISOString().slice(0, 10);

const emptyForm = (): FormValues => ({
  letterDate: todayIso(),
  employeeName: "",
  nric: "",
  address: "",
  position: "",
  placeOfWork: DEFAULT_CLIENT,
  reportingTo: DEFAULT_CLIENT,
  monthlySalary: "",
  employmentStartDate: "",
  employmentEndDate: "",
  contractId: NO_CONTRACT,
});

function toFormValues(r: OfferLetter): FormValues {
  return {
    letterDate: r.letterDate,
    employeeName: r.employeeName,
    nric: r.nric,
    address: r.address,
    position: r.position,
    placeOfWork: r.placeOfWork,
    reportingTo: r.reportingTo,
    monthlySalary: String(r.monthlySalary ?? ""),
    employmentStartDate: r.employmentStartDate,
    employmentEndDate: r.employmentEndDate,
    contractId: r.contractId == null ? NO_CONTRACT : String(r.contractId),
  };
}

const money = (v: string | number | null | undefined) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

export default function OfferLettersPage() {
  const params = useParams();
  const slug = typeof params.type === "string" ? params.type : "";
  const letterType = SLUG_TO_TYPE[slug];

  const { data: letters, isLoading } = useQuery({
    queryKey: ["offer-letters"],
    queryFn: listOfferLetters,
  });

  // No type in the URL — the register front page.
  if (!letterType) {
    return <RegisterHome letters={letters ?? []} isLoading={isLoading} />;
  }
  return (
    <TypeRegister
      letterType={letterType}
      letters={letters ?? []}
      isLoading={isLoading}
    />
  );
}

// ── Front page ────────────────────────────────────────────────────────────

function RegisterHome({
  letters,
  isLoading,
}: {
  letters: OfferLetter[];
  isLoading: boolean;
}) {
  const countOf = (t: OfferLetterType) =>
    letters.filter((l) => l.letterType === t).length;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2">
          <FileSignature className="h-5 w-5" /> Offer Letter Register
        </h1>
        <p className="text-muted-foreground">
          Fixed term employment offer letters issued to contract manpower.
          Pick the manpower type to open its register.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 max-w-4xl">
        <TypeCard
          type="fixed_sor"
          title="Fixed Manpower"
          icon={Wrench}
          count={countOf("fixed_sor")}
          isLoading={isLoading}
          description="Fixed SOR letter. Overtime is paid past 8 hours on normal working days, 6 on Saturdays and 12 during Shutdown or Turnaround."
        />
        <TypeCard
          type="support_service_sor"
          title="Support Service Manpower"
          icon={Users}
          count={countOf("support_service_sor")}
          isLoading={isLoading}
          description="Support Service SOR letter. States the times at which overtime eligibility commences, and 8 hours during Shutdown or Turnaround."
        />
      </div>
    </div>
  );
}

function TypeCard({
  type,
  title,
  description,
  count,
  isLoading,
  icon: Icon,
}: {
  type: OfferLetterType;
  title: string;
  description: string;
  count: number;
  isLoading: boolean;
  icon: typeof Wrench;
}) {
  return (
    <Link
      href={`/admin/offer-letters/${TYPE_TO_SLUG[type]}`}
      className="group flex flex-col gap-3 rounded-lg border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary hover:bg-primary/[0.04]"
    >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-md bg-primary/10 p-2 text-primary">
              <Icon className="h-5 w-5" />
            </span>
            <div>
              <p className="font-semibold">{title}</p>
              <p className="text-xs text-muted-foreground">
                {OFFER_LETTER_TYPE_LABELS[type]}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      <p className="text-sm font-medium">
        {isLoading ? "—" : `${count} letter${count === 1 ? "" : "s"} issued`}
      </p>
    </Link>
  );
}

// ── One type's register ───────────────────────────────────────────────────

function TypeRegister({
  letterType,
  letters,
  isLoading,
}: {
  letterType: OfferLetterType;
  letters: OfferLetter[];
  isLoading: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<OfferLetter | null>(null);
  const [pendingDelete, setPendingDelete] = useState<OfferLetter | null>(null);
  const [search, setSearch] = useState("");
  // A list, so several contracts can be shown side by side. Empty = no filter.
  const [contractFilter, setContractFilter] = useState<string[]>([]);
  // The letter currently rendered into the hidden print area. Kept mounted
  // after printing so re-downloading the same row doesn't have to re-render
  // before the print dialog opens.
  const [printing, setPrinting] = useState<OfferLetter | null>(null);
  const [printToken, setPrintToken] = useState(0);

  const { data: contracts } = useQuery({
    queryKey: ["offer-letter-contracts"],
    queryFn: listOfferLetterContracts,
  });

  // Mirrors the server, which restricts deletion to the two roles that own HR
  // records — the button is hidden for everyone else.
  const canDelete =
    user?.role === "super_admin" || user?.role === "hr_super_admin";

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
  const contractId = watch("contractId");

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["offer-letters"] });

  const toPayload = (values: FormValues) => ({
    letterType,
    letterDate: values.letterDate,
    employeeName: values.employeeName.trim(),
    nric: values.nric.trim(),
    address: values.address.trim(),
    position: values.position.trim(),
    placeOfWork: values.placeOfWork.trim(),
    reportingTo: values.reportingTo.trim(),
    monthlySalary: values.monthlySalary,
    employmentStartDate: values.employmentStartDate,
    employmentEndDate: values.employmentEndDate,
    contractId:
      values.contractId && values.contractId !== NO_CONTRACT
        ? Number(values.contractId)
        : null,
  });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createOfferLetter(toPayload(values) as any),
    onSuccess: (created) => {
      invalidate();
      setDialogOpen(false);
      toast({
        title: "Offer letter created",
        description: offerLetterRefNo(created),
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to save",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateOfferLetter(editing!.id, toPayload(values) as any),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Offer letter updated" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (r: OfferLetter) => deleteOfferLetter(r.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "Offer letter deleted" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  function openNew() {
    setEditing(null);
    reset(emptyForm());
    setDialogOpen(true);
  }
  function openEdit(r: OfferLetter) {
    setEditing(r);
    reset(toFormValues(r));
    setDialogOpen(true);
  }
  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  /**
   * Download is the browser's own "Save as PDF": the letter is rendered into
   * a hidden print area and window.print() is called against it, which is how
   * every other document in the app is produced. The state change has to
   * commit before printing, so the actual call happens in the effect below.
   */
  function download(letter: OfferLetter) {
    setPrinting(letter);
    setPrintToken((t) => t + 1);
  }

  useEffect(() => {
    if (!printing || printToken === 0) return;
    let cancelled = false;
    // The 60ms lets the portal mount and the sheets measure themselves; the
    // wait after it is for the letterhead. Because the letter is rendered
    // only for the print, its header image has never been fetched before —
    // printing straight away opens the dialog on a blank letterhead band.
    const id = window.setTimeout(() => {
      void whenPrintAssetsReady(".offer-letter-print-area").then(() => {
        if (cancelled) return;
        printArea("offer-letter", {
          fileName: `Offer Letter - ${printing.employeeName} - ${offerLetterRefNo(printing)}`,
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
    return letters
      .filter((l) => l.letterType === letterType)
      .filter((l) => {
        // "Not attached" is a real answer here, not the absence of a filter,
        // so it is an option of its own keyed on NONE_VALUE.
        return matchesFilter(
          contractFilter,
          l.contractId == null ? NONE_VALUE : String(l.contractId),
        );
      })
      .filter((l) => {
        if (!needle) return true;
        return [
          l.employeeName,
          l.nric,
          l.position,
          l.ctrNumber,
          offerLetterRefNo(l),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      });
  }, [letters, letterType, search, contractFilter]);

  const contractOptions = (contracts ?? []).filter((c) => c.ctrNumber);

  /**
   * The contracts this type's letters are actually attached to, deduplicated,
   * so the filter lists what is in the register rather than every contract in
   * the company.
   */
  const usedContracts = useMemo(() => {
    const seen = new Map<number, string>();
    for (const l of letters) {
      if (l.letterType !== letterType || l.contractId == null) continue;
      if (!seen.has(l.contractId)) {
        seen.set(l.contractId, l.ctrNumber || `Contract #${l.contractId}`);
      }
    }
    return [...seen.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [letters, letterType]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link
            href="/admin/offer-letters"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Offer Letter Register
          </Link>
          <h1 className="text-2xl font-semibold flex items-center gap-2 mt-1">
            <FileSignature className="h-5 w-5" />
            {letterType === "fixed_sor"
              ? "Fixed Manpower"
              : "Support Service Manpower"}
          </h1>
          <p className="text-muted-foreground">
            {OFFER_LETTER_TYPE_LABELS[letterType]} — fixed term employment offer
            letters. Doc No: LENOG-HR-DOC-3.
          </p>
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> New offer letter
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
      <div className="relative max-w-sm flex-1 min-w-[220px]">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, NRIC, position, reference…"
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

        {/* Only contracts that actually appear in this list are offered —
            a filter option that can only ever return nothing is noise. */}
        <MultiSelectFilter
          label="Contract"
          className="w-[260px]"
          selected={contractFilter}
          onChange={setContractFilter}
          options={[
            { value: NONE_VALUE, label: "Not attached" },
            ...usedContracts.map((c) => ({
              value: String(c.id),
              label: c.label,
            })),
          ]}
        />

        {(contractFilter.length > 0 || search) && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setSearch("");
              setContractFilter([]);
            }}
          >
            <X className="h-3.5 w-3.5" /> Clear filters
          </Button>
        )}
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Our Ref</TableHead>
              <TableHead>Employee Name</TableHead>
              <TableHead>NRIC</TableHead>
              <TableHead>Position</TableHead>
              <TableHead className="text-right">Monthly Salary (RM)</TableHead>
              <TableHead>Start</TableHead>
              <TableHead>End</TableHead>
              <TableHead>Attached to</TableHead>
              <TableHead className="w-40 text-right">Offer letter</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                  {search || contractFilter.length > 0
                    ? "No offer letters match these filters."
                    : "No offer letters issued yet."}
                </TableCell>
              </TableRow>
            )}
            {rows.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="whitespace-nowrap font-medium">
                  {offerLetterRefNo(l)}
                </TableCell>
                <TableCell className="font-medium">{l.employeeName}</TableCell>
                <TableCell className="whitespace-nowrap">{l.nric}</TableCell>
                <TableCell>{l.position}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(l.monthlySalary)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {l.employmentStartDate}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {l.employmentEndDate}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {l.ctrNumber ? (
                    <Badge variant="secondary">{l.ctrNumber}</Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => download(l)}
                      title="Download the offer letter"
                    >
                      <Download className="h-3.5 w-3.5" /> Download
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => openEdit(l)}
                      title="Edit record"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {canDelete && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setPendingDelete(l)}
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
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? `Edit ${offerLetterRefNo(editing)}`
                : `New ${OFFER_LETTER_TYPE_LABELS[letterType]} offer letter`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="employeeName">Employee Name</Label>
                <Input id="employeeName" {...register("employeeName")} />
                {errors.employeeName && (
                  <p className="text-xs text-destructive">
                    {errors.employeeName.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nric">NRIC</Label>
                <Input id="nric" {...register("nric")} />
                {errors.nric && (
                  <p className="text-xs text-destructive">{errors.nric.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="address">Address</Label>
              <Textarea id="address" rows={2} {...register("address")} />
              {errors.address && (
                <p className="text-xs text-destructive">{errors.address.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="position">Position</Label>
                <Input id="position" {...register("position")} />
                {errors.position && (
                  <p className="text-xs text-destructive">
                    {errors.position.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="monthlySalary">Monthly Salary (RM)</Label>
                <Input
                  id="monthlySalary"
                  type="number"
                  step="0.01"
                  min="0"
                  {...register("monthlySalary")}
                />
                {errors.monthlySalary && (
                  <p className="text-xs text-destructive">
                    {errors.monthlySalary.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="placeOfWork">Place of Work</Label>
                <Input id="placeOfWork" {...register("placeOfWork")} />
                {errors.placeOfWork && (
                  <p className="text-xs text-destructive">
                    {errors.placeOfWork.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reportingTo">Reporting to</Label>
                <Input id="reportingTo" {...register("reportingTo")} />
                <p className="text-xs text-muted-foreground">
                  The letter prints this followed by "or as directed by
                  Company's Board of Director", which is fixed template
                  wording.
                </p>
                {errors.reportingTo && (
                  <p className="text-xs text-destructive">
                    {errors.reportingTo.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="employmentStartDate">Employment Start Date</Label>
                <Input
                  id="employmentStartDate"
                  type="date"
                  {...register("employmentStartDate")}
                />
                {errors.employmentStartDate && (
                  <p className="text-xs text-destructive">
                    {errors.employmentStartDate.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="employmentEndDate">Employment End Date</Label>
                <Input
                  id="employmentEndDate"
                  type="date"
                  {...register("employmentEndDate")}
                />
                {errors.employmentEndDate && (
                  <p className="text-xs text-destructive">
                    {errors.employmentEndDate.message}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Attached to Contract</Label>
                <Select
                  value={contractId || NO_CONTRACT}
                  onValueChange={(v) => setValue("contractId", v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Not attached" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CONTRACT}>Not attached</SelectItem>
                    {contractOptions.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.ctrNumber}
                        {c.plant ? ` — ${c.plant}` : ""}
                        {c.cancelled ? " (cancelled)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  For the register only — this does not appear on the letter.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="letterDate">Letter date</Label>
                <Input id="letterDate" type="date" {...register("letterDate")} />
                <p className="text-xs text-muted-foreground">
                  Printed as the letter's Date, and the two-week validity runs
                  from it.
                </p>
                {errors.letterDate && (
                  <p className="text-xs text-destructive">
                    {errors.letterDate.message}
                  </p>
                )}
              </div>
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
                    : "Create offer letter"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Deletion is permanent: the row is the only record that this
          reference number was ever issued, so the confirmation names it. */}
      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(o) => {
          if (!o) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this offer letter?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && (
                <>
                  <strong>{offerLetterRefNo(pendingDelete)}</strong> for{" "}
                  <strong>{pendingDelete.employeeName}</strong> will be removed
                  permanently, and the letter can no longer be reprinted from
                  the register. This can't be undone. Its reference number is
                  not reissued.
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
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete offer letter"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Portalled to be a direct child of <body>: the print rule that lets
          the letter paginate hides body's other children. */}
      {printing &&
        createPortal(
          <div
            className="offer-letter-print-area"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              opacity: 0,
              pointerEvents: "none",
              zIndex: -1,
            }}
          >
            <OfferLetterDocument letter={printing} />
          </div>,
          document.body,
        )}
    </div>
  );
}
