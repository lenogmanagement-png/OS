import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, Check, AlertTriangle, ShieldCheck, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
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
  listLinkSuggestions,
  getLinkStatus,
  applyLink,
  listEmployees,
  LINK_TARGET_LABEL,
  type LinkTarget,
} from "@/lib/hrms-api";

function Bar({
  label,
  linked,
  total,
}: {
  label: string;
  linked: number;
  total: number;
}) {
  const pct = total > 0 ? Math.round((linked / total) * 100) : 0;
  return (
    <div className="bg-card border rounded-lg p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
          {label}
        </p>
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {linked}/{total}
        </span>
      </div>
      <p className="text-xl font-bold mt-0.5 tabular-nums">{pct}%</p>
      <div className="h-1.5 rounded bg-muted mt-1.5 overflow-hidden">
        <div
          className="h-full bg-primary rounded"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function HrmsLinkingPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [manual, setManual] = useState<Record<string, string>>({});

  const { data: status } = useQuery({
    queryKey: ["hrms-link-status"],
    queryFn: getLinkStatus,
  });
  const { data: suggestions, isLoading } = useQuery({
    queryKey: ["hrms-link-suggestions"],
    queryFn: listLinkSuggestions,
  });
  const { data: employees } = useQuery({
    queryKey: ["hrms-employees"],
    queryFn: () => listEmployees(),
  });

  const linkMutation = useMutation({
    mutationFn: ({
      target,
      targetId,
      employeeId,
    }: {
      target: LinkTarget;
      targetId: number;
      employeeId: number | null;
    }) => applyLink(target, targetId, employeeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hrms-link-status"] });
      qc.invalidateQueries({ queryKey: ["hrms-link-suggestions"] });
      toast({ title: "Link applied" });
    },
    onError: (e: Error) =>
      toast({ title: "Could not link", description: e.message, variant: "destructive" }),
  });

  const grouped = useMemo(() => {
    const m: Record<string, typeof suggestions> = {};
    (suggestions ?? []).forEach((s) => {
      (m[s.target] ??= [] as never)!.push(s as never);
    });
    return m;
  }, [suggestions]);

  const totalUnlinked = useMemo(() => {
    if (!status) return 0;
    return (
      status.hse_total -
      status.hse_linked +
      (status.mu_total - status.mu_linked) +
      (status.mp_total - status.mp_linked)
    );
  }, [status]);

  return (
    <div className="p-6 space-y-5 max-w-[1500px] mx-auto">
      <div className="flex items-center gap-2 flex-wrap">
        <Link2 className="w-5 h-5 text-primary" />
        <h1 className="text-lg font-semibold">Record Linking</h1>
        <Badge variant="outline" className="text-[10px]">
          HRMS
        </Badge>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs">
        <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
        <div>
          <p className="font-medium">Nothing is linked automatically</p>
          <p className="text-muted-foreground mt-0.5">
            Matching people across systems on a name is unreliable — two staff
            can share a name, and the same person is often spelled differently
            in each system. An NRIC match is exact and shown as high confidence;
            a name match is a suggestion only. Every link is applied by a person,
            one at a time, and can be undone.
          </p>
        </div>
      </div>

      {status && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Bar
            label="HSE Registry"
            linked={status.hse_linked}
            total={status.hse_total}
          />
          <Bar
            label="Worker Portal"
            linked={status.mu_linked}
            total={status.mu_total}
          />
          <Bar
            label="Contract Manpower"
            linked={status.mp_linked}
            total={status.mp_total}
          />
          <div className="bg-card border rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
              Employees Without NRIC
            </p>
            <p
              className={`text-xl font-bold mt-0.5 tabular-nums ${
                status.employees_without_nric > 0 ? "text-amber-600" : ""
              }`}
            >
              {status.employees_without_nric}
            </p>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              of {status.employees} active
            </p>
          </div>
        </div>
      )}

      {status && status.employees_without_nric > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-amber-900 dark:text-amber-200">
              NRIC is the only reliable way to match a person across modules
            </p>
            <p className="text-amber-800/80 dark:text-amber-300/80 mt-0.5">
              {status.employees_without_nric} of {status.employees} employees
              have none recorded. Until they do, only name-based suggestions are
              possible — and those need checking one by one. Adding NRICs in the
              Employee Directory is what makes this automatic and trustworthy.
            </p>
          </div>
        </div>
      )}

      {!isLoading && (suggestions?.length ?? 0) === 0 && (
        <div className="border rounded-lg p-6 text-center">
          <Info className="w-5 h-5 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-medium">No suggested links</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-lg mx-auto">
            No record in the HSE registry, worker portal or contract manpower
            matches an employee by NRIC or by name.
            {totalUnlinked > 0 && (
              <>
                {" "}
                There {totalUnlinked === 1 ? "is" : "are"} still {totalUnlinked}{" "}
                unlinked record{totalUnlinked === 1 ? "" : "s"} — use the manual
                picker below to attach any that are real people.
              </>
            )}
          </p>
        </div>
      )}

      {Object.entries(grouped).map(([target, rows]) => (
        <div key={target} className="border rounded-lg overflow-hidden">
          <div className="px-3 py-2 border-b bg-muted/40">
            <h3 className="text-xs font-semibold">
              {LINK_TARGET_LABEL[target as LinkTarget]}
            </h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Record</TableHead>
                <TableHead className="text-xs">Suggested Employee</TableHead>
                <TableHead className="text-xs">Matched On</TableHead>
                <TableHead className="text-xs w-24"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((s) => (
                <TableRow key={`${s.target}-${s.target_id}-${s.employee_id}`}>
                  <TableCell className="text-xs font-medium">
                    {s.target_name ?? "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {s.full_name}
                    <span className="text-muted-foreground font-mono ml-1">
                      ({s.emp_code})
                    </span>
                  </TableCell>
                  <TableCell className="text-xs">
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        s.matched_on === "nric"
                          ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
                          : "border-amber-500/40 text-amber-700 dark:text-amber-400"
                      }`}
                    >
                      {s.matched_on === "nric" ? "NRIC — exact" : "Name — check"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px] gap-1"
                      onClick={() =>
                        linkMutation.mutate({
                          target: s.target,
                          targetId: s.target_id,
                          employeeId: s.employee_id,
                        })
                      }
                    >
                      <Check className="w-3 h-3" /> Link
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}

      {/* Manual attach — the only route when a record has no NRIC and the
          name doesn't match, which is every record in this system today. */}
      <div className="border rounded-lg overflow-hidden">
        <div className="px-3 py-2 border-b bg-muted/40">
          <h3 className="text-xs font-semibold">Manual Link</h3>
        </div>
        <div className="p-3 text-xs text-muted-foreground">
          Pick an employee for any unlinked record. Use this where the names
          genuinely differ between systems.
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">Module</TableHead>
              <TableHead className="text-xs">Record ID</TableHead>
              <TableHead className="text-xs">Employee</TableHead>
              <TableHead className="text-xs w-24"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(["hse_manpower", "manpower_users", "manpower"] as LinkTarget[]).map(
              (t) => (
                <TableRow key={t}>
                  <TableCell className="text-xs">{LINK_TARGET_LABEL[t]}</TableCell>
                  <TableCell>
                    <input
                      type="number"
                      placeholder="id"
                      className="h-8 w-20 rounded border border-input bg-background px-2 text-xs"
                      value={manual[`${t}-id`] ?? ""}
                      onChange={(e) =>
                        setManual({ ...manual, [`${t}-id`]: e.target.value })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Select
                      value={manual[`${t}-emp`] ?? ""}
                      onValueChange={(v) =>
                        setManual({ ...manual, [`${t}-emp`]: v })
                      }
                    >
                      <SelectTrigger className="h-8 w-64 text-xs">
                        <SelectValue placeholder="Select employee…" />
                      </SelectTrigger>
                      <SelectContent>
                        {(employees ?? []).map((e) => (
                          <SelectItem key={e.id} value={String(e.id)}>
                            {e.empCode} — {e.fullName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-[10px]"
                      disabled={!manual[`${t}-id`] || !manual[`${t}-emp`]}
                      onClick={() =>
                        linkMutation.mutate({
                          target: t,
                          targetId: Number(manual[`${t}-id`]),
                          employeeId: Number(manual[`${t}-emp`]),
                        })
                      }
                    >
                      Link
                    </Button>
                  </TableCell>
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
