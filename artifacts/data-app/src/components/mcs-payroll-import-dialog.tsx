import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, PencilLine } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Import a Monthly Manpower worker's cost from the HR Payroll Summary.
 *
 * The counterpart of the hourly-rate calculator, and deliberately not the same
 * thing: a month of salary, statutory contributions and one-off adjustments is
 * not a figure an hourly rate can reconstruct, so on a Monthly Manpower SRF
 * the cost is taken from what HR actually keyed in rather than derived from
 * the sheet's hours.
 *
 * Only months that HR has already keyed something into for this worker are
 * offered — an empty month is not a cost of zero, it is an absence, and
 * offering it would let someone accept RM 0.00 as a real figure. The month the
 * sheet itself is on leads the list and is preselected, since that is nearly
 * always the one being claimed.
 *
 * Where there is nothing to import — HR has not run that month yet, or the
 * worker is backup manpower who was never quoted and is not on the roster at
 * all — the figure can be **typed here instead**. That is a source of its own,
 * not an invented payroll row: it is trusted the way an hourly rate is, it
 * counts towards this sheet's Final Cost, and it is never written back to the
 * HR ledger. The import stays the first offer wherever a real month exists.
 *
 * The trigger that opens this is `print:hidden`, like the calculator's: the
 * printed timesheet is the client's document and carries no cost.
 */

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

/** One month HR has payroll for, and what it cost the company. */
export interface PayrollMonthOption {
  year: number;
  month: number;
  /** basic + OT normal + OT Sun/PH + additions − deductions. */
  gross: number;
  /** Employer EPF + SOCSO + EIS + HRDF. */
  employerContributions: number;
  /** The two above. Never includes the employee's own deductions. */
  total: number;
  /** From HRMS ECS payroll: its review tag. Null for a month keyed in ODOS. */
  ecsStatus?: "reviewed" | "approved" | "rejected" | null;
}

/** What the lookup knows about one name written on the sheet. */
export interface PayrollWorkerLookup {
  name: string;
  /** Null when no manpower record answers to this name at all. */
  manpowerId: number | null;
  matchedName: string | null;
  position: string | null;
  status: string | null;
  /** Two people of this name under the same contract — worth saying. */
  ambiguous: boolean;
  months: PayrollMonthOption[];
}

/**
 * The month a worker's cost was taken from, as the sheet holds it.
 *
 * One shape for both routes, told apart by `kind`. An imported month names the
 * roster record it was read from and is re-read server-side; a hand-keyed one
 * names nobody, because there is nothing behind it — it is a figure someone
 * typed for a worker HR has no payroll row for, and it lives on this sheet
 * alone.
 */
export interface CostPick {
  kind: "payroll" | "manual";
  /** The roster record behind an imported month. Null on a hand-keyed one. */
  manpowerId: number | null;
  year: number;
  month: number;
  gross: number;
  employerContributions: number;
  total: number;
  /** Why it was keyed by hand. Manual only. */
  note: string | null;
}

export function money(n: number): string {
  return n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const monthLabel = (year: number, month: number): string =>
  `${MONTH_NAMES[month - 1] ?? month} ${year}`;

/** A money field that is empty while being typed, so 0 never blocks a key. */
function amount(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export default function McsPayrollImportDialog({
  open,
  onOpenChange,
  workerName,
  position,
  lookup,
  loading,
  sheetMonth,
  sheetYear,
  pick,
  onApply,
  onClear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerName: string;
  position: string;
  /** Null while the lookup is still loading, or if it failed. */
  lookup: PayrollWorkerLookup | null;
  loading: boolean;
  sheetMonth: number;
  sheetYear: number;
  /** What this worker already carries, so reopening shows their month. */
  pick: CostPick | null;
  onApply: (pick: CostPick) => void;
  /** Present only once this worker actually carries a cost. */
  onClear?: () => void;
}) {
  const [mode, setMode] = useState<"import" | "manual">("import");
  const [selected, setSelected] = useState<string | null>(null);
  const [gross, setGross] = useState("");
  const [employer, setEmployer] = useState("");
  const [note, setNote] = useState("");
  const [manualMonth, setManualMonth] = useState(sheetMonth);
  const [manualYear, setManualYear] = useState(sheetYear);

  const months = lookup?.months ?? [];
  const keyOf = (m: { year: number; month: number }) => `${m.year}-${m.month}`;
  const isSheetMonth = (m: { year: number; month: number }) =>
    m.year === sheetYear && m.month === sheetMonth;

  // Re-seeded each time it opens: this worker's own figures if they have any,
  // otherwise the month the sheet is on, otherwise the most recent payroll.
  // Switching workers must never leave the last one's choice on screen.
  useEffect(() => {
    if (!open) return;
    if (pick?.kind === "manual") {
      setMode("manual");
      setSelected(null);
      setGross(pick.gross ? String(pick.gross) : "");
      setEmployer(pick.employerContributions ? String(pick.employerContributions) : "");
      setNote(pick.note ?? "");
      setManualMonth(pick.month || sheetMonth);
      setManualYear(pick.year || sheetYear);
      return;
    }
    // Nothing to import means the hand-keyed form is the only thing on offer,
    // so it opens on it rather than on an empty list with a link under it.
    setMode(months.length === 0 ? "manual" : "import");
    setGross("");
    setEmployer("");
    setNote("");
    setManualMonth(sheetMonth);
    setManualYear(sheetYear);
    if (pick?.kind === "payroll") {
      setSelected(keyOf(pick));
      return;
    }
    const onSheetMonth = months.find(isSheetMonth);
    setSelected(
      onSheetMonth ? keyOf(onSheetMonth) : months[0] ? keyOf(months[0]) : null,
    );
    // Only on open, and once the months have arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, months.length]);

  const chosen = months.find((m) => keyOf(m) === selected) ?? null;
  const notInSystem = !loading && lookup != null && lookup.manpowerId == null;
  const noPayroll = !loading && lookup?.manpowerId != null && months.length === 0;

  const manualGross = amount(gross);
  const manualEmployer = amount(employer);
  const manualTotal = parseFloat((manualGross + manualEmployer).toFixed(2));

  /** The five years around the sheet's own — enough for a late or early month. */
  const yearOptions = useMemo(() => {
    const base = sheetYear;
    return [base + 1, base, base - 1, base - 2, base - 3];
  }, [sheetYear]);

  const canApply =
    mode === "manual"
      ? manualTotal > 0
      : chosen != null && lookup?.manpowerId != null;

  const apply = () => {
    if (mode === "manual") {
      if (manualTotal <= 0) return;
      onApply({
        kind: "manual",
        manpowerId: null,
        year: manualYear,
        month: manualMonth,
        gross: manualGross,
        employerContributions: manualEmployer,
        total: manualTotal,
        note: note.trim() === "" ? null : note.trim(),
      });
      return;
    }
    if (!chosen || lookup?.manpowerId == null) return;
    onApply({
      kind: "payroll",
      manpowerId: lookup.manpowerId,
      year: chosen.year,
      month: chosen.month,
      gross: chosen.gross,
      employerContributions: chosen.employerContributions,
      total: chosen.total,
      note: null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode === "manual" ? (
              <PencilLine className="w-4 h-4" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {mode === "manual" ? "Key in cost by hand" : "Import cost from payroll"}
          </DialogTitle>
          <DialogDescription>
            {workerName || "This worker"}
            {position ? ` — ${position}` : ""}.{" "}
            {mode === "manual"
              ? "Typed here and kept on this SRF only — nothing is written back to the HR Payroll Summary."
              : "The month is taken from the HR Payroll Summary."}{" "}
            It does not print, and nothing is billed until the cost is accepted
            under Final Claim.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {loading && (
            <p className="text-sm text-muted-foreground">
              Looking this name up in the manpower roster…
            </p>
          )}

          {/* The red case the sheet marks: nobody of this name exists. It does
              not block the hand-keyed form below — backup manpower who were
              never quoted and never registered still cost something — but it
              stays on screen, because an unrecognised name is as often a typo
              as it is a genuine extra worker. */}
          {notInSystem && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <div className="flex items-center gap-2 font-medium text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                This name does not exist in the system
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                No manpower record answers to “{workerName}”, so there is no
                payroll to import. If this is a typo, correct the name on the
                sheet. If they are backup manpower who were never quoted, key
                their cost in below.
              </p>
            </div>
          )}

          {noPayroll && (
            <div className="rounded-md border border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 p-3 text-sm">
              <div className="font-medium text-amber-800 dark:text-amber-400">
                No payroll has been keyed in for{" "}
                {lookup?.matchedName || workerName} yet
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                They are on the roster, but HR has not entered any month for
                them in the Payroll Summary. Key the cost in below, or wait for
                the month to be run and import it then.
              </p>
            </div>
          )}

          {lookup?.ambiguous && (
            <p className="text-xs text-amber-700 dark:text-amber-500">
              More than one worker on this contract is registered under this
              name — check that the figures below belong to the right person.
            </p>
          )}

          {mode === "import" && months.length > 0 && (
            <div className="rounded-md border divide-y">
              {months.map((m) => {
                const k = keyOf(m);
                const active = selected === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSelected(k)}
                    className={cn(
                      "w-full text-left px-3 py-2 flex items-start justify-between gap-3 transition-colors",
                      active ? "bg-primary/10" : "hover:bg-accent/50",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">
                          {monthLabel(m.year, m.month)}
                        </span>
                        {isSheetMonth(m) && (
                          <span className="rounded-sm bg-primary/15 text-primary px-1.5 py-0.5 text-[10px] font-medium">
                            This sheet’s month
                          </span>
                        )}
                        {m.ecsStatus && (
                          <span
                            className={cn(
                              "rounded-sm px-1.5 py-0.5 text-[10px] font-medium",
                              m.ecsStatus === "approved"
                                ? "bg-emerald-100 text-emerald-800"
                                : m.ecsStatus === "rejected"
                                  ? "bg-red-100 text-red-800"
                                  : "bg-blue-100 text-blue-800",
                            )}
                          >
                            ECS {m.ecsStatus === "approved" ? "Approved" : m.ecsStatus === "rejected" ? "Rejected" : "Reviewed"}
                          </span>
                        )}
                      </div>
                      {m.ecsStatus && m.ecsStatus !== "approved" && (
                        <div className="text-[11px] text-amber-700 mt-0.5">
                          {m.ecsStatus === "rejected"
                            ? "HRMS rejected this payroll. Pick it only if you know it stands."
                            : "Reviewed in HRMS but not yet approved. It may still change."}
                        </div>
                      )}
                      <div className="text-xs text-muted-foreground mt-0.5">
                        Gross RM {money(m.gross)} + employer contributions RM{" "}
                        {money(m.employerContributions)}
                      </div>
                    </div>
                    <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
                      RM {money(m.total)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {mode === "manual" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Month</Label>
                  <Select
                    value={String(manualMonth)}
                    onValueChange={(v) => setManualMonth(Number(v))}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTH_NAMES.map((n, i) => (
                        <SelectItem key={n} value={String(i + 1)}>
                          {n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Year</Label>
                  <Select
                    value={String(manualYear)}
                    onValueChange={(v) => setManualYear(Number(v))}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mcs-manual-gross">Gross wages (RM)</Label>
                <Input
                  id="mcs-manual-gross"
                  autoFocus
                  inputMode="decimal"
                  placeholder="0.00"
                  value={gross}
                  onChange={(e) => setGross(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mcs-manual-employer">
                  Employer contributions (RM)
                </Label>
                <Input
                  id="mcs-manual-employer"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={employer}
                  onChange={(e) => setEmployer(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  EPF, SOCSO, EIS and HRDF paid by the company. Leave at 0 if
                  the figure you have is already the whole cost.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mcs-manual-note">Note (optional)</Label>
                <Input
                  id="mcs-manual-note"
                  placeholder="e.g. backup manpower, not on the quotation"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              <div className="rounded-md border bg-muted/50 px-3 py-2 flex items-center justify-between">
                <span className="text-sm font-semibold">Total cost</span>
                <span className="text-sm font-semibold tabular-nums">
                  RM {money(manualTotal)}
                </span>
              </div>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Total cost is what the company spends — gross plus the employer’s
            EPF, SOCSO, EIS and HRDF. The worker’s own EPF, SOCSO, EIS and PCB
            come out of their gross rather than on top of it, so they are not
            counted here.
          </p>

          {/* The other route, always reachable. A month that HR has not run
              yet is the common reason to type a figure even when earlier
              months did import cleanly. */}
          {months.length > 0 && (
            <button
              type="button"
              onClick={() => setMode(mode === "manual" ? "import" : "manual")}
              className="text-xs text-primary hover:underline"
            >
              {mode === "manual"
                ? "← Pick a payroll month instead"
                : "The month you need isn’t listed? Key the cost in by hand →"}
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          {onClear ? (
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={onClear}
            >
              Remove from cost
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={!canApply} onClick={apply}>
              {mode === "manual" ? "Use this figure" : "Use this month"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
