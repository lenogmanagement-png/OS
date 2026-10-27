import { FACILITY_REQUEST_STATUSES } from "../../../../lib/db/src/facility-workflow-rules";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardList,
  Plus,
  Search,
  Loader2,
  Inbox,
  Eye,
  ArrowUpDown,
  Truck,
  Package,
  ShoppingBag,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { FacilityNavigation } from "@/components/facility-navigation";
import { FacilityFormRenderer } from "@/components/facility-form-renderer";
import { useCanWrite } from "@/components/module-scope";
import { useAuth } from "@/components/auth-provider";
import { useToast } from "@/hooks/use-toast";
import {
  validateFormValues,
  visibleFormFields,
  visibleFormValues,
} from "../../../../lib/db/src/facility-form-rules";
import {
  BOOKING_STATUSES,
  FORM_CATEGORIES,
  FORM_CATEGORY_LABELS,
  listMyFacilityForms,
  listMyFacilityRequests,
  getMyFacilityRequest,
  submitMyFacilityRequest,
  commentOnMyFacilityRequest,
  type AvailableFacilityForm,
  type MyFacilityRequest,
} from "@/lib/facility-api";

const labels = { ...FORM_CATEGORY_LABELS, office: "Office Procurement" };
const categoryIcons = {
  transport: Truck,
  logistics: Package,
  office: ShoppingBag,
  facility_booking: CalendarDays,
};
const timestamp = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const statusStyle: Record<string, string> = {
  Pending: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  Approved: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  Completed:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  Rejected: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};
function Status({ status }: { status: MyFacilityRequest["status"] }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${status ? (statusStyle[status] ?? "bg-muted text-muted-foreground") : "bg-muted text-muted-foreground"}`}
    >
      {status ?? "Not tracked"}
    </span>
  );
}
function answer(value: unknown) {
  return value === true
    ? "Yes"
    : value === false
      ? "No"
      : value === undefined || value === null || value === ""
        ? "—"
        : Array.isArray(value)
          ? value.join(", ")
          : String(value);
}
export default function FacilityMyRequests() {
  const { user } = useAuth();
  const canWrite = useCanWrite();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("createdAt");
  const [direction, setDirection] = useState("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [formSearch, setFormSearch] = useState("");
  const [selected, setSelected] = useState<AvailableFacilityForm | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [remark, setRemark] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [workflowComment, setWorkflowComment] = useState("");
  const addWorkflowComment = useMutation({
    mutationFn: () => commentOnMyFacilityRequest(selectedId!, workflowComment.trim()),
    onSuccess: () => { setWorkflowComment(""); queryClient.invalidateQueries({queryKey:["facility-my-request", user?.id, selectedId]}); },
    onError: (err: Error) => toast({title:"Could not add comment",description:err.message,variant:"destructive"}),
  });
  const submitting = useRef(false);
  useEffect(() => {
    const term = search.trim();
    // Initial loading and whitespace-only edits must preserve the selected page.
    if (term === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(term);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);
  const filters = {
    page,
    pageSize,
    search: debouncedSearch,
    category,
    status,
    sort,
    direction,
  };
  const directory = useQuery({
    queryKey: ["facility-my-requests", user?.id, filters],
    queryFn: ({ signal }) => listMyFacilityRequests(filters, signal),
    enabled: !!user,
  });
  const forms = useQuery({
    queryKey: ["facility-my-request-forms", user?.id],
    queryFn: listMyFacilityForms,
    enabled: chooserOpen,
  });
  const details = useQuery({
    queryKey: ["facility-my-request", user?.id, selectedId],
    queryFn: () => getMyFacilityRequest(selectedId!),
    enabled: selectedId !== null,
  });
  const fieldErrors = validateFormValues(selected?.fields ?? [], values);
  const submit = useMutation({
    retry: false,
    mutationFn: submitMyFacilityRequest,
    onSuccess: (result) => {
      setSelected(null);
      setSelectedId(result.submission.id);
      resetFilters();
      setSort("createdAt");
      setDirection("desc");
      queryClient.invalidateQueries({
        queryKey: ["facility-my-requests", user?.id],
      });
      queryClient.invalidateQueries({ queryKey: ["facility-form-templates"] });
      queryClient.invalidateQueries({
        queryKey: ["facility-form-submissions"],
      });
      toast({
        title: result.duplicate
          ? "Request already recorded"
          : "Request submitted",
        description: result.submission.reference,
      });
    },
    onError: (error) =>
      setSubmissionError(
        error instanceof Error
          ? error.message
          : "Could not submit your request. Check your history before retrying.",
      ),
    onSettled: () => {
      submitting.current = false;
    },
  });
  function startForm(form: AvailableFacilityForm) {
    if (!canWrite) return;
    setValues(
      Object.fromEntries(
        form.fields
          .filter((f) => f.type === "checkbox")
          .map((f) => [f.key, false]),
      ),
    );
    setSelected(form);
    setChooserOpen(false);
    setRemark("");
    setAttempted(false);
    setSubmissionError("");
  }
  function send() {
    setAttempted(true);
    if (
      !canWrite ||
      !selected ||
      submitting.current ||
      Object.keys(fieldErrors).length
    )
      return;
    submitting.current = true;
    setSubmissionError("");
    submit.mutate({
      templateId: selected.id,
      templateUpdatedAt: selected.updatedAt,
      values: visibleFormValues(selected.fields, values),
      remark: remark.trim() || null,
    });
  }
  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setCategory("");
    setStatus("");
    setPage(1);
  }
  const summary = directory.data?.summary;
  const sorting = (column: string) => {
    setSort(column);
    setDirection(sort === column && direction === "asc" ? "desc" : "asc");
    setPage(1);
  };
  const totalPages = Math.max(
    1,
    Math.ceil((directory.data?.total ?? 0) / pageSize),
  );
  const fields = details.data
    ? visibleFormFields(
        details.data.fieldSnapshot ?? details.data.currentFields,
        details.data.values,
      )
    : [];
  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
      <FacilityNavigation />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Facility Management
          </p>
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-3xl">
            <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <ClipboardList className="h-6 w-6" />
            </span>
            My Requests
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Submit a digital form and review your own request history.
          </p>
        </div>
        <Button
          disabled={!canWrite}
          onClick={() => {
            setChooserOpen(true);
            setFormSearch("");
          }}
          className="gap-2 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" /> New Request
        </Button>
      </header>
      <section
        aria-label="Request statistics"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {[
          {
            label: "Total Requests",
            value: summary?.total,
            filter: "",
            hint: "All your submitted forms",
          },
          {
            label: "Pending Requests",
            value: summary?.pending,
            filter: directory.data?.lifecycleEnabled ? "pending" : "Pending",
            hint: "Submitted, under review, or awaiting approval",
          },
          {
            label: "In Progress",
            value: summary?.inProgress,
            filter: directory.data?.lifecycleEnabled ? "In Progress" : null,
            hint: "Requests currently being processed",
          },
          {
            label: "Completed",
            value: summary?.completed,
            filter: "Completed",
            hint: "Requests with completion recorded",
          },
          ...(directory.data?.lifecycleEnabled ? [
            {label:"Closed",value:summary?.closed,filter:"Closed",hint:"Completed requests verified and closed"},
            {label:"Rejected",value:summary?.rejected,filter:"Rejected",hint:"Requests rejected with a recorded decision"},
          ] : []),
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            disabled={card.filter === null || !summary}
            aria-pressed={
              card.filter !== null ? status === card.filter : undefined
            }
            onClick={() => {
              setStatus(card.filter ?? "");
              setPage(1);
            }}
            className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 ${card.filter !== null && status === card.filter ? "border-primary" : "border-border"}`}
            title={card.hint}
          >
            <p className="text-xs font-medium text-muted-foreground">
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {directory.isError || directory.isPending
                ? "—"
                : (card.value ?? "—")}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {card.label === "In Progress" && !directory.data?.lifecycleEnabled
                ? "Not available yet"
                : card.filter
                  ? (directory.data?.lifecycleEnabled ? "Request workflow status" : "Linked booking status")
                  : "Your submission history"}
            </p>
          </button>
        ))}
      </section>
      <p className="rounded-lg border bg-muted/30 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        {directory.data?.lifecycleEnabled
          ? "Track the current request workflow and its history. Historical submissions retain their original records. Submitting a form does not reserve a resource."
          : "Processing status is available for requests linked to a booking. Other submissions are recorded without a processing status. Submitting a form here does not reserve a resource."}
      </p>
      <section
        className="overflow-hidden rounded-xl border bg-card shadow-sm"
        aria-label="My request directory"
      >
        <div className="border-b p-4">
          <h2 className="font-semibold">Request directory</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Your submissions, including forms previously submitted through
            E-Form Templates.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 border-b p-4">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search my requests"
              placeholder="Search reference or form name"
              maxLength={200}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <select
            aria-label="Request category"
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All categories</option>
            {FORM_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {labels[c]}
              </option>
            ))}
          </select>
          <select
            aria-label="Request status"
            className="h-9 rounded-md border bg-background px-3 text-sm"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="untracked">Not tracked</option>
            {(directory.data?.lifecycleEnabled ? [...new Set([...FACILITY_REQUEST_STATUSES, ...BOOKING_STATUSES])] : BOOKING_STATUSES).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {(search || category || status) && (
            <Button variant="outline" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b bg-muted/40">
              <tr>
                {[
                  ["id", "Request ID"],
                  ["formName", "Form Name"],
                  ["category", "Category"],
                  ["createdAt", "Submitted Date"],
                  ["status", "Status"],
                ].map(([column, label]) => (
                  <th
                    key={column}
                    aria-sort={
                      sort === column
                        ? direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-3 text-left font-medium text-muted-foreground"
                  >
                    <button
                      className="inline-flex items-center gap-1"
                      onClick={() => sorting(column)}
                    >
                      {label}
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                ))}
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {directory.isPending ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <span
                      role="status"
                      className="inline-flex items-center gap-2 text-muted-foreground"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading requests…
                    </span>
                  </td>
                </tr>
              ) : directory.isError ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <p role="alert" className="text-destructive">
                      Unable to load your requests.
                    </p>
                    <Button
                      variant="outline"
                      className="mt-3"
                      onClick={() => directory.refetch()}
                    >
                      Retry
                    </Button>
                  </td>
                </tr>
              ) : directory.data?.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center">
                    <Inbox className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                    <p className="font-medium">
                      {search || category || status
                        ? "No matching requests"
                        : "No requests yet"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {search || category || status
                        ? "Try another search or clear your filters."
                        : "Choose a published form to submit your first request."}
                    </p>
                  </td>
                </tr>
              ) : (
                directory.data?.items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-4 font-medium text-primary">
                      {row.reference}
                    </td>
                    <td className="px-4 py-4">{row.formName}</td>
                    <td className="px-4 py-4 text-xs">
                      {labels[row.category]}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs">
                      {timestamp(row.createdAt)}
                    </td>
                    <td className="px-4 py-4">
                      <Status status={row.status} />
                    </td>
                    <td className="px-4 py-4">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="gap-1"
                        onClick={() => setSelectedId(row.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View Details
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
          <span>
            {directory.data && !directory.isError
              ? `${directory.data.total} request(s) · Page ${page} of ${totalPages}`
              : "—"}
          </span>
          <div className="flex items-center gap-2">
            <label>
              Rows{" "}
              <select
                aria-label="Requests per page"
                className="ml-1 rounded border bg-background p-1"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[10, 25, 50].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <Button
              aria-label="Previous request page"
              size="icon"
              variant="outline"
              disabled={page <= 1 || directory.isFetching}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              aria-label="Next request page"
              size="icon"
              variant="outline"
              disabled={
                page >= totalPages || directory.isFetching || directory.isError
              }
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </footer>
      </section>
      <Dialog open={chooserOpen} onOpenChange={setChooserOpen}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose a published form</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Find an available form"
            placeholder="Search forms or categories"
            value={formSearch}
            onChange={(e) => setFormSearch(e.target.value)}
          />
          {forms.isPending ? (
            <p role="status" className="flex items-center gap-2 py-8">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading forms…
            </p>
          ) : forms.isError ? (
            <div>
              <p role="alert">Unable to load available forms.</p>
              <Button variant="outline" onClick={() => forms.refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {forms.data
                ?.filter((f) =>
                  `${f.name} ${labels[f.category]} ${f.description ?? ""}`
                    .toLowerCase()
                    .includes(formSearch.toLowerCase()),
                )
                .map((form) => {
                  const Icon = categoryIcons[form.category];
                  return (
                    <button
                      key={form.id}
                      disabled={!canWrite}
                      onClick={() => startForm(form)}
                      className="rounded-xl border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5"
                    >
                      <Icon className="mb-3 h-5 w-5 text-primary" />
                      <p className="font-semibold">{form.name}</p>
                      <p className="mt-1 text-xs text-primary">
                        {labels[form.category]}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {form.description}
                      </p>
                    </button>
                  );
                })}
              {!forms.data?.some((f) =>
                `${f.name} ${labels[f.category]} ${f.description ?? ""}`
                  .toLowerCase()
                  .includes(formSearch.toLowerCase()),
              ) && (
                <p className="col-span-full py-8 text-center text-sm text-muted-foreground">
                  No published forms match your search.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !submit.isPending) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selected?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {selected?.description}
          </p>
          <FacilityFormRenderer
            key={selected?.id}
            fields={selected?.fields ?? []}
            values={values}
            onChange={(key, value) =>
              setValues((v) => ({ ...v, [key]: value }))
            }
            disabled={submit.isPending}
            showErrors={attempted}
          />
          <div className="space-y-2">
            <Label htmlFor="request-remark">Remark (optional)</Label>
            <Textarea
              id="request-remark"
              disabled={submit.isPending}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
            />
          </div>
          {attempted && Object.keys(fieldErrors).length > 0 && (
            <p role="alert" className="text-sm text-destructive">
              Correct the highlighted answers before submitting.
            </p>
          )}
          {submissionError && (
            <p role="alert" className="text-sm text-destructive">
              {submissionError}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={submit.isPending}
              onClick={() => setSelected(null)}
            >
              Cancel
            </Button>
            <Button disabled={!canWrite || submit.isPending} onClick={send}>
              {submit.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Submit Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={selectedId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Request details
              {details.data ? ` · ${details.data.reference}` : ""}
            </DialogTitle>
          </DialogHeader>
          {details.isPending ? (
            <p role="status">Loading request…</p>
          ) : details.isError ? (
            <div>
              <p role="alert">
                This request is unavailable or you do not have access.
              </p>
              <Button variant="outline" onClick={() => details.refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            details.data && (
              <div className="space-y-5">
                <div>
                  <h3 className="font-semibold">{details.data.formName}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {labels[details.data.category]} ·{" "}
                    {timestamp(details.data.createdAt)}
                  </p>
                  {details.data.workflow && <p className="mt-2 font-medium">Request: {details.data.workflow.status}</p>}
                  <div className="mt-3">
                    <Status status={details.data.status} />
                  </div>
                </div>
                {!details.data.fieldSnapshot && (
                  <p className="text-xs text-muted-foreground">
                    Questions are shown from the current template for this older
                    request.
                  </p>
                )}
                <dl className="space-y-4">
                  {fields.map((f) => (
                    <div key={f.key} className="rounded-lg border p-3">
                      <dt className="text-xs font-medium text-muted-foreground">
                        {f.label}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap break-words text-sm">
                        {answer(
                          Object.hasOwn(details.data!.values, f.key)
                            ? details.data!.values[f.key]
                            : undefined,
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
                {details.data.workflow && <section aria-label="My request activity" className="space-y-3 border-t pt-4">
                  <h3 className="font-semibold">Request activity</h3>
                  {details.data.history?.map(event => <div key={event.id} className="rounded border p-3 text-sm"><p className="text-xs text-muted-foreground">{event.actorName} · {new Date(event.createdAt).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap break-words">{event.remarks}</p></div>)}
                  {canWrite && !["Closed","Rejected"].includes(details.data.workflow.status) && <div className="space-y-2"><Label htmlFor="workflow-comment">Add a clarification</Label><Textarea id="workflow-comment" maxLength={5000} value={workflowComment} onChange={e=>setWorkflowComment(e.target.value)} /><Button disabled={!workflowComment.trim()||addWorkflowComment.isPending} onClick={()=>addWorkflowComment.mutate()}>Add clarification</Button></div>}
                </section>}
                {details.data.remark && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">
                      Remark
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                      {details.data.remark}
                    </p>
                  </div>
                )}
              </div>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
