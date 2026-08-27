import { useState, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  UserMinus,
  Search,
  Users,
  Link2,
  Settings2,
  History,
  CalendarClock,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
  DialogDescription,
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
import { useAuth } from "@/components/auth-provider";
import { SpreadsheetImportDialog } from "@/components/spreadsheet-import-dialog";
import {
  canImportHrms,
  makeLookup,
  EMPLOYEE_IMPORT_COLUMNS,
  EMPLOYMENT_PERIOD_IMPORT_COLUMNS,
  DEPARTMENT_IMPORT_COLUMNS,
  SUB_DEPARTMENT_IMPORT_COLUMNS,
  GRADE_IMPORT_COLUMNS,
} from "@/lib/hrms-import-columns";
import {
  listEmployees,
  listDepartments,
  listSubDepartments,
  listGrades,
  createEmployee,
  updateEmployee,
  exitEmployee,
  listMissingNric,
  createDepartment,
  updateDepartment,
  createSubDepartment,
  updateSubDepartment,
  createGrade,
  updateGrade,
  listEmploymentHistory,
  createEmploymentPeriod,
  deleteEmploymentPeriod,
  canonicalState,
  EDUCATION_LEVELS,
  MALAYSIAN_STATES,
  FIXED_TERM_TYPES,
  GRADE_LEVELS,
  EMPLOYMENT_CHANGE_REASONS,
  type Employee,
  type EmploymentType,
} from "@/lib/hrms-api";

const EMPLOYMENT_TYPES = ["FTE", "ICS", "Intern"] as const;
const GENDERS = ["Male", "Female"] as const;

/** A contract inside this window is close enough to need HR's attention. */
const CONTRACT_WARN_DAYS = 60;

const formSchema = z
  .object({
    empCode: z.string().min(1, "Required"),
    fullName: z.string().min(1, "Required"),
    nric: z.string().optional().nullable(),
    dateOfBirth: z.string().optional().nullable(),
    gender: z.enum(GENDERS).optional().nullable(),
    educationLevel: z.string().optional().nullable(),
    education: z.string().optional().nullable(),
    departmentId: z.string().optional().nullable(),
    subDepartmentId: z.string().optional().nullable(),
    gradeId: z.string().optional().nullable(),
    position: z.string().optional().nullable(),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    location: z.string().optional().nullable(),
    joinDate: z.string().optional().nullable(),
    contractEndDate: z.string().optional().nullable(),
    email: z.string().optional().nullable(),
    phone: z.string().optional().nullable(),
  })
  // Mirrors the rule the server enforces, so the message lands on the field
  // instead of arriving as a toast after a failed save.
  .superRefine((v, ctx) => {
    const fixedTerm = FIXED_TERM_TYPES.includes(v.employmentType);
    if (fixedTerm && !v.joinDate)
      ctx.addIssue({
        code: "custom",
        path: ["joinDate"],
        message: `${v.employmentType} contracts must have a start date`,
      });
    if (fixedTerm && !v.contractEndDate)
      ctx.addIssue({
        code: "custom",
        path: ["contractEndDate"],
        message: `${v.employmentType} contracts must have an end date`,
      });
    if (v.joinDate && v.contractEndDate && v.contractEndDate < v.joinDate)
      ctx.addIssue({
        code: "custom",
        path: ["contractEndDate"],
        message: "End date is before the join date",
      });
  });
type FormValues = z.infer<typeof formSchema>;

const EMPTY: FormValues = {
  empCode: "",
  fullName: "",
  nric: "",
  dateOfBirth: "",
  gender: null,
  educationLevel: null,
  education: "",
  departmentId: null,
  subDepartmentId: null,
  gradeId: null,
  position: "",
  employmentType: "FTE",
  location: "",
  joinDate: "",
  contractEndDate: "",
  email: "",
  phone: "",
};

/** Blank strings must become null so unique constraints don't collide on "". */
function clean<T extends Record<string, unknown>>(v: T) {
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) {
    out[k] = val === "" ? null : val;
  }
  return out;
}

const TODAY = () => new Date().toISOString().slice(0, 10);

function KpiTile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-card border rounded-lg p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
        {label}
      </p>
      <p className="text-xl font-bold mt-0.5 tabular-nums">{value}</p>
    </div>
  );
}

/** Contract-end cell: the date, plus how close it is when that matters. */
function ContractCell({ e }: { e: Employee }) {
  if (!e.contractEndDate) {
    return (
      <span className="text-muted-foreground">
        {e.employmentType === "FTE" ? "Open-ended" : "—"}
      </span>
    );
  }
  const d = e.contractDaysRemaining;
  const tone =
    d == null
      ? ""
      : d < 0
        ? "text-destructive font-medium"
        : d <= CONTRACT_WARN_DAYS
          ? "text-amber-600 dark:text-amber-400 font-medium"
          : "";
  return (
    <span className={tone}>
      {e.contractEndDate}
      {d != null && d < 0 && " · expired"}
      {d != null && d >= 0 && d <= CONTRACT_WARN_DAYS && ` · ${d}d left`}
    </span>
  );
}

export default function HrmsEmployeesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("__all__");
  const [typeFilter, setTypeFilter] = useState("__all__");
  const [refOpen, setRefOpen] = useState(false);
  const [historyFor, setHistoryFor] = useState<Employee | null>(null);
  /**
   * The date an employment change takes effect. Only surfaced once the form
   * actually changes an employment field — asking for it on every edit would
   * make correcting a phone number look like a transition.
   */
  const [effectiveDate, setEffectiveDate] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [importOpen, setImportOpen] = useState<null | "employees" | "periods">(
    null,
  );
  const { user } = useAuth();
  const mayImport = canImportHrms(user?.role);

  const { data: employees, isLoading } = useQuery({
    queryKey: ["hrms-employees"],
    queryFn: () => listEmployees(),
  });
  // `error` is read, not discarded: a dropdown built from a failed request
  // renders exactly like one built from an empty table, and "no options" is a
  // very different problem from "the list would not load".
  const { data: departments, error: departmentsError } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
  });
  const { data: subDepartments } = useQuery({
    queryKey: ["hrms-sub-departments"],
    queryFn: () => listSubDepartments(),
  });
  const { data: grades, error: gradesError } = useQuery({
    queryKey: ["hrms-grades"],
    queryFn: listGrades,
  });
  const { data: missingNric } = useQuery({
    queryKey: ["hrms-missing-nric"],
    queryFn: listMissingNric,
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: EMPTY,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hrms-employees"] });
    queryClient.invalidateQueries({ queryKey: ["hrms-missing-nric"] });
  };

  const createMutation = useMutation({
    mutationFn: createEmployee,
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast({ title: "Employee added" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: number; input: Record<string, unknown> }) =>
      updateEmployee(id, clean(input) as never),
    onSuccess: (_res, vars) => {
      invalidate();
      queryClient.invalidateQueries({
        queryKey: ["hrms-employee-history", vars.id],
      });
      setOpen(false);
      toast({ title: "Employee updated" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const exitMutation = useMutation({
    mutationFn: (id: number) => exitEmployee(id),
    onSuccess: () => {
      invalidate();
      toast({
        title: "Exit recorded",
        description: "The record is kept so headcount history stays correct.",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Could not record exit", description: e.message, variant: "destructive" }),
  });

  function openNew() {
    setEditing(null);
    setEffectiveDate("");
    setChangeReason("");
    reset(EMPTY);
    setOpen(true);
  }

  function openEdit(e: Employee) {
    setEditing(e);
    setEffectiveDate(TODAY());
    setChangeReason("");
    reset({
      empCode: e.empCode,
      fullName: e.fullName,
      nric: e.nric ?? "",
      dateOfBirth: e.dateOfBirth ?? "",
      gender: e.gender,
      educationLevel: e.educationLevel,
      education: e.education ?? "",
      departmentId: e.departmentId ? String(e.departmentId) : null,
      subDepartmentId: e.subDepartmentId ? String(e.subDepartmentId) : null,
      gradeId: e.gradeId ? String(e.gradeId) : null,
      position: e.position ?? "",
      employmentType: e.employmentType,
      // Records written before the state list was completed carry the short
      // form; map them so the dropdown opens on the right option.
      location: canonicalState(e.location),
      joinDate: e.joinDate ?? "",
      contractEndDate: e.contractEndDate ?? "",
      email: e.email ?? "",
      phone: e.phone ?? "",
    });
    setOpen(true);
  }

  const employmentType = watch("employmentType");
  const fixedTerm = FIXED_TERM_TYPES.includes(employmentType);

  /**
   * Whether this edit changes the engagement itself. Drives the effective-date
   * prompt, and is the same set of fields the server diffs to decide whether
   * to close one employment period and open another.
   */
  const watchedDept = watch("departmentId");
  const watchedSubDept = watch("subDepartmentId");
  const watchedGrade = watch("gradeId");
  const watchedPosition = watch("position");
  const employmentChanged = useMemo(() => {
    if (!editing) return false;
    return (
      employmentType !== editing.employmentType ||
      (watchedDept ? Number(watchedDept) : null) !== editing.departmentId ||
      (watchedSubDept ? Number(watchedSubDept) : null) !==
        editing.subDepartmentId ||
      (watchedGrade ? Number(watchedGrade) : null) !== editing.gradeId ||
      (watchedPosition || null) !== (editing.position || null)
    );
  }, [
    editing,
    employmentType,
    watchedDept,
    watchedSubDept,
    watchedGrade,
    watchedPosition,
  ]);

  /**
   * Only the chosen department's teams. A sub-department belongs to exactly
   * one department and the server rejects a mismatched pair, so offering the
   * whole list would be offering choices that cannot be saved.
   */
  const subDeptOptions = useMemo(
    () =>
      (subDepartments ?? []).filter(
        (sd) => sd.active && String(sd.departmentId) === watchedDept,
      ),
    [subDepartments, watchedDept],
  );

  function onSubmit(v: FormValues) {
    const payload: Record<string, unknown> = {
      ...clean(v),
      departmentId: v.departmentId ? Number(v.departmentId) : null,
      subDepartmentId: v.subDepartmentId ? Number(v.subDepartmentId) : null,
      gradeId: v.gradeId ? Number(v.gradeId) : null,
    };
    if (editing) {
      if (employmentChanged) {
        payload.effectiveDate = effectiveDate || TODAY();
        if (changeReason) payload.changeReason = changeReason;
      }
      updateMutation.mutate({ id: editing.id, input: payload });
    } else {
      createMutation.mutate(payload as never);
    }
  }

  const filtered = useMemo(() => {
    let rows = employees ?? [];
    const q = search.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (r) =>
          r.fullName.toLowerCase().includes(q) ||
          r.empCode.toLowerCase().includes(q) ||
          (r.position ?? "").toLowerCase().includes(q),
      );
    }
    if (deptFilter !== "__all__")
      rows = rows.filter((r) => r.departmentName === deptFilter);
    if (typeFilter !== "__all__")
      rows = rows.filter((r) => r.employmentType === typeFilter);
    return rows;
  }, [employees, search, deptFilter, typeFilter]);

  const kpis = useMemo(() => {
    const rows = employees ?? [];
    const byType = (t: string) => rows.filter((r) => r.employmentType === t).length;
    const ages = rows.map((r) => r.age).filter((a): a is number => a != null);
    return {
      total: rows.length,
      fte: byType("FTE"),
      ics: byType("ICS"),
      intern: byType("Intern"),
      avgAge: ages.length
        ? (ages.reduce((s, a) => s + a, 0) / ages.length).toFixed(1)
        : "—",
    };
  }, [employees]);

  /** Fixed-term staff whose contract has lapsed or is about to. */
  const contractAlerts = useMemo(() => {
    const rows = employees ?? [];
    return {
      missing: rows.filter(
        (r) => FIXED_TERM_TYPES.includes(r.employmentType) && !r.contractEndDate,
      ),
      expiring: rows.filter(
        (r) =>
          r.contractDaysRemaining != null &&
          r.contractDaysRemaining <= CONTRACT_WARN_DAYS,
      ),
    };
  }, [employees]);

  const referenceError = departmentsError ?? gradesError;
  // Built from the lists the page has already loaded, so an import resolves
  // names without a round trip per row.
  const deptLookup = useMemo(
    () => makeLookup(departments, (d) => [d.name], "Department"),
    [departments],
  );
  const subDeptLookup = useMemo(
    () =>
      makeLookup(
        subDepartments,
        // Qualified alias first so "Operation / Warehouse" resolves even when
        // two departments both have a "Warehouse"; the bare name still works
        // wherever it happens to be unique.
        (sd) => [`${sd.departmentName} / ${sd.name}`, sd.name],
        "Sub-department",
      ),
    [subDepartments],
  );
  const gradeLookup = useMemo(
    () => makeLookup(grades, (g) => [g.code], "Grade"),
    [grades],
  );

  const noReferenceData =
    !referenceError &&
    departments != null &&
    grades != null &&
    departments.length === 0 &&
    grades.length === 0;

  return (
    <div className="p-6 space-y-5 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-semibold">Employee Directory</h1>
          <Badge variant="outline" className="text-[10px]">
            HRMS
          </Badge>
        </div>
        <div className="flex gap-2">
          {mayImport && (
            <Button
              onClick={() => setImportOpen("employees")}
              size="sm"
              variant="outline"
              className="gap-1.5"
            >
              <Upload className="w-4 h-4" /> Import
            </Button>
          )}
          <Button
            onClick={() => setRefOpen(true)}
            size="sm"
            variant="outline"
            className="gap-1.5"
          >
            <Settings2 className="w-4 h-4" /> Departments &amp; Grades
          </Button>
          <Button onClick={openNew} size="sm" className="gap-1.5">
            <Plus className="w-4 h-4" /> Add Employee
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiTile label="Total Headcount" value={kpis.total} />
        <KpiTile label="FTE" value={kpis.fte} />
        <KpiTile label="ICS" value={kpis.ics} />
        <KpiTile label="Intern" value={kpis.intern} />
        <KpiTile label="Average Age" value={kpis.avgAge} />
      </div>

      {/* An empty dropdown has two causes that look identical on screen: the
          list is genuinely empty, or fetching it failed. Name which one. */}
      {referenceError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
          <Settings2 className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-destructive">
              The department and grade lists could not be loaded
            </p>
            <p className="text-destructive/80 mt-0.5">
              {referenceError.message} — until this succeeds the Department and
              Grade dropdowns will have nothing in them, even though the lists
              exist. If this says you lack access, ask a super admin to grant
              your account the HRMS module.
            </p>
          </div>
        </div>
      )}

      {noReferenceData && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-300 bg-blue-50 dark:bg-blue-950/30 p-3 text-xs">
          <Settings2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-blue-900 dark:text-blue-200">
              No departments or grades have been set up yet
            </p>
            <p className="text-blue-800/80 dark:text-blue-300/80 mt-0.5">
              The Department and Grade dropdowns stay empty until these lists
              exist. Open{" "}
              <button
                className="underline font-medium"
                onClick={() => setRefOpen(true)}
              >
                Departments &amp; Grades
              </button>{" "}
              to add them — they are shared by the recruitment, training and
              dashboard modules.
            </p>
          </div>
        </div>
      )}

      {(contractAlerts.missing.length > 0 ||
        contractAlerts.expiring.length > 0) && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs">
          <CalendarClock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {contractAlerts.expiring.length > 0 && (
              <p className="font-medium text-amber-900 dark:text-amber-200">
                {contractAlerts.expiring.length} contract
                {contractAlerts.expiring.length === 1 ? " has" : "s have"} ended
                or end within {CONTRACT_WARN_DAYS} days:{" "}
                {contractAlerts.expiring
                  .slice(0, 4)
                  .map((r) => r.fullName)
                  .join(", ")}
                {contractAlerts.expiring.length > 4 && " …"}
              </p>
            )}
            {contractAlerts.missing.length > 0 && (
              <p className="text-amber-800/80 dark:text-amber-300/80">
                {contractAlerts.missing.length} ICS/Intern record
                {contractAlerts.missing.length === 1 ? " has" : "s have"} no
                contract end date. Editing the record now requires one — the
                engagement has a fixed term, so its end has to be on file.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Cross-module linking depends on NRIC — surface the gap rather than
          letting it silently block the backfill later. */}
      {missingNric && missingNric.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs">
          <Link2 className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-amber-900 dark:text-amber-200">
              {missingNric.length} employee
              {missingNric.length === 1 ? "" : "s"} have no NRIC recorded
            </p>
            <p className="text-amber-800/80 dark:text-amber-300/80 mt-0.5">
              NRIC is what links an employee to their HSE certificate record and
              worker-portal login. Until it's filled in, those records stay
              separate and the same person has to be maintained twice.
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap items-center">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, code, position…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9 w-64"
          />
        </div>
        <Select value={deptFilter} onValueChange={setDeptFilter}>
          <SelectTrigger className="h-9 w-52">
            <SelectValue placeholder="All departments" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All departments</SelectItem>
            {(departments ?? []).map((d) => (
              <SelectItem key={d.id} value={d.name}>
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All types</SelectItem>
            {EMPLOYMENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground ml-auto">
          {filtered.length} of {employees?.length ?? 0}
        </span>
      </div>

      <div className="border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Code</TableHead>
              <TableHead className="text-xs">Name</TableHead>
              <TableHead className="text-xs">Department</TableHead>
              <TableHead className="text-xs">Sub-Department</TableHead>
              <TableHead className="text-xs">Position</TableHead>
              <TableHead className="text-xs">Grade</TableHead>
              <TableHead className="text-xs">Type</TableHead>
              <TableHead className="text-xs">Education</TableHead>
              <TableHead className="text-xs">State</TableHead>
              <TableHead className="text-xs text-right">Age</TableHead>
              <TableHead className="text-xs">Joined</TableHead>
              <TableHead className="text-xs">Contract End</TableHead>
              <TableHead className="text-xs w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={13} className="text-center text-xs py-8 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={13} className="text-center text-xs py-8 text-muted-foreground">
                  No employees match these filters.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs font-mono">{e.empCode}</TableCell>
                <TableCell className="text-xs font-medium">{e.fullName}</TableCell>
                <TableCell className="text-xs">{e.departmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.subDepartmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.position ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.gradeCode ?? "—"}</TableCell>
                <TableCell className="text-xs">
                  <Badge variant="outline" className="text-[10px]">
                    {e.employmentType}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">
                  {e.educationLevel ?? "—"}
                </TableCell>
                <TableCell className="text-xs">
                  {canonicalState(e.location) || "—"}
                </TableCell>
                <TableCell className="text-xs text-right tabular-nums">
                  {e.age ?? "—"}
                </TableCell>
                <TableCell className="text-xs">{e.joinDate ?? "—"}</TableCell>
                <TableCell className="text-xs whitespace-nowrap">
                  <ContractCell e={e} />
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <button
                      onClick={() => setHistoryFor(e)}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Employment history"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => openEdit(e)}
                      className="text-muted-foreground hover:text-primary transition-colors"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        if (
                          confirm(
                            `Record an exit for ${e.fullName}? The record is kept, not deleted, so headcount history stays correct.`,
                          )
                        )
                          exitMutation.mutate(e.id);
                      }}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      title="Record exit"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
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
              {editing ? `Edit ${editing.fullName}` : "Add Employee"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Employee Code" error={errors.empCode?.message}>
                <Input {...register("empCode")} placeholder="LENOG-001" className="h-9" />
              </Field>
              <Field label="Full Name" error={errors.fullName?.message}>
                <Input {...register("fullName")} className="h-9" />
              </Field>
              <Field
                label="NRIC"
                hint="Links this person to HSE and the worker portal"
              >
                <Input {...register("nric")} className="h-9" />
              </Field>
              <Field label="Date of Birth" hint="Age is calculated from this">
                <Input type="date" {...register("dateOfBirth")} className="h-9" />
              </Field>
              <Field label="Gender">
                <Select
                  value={watch("gender") ?? ""}
                  onValueChange={(v) => setValue("gender", v as never, { shouldDirty: true })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDERS.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Education Level"
                hint="Highest qualification — this is what the dashboard charts"
              >
                <Select
                  value={watch("educationLevel") ?? ""}
                  onValueChange={(v) =>
                    setValue("educationLevel", v, { shouldDirty: true })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {EDUCATION_LEVELS.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Field of Study"
                hint="The discipline, e.g. Mechanical Engineering"
              >
                <Input
                  {...register("education")}
                  placeholder="Mechanical Engineering"
                  className="h-9"
                />
              </Field>
              <Field
                label="Department"
                hint={
                  departmentsError
                    ? "Could not load the department list — see the message above"
                    : (departments ?? []).length === 0
                      ? "No departments set up yet — add them under Departments & Grades"
                      : undefined
                }
              >
                <Select
                  value={watch("departmentId") ?? ""}
                  onValueChange={(v) => {
                    setValue("departmentId", v, { shouldDirty: true });
                    // The team belongs to the old department and would be
                    // rejected on save; clearing it beats leaving an
                    // invalid pair on screen.
                    setValue("subDepartmentId", null, { shouldDirty: true });
                  }}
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
              </Field>
              <Field
                label="Sub-Department"
                hint={
                  !watchedDept
                    ? "Pick a department first — teams belong to one"
                    : subDeptOptions.length === 0
                      ? "This department has no sub-departments; add them under Departments & Grades"
                      : "Optional — leave blank for departments that aren't divided"
                }
              >
                <Select
                  value={watch("subDepartmentId") ?? ""}
                  onValueChange={(v) =>
                    setValue("subDepartmentId", v, { shouldDirty: true })
                  }
                  disabled={!watchedDept || subDeptOptions.length === 0}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {subDeptOptions.map((sd) => (
                      <SelectItem key={sd.id} value={String(sd.id)}>
                        {sd.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Grade"
                hint={
                  gradesError
                    ? "Could not load the grade list — see the message above"
                    : (grades ?? []).length === 0
                      ? "No grades set up yet — add them under Departments & Grades"
                      : "Drives the payroll band"
                }
              >
                <Select
                  value={watch("gradeId") ?? ""}
                  onValueChange={(v) => setValue("gradeId", v, { shouldDirty: true })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {(grades ?? []).map((g) => (
                      <SelectItem key={g.id} value={String(g.id)}>
                        {g.code}
                        {g.level ? ` — ${g.level}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Position">
                <Input {...register("position")} className="h-9" />
              </Field>
              <Field label="Employment Type" error={errors.employmentType?.message}>
                <Select
                  value={employmentType}
                  onValueChange={(v) => setValue("employmentType", v as never, { shouldDirty: true })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="State">
                <Select
                  value={watch("location") ?? ""}
                  onValueChange={(v) => setValue("location", v, { shouldDirty: true })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {MALAYSIAN_STATES.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label={fixedTerm ? "Join Date / Contract Start" : "Join Date"}
                error={errors.joinDate?.message}
                required={fixedTerm}
              >
                <Input type="date" {...register("joinDate")} className="h-9" />
              </Field>
              <Field
                label="Contract End Date"
                error={errors.contractEndDate?.message}
                required={fixedTerm}
                hint={
                  fixedTerm
                    ? `${employmentType} engagements run for a fixed term, so the end of that term is required`
                    : "Leave blank for open-ended employment"
                }
              >
                <Input type="date" {...register("contractEndDate")} className="h-9" />
              </Field>
              <Field label="Email">
                <Input type="email" {...register("email")} className="h-9" />
              </Field>
              <Field label="Phone">
                <Input {...register("phone")} className="h-9" />
              </Field>
            </div>

            {/* Only shown when the edit actually moves the person between
                types, departments, grades or positions — that is the change
                the history table records, and it needs a date. */}
            {employmentChanged && (
              <div className="rounded-lg border border-blue-300 bg-blue-50 dark:bg-blue-950/30 p-3 space-y-2.5">
                <p className="text-xs font-medium text-blue-900 dark:text-blue-200">
                  This changes their employment. It will be recorded as a new
                  period in their history.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Effective From</Label>
                    <Input
                      type="date"
                      className="h-9"
                      value={effectiveDate}
                      onChange={(ev) => setEffectiveDate(ev.target.value)}
                    />
                    <p className="text-[10px] text-blue-800/80 dark:text-blue-300/80">
                      The previous period is closed the day before this date.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Reason</Label>
                    <Select value={changeReason} onValueChange={setChangeReason}>
                      <SelectTrigger className="h-9">
                        <SelectValue
                          placeholder={
                            employmentType !== editing?.employmentType
                              ? `Converted from ${editing?.employmentType}`
                              : "Detect automatically"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {EMPLOYMENT_CHANGE_REASONS.map((r) => (
                          <SelectItem key={r} value={r}>
                            {r}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editing ? "Save Changes" : "Add Employee"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ReferenceDataDialog open={refOpen} onOpenChange={setRefOpen} />
      <EmploymentHistoryDialog
        employee={historyFor}
        onOpenChange={(v) => !v && setHistoryFor(null)}
      />

      {mayImport && (
        <SpreadsheetImportDialog
          title="Import Employees"
          description="Download the template, fill in one row per person, then upload it. Department, Sub-Department and Grade are matched by name — a name that doesn't match an existing one is reported rather than created, so the reference lists stay under control. ICS and Intern rows need both a join date and a contract end date, the same rule the form enforces."
          fileName="HRMS_Employee_Import_Template"
          columns={EMPLOYEE_IMPORT_COLUMNS}
          createRow={(v) => {
            const deptId = deptLookup(v.department as string);
            const subId = subDeptLookup(v.subDepartment as string);
            // Caught here rather than left to the server so the message names
            // both teams by name — the server only sees ids.
            if (subId != null) {
              const sub = (subDepartments ?? []).find((sd) => sd.id === subId);
              if (sub && sub.departmentId !== deptId) {
                throw new Error(
                  `Sub-department "${sub.name}" belongs to ${sub.departmentName}, not "${v.department}"`,
                );
              }
            }
            const {
              department: _d,
              subDepartment: _s,
              grade: _g,
              ...rest
            } = v;
            return createEmployee({
              ...rest,
              departmentId: deptId,
              subDepartmentId: subId,
              gradeId: gradeLookup(v.grade as string),
            } as never);
          }}
          open={importOpen === "employees"}
          onOpenChange={(v) => setImportOpen(v ? "employees" : null)}
          onImported={invalidate}
        />
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </Label>
      {children}
      {hint && !error && (
        <p className="text-[10px] text-muted-foreground">{hint}</p>
      )}
      {error && <p className="text-[10px] text-destructive">{error}</p>}
    </div>
  );
}

/**
 * Departments and grades, editable in the app.
 *
 * They were always tables rather than hardcoded lists so HR could change them
 * without a code change — but with no screen to edit them, that only meant the
 * dropdowns were empty and nobody could fill them. This is that screen.
 */
function ReferenceDataDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const mayImport = canImportHrms(user?.role);
  const [newDept, setNewDept] = useState("");
  const [newGrade, setNewGrade] = useState("");
  const [newGradeLevel, setNewGradeLevel] = useState("");
  const [newSubDeptName, setNewSubDeptName] = useState("");
  const [newSubDeptParent, setNewSubDeptParent] = useState("");
  const [importOpen, setImportOpen] = useState<
    null | "departments" | "subDepartments" | "grades"
  >(null);

  const { data: departments } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
    enabled: open,
  });
  const { data: subDepartments } = useQuery({
    queryKey: ["hrms-sub-departments"],
    queryFn: () => listSubDepartments(),
    enabled: open,
  });
  const { data: grades } = useQuery({
    queryKey: ["hrms-grades"],
    queryFn: listGrades,
    enabled: open,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["hrms-departments"] });
    qc.invalidateQueries({ queryKey: ["hrms-sub-departments"] });
    qc.invalidateQueries({ queryKey: ["hrms-grades"] });
    // Employee rows carry the joined department, team and grade names.
    qc.invalidateQueries({ queryKey: ["hrms-employees"] });
  };

  const deptLookup = useMemo(
    () => makeLookup(departments, (d) => [d.name], "Department"),
    [departments],
  );
  const fail = (e: Error) =>
    toast({ title: "Could not save", description: e.message, variant: "destructive" });

  const addDept = useMutation({
    mutationFn: () =>
      createDepartment({
        name: newDept.trim(),
        sortOrder: (departments?.length ?? 0) + 1,
      }),
    onSuccess: () => {
      setNewDept("");
      refresh();
    },
    onError: fail,
  });
  const editDept = useMutation({
    mutationFn: ({ id, input }: { id: number; input: Record<string, unknown> }) =>
      updateDepartment(id, input),
    onSuccess: refresh,
    onError: fail,
  });
  const addSubDept = useMutation({
    mutationFn: () =>
      createSubDepartment({
        departmentId: Number(newSubDeptParent),
        name: newSubDeptName.trim(),
        sortOrder:
          (subDepartments ?? []).filter(
            (sd) => String(sd.departmentId) === newSubDeptParent,
          ).length + 1,
      }),
    onSuccess: () => {
      setNewSubDeptName("");
      refresh();
    },
    onError: fail,
  });
  const editSubDept = useMutation({
    mutationFn: ({ id, input }: { id: number; input: Record<string, unknown> }) =>
      updateSubDepartment(id, input),
    onSuccess: refresh,
    onError: fail,
  });

  const addGrade = useMutation({
    mutationFn: () =>
      createGrade({
        code: newGrade.trim(),
        level: newGradeLevel || null,
        sortOrder: (grades?.length ?? 0) + 1,
      }),
    onSuccess: () => {
      setNewGrade("");
      setNewGradeLevel("");
      refresh();
    },
    onError: fail,
  });
  const editGrade = useMutation({
    mutationFn: ({ id, input }: { id: number; input: Record<string, unknown> }) =>
      updateGrade(id, input),
    onSuccess: refresh,
    onError: fail,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Departments &amp; Grades</DialogTitle>
          <DialogDescription className="text-xs">
            Shared by the employee directory, recruitment requests, training
            targets and every dashboard chart. Renaming one here updates it
            everywhere at once.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="departments">
          <TabsList className="h-8">
            <TabsTrigger value="departments" className="text-xs">
              Departments
            </TabsTrigger>
            <TabsTrigger value="subDepartments" className="text-xs">
              Sub-Departments
            </TabsTrigger>
            <TabsTrigger value="grades" className="text-xs">
              Grades
            </TabsTrigger>
          </TabsList>

          <TabsContent value="departments" className="mt-3 space-y-3">
            <div className="flex gap-2">
              <Input
                className="h-9"
                placeholder="New department name"
                value={newDept}
                onChange={(e) => setNewDept(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newDept.trim()) addDept.mutate();
                }}
              />
              <Button
                size="sm"
                disabled={!newDept.trim() || addDept.isPending}
                onClick={() => addDept.mutate()}
              >
                Add
              </Button>
            </div>
            <div className="border rounded-lg divide-y">
              {(departments ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-6">
                  No departments yet.
                </p>
              )}
              {(departments ?? []).map((d) => (
                <div key={d.id} className="flex items-center gap-2 p-2">
                  <Input
                    className="h-8 text-xs"
                    defaultValue={d.name}
                    onBlur={(e) => {
                      const name = e.target.value.trim();
                      if (name && name !== d.name)
                        editDept.mutate({ id: d.id, input: { name } });
                    }}
                  />
                  <Button
                    size="sm"
                    variant={d.active ? "outline" : "secondary"}
                    className="h-8 text-[10px] shrink-0 w-24"
                    onClick={() =>
                      editDept.mutate({
                        id: d.id,
                        input: { active: d.active ? 0 : 1 },
                      })
                    }
                  >
                    {d.active ? "Active" : "Retired"}
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] text-muted-foreground">
                Departments are retired, never deleted — employees, requests and
                survey responses point at them, and past records must keep
                reading correctly.
              </p>
              {mayImport && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[10px] gap-1 shrink-0"
                  onClick={() => setImportOpen("departments")}
                >
                  <Upload className="w-3 h-3" /> Import
                </Button>
              )}
            </div>
          </TabsContent>

          <TabsContent value="subDepartments" className="mt-3 space-y-3">
            <div className="flex gap-2">
              <Select
                value={newSubDeptParent}
                onValueChange={setNewSubDeptParent}
              >
                <SelectTrigger className="h-9 w-48">
                  <SelectValue placeholder="Department…" />
                </SelectTrigger>
                <SelectContent>
                  {(departments ?? []).map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="h-9"
                placeholder="New sub-department name"
                value={newSubDeptName}
                onChange={(e) => setNewSubDeptName(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    newSubDeptName.trim() &&
                    newSubDeptParent
                  )
                    addSubDept.mutate();
                }}
              />
              <Button
                size="sm"
                disabled={
                  !newSubDeptName.trim() ||
                  !newSubDeptParent ||
                  addSubDept.isPending
                }
                onClick={() => addSubDept.mutate()}
              >
                Add
              </Button>
            </div>
            <div className="border rounded-lg divide-y">
              {(subDepartments ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-6">
                  No sub-departments yet. They're optional — add them only for
                  departments that are actually divided into teams.
                </p>
              )}
              {(subDepartments ?? []).map((sd) => (
                <div key={sd.id} className="flex items-center gap-2 p-2">
                  {/* The parent is shown, not editable. Moving a team between
                      departments would strand everyone filed under it, so the
                      API refuses it once anyone is. */}
                  <span className="text-[11px] text-muted-foreground w-40 shrink-0 truncate">
                    {sd.departmentName ?? "—"}
                  </span>
                  <Input
                    className="h-8 text-xs"
                    defaultValue={sd.name}
                    onBlur={(e) => {
                      const name = e.target.value.trim();
                      if (name && name !== sd.name)
                        editSubDept.mutate({ id: sd.id, input: { name } });
                    }}
                  />
                  <Button
                    size="sm"
                    variant={sd.active ? "outline" : "secondary"}
                    className="h-8 text-[10px] shrink-0 w-24"
                    onClick={() =>
                      editSubDept.mutate({
                        id: sd.id,
                        input: { active: sd.active ? 0 : 1 },
                      })
                    }
                  >
                    {sd.active ? "Active" : "Retired"}
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] text-muted-foreground">
                A sub-department belongs to one department, and an employee's
                two must agree — the server rejects "Finance / Warehouse".
              </p>
              {mayImport && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[10px] gap-1 shrink-0"
                  onClick={() => setImportOpen("subDepartments")}
                >
                  <Upload className="w-3 h-3" /> Import
                </Button>
              )}
            </div>
          </TabsContent>

          <TabsContent value="grades" className="mt-3 space-y-3">
            <div className="flex gap-2">
              <Input
                className="h-9 w-28"
                placeholder="G1"
                value={newGrade}
                onChange={(e) => setNewGrade(e.target.value)}
              />
              <Select value={newGradeLevel} onValueChange={setNewGradeLevel}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Level…" />
                </SelectTrigger>
                <SelectContent>
                  {GRADE_LEVELS.map((l) => (
                    <SelectItem key={l} value={l}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                disabled={!newGrade.trim() || addGrade.isPending}
                onClick={() => addGrade.mutate()}
              >
                Add
              </Button>
            </div>
            <div className="border rounded-lg divide-y">
              {(grades ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-6">
                  No grades yet.
                </p>
              )}
              {(grades ?? []).map((g) => (
                <div key={g.id} className="flex items-center gap-2 p-2">
                  <Input
                    className="h-8 text-xs w-24"
                    defaultValue={g.code}
                    onBlur={(e) => {
                      const code = e.target.value.trim();
                      if (code && code !== g.code)
                        editGrade.mutate({ id: g.id, input: { code } });
                    }}
                  />
                  <Select
                    value={g.level ?? ""}
                    onValueChange={(v) =>
                      editGrade.mutate({ id: g.id, input: { level: v } })
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Level…" />
                    </SelectTrigger>
                    <SelectContent>
                      {GRADE_LEVELS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {/* Null band means either "not set" or "you may not see pay
                      data" — the API returns null for both. Saying so beats an
                      empty box the user reads as a missing value. */}
                  <Input
                    className="h-8 text-xs w-32"
                    placeholder={g.monthlyBand == null ? "Band hidden" : "Band"}
                    defaultValue={g.monthlyBand ?? ""}
                    onBlur={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === (g.monthlyBand ?? "")) return;
                      editGrade.mutate({
                        id: g.id,
                        input: { monthlyBand: raw || null },
                      });
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] text-muted-foreground">
                The monthly band is the salary scale for the grade, not a
                person's pay. It is visible and editable only to super admins
                and HR super admins; other accounts can still add and rename
                grades.
              </p>
              {mayImport && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-[10px] gap-1 shrink-0"
                  onClick={() => setImportOpen("grades")}
                >
                  <Upload className="w-3 h-3" /> Import
                </Button>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {mayImport && (
          <>
            <SpreadsheetImportDialog
              title="Import Departments"
              description="One row per department. A name that already exists is reported as a duplicate rather than creating a second one."
              fileName="HRMS_Department_Import_Template"
              columns={DEPARTMENT_IMPORT_COLUMNS}
              createRow={(v) =>
                createDepartment({
                  name: v.name as string,
                  sortOrder: (v.sortOrder as number) ?? undefined,
                })
              }
              open={importOpen === "departments"}
              onOpenChange={(v) => setImportOpen(v ? "departments" : null)}
              onImported={refresh}
            />
            <SpreadsheetImportDialog
              title="Import Sub-Departments"
              description="One row per team, naming the department it belongs to. The department must already exist — this import will not create one, so a typo is reported instead of silently adding a department nobody meant."
              fileName="HRMS_SubDepartment_Import_Template"
              columns={SUB_DEPARTMENT_IMPORT_COLUMNS}
              createRow={(v) =>
                createSubDepartment({
                  departmentId: deptLookup(v.department as string, {
                    required: true,
                  })!,
                  name: v.name as string,
                  sortOrder: (v.sortOrder as number) ?? undefined,
                })
              }
              open={importOpen === "subDepartments"}
              onOpenChange={(v) => setImportOpen(v ? "subDepartments" : null)}
              onImported={refresh}
            />
            <SpreadsheetImportDialog
              title="Import Grades"
              description="One row per grade. The monthly band is the salary scale for the grade — leave the column blank to keep whatever is already set, since only super admins and HR super admins may write it."
              fileName="HRMS_Grade_Import_Template"
              columns={GRADE_IMPORT_COLUMNS}
              createRow={(v) =>
                createGrade({
                  code: v.code as string,
                  level: (v.level as string) ?? null,
                  monthlyBand: (v.monthlyBand as string) ?? null,
                  sortOrder: (v.sortOrder as number) ?? undefined,
                })
              }
              open={importOpen === "grades"}
              onOpenChange={(v) => setImportOpen(v ? "grades" : null)}
              onImported={refresh}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * One person's employment periods, and the place to backfill the ones that
 * predate the system.
 */
function EmploymentHistoryDialog({
  employee,
  onOpenChange,
}: {
  employee: Employee | null;
  onOpenChange: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const mayImport = canImportHrms(user?.role);
  const [importOpen, setImportOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    employmentType: "ICS" as EmploymentType,
    startDate: "",
    endDate: "",
    position: "",
    changeReason: "",
  });

  const { data: periods, isLoading } = useQuery({
    queryKey: ["hrms-employee-history", employee?.id],
    queryFn: () => listEmploymentHistory(employee!.id),
    enabled: employee != null,
  });

  const refresh = () =>
    qc.invalidateQueries({ queryKey: ["hrms-employee-history", employee?.id] });

  const addPeriod = useMutation({
    mutationFn: () =>
      createEmploymentPeriod(employee!.id, {
        employmentType: draft.employmentType,
        startDate: draft.startDate,
        endDate: draft.endDate || null,
        position: draft.position || null,
        changeReason: draft.changeReason || null,
      }),
    onSuccess: () => {
      setAdding(false);
      setDraft({
        employmentType: "ICS",
        startDate: "",
        endDate: "",
        position: "",
        changeReason: "",
      });
      refresh();
    },
    onError: (e: Error) =>
      toast({ title: "Could not add period", description: e.message, variant: "destructive" }),
  });

  const removePeriod = useMutation({
    mutationFn: (id: number) => deleteEmploymentPeriod(id),
    onSuccess: refresh,
    onError: (e: Error) =>
      toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });

  const synthetic = periods?.some((p) => p.synthetic) ?? false;

  return (
    <Dialog open={employee != null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Employment History — {employee?.fullName}
          </DialogTitle>
          <DialogDescription className="text-xs">
            One record per person for their whole time here. A move from ICS or
            Intern to FTE is a new period below, not a second employee — that is
            what keeps their service length, training record and HSE
            certificates attached to one person.
          </DialogDescription>
        </DialogHeader>

        {synthetic && (
          <p className="text-[11px] rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2 text-amber-900 dark:text-amber-200">
            No periods were recorded for this employee, so the one below is
            inferred from their current record. Any change you make from now on
            is recorded properly; use <strong>Add earlier period</strong> to
            enter the ones that came before.
          </p>
        )}

        <div className="border rounded-lg overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Type</TableHead>
                <TableHead className="text-xs">Department</TableHead>
                <TableHead className="text-xs">Sub-Dept</TableHead>
                <TableHead className="text-xs">Position</TableHead>
                <TableHead className="text-xs">Grade</TableHead>
                <TableHead className="text-xs">From</TableHead>
                <TableHead className="text-xs">To</TableHead>
                <TableHead className="text-xs">Reason</TableHead>
                <TableHead className="text-xs w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-xs py-6 text-muted-foreground">
                    Loading…
                  </TableCell>
                </TableRow>
              )}
              {(periods ?? []).map((p, i) => (
                <TableRow key={p.id ?? `synthetic-${i}`}>
                  <TableCell className="text-xs">
                    <Badge variant="outline" className="text-[10px]">
                      {p.employmentType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{p.departmentName ?? "—"}</TableCell>
                  <TableCell className="text-xs">{p.subDepartmentName ?? "—"}</TableCell>
                  <TableCell className="text-xs">{p.position ?? "—"}</TableCell>
                  <TableCell className="text-xs">{p.gradeCode ?? "—"}</TableCell>
                  <TableCell className="text-xs">{p.startDate ?? "—"}</TableCell>
                  <TableCell className="text-xs">
                    {p.endDate ?? (
                      <span className="text-emerald-600 font-medium">Current</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">{p.changeReason ?? "—"}</TableCell>
                  <TableCell>
                    {p.id != null && (
                      <button
                        onClick={() => {
                          if (confirm("Delete this employment period?"))
                            removePeriod.mutate(p.id!);
                        }}
                        className="text-muted-foreground hover:text-destructive transition-colors"
                        title="Delete period"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {adding ? (
          <div className="border rounded-lg p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Type</Label>
                <Select
                  value={draft.employmentType}
                  onValueChange={(v) =>
                    setDraft({ ...draft, employmentType: v as EmploymentType })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">From</Label>
                <Input
                  type="date"
                  className="h-9"
                  value={draft.startDate}
                  onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">To</Label>
                <Input
                  type="date"
                  className="h-9"
                  value={draft.endDate}
                  onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                />
                <p className="text-[10px] text-muted-foreground">
                  Required — the current period is the one on their record.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Position</Label>
                <Input
                  className="h-9"
                  value={draft.position}
                  onChange={(e) => setDraft({ ...draft, position: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs">Reason</Label>
                <Select
                  value={draft.changeReason}
                  onValueChange={(v) => setDraft({ ...draft, changeReason: v })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_CHANGE_REASONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={
                  !draft.startDate || !draft.endDate || addPeriod.isPending
                }
                onClick={() => addPeriod.mutate()}
              >
                Add Period
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            {mayImport && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="w-4 h-4" /> Import periods
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setAdding(true)}
            >
              <Plus className="w-4 h-4" /> Add earlier period
            </Button>
          </div>
        )}

        {mayImport && (
          <EmploymentPeriodImportDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            onImported={() => {
              refresh();
              qc.invalidateQueries({ queryKey: ["hrms-employees"] });
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Bulk backfill of historical employment periods, for every employee at once
 * rather than the one whose history is open.
 *
 * A conversion history is usually reconstructed from an HR spreadsheet
 * covering the whole workforce, so scoping the import to one person would mean
 * opening it forty times. Each row names its own employee.
 */
function EmploymentPeriodImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported: () => void;
}) {
  const { data: employees } = useQuery({
    queryKey: ["hrms-employees-all"],
    // Exited staff included: their past periods are exactly what needs
    // backfilling, and the default list hides them.
    queryFn: () => listEmployees(true),
    enabled: open,
  });
  const { data: departments } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
    enabled: open,
  });
  const { data: subDepartments } = useQuery({
    queryKey: ["hrms-sub-departments"],
    queryFn: () => listSubDepartments(),
    enabled: open,
  });
  const { data: grades } = useQuery({
    queryKey: ["hrms-grades"],
    queryFn: listGrades,
    enabled: open,
  });

  // Full name is offered as a last resort and refuses to resolve when two
  // people share one, which is the whole reason the code column comes first.
  const employeeLookup = useMemo(
    () =>
      makeLookup(
        employees,
        (e) => [e.empCode, e.nric, e.fullName],
        "Employee",
      ),
    [employees],
  );
  const deptLookup = useMemo(
    () => makeLookup(departments, (d) => [d.name], "Department"),
    [departments],
  );
  const subDeptLookup = useMemo(
    () =>
      makeLookup(
        subDepartments,
        (sd) => [`${sd.departmentName} / ${sd.name}`, sd.name],
        "Sub-department",
      ),
    [subDepartments],
  );
  const gradeLookup = useMemo(
    () => makeLookup(grades, (g) => [g.code], "Grade"),
    [grades],
  );

  return (
    <SpreadsheetImportDialog
      title="Import Employment Periods"
      description="One row per closed period — the ICS or Intern term someone served before converting. The period they are in now lives on their employee record and is not imported; a row with no end date is rejected, because an employee can only have one open period."
      fileName="HRMS_Employment_Period_Import_Template"
      columns={EMPLOYMENT_PERIOD_IMPORT_COLUMNS}
      createRow={(v) =>
        createEmploymentPeriod(
          employeeLookup(v.employee as string, { required: true })!,
          {
            employmentType: v.employmentType as EmploymentType,
            startDate: v.startDate as string,
            endDate: v.endDate as string,
            departmentId: deptLookup(v.department as string),
            subDepartmentId: subDeptLookup(v.subDepartment as string),
            gradeId: gradeLookup(v.grade as string),
            position: (v.position as string) ?? null,
            changeReason: (v.changeReason as string) ?? null,
            remark: (v.remark as string) ?? null,
          },
        )
      }
      open={open}
      onOpenChange={onOpenChange}
      onImported={onImported}
    />
  );
}
