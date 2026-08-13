import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Plus, Pencil, Trash2, Link2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  listRequests,
  createRequest,
  updateRequest,
  deleteRequest,
  getRecruitmentSummary,
  listDepartments,
  listEmployees,
  RECRUITMENT_STATUS_LABEL,
  RECRUITMENT_LEVELS,
  type RecruitmentRequest,
  type RecruitmentStatus,
} from "@/lib/hrms-api";

const STATUSES: RecruitmentStatus[] = [
  "open",
  "completed",
  "on_hold",
  "not_completed",
  "cancelled",
];

const STATUS_STYLE: Record<RecruitmentStatus, string> = {
  completed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  open: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  on_hold: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  not_completed: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
  cancelled: "bg-muted text-muted-foreground",
};

const EMPTY = {
  rrfNo: "",
  position: "",
  departmentId: "",
  level: "",
  headcount: "1",
  requestedDate: "",
  status: "open" as RecruitmentStatus,
  closedDate: "",
  filledEmployeeId: "",
  requestedBy: "",
  remark: "",
};

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div className="bg-card border rounded-lg p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className={`text-xl font-bold mt-0.5 tabular-nums ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

export default function HrmsRecruitmentPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RecruitmentRequest | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [statusFilter, setStatusFilter] = useState("__all__");

  const { data: requests, isLoading } = useQuery({
    queryKey: ["hrms-rrf"],
    queryFn: () => listRequests(),
  });
  const { data: summary } = useQuery({
    queryKey: ["hrms-rrf-summary"],
    queryFn: getRecruitmentSummary,
  });
  const { data: departments } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
  });
  const { data: employees } = useQuery({
    queryKey: ["hrms-employees"],
    queryFn: () => listEmployees(),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["hrms-rrf"] });
    qc.invalidateQueries({ queryKey: ["hrms-rrf-summary"] });
  };

  function payload() {
    return {
      rrfNo: form.rrfNo,
      position: form.position,
      departmentId: form.departmentId ? Number(form.departmentId) : null,
      level: form.level || null,
      headcount: Number(form.headcount) || 1,
      requestedDate: form.requestedDate || null,
      status: form.status,
      closedDate: form.closedDate || null,
      filledEmployeeId: form.filledEmployeeId ? Number(form.filledEmployeeId) : null,
      requestedBy: form.requestedBy || null,
      remark: form.remark || null,
    };
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? updateRequest(editing.id, payload())
        : createRequest(payload()),
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast({ title: editing ? "Request updated" : "Request created" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRequest,
    onSuccess: () => {
      invalidate();
      toast({ title: "Request deleted" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });

  function openNew() {
    setEditing(null);
    setForm({ ...EMPTY });
    setOpen(true);
  }

  function openEdit(r: RecruitmentRequest) {
    setEditing(r);
    setForm({
      rrfNo: r.rrfNo,
      position: r.position,
      departmentId: r.departmentId ? String(r.departmentId) : "",
      level: r.level ?? "",
      headcount: String(r.headcount ?? 1),
      requestedDate: r.requestedDate ?? "",
      status: r.status,
      closedDate: r.closedDate ?? "",
      filledEmployeeId: r.filledEmployeeId ? String(r.filledEmployeeId) : "",
      requestedBy: r.requestedBy ?? "",
      remark: r.remark ?? "",
    });
    setOpen(true);
  }

  const rows = useMemo(() => {
    const all = requests ?? [];
    return statusFilter === "__all__"
      ? all
      : all.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    (summary?.byStatus ?? []).forEach((s) => (m[s.status] = s.count));
    return m;
  }, [summary]);

  // Completed requests with nobody attached — the link that stops a new
  // joiner being typed twice, once here and again in the directory.
  const unlinked = useMemo(
    () =>
      (requests ?? []).filter(
        (r) => r.status === "completed" && !r.filledEmployeeId,
      ).length,
    [requests],
  );

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Briefcase className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-semibold">Recruitment Requests</h1>
          <Badge variant="outline" className="text-[10px]">
            HRMS
          </Badge>
        </div>
        <Button size="sm" className="gap-1.5" onClick={openNew}>
          <Plus className="w-4 h-4" /> New RRF
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <Tile label="Total Requests" value={requests?.length ?? 0} />
        <Tile label="Completed" value={counts.completed ?? 0} tone="text-emerald-600" />
        <Tile label="Open" value={counts.open ?? 0} tone="text-blue-600" />
        <Tile label="On Hold" value={counts.on_hold ?? 0} tone="text-amber-600" />
        <Tile label="Not Completed" value={counts.not_completed ?? 0} tone="text-rose-600" />
        <Tile
          label="Avg Days to Fill"
          value={summary?.avgDaysToFill ?? "—"}
        />
      </div>

      {unlinked > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-300 bg-blue-50 dark:bg-blue-950/30 p-3 text-xs">
          <Link2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-blue-900 dark:text-blue-200">
              {unlinked} completed request{unlinked === 1 ? "" : "s"} not linked to
              an employee
            </p>
            <p className="text-blue-800/80 dark:text-blue-300/80 mt-0.5">
              Editing a completed request and picking who was hired connects it to
              the employee directory — that link is what lets time-to-fill and
              hiring-source reporting work without re-entering the person.
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-2 items-center flex-wrap">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-48">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {RECRUITMENT_STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground ml-auto">
          {rows.length} of {requests?.length ?? 0}
        </span>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">RRF No</TableHead>
              <TableHead className="text-xs">Position</TableHead>
              <TableHead className="text-xs">Department</TableHead>
              <TableHead className="text-xs">Level</TableHead>
              <TableHead className="text-xs">Requested</TableHead>
              <TableHead className="text-xs">Status</TableHead>
              <TableHead className="text-xs">Filled By</TableHead>
              <TableHead className="text-xs text-right">Days</TableHead>
              <TableHead className="text-xs w-20"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-xs py-8 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-xs py-8 text-muted-foreground">
                  No requests match this filter.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-xs font-mono">{r.rrfNo}</TableCell>
                <TableCell className="text-xs font-medium">{r.position}</TableCell>
                <TableCell className="text-xs">{r.departmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{r.level ?? "—"}</TableCell>
                <TableCell className="text-xs">{r.requestedDate ?? "—"}</TableCell>
                <TableCell>
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_STYLE[r.status]}`}
                  >
                    {RECRUITMENT_STATUS_LABEL[r.status]}
                  </span>
                </TableCell>
                <TableCell className="text-xs">
                  {r.filledEmployeeName ? (
                    <span className="flex items-center gap-1">
                      <Link2 className="w-3 h-3 text-emerald-600" />
                      {r.filledEmployeeName}
                    </span>
                  ) : r.status === "completed" ? (
                    <span className="text-blue-600/70">not linked</span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-xs text-right tabular-nums">
                  {r.daysToFill != null ? (
                    <span className="flex items-center justify-end gap-1">
                      <Clock className="w-3 h-3 text-muted-foreground" />
                      {r.daysToFill}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <button
                      onClick={() => openEdit(r)}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        if (confirm(`Delete ${r.rrfNo} — ${r.position}?`))
                          deleteMutation.mutate(r.id);
                      }}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit ${editing.rrfNo}` : "New Recruitment Request"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">RRF Number</Label>
              <Input
                className="h-9"
                placeholder="HR-RRF-027"
                value={form.rrfNo}
                onChange={(e) => setForm({ ...form, rrfNo: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Position</Label>
              <Input
                className="h-9"
                value={form.position}
                onChange={(e) => setForm({ ...form, position: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Department</Label>
              <Select
                value={form.departmentId}
                onValueChange={(v) => setForm({ ...form, departmentId: v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {(departments ?? []).map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Level</Label>
              <Select
                value={form.level}
                onValueChange={(v) => setForm({ ...form, level: v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select…" />
                </SelectTrigger>
                <SelectContent>
                  {RECRUITMENT_LEVELS.map((l) => (
                    <SelectItem key={l} value={l}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Headcount</Label>
              <Input
                type="number"
                min="1"
                className="h-9"
                value={form.headcount}
                onChange={(e) => setForm({ ...form, headcount: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Requested Date</Label>
              <Input
                type="date"
                className="h-9"
                value={form.requestedDate}
                onChange={(e) => setForm({ ...form, requestedDate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Status</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm({ ...form, status: v as RecruitmentStatus })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {RECRUITMENT_STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Closed Date</Label>
              <Input
                type="date"
                className="h-9"
                value={form.closedDate}
                onChange={(e) => setForm({ ...form, closedDate: e.target.value })}
              />
              <p className="text-[10px] text-muted-foreground">
                Fills in automatically when set to Completed
              </p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Filled By</Label>
              <Select
                value={form.filledEmployeeId}
                onValueChange={(v) => setForm({ ...form, filledEmployeeId: v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select the employee hired…" />
                </SelectTrigger>
                <SelectContent>
                  {(employees ?? []).map((e) => (
                    <SelectItem key={e.id} value={String(e.id)}>
                      {e.empCode} — {e.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">
                Links this request to the employee directory instead of retyping
                their details here
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Requested By</Label>
              <Input
                className="h-9"
                value={form.requestedBy}
                onChange={(e) => setForm({ ...form, requestedBy: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Remark</Label>
              <Input
                className="h-9"
                value={form.remark}
                onChange={(e) => setForm({ ...form, remark: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!form.rrfNo || !form.position || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {editing ? "Save Changes" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
