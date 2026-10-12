import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ClipboardList,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ValueListFilter } from "@/components/value-list-filter";
import { DateTreeFilter } from "@/components/date-tree-filter";
import { useCanWrite } from "@/components/module-scope";
import { useToast } from "@/hooks/use-toast";
import {
  ALIGNMENT_STATUSES,
  createAlignmentItem,
  listAlignmentItems,
  isAlignmentItemClosed,
  updateAlignmentItem,
  type AlignmentItem,
  type AlignmentItemInput,
  type AlignmentStatus,
} from "@/lib/alignment-meeting-api";

const QUERY_KEY = ["contract-alignment-items"];
const emptyForm = (): AlignmentItemInput => ({
  actionItem: "",
  description: "",
  status: "Open",
  dueDate: "",
  assignedPersonnel: "",
});
const formatDate = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const statusStyle: Record<AlignmentStatus, string> = {
  Open: "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200",
  "On Hold":
    "bg-violet-100 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200",
  Closed:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200",
  Cancelled: "bg-muted text-muted-foreground",
};

export default function ContractAlignmentMeeting() {
  const canWrite = useCanWrite();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: listAlignmentItems });
  const [tab, setTab] = useState("open");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Set<string> | null>(null);
  const [personnelFilter, setPersonnelFilter] = useState<Set<string> | null>(
    null,
  );
  const [dateFilter, setDateFilter] = useState<Set<string> | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AlignmentItem | null>(null);
  const [form, setForm] = useState<AlignmentItemInput>(emptyForm);
  const [formError, setFormError] = useState("");

  const all = query.data ?? [];
  const openCount = all.filter(
    (row) => !isAlignmentItemClosed(row.status),
  ).length;
  const closedCount = all.length - openCount;
  const tabRows = useMemo(
    () =>
      (query.data ?? []).filter((row) =>
        tab === "closed"
          ? isAlignmentItemClosed(row.status)
          : !isAlignmentItemClosed(row.status),
      ),
    [query.data, tab],
  );
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return tabRows.filter(
      (row) =>
        (!statusFilter || statusFilter.has(row.status)) &&
        (!personnelFilter || personnelFilter.has(row.assignedPersonnel)) &&
        (!dateFilter || dateFilter.has(row.dueDate)) &&
        (!needle ||
          [
            row.actionItem,
            row.description,
            row.status,
            row.dueDate,
            formatDate(row.dueDate),
            row.assignedPersonnel,
          ].some((value) => value.toLowerCase().includes(needle))),
    );
  }, [tabRows, search, statusFilter, personnelFilter, dateFilter]);
  const filtersActive =
    !!search ||
    statusFilter !== null ||
    personnelFilter !== null ||
    dateFilter !== null;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
  });

  function cacheSaved(saved: AlignmentItem) {
    queryClient.setQueryData<AlignmentItem[]>(QUERY_KEY, (current) =>
      current?.some((row) => row.id === saved.id)
        ? current.map((row) => (row.id === saved.id ? saved : row))
        : [saved, ...(current ?? [])],
    );
    void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }

  const save = useMutation({
    mutationFn: (value: AlignmentItemInput) =>
      editing
        ? updateAlignmentItem(editing.id, {
            ...value,
            revision: editing.revision,
          })
        : createAlignmentItem(value),
    onSuccess: (saved) => {
      cacheSaved(saved);
      setDialogOpen(false);
      setStatusFilter(null);
      setTab(isAlignmentItemClosed(saved.status) ? "closed" : "open");
      toast({ title: editing ? "Action item updated" : "Action item added" });
    },
    onError: (error: Error) => {
      setFormError(error.message);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
  const changeStatus = useMutation({
    mutationFn: ({
      row,
      status,
    }: {
      row: AlignmentItem;
      status: AlignmentStatus;
    }) =>
      updateAlignmentItem(row.id, {
        status,
        revision: row.revision,
      }),
    onSuccess: (saved) => {
      cacheSaved(saved);
      setStatusFilter(null);
      setTab(isAlignmentItemClosed(saved.status) ? "closed" : "open");
      toast({
        title: `Action item marked ${saved.status.toLowerCase()}`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Could not update action item",
        description: error.message,
        variant: "destructive",
      });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  function openForm(row: AlignmentItem | null) {
    setEditing(row);
    setForm(
      row
        ? {
            actionItem: row.actionItem,
            description: row.description,
            status: row.status,
            dueDate: row.dueDate,
            assignedPersonnel: row.assignedPersonnel,
          }
        : emptyForm(),
    );
    setFormError("");
    setDialogOpen(true);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = {
      ...form,
      actionItem: form.actionItem.trim(),
      description: form.description.trim(),
      assignedPersonnel: form.assignedPersonnel.trim(),
    };
    if (
      !value.actionItem ||
      !value.description ||
      !value.dueDate ||
      !value.assignedPersonnel
    ) {
      setFormError("Please complete all required fields.");
      return;
    }
    setFormError("");
    save.mutate(value);
  }
  function clearFilters() {
    setSearch("");
    setStatusFilter(null);
    setPersonnelFilter(null);
    setDateFilter(null);
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <ClipboardList className="h-5 w-5 shrink-0" /> Alignment Meeting
            Minute
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Record and follow up action items escalated during alignment
            meetings.
          </p>
        </div>
        <Button
          onClick={() => openForm(null)}
          disabled={!canWrite}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" /> Add Action Item
        </Button>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value);
          setStatusFilter(null);
        }}
        className="border rounded-lg bg-card overflow-hidden"
      >
        <div className="px-3 py-2 border-b">
          <TabsList aria-label="Action item state">
            <TabsTrigger value="open" className="gap-2">
              Open Action Item{" "}
              <span className="text-[11px] tabular-nums">({openCount})</span>
            </TabsTrigger>
            <TabsTrigger value="closed" className="gap-2">
              Closed Action Item{" "}
              <span className="text-[11px] tabular-nums">({closedCount})</span>
            </TabsTrigger>
          </TabsList>
        </div>
        <div className="px-3 py-2 border-b flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 max-w-md min-w-[200px]">
            <Label htmlFor="alignment-search" className="sr-only">
              Search action items
            </Label>
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              id="alignment-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search action item, description, personnel..."
              className="h-8 pl-7 pr-8 text-xs"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1"
            >
              <X className="w-3 h-3" /> Clear filters
            </button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {rows.length} of {tabRows.length} action items
          </span>
        </div>
        <TabsContent value={tab} className="mt-0">
          {query.isError ? (
            <div role="alert" className="px-4 py-8 text-center space-y-3">
              <p className="text-sm text-destructive">
                Could not load action items. {query.error.message}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-290px)] min-h-[160px]">
              <table className="w-full min-w-[1000px] text-[11px] border-collapse [&_th]:border-r [&_th]:border-border/60 [&_td]:border-r [&_td]:border-border/60">
                <caption className="sr-only">
                  {tab === "closed" ? "Closed" : "Open"} alignment meeting
                  action items
                </caption>
                <thead className="sticky top-0 z-20 bg-muted shadow-[0_1px_0_0_hsl(var(--border))]">
                  <tr className="border-b border-border bg-muted [&_th]:px-2 [&_th]:py-2 [&_th]:font-semibold [&_th]:text-muted-foreground">
                    <th
                      scope="col"
                      className="text-center sticky left-0 bg-muted z-10 w-12"
                    >
                      No
                    </th>
                    <th scope="col" className="text-left w-[22%]">
                      Action Item
                    </th>
                    <th scope="col" className="text-left w-[32%]">
                      Description
                    </th>
                    <th scope="col" className="w-32">
                      <div className="flex items-center justify-center gap-1">
                        Status{" "}
                        <ValueListFilter
                          label="Status"
                          values={tabRows.map((row) => row.status)}
                          selected={statusFilter}
                          onChange={setStatusFilter}
                        />
                      </div>
                    </th>
                    <th scope="col" className="w-32">
                      <div className="flex items-center justify-center gap-1">
                        Due Date{" "}
                        <DateTreeFilter
                          label="Due Date"
                          dates={tabRows.map((row) => row.dueDate)}
                          selected={dateFilter}
                          onChange={setDateFilter}
                        />
                      </div>
                    </th>
                    <th scope="col" className="text-left w-[18%]">
                      <div className="flex items-center gap-1">
                        Assigned Personnel{" "}
                        <ValueListFilter
                          label="Assigned Personnel"
                          values={tabRows.map((row) => row.assignedPersonnel)}
                          selected={personnelFilter}
                          onChange={setPersonnelFilter}
                        />
                      </div>
                    </th>
                    <th scope="col" className="text-center w-32">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {query.isPending ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-3 py-10 text-center text-muted-foreground"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" /> Loading
                          action items...
                        </span>
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-3 py-10 text-center text-muted-foreground"
                      >
                        {filtersActive
                          ? "No action items match your search or filters."
                          : tab === "closed"
                            ? "No closed action items yet."
                            : "No open action items yet. Add an action item to record a meeting follow-up."}
                      </td>
                    </tr>
                  ) : (
                    rows.map((row, index) => {
                      const overdue =
                        !isAlignmentItemClosed(row.status) &&
                        row.dueDate < today;
                      const tint = overdue
                        ? "bg-red-50 dark:bg-red-500/10"
                        : index % 2
                          ? "bg-muted/25"
                          : "";
                      const busy =
                        changeStatus.isPending &&
                        changeStatus.variables?.row.id === row.id;
                      return (
                        <tr
                          key={row.id}
                          className={`border-b border-border/60 hover:bg-muted/20 ${tint}`}
                        >
                          <td className="text-center text-muted-foreground px-2 py-2 sticky left-0 z-10 bg-card">
                            <span
                              className={`absolute inset-0 pointer-events-none ${tint}`}
                            />
                            <span className="relative">{index + 1}</span>
                          </td>
                          <td className="px-2 py-2 align-top font-medium whitespace-pre-wrap break-words">
                            {row.actionItem}
                          </td>
                          <td className="px-2 py-2 align-top whitespace-pre-wrap break-words">
                            {row.description}
                          </td>
                          <td className="px-2 py-2 text-center align-top">
                            <select
                              aria-label={`Status for ${row.actionItem}`}
                              value={row.status}
                              disabled={!canWrite || changeStatus.isPending}
                              onChange={(event) =>
                                changeStatus.mutate({
                                  row,
                                  status: event.target.value as AlignmentStatus,
                                })
                              }
                              className={`rounded border border-transparent px-1.5 py-0.5 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60 ${statusStyle[row.status]}`}
                            >
                              {ALIGNMENT_STATUSES.map((status) => (
                                <option
                                  key={status}
                                  className="bg-background text-foreground"
                                >
                                  {status}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2 text-center align-top whitespace-nowrap">
                            <span
                              className={
                                overdue
                                  ? "text-red-700 dark:text-red-300 font-medium"
                                  : ""
                              }
                            >
                              {formatDate(row.dueDate)}
                            </span>
                            {overdue && (
                              <span className="block text-[10px] text-red-600 dark:text-red-300">
                                Overdue
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top whitespace-pre-wrap break-words">
                            {row.assignedPersonnel}
                          </td>
                          <td className="px-2 py-1 text-center align-top whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                              aria-label={`Edit ${row.actionItem}`}
                              title="Edit action item"
                              disabled={!canWrite || changeStatus.isPending}
                              onClick={() => openForm(row)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-1.5 gap-1 text-[11px]"
                              disabled={!canWrite || changeStatus.isPending}
                              onClick={() =>
                                changeStatus.mutate({
                                  row,
                                  status: isAlignmentItemClosed(row.status)
                                    ? "Open"
                                    : "Closed",
                                })
                              }
                              aria-label={`${isAlignmentItemClosed(row.status) ? "Reopen" : "Close"} ${row.actionItem}`}
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : isAlignmentItemClosed(row.status) ? (
                                <RotateCcw className="h-3.5 w-3.5" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              {isAlignmentItemClosed(row.status)
                                ? "Reopen"
                                : "Close"}
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                    <td colSpan={7} className="px-3 py-2">
                      Total ({rows.length} of {tabRows.length})
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!save.isPending) setDialogOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit Action Item" : "Add Action Item"}
            </DialogTitle>
            <DialogDescription>
              Record the action, meeting details, assigned personnel, and due
              date.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <fieldset
              disabled={save.isPending || !canWrite}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="alignment-action">Action Item *</Label>
                <Input
                  id="alignment-action"
                  value={form.actionItem}
                  onChange={(event) =>
                    setForm({ ...form, actionItem: event.target.value })
                  }
                  required
                  maxLength={250}
                  placeholder="What needs to be done?"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="alignment-description">Description *</Label>
                <Textarea
                  id="alignment-description"
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                  required
                  maxLength={10000}
                  rows={4}
                  placeholder="Meeting discussion, escalation details, and expected outcome"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="alignment-status">Status *</Label>
                  <select
                    id="alignment-status"
                    value={form.status}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        status: event.target.value as AlignmentStatus,
                      })
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {ALIGNMENT_STATUSES.map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="alignment-due-date">Due Date *</Label>
                  <Input
                    id="alignment-due-date"
                    type="date"
                    value={form.dueDate}
                    onChange={(event) =>
                      setForm({ ...form, dueDate: event.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="alignment-personnel">
                  Assigned Personnel *
                </Label>
                <Input
                  id="alignment-personnel"
                  value={form.assignedPersonnel}
                  onChange={(event) =>
                    setForm({ ...form, assignedPersonnel: event.target.value })
                  }
                  required
                  maxLength={500}
                  placeholder="Name or names of responsible personnel"
                />
              </div>
            </fieldset>
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={save.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending || !canWrite}>
                {save.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                )}
                {editing ? "Save Changes" : "Add Action Item"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
