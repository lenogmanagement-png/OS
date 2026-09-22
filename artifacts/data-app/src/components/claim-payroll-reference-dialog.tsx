/**
 * "Refer to Payroll Summary" — pulling one month of HR payroll onto a
 * worker's Support Services claim lines.
 *
 * Two steps on purpose. The first lists only the months this worker actually
 * has payroll figures in; the second shows what those figures are and what
 * they will do to the claim, and nothing is written until Proceed is pressed.
 * The claim is what a client is billed, so the figures reaching it should be
 * ones a person has looked at.
 */
import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, Loader2, TriangleAlert } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { fetchStatutoryEstimate, statutoryEstimateKey } from "@/lib/statutory-api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  getPayrollMonthsForWorker,
  applyPayrollMonth,
  bandLabel,
  epfBasis,
  eisBasis,
  type PayrollReferenceMonth,
} from "@/lib/support-services-claim-api";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One figure, with what it is going to become on the claim beside it. */
function Row({
  label,
  value,
  hint,
  strong,
}: {
  label: string;
  value: number;
  hint?: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 py-1",
        strong && "border-border border-t pt-2 font-semibold",
      )}
    >
      <span className={cn("text-sm", !strong && "text-muted-foreground")}>
        {label}
        {hint && <span className="text-muted-foreground ml-1.5 text-xs">{hint}</span>}
      </span>
      <span className="text-sm tabular-nums">{money(value)}</span>
    </div>
  );
}

export function ClaimPayrollReferenceDialog({
  open,
  onOpenChange,
  contractId,
  worker,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contractId: number;
  worker: string;
  onApplied: () => void;
}) {
  const { toast } = useToast();
  const [chosen, setChosen] = useState<PayrollReferenceMonth | null>(null);
  /**
   * The HR deduction items ticked to come off the Basic Salary, by position.
   * None by default: HR's list can hold an advance or a loan repayment,
   * which is not a cut to the salary the client is billed for.
   */
  const [picked, setPicked] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!open) setChosen(null);
  }, [open]);
  useEffect(() => setPicked(new Set()), [chosen]);

  const pickedDeduction = chosen
    ? [...picked].reduce((t, i) => t + Math.abs(Number(chosen.deductions[i]?.amount) || 0), 0)
    : 0;
  const netBasic = chosen ? Math.max(0, chosen.basicSalary - pickedDeduction) : 0;
  const ot = chosen ? chosen.otNormal + chosen.otSunPh : 0;

  // The claim's Statutory Contribution is worked on the salary after the
  // deduction, so once one is ticked the preview asks for that figure —
  // the claim's own rule too: no Basic Salary, no contribution on OT alone.
  const netStatutory = useQuery({
    queryKey: statutoryEstimateKey(netBasic, netBasic > 0 ? ot : 0, chosen?.claimStatutory.age ?? null),
    queryFn: () =>
      fetchStatutoryEstimate({
        basic: netBasic,
        ot: netBasic > 0 ? ot : 0,
        age: chosen?.claimStatutory.age ?? null,
      }),
    enabled: !!chosen && pickedDeduction > 0,
  });
  const statutoryTotal =
    pickedDeduction > 0
      ? netBasic > 0
        ? netStatutory.data?.total ?? null
        : 0
      : chosen?.claimStatutory.total ?? 0;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["claim-payroll-months", contractId, worker],
    queryFn: () => getPayrollMonthsForWorker(contractId, worker),
    enabled: open,
  });

  const apply = useMutation({
    mutationFn: (m: PayrollReferenceMonth) =>
      // A month with no HR deductions leaves the claim's own deduction alone;
      // otherwise the ticked items (none ticked = nothing) replace it.
      applyPayrollMonth(
        contractId,
        worker,
        m.year,
        m.month,
        m.deductions.length > 0 ? [...picked] : undefined,
      ),
    onSuccess: (res) => {
      onApplied();
      onOpenChange(false);
      const where = `${MONTH_NAMES[res.source.month - 1]} ${res.source.year}`;
      toast({
        title: `${worker} — ${where} applied`,
        description: res.missing.length
          ? `Updated ${res.applied.length} line(s). No claim line for: ${res.missing.join(", ")}.`
          : `Updated ${res.applied.length} line(s). Statutory Contribution recalculated.`,
        variant: res.missing.length ? "destructive" : undefined,
      });
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not apply the payroll month",
        description: reason(e),
        variant: "destructive",
      }),
  });

  const months = data?.months ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {chosen
              ? `${MONTH_NAMES[chosen.month - 1]} ${chosen.year} — ${worker}`
              : `Refer to Payroll Summary — ${worker}`}
          </DialogTitle>
          <DialogDescription>
            {chosen
              ? "Check the figures below. Nothing is written until you proceed."
              : "Months this worker has payroll figures keyed in for."}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="text-muted-foreground flex items-center gap-2 py-10 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Looking for payroll months…
          </div>
        ) : error ? (
          <div className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-3 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <TriangleAlert className="h-4 w-4" /> Could not load the months
            </div>
            <p className="text-muted-foreground text-xs">{reason(error)}</p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : chosen ? (
          <div className="space-y-3">
            <div className="rounded-md border p-3">
              <Row label="Basic Salary" value={chosen.basicSalary} />
              {pickedDeduction > 0 && (
                <>
                  <Row label="Less deduction" value={-pickedDeduction} hint="ticked below" />
                  <Row label="Basic Salary claimed" value={netBasic} />
                </>
              )}
              <Row label="Normal OT Hours" value={chosen.otNormal} />
              <Row label="Sun/PH OT Hours" value={chosen.otSunPh} />
              {statutoryTotal == null ? (
                <div className="text-muted-foreground flex items-center justify-between py-1 text-sm">
                  Statutory Contribution
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </div>
              ) : (
                <Row
                  label="Statutory Contribution"
                  value={statutoryTotal}
                  hint={pickedDeduction > 0 ? "on the salary after deduction" : "recalculated"}
                />
              )}
              <Row
                label="Applied to this claim"
                value={netBasic + ot + (statutoryTotal ?? 0)}
                strong
              />
            </div>

            {/* HR's deductions for the month, each one a choice. Only ticked
                items come off the Basic Salary, and they replace whatever
                deduction the claim line had. */}
            {chosen.deductions.length > 0 && (
              <div className="rounded-md border p-3">
                <p className="text-sm font-medium">Deductions to bring across</p>
                <p className="text-muted-foreground mb-2 text-xs">
                  Tick the ones that reduce the salary being billed (unpaid leave, say). Leave
                  out advances and loan repayments. What you tick replaces the claim's current
                  deduction — tick nothing and the claim's deduction becomes 0.
                </p>
                <div className="space-y-1.5">
                  {chosen.deductions.map((d, i) => (
                    <label
                      key={i}
                      className="flex cursor-pointer items-center justify-between gap-3 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <Checkbox
                          checked={picked.has(i)}
                          onCheckedChange={(v) =>
                            setPicked((prev) => {
                              const next = new Set(prev);
                              if (v) next.add(i);
                              else next.delete(i);
                              return next;
                            })
                          }
                        />
                        {d.label || "(no description)"}
                      </span>
                      <span className="tabular-nums">{money(Math.abs(Number(d.amount) || 0))}</span>
                    </label>
                  ))}
                </div>
                {pickedDeduction > chosen.basicSalary && (
                  <p className="text-destructive mt-2 text-xs">
                    The ticked deductions come to more than the Basic Salary.
                  </p>
                )}
              </div>
            )}

            {pickedDeduction === 0 && (
            <div className="text-muted-foreground space-y-1 text-xs">
              <p className="text-foreground font-medium">
                How the Statutory Contribution was reached
              </p>
              <p>{epfBasis(chosen.claimStatutory)}</p>
              <p>
                SOCSO Act 4 Category {chosen.claimStatutory.socsoCategory}{" "}
                {bandLabel(chosen.claimStatutory.socsoBand)} on{" "}
                {money(chosen.claimStatutory.cappedWages)} ={" "}
                {money(chosen.claimStatutory.socso)}
              </p>
              <p>{eisBasis(chosen.claimStatutory)}</p>
            </div>
            )}

            {/*
              The claim bills the published-table figure, not what HR remitted.
              Where the two differ the difference is shown rather than hidden —
              it is the one thing a person checking this screen would want to
              know, and there is no way to see it anywhere else.
            */}
            {statutoryTotal != null &&
              Math.abs(chosen.payrollEmployer.total - statutoryTotal) >= 0.01 && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                <div className="flex items-start gap-2">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <div className="space-y-1">
                    <p>
                      HR's payroll recorded employer contributions of{" "}
                      <strong>{money(chosen.payrollEmployer.total)}</strong> for this
                      month (EPF {money(chosen.payrollEmployer.epf)}, SOCSO{" "}
                      {money(chosen.payrollEmployer.socso)}, EIS{" "}
                      {money(chosen.payrollEmployer.eis)}, HRDF{" "}
                      {money(chosen.payrollEmployer.hrdf)}).
                    </p>
                    <p className="text-muted-foreground">
                      The claim bills {money(statutoryTotal ?? 0)} — EPF, SOCSO
                      and EIS read off the published tables, with no HRDF. That is what
                      the claim has always billed; only Basic Salary, OT and any
                      ticked deductions are being brought across.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {chosen.additionsTotal > 0 && (
              <p className="text-muted-foreground text-xs">
                This payroll month also carries additions of{" "}
                {money(chosen.additionsTotal)}. The claim has no line for them, so they
                are not brought across.
              </p>
            )}
          </div>
        ) : !data?.matched ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {worker} is not on this contract's manpower roster, so there is no payroll
            to refer to.
          </p>
        ) : months.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            No payroll month has been keyed in for {worker} yet. Fill one in under HR
            Contract Administration → Payroll Summary first.
          </p>
        ) : (
          <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
            {months.map((m) => (
              <button
                key={`${m.year}-${m.month}-${m.manpowerId}`}
                type="button"
                onClick={() => setChosen(m)}
                className="hover:border-primary/50 hover:bg-accent/40 flex w-full items-center justify-between gap-3 rounded-md border p-2.5 text-left transition-colors"
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <CalendarDays className="text-muted-foreground h-3.5 w-3.5" />
                  {MONTH_NAMES[m.month - 1]} {m.year}
                </span>
                <span className="text-muted-foreground text-xs tabular-nums">
                  Basic {money(m.basicSalary)} · OT{" "}
                  {money(m.otNormal + m.otSunPh)}
                  {m.importedFrom ? " · from PDF" : ""}
                </span>
              </button>
            ))}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {chosen ? (
            <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Other months
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {chosen && (
              <Button
                onClick={() => apply.mutate(chosen)}
                disabled={apply.isPending || pickedDeduction > chosen.basicSalary}
              >
                {apply.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Proceed
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
