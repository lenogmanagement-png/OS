import { FacilityNavigation } from "@/components/facility-navigation";
import { FacilityFormRenderer as FormRenderer } from "@/components/facility-form-renderer";
import { useCanWrite } from "@/components/module-scope";
import {
  formDefinitionErrors,
  validateFormValues,
  visibleFormFields,
} from "../../../../lib/db/src/facility-form-rules";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  FileStack,
  ChevronUp,
  ChevronDown,
  Eye,
  Send,
  GripVertical,
  Truck,
  Package,
  ShoppingBag,
  CalendarDays,
  ArrowUpRight,
  Loader2,
  Layers,
  Inbox,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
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
  FORM_CATEGORIES,
  FORM_CATEGORY_LABELS,
  FORM_FIELD_TYPES,
  FORM_FIELD_TYPE_LABELS,
  FORM_TEMPLATE_STATUSES,
  listFormTemplates,
  createFormTemplate,
  updateFormTemplate,
  deleteFormTemplate,
  listFormSubmissions,
  createFormSubmission,
  deleteFormSubmission,
  fieldKeyFor,
  type FormTemplate,
  type FormCategory,
  type FormFieldDef,
  type FormFieldType,
  type FormTemplateStatus,
} from "@/lib/facility-api";

/**
 * Facility Management → E-Form Templates. The digital form tool.
 *
 * A template is a list of field definitions; the builder edits that list and
 * the renderer draws it. Transport, logistics, office and facility-booking
 * forms are the same machinery with a different category, which is why there
 * is one page rather than four.
 *
 * The register is laid out to the SRF table's pattern — dense grid, frozen
 * header, summary cards that double as filters, per-column filter popovers.
 *
 * Two rules are worth knowing before editing this file:
 *
 *  - A field's `key` is allocated once, from its label, and then frozen. It
 *    is what every submission stores its answer under, so renaming the label
 *    of a field that has been filled in must not orphan the answers already
 *    collected.
 *  - Only a `Published` template can be filled in. The server enforces it;
 *    the Fill button is disabled here so the rule is visible before the click.
 */

const CATEGORY_LABELS: Record<FormCategory, string> = {
  ...FORM_CATEGORY_LABELS,
  office: "Office Procurement",
};
const CATEGORY_DETAILS = {
  transport: {
    icon: Truck,
    description: "Travel, vehicles and transport needs",
    accent: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  },
  logistics: {
    icon: Package,
    description: "Deliveries, movements and logistics",
    accent:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  },
  office: {
    icon: ShoppingBag,
    description: "Office supplies and procurement",
    accent:
      "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
  },
  facility_booking: {
    icon: CalendarDays,
    description: "Facilities, spaces and equipment",
    accent:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
};

const CATEGORY_STYLES: Record<FormCategory, string> = {
  transport: "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200",
  logistics:
    "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
  office:
    "bg-violet-100 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200",
  facility_booking:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200",
};

const STATUS_STYLES: Record<FormTemplateStatus, string> = {
  Draft: "bg-muted text-muted-foreground",
  Published:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200",
  Archived:
    "bg-orange-100 text-orange-800 dark:bg-orange-400/20 dark:text-orange-200",
};

function Pill({
  className,
  children,
}: {
  className: string;
  children: string;
}) {
  return (
    <span
      className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${className}`}
    >
      {children}
    </span>
  );
}

function SummaryCard({
  label,
  hint,
  value,
  accent,
  tone,
  active,
  onClick,
}: {
  label: string;
  hint: string;
  value: number | string;
  accent: string;
  tone: string;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={onClick ? active : undefined}
      title={
        onClick
          ? `${hint} — click to ${active ? "clear this filter" : "show only these"}`
          : hint
      }
      className={`group flex items-center gap-3 rounded-xl border bg-card pl-0 pr-4 py-4 min-w-0 text-left transition-colors ${
        onClick ? "hover:bg-muted/40" : "cursor-default"
      } ${active ? "border-primary ring-1 ring-primary bg-primary/5" : "border-border"}`}
    >
      <span className={`w-1 self-stretch rounded-l-md ${accent}`} />
      <div className="pl-1 flex-1">
        <div className="text-xs font-medium text-muted-foreground leading-none flex items-center gap-1">
          {label}
          {active && <X className="w-2.5 h-2.5 text-primary" />}
        </div>
        <div
          className={`mt-2 text-2xl font-semibold tabular-nums leading-tight ${tone}`}
        >
          {value}
        </div>
      </div>
    </button>
  );
}

/* ── Builder ───────────────────────────────────────────────────────── */

const emptyField = (taken: string[]): FormFieldDef => ({
  key: fieldKeyFor("Untitled field", taken),
  label: "",
  type: "text",
  required: false,
  validation: {},
});

/** One row of the field builder. */
function FieldEditor({
  field,
  index,
  count,
  previousFields,
  error,
  onChange,
  onMove,
  onRemove,
}: {
  field: FormFieldDef;
  index: number;
  count: number;
  previousFields: FormFieldDef[];
  error?: string;
  onChange: (next: FormFieldDef) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="rounded-md border border-border p-3 space-y-3 bg-card">
      <div className="flex items-start gap-2">
        <GripVertical className="h-4 w-4 mt-2 text-muted-foreground/50 shrink-0" />
        <div className="flex-1 grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Question</Label>
            <Input
              value={field.label}
              placeholder="e.g. Pickup location"
              onChange={(e) => {
                const label = e.target.value;
                onChange({
                  ...field,
                  label,
                  key: field.key,
                });
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Answer type</Label>
            <Select
              value={field.type}
              onValueChange={(v) =>
                onChange({
                  ...field,
                  type: v as FormFieldType,
                  options: ["select", "radio", "multiselect"].includes(v)
                    ? (field.options ?? [])
                    : undefined,
                  validation: {},
                })
              }
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FORM_FIELD_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {FORM_FIELD_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-col gap-0.5 shrink-0">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            title="Move up"
          >
            <ChevronUp className="h-3 w-3" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            disabled={index === count - 1}
            onClick={() => onMove(1)}
            title="Move down"
          >
            <ChevronDown className="h-3 w-3" />
          </Button>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-6 w-6 text-muted-foreground hover:text-destructive shrink-0"
          onClick={onRemove}
          title="Remove field"
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 pl-6">
        <div className="space-y-1.5">
          <Label className="text-xs">Placeholder</Label>
          <Input
            value={field.placeholder ?? ""}
            onChange={(e) =>
              onChange({ ...field, placeholder: e.target.value })
            }
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Help text</Label>
          <Input
            value={field.helpText ?? ""}
            onChange={(e) => onChange({ ...field, helpText: e.target.value })}
          />
        </div>
      </div>

      {["select", "radio", "multiselect"].includes(field.type) && (
        <div className="space-y-1.5 pl-6">
          <Label className="text-xs">Options (one per line)</Label>
          <Textarea
            rows={3}
            defaultValue={(field.options ?? []).join("\n")}
            placeholder={"Sedan\nVan\n4x4"}
            onChange={(e) =>
              onChange({
                ...field,
                options: e.target.value
                  .split("\n")
                  .map((o) => o.trim())
                  .filter(Boolean),
              })
            }
          />
        </div>
      )}

      <div className="grid gap-3 pl-6 sm:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-xs">Validation rules</Label>
          {(["number"].includes(field.type)
            ? ["min", "max"]
            : ["text", "textarea", "email", "phone"].includes(field.type)
              ? ["minLength", "maxLength"]
              : []
          ).map((rule) => (
            <label
              key={rule}
              className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
            >
              {
                {
                  min: "Minimum value",
                  max: "Maximum value",
                  minLength: "Minimum characters",
                  maxLength: "Maximum characters",
                }[rule]
              }
              <Input
                aria-label={`${field.label || "Question"} ${rule}`}
                type="number"
                className="h-8 w-24"
                value={
                  field.validation?.[
                    rule as keyof NonNullable<FormFieldDef["validation"]>
                  ] ?? ""
                }
                onChange={(e) =>
                  onChange({
                    ...field,
                    validation: {
                      ...field.validation,
                      [rule]:
                        e.target.value === ""
                          ? undefined
                          : Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          ))}
          <label className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={!!field.validation}
              onCheckedChange={(v) =>
                onChange({ ...field, validation: v ? {} : undefined })
              }
            />{" "}
            Validate answer format and limits
          </label>
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Show this question</Label>
          <select
            aria-label={`${field.label || "Question"} condition question`}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={field.showWhen?.fieldKey ?? ""}
            onChange={(e) =>
              onChange({
                ...field,
                showWhen: e.target.value
                  ? { fieldKey: e.target.value, operator: "equals", value: "" }
                  : undefined,
              })
            }
          >
            <option value="">Always visible</option>
            {previousFields.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label || "Untitled question"}
              </option>
            ))}
          </select>
          {field.showWhen && (
            <>
              <select
                aria-label={`${field.label} condition operator`}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={field.showWhen.operator}
                onChange={(e) =>
                  onChange({
                    ...field,
                    showWhen: {
                      ...field.showWhen!,
                      operator: e.target.value as NonNullable<
                        FormFieldDef["showWhen"]
                      >["operator"],
                    },
                  })
                }
              >
                <option value="equals">Answer equals</option>
                <option value="not_equals">Answer does not equal</option>
                <option value="includes">Answer includes</option>
                <option value="not_empty">Has an answer</option>
              </select>
              {field.showWhen.operator !== "not_empty" && (
                <Input
                  aria-label={`${field.label} condition value`}
                  placeholder="Matching value (checkbox: true or false)"
                  value={String(field.showWhen.value ?? "")}
                  onChange={(e) =>
                    onChange({
                      ...field,
                      showWhen: { ...field.showWhen!, value: e.target.value },
                    })
                  }
                />
              )}
            </>
          )}
          <p className="text-[11px] text-muted-foreground">
            Conditions use an earlier question. Hidden questions are not
            required.
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="pl-6 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2 pl-6">
        <Checkbox
          id={`req-${field.key}`}
          checked={field.required}
          onCheckedChange={(v) => onChange({ ...field, required: v === true })}
        />
        <Label htmlFor={`req-${field.key}`} className="text-xs font-normal">
          Required
        </Label>
        <span className="ml-auto text-[10px] text-muted-foreground font-mono">
          key: {field.key}
        </span>
      </div>
    </div>
  );
}

export default function FacilityEformsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const canWrite = useCanWrite();
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>(
    {},
  );
  const [builderAttempted, setBuilderAttempted] = useState(false);
  const [builderServerError, setBuilderServerError] = useState("");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [cardFilter, setCardFilter] = useState<FormCategory | null>(null);

  // Builder
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editing, setEditing] = useState<FormTemplate | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<FormCategory>("transport");
  const [description, setDescription] = useState("");
  const [templateStatus, setTemplateStatus] =
    useState<FormTemplateStatus>("Draft");
  const [isBookingForm, setIsBookingForm] = useState(false);
  const [fields, setFields] = useState<FormFieldDef[]>([]);

  // Fill / view
  const [filling, setFilling] = useState<FormTemplate | null>(null);
  const [fillValues, setFillValues] = useState<Record<string, unknown>>({});
  const [fillRemark, setFillRemark] = useState("");
  const [viewingSubmissions, setViewingSubmissions] =
    useState<FormTemplate | null>(null);
  const [pendingDelete, setPendingDelete] = useState<FormTemplate | null>(null);

  const {
    data: templates,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["facility-form-templates"],
    queryFn: listFormTemplates,
  });
  const all = useMemo(() => templates ?? [], [templates]);

  const {
    data: submissions,
    isLoading: submissionsLoading,
    isError: submissionsError,
  } = useQuery({
    queryKey: ["facility-form-submissions", user?.id, viewingSubmissions?.id],
    queryFn: () => listFormSubmissions(viewingSubmissions!.id),
    enabled: !!viewingSubmissions,
  });

  const canDelete = canWrite && user?.role === "super_admin";

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["facility-form-templates"] });
    queryClient.invalidateQueries({ queryKey: ["facility-form-submissions"] });
  };

  function failed(err: unknown, title: string) {
    toast({
      title,
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });
  }

  const definitionErrors = formDefinitionErrors(fields);

  const templatePayload = (status: FormTemplateStatus) => ({
    name: name.trim(),
    category,
    description: description.trim() || null,
    status,
    fields,
    isBookingForm,
  });

  const saveTemplate = useMutation({
    mutationFn: (status: FormTemplateStatus) =>
      editing
        ? updateFormTemplate(editing.id, templatePayload(status))
        : createFormTemplate(templatePayload(status)),
    onSuccess: () => {
      invalidate();
      setBuilderOpen(false);
      toast({ title: editing ? "Template updated" : "Template created" });
    },
    onError: (err: unknown) => {
      setBuilderServerError(err instanceof Error ? err.message : String(err));
      failed(err, "Failed to save template");
    },
  });

  const removeTemplate = useMutation({
    mutationFn: (t: FormTemplate) => deleteFormTemplate(t.id),
    onSuccess: () => {
      invalidate();
      setPendingDelete(null);
      toast({ title: "Template deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete"),
  });

  const submitForm = useMutation({
    mutationFn: () =>
      createFormSubmission({
        templateId: filling!.id,
        values: fillValues,
        remark: fillRemark.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      setFilling(null);
      toast({ title: "Form submitted" });
    },
    onError: (err: unknown) => failed(err, "Failed to submit"),
  });

  const removeSubmission = useMutation({
    mutationFn: (id: number) => deleteFormSubmission(id),
    onSuccess: () => {
      invalidate();
      toast({ title: "Submission deleted" });
    },
    onError: (err: unknown) => failed(err, "Failed to delete"),
  });

  function saveBuilder(status: FormTemplateStatus) {
    setBuilderAttempted(true);
    setBuilderServerError("");
    if (!canWrite || !name.trim() || Object.keys(definitionErrors).length)
      return;
    saveTemplate.mutate(status);
  }

  function openNew() {
    if (!canWrite) return;
    setBuilderAttempted(false);
    setBuilderServerError("");
    setPreviewValues({});
    setEditing(null);
    setName("");
    setCategory("transport");
    setDescription("");
    setTemplateStatus("Draft");
    setIsBookingForm(false);
    setFields([]);
    setBuilderOpen(true);
  }

  function openEdit(t: FormTemplate) {
    if (!canWrite) return;
    setBuilderAttempted(false);
    setBuilderServerError("");
    setPreviewValues({});
    setEditing(t);
    setName(t.name);
    setCategory(t.category);
    setDescription(t.description ?? "");
    setTemplateStatus(t.status);
    setIsBookingForm(t.isBookingForm);
    setFields(t.fields ?? []);
    setBuilderOpen(true);
  }

  function openFill(t: FormTemplate) {
    if (!canWrite) return;
    setFilling(t);
    // Checkboxes start explicitly false rather than absent, so an untouched
    // box submits as "no" instead of reading as an unanswered question.
    const initial: Record<string, unknown> = {};
    for (const f of t.fields ?? []) {
      if (f.type === "checkbox") initial[f.key] = false;
    }
    setFillValues(initial);
    setFillRemark("");
  }

  const summary = useMemo(
    () => ({
      total: all.length,
      published: all.filter((t) => t.status === "Published").length,
      draft: all.filter((t) => t.status === "Draft").length,
      submissions: all.reduce((s, t) => s + t.submissionCount, 0),
      byCategory: Object.fromEntries(
        FORM_CATEGORIES.map((c) => [
          c,
          all.filter((t) => t.category === c).length,
        ]),
      ) as Record<FormCategory, number>,
    }),
    [all],
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return all
      .filter((t) => (cardFilter ? t.category === cardFilter : true))
      .filter((t) => matchesFilter(categoryFilter, t.category))
      .filter((t) => matchesFilter(statusFilter, t.status))
      .filter((t) => {
        if (!needle) return true;
        return [
          t.name,
          CATEGORY_LABELS[t.category],
          t.description,
          t.status,
          t.createdBy,
          (t.fields ?? []).map((f) => f.label).join(" "),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle));
      });
  }, [all, search, categoryFilter, statusFilter, cardFilter]);

  const filtersActive =
    !!search ||
    cardFilter !== null ||
    categoryFilter.length > 0 ||
    statusFilter.length > 0;

  function clearFilters() {
    setSearch("");
    setCardFilter(null);
    setCategoryFilter([]);
    setStatusFilter([]);
  }

  const fillErrors = validateFormValues(filling?.fields ?? [], fillValues);

  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
      <FacilityNavigation />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Facility Management
          </p>
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-3xl">
            <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <FileStack className="h-6 w-6" />
            </span>
            E-Form Templates
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Create consistent digital forms for everyday operations. Browse a
            category, manage your templates, and review submitted answers.
          </p>
        </div>
        <Button
          disabled={!canWrite || isLoading || isError}
          onClick={openNew}
          className="gap-2 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" /> New Template
        </Button>
      </div>
      <div
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        aria-label="Template statistics"
      >
        <SummaryCard
          label="Total templates"
          hint="All templates"
          value={isLoading || isError ? "—" : summary.total}
          accent="bg-slate-400"
          tone="text-foreground"
          active={false}
        />
        <SummaryCard
          label="Published"
          hint="Accepting submissions"
          value={isLoading || isError ? "—" : summary.published}
          accent="bg-emerald-500"
          tone="text-emerald-700 dark:text-emerald-300"
          active={statusFilter.length === 1 && statusFilter[0] === "Published"}
          onClick={() =>
            setStatusFilter((cur) =>
              cur.length === 1 && cur[0] === "Published" ? [] : ["Published"],
            )
          }
        />
        <SummaryCard
          label="Draft"
          hint="Templates in preparation"
          value={isLoading || isError ? "—" : summary.draft}
          accent="bg-amber-400"
          tone="text-foreground"
          active={statusFilter.length === 1 && statusFilter[0] === "Draft"}
          onClick={() =>
            setStatusFilter((cur) =>
              cur.length === 1 && cur[0] === "Draft" ? [] : ["Draft"],
            )
          }
        />
        <SummaryCard
          label="Submissions"
          hint="Answers received across all templates"
          value={isLoading || isError ? "—" : summary.submissions}
          accent="bg-indigo-400"
          tone="text-foreground"
          active={false}
        />
      </div>
      <section aria-label="Form categories" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Browse by category</h2>
          <span className="text-xs text-muted-foreground">
            Select a category to filter templates
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {FORM_CATEGORIES.map((c) => {
            const { icon: Icon, description, accent } = CATEGORY_DETAILS[c];
            return (
              <button
                key={c}
                type="button"
                aria-pressed={cardFilter === c}
                onClick={() => {
                  setCardFilter((cur) => (cur === c ? null : c));
                  setCategoryFilter([]);
                }}
                className={`group rounded-xl border bg-card p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${cardFilter === c ? "border-primary ring-1 ring-primary" : "border-border"}`}
              >
                <div className="mb-4 flex items-center justify-between">
                  <span className={`rounded-xl p-3 ${accent}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </div>
                <h3 className="font-semibold">{CATEGORY_LABELS[c]}</h3>
                <p className="mt-1 min-h-10 text-xs leading-5 text-muted-foreground">
                  {description}
                </p>
                <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                  <span className="font-semibold tabular-nums text-foreground">
                    {isLoading || isError ? "—" : summary.byCategory[c]}
                  </span>{" "}
                  templates{" "}
                  <span className="float-right text-primary">
                    {cardFilter === c ? "Selected" : "Browse forms"}
                  </span>
                </p>
              </button>
            );
          })}
        </div>
      </section>
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex items-center justify-between border-b px-4 py-4">
          <div>
            <h2 className="text-base font-semibold">Template directory</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {cardFilter ? CATEGORY_LABELS[cardFilter] : "All categories"} ·
              Draft, published and archived forms
            </p>
          </div>
          <Layers className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="px-3 py-2 border-b flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search templates"
              placeholder="Search templates and questions..."
              className="pl-8 h-9 text-sm"
            />
          </div>
          <MultiSelectFilter
            label="Category"
            className="h-9 text-xs w-[190px]"
            selected={categoryFilter}
            onChange={(v) => {
              setCategoryFilter(v);
              setCardFilter(null);
            }}
            options={FORM_CATEGORIES.map((c) => ({
              value: c,
              label: CATEGORY_LABELS[c],
            }))}
          />
          <MultiSelectFilter
            label="Status"
            className="h-9 text-xs w-[170px]"
            selected={statusFilter}
            onChange={setStatusFilter}
            options={FORM_TEMPLATE_STATUSES.map((s) => ({
              value: s,
              label: s,
            }))}
          />
          {filtersActive && (
            <button
              onClick={clearFilters}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" /> Clear filters
            </button>
          )}
        </div>

        <div className="overflow-auto max-h-[65vh]">
          <table className="w-full text-xs border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
            <thead className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="border-b border-border bg-muted">
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground sticky left-0 bg-muted z-10 w-10">
                  No
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[200px]">
                  Template
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  Category
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[240px]">
                  Description
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-16">
                  Fields
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[220px]">
                  Questions
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground min-w-[100px]">
                  Status
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-24">
                  Submissions
                </th>
                <th className="text-left px-2 py-2 font-semibold text-muted-foreground min-w-[130px]">
                  Created By
                </th>
                <th className="text-center px-2 py-2 font-semibold text-muted-foreground w-32 border-r-0">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td
                    colSpan={10}
                    className="text-center text-muted-foreground py-8 border-r-0"
                  >
                    <span
                      role="status"
                      className="inline-flex items-center gap-2"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading
                      templates…
                    </span>
                  </td>
                </tr>
              )}
              {isError && (
                <tr>
                  <td colSpan={10} className="p-8 text-center">
                    <p role="alert" className="text-sm text-destructive">
                      Unable to load templates.
                    </p>
                    <Button
                      variant="outline"
                      className="mt-3"
                      onClick={() => refetch()}
                    >
                      Retry
                    </Button>
                  </td>
                </tr>
              )}
              {!isLoading && !isError && rows.length === 0 && (
                <tr>
                  <td
                    colSpan={10}
                    className="text-center text-muted-foreground py-8 border-r-0"
                  >
                    <Inbox className="mx-auto mb-3 h-8 w-8 text-muted-foreground/60" />
                    <p className="text-sm font-medium text-foreground">
                      {filtersActive
                        ? "No matching templates"
                        : "Your template directory is ready"}
                    </p>
                    <p className="mt-1 text-xs">
                      {filtersActive
                        ? "Try another search or clear your filters."
                        : "Create your first template to start collecting digital forms."}
                    </p>
                    {filtersActive ? (
                      <Button
                        variant="outline"
                        className="mt-4"
                        onClick={clearFilters}
                      >
                        Clear filters
                      </Button>
                    ) : (
                      <Button
                        disabled={!canWrite}
                        className="mt-4"
                        onClick={openNew}
                      >
                        Create template
                      </Button>
                    )}
                  </td>
                </tr>
              )}
              {rows.map((t, i) => (
                <tr
                  key={t.id}
                  className={`border-b border-border/60 align-top hover:bg-muted/40 ${
                    t.status === "Archived"
                      ? "bg-muted/40"
                      : i % 2
                        ? "bg-muted/20"
                        : ""
                  }`}
                >
                  <td
                    className={`px-3 py-3 text-center text-muted-foreground sticky left-0 z-10 ${
                      t.status === "Archived"
                        ? "bg-muted/40"
                        : i % 2
                          ? "bg-muted/20"
                          : "bg-card"
                    }`}
                  >
                    {i + 1}
                  </td>
                  <td className="px-3 py-3 font-medium">
                    {t.name}
                    {t.isBookingForm && (
                      <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                        Booking
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <Pill className={CATEGORY_STYLES[t.category]}>
                      {CATEGORY_LABELS[t.category]}
                    </Pill>
                  </td>
                  <td className="px-3 py-3">
                    {t.description ? (
                      <span className="block whitespace-normal leading-tight max-w-[360px]">
                        {t.description}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums">
                    {(t.fields ?? []).length}
                  </td>
                  <td className="px-3 py-3">
                    {(t.fields ?? []).length ? (
                      <span className="flex flex-wrap gap-1 max-w-[320px]">
                        {(t.fields ?? []).slice(0, 6).map((f) => (
                          <span
                            key={f.key}
                            className="rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground whitespace-nowrap"
                            title={`${FORM_FIELD_TYPE_LABELS[f.type]}${f.required ? " · required" : ""}`}
                          >
                            {f.label}
                            {f.required && (
                              <span className="text-destructive"> *</span>
                            )}
                          </span>
                        ))}
                        {(t.fields ?? []).length > 6 && (
                          <span className="text-[10px] text-muted-foreground">
                            +{(t.fields ?? []).length - 6}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <Pill className={STATUS_STYLES[t.status]}>{t.status}</Pill>
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums">
                    {t.submissionCount > 0 ? (
                      <button
                        className="text-primary hover:underline font-medium"
                        onClick={() => setViewingSubmissions(t)}
                      >
                        {t.submissionCount}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {t.createdBy || (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-center border-r-0">
                    <div className="flex items-center justify-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        disabled={!canWrite || t.status !== "Published"}
                        onClick={() => openFill(t)}
                        title={
                          t.status === "Published"
                            ? "Fill in this form"
                            : "Only a published form can be filled in"
                        }
                      >
                        <Send className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() => setViewingSubmissions(t)}
                        title="View submissions"
                      >
                        <Eye className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        disabled={!canWrite}
                        onClick={() => openEdit(t)}
                        title="Edit template"
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      {canDelete && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          onClick={() => setPendingDelete(t)}
                          title="Delete template"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-3 py-1.5 text-[10px] text-muted-foreground border-t">
          Showing {rows.length} of {all.length} template(s)
        </div>
      </div>

      {/* Builder ---------------------------------------------------------- */}
      <Dialog open={builderOpen} onOpenChange={setBuilderOpen}>
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit "${editing.name}"` : "New e-form template"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-2">
            {builderAttempted && Object.keys(definitionErrors).length > 0 && (
              <p role="alert" className="text-sm text-destructive">
                Correct the highlighted questions before saving.
              </p>
            )}
            {builderServerError && (
              <p role="alert" className="text-sm text-destructive">
                {builderServerError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tpl-name">Template Name</Label>
                <Input
                  id="tpl-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Transport Request Form"
                  aria-invalid={builderAttempted && !name.trim()}
                  aria-describedby="template-name-error"
                />
                {builderAttempted && !name.trim() && (
                  <p
                    id="template-name-error"
                    className="text-xs text-destructive"
                  >
                    Template name is required.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={category}
                  onValueChange={(v) => setCategory(v as FormCategory)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FORM_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tpl-desc">Description</Label>
              <Textarea
                id="tpl-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this form is for and who should fill it in"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={templateStatus}
                  onValueChange={(v) =>
                    setTemplateStatus(v as FormTemplateStatus)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FORM_TEMPLATE_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Only a published form can be filled in.
                </p>
              </div>
              <div className="flex items-start gap-2 pt-7">
                <Checkbox
                  id="tpl-booking"
                  checked={isBookingForm}
                  onCheckedChange={(v) => setIsBookingForm(v === true)}
                />
                <div>
                  <Label htmlFor="tpl-booking" className="font-normal">
                    Use as the booking request form
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Offered alongside a booking so its extra questions ride with
                    the request.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Questions{" "}
                  <span className="text-muted-foreground font-normal">
                    ({fields.length})
                  </span>
                </h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() =>
                    setFields((cur) => [
                      ...cur,
                      emptyField(cur.map((f) => f.key)),
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Field
                </Button>
              </div>
              {fields.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-6 border border-dashed rounded-md">
                  No questions yet. Add the first field to start building.
                </p>
              )}
              <div className="space-y-3">
                {fields.map((f, i) => (
                  <FieldEditor
                    key={f.key}
                    field={f}
                    index={i}
                    count={fields.length}
                    previousFields={fields.slice(0, i)}
                    error={
                      builderAttempted && Object.hasOwn(definitionErrors, f.key)
                        ? definitionErrors[f.key]
                        : undefined
                    }
                    onChange={(next) =>
                      setFields((cur) =>
                        cur.map((x, j) => (j === i ? next : x)),
                      )
                    }
                    onMove={(dir) =>
                      setFields((cur) => {
                        const next = [...cur];
                        const target = i + dir;
                        if (target < 0 || target >= next.length) return cur;
                        [next[i], next[target]] = [next[target]!, next[i]!];
                        return next;
                      })
                    }
                    onRemove={() =>
                      setFields((cur) => cur.filter((_, j) => j !== i))
                    }
                  />
                ))}
              </div>
            </div>

            {fields.some((f) => f.label.trim()) && (
              <div className="border-t pt-4 space-y-3">
                <h3 className="text-sm font-semibold">Live preview</h3>
                <p className="text-xs text-muted-foreground">
                  Try answers to check validation and conditional questions.
                  Preview answers are never saved.
                </p>
                <div
                  role="region"
                  aria-label="Live form preview"
                  className="rounded-md border border-border bg-muted/30 p-4"
                >
                  <FormRenderer
                    fields={fields.filter((f) => f.label.trim())}
                    values={previewValues}
                    onChange={(key, value) =>
                      setPreviewValues((cur) => ({ ...cur, [key]: value }))
                    }
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBuilderOpen(false)}>
              Cancel
            </Button>
            {templateStatus === "Archived" && (
              <Button
                variant="outline"
                disabled={!canWrite || saveTemplate.isPending}
                onClick={() => saveBuilder("Archived")}
              >
                Save archived
              </Button>
            )}
            <Button
              variant="outline"
              disabled={!canWrite || saveTemplate.isPending}
              onClick={() => saveBuilder("Draft")}
            >
              Save as Draft
            </Button>
            <Button
              disabled={!canWrite || saveTemplate.isPending}
              onClick={() => saveBuilder("Published")}
            >
              {saveTemplate.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}{" "}
              Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fill in ---------------------------------------------------------- */}
      <Dialog open={!!filling} onOpenChange={(o) => !o && setFilling(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{filling?.name}</DialogTitle>
          </DialogHeader>
          {filling?.description && (
            <p className="text-sm text-muted-foreground">
              {filling.description}
            </p>
          )}
          <div className="py-2 space-y-4">
            <FormRenderer
              fields={filling?.fields ?? []}
              values={fillValues}
              onChange={(key, value) =>
                setFillValues((cur) => ({ ...cur, [key]: value }))
              }
            />
            <div className="space-y-1.5 border-t pt-4">
              <Label htmlFor="fill-remark">Remark</Label>
              <Textarea
                id="fill-remark"
                rows={2}
                value={fillRemark}
                onChange={(e) => setFillRemark(e.target.value)}
              />
            </div>
            {Object.keys(fillErrors).length > 0 && (
              <p className="text-xs text-destructive">
                {Object.entries(fillErrors)
                  .map(
                    ([key, error]) =>
                      `${filling?.fields.find((f) => f.key === key)?.label}: ${error}`,
                  )
                  .join(" ")}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFilling(null)}>
              Cancel
            </Button>
            <Button
              disabled={
                !canWrite ||
                Object.keys(fillErrors).length > 0 ||
                submitForm.isPending
              }
              onClick={() => submitForm.mutate()}
            >
              Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Submissions ------------------------------------------------------ */}
      <Dialog
        open={!!viewingSubmissions}
        onOpenChange={(o) => !o && setViewingSubmissions(null)}
      >
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Submissions — {viewingSubmissions?.name}</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            {user?.role !== "super_admin" && <p className="text-xs text-muted-foreground">Only your submissions are shown.</p>}
            {submissionsLoading && (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin" /> Loading
                submissions…
              </p>
            )}
            {submissionsError && (
              <p role="alert" className="text-sm text-destructive">
                Could not load submissions. Close and reopen to retry.
              </p>
            )}
            {!submissionsLoading &&
              !submissionsError &&
              (submissions ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-8">
                  {user?.role === "super_admin" ? "Nobody has filled this form in yet." : "You have not submitted this form yet."}
                </p>
              )}
            {(submissions ?? []).map((s) => {
              // The questions as they stood when this was filled in, so an
              // edited template never relabels an old answer.
              const shape = visibleFormFields(
                s.fieldSnapshot ?? viewingSubmissions?.fields ?? [],
                s.values,
              );
              return (
                <div
                  key={s.id}
                  className="rounded-md border border-border p-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {s.submittedBy || "Unknown"} ·{" "}
                      {new Date(s.createdAt).toLocaleString("en-GB")}
                    </span>
                    {canDelete && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 hover:text-destructive"
                        onClick={() => removeSubmission.mutate(s.id)}
                        title="Delete submission"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                    {shape.map((f) => {
                      const v = s.values[f.key];
                      return (
                        <div key={f.key}>
                          <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            {f.label}
                          </dt>
                          <dd className="leading-tight">
                            {f.type === "checkbox"
                              ? v === true
                                ? "Yes"
                                : "No"
                              : v === undefined ||
                                  v === null ||
                                  String(v).trim() === ""
                                ? "—"
                                : Array.isArray(v)
                                  ? v.join(", ")
                                  : String(v)}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  {s.remark && (
                    <p className="text-xs text-muted-foreground border-t pt-2">
                      <span className="font-medium">Remark:</span> {s.remark}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{pendingDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.submissionCount
                ? `This will also delete all ${pendingDelete.submissionCount} submission(s) made against it. Archiving the template keeps them.`
                : "This cannot be undone. Archiving the template keeps it out of the way instead."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                pendingDelete && removeTemplate.mutate(pendingDelete)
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
