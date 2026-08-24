import { useMemo, useState, type ReactNode } from "react";
import { useRoute } from "wouter";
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
  MessageSquareQuote,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
  CLIENT_FEEDBACK_STATUSES,
  CLIENT_FEEDBACK_SERVICE_LABELS,
  serviceFromSlug,
  listClientFeedback,
  createClientFeedback,
  updateClientFeedback,
  deleteClientFeedback,
  isClientFeedbackOverdue,
  npsBandFor,
  npsSummaryFor,
  keyThemeCounts,
  type ClientFeedback,
  type ClientFeedbackService,
  type ClientFeedbackStatus,
} from "@/lib/oebt-api";

/**
 * OEBT → Client Feedback Action Tracker.
 *
 * One page serving both service lines — Manpower Supply Services and Other
 * Services — told apart by the `:service` route segment, the same way the
 * offer-letter register serves each letter type. The two lines are identical
 * column for column, so a second component would be a copy that drifts.
 *
 * The table is built to the SRF register's pattern rather than with the
 * shared `<Table>`: a dense 11px grid with a frozen header row, a frozen
 * running-number column, per-column filter popovers behind the header
 * carets, and row tints carrying status. Summary cards above it double as
 * filters — clicking one narrows the table, clicking it again clears it.
 *
 * Net Promoter Score, the key-theme breakdown and everything on the cards are
 * computed from the rows on each render. None of it is stored; see the note
 * on `oebtClientFeedbackTable`.
 */

const todayIso = () => new Date().toISOString().slice(0, 10);

/* ── Row tints, in the SRF register's idiom ────────────────────────── */
const OVERDUE_TINT = "bg-red-50 dark:bg-red-500/10";
const CLOSED_TINT = "bg-emerald-50/60 dark:bg-emerald-500/[0.07]";
const CANCELLED_TINT = "bg-muted/50";

function rowTint(row: ClientFeedback, today: string): string {
  if (row.status === "Cancelled") return CANCELLED_TINT;
  if (isClientFeedbackOverdue(row, today)) return OVERDUE_TINT;
  if (row.status === "Closed") return CLOSED_TINT;
  return "";
}

const STATUS_STYLES: Record<ClientFeedbackStatus, string> = {
  Open: "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200",
  "In Progress":
    "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
  "Pending Client":
    "bg-violet-100 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200",
  Closed:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200",
  Cancelled: "bg-muted text-muted-foreground",
};

function StatusPill({
  value,
  muted = false,
}: {
  value: string | null;
  muted?: boolean;
}) {
  if (!value)
    return <span className="text-muted-foreground text-[11px]">—</span>;
  const style =
    STATUS_STYLES[value as ClientFeedbackStatus] ??
    "bg-muted text-muted-foreground";
  return (
    <span
      className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${style} ${
        // The previous status is history, not the current state — shown
        // faded so a glance down the row never mistakes it for the status.
        muted ? "opacity-60" : ""
      }`}
    >
      {value}
    </span>
  );
}

/* ── Summary card above the table, doubling as a filter toggle. ─────
   Same shape as the SRF register's, kept local for the same reason the
   CAPA page keeps its own pieces: that one is not exported. ───────── */
function SummaryCard({
  label,
  hint,
  value,
  sub,
  accent,
  tone,
  active,
  onClick,
}: {
  label: string;
  hint: string;
  value: ReactNode;
  sub?: string;
  accent: string;
  tone: string;
  active: boolean;
  onClick?: () => void;
}) {
  const clickable = !!onClick;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!clickable}
      aria-pressed={clickable ? active : undefined}
      title={
        clickable
          ? `${hint} — click to ${active ? "clear this filter" : "show only these"}`
          : hint
      }
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors ${
        clickable ? "hover:bg-muted/40" : "cursor-default"
      } ${active ? "border-primary ring-1 ring-primary bg-primary/5" : "border-border"}`}
    >
      <span className={`w-1 self-stretch rounded-l-md ${accent}`} />
      <div className="pl-1 flex-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground leading-none flex items-center gap-1">
          {label}
          {active && <X className="w-2.5 h-2.5 text-primary" />}
        </div>
        <div className={`text-base font-semibold leading-tight ${tone}`}>
          {value}
        </div>
        {sub && (
          <div className="text-[9px] text-muted-foreground leading-none mt-0.5">
            {sub}
          </div>
        )}
      </div>
    </button>
  );
}

/* ── Column filter tucked behind a caret in the header cell, so header
   cells stay narrow instead of each carrying a visible input. ─────── */
function HeaderFilter({
  active,
  label,
  children,
}: {
  active: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`shrink-0 p-0.5 rounded hover:bg-muted transition-colors ${active ? "text-primary" : "text-muted-foreground/60"}`}
          title={`Filter ${label}`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-2" align="start">
        <div className="text-[11px] font-semibold text-muted-foreground pb-1.5">
          {label}
        </div>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span className={`w-3 h-3 rounded-sm border border-border ${className}`} />
      {label}
    </span>
  );
}

/** Cell that wraps long prose instead of forcing the row wide. */
function ProseCell({ value, width }: { value: string | null; width: string }) {
  if (!value?.trim())
    return <span className="text-muted-foreground text-[11px]">—</span>;
  return (
    <span className={`block whitespace-normal leading-tight ${width}`}>
      {value}
    </span>
  );
}

/* ── Form ──────────────────────────────────────────────────────────── */

const formSchema = z
  .object({
    dateRecorded: z.string().min(1, "Required"),
    feedback: z.string().trim().min(1, "Required"),
    actionTaken: z.string().optional(),
    owner: z.string().optional(),
    dueDate: z.string().optional(),
    status: z.enum(CLIENT_FEEDBACK_STATUSES),
    remark: z.string().optional(),
    // Kept as a string so the empty box stays "no score given" rather than
    // becoming 0, which is a real (and damaging) answer.
    npsScore: z
      .string()
      .optional()
      .refine(
        (v) =>
          !v?.trim() ||
          (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 10),
        { message: "A whole number from 0 to 10, or leave blank" },
      ),
    keyThemes: z.string().optional(),
    improvementTarget: z.string().optional(),
    targetDate: z.string().optional(),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.dateRecorded, {
    path: ["dueDate"],
    message: "Due date cannot be before the date recorded",
  });
type FormValues = z.infer<typeof formSchema>;

/** Themes are typed as a comma-separated list; blanks and repeats dropped. */
const parseThemes = (raw: string | undefined): string[] =>
  [...new Set((raw ?? "").split(",").map((t) => t.trim()).filter(Boolean))];

function emptyForm(): FormValues {
  return {
    dateRecorded: todayIso(),
    feedback: "",
    actionTaken: "",
    owner: "",
    dueDate: "",
    status: "Open",
    remark: "",
    npsScore: "",
    keyThemes: "",
    improvementTarget: "",
    targetDate: "",
  };
}

function toFormValues(r: ClientFeedback): FormValues {
  return {
    dateRecorded: r.dateRecorded,
    feedback: r.feedback,
    actionTaken: r.actionTaken ?? "",
    owner: r.owner ?? "",
    dueDate: r.dueDate ?? "",
    status: r.status,
    remark: r.remark ?? "",
    npsScore: r.npsScore == null ? "" : String(r.npsScore),
    keyThemes: (r.keyThemes ?? []).join(", "),
    improvementTarget: r.improvementTarget ?? "",
    targetDate: r.targetDate ?? "",
  };
}

/* ── Page ──────────────────────────────────────────────────────────── */

type CardFilter =
  | "open"
  | "in-progress"
  | "pending-client"
  | "overdue"
  | "closed"
  | null;

export default function OebtClientFeedbackPage() {
  const [, params] = useRoute("/oebt/client-feedback/:service");
  const service: ClientFeedbackService =
    serviceFromSlug(params?.service) ?? "manpower_supply";
  const serviceLabel = CLIENT_FEEDBACK_SERVICE_LABELS[service];

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const today = todayIso();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [prevStatusFilter, setPrevStatusFilter] = useState<string[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  const [themeFilter, setThemeFilter] = useState<string[]>([]);
  const [bandFilter, setBandFilter] = useState<string[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [targetFilter, setTargetFilter] = useState("");
  const [cardFilter, setCardFilter] = useState<CardFilter>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ClientFeedback | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClientFeedback | null>(null);

  const { data: records, isLoading } = useQuery({
    queryKey: ["oebt-client-feedback", service],
    queryFn: () => listClientFeedback(service),
  });

  const canDelete = user?.role === "super_admin";
  const all = useMemo(() => records ?? [], [records]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["oebt-client-feedback"] });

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
  const themesValue = watch("keyThemes");

  const payload = (values: FormValues) => ({
    serviceType: service,
    dateRecorded: values.dateRecorded,
    feedback: values.feedback,
    actionTaken: values.actionTaken?.trim() || null,
    owner: values.owner?.trim() || null,
    dueDate: values.dueDate || null,
    status: values.status,
    remark: values.remark?.trim() || null,
    npsScore: values.npsScore?.trim() ? Number(values.npsScore) : null,
    keyThemes: parseThemes(values.keyThemes),
    improvementTarget: values.improvementTarget?.trim() || null,
    targetDate: values.targetDate || null,
  });

  function failed(err: unknown, title: string) {
    toast({
      title,
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });
  }

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createClientFeedback(payload(values)),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Feedback recorded" });
    },
    onError: (err: unknown) => failed(err, "Failed to save"),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateClientFeedback(editing!.id, payload(values)),
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast({ title: "Feedback updated" });
    },
    onError: (err: unknown) => failed(err, "Failed to update"),
  });

  const deleteMutation = useMutation({
    mutationFn: (r: ClientFeedback) => deleteClientFeedback(r.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "Record deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete"),
  });

  function openNew() {
    setEditing(null);
    reset(emptyForm());
    setDialogOpen(true);
  }

  function openEdit(r: ClientFeedback) {
    setEditing(r);
    reset(toFormValues(r));
    setDialogOpen(true);
  }

  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  /* ── Options, drawn from what the register actually holds ───────── */
  const ownerOptions = useMemo(
    () =>
      [...new Set(all.map((r) => r.owner?.trim()).filter(Boolean) as string[])]
        .sort((a, b) => a.localeCompare(b))
        .map((o) => ({ value: o, label: o })),
    [all],
  );
  const themeOptions = useMemo(
    () =>
      keyThemeCounts(all).map(({ theme, count }) => ({
        value: theme,
        label: theme,
        count,
      })),
    [all],
  );

  /* ── Counts. Taken over the whole register, not the filtered view —
     a card that restated the filter it applies would always read as
     the row count once clicked. ──────────────────────────────────── */
  const summary = useMemo(
    () => ({
      total: all.length,
      open: all.filter((r) => r.status === "Open").length,
      inProgress: all.filter((r) => r.status === "In Progress").length,
      pendingClient: all.filter((r) => r.status === "Pending Client").length,
      overdue: all.filter((r) => isClientFeedbackOverdue(r, today)).length,
      closed: all.filter((r) => r.status === "Closed").length,
    }),
    [all, today],
  );
  const nps = useMemo(() => npsSummaryFor(all), [all]);
  const themes = useMemo(() => keyThemeCounts(all), [all]);
  const targets = useMemo(() => {
    const withTarget = all.filter((r) => r.improvementTarget?.trim());
    return {
      total: withTarget.length,
      met: withTarget.filter((r) => r.status === "Closed").length,
    };
  }, [all]);

  const toggleCard = (next: Exclude<CardFilter, null>) =>
    setCardFilter((cur) => (cur === next ? null : next));

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const contains = (value: string | null, filter: string) =>
      !filter.trim() ||
      (value ?? "").toLowerCase().includes(filter.trim().toLowerCase());

    return all
      .filter((r) => {
        switch (cardFilter) {
          case "open":
            return r.status === "Open";
          case "in-progress":
            return r.status === "In Progress";
          case "pending-client":
            return r.status === "Pending Client";
          case "overdue":
            return isClientFeedbackOverdue(r, today);
          case "closed":
            return r.status === "Closed";
          default:
            return true;
        }
      })
      .filter((r) => matchesFilter(statusFilter, r.status))
      .filter((r) => matchesFilter(prevStatusFilter, r.previousStatus))
      .filter((r) => matchesFilter(ownerFilter, r.owner?.trim() || null))
      .filter((r) => matchesFilter(bandFilter, npsBandFor(r.npsScore)))
      .filter(
        (r) =>
          themeFilter.length === 0 ||
          (r.keyThemes ?? []).some((t) => themeFilter.includes(t)),
      )
      .filter((r) => contains(r.feedback, feedbackFilter))
      .filter((r) => contains(r.actionTaken, actionFilter))
      .filter((r) => contains(r.improvementTarget, targetFilter))
      .filter((r) => {
        if (!needle) return true;
        return [
          r.dateRecorded,
          r.feedback,
          r.actionTaken,
          r.owner,
          r.dueDate,
          r.status,
          r.previousStatus,
          r.remark,
          r.npsScore == null ? null : String(r.npsScore),
          (r.keyThemes ?? []).join(" "),
          r.improvementTarget,
          r.targetDate,
          r.recordedBy,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      })
      .sort((a, b) => {
        const cmp =
          a.dateRecorded.localeCompare(b.dateRecorded) || a.id - b.id;
        return sortDir === "asc" ? cmp : -cmp;
      });
  }, [
    all,
    cardFilter,
    statusFilter,
    prevStatusFilter,
    ownerFilter,
    themeFilter,
    bandFilter,
    feedbackFilter,
    actionFilter,
    targetFilter,
    search,
    sortDir,
    today,
  ]);

  const filtersActive =
    !!search ||
    cardFilter !== null ||
    statusFilter.length > 0 ||
    prevStatusFilter.length > 0 ||
    ownerFilter.length > 0 ||
    themeFilter.length > 0 ||
    bandFilter.length > 0 ||
    !!feedbackFilter ||
    !!actionFilter ||
    !!targetFilter;

  function clearFilters() {
    setSearch("");
    setCardFilter(null);
    setStatusFilter([]);
    setPrevStatusFilter([]);
    setOwnerFilter([]);
    setThemeFilter([]);
    setBandFilter([]);
    setFeedbackFilter("");
    setActionFilter("");
    setTargetFilter("");
  }

  const COLUMN_COUNT = 14;

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <MessageSquareQuote className="h-5 w-5" /> Client Feedback Action
            Tracker
          </h1>
          <p className="text-muted-foreground">
            {serviceLabel} — what clients told us, what was done about it, and
            whether it landed.
          </p>
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> New Feedback
        </Button>
      </div>

      <div className="border rounded-lg bg-card">
        {/* Status cards. Clicking one narrows the table below; clicking it
            again clears it. NPS and the target card are read-only rollups. */}
        <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
          <SummaryCard
            label="Total"
            hint="Every feedback record in this register"
            value={summary.total}
            accent="bg-slate-400"
            tone="text-foreground"
            active={false}
          />
          <SummaryCard
            label="Open"
            hint="Logged, not yet being worked"
            value={summary.open}
            accent="bg-sky-400"
            tone="text-sky-700 dark:text-sky-300"
            active={cardFilter === "open"}
            onClick={() => toggleCard("open")}
          />
          <SummaryCard
            label="In Progress"
            hint="Action is under way"
            value={summary.inProgress}
            accent="bg-amber-400"
            tone="text-amber-700 dark:text-amber-300"
            active={cardFilter === "in-progress"}
            onClick={() => toggleCard("in-progress")}
          />
          <SummaryCard
            label="Pending Client"
            hint="Waiting on the client to come back to us"
            value={summary.pendingClient}
            accent="bg-violet-400"
            tone="text-violet-700 dark:text-violet-300"
            active={cardFilter === "pending-client"}
            onClick={() => toggleCard("pending-client")}
          />
          <SummaryCard
            label="Overdue"
            hint="Past its due date and still open"
            value={summary.overdue}
            accent="bg-red-500"
            tone="text-red-700 dark:text-red-300"
            active={cardFilter === "overdue"}
            onClick={() => toggleCard("overdue")}
          />
          <SummaryCard
            label="Closed"
            hint="Action complete"
            value={summary.closed}
            accent="bg-emerald-500"
            tone="text-emerald-700 dark:text-emerald-300"
            active={cardFilter === "closed"}
            onClick={() => toggleCard("closed")}
          />
          <SummaryCard
            label="Net Promoter Score"
            hint={
              nps.responses
                ? `${nps.promoters} promoter(s), ${nps.passives} passive(s), ${nps.detractors} detractor(s) — %promoters minus %detractors. Average score ${nps.average}/10.`
                : "No client has given a 0–10 recommend score yet"
            }
            value={nps.score == null ? "—" : nps.score}
            sub={
              nps.responses
                ? `${nps.promoters}P · ${nps.passives}Ps · ${nps.detractors}D of ${nps.responses}`
                : "no responses"
            }
            accent={
              nps.score == null
                ? "bg-slate-300"
                : nps.score >= 50
                  ? "bg-emerald-500"
                  : nps.score >= 0
                    ? "bg-amber-400"
                    : "bg-red-500"
            }
            tone={
              nps.score == null
                ? "text-muted-foreground"
                : nps.score >= 50
                  ? "text-emerald-700 dark:text-emerald-300"
                  : nps.score >= 0
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-red-700 dark:text-red-300"
            }
            active={false}
          />
          <SummaryCard
            label="Improvement Targets"
            hint="Records carrying a committed improvement target, and how many of those are closed"
            value={
              targets.total ? `${targets.met}/${targets.total}` : "—"
            }
            sub={targets.total ? "met / set" : "none set"}
            accent="bg-indigo-400"
            tone="text-indigo-700 dark:text-indigo-300"
            active={false}
          />
        </div>

        {/* Key themes — what clients actually keep raising. Each chip is a
            filter, so the breakdown and the table are the same question. */}
        {themes.length > 0 && (
          <div className="px-3 py-2 border-b flex items-start gap-2 flex-wrap">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground pt-1 shrink-0">
              Key Themes
            </span>
            {themes.slice(0, 12).map(({ theme, count }) => {
              const on = themeFilter.includes(theme);
              return (
                <button
                  key={theme}
                  type="button"
                  onClick={() =>
                    setThemeFilter((cur) =>
                      cur.includes(theme)
                        ? cur.filter((t) => t !== theme)
                        : [...cur, theme],
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                    on
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                  title={`${count} record(s) — click to ${on ? "clear" : "filter by"} this theme`}
                >
                  {theme}
                  <span className="tabular-nums opacity-70">{count}</span>
                </button>
              );
            })}
            {themes.length > 12 && (
              <span className="text-[10px] text-muted-foreground pt-1">
                +{themes.length - 12} more (use the Theme filter)
              </span>
            )}
          </div>
        )}

        {/* Search and the filters that don't belong to a single column. */}
        <div className="px-3 py-2 border-b flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search across all columns..."
              className="pl-7 h-7 text-xs"
            />
          </div>
          <MultiSelectFilter
            label="Status"
            className="h-7 text-xs w-[170px]"
            selected={statusFilter}
            onChange={setStatusFilter}
            options={CLIENT_FEEDBACK_STATUSES.map((s) => ({
              value: s,
              label: s,
            }))}
          />
          <MultiSelectFilter
            label="Owner"
            className="h-7 text-xs w-[170px]"
            selected={ownerFilter}
            onChange={setOwnerFilter}
            options={ownerOptions}
          />
          <MultiSelectFilter
            label="Theme"
            className="h-7 text-xs w-[170px]"
            selected={themeFilter}
            onChange={setThemeFilter}
            options={themeOptions}
          />
          <MultiSelectFilter
            label="NPS"
            className="h-7 text-xs w-[170px]"
            selected={bandFilter}
            onChange={setBandFilter}
            options={[
              { value: "promoter", label: "Promoter (9–10)" },
              { value: "passive", label: "Passive (7–8)" },
              { value: "detractor", label: "Detractor (0–6)" },
            ]}
          />
          <div className="hidden xl:flex items-center gap-3 text-[10px] text-muted-foreground shrink-0 ml-auto">
            <LegendSwatch className={OVERDUE_TINT} label="Overdue" />
            <LegendSwatch className={CLOSED_TINT} label="Closed" />
            <LegendSwatch className={CANCELLED_TINT} label="Cancelled" />
          </div>
          {filtersActive && (
            <button
              onClick={clearFilters}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" /> Clear filters
            </button>
          )}
        </div>

        {/* The register. Frozen header, frozen running-number column. */}
        <div className="overflow-auto max-h-[calc(100vh-24rem)]">
          <table className="w-full text-[11px] border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="border-b border-border bg-muted">
                <th
                  onClick={() =>
                    setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                  }
                  className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 cursor-pointer select-none hover:bg-muted/80 w-10"
                  title="Sort by date recorded"
                >
                  <span className="flex items-center justify-center gap-1">
                    No{" "}
                    {sortDir === "asc" ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </span>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground whitespace-nowrap min-w-[100px]">
                  Date Recorded
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[240px]">
                  <div className="flex items-center gap-1">
                    <span>Client's Feedback</span>
                    <HeaderFilter
                      active={!!feedbackFilter}
                      label="Client's Feedback"
                    >
                      <Input
                        value={feedbackFilter}
                        onChange={(e) => setFeedbackFilter(e.target.value)}
                        placeholder="Filter…"
                        className="h-7 w-full text-xs px-2"
                        autoFocus
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                  <div className="flex items-center gap-1">
                    <span>Action Taken</span>
                    <HeaderFilter active={!!actionFilter} label="Action Taken">
                      <Input
                        value={actionFilter}
                        onChange={(e) => setActionFilter(e.target.value)}
                        placeholder="Filter…"
                        className="h-7 w-full text-xs px-2"
                        autoFocus
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[120px]">
                  <div className="flex items-center gap-1">
                    <span>Owner</span>
                    <HeaderFilter active={ownerFilter.length > 0} label="Owner">
                      <div className="max-h-56 overflow-y-auto">
                        <MultiSelectFilter
                          label="Owner"
                          className="w-full"
                          selected={ownerFilter}
                          onChange={setOwnerFilter}
                          options={ownerOptions}
                        />
                      </div>
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground whitespace-nowrap min-w-[90px]">
                  Due Date
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  <div className="flex items-center justify-center gap-1">
                    <span>Status</span>
                    <HeaderFilter
                      active={statusFilter.length > 0}
                      label="Status"
                    >
                      <MultiSelectFilter
                        label="Status"
                        className="w-full"
                        selected={statusFilter}
                        onChange={setStatusFilter}
                        options={CLIENT_FEEDBACK_STATUSES.map((s) => ({
                          value: s,
                          label: s,
                        }))}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[110px]">
                  <div className="flex items-center justify-center gap-1">
                    <span>Previous Status</span>
                    <HeaderFilter
                      active={prevStatusFilter.length > 0}
                      label="Previous Status"
                    >
                      <MultiSelectFilter
                        label="Previous Status"
                        className="w-full"
                        selected={prevStatusFilter}
                        onChange={setPrevStatusFilter}
                        options={CLIENT_FEEDBACK_STATUSES.map((s) => ({
                          value: s,
                          label: s,
                        }))}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[70px]">
                  <div className="flex items-center justify-center gap-1">
                    <span title="Net promoter score, 0–10">NPS</span>
                    <HeaderFilter active={bandFilter.length > 0} label="NPS band">
                      <MultiSelectFilter
                        label="NPS"
                        className="w-full"
                        selected={bandFilter}
                        onChange={setBandFilter}
                        options={[
                          { value: "promoter", label: "Promoter (9–10)" },
                          { value: "passive", label: "Passive (7–8)" },
                          { value: "detractor", label: "Detractor (0–6)" },
                        ]}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[150px]">
                  <div className="flex items-center gap-1">
                    <span>Key Themes</span>
                    <HeaderFilter
                      active={themeFilter.length > 0}
                      label="Key Themes"
                    >
                      <MultiSelectFilter
                        label="Theme"
                        className="w-full"
                        selected={themeFilter}
                        onChange={setThemeFilter}
                        options={themeOptions}
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[200px]">
                  <div className="flex items-center gap-1">
                    <span>Improvement Target</span>
                    <HeaderFilter
                      active={!!targetFilter}
                      label="Improvement Target"
                    >
                      <Input
                        value={targetFilter}
                        onChange={(e) => setTargetFilter(e.target.value)}
                        placeholder="Filter…"
                        className="h-7 w-full text-xs px-2"
                        autoFocus
                      />
                    </HeaderFilter>
                  </div>
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground whitespace-nowrap min-w-[90px]">
                  Target Date
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[180px]">
                  Remark
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-20 border-r-0">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td
                    colSpan={COLUMN_COUNT}
                    className="text-center text-muted-foreground py-8 border-r-0"
                  >
                    Loading…
                  </td>
                </tr>
              )}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td
                    colSpan={COLUMN_COUNT}
                    className="text-center text-muted-foreground py-8 border-r-0"
                  >
                    {filtersActive
                      ? "No feedback matches these filters."
                      : `No client feedback recorded for ${serviceLabel} yet.`}
                  </td>
                </tr>
              )}
              {rows.map((r, i) => {
                const tint = rowTint(r, today);
                const overdue = isClientFeedbackOverdue(r, today);
                const band = npsBandFor(r.npsScore);
                return (
                  <tr
                    key={r.id}
                    className={`border-b border-border/60 align-top ${tint || (i % 2 ? "bg-muted/20" : "")} hover:bg-muted/40`}
                  >
                    <td
                      className={`px-2 py-1.5 text-center text-muted-foreground sticky left-0 z-10 ${tint || (i % 2 ? "bg-muted/20" : "bg-card")}`}
                    >
                      {i + 1}
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {r.dateRecorded}
                    </td>
                    <td className="px-2 py-1.5">
                      <ProseCell value={r.feedback} width="max-w-[420px]" />
                    </td>
                    <td className="px-2 py-1.5">
                      <ProseCell value={r.actionTaken} width="max-w-[360px]" />
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {r.owner || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {r.dueDate ? (
                        <span
                          className={
                            overdue
                              ? "inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300"
                              : ""
                          }
                          title={overdue ? "Past due and still open" : undefined}
                        >
                          {overdue && <AlertTriangle className="w-3 h-3" />}
                          {r.dueDate}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <StatusPill value={r.status} />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <StatusPill value={r.previousStatus} muted />
                    </td>
                    <td className="px-2 py-1.5 text-center tabular-nums">
                      {r.npsScore == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded font-semibold ${
                            band === "promoter"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200"
                              : band === "passive"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200"
                                : "bg-red-100 text-red-800 dark:bg-red-400/20 dark:text-red-200"
                          }`}
                          title={`${band} — ${r.npsScore}/10`}
                        >
                          {r.npsScore}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {r.keyThemes?.length ? (
                        <span className="flex flex-wrap gap-1">
                          {r.keyThemes.map((t) => (
                            <span
                              key={t}
                              className="rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground whitespace-nowrap"
                            >
                              {t}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <ProseCell
                        value={r.improvementTarget}
                        width="max-w-[320px]"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center whitespace-nowrap">
                      {r.targetDate || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <ProseCell value={r.remark} width="max-w-[280px]" />
                    </td>
                    <td className="px-2 py-1.5 text-center border-r-0">
                      <div className="flex items-center justify-center gap-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6"
                          onClick={() => openEdit(r)}
                          title="Edit record"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        {canDelete && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => setPendingDelete(r)}
                            title="Delete record"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t">
          Showing {rows.length} of {all.length} record(s)
        </div>
      </div>

      {/* Create / edit ---------------------------------------------------- */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit feedback record" : "New feedback record"}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {serviceLabel}
              </span>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 py-2">
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="dateRecorded">Date Recorded</Label>
                <Input
                  id="dateRecorded"
                  type="date"
                  {...register("dateRecorded")}
                />
                {errors.dateRecorded && (
                  <p className="text-xs text-destructive">
                    {errors.dateRecorded.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="owner">Owner</Label>
                <Input
                  id="owner"
                  list="feedback-owners"
                  placeholder="Who is accountable"
                  {...register("owner")}
                />
                <datalist id="feedback-owners">
                  {ownerOptions.map((o) => (
                    <option key={o.value} value={o.value} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dueDate">Due Date</Label>
                <Input id="dueDate" type="date" {...register("dueDate")} />
                {errors.dueDate && (
                  <p className="text-xs text-destructive">
                    {errors.dueDate.message}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="feedback">Client's Feedback</Label>
              <Textarea id="feedback" rows={3} {...register("feedback")} />
              {errors.feedback && (
                <p className="text-xs text-destructive">
                  {errors.feedback.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="actionTaken">Action Taken</Label>
              <Textarea id="actionTaken" rows={3} {...register("actionTaken")} />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(v) =>
                    setValue("status", v as ClientFeedbackStatus)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CLIENT_FEEDBACK_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Previous Status</Label>
                <Input
                  value={editing?.previousStatus ?? "—"}
                  readOnly
                  disabled
                />
                <p className="text-xs text-muted-foreground">
                  Recorded automatically whenever the status changes.
                </p>
              </div>
            </div>

            {/* Net promoter score, key themes and the improvement target. */}
            <section className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Target className="h-4 w-4" /> Measurement
              </h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="npsScore">Net Promoter Score</Label>
                  <Input
                    id="npsScore"
                    type="number"
                    min={0}
                    max={10}
                    step={1}
                    placeholder="0–10"
                    {...register("npsScore")}
                  />
                  <p className="text-xs text-muted-foreground">
                    The client's 0–10 recommend score. Leave blank if they gave
                    none — blank is excluded from the NPS, 0 is a detractor.
                  </p>
                  {errors.npsScore && (
                    <p className="text-xs text-destructive">
                      {errors.npsScore.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5 col-span-2">
                  <Label htmlFor="keyThemes">Key Themes</Label>
                  <Input
                    id="keyThemes"
                    placeholder="Response Time, Documentation, Manpower Quality"
                    {...register("keyThemes")}
                  />
                  <p className="text-xs text-muted-foreground">
                    Comma-separated. Click an existing theme to add it.
                  </p>
                  {themeOptions.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {themeOptions.slice(0, 10).map((o) => {
                        const already = parseThemes(themesValue).includes(
                          o.value,
                        );
                        return (
                          <button
                            key={o.value}
                            type="button"
                            disabled={already}
                            onClick={() =>
                              setValue(
                                "keyThemes",
                                [...parseThemes(themesValue), o.value].join(
                                  ", ",
                                ),
                              )
                            }
                            className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted disabled:opacity-40"
                          >
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5 col-span-2">
                  <Label htmlFor="improvementTarget">Improvement Target</Label>
                  <Textarea
                    id="improvementTarget"
                    rows={2}
                    placeholder="The measurable outcome this feedback should drive to"
                    {...register("improvementTarget")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="targetDate">Target Date</Label>
                  <Input
                    id="targetDate"
                    type="date"
                    {...register("targetDate")}
                  />
                </div>
              </div>
            </section>

            <div className="space-y-1.5 border-t pt-4">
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
                {editing ? "Save changes" : "Record feedback"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this feedback record?</AlertDialogTitle>
            <AlertDialogDescription>
              This row is the only record that this feedback was received. It
              cannot be recovered.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                pendingDelete && deleteMutation.mutate(pendingDelete)
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
