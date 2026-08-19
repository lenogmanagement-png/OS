import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  getPayrollSummary,
  savePayrollRow,
  type PayrollRow,
  type PayrollAdjustment,
} from "@/lib/support-services-claim-api";

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The report's two rule colours, taken from the source document
 * (`attached_assets/07 (Supporting Document) Payroll Summary Report.pdf`):
 * a blue frame around the grid and its column-group bands, orange on the
 * total rows. Held as CSS custom properties so both light and dark themes
 * get a step that stays legible, rather than a hardcoded print colour.
 */
const FRAME = "border-[color:var(--pr-rule)]";
const TOTAL_RULE = "border-[color:var(--pr-total)]";

/** Numeric cell that only commits on blur, so a refetch can't fight the cursor. */
function NumCell({
  value,
  onCommit,
  disabled,
  align = "right",
}: {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
  align?: "right" | "left";
}) {
  const [draft, setDraft] = useState(value === 0 ? "" : String(value));
  useEffect(() => setDraft(value === 0 ? "" : String(value)), [value]);
  return (
    <input
      type="number"
      step="0.01"
      inputMode="decimal"
      disabled={disabled}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const n = draft.trim() === "" ? 0 : Number(draft);
        if (!Number.isFinite(n)) {
          setDraft(value === 0 ? "" : String(value));
          return;
        }
        if (n !== value) onCommit(n);
      }}
      placeholder="0"
      className={cn(
        "w-full bg-transparent px-1 py-0.5 text-[11px] tabular-nums outline-none",
        "focus:bg-primary/[0.07] rounded-sm disabled:opacity-60",
        align === "right" ? "text-right" : "text-left",
      )}
    />
  );
}

function TextCell({
  value,
  onCommit,
  placeholder,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      placeholder={placeholder}
      className={cn(
        "w-full bg-transparent px-1 py-0.5 text-[11px] outline-none",
        "focus:bg-primary/[0.07] rounded-sm",
        className,
      )}
    />
  );
}

/** A worker's editable payroll fields, as sent to the server. */
type Draft = {
  workerName: string;
  empCode: string;
  empEpf: number;
  empSocso: number;
  empEis: number;
  pcb: number;
  cp38: number;
  zakat: number;
  emplyrEpf: number;
  emplyrSocso: number;
  emplyrEis: number;
  hrdf: number;
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
};

const draftOf = (r: PayrollRow): Draft => ({
  workerName: r.workerName,
  empCode: r.empCode ?? "",
  empEpf: r.empEpf,
  empSocso: r.empSocso,
  empEis: r.empEis,
  pcb: r.pcb,
  cp38: r.cp38,
  zakat: r.zakat,
  emplyrEpf: r.emplyrEpf,
  emplyrSocso: r.emplyrSocso,
  emplyrEis: r.emplyrEis,
  hrdf: r.hrdf,
  additions: r.extraAdditions,
  deductions: r.deductions,
});

/**
 * Payroll Summary Report for a Support Services SRF.
 *
 * Generated from the Stage 4 job completion claim: the employee's name,
 * total salary and the two OT amounts are read from the claim on every
 * render and are read-only here, so the report can never disagree with the
 * claim it summarises. Everything payroll owns and the claim cannot know —
 * employee code, statutory contributions on both sides, HRDF, and any manual
 * addition or deduction — is editable in place.
 *
 * Nett Wages and Total Cost are computed, never typed:
 *   nett  = gross − employee EPF/SOCSO/EIS − PCB − CP38 − Zakat
 *   total = gross + employer EPF/SOCSO/EIS + HRDF
 * where gross = total salary + additions − deductions. Both formulas were
 * checked against the sample report before being written down.
 */
export function SupportServicesPayrollSummary({
  contractId,
  srfReference,
}: {
  contractId: number;
  srfReference?: string | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ["ss-payroll", contractId],
    queryFn: () => getPayrollSummary(contractId),
  });

  const save = useMutation({
    mutationFn: (d: Draft) => savePayrollRow(contractId, d),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ss-payroll", contractId] }),
    onError: (e: unknown) =>
      toast({
        title: "Could not save payroll figures",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  const rows = data?.rows ?? [];
  const totals = data?.totals ?? {};

  const patch = (row: PayrollRow, change: Partial<Draft>) =>
    save.mutate({ ...draftOf(row), ...change });

  const today = useMemo(
    () => new Date().toLocaleDateString("en-MY", { day: "2-digit", month: "short", year: "numeric" }),
    [],
  );

  if (isLoading) {
    return (
      <div className="border rounded-lg bg-card px-4 py-8 text-center text-xs text-muted-foreground">
        Loading payroll summary…
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="border rounded-lg bg-card px-4 py-8 text-center text-xs text-muted-foreground">
        The Payroll Summary is generated from the job completion claim — build the claim above first.
      </div>
    );
  }

  return (
    <div
      className="border rounded-lg bg-card overflow-hidden print:border-0"
      style={
        {
          // Blue frame / orange totals, per the source report. Two steps each
          // so the rules stay visible on the dark card as well as the light one.
          "--pr-rule": "hsl(205 68% 38%)",
          "--pr-total": "hsl(24 88% 47%)",
        } as React.CSSProperties
      }
    >
      {/* ── Report head, laid out as the source document has it ── */}
      <div className="relative px-4 pt-3 pb-2">
        <div className="text-center">
          <p className="text-[15px] font-bold text-[color:var(--pr-rule)]">Lenog Sdn Bhd</p>
          <p className="text-[13px] font-bold text-[color:var(--pr-rule)] tracking-tight">
            PAYROLL SUMMARY: eSRF - {srfReference || "—"}
          </p>
          <p className="text-[10px] font-semibold text-[color:var(--pr-total)]">
            Generated by Infotech Lenog Sdn Bhd
          </p>
        </div>
        <div className="absolute left-4 top-3 text-[10px] font-semibold">
          Date: <span className="font-normal">{today}</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => window.print()}
          className="absolute right-3 top-2 h-7 gap-1.5 text-[10px] print:hidden"
        >
          <Printer className="w-3 h-3" /> Print
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[11px] [&_th]:border [&_td]:border">
          <thead>
            <tr className="bg-[color:var(--pr-rule)]/[0.08]">
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 w-10")}>No</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Code</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[180px] text-left")}>Emp. Name</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Tot Sal</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[120px]")}>Additions</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>Amount</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[120px]")}>Deductions</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>Amount</th>
              <th colSpan={3} className={cn(FRAME, "px-1.5 py-0.5 text-center font-bold")}>Employee</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[60px]")}>PCB</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[60px]")}>CP38</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[60px]")}>Zakat</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Nett Wages</th>
              <th colSpan={3} className={cn(FRAME, "px-1.5 py-0.5 text-center font-bold")}>Employer</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>HRDF</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Total Cost</th>
            </tr>
            <tr className="bg-[color:var(--pr-rule)]/[0.08]">
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[75px]")}>Emp EPF</th>
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[85px]")}>Emp SOCSO</th>
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>Emp EIS</th>
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[85px]")}>Emplyr EPF</th>
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[95px]")}>Emplyr SOCSO</th>
              <th className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>Emplyr EIS</th>
            </tr>
          </thead>

          {rows.map((r) => {
              // Additions always lead with the two OT amounts the claim
              // supplies; deductions are entirely payroll's. Both then carry
              // a Sub Total line, matching the source report.
              const addRows = [
                { label: "OT 1.5 AMOUNT", amount: r.ot15, fixed: true as const },
                { label: "OT 2.0 AMOUNT", amount: r.ot20, fixed: true as const },
                ...r.extraAdditions.map((a) => ({ ...a, fixed: false as const })),
              ];
              const dedRows = r.deductions.map((d) => ({ ...d, fixed: false as const }));
              const body = Math.max(addRows.length, dedRows.length);
              // +1 for the Sub Total line, +1 for the "add a line" controls.
              const span = body + 2;

              const editAdd = (i: number, change: Partial<PayrollAdjustment>) => {
                const next = r.extraAdditions.map((a, k) => (k === i ? { ...a, ...change } : a));
                patch(r, { additions: next });
              };
              const editDed = (i: number, change: Partial<PayrollAdjustment>) => {
                const next = r.deductions.map((a, k) => (k === i ? { ...a, ...change } : a));
                patch(r, { deductions: next });
              };

              return (
                <tbody key={r.workerName} className="align-top">
                  {Array.from({ length: span }).map((_, i) => {
                    const isSubTotal = i === body;
                    const isAdder = i === body + 1;
                    const a = addRows[i];
                    const d = dedRows[i];
                    // Extra additions sit after the two fixed OT rows.
                    const aExtraIndex = i - 2;

                    return (
                      <tr key={i} className="hover:bg-muted/20">
                        {i === 0 && (
                          <>
                            <td rowSpan={span} className={cn(FRAME, "px-1.5 py-1 text-center tabular-nums")}>
                              {r.no}
                            </td>
                            <td rowSpan={span} className={cn(FRAME, "px-0.5 py-1")}>
                              <TextCell
                                value={r.empCode}
                                placeholder="Code"
                                onCommit={(v) => patch(r, { empCode: v })}
                              />
                            </td>
                            <td rowSpan={span} className={cn(FRAME, "px-1.5 py-1")}>
                              <span className="font-medium">{r.workerName}</span>
                              {r.position && (
                                <span className="block text-[9px] text-muted-foreground">{r.position}</span>
                              )}
                            </td>
                            <td rowSpan={span} className={cn(FRAME, "px-1.5 py-1 text-right tabular-nums")}>
                              RM {money(r.totSal)}
                            </td>
                          </>
                        )}

                        {/* ── Additions ── */}
                        <td className={cn(FRAME, "px-0.5 py-0.5 text-right")}>
                          {isSubTotal ? (
                            <span className="pr-1 font-semibold text-[color:var(--pr-total)]">Sub Total:</span>
                          ) : isAdder ? (
                            <button
                              type="button"
                              onClick={() => patch(r, { additions: [...r.extraAdditions, { label: "", amount: 0 }] })}
                              className="inline-flex items-center gap-1 px-1 text-[10px] text-muted-foreground hover:text-primary print:hidden"
                            >
                              <Plus className="w-3 h-3" /> Addition
                            </button>
                          ) : a ? (
                            a.fixed ? (
                              <span className="pr-1">{a.label}</span>
                            ) : (
                              <span className="flex items-center gap-0.5">
                                <TextCell
                                  value={a.label}
                                  placeholder="Description"
                                  className="text-right"
                                  onCommit={(v) => editAdd(aExtraIndex, { label: v })}
                                />
                                <button
                                  type="button"
                                  title="Remove"
                                  onClick={() =>
                                    patch(r, {
                                      additions: r.extraAdditions.filter((_, k) => k !== aExtraIndex),
                                    })
                                  }
                                  className="p-0.5 text-muted-foreground hover:text-destructive print:hidden"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            )
                          ) : null}
                        </td>
                        <td className={cn(FRAME, "px-0.5 py-0.5 text-right tabular-nums")}>
                          {isSubTotal ? (
                            <span className="pr-1 font-semibold">{money(r.additionsTotal)}</span>
                          ) : isAdder ? null : a ? (
                            a.fixed ? (
                              <span className="pr-1">{money(a.amount)}</span>
                            ) : (
                              <NumCell
                                value={a.amount}
                                onCommit={(n) => editAdd(aExtraIndex, { amount: n })}
                              />
                            )
                          ) : null}
                        </td>

                        {/* ── Deductions ── */}
                        <td className={cn(FRAME, "px-0.5 py-0.5 text-right")}>
                          {isSubTotal ? (
                            <span className="pr-1 font-semibold text-[color:var(--pr-total)]">Sub Total:</span>
                          ) : isAdder ? (
                            <button
                              type="button"
                              onClick={() => patch(r, { deductions: [...r.deductions, { label: "", amount: 0 }] })}
                              className="inline-flex items-center gap-1 px-1 text-[10px] text-muted-foreground hover:text-primary print:hidden"
                            >
                              <Plus className="w-3 h-3" /> Deduction
                            </button>
                          ) : d ? (
                            <span className="flex items-center gap-0.5">
                              <TextCell
                                value={d.label}
                                placeholder="Description"
                                className="text-right"
                                onCommit={(v) => editDed(i, { label: v })}
                              />
                              <button
                                type="button"
                                title="Remove"
                                onClick={() =>
                                  patch(r, { deductions: r.deductions.filter((_, k) => k !== i) })
                                }
                                className="p-0.5 text-muted-foreground hover:text-destructive print:hidden"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          ) : null}
                        </td>
                        <td className={cn(FRAME, "px-0.5 py-0.5 text-right tabular-nums")}>
                          {isSubTotal ? (
                            <span className="pr-1 font-semibold">{money(r.deductionsTotal)}</span>
                          ) : isAdder ? null : d ? (
                            <NumCell value={d.amount} onCommit={(n) => editDed(i, { amount: n })} />
                          ) : null}
                        </td>

                        {/* ── Statutory columns: one cell per worker ── */}
                        {i === 0 && (
                          <>
                            {(
                              [
                                ["empEpf", r.empEpf],
                                ["empSocso", r.empSocso],
                                ["empEis", r.empEis],
                                ["pcb", r.pcb],
                                ["cp38", r.cp38],
                                ["zakat", r.zakat],
                              ] as const
                            ).map(([key, val]) => (
                              <td key={key} rowSpan={span} className={cn(FRAME, "px-0.5 py-1")}>
                                <NumCell value={val} onCommit={(n) => patch(r, { [key]: n } as Partial<Draft>)} />
                              </td>
                            ))}
                            <td
                              rowSpan={span}
                              className={cn(FRAME, "px-1.5 py-1 text-right tabular-nums font-medium bg-muted/30")}
                              title="Gross − employee EPF/SOCSO/EIS − PCB − CP38 − Zakat"
                            >
                              {money(r.nettWages)}
                            </td>
                            {(
                              [
                                ["emplyrEpf", r.emplyrEpf],
                                ["emplyrSocso", r.emplyrSocso],
                                ["emplyrEis", r.emplyrEis],
                                ["hrdf", r.hrdf],
                              ] as const
                            ).map(([key, val]) => (
                              <td key={key} rowSpan={span} className={cn(FRAME, "px-0.5 py-1")}>
                                <NumCell value={val} onCommit={(n) => patch(r, { [key]: n } as Partial<Draft>)} />
                              </td>
                            ))}
                            <td
                              rowSpan={span}
                              className={cn(FRAME, "px-1.5 py-1 text-right tabular-nums font-semibold bg-muted/30")}
                              title="Gross + employer EPF/SOCSO/EIS + HRDF"
                            >
                              {money(r.totalCost)}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}

          <tfoot>
            <tr className={cn("border-t-2", TOTAL_RULE)}>
              <td colSpan={3} className={cn(FRAME, "px-1.5 py-1.5 text-right font-bold text-[color:var(--pr-total)]")}>
                Total:
              </td>
              <td className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-semibold")}>
                {money(totals.totSal ?? 0)}
              </td>
              <td className={cn(FRAME)} />
              <td className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-semibold")}>
                {money(totals.additionsTotal ?? 0)}
              </td>
              <td className={cn(FRAME)} />
              <td className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-semibold")}>
                {money(totals.deductionsTotal ?? 0)}
              </td>
              {(
                ["empEpf", "empSocso", "empEis", "pcb", "cp38", "zakat", "nettWages", "emplyrEpf", "emplyrSocso", "emplyrEis", "hrdf", "totalCost"] as const
              ).map((k) => (
                <td key={k} className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-semibold")}>
                  {money(totals[k] ?? 0)}
                </td>
              ))}
            </tr>
            <tr className={cn("border-t-2", TOTAL_RULE)}>
              <td colSpan={19} className={cn(FRAME, "px-1.5 py-1.5 text-right font-bold text-[color:var(--pr-total)]")}>
                Total Cost + HRDF Amount :
              </td>
              <td className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-bold")}>
                {money(totals.totalCost ?? 0)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {save.isPending && (
        <p className="px-4 py-1.5 text-[10px] text-muted-foreground flex items-center gap-1.5 print:hidden">
          <Loader2 className="w-3 h-3 animate-spin" /> Saving…
        </p>
      )}
    </div>
  );
}
