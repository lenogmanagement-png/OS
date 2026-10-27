import { useEffect, useMemo, useState } from "react";
import { Calculator } from "lucide-react";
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

/**
 * What one worker's line on the MCS costs, from an hourly rate.
 *
 * The four figures it prices are the sheet's own totals, so a corrected hour
 * moves the cost with it — nothing is copied. Applying a rate here only
 * records the rate; the cost stays a working figure until someone accepts it
 * under the Final Claim, which is what locks it and rebuilds the invoice.
 *
 * The trigger that opens this is `print:hidden`: the printed timesheet is the
 * client's document and carries no cost.
 *
 * Not offered on a Support Services SoR, where cost comes from the HR payroll
 * summary rather than a rate.
 */

/** Hours in a full working day — the same 8 the MCS counts a weekday as. */
export const DEFAULT_HOURS_PER_DAY = 8;
/** Employment Act 1955 s.60A: overtime on a normal working day is 1.5×. */
export const DEFAULT_OT_MULTIPLIER = 1.5;
/** Rest day / public holiday work, the two the Sun & PH column merges. */
export const DEFAULT_SUN_PH_MULTIPLIER = 2;

/** The rate and multipliers a worker's cost is worked out from. */
export interface CostInput {
  period?: "normal" | "ta";
  hourlyRate: number;
  hoursPerDay: number;
  otMultiplier: number;
  sunPhMultiplier: number;
}

export interface CostCalculatorTotals {
  /** Full working days — the MCS's TOTAL DAYS for this worker. */
  workingDays: number;
  /** Loose normal hours: short days and Saturdays, which are not full days. */
  normal: number;
  /** Normal-day overtime hours. */
  ot: number;
  /** Sunday and public-holiday overtime hours. */
  sunPh: number;
}

export function costOf(input: CostInput, totals: CostCalculatorTotals): number {
  const r = input.hourlyRate;
  return round2(
    totals.workingDays * input.hoursPerDay * r +
      totals.normal * r +
      totals.ot * r * input.otMultiplier +
      totals.sunPh * r * input.sunPhMultiplier,
  );
}

export function round2(n: number): number {
  return parseFloat(n.toFixed(2));
}

export function money(n: number): string {
  return n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** A field that is empty while being typed, so `0` never blocks a keystroke. */
function num(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export default function McsCostCalculatorDialog({
  open,
  onOpenChange,
  workerName,
  position,
  totals: normalTotals,
  taTotals,
  allowTaPeriod = false,
  input,
  onApply,
  onClear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerName: string;
  position: string;
  totals: CostCalculatorTotals;
  taTotals?: CostCalculatorTotals;
  allowTaPeriod?: boolean;
  /** What this worker already has, or the last rate used, to start from. */
  input: CostInput;
  onApply: (input: CostInput) => void;
  /** Present only once this worker actually carries a rate. */
  onClear?: () => void;
}) {
  const [period, setPeriod] = useState<"normal" | "ta">("normal");
  const [rate, setRate] = useState("");
  const [hoursPerDay, setHoursPerDay] = useState("");
  const [otMultiplier, setOtMultiplier] = useState("");
  const [sunPhMultiplier, setSunPhMultiplier] = useState("");

  // Re-seeded each time it opens, so switching workers shows that worker's
  // rate rather than whatever the last one was left on.
  useEffect(() => {
    if (!open) return;
    setPeriod(allowTaPeriod ? input.period ?? "normal" : "normal");
    setRate(input.hourlyRate ? String(input.hourlyRate) : "");
    setHoursPerDay(String(input.period === "ta" ? DEFAULT_HOURS_PER_DAY : input.hoursPerDay));
    setOtMultiplier(String(input.otMultiplier));
    setSunPhMultiplier(String(input.sunPhMultiplier));
    // Only on open: typing must not be overwritten by a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isTa = allowTaPeriod && period === "ta";
  const totals = isTa && taTotals ? taTotals : normalTotals;
  const current: CostInput = {
    period: isTa ? "ta" : "normal",
    hourlyRate: num(rate),
    hoursPerDay: isTa ? 11 : num(hoursPerDay, DEFAULT_HOURS_PER_DAY),
    otMultiplier: num(otMultiplier, DEFAULT_OT_MULTIPLIER),
    sunPhMultiplier: isTa ? 2 : num(sunPhMultiplier, DEFAULT_SUN_PH_MULTIPLIER),
  };

  const lines = useMemo(() => {
    const r = current.hourlyRate;
    return [
      {
        label: "Working days",
        qty: totals.workingDays,
        unit: "day",
        basis: `${current.hoursPerDay} h × RM ${money(r)}`,
        amount: totals.workingDays * current.hoursPerDay * r,
      },
      {
        label: "Normal hours",
        qty: totals.normal,
        unit: "h",
        basis: `RM ${money(r)}`,
        amount: totals.normal * r,
      },
      {
        label: "Normal OT",
        qty: totals.ot,
        unit: "h",
        basis: `RM ${money(r)} × ${current.otMultiplier}`,
        amount: totals.ot * r * current.otMultiplier,
      },
      {
        label: isTa ? "Sunday / PH hours" : "Sun / PH OT",
        qty: totals.sunPh,
        unit: "h",
        basis: `RM ${money(r)} × ${current.sunPhMultiplier}`,
        amount: totals.sunPh * r * current.sunPhMultiplier,
      },
    ];
  }, [current.hourlyRate, current.hoursPerDay, current.otMultiplier, current.sunPhMultiplier, totals, isTa]);

  const total = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const nothingLogged =
    totals.workingDays === 0 &&
    totals.normal === 0 &&
    totals.ot === 0 &&
    totals.sunPh === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calculator className="w-4 h-4" />
            Pre-calculate cost
          </DialogTitle>
          <DialogDescription>
            {workerName || "This worker"}
            {position ? ` — ${position}` : ""}. Priced from the hours already on
            this sheet. It does not print, and nothing is billed until the cost
            is accepted under Final Claim.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {allowTaPeriod && (
            <div className="space-y-2">
              <Label>Costing period</Label>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Costing period">
                {(["normal", "ta"] as const).map((value) => (
                  <Button key={value} type="button" variant={period === value ? "default" : "outline"}
                    aria-pressed={period === value} onClick={() => setPeriod(value)}>
                    {value === "normal" ? "Normal Period" : "TA Period"}
                  </Button>
                ))}
              </div>
              {isTa && <p className="text-xs text-muted-foreground">
                Full weekdays and Saturdays: 11 hours/day. Worked Sundays/PH: 11 hours at 2.0×.
                Costed OT excludes the first 3 hours each weekday and first 5 hours each Saturday.
              </p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="mcs-calc-rate">Normal hourly rate (RM)</Label>
            <Input
              id="mcs-calc-rate"
              autoFocus
              inputMode="decimal"
              placeholder="0.00"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="mcs-calc-hpd" className="text-xs">
                Hours / day
              </Label>
              <Input
                id="mcs-calc-hpd"
                inputMode="decimal"
                value={isTa ? "11" : hoursPerDay}
                disabled={isTa}
                onChange={(e) => setHoursPerDay(e.target.value)}
                className="h-8"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcs-calc-ot" className="text-xs">
                OT ×
              </Label>
              <Input
                id="mcs-calc-ot"
                inputMode="decimal"
                value={otMultiplier}
                onChange={(e) => setOtMultiplier(e.target.value)}
                className="h-8"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcs-calc-sunph" className="text-xs">
                Sun / PH ×
              </Label>
              <Input
                id="mcs-calc-sunph"
                inputMode="decimal"
                value={isTa ? "2" : sunPhMultiplier}
                disabled={isTa}
                onChange={(e) => setSunPhMultiplier(e.target.value)}
                className="h-8"
              />
            </div>
          </div>

          <div className="rounded-md border">
            <table className="w-full text-sm">
              <tbody>
                {lines.map((l) => (
                  <tr key={l.label} className="border-b last:border-b-0">
                    <td className="px-3 py-2">
                      <div className="font-medium">{l.label}</div>
                      <div className="text-xs text-muted-foreground">
                        {l.qty} {l.unit}
                        {l.qty === 1 || l.unit !== "day" ? "" : "s"} · {l.basis}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      RM {money(l.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-muted/50 font-semibold">
                  <td className="px-3 py-2">Total cost</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    RM {money(total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {nothingLogged && (
            <p className="text-xs text-muted-foreground">
              This worker has no days or hours on the sheet yet, so every line
              is zero.
            </p>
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
            <Button
              disabled={current.hourlyRate <= 0}
              onClick={() => onApply(current)}
            >
              Use this rate
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
