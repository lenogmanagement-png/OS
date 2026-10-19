import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardList,
  RefreshCw,
  Loader2,
  Trash2,
  FileSpreadsheet,
  Calculator,
  CalendarSearch,
  Lock,
  LockOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  getClaim,
  prefillClaim,
  updateClaimQty,
  updateClaimBasic,
  setStatutoryLock,
  deleteClaimLine,
  syncClaimToInvoice,
  bandLabel,
  epfBasis,
  eisBasis,
  type ClaimLine,
  type Statutory,
} from "@/lib/support-services-claim-api";
import { SupportServicesPayrollSummary } from "@/components/support-services-payroll-summary";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import { ClaimPayrollReferenceDialog } from "@/components/claim-payroll-reference-dialog";
import {
  DocumentApprovalBar,
  documentQueryKey,
} from "@/components/document-approval";
import { getDocumentState } from "@/lib/document-revisions-api";
import { DiscardAllDialog } from "@/components/discard-all-dialog";

/** Error text without the "Error: " prefix `String(err)` would prepend. */
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * How a statutory figure was reached, in one line per component — shown on
 * hover rather than in the table, which has no room for three more columns.
 */
const statutoryBreakdown = (st: Statutory) =>
  st.basic === 0
    ? "No Basic Salary on this claim for this worker, so no statutory contribution is due — it stays 0 until a Basic Salary is entered."
    : [
        epfBasis(st),
        `SOCSO Act 4 Category ${st.socsoCategory} ${bandLabel(st.socsoBand)} on ${money(st.cappedWages)} (Basic + OT, capped at 6,000) = ${money(st.socso)}`,
        eisBasis(st),
        st.age != null ? `Age ${st.age}` : "Date of birth not on record — under-60 basis applied",
        "Calculated from Basic Salary and OT; not editable here.",
      ].join("\n");

/** Hover text for a locked line: the frozen figure, and what it would be now. */
const lockedBreakdown = (l: ClaimLine) =>
  [
    `Locked at ${money(l.totalPrice)} — it will not change until unlocked.`,
    l.statutory ? `Calculated from today's Basic Salary and OT it would be ${money(l.statutory.total)}.` : "",
  ]
    .filter(Boolean)
    .join("\n");

/**
 * Quantity cell with its own draft state.
 *
 * Kept local and committed on blur rather than on every keystroke: the row
 * total and the claim total both derive from it, and a refetch mid-typing
 * would otherwise yank the value out from under the cursor.
 */
function QtyCell({
  line,
  disabled,
  onCommit,
}: {
  line: ClaimLine;
  disabled: boolean;
  onCommit: (qty: number) => void;
}) {
  const [draft, setDraft] = useState(String(line.unitQty));
  useEffect(() => setDraft(String(line.unitQty)), [line.unitQty]);

  return (
    <Input
      type="number"
      step="0.01"
      min="0"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const n = Number(draft);
        if (!Number.isFinite(n) || n < 0) {
          setDraft(String(line.unitQty));
          return;
        }
        if (n !== line.unitQty) onCommit(n);
      }}
      className="h-7 w-20 text-right text-xs tabular-nums px-1.5"
    />
  );
}

/**
 * A money input for the Basic Salary line's salary and deduction, committed
 * on blur for the same reason as QtyCell.
 */
function MoneyCell({
  value,
  disabled,
  label,
  onCommit,
}: {
  value: number;
  disabled: boolean;
  label: string;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
      {label}
      <Input
        type="number"
        step="0.01"
        min="0"
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const n = draft.trim() === "" ? 0 : Number(draft);
          if (!Number.isFinite(n) || n < 0) {
            setDraft(String(value));
            return;
          }
          if (n !== value) onCommit(n);
        }}
        className="h-7 w-24 text-right text-xs tabular-nums px-1.5"
      />
    </label>
  );
}

/** The Basic Salary line's salary as keyed — its claimed money when never split. */
const basicGrossOf = (l: ClaimLine) =>
  l.basicGross ?? round2(l.unitQty * (l.unitPrice > 0 ? l.unitPrice : 1));

/**
 * The quotation table's calculators, in one shell.
 *
 * All three follow the same shape — a base figure taken from the worker's
 * Basic Salary line, a couple of derived rates shown for the arithmetic to be
 * checkable, one number typed in, one amount applied — so they are written
 * once here rather than three times as proposal-table.tsx has them.
 */
function ClaimCalculatorButton({
  title,
  tooltip,
  base,
  derived,
  inputLabel,
  inputStep,
  inputPlaceholder,
  initialInput = "",
  compute,
  resultLabel,
  emptyNote,
  onApply,
}: {
  title: string;
  tooltip: string;
  /** The figure everything derives from; 0 means "nothing to calculate from". */
  base: { label: string; value: number };
  derived?: { label: string; value: number }[];
  inputLabel: string;
  inputStep: string;
  inputPlaceholder: string;
  initialInput?: string;
  compute: (input: number) => number;
  resultLabel: string;
  emptyNote: string;
  onApply: (amount: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initialInput);

  const input = Number(value) || 0;
  const amount = compute(input);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-muted-foreground hover:text-primary transition-colors shrink-0"
          title={tooltip}
        >
          <Calculator className="w-3.5 h-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 text-xs space-y-2" align="end">
        <p className="font-semibold text-sm">{title}</p>
        {base.value === 0 ? (
          <p className="text-muted-foreground">{emptyNote}</p>
        ) : (
          <>
            <div className="flex justify-between text-muted-foreground">
              <span>{base.label}</span>
              <span className="tabular-nums">{base.value.toFixed(2)}</span>
            </div>
            {(derived ?? []).map((d) => (
              <div key={d.label} className="flex justify-between text-muted-foreground">
                <span>{d.label}</span>
                <span className="tabular-nums">{d.value.toFixed(2)}</span>
              </div>
            ))}
            <div className="pt-1 space-y-1">
              <label className="text-muted-foreground">{inputLabel}</label>
              <Input
                type="number"
                step={inputStep}
                autoFocus
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="h-7 text-xs"
                placeholder={inputPlaceholder}
              />
            </div>
            <div className="flex justify-between font-semibold pt-1 border-t">
              <span>{resultLabel}</span>
              <span className="tabular-nums">{amount.toFixed(2)}</span>
            </div>
            <Button
              size="sm"
              className="w-full h-7 text-xs mt-1"
              disabled={input <= 0}
              onClick={() => {
                onApply(amount);
                setOpen(false);
                setValue(initialInput);
              }}
            >
              Apply to claim line
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Stage 4 job completion claim for Support Services SoR contracts.
 *
 * Every other SoR type gets here through the Manpower Control Sheet, whose
 * Final Claim is the job completion document. Support Services has no MCS,
 * so this table is that document: prefilled from what was quoted (position
 * and contract rate), quantities filled in here. Once approved, the invoice
 * takes it through Import in the invoice stage — never automatically.
 */
export function SupportServicesClaim({
  contractId,
  invoiceLocked,
  srfReference,
  parentManpower,
  onClaimApproved,
}: {
  contractId: number;
  invoiceLocked?: boolean;
  srfReference?: string | null;
  /**
   * Told what approving the claim did to the SRF — MCS Approved, and Pending
   * Invoice unless it was already past that — so the form around this can put
   * the same values in its own fields.
   */
  onClaimApproved?: (result: {
    mcsDocStatus?: string | null;
    srfSubmission?: string | null;
  }) => void;
  /** Parent contract roster — the prorate calculator's source of full monthly salary. */
  parentManpower?: { name?: string | null; position: string; salary?: number | null }[];
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  // Mirrors the server: approving the claim is the Support Services
  // equivalent of approving a Manpower Control Sheet, and that is a super
  // admin gate. Revise stays available to whoever can edit the claim.
  const canApproveClaim = isContractSuperAdmin(user);
  const [discardOpen, setDiscardOpen] = useState(false);
  /** The worker whose Payroll Summary reference dialog is open, if any. */
  const [payrollFor, setPayrollFor] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["ss-claim", contractId],
    queryFn: () => getClaim(contractId),
  });

  // The claim's own approval, which is what actually locks it. `invoiceLocked`
  // used to stand in for this and was switched off for anyone with
  // contract_management access — nearly everyone — while the server accepted
  // the edit regardless. The server now refuses; this is only what the screen
  // shows.
  const claimDoc = useQuery({
    queryKey: documentQueryKey(contractId, "claim"),
    queryFn: () => getDocumentState(contractId, "claim"),
  });
  const locked = claimDoc.data?.locked ?? false;

  // The invoice has its own lock, and it is the one that governs the sync
  // button below. Read from the server rather than the `invoiceLocked` prop,
  // which carried a `canAmendContract` bypass the server does not honour.
  const invoiceDoc = useQuery({
    queryKey: documentQueryKey(contractId, "invoice"),
    queryFn: () => getDocumentState(contractId, "invoice"),
  });
  const invoiceIsLocked = invoiceDoc.data?.locked ?? invoiceLocked ?? false;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["ss-claim", contractId] });
    qc.invalidateQueries({ queryKey: ["ss-payroll", contractId] });
    qc.invalidateQueries({ queryKey: ["contract-support-profitability", contractId] });
    qc.invalidateQueries({ predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === "string" && (key.endsWith("/children") || key === "srfs" || key === "contracts" || key === "/api/contracts");
    } });
    qc.invalidateQueries({ queryKey: documentQueryKey(contractId, "claim") });
    qc.invalidateQueries({ queryKey: documentQueryKey(contractId, "invoice") });
  };

  const prefill = useMutation({
    mutationFn: () => prefillClaim(contractId),
    onSuccess: (r) => {
      invalidate();
      toast({
        title: r.added > 0 ? `${r.added} line${r.added === 1 ? "" : "s"} added` : "Already up to date",
        description:
          r.added > 0
            ? "Quantities start at what was quoted — adjust them to what is actually being claimed."
            : "Every quoted line is already on the claim.",
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not build the claim", description: reason(e), variant: "destructive" }),
  });

  const setQty = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) => updateClaimQty(id, qty),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not save the quantity", description: reason(e), variant: "destructive" }),
  });

  const lockStatutory = useMutation({
    mutationFn: ({ worker, locked }: { worker: string | null; locked: boolean }) =>
      setStatutoryLock(contractId, worker, locked),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not change the lock", description: reason(e), variant: "destructive" }),
  });

  const setBasic = useMutation({
    mutationFn: ({ id, ...values }: { id: number; basicGross?: number; basicDeduction?: number }) =>
      updateClaimBasic(id, values),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not save the Basic Salary", description: reason(e), variant: "destructive" }),
  });

  const removeLine = useMutation({
    mutationFn: (id: number) => deleteClaimLine(id),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not remove the line", description: reason(e), variant: "destructive" }),
  });

  const sync = useMutation({
    mutationFn: () => syncClaimToInvoice(contractId),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["proposals"] });
      qc.invalidateQueries();
      toast({
        title: "Payroll summary approved — claim locked",
        description: `${r.lines} line${r.lines === 1 ? "" : "s"}, MYR ${money(r.claimTotal)}. Import it from the invoice stage. Click Revise to reopen the claim.`,
      });
    },
    onError: (e: unknown) =>
      toast({ title: "Could not approve the payroll summary", description: reason(e), variant: "destructive" }),
  });

  const lines = data?.lines ?? [];

  // Grouped by worker so one person reads as one block, the way the
  // quotation and the payroll report both present them.
  const groups: { worker: string; lines: ClaimLine[] }[] = [];
  for (const l of lines) {
    const w = l.workerName || "—";
    const last = groups[groups.length - 1];
    if (last && last.worker === w) last.lines.push(l);
    else groups.push({ worker: w, lines: [l] });
  }

  /**
   * Height of exactly the first two workers, measured rather than guessed:
   * a worker's block is however many rate lines were quoted for them, so no
   * fixed pixel value fits two people on every claim. Re-measured whenever
   * the claim changes; left uncapped while two or fewer people are on it.
   */
  const tableRef = useRef<HTMLTableElement>(null);
  const [maxHeight, setMaxHeight] = useState<number>();
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || groups.length <= 2) {
      setMaxHeight(undefined);
      return;
    }
    const starts = table.querySelectorAll<HTMLTableRowElement>("tr[data-worker-start]");
    const head = table.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    if (starts.length < 3) return;
    const top = starts[0].getBoundingClientRect().top;
    const cut = starts[2].getBoundingClientRect().top;
    setMaxHeight(Math.round(head + (cut - top)));
  }, [lines, groups.length]);

  /**
   * The worker's Basic Salary as keyed, before its deduction — what the OT
   * rate is worked from, so a deduction does not lower the hourly rate.
   */
  const basicSalaryOf = (siblings: ClaimLine[]) => {
    const basic = siblings.find((s) => s.rateType === "Basic Salary");
    return basic ? basicGrossOf(basic) : 0;
  };

  /**
   * Full monthly salary for the prorate calculator, taken from the parent
   * contract's roster so it survives a prorated figure being written onto the
   * line — prorating an already-prorated number compounds silently. Falls
   * back to the line's own figure for people who aren't on the roster.
   */
  const fullMonthlySalary = (l: ClaimLine) => {
    const person = (parentManpower ?? []).find(
      (m) => m.name === l.workerName && m.position === l.parentPosition,
    );
    const fromRoster = Number(person?.salary);
    return Number.isFinite(fromRoster) && fromRoster > 0 ? fromRoster : basicGrossOf(l);
  };

  /**
   * Apply a calculated total cost. The claim stores what the quotation stores
   * in `duration`, and the quotation's OT/statutory calculators pair that with
   * a RM1 unit price — so dividing by the line's own rate is a no-op on those
   * lines, and keeps Total Price equal to the figure shown in the calculator
   * on the rare line that carries a real rate instead.
   */
  const applyCost = (l: ClaimLine, cost: number) =>
    setQty.mutate({ id: l.id, qty: round2(l.unitPrice > 0 ? cost / l.unitPrice : cost) });

  /**
   * The prorated salary is the salary as keyed: it goes into the Basic Salary
   * cell, and any deduction still comes off it.
   */
  const applyAmount = (l: ClaimLine, amount: number) =>
    setBasic.mutate({ id: l.id, basicGross: round2(amount) });

  /** The calculator that belongs to this rate type, if any. */
  const calculatorFor = (l: ClaimLine, siblings: ClaimLine[]) => {
    if (l.rateType === "Normal OT Hours" || l.rateType === "Sun/PH OT Hours") {
      const salary = basicSalaryOf(siblings);
      const hourly = salary / 26 / 8;
      const multiplier = l.rateType === "Sun/PH OT Hours" ? 2.0 : 1.5;
      const otRate = hourly * multiplier;
      return (
        <ClaimCalculatorButton
          title={`${l.rateType} Calculator`}
          tooltip="OT calculator"
          base={{ label: "Basic Salary", value: salary }}
          derived={[
            { label: "Hourly Rate (÷26÷8)", value: hourly },
            { label: `OT Rate (×${multiplier})`, value: otRate },
          ]}
          inputLabel="Hours Needed"
          inputStep="0.5"
          inputPlaceholder="e.g. 10"
          compute={(h) => h * otRate}
          resultLabel="Total Cost"
          emptyNote="No Basic Salary line on this claim for this person yet — add that line first so the OT rate can be derived from it."
          onApply={(cost) => applyCost(l, cost)}
        />
      );
    }
    if (l.rateType === "Basic Salary") {
      const monthly = fullMonthlySalary(l);
      const daily = monthly / 26;
      return (
        <ClaimCalculatorButton
          title="Prorated Basic Salary"
          tooltip="Prorated basic salary calculator"
          base={{ label: "Monthly Basic Salary", value: monthly }}
          derived={[
            { label: "Daily Rate (÷26)", value: daily },
            { label: "Hourly Rate (÷8)", value: daily / 8 },
          ]}
          inputLabel="Days Worked This Month"
          inputStep="0.5"
          inputPlaceholder="e.g. 18"
          compute={(d) => daily * d}
          resultLabel="Prorated Salary"
          emptyNote="No monthly basic salary on record for this person — set the salary on their manpower record, or type the full month into this line first, so the daily rate can be derived from it."
          onApply={(amount) => applyAmount(l, amount)}
        />
      );
    }
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="border rounded-lg bg-card overflow-hidden">
        <div className="flex items-center gap-2 flex-wrap px-4 py-3 border-b bg-muted/40">
          <ClipboardList className="w-4 h-4 text-primary shrink-0" />
          <span className="font-display text-[12px] font-bold uppercase tracking-[0.12em]">
            Job Completion Claim
          </span>
          <span className="text-[11px] text-muted-foreground">
            {locked
              ? "Approved and locked, with the Payroll Summary below it. Click Revise to reopen it — the approved state is kept."
              : "Prefilled from the quoted manpower — fill in the quantity actually claimed. Statutory Contribution calculates itself from Basic Salary and OT unless its lock is on. Approving locks this and the Payroll Summary, marks the MCS Approved and moves the SRF to Pending Invoice."}
          </span>
          <DocumentApprovalBar
            contractId={contractId}
            kind="claim"
            canApprove={canApproveClaim}
            onApproved={onClaimApproved}
          />
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
              disabled={prefill.isPending || locked}
              onClick={() => prefill.mutate()}
            >
              {prefill.isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {lines.length === 0 ? "Build from quotation" : "Sync from quotation"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive"
              disabled={lines.length === 0 || locked}
              title="Discard every line on this claim"
              onClick={() => setDiscardOpen(true)}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Discard all
            </Button>
          </div>
        </div>

        {/* Two workers tall, scrolling on its own so a long claim doesn't push
            the rest of the stage off screen. Header and total row stay put. */}
        <div className="overflow-auto overscroll-contain" style={{ maxHeight }}>
          <table
            ref={tableRef}
            className="w-full text-xs border-collapse [&_th]:border [&_td]:border [&_th]:border-border [&_td]:border-border"
          >
            <thead>
              <tr className="font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-muted [&_th]:shadow-[inset_0_-1px_0_hsl(var(--border))]">
                <th className="px-2 py-2 text-left w-px whitespace-nowrap">Name</th>
                <th className="px-2 py-2 text-left w-px whitespace-nowrap">Position</th>
                <th className="px-2 py-2 text-left min-w-[150px]">Item</th>
                <th className="px-2 py-2 text-left w-20">Code</th>
                <th className="px-2 py-2 text-right w-28">Contract Rate</th>
                <th className="px-2 py-2 text-right w-32">Unit Qty</th>
                <th className="px-2 py-2 text-left w-16">Unit</th>
                <th className="px-2 py-2 text-right w-32">Total Price</th>
                <th className="px-2 py-2 w-10" />
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={9} className="text-center text-muted-foreground py-8">
                    Loading…
                  </td>
                </tr>
              )}
              {error && (
                <tr>
                  <td colSpan={9} className="text-center text-destructive py-8">
                    {String(error)}
                  </td>
                </tr>
              )}
              {!isLoading && !error && lines.length === 0 && (
                <tr>
                  <td colSpan={9} className="text-center text-muted-foreground py-8">
                    Nothing claimed yet — use "Build from quotation" to pull in the quoted manpower.
                  </td>
                </tr>
              )}
              {groups.map((g) =>
                g.lines.map((l, i) => (
                  <tr
                    key={l.id}
                    className="hover:bg-muted/30"
                    {...(i === 0 ? { "data-worker-start": "" } : {})}
                  >
                    {i === 0 && (
                      <>
                        <td
                          rowSpan={g.lines.length}
                          className="px-2 py-1.5 align-top font-medium whitespace-nowrap"
                        >
                          <div>{g.worker}</div>
                          {l.workerName && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-muted-foreground hover:text-foreground -ml-2 mt-0.5 h-6 px-2 text-[11px] font-normal"
                              disabled={locked}
                              title="Pull a month of HR payroll onto this worker's claim lines"
                              onClick={() => setPayrollFor(l.workerName)}
                            >
                              <CalendarSearch className="mr-1 h-3 w-3" />
                              Refer to Payroll Summary
                            </Button>
                          )}
                        </td>
                        <td
                          rowSpan={g.lines.length}
                          className="px-2 py-1.5 align-top text-muted-foreground whitespace-nowrap"
                        >
                          {l.parentPosition}
                        </td>
                      </>
                    )}
                    <td className="px-2 py-1.5">
                      {l.rateType}
                      {/* Basic Salary is keyed as the salary and a deduction;
                          the line claims the difference. */}
                      {l.rateType === "Basic Salary" && (
                        <div className="flex items-end gap-1.5 mt-1">
                          <MoneyCell
                            label="Basic Salary"
                            value={basicGrossOf(l)}
                            disabled={setBasic.isPending || locked}
                            onCommit={(n) => setBasic.mutate({ id: l.id, basicGross: n })}
                          />
                          <MoneyCell
                            label="Deduction"
                            value={l.basicDeduction ?? 0}
                            disabled={setBasic.isPending || locked}
                            onCommit={(n) => setBasic.mutate({ id: l.id, basicDeduction: n })}
                          />
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.itemCode || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(l.unitPrice)}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center justify-end gap-1">
                        {l.statutory ? (
                          <>
                            <span
                              className="tabular-nums text-muted-foreground cursor-help underline decoration-dotted underline-offset-2"
                              title={
                                l.statutoryLocked
                                  ? lockedBreakdown(l)
                                  : statutoryBreakdown(l.statutory)
                              }
                            >
                              {money(l.unitQty)}
                            </span>
                            <button
                              type="button"
                              disabled={locked || lockStatutory.isPending}
                              title={
                                l.statutoryLocked
                                  ? "Locked — click to unlock and recalculate from Basic Salary and OT"
                                  : "Lock this figure so it stops changing with Basic Salary and OT"
                              }
                              onClick={() =>
                                lockStatutory.mutate({
                                  worker: l.workerName,
                                  locked: !l.statutoryLocked,
                                })
                              }
                              className={cn(
                                "shrink-0 transition-colors disabled:pointer-events-none disabled:opacity-40",
                                l.statutoryLocked
                                  ? "text-amber-600 hover:text-amber-700"
                                  : "text-muted-foreground hover:text-primary",
                              )}
                            >
                              {l.statutoryLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <LockOpen className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </>
                        ) : l.rateType === "Basic Salary" ? (
                          <>
                            {/* Derived: Basic Salary − Deduction, keyed in
                                the Item column. */}
                            <span
                              className="tabular-nums text-muted-foreground cursor-help underline decoration-dotted underline-offset-2"
                              title={`Basic Salary ${money(basicGrossOf(l))} − Deduction ${money(l.basicDeduction ?? 0)}`}
                            >
                              {money(l.unitQty)}
                            </span>
                            {calculatorFor(l, g.lines)}
                          </>
                        ) : (
                          <>
                            <QtyCell
                              line={l}
                              disabled={setQty.isPending || locked}
                              onCommit={(qty) => setQty.mutate({ id: l.id, qty })}
                            />
                            {calculatorFor(l, g.lines)}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground">{l.durationUnit || "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-medium">
                      {money(l.totalPrice)}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      <button
                        type="button"
                        disabled={locked}
                        title={
                          locked
                            ? "This claim is approved — click Revise to change it"
                            : "Remove this line from the claim"
                        }
                        onClick={() => removeLine.mutate(l.id)}
                        className="p-1 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground disabled:pointer-events-none disabled:opacity-40"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
            {lines.length > 0 && (
              <tfoot>
                <tr className="font-semibold [&_td]:sticky [&_td]:bottom-0 [&_td]:z-10 [&_td]:bg-muted [&_td]:shadow-[inset_0_1px_0_hsl(var(--border))]">
                  <td colSpan={7} className="px-2 py-2">
                    <div className="flex items-center justify-end gap-3">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 gap-1.5 text-xs print:hidden"
                        disabled={sync.isPending || locked}
                        title={
                          locked
                            ? "This claim is approved and locked — click Revise to reopen it"
                            : "Approve the claim, locking it. The invoice takes it through Import in the invoice stage."
                        }
                        onClick={() => sync.mutate()}
                      >
                        {sync.isPending ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                        )}
                        Approve Payroll Summary
                      </Button>
                      <span>Claim Total</span>
                    </div>
                  </td>
                  <td className={cn("px-2 py-2 text-right tabular-nums")}>
                    MYR {money(data?.total ?? 0)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <SupportServicesPayrollSummary
        contractId={contractId}
        srfReference={srfReference}
        canApprove={canApproveClaim}
        onApproved={onClaimApproved}
      />

      <DiscardAllDialog
        endpoint={`/api/contracts/${contractId}/support-services-claim`}
        itemLabel="claim line"
        count={lines.length}
        confirmWord="DELETE"
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        onDiscarded={invalidate}
      />

      {payrollFor !== null && (
        <ClaimPayrollReferenceDialog
          open
          onOpenChange={(v) => !v && setPayrollFor(null)}
          contractId={contractId}
          worker={payrollFor}
          onApplied={invalidate}
        />
      )}
    </div>
  );
}
