import { useState, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, UserMinus, Search, Users, Link2 } from "lucide-react";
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
  listEmployees,
  listDepartments,
  listGrades,
  createEmployee,
  updateEmployee,
  exitEmployee,
  listMissingNric,
  type Employee,
} from "@/lib/hrms-api";

const EMPLOYMENT_TYPES = ["FTE", "ICS", "Intern"] as const;
const GENDERS = ["Male", "Female"] as const;
const LOCATIONS = [
  "Labuan",
  "Sabah",
  "Negeri Sembilan",
  "Selangor",
  "Perak",
] as const;

const formSchema = z.object({
  empCode: z.string().min(1, "Required"),
  fullName: z.string().min(1, "Required"),
  nric: z.string().optional().nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.enum(GENDERS).optional().nullable(),
  education: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  gradeId: z.string().optional().nullable(),
  position: z.string().optional().nullable(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  location: z.string().optional().nullable(),
  joinDate: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
});
type FormValues = z.infer<typeof formSchema>;

const EMPTY: FormValues = {
  empCode: "",
  fullName: "",
  nric: "",
  dateOfBirth: "",
  gender: null,
  education: "",
  departmentId: null,
  gradeId: null,
  position: "",
  employmentType: "FTE",
  location: "",
  joinDate: "",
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

export default function HrmsEmployeesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("__all__");
  const [typeFilter, setTypeFilter] = useState("__all__");

  const { data: employees, isLoading } = useQuery({
    queryKey: ["hrms-employees"],
    queryFn: () => listEmployees(),
  });
  const { data: departments } = useQuery({
    queryKey: ["hrms-departments"],
    queryFn: listDepartments,
  });
  const { data: grades } = useQuery({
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
    mutationFn: ({ id, input }: { id: number; input: Partial<FormValues> }) =>
      updateEmployee(id, clean(input) as never),
    onSuccess: () => {
      invalidate();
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
    reset(EMPTY);
    setOpen(true);
  }

  function openEdit(e: Employee) {
    setEditing(e);
    reset({
      empCode: e.empCode,
      fullName: e.fullName,
      nric: e.nric ?? "",
      dateOfBirth: e.dateOfBirth ?? "",
      gender: e.gender,
      education: e.education ?? "",
      departmentId: e.departmentId ? String(e.departmentId) : null,
      gradeId: e.gradeId ? String(e.gradeId) : null,
      position: e.position ?? "",
      employmentType: e.employmentType,
      location: e.location ?? "",
      joinDate: e.joinDate ?? "",
      email: e.email ?? "",
      phone: e.phone ?? "",
    });
    setOpen(true);
  }

  function onSubmit(v: FormValues) {
    const payload = {
      ...clean(v),
      departmentId: v.departmentId ? Number(v.departmentId) : null,
      gradeId: v.gradeId ? Number(v.gradeId) : null,
    } as never;
    if (editing) updateMutation.mutate({ id: editing.id, input: payload });
    else createMutation.mutate(payload);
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
        <Button onClick={openNew} size="sm" className="gap-1.5">
          <Plus className="w-4 h-4" /> Add Employee
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiTile label="Total Headcount" value={kpis.total} />
        <KpiTile label="FTE" value={kpis.fte} />
        <KpiTile label="ICS" value={kpis.ics} />
        <KpiTile label="Intern" value={kpis.intern} />
        <KpiTile label="Average Age" value={kpis.avgAge} />
      </div>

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
              <TableHead className="text-xs">Position</TableHead>
              <TableHead className="text-xs">Grade</TableHead>
              <TableHead className="text-xs">Type</TableHead>
              <TableHead className="text-xs">Location</TableHead>
              <TableHead className="text-xs text-right">Age</TableHead>
              <TableHead className="text-xs">Joined</TableHead>
              <TableHead className="text-xs w-20"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-xs py-8 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-xs py-8 text-muted-foreground">
                  No employees match these filters.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs font-mono">{e.empCode}</TableCell>
                <TableCell className="text-xs font-medium">{e.fullName}</TableCell>
                <TableCell className="text-xs">{e.departmentName ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.position ?? "—"}</TableCell>
                <TableCell className="text-xs">{e.gradeCode ?? "—"}</TableCell>
                <TableCell className="text-xs">
                  <Badge variant="outline" className="text-[10px]">
                    {e.employmentType}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">{e.location ?? "—"}</TableCell>
                <TableCell className="text-xs text-right tabular-nums">
                  {e.age ?? "—"}
                </TableCell>
                <TableCell className="text-xs">{e.joinDate ?? "—"}</TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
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
              <Field label="Education">
                <Input {...register("education")} placeholder="Mechanical Engineer" className="h-9" />
              </Field>
              <Field label="Department">
                <Select
                  value={watch("departmentId") ?? ""}
                  onValueChange={(v) => setValue("departmentId", v, { shouldDirty: true })}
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
              <Field label="Grade" hint="Drives the payroll band">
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
                  value={watch("employmentType")}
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
              <Field label="Location">
                <Select
                  value={watch("location") ?? ""}
                  onValueChange={(v) => setValue("location", v, { shouldDirty: true })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {LOCATIONS.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Join Date">
                <Input type="date" {...register("joinDate")} className="h-9" />
              </Field>
              <Field label="Email">
                <Input type="email" {...register("email")} className="h-9" />
              </Field>
              <Field label="Phone">
                <Input {...register("phone")} className="h-9" />
              </Field>
            </div>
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
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && !error && (
        <p className="text-[10px] text-muted-foreground">{hint}</p>
      )}
      {error && <p className="text-[10px] text-destructive">{error}</p>}
    </div>
  );
}
