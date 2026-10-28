import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { FacilityNavigation } from "@/components/facility-navigation";
import { useAuth } from "@/components/auth-provider";
import { useCanWrite } from "@/components/module-scope";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { FACILITY_REQUEST_STATUSES } from "../../../../lib/db/src/facility-workflow-rules";
import { visibleFormFields } from "../../../../lib/db/src/facility-form-rules";
import {
  FORM_CATEGORIES,
  FORM_CATEGORY_LABELS,
  facilityManagementAccess,
  listFacilityManagedRequests,
  facilityManagedRequest,
  facilityManagementConfiguration,
  updateFacilityStaff,
  updateFacilityApprover,
  facilityApproverHistory,
  replaceFacilityApprover,
  updateFacilityFormPolicy,
  facilityRequestAction,
  type FacilityStaffMapping,
} from "@/lib/facility-api";
const selectStyle = "h-10 max-w-full rounded-md border bg-background px-3 text-sm";
const answer = (v: unknown) =>
  Array.isArray(v)
    ? v.join(", ")
    : v === true
      ? "Yes"
      : v === false
        ? "No"
        : v == null || v === ""
          ? "—"
          : String(v);
export default function FacilityRequestManagement() {
  const { user } = useAuth();
  const canWrite = useCanWrite();
  const { toast } = useToast();
  const cache = useQueryClient();
  const [deletedView, setDeletedView] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<{id:number;reference:string;formName:string;requester:string;status:string;revision:number;restore:boolean}|null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [archiveConfirmation, setArchiveConfirmation] = useState("");
  const openArchive = (target:NonNullable<typeof archiveTarget>) => {
    setArchiveReason(""); setArchiveConfirmation(""); setArchiveTarget(target);
  };
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1),
    [assigned, setAssigned] = useState(false);
  const [sort, setSort] = useState("reference"),
    [direction, setDirection] = useState("desc");
  const [templateFilter, setTemplateFilter] = useState(""),
    [requesterFilter, setRequesterFilter] = useState(""),
    [assigneeFilter, setAssigneeFilter] = useState(""),
    [submittedFrom, setSubmittedFrom] = useState(""),
    [submittedTo, setSubmittedTo] = useState("");
  const [selected, setSelected] = useState<number | null>(null),
    [remarks, setRemarks] = useState(""),
    [assignee, setAssignee] = useState(""),
    [internal, setInternal] = useState(false);
  const [configure, setConfigure] = useState(false),
    [staffId, setStaffId] = useState(""),
    [formId, setFormId] = useState(""),
    [approvalRequired, setApprovalRequired] = useState(false);
  const [staffInput, setStaffInput] = useState<
    Omit<FacilityStaffMapping, "userId">
  >({
    categories: ["transport"],
    coordinate: false,
    process: false,
    close: false,
  });
  const [approverId, setApproverId] = useState("");
  const [approverCategories, setApproverCategories] = useState<(typeof FORM_CATEGORIES)[number][]>(["transport"]);
  const [approverEnabled, setApproverEnabled] = useState(true);
  const [approverRemarks, setApproverRemarks] = useState("");
  const [replacementId,setReplacementId]=useState("");
  const [historyPage,setHistoryPage]=useState(1);

  const access = useQuery({
    queryKey: ["facility-management-access", user?.id],
    queryFn: facilityManagementAccess,
  });
  const mapping = access.data?.staff;
  const directory = useQuery({
    queryKey: [
      "facility-management-directory",
      user?.id,
      search,
      deletedView,
      category,
      status,
      page,
      assigned,
      sort,
      direction,
      templateFilter, requesterFilter, assigneeFilter, submittedFrom, submittedTo,
    ],
    queryFn: ({ signal }) =>
      listFacilityManagedRequests(
        {
          view: deletedView ? "deleted" : "active",
          search,
          category,
          status,
          page,
          pageSize: 10,
          assignedToMe: String(assigned),
          sort,
          direction,
          templateId: templateFilter, requesterId: requesterFilter,
          assigneeId: assigneeFilter, submittedFrom, submittedTo,
        },
        signal,
      ),
    enabled: !!mapping || !!access.data?.canApprove || !!access.data?.canDelete,
  });
  const details = useQuery({
    queryKey: ["facility-management-details", user?.id, selected],
    queryFn: () => facilityManagedRequest(selected!),
    enabled: selected !== null,
  });
  const config = useQuery({
    queryKey: ["facility-management-config", user?.id],
    queryFn: facilityManagementConfiguration,
    enabled: configure && !!(access.data?.canConfigure || access.data?.canManageApprovers),
  });
  const approverHistory=useQuery({
    queryKey:["facility-approver-history",user?.id,historyPage],
    queryFn:()=>facilityApproverHistory(historyPage),
    enabled:configure && !!access.data?.canManageApprovers,
  });
  const error = (err: unknown) =>
    toast({
      title: "Action could not be completed",
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });
  const refresh = () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: ["facility-management-directory"] }),
      cache.invalidateQueries({ queryKey: ["facility-management-details"] }),
      cache.invalidateQueries({ queryKey: ["facility-management-access"] }),
      cache.invalidateQueries({ queryKey: ["facility-management-config"] }),
      cache.invalidateQueries({ queryKey: ["facility-approver-history"] }),
      cache.invalidateQueries({ queryKey: ["facility-my-requests"] }),
      cache.invalidateQueries({ queryKey: ["facility-form-templates"] }),
      cache.invalidateQueries({ queryKey: ["facility-form-submissions"] }),
    ]);
  const archiveAction = useMutation({
    mutationFn: () => facilityRequestAction(archiveTarget!.id, archiveTarget!.restore ? "restore" : "soft-delete", {
      revision:archiveTarget!.revision,reason:archiveReason,confirmation:archiveConfirmation,
    }),
    onSuccess: async () => {
      const restored = archiveTarget?.restore;
      setArchiveTarget(null); setSelected(null);
      await refresh();
      toast({title:restored ? "Request restored" : "Request administratively deleted",description:"Submission and historical records are preserved."});
    }, onError:error,
  });
  const action = useMutation({
    mutationFn: ({
      action,
      body,
    }: {
      action: "assignment" | "transition" | "comments";
      body: unknown;
    }) => facilityRequestAction(selected!, action, body),
    onSuccess: async (_result, variables) => {
      const submitted = (variables.body as { remarks?: string }).remarks;
      // Preserve anything typed while the previous action was still saving.
      setRemarks((current) => (current === submitted ? "" : current));
      await refresh();
    },
    onError: error,
  });
  const assignment = useMutation({
    mutationFn: (body: {
      assigneeId: number;
      revision: number;
      remarks: string;
    }) => facilityRequestAction(selected!, "assignment", body),
    onSuccess: async (_result, body) => {
      setRemarks((current) => (current === body.remarks ? "" : current));
      await refresh();
    },
    onError: error,
  });
  const saveConfig = useMutation({
    mutationFn: (kind: "staff" | "policy" | "approver") =>
      kind === "approver" ? updateFacilityApprover(Number(approverId), {categories:approverCategories,enabled:approverEnabled,remarks:approverRemarks,expectedUpdatedAt:config.data?.approvers.find(a=>a.userId===Number(approverId))?.updatedAt??null}) : kind === "staff"
        ? updateFacilityStaff(Number(staffId), staffInput)
        : updateFacilityFormPolicy(Number(formId), approvalRequired),
    onSuccess: () => {
      refresh();
      toast({ title: "Facility configuration saved" });
    },
    onError: error,
  });
  const removeApprover=useMutation({
    mutationFn:(mapping:NonNullable<typeof config.data>["approvers"][number])=>updateFacilityApprover(mapping.userId,{categories:mapping.categories,enabled:false,remarks:approverRemarks,expectedUpdatedAt:mapping.updatedAt}),
    onSuccess:async()=>{await refresh();toast({title:"Approver removed",description:"Recorded decisions remain unchanged."});},onError:error,
  });
  const replaceApprover=useMutation({
    mutationFn:()=>{
      const source=config.data?.approvers.find(a=>a.userId===Number(approverId));
      if(!source)throw new Error("Choose an existing approver to replace.");
      return replaceFacilityApprover({fromUserId:source.userId,toUserId:Number(replacementId),categories:approverCategories,remarks:approverRemarks,expectedUpdatedAt:source.updatedAt,expectedTargetUpdatedAt:config.data?.approvers.find(a=>a.userId===Number(replacementId))?.updatedAt??null});
    },onSuccess:async()=>{await refresh();setReplacementId("");toast({title:"Approver replaced",description:"Pending requests follow the updated category assignments. Recorded decisions remain unchanged."});},onError:error,
  });
  const approverBusy=saveConfig.isPending || removeApprover.isPending || replaceApprover.isPending;
  const employeeName=(id:number)=>`${config.data?.users.find(u=>u.id===id)?.name??"Unavailable account"} (#${id})`;
  const categoryNames=(value:unknown)=>Array.isArray(value)?value.map(c=>FORM_CATEGORY_LABELS[c as keyof typeof FORM_CATEGORY_LABELS]??String(c)).join(", "):"";
  const mappingLabel=(value:unknown)=>{
    if(!value || typeof value!=="object")return "No designation";
    const m=value as {enabled?:boolean;categories?:unknown};
    return `${m.enabled?"Enabled":"Disabled"} · ${categoryNames(m.categories)}`;
  };
  const w = details.data?.workflow;
  const selectedAssignee = details.data?.assignees.find(
    (candidate) => String(candidate.id) === assignee,
  );
  const next =
    w?.status === "Submitted"
      ? "Under Review"
      : w?.status === "Under Review"
        ? w.approvalRequired
          ? "Awaiting Approval"
          : "In Progress"
        : w?.status === "Awaiting Approval"
          ? "In Progress"
        : w?.status === "In Progress"
          ? "Completed"
          : w?.status === "Completed"
            ? "Closed"
            : null;
  const mayTransition =
    !!next &&
    canWrite &&
    (w?.status === "Awaiting Approval"
      ? access.data?.approver?.categories.includes(w.category)
      : next === "Closed"
      ? mapping?.close
      : next === "Completed"
        ? mapping?.process &&
          (mapping?.coordinate || w?.assigneeId === user?.id)
        : mapping?.coordinate);
  return (
    <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
      <FacilityNavigation />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Facility Management</p>
          <h1 className="text-2xl font-semibold">Request Management</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Review employee requests, assign work, and record progress through
            closure.
          </p>
        </div>
        {access.data?.canDelete && <Button variant="outline" onClick={()=>{setDeletedView(v=>!v);setPage(1);setStatus("");}}>{deletedView ? "Active Requests" : "Deleted Requests"}</Button>}
        {access.data?.canManageApprovers && <Button variant="outline" onClick={()=>setConfigure(true)}>Manage Approvers</Button>}
        {(access.data?.canConfigure || access.data?.canManageApprovers) && (
          <Button variant="outline" onClick={() => setConfigure(true)}>
            Facility configuration
          </Button>
        )}
      </header>
      {access.isPending && <p role="status">Loading Facility access…</p>}
      {access.isError && (
        <div role="alert">
          <p>{access.error.message}</p>
          <Button variant="outline" onClick={() => access.refetch()}>
            Retry access
          </Button>
        </div>
      )}
      {access.data && (
        <p className="rounded-lg border bg-muted/30 p-4 text-sm">
          {access.data.approvalNotice}
        </p>
      )}
      {access.data && !mapping && !access.data.canApprove && !access.data.canDelete && (
        <p className="rounded-lg border p-5">
          An explicit Facility staff mapping is required to view the management
          queue. Employees can continue using{" "}
          <Link className="underline" href="/facility/my-requests">
            My Requests
          </Link>
          . Admin access allows configuration and does not grant approval
          authority.
        </p>
      )}
      {(mapping || access.data?.canApprove || access.data?.canDelete) && (
        <>
          {deletedView && <p role="status">Deleted Requests — administratively archived records. Inspect or restore them here.</p>}
          <section
            aria-label="Managed request statistics"
            className="grid grid-cols-2 gap-3 lg:grid-cols-6"
          >
            {FACILITY_REQUEST_STATUSES.map(
              (s) => (
                <button
                  key={s}
                  className="rounded-lg border bg-card p-4 text-left"
                  aria-pressed={status === s}
                  onClick={() => {
                    setStatus(status === s ? "" : s);
                    setPage(1);
                  }}
                >
                  <span className="text-xs text-muted-foreground">{s}</span>
                  <strong className="mt-2 block text-2xl">
                    {directory.isPending || directory.isError
                      ? "—"
                      : (directory.data?.summary.find((r) => r.status === s)
                          ?.count ?? 0)}
                  </strong>
                </button>
              ),
            )}
          </section>
          <section
            aria-label="Managed request directory"
            className="rounded-xl border bg-card"
          >
            <div className="flex flex-wrap gap-3 p-4">
              <Input
                aria-label="Search managed requests"
                value={search}
                placeholder="Search reference, form or requester"
                maxLength={200}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="max-w-sm"
              />
              <select
                aria-label="Managed request category"
                className={selectStyle}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All categories</option>
                {FORM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {FORM_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
              <select
                aria-label="Managed request status"
                className={selectStyle}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                {FACILITY_REQUEST_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-sm">
                <span>Template</span>
                <select aria-label="Managed request template" className={selectStyle} value={templateFilter} onChange={e=>{setTemplateFilter(e.target.value);setPage(1);}}>
                  <option value="">All templates</option>
                  {directory.data?.filterOptions?.templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span>Requester</span>
                <select aria-label="Managed request requester" className={selectStyle} value={requesterFilter} onChange={e=>{setRequesterFilter(e.target.value);setPage(1);}}>
                  <option value="">All requesters</option>
                  {directory.data?.filterOptions?.requesters.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span>Assignee</span>
                <select aria-label="Managed request assignee" className={selectStyle} value={assigneeFilter} onChange={e=>{setAssigneeFilter(e.target.value);setPage(1);}}>
                  <option value="">All assignees</option>
                  {directory.data?.filterOptions?.assignees.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">From (UTC)
                <Input aria-label="Submitted from" type="date" className="w-auto" value={submittedFrom} onChange={e=>{setSubmittedFrom(e.target.value);setPage(1);}} />
              </label>
              <label className="flex items-center gap-2 text-sm">To (UTC)
                <Input aria-label="Submitted to" type="date" className="w-auto" value={submittedTo} onChange={e=>{setSubmittedTo(e.target.value);setPage(1);}} />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={assigned}
                  onChange={(e) => {
                    setAssigned(e.target.checked);
                    setPage(1);
                  }}
                />
                Assigned to me
              </label>
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setCategory("");
                  setStatus("");
                  setAssigned(false);
                  setTemplateFilter(""); setRequesterFilter(""); setAssigneeFilter("");
                  setSubmittedFrom(""); setSubmittedTo("");
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            </div>
            {directory.isPending ? (
              <p className="p-6" role="status">
                Loading requests…
              </p>
            ) : directory.isError ? (
              <div className="p-6" role="alert">
                <p>{directory.error.message}</p>
                <Button onClick={() => directory.refetch()}>
                  Retry requests
                </Button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="border-y bg-muted/40">
                      <tr>
                        {[
                          "Reference",
                          "Form",
                          "Employee",
                          "Category",
                          "Status",
                          "Assignee",
                          "Submitted",
                          "Actions",
                        ].map((t) => (
                          <th key={t} className="p-3 text-left">
                            {["Reference", "Form", "Status"].includes(t) ? (
                              <button
                                onClick={() => {
                                  const col =
                                    t === "Reference"
                                      ? "reference"
                                      : t === "Form"
                                        ? "formName"
                                        : "status";
                                  setSort(col);
                                  setDirection(
                                    sort === col && direction === "asc"
                                      ? "desc"
                                      : "asc",
                                  );
                                  setPage(1);
                                }}
                              >
                                {t} ↕
                              </button>
                            ) : (
                              t
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {directory.data?.items.map((r) => (
                        <tr key={r.workflow.submissionId} className="border-b">
                          <td className="p-3 font-medium">{r.reference}</td>
                          <td className="p-3">{r.workflow.formName}</td>
                          <td className="p-3">{r.submittedBy ?? "Unknown"}</td>
                          <td className="p-3">
                            {FORM_CATEGORY_LABELS[r.workflow.category]}
                          </td>
                          <td className="p-3">{r.workflow.status}</td>
                          <td className="p-3">
                            {r.assigneeName ?? "Unassigned"}
                          </td>
                          <td className="p-3">
                            {new Date(r.submittedAt).toLocaleString()}
                          </td>
                          <td className="p-3">
                            <Button
                              variant="outline"
                              onClick={() => {
                                setSelected(r.workflow.submissionId);
                                setRemarks("");
                                setAssignee("");
                                setInternal(false);
                              }}
                            >
                              Review request
                            </Button>
                            {access.data?.canDelete && <Button variant={deletedView ? "outline" : "destructive"} onClick={()=>openArchive({id:r.workflow.submissionId,reference:r.reference,formName:r.workflow.formName,requester:r.submittedBy??"Unknown",status:r.workflow.status,revision:r.workflow.revision,restore:deletedView})}>{deletedView ? "Restore Request" : "Delete Request"}</Button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!directory.data?.items.length && (
                    <p className="p-8 text-center">
                      No managed requests match. Historical submissions remain
                      in My Requests.
                    </p>
                  )}
                </div>
                <footer className="flex items-center justify-between gap-3 p-4 text-sm">
                  <span>
                    {directory.data?.total} requests · Page {page} of{" "}
                    {Math.max(1, Math.ceil((directory.data?.total ?? 0) / 10))}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      aria-label="Previous managed request page"
                      variant="outline"
                      disabled={page === 1 || directory.isFetching}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      aria-label="Next managed request page"
                      variant="outline"
                      disabled={
                        page >= Math.ceil((directory.data?.total ?? 0) / 10) ||
                        directory.isFetching
                      }
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </footer>
              </>
            )}
          </section>
        </>
      )}
      <Dialog open={archiveTarget !== null} onOpenChange={open=>{if(!open && !archiveAction.isPending)setArchiveTarget(null);}}>
        <DialogContent>
          <DialogHeader><DialogTitle>{archiveTarget?.restore ? "Restore Request" : "Delete Request"}</DialogTitle></DialogHeader>
          {archiveTarget && <>
            <dl className="space-y-2 text-sm">
              <div><dt>Request reference</dt><dd>{archiveTarget.reference}</dd></div>
              <div><dt>Template</dt><dd>{archiveTarget.formName}</dd></div>
              <div><dt>Requester</dt><dd>{archiveTarget.requester}</dd></div>
              <div><dt>Status</dt><dd>{archiveTarget.status}</dd></div>
            </dl>
            <p className="text-sm">{archiveTarget.restore ? "Restore this request to operational directories and counters." : "Administratively archive this request and remove it from operational directories and counters. The original submission, answers, attachments and history are preserved. An authorized administrator can restore it."}</p>
            <label className="text-sm">{archiveTarget.restore ? "Restoration reason" : "Deletion reason"} (required)
              <Textarea aria-label={archiveTarget.restore ? "Restoration reason" : "Deletion reason"} required maxLength={5000} value={archiveReason} onChange={e=>setArchiveReason(e.target.value)} disabled={archiveAction.isPending}/>
            </label>
            <label className="text-sm">Type {archiveTarget.reference} to confirm
              <Input aria-label="Confirm request reference" value={archiveConfirmation} onChange={e=>setArchiveConfirmation(e.target.value)} disabled={archiveAction.isPending}/>
            </label>
            <div className="flex gap-3">
              <Button variant="outline" disabled={archiveAction.isPending} onClick={()=>setArchiveTarget(null)}>Cancel</Button>
              <Button variant={archiveTarget.restore ? "default" : "destructive"} disabled={archiveAction.isPending || !archiveReason.trim() || archiveConfirmation!==archiveTarget.reference} onClick={()=>archiveAction.mutate()}>{archiveAction.isPending ? "Saving…" : archiveTarget.restore ? "Confirm restore" : "Confirm delete"}</Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Manage request{details.data ? ` · ${details.data.reference}` : ""}
            </DialogTitle>
          </DialogHeader>
          {details.isPending ? (
            <p>Loading request…</p>
          ) : details.isError ? (
            <p role="alert">{details.error.message}</p>
          ) : (
            details.data &&
            w && (
              <>
                {access.data?.canDelete && <Button variant={details.data.archive ? "outline" : "destructive"} onClick={()=>openArchive({id:w.submissionId,reference:details.data!.reference,formName:w.formName,requester:details.data!.submission.submittedBy??"Unknown",status:w.status,revision:w.revision,restore:!!details.data!.archive})}>{details.data.archive ? "Restore Request" : "Delete Request"}</Button>}
                {details.data.archive && <p className="rounded border p-3">Administratively deleted by user #{details.data.archive.deletedById} on {new Date(details.data.archive.deletedAt).toLocaleString()}. Reason: {details.data.archive.reason}. Historical records are preserved.</p>}
                <p className="font-medium">
                  {w.formName} · {w.status}
                </p>
                <p className="text-sm text-muted-foreground">
                  Approval{" "}
                  {w.approvalRequired
                    ? `required${w.approvalDecision ? `; ${w.approvalDecision}` : "; awaiting an authorized decision"}`
                    : "not required"}{" "}
                  · Assignee {w.assigneeId ?? "Unassigned"}
                </p>
                <dl className="grid gap-3 sm:grid-cols-2">
                  {visibleFormFields(
                    details.data.submission.fieldSnapshot ?? [],
                    details.data.submission.values,
                  ).map((f) => (
                    <div key={f.key} className="rounded border p-3">
                      <dt className="text-xs text-muted-foreground">
                        {f.label}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap break-words">
                        {answer(details.data!.submission.values[f.key])}
                      </dd>
                    </div>
                  ))}
                </dl>
                <section
                  aria-label="Request activity"
                  className="space-y-3 border-t pt-4"
                >
                  <h2 className="font-semibold">Activity and comments</h2>
                  {details.data.history.map((e) => (
                    <div key={e.id} className="rounded border p-3 text-sm">
                      <p className="text-xs text-muted-foreground">
                        {e.actorName} · {e.type} ·{" "}
                        {new Date(e.createdAt).toLocaleString()}
                        {e.visibility === "internal" ? " · Internal" : ""}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words">
                        {e.remarks}
                      </p>
                    </div>
                  ))}
                </section>
                {!details.data.archive && !["Closed", "Rejected"].includes(w.status) && canWrite && (
                  <div className="space-y-3 border-t pt-4">
                    <label className="block text-sm">
                      Remarks or comment
                      <Textarea
                        aria-label="Management remarks"
                        value={remarks}
                        maxLength={5000}
                        onChange={(e) => setRemarks(e.target.value)}
                      />
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Status and assignment remarks are visible to the employee.
                    </p>
                    <label className="flex gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={internal}
                        onChange={(e) => setInternal(e.target.checked)}
                      />
                      Internal comment
                    </label>
                    <Button
                      disabled={action.isPending || !remarks.trim()}
                      onClick={() =>
                        action.mutate({
                          action: "comments",
                          body: {
                            remarks,
                            visibility: internal ? "internal" : "employee",
                          },
                        })
                      }
                    >
                      Add comment
                    </Button>
                    {mapping?.coordinate &&
                      !["Completed", "Closed", "Rejected"].includes(
                        w.status,
                      ) && (
                        <div className="flex flex-wrap gap-2">
                          <select
                            aria-label="Assign request to"
                            className={selectStyle}
                            value={assignee}
                            onChange={(e) => setAssignee(e.target.value)}
                          >
                            <option value="">Choose processor</option>
                            {details.data.assignees.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            disabled={
                              !selectedAssignee ||
                              !remarks.trim() ||
                              assignment.isPending
                            }
                            onClick={() =>
                              assignment.mutate({
                                assigneeId: selectedAssignee!.id,
                                revision: w.revision,
                                remarks,
                              })
                            }
                          >
                            Assign request
                          </Button>
                          <p
                            aria-live="polite"
                            className="self-center text-xs text-muted-foreground"
                          >
                            {assignment.isPending
                              ? "Saving assignment…"
                              : !selectedAssignee
                                ? details.data.assignees.length
                                  ? "Choose an authorized processor."
                                  : "No authorized processors are configured for this category."
                                : !remarks.trim()
                                  ? "Enter remarks to enable assignment."
                                  : "Ready to assign."}
                          </p>
                        </div>
                      )}
                    {mayTransition && (
                      <Button
                        disabled={
                          action.isPending ||
                          ((next === "Completed" || next === "Closed" || w.status === "Awaiting Approval") &&
                            !remarks.trim())
                        }
                        onClick={() =>
                          action.mutate({
                            action: "transition",
                            body: {
                              status: next,
                              revision: w.revision,
                              remarks,
                            },
                          })
                        }
                      >
                        {w.status === "Awaiting Approval" ? "Approve request" : `Move to ${next}`}
                      </Button>
                    )}
                    {w.status === "Awaiting Approval" && (
                      <>
                        <p className="text-sm">Pending approval. Only a designated approver for this category may decide.</p>
                        {canWrite && access.data?.approver?.categories.includes(w.category) && <Button variant="destructive" disabled={action.isPending || !remarks.trim()} onClick={() => action.mutate({action:"transition",body:{status:"Rejected",revision:w.revision,remarks}})}>Reject request</Button>}
                      </>
                    )}
                    {w.status === "In Progress" && !w.approvalRequired && (
                      <Link
                        className="block text-sm underline"
                        href={`/facility/bookings?request=${w.submissionId}`}
                      >
                        {w.primaryBookingId
                          ? "View or edit primary reservation in Booking System"
                          : "Create primary reservation in Booking System"}
                      </Link>
                    )}
                  </div>
                )}
              </>
            )
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={configure} onOpenChange={setConfigure}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Facility configuration</DialogTitle>
          </DialogHeader>
          {config.isPending ? (
            <p>Loading configuration…</p>
          ) : config.isError ? (
            <p role="alert">{config.error.message}</p>
          ) : (
            config.data && (
              <div className="space-y-6">
                <section className="space-y-3">
                  <h2 className="font-semibold">Manage Approvers</h2>
                  {!access.data?.canManageApprovers ? <p className="text-sm">Approver configuration is locked. Independently verified existing authority is required; administrator status alone does not grant it.</p> : <>
                    <p className="text-sm text-muted-foreground">Assign existing employees by category. Pending requests use current assignments; approved and rejected decisions stay unchanged. Enter change remarks before saving, removing or replacing an approver.</p>
                    <section aria-label="Existing approvers" className="space-y-2">
                      <h3 className="text-sm font-medium">Existing approver list</h3>
                      {!config.data.approvers.length && <p className="text-sm">No designated approvers.</p>}
                      {config.data.approvers.map(a=><div key={a.userId} className="rounded border p-3 text-sm space-y-2">
                        <p className="font-medium">{employeeName(a.userId)}</p>
                        <p>{mappingLabel(a)}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" disabled={approverBusy || a.userId===user?.id} onClick={()=>{setApproverId(String(a.userId));setApproverCategories(a.categories);setApproverEnabled(a.enabled);setReplacementId("");}}>Edit categories or replace</Button>
                          {a.enabled && <Button variant="destructive" disabled={approverBusy || !approverRemarks.trim() || !canWrite} onClick={()=>removeApprover.mutate(a)}>Remove Approver</Button>}
                        </div>
                      </div>)}
                    </section>
                    <Button variant="outline" disabled={approverBusy} onClick={()=>{setApproverId("");setApproverCategories(["transport"]);setApproverEnabled(true);setReplacementId("");}}>Add Approver</Button>
                    <label className="block text-sm">Approver employee<select aria-label="Approver employee" className={selectStyle} disabled={approverBusy} value={approverId} onChange={e => {
                      setApproverId(e.target.value);setReplacementId("");
                      const current=config.data!.approvers.find(a=>a.userId===Number(e.target.value));
                      setApproverCategories(current?.categories??["transport"]);setApproverEnabled(current?.enabled??true);
                    }}><option value="">Choose employee</option>{config.data.users.filter(u=>u.id!==user?.id && (u.canWrite || config.data!.approvers.some(a=>a.userId===u.id))).map(u=><option key={u.id} value={u.id}>{u.name} (#{u.id})</option>)}</select></label>
                    <fieldset disabled={approverBusy} className="flex flex-wrap gap-3"><legend>Approval categories</legend>{FORM_CATEGORIES.map(c=><label key={c} className="flex gap-2 text-sm"><input type="checkbox" checked={approverCategories.includes(c)} onChange={e=>setApproverCategories(previous=>e.target.checked?[...previous,c]:previous.filter(v=>v!==c))}/>{FORM_CATEGORY_LABELS[c]}</label>)}</fieldset>
                    <label className="flex gap-2 text-sm"><input type="checkbox" disabled={approverBusy} checked={approverEnabled} onChange={e=>setApproverEnabled(e.target.checked)}/>Approver enabled</label>
                    <label className="block text-sm">Authority change remarks<Textarea aria-label="Authority change remarks" maxLength={5000} value={approverRemarks} onChange={e=>setApproverRemarks(e.target.value)}/></label>
                    <Button disabled={!canWrite || !approverId || !approverCategories.length || !approverRemarks.trim() || approverBusy} onClick={()=>saveConfig.mutate("approver")}>Save Changes</Button>
                    <section className="space-y-2 border-t pt-3" aria-label="Replace approver">
                      <h3 className="text-sm font-medium">Replace Approver</h3>
                      <p className="text-xs text-muted-foreground">Choose an existing enabled approver above and select the categories to transfer. Other categories and other approvers remain unchanged.</p>
                      <select aria-label="Replacement approver" className={selectStyle} disabled={approverBusy} value={replacementId} onChange={e=>setReplacementId(e.target.value)}><option value="">Choose replacement employee</option>{config.data.users.filter(u=>u.canWrite && u.id!==user?.id && u.id!==Number(approverId)).map(u=><option key={u.id} value={u.id}>{u.name} (#{u.id})</option>)}</select>
                      <Button disabled={!canWrite || approverBusy || !replacementId || !approverCategories.length || !approverRemarks.trim() || !config.data.approvers.some(a=>a.userId===Number(approverId)&&a.enabled)} onClick={()=>replaceApprover.mutate()}>Replace Approver</Button>
                    </section>
                    <section className="space-y-2 border-t pt-3" aria-label="Approval Configuration History">
                      <h3 className="text-sm font-medium">Approval Configuration History</h3>
                      {approverHistory.isPending?<p role="status">Loading approval configuration history…</p>:approverHistory.isError?<div role="alert"><p>{approverHistory.error.message}</p><Button variant="outline" onClick={()=>approverHistory.refetch()}>Retry history</Button></div>:<>
                        {!approverHistory.data?.items.length && <p>No approver configuration changes recorded.</p>}
                        {approverHistory.data?.items.map(event=><div key={event.id} className="rounded border p-3 text-sm space-y-1">
                          <p>{event.actorName} (#{event.actorId}) · {new Date(event.createdAt).toLocaleString()}</p>
                          {event.type==="approver_replacement"?<p>Replaced {employeeName(Number(event.metadata.fromUserId))} with {employeeName(Number(event.metadata.toUserId))} · {categoryNames(event.metadata.categories)}</p>:<><p>{employeeName(event.targetId)}</p><p>Before: {mappingLabel(event.metadata.previous)}</p><p>After: {mappingLabel(event.metadata.current)}</p></>}
                          <p className="whitespace-pre-wrap break-words">{String(event.metadata.remarks??"")}</p>
                        </div>)}
                        <div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={historyPage<=1 || approverHistory.isFetching} onClick={()=>setHistoryPage(p=>p-1)}>Previous changes</Button><span className="text-xs">History page {historyPage} · {approverHistory.data?.total??0} changes</span><Button variant="outline" disabled={approverHistory.isFetching || historyPage*20>=(approverHistory.data?.total??0)} onClick={()=>setHistoryPage(p=>p+1)}>Next changes</Button></div>
                      </>}
                    </section>
                  </>}
                </section>
                {access.data?.canConfigure && <section className="space-y-3">
                  <h2 className="font-semibold">Staff responsibilities</h2>
                  <p className="text-sm text-muted-foreground">
                    Only explicitly selected responsibilities apply. These
                    mappings cannot grant approval or rejection authority.
                  </p>
                  <select
                    aria-label="Facility staff employee"
                    className={selectStyle}
                    value={staffId}
                    onChange={(e) => {
                      setStaffId(e.target.value);
                      const m = config.data!.staff.find(
                        (s) => s.userId === Number(e.target.value),
                      );
                      setStaffInput(
                        m
                          ? {
                              categories: m.categories,
                              coordinate: m.coordinate,
                              process: m.process,
                              close: m.close,
                            }
                          : {
                              categories: ["transport"],
                              coordinate: false,
                              process: false,
                              close: false,
                            },
                      );
                    }}
                  >
                    <option value="">Choose employee</option>
                    {config.data.users
                      .filter((u) => u.canWrite)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} (#{u.id})
                        </option>
                      ))}
                  </select>
                  <fieldset className="flex flex-wrap gap-3">
                    <legend className="mb-2 text-sm">Category scope</legend>
                    {FORM_CATEGORIES.map((c) => (
                      <label key={c} className="flex gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={staffInput.categories.includes(c)}
                          onChange={(e) =>
                            setStaffInput((s) => ({
                              ...s,
                              categories: e.target.checked
                                ? [...s.categories, c]
                                : s.categories.filter((v) => v !== c),
                            }))
                          }
                        />
                        {FORM_CATEGORY_LABELS[c]}
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex gap-4">
                    {(["coordinate", "process", "close"] as const).map((c) => (
                      <label key={c} className="flex gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={staffInput[c]}
                          onChange={(e) =>
                            setStaffInput((s) => ({
                              ...s,
                              [c]: e.target.checked,
                            }))
                          }
                        />
                        {c}
                      </label>
                    ))}
                  </div>
                  <Button
                    disabled={
                      !canWrite ||
                      !staffId ||
                      !staffInput.categories.length ||
                      saveConfig.isPending
                    }
                    onClick={() => saveConfig.mutate("staff")}
                  >
                    Save staff mapping
                  </Button>
                </section>}
                {access.data?.canConfigure && <section className="space-y-3 border-t pt-4">
                  <h2 className="font-semibold">Per-form approval policy</h2>
                  <select
                    aria-label="Workflow policy template"
                    className={selectStyle}
                    value={formId}
                    onChange={(e) => {
                      setFormId(e.target.value);
                      setApprovalRequired(
                        config.data!.policies.find(
                          (p) => p.templateId === Number(e.target.value),
                        )?.approvalRequired ?? false,
                      );
                    }}
                  >
                    <option value="">Choose template</option>
                    {config.data.templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <label className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={approvalRequired}
                      onChange={(e) => setApprovalRequired(e.target.checked)}
                    />
                    Approval required
                  </label>
                  <p className="text-sm text-muted-foreground">
                    Changes apply to new submissions only. Existing requests retain their captured approval requirement.
                  </p>
                  <Button
                    disabled={!canWrite || !formId || saveConfig.isPending}
                    onClick={() => saveConfig.mutate("policy")}
                  >
                    Save form policy
                  </Button>
                </section>}
              </div>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
