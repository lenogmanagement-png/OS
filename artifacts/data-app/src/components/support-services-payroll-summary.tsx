import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Loader2, Printer, Download, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { printArea } from "@/lib/print-utils";
import {
  getPayrollSummary,
  savePayrollRow,
  type PayrollRow,
  type PayrollAdjustment,
  bandLabel,
  epfBasis,
  eisBasis,
  type Statutory,
} from "@/lib/support-services-claim-api";
import { ClaimPayrollReferenceDialog } from "@/components/claim-payroll-reference-dialog";
import { DocumentApprovalBar } from "@/components/document-approval";

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });


/**
 * Hover text explaining one derived contribution. All three are read off a
 * published schedule — EPF from the Act 452 Third Schedule, SOCSO and EIS
 * from the Act 4 and Act 800 tables — so each cites the band it came from
 * rather than asserting a percentage of the salary.
 */
const explain = (st: Statutory | undefined, which: "epf" | "socso" | "eis") => {
  if (!st) return undefined;
  if (st.basic === 0)
    return "No Basic Salary for this worker, so no employer contribution is due — it stays 0 until a Basic Salary is entered.";
  const age =
    st.age != null
      ? `Age ${st.age}.`
      : "Date of birth not on record — under-60 basis applied.";
  if (which === "epf")
    return `${epfBasis(st)}. Read off the band the salary falls in, not a flat percentage of it. ${age}`;
  const base = `${money(st.cappedWages)} (Basic ${money(st.basic)} + OT ${money(st.ot)}, capped at RM6,000)`;
  return which === "socso"
    ? `SOCSO Act 4 table, Category ${st.socsoCategory} ${bandLabel(st.socsoBand)} on ${base}. Category 1 under 60, Category 2 from 60. ${age}`
    : `${eisBasis(st, base)}. ${age}`;
};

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
 * claim it summarises. "Import salary & OT from HR" under a worker's name is
 * the one way to move them: it writes HR's Basic Salary and OT for a month
 * onto that worker's claim lines, and the report follows. Only those three
 * figures are ever imported — the statutory contributions stay calculated.
 *
 * Everything payroll owns and the claim cannot know — manual additions and
 * deductions — is editable in place. Employer EPF, SOCSO
 * and EIS are **calculated, not typed**: EPF is 13% of Basic Salary (12% above
 * RM5,000 a month, 4% from age 60), SOCSO is 1.75% of Basic + OT capped at
 * RM6,000 (1.25% from age 60) and EIS is 0.2% of that same capped base. Age
 * comes from the worker's employee record; without one, the under-60 rates
 * apply. The same rules drive the claim's Statutory Contribution line, so the
 * two documents cannot disagree. (Employee code was dropped from the report as well; the
 * column is still stored and still round-trips through the save.)
 *
 * The employee-side statutory columns, PCB, CP38, Zakat and HRDF were dropped
 * from the report: this SRF-level summary is about what the job costs, not
 * what a payslip nets. Their columns still exist on the row and still
 * round-trip through the save, so nothing typed before was lost — they simply
 * no longer show, and no longer enter either derived figure:
 *   nett  = gross
 *   total = gross + employer EPF/SOCSO/EIS
 * where gross = total salary + additions − deductions.
 */
export function SupportServicesPayrollSummary({
  contractId,
  srfReference,
  canApprove = false,
  onApproved,
}: {
  contractId: number;
  srfReference?: string | null;
  /** Whether this user may approve — super admin, as the server requires. */
  canApprove?: boolean;
  /** Passed straight to the approval bar; see SupportServicesClaim. */
  onApproved?: (result: {
    mcsDocStatus?: string | null;
    srfSubmission?: string | null;
  }) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  // Which worker's "Import from HR payroll" dialog is open, if any. Held by
  // name because that is what the report, the roster lookup and the stored
  // payroll row are all keyed on.
  const [importFor, setImportFor] = useState<string | null>(null);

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
      className="payroll-summary-print-area border rounded-lg bg-card overflow-hidden print:border-0 print:overflow-visible"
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
          onClick={() =>
            printArea("payroll-summary", {
              isolate: true,
              fileName: srfReference
                ? `Payroll-Summary-${srfReference}`
                : "Payroll-Summary",
            })
          }
          className="absolute right-3 top-2 h-7 gap-1.5 text-[10px] print:hidden"
        >
          <Printer className="w-3 h-3" /> Print
        </Button>
      </div>

      {/* The claim's approval state, shown on the report it covers.
          Deliberately the same document — this report is generated from the
          claim and locks with it — so this bar and the claim's own read one
          query and cannot disagree. Approving marks the MCS Approved and
          moves the SRF to Pending Invoice. Revise stays on the claim's bar:
          reopening is an edit to the claim, not to this report. */}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2 print:hidden">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
          Approval
        </span>
        <DocumentApprovalBar
          contractId={contractId}
          kind="claim"
          canApprove={canApprove}
          showRevise={false}
          onApproved={onApproved}
        />
      </div>

      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-[11px] [&_th]:border [&_td]:border">
          <thead>
            <tr className="bg-[color:var(--pr-rule)]/[0.08]">
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 w-10")}>No</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[180px] text-left")}>Emp. Name</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Tot Sal</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[120px]")}>Additions</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>Amount</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[120px]")}>Deductions</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>Amount</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Nett Wages</th>
              <th colSpan={3} className={cn(FRAME, "px-1.5 py-0.5 text-center font-bold")}>Employer</th>
              <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>Total Cost</th>
            </tr>
            <tr className="bg-[color:var(--pr-rule)]/[0.08]">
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
                            <td rowSpan={span} className={cn(FRAME, "px-1.5 py-1")}>
                              <span className="font-medium">{r.workerName}</span>
                              {r.position && (
                                <span className="block text-[9px] text-muted-foreground">{r.position}</span>
                              )}
                              {/* Basic Salary and the two OT amounts, taken
                                  from the month HR has already keyed in
                                  rather than retyped. Sits under the name
                                  because it acts on this worker's row alone;
                                  hidden on the printed report. */}
                              <button
                                type="button"
                                onClick={() => setImportFor(r.workerName)}
                                title={`Import ${r.workerName}'s Basic Salary and OT from HR Contract Administration → Payroll Summary`}
                                className="mt-0.5 inline-flex items-center gap-1 text-[9px] text-muted-foreground hover:text-primary print:hidden"
                              >
                                <Download className="w-2.5 h-2.5" /> Import salary &amp; OT from HR
                              </button>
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
                            <td
                              rowSpan={span}
                              className={cn(FRAME, "px-1.5 py-1 text-right tabular-nums font-medium bg-muted/30")}
                              title="Total salary + additions − deductions"
                            >
                              {money(r.nettWages)}
                            </td>
                            {(
                              [
                                ["epf", r.emplyrEpf],
                                ["socso", r.emplyrSocso],
                                ["eis", r.emplyrEis],
                              ] as const
                            ).map(([which, val]) => (
                              <td
                                key={which}
                                rowSpan={span}
                                className={cn(
                                  FRAME,
                                  "px-1.5 py-1 text-right tabular-nums bg-muted/30 cursor-help",
                                )}
                                title={
                                  r.statutoryLocked
                                    ? "Locked from the job completion claim's Statutory Contribution — unlock it there to recalculate."
                                    : explain(r.statutory, which)
                                }
                              >
                                <span className="inline-flex items-center justify-end gap-1">
                                  {r.statutoryLocked && (
                                    <Lock className="w-2.5 h-2.5 text-amber-600 print:hidden" />
                                  )}
                                  {money(val)}
                                </span>
                              </td>
                            ))}
                            <td
                              rowSpan={span}
                              className={cn(FRAME, "px-1.5 py-1 text-right tabular-nums font-semibold bg-muted/30")}
                              title="Gross + employer EPF/SOCSO/EIS"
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
              <td colSpan={2} className={cn(FRAME, "px-1.5 py-1.5 text-right font-bold text-[color:var(--pr-total)]")}>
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
                ["nettWages", "emplyrEpf", "emplyrSocso", "emplyrEis", "totalCost"] as const
              ).map((k) => (
                <td key={k} className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-semibold")}>
                  {money(totals[k] ?? 0)}
                </td>
              ))}
            </tr>
            <tr className={cn("border-t-2", TOTAL_RULE)}>
              <td colSpan={11} className={cn(FRAME, "px-1.5 py-1.5 text-right font-bold text-[color:var(--pr-total)]")}>
                Total Cost Amount :
              </td>
              <td className={cn(FRAME, "px-1.5 py-1.5 text-right tabular-nums font-bold")}>
                {money(totals.totalCost ?? 0)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* The same dialog the claim itself uses, and deliberately so: Total
          Salary and the two OT rows on this report are read back from the
          claim lines, so bringing HR's figures onto the report means writing
          them there. Nothing else crosses over — the employer contributions
          stay calculated from the published EPF/SOCSO/EIS tables on every
          read, and HR's additions, deductions and employee-side figures are
          not brought across. */}
      {importFor && (
        <ClaimPayrollReferenceDialog
          open
          onOpenChange={(v) => !v && setImportFor(null)}
          contractId={contractId}
          worker={importFor}
          onApplied={() => {
            qc.invalidateQueries({ queryKey: ["ss-payroll", contractId] });
            // The claim is what actually changed; the report is derived from
            // it, so both caches have to catch up.
            qc.invalidateQueries({ queryKey: ["ss-claim", contractId] });
          }}
        />
      )}

      {save.isPending && (
        <p className="px-4 py-1.5 text-[10px] text-muted-foreground flex items-center gap-1.5 print:hidden">
          <Loader2 className="w-3 h-3 animate-spin" /> Saving…
        </p>
      )}
    </div>
  );
}
