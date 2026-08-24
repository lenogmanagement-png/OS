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

function Pill({ className, children }: { className: string; children: string }) {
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
      className={`group flex items-center gap-2 rounded-md border bg-card pl-0 pr-3 py-1.5 min-w-[150px] text-left transition-colors ${
        onClick ? "hover:bg-muted/40" : "cursor-default"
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
});

/** One row of the field builder. */
function FieldEditor({
  field,
  index,
  count,
  otherKeys,
  onChange,
  onMove,
  onRemove,
}: {
  field: FormFieldDef;
  index: number;
  count: number;
  otherKeys: string[];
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
                  // The key follows the label only while the field is still
                  // being named. Once it has one, it is frozen — submissions
                  // store their answers under it.
                  key: field.label.trim()
                    ? field.key
                    : fieldKeyFor(label || "field", otherKeys),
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
                  options: v === "select" ? (field.options ?? [""]) : undefined,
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

      {field.type === "select" && (
        <div className="space-y-1.5 pl-6">
          <Label className="text-xs">Options (one per line)</Label>
          <Textarea
            rows={3}
            value={(field.options ?? []).join("\n")}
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

/** Draws a template's fields as the form people actually fill in. */
function FormRenderer({
  fields,
  values,
  onChange,
  disabled = false,
}: {
  fields: FormFieldDef[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  disabled?: boolean;
}) {
  if (fields.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4 text-center">
        This form has no questions yet.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {fields.map((f) => {
        const value = values[f.key];
        const common = {
          id: f.key,
          disabled,
          placeholder: f.placeholder,
        };
        return (
          <div key={f.key} className="space-y-1.5">
            <Label htmlFor={f.key}>
              {f.label || <span className="italic">Untitled</span>}
              {f.required && <span className="text-destructive"> *</span>}
            </Label>
            {f.type === "textarea" ? (
              <Textarea
                {...common}
                rows={3}
                value={(value as string) ?? ""}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            ) : f.type === "select" ? (
              <Select
                value={(value as string) ?? ""}
                disabled={disabled}
                onValueChange={(v) => onChange(f.key, v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={f.placeholder || "Select…"} />
                </SelectTrigger>
                <SelectContent>
                  {(f.options ?? []).map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : f.type === "checkbox" ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={f.key}
                  disabled={disabled}
                  checked={value === true}
                  onCheckedChange={(v) => onChange(f.key, v === true)}
                />
                <Label htmlFor={f.key} className="text-sm font-normal">
                  {f.placeholder || "Yes"}
                </Label>
              </div>
            ) : (
              <Input
                {...common}
                type={
                  f.type === "number"
                    ? "number"
                    : f.type === "date"
                      ? "date"
                      : f.type === "time"
                        ? "time"
                        : f.type === "email"
                          ? "email"
                          : f.type === "phone"
                            ? "tel"
                            : "text"
                }
                value={(value as string) ?? ""}
                onChange={(e) => onChange(f.key, e.target.value)}
              />
            )}
            {f.helpText && (
              <p className="text-xs text-muted-foreground">{f.helpText}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Page ──────────────────────────────────────────────────────────── */

export default function FacilityEformsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();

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

  const { data: templates, isLoading } = useQuery({
    queryKey: ["facility-form-templates"],
    queryFn: listFormTemplates,
  });
  const all = useMemo(() => templates ?? [], [templates]);

  const { data: submissions } = useQuery({
    queryKey: ["facility-form-submissions", viewingSubmissions?.id],
    queryFn: () => listFormSubmissions(viewingSubmissions!.id),
    enabled: !!viewingSubmissions,
  });

  const canDelete = user?.role === "super_admin";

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

  const templatePayload = () => ({
    name: name.trim(),
    category,
    description: description.trim() || null,
    status: templateStatus,
    // A field never made it past being named — dropped rather than saved as
    // an unlabelled question nobody can answer.
    fields: fields.filter((f) => f.label.trim()),
    isBookingForm,
  });

  const saveTemplate = useMutation({
    mutationFn: () =>
      editing
        ? updateFormTemplate(editing.id, templatePayload())
        : createFormTemplate(templatePayload()),
    onSuccess: () => {
      invalidate();
      setBuilderOpen(false);
      toast({ title: editing ? "Template updated" : "Template created" });
    },
    onError: (err: unknown) => failed(err, "Failed to save template"),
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

  function openNew() {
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
        FORM_CATEGORIES.map((c) => [c, all.filter((t) => t.category === c).length]),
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
          FORM_CATEGORY_LABELS[t.category],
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

  const fillMissing = (filling?.fields ?? []).filter((f) => {
    if (!f.required) return false;
    const v = fillValues[f.key];
    if (f.type === "checkbox") return v === undefined || v === null;
    return v === undefined || v === null || String(v).trim() === "";
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <FileStack className="h-5 w-5" /> E-Form Templates
          </h1>
          <p className="text-muted-foreground">
            Build the transport, logistics, office and facility-booking forms,
            then fill them in digitally — no paper, no separate form tool.
          </p>
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> New Template
        </Button>
      </div>

      <div className="border rounded-lg bg-card">
        <div className="px-3 py-2 border-b flex flex-wrap items-stretch gap-2">
          <SummaryCard
            label="Templates"
            hint="Every e-form template built"
            value={summary.total}
            accent="bg-slate-400"
            tone="text-foreground"
            active={false}
          />
          <SummaryCard
            label="Published"
            hint="Live and accepting submissions"
            value={summary.published}
            accent="bg-emerald-500"
            tone="text-emerald-700 dark:text-emerald-300"
            active={false}
          />
          <SummaryCard
            label="Draft"
            hint="Still being built — cannot be filled in yet"
            value={summary.draft}
            accent="bg-slate-300"
            tone="text-muted-foreground"
            active={false}
          />
          <SummaryCard
            label="Submissions"
            hint="Forms filled in across every template"
            value={summary.submissions}
            accent="bg-indigo-400"
            tone="text-indigo-700 dark:text-indigo-300"
            active={false}
          />
          {FORM_CATEGORIES.map((c) => (
            <SummaryCard
              key={c}
              label={FORM_CATEGORY_LABELS[c]}
              hint={`Templates in the ${FORM_CATEGORY_LABELS[c]} category`}
              value={summary.byCategory[c]}
              accent={
                c === "transport"
                  ? "bg-sky-400"
                  : c === "logistics"
                    ? "bg-amber-400"
                    : c === "office"
                      ? "bg-violet-400"
                      : "bg-emerald-400"
              }
              tone="text-foreground"
              active={cardFilter === c}
              onClick={() => setCardFilter((cur) => (cur === c ? null : c))}
            />
          ))}
        </div>

        <div className="px-3 py-2 border-b flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates and questions..."
              className="pl-7 h-7 text-xs"
            />
          </div>
          <MultiSelectFilter
            label="Category"
            className="h-7 text-xs w-[190px]"
            selected={categoryFilter}
            onChange={setCategoryFilter}
            options={FORM_CATEGORIES.map((c) => ({
              value: c,
              label: FORM_CATEGORY_LABELS[c],
            }))}
          />
          <MultiSelectFilter
            label="Status"
            className="h-7 text-xs w-[170px]"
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

        <div className="overflow-auto max-h-[calc(100vh-24rem)]">
          <table className="w-full text-[11px] border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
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
                  <td colSpan={10} className="text-center text-muted-foreground py-8 border-r-0">
                    Loading…
                  </td>
                </tr>
              )}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="text-center text-muted-foreground py-8 border-r-0">
                    {filtersActive
                      ? "No templates match these filters."
                      : "No e-form templates built yet."}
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
                    className={`px-2 py-1.5 text-center text-muted-foreground sticky left-0 z-10 ${
                      t.status === "Archived"
                        ? "bg-muted/40"
                        : i % 2
                          ? "bg-muted/20"
                          : "bg-card"
                    }`}
                  >
                    {i + 1}
                  </td>
                  <td className="px-2 py-1.5 font-medium">
                    {t.name}
                    {t.isBookingForm && (
                      <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                        Booking
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <Pill className={CATEGORY_STYLES[t.category]}>
                      {FORM_CATEGORY_LABELS[t.category]}
                    </Pill>
                  </td>
                  <td className="px-2 py-1.5">
                    {t.description ? (
                      <span className="block whitespace-normal leading-tight max-w-[360px]">
                        {t.description}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center tabular-nums">
                    {(t.fields ?? []).length}
                  </td>
                  <td className="px-2 py-1.5">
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
                  <td className="px-2 py-1.5 text-center">
                    <Pill className={STATUS_STYLES[t.status]}>{t.status}</Pill>
                  </td>
                  <td className="px-2 py-1.5 text-center tabular-nums">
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
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {t.createdBy || (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center border-r-0">
                    <div className="flex items-center justify-center gap-0.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        disabled={t.status !== "Published"}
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
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5 col-span-2">
                <Label htmlFor="tpl-name">Template Name</Label>
                <Input
                  id="tpl-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Transport Request Form"
                />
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
                        {FORM_CATEGORY_LABELS[c]}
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

            <div className="grid grid-cols-2 gap-4 items-start">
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
                    otherKeys={fields.filter((_, j) => j !== i).map((x) => x.key)}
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
                <h3 className="text-sm font-semibold">Preview</h3>
                <div className="rounded-md border border-border bg-muted/30 p-4">
                  <FormRenderer
                    fields={fields.filter((f) => f.label.trim())}
                    values={{}}
                    onChange={() => {}}
                    disabled
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBuilderOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!name.trim() || saveTemplate.isPending}
              onClick={() => saveTemplate.mutate()}
            >
              {editing ? "Save changes" : "Create template"}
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
            {fillMissing.length > 0 && (
              <p className="text-xs text-destructive">
                Still required: {fillMissing.map((f) => f.label).join(", ")}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFilling(null)}>
              Cancel
            </Button>
            <Button
              disabled={fillMissing.length > 0 || submitForm.isPending}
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
            <DialogTitle>
              Submissions — {viewingSubmissions?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            {(submissions ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-8">
                Nobody has filled this form in yet.
              </p>
            )}
            {(submissions ?? []).map((s) => {
              // The questions as they stood when this was filled in, so an
              // edited template never relabels an old answer.
              const shape =
                s.fieldSnapshot ?? viewingSubmissions?.fields ?? [];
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
            <AlertDialogTitle>
              Delete "{pendingDelete?.name}"?
            </AlertDialogTitle>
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
