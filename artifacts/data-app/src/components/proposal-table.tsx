import { usesCustomSor } from "@/lib/sor-types";
import {
  useState,
  useMemo,
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  useGetProposalsByContract,
  useGetSorByContract,
  useCreateProposal,
  useUpdateProposal,
  useDeleteProposal,
  getGetProposalsByContractQueryKey,
  getGetSorByContractQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  DocumentApprovalBar,
  documentQueryKey,
} from "@/components/document-approval";
import { getDocumentState } from "@/lib/document-revisions-api";
import { SearchableSelect } from "@/components/searchable-select";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Check,
  Calculator,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  fetchStatutoryEstimate,
  statutoryEstimateKey,
  statutoryExplanations,
  bandLabel,
  ageFromNric,
  EPF_PART_LABEL,
} from "@/lib/statutory-api";

/**
 * Support Services rate types whose figure is money, not time.
 *
 * They are quoted per hour, but the OT calculator writes the month's total
 * cost against a RM1 unit price — so "Hours" describes neither what is typed
 * into the line nor what reaches the invoice. Mirrors `unitFor()` in
 * `routes/supportServicesClaims.ts`, which does the same for the claim.
 */
const MONTHLY_MONEY_RATES = ["Normal OT Hours", "Sun/PH OT Hours"];
const MONTHLY_MONEY_UNIT = "RM/Month";

interface ProposalTableProps {
  contractId: number;
  sorContractId: number;
  onTotalChange?: (total: number) => void;
  variant?: "quotation" | "invoice";
  sorType?: string | null;
  parentManpower?: {
    id: number;
    name?: string | null;
    position: string;
    salary?: number | null;
    // Age drives the EPF rate and the SOCSO category. The roster derives it
    // from the IC on every read and never stores it (see ageFromNric), so
    // both are carried and `age` is preferred where the server sent one.
    nric?: string | null;
    age?: number | null;
  }[];
}

// OT rate is always derived the same way, regardless of which SoR the
// person's Basic Salary line happens to quote: basic salary ÷ 26 working
// days ÷ 8 hours gives the hourly rate, then ×1.5 for Normal OT or ×2.0
// for Sun/PH OT. Basic Salary comes from the sibling row in the same
// group (same position + worker), reading its `duration` field — that's
// where handleAddSupportServicesLine actually stores the person's real
// salary number, not unitPrice (which is normally RM1 for that line).
function OtCalculatorButton({
  row,
  siblingRows,
  onApply,
}: {
  row: any;
  siblingRows: any[];
  onApply: (totalCost: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState("");

  const basicSalaryRow = siblingRows.find((r) => r.rateType === "Basic Salary");
  const basicSalary = basicSalaryRow ? Number(basicSalaryRow.duration) || 0 : 0;
  const hourlyRate = basicSalary / 26 / 8;
  const multiplier = row.rateType === "Sun/PH OT Hours" ? 2.0 : 1.5;
  const otRate = hourlyRate * multiplier;
  const hoursNum = Number(hours) || 0;
  const totalCost = hoursNum * otRate;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-muted-foreground hover:text-primary transition-colors"
          title="OT calculator"
        >
          <Calculator className="w-3.5 h-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 text-xs space-y-2" align="start">
        <p className="font-semibold text-sm">{row.rateType} Calculator</p>
        {basicSalary === 0 ? (
          <p className="text-muted-foreground">
            No Basic Salary line found for this person yet — add that line first
            so the OT rate can be derived from it.
          </p>
        ) : (
          <>
            <div className="flex justify-between text-muted-foreground">
              <span>Basic Salary</span>
              <span className="tabular-nums">{basicSalary.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Hourly Rate (÷26÷8)</span>
              <span className="tabular-nums">{hourlyRate.toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>OT Rate (×{multiplier})</span>
              <span className="tabular-nums">{otRate.toFixed(2)}</span>
            </div>
            <div className="pt-1 space-y-1">
              <label className="text-muted-foreground">Hours Needed</label>
              <Input
                type="number"
                step="0.5"
                autoFocus
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className="h-7 text-xs"
                placeholder="e.g. 10"
              />
            </div>
            <div className="flex justify-between font-semibold pt-1 border-t">
              <span>Total Cost</span>
              <span className="tabular-nums">{totalCost.toFixed(2)}</span>
            </div>
            <Button
              size="sm"
              className="w-full h-7 text-xs mt-1"
              disabled={hoursNum <= 0}
              onClick={() => {
                onApply(totalCost);
                setOpen(false);
                setHours("");
              }}
            >
              Apply to line item
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Statutory Contribution calculator.
 *
 * Automated from Basic Salary using **the same rules the Payroll Summary
 * applies** — employer EPF, SOCSO and EIS — rather than the flat 15% of basic
 * it used to guess with. Those rules are:
 *
 *   EPF   — a percentage of Basic Salary only: 13%, 12% above RM5,000 a
 *           month, 4% from age 60. The only genuine percentage of the three.
 *   SOCSO — read off the published Act 4 contribution table on Basic + OT,
 *           capped at the RM6,000 wage ceiling. Category 1 under 60,
 *           Category 2 from 60.
 *   EIS   — read off the published Act 800 table, same capped wage.
 *
 * The figures come from the server (`/api/statutory/estimate`), which is
 * where both published tables live, so the quotation, the claim and the
 * Payroll Summary cannot disagree about the same worker. See
 * `lib/statutory-api.ts` for why they are asked for rather than mirrored.
 *
 * **Everything is adjustable.** A quotation is a negotiating position, not a
 * payroll run: the salary, OT and age that go in can each be overridden, each
 * of the three contributions can be typed over, and the whole calculator can
 * be switched to a flat percentage — which is the behaviour this replaced, so
 * nothing that was possible before has been taken away. An overridden field
 * shows a reset control and the total always reflects what is on screen.
 */
function StatutoryCalculatorButton({
  siblingRows,
  workerAge,
  onApply,
}: {
  siblingRows: any[];
  /** From the parent contract's roster (derived from the IC). Null = unknown. */
  workerAge: number | null;
  onApply: (totalCost: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"payroll" | "percent">("payroll");
  const [percent, setPercent] = useState("15");

  // Overrides. Empty string means "follow the quotation / the server"; the
  // moment something is typed, that field stops tracking.
  const [basicOverride, setBasicOverride] = useState("");
  const [otOverride, setOtOverride] = useState("");
  const [ageOverride, setAgeOverride] = useState("");
  const [epfOverride, setEpfOverride] = useState("");
  const [socsoOverride, setSocsoOverride] = useState("");
  const [eisOverride, setEisOverride] = useState("");

  const basicSalaryRow = siblingRows.find((r) => r.rateType === "Basic Salary");
  const quotedBasic = basicSalaryRow ? Number(basicSalaryRow.duration) || 0 : 0;

  /**
   * The OT already quoted for this worker. The two OT lines hold the month's
   * total cost in `duration` against a RM1 unit price (see MONTHLY_MONEY_RATES),
   * so this is ringgit, not hours — which is exactly the base SOCSO and EIS
   * are read on.
   */
  const quotedOt = siblingRows
    .filter((r) => MONTHLY_MONEY_RATES.includes(r.rateType))
    .reduce((sum, r) => sum + (Number(r.duration) || 0), 0);

  const basic = basicOverride.trim() ? Number(basicOverride) || 0 : quotedBasic;
  const ot = otOverride.trim() ? Number(otOverride) || 0 : quotedOt;
  const age = ageOverride.trim() ? Number(ageOverride) || 0 : workerAge;

  const { data: estimate, isLoading, isError } = useQuery({
    queryKey: statutoryEstimateKey(basic, ot, age),
    queryFn: () => fetchStatutoryEstimate({ basic, ot, age }),
    // Nothing to contribute on a zero salary, and the server would refuse to
    // invent a band for it — see the "no wages" case in statutoryTables.ts.
    enabled: open && mode === "payroll" && basic > 0,
    staleTime: Infinity,
  });

  const epf = epfOverride.trim() ? Number(epfOverride) || 0 : (estimate?.epf ?? 0);
  const socso = socsoOverride.trim()
    ? Number(socsoOverride) || 0
    : (estimate?.socso ?? 0);
  const eis = eisOverride.trim() ? Number(eisOverride) || 0 : (estimate?.eis ?? 0);

  const percentNum = Number(percent) || 0;
  const payrollTotal = Math.round((epf + socso + eis) * 100) / 100;
  const percentTotal = Math.round(basic * (percentNum / 100) * 100) / 100;
  const totalCost = mode === "payroll" ? payrollTotal : percentTotal;

  const adjusted =
    !!basicOverride.trim() ||
    !!otOverride.trim() ||
    !!ageOverride.trim() ||
    !!epfOverride.trim() ||
    !!socsoOverride.trim() ||
    !!eisOverride.trim();

  function resetAll() {
    setBasicOverride("");
    setOtOverride("");
    setAgeOverride("");
    setEpfOverride("");
    setSocsoOverride("");
    setEisOverride("");
  }

  /** A contribution row: computed figure on the left, override box on the right. */
  const contributionRow = (
    label: string,
    computed: number | undefined,
    value: string,
    setValue: (v: string) => void,
    hint: string,
  ) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground truncate" title={hint}>
        {label}
      </span>
      <div className="flex items-center gap-1 shrink-0">
        {value.trim() && (
          <button
            type="button"
            onClick={() => setValue("")}
            className="text-muted-foreground hover:text-primary"
            title={`Reset to the calculated ${computed?.toFixed(2) ?? "0.00"}`}
          >
            <X className="w-3 h-3" />
          </button>
        )}
        <Input
          type="number"
          step="0.01"
          value={value}
          placeholder={computed == null ? "—" : computed.toFixed(2)}
          onChange={(e) => setValue(e.target.value)}
          className={`h-6 w-20 text-xs text-right tabular-nums ${
            value.trim() ? "border-primary text-primary" : ""
          }`}
        />
      </div>
    </div>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-muted-foreground hover:text-primary transition-colors"
          title="Statutory contribution calculator — EPF, SOCSO and EIS from Basic Salary"
        >
          <Calculator className="w-3.5 h-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-xs space-y-2" align="start">
        <div className="flex items-center justify-between">
          <p className="font-semibold text-sm">Statutory Contribution</p>
          <div className="flex items-center border border-border rounded-md overflow-hidden text-[10px]">
            <button
              type="button"
              onClick={() => setMode("payroll")}
              className={`px-1.5 py-0.5 transition-colors ${mode === "payroll" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
              title="EPF + SOCSO + EIS, the rules the Payroll Summary applies"
            >
              Payroll rules
            </button>
            <button
              type="button"
              onClick={() => setMode("percent")}
              className={`px-1.5 py-0.5 border-l border-border transition-colors ${mode === "percent" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
              title="A flat percentage of Basic Salary"
            >
              Flat %
            </button>
          </div>
        </div>

        {quotedBasic === 0 && !basicOverride.trim() ? (
          <p className="text-muted-foreground">
            No Basic Salary line found for this person yet — add that line
            first, or type a salary below, so the contribution can be
            calculated from it.
          </p>
        ) : (
          <>
            {/* What goes in. Each of these can be overridden without touching
                the quotation line it was read from. */}
            <div className="space-y-1 pb-1 border-b">
              {contributionRow(
                "Basic Salary",
                quotedBasic,
                basicOverride,
                setBasicOverride,
                "From this worker's Basic Salary line",
              )}
              {mode === "payroll" && (
                <>
                  {contributionRow(
                    "OT quoted",
                    quotedOt,
                    otOverride,
                    setOtOverride,
                    "Normal + Sun/PH OT already quoted — SOCSO and EIS are read on Basic + OT",
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-muted-foreground truncate"
                      title="From the roster's IC. Drives the EPF rate and the SOCSO category."
                    >
                      Age
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {ageOverride.trim() && (
                        <button
                          type="button"
                          onClick={() => setAgeOverride("")}
                          className="text-muted-foreground hover:text-primary"
                          title="Reset to the roster's age"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                      <Input
                        type="number"
                        step="1"
                        value={ageOverride}
                        placeholder={workerAge == null ? "unknown" : String(workerAge)}
                        onChange={(e) => setAgeOverride(e.target.value)}
                        className={`h-6 w-20 text-xs text-right tabular-nums ${
                          ageOverride.trim() ? "border-primary text-primary" : ""
                        }`}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>

            {mode === "payroll" ? (
              <>
                {isLoading && (
                  <p className="text-muted-foreground py-2">Calculating…</p>
                )}
                {isError && (
                  <p className="text-destructive py-2">
                    Couldn't reach the contribution tables. Switch to Flat % or
                    try again.
                  </p>
                )}
                {estimate && (
                  <div className="space-y-1">
                    {contributionRow(
                      `EPF (Part ${estimate.epfPart})`,
                      estimate.epf,
                      epfOverride,
                      setEpfOverride,
                      estimate.epfBand
                        ? `Act 452 Third Schedule, ${EPF_PART_LABEL[estimate.epfPart]}, ${bandLabel(estimate.epfBand)} on Basic Salary. ${(estimate.epfRate * 100).toFixed(0)}% of the band ceiling, not of the salary. Employee's own share RM${estimate.epfEmployee.toLocaleString()}.`
                        : `Act 452 Third Schedule, ${EPF_PART_LABEL[estimate.epfPart]}, ${(estimate.epfRate * 100).toFixed(0)}% of Basic Salary — above RM${estimate.rules.epfTableCeiling.toLocaleString()} the schedule stops banding. Employee's own share RM${estimate.epfEmployee.toLocaleString()}.`,
                    )}
                    {contributionRow(
                      `SOCSO (cat ${estimate.socsoCategory})`,
                      estimate.socso,
                      socsoOverride,
                      setSocsoOverride,
                      `Act 4 table, ${bandLabel(estimate.socsoBand)} on RM${estimate.cappedWages.toFixed(2)}. A stepped table, not a percentage.`,
                    )}
                    {contributionRow(
                      "EIS",
                      estimate.eis,
                      eisOverride,
                      setEisOverride,
                      estimate.eisExempt
                        ? `Nil — Act 800 covers employees under ${estimate.rules.seniorAge}, and this worker is ${estimate.age}. EPF and SOCSO still apply at that age; EIS does not.`
                        : `Act 800 table, ${bandLabel(estimate.eisBand)} on RM${estimate.cappedWages.toFixed(2)}. A stepped table, not a percentage.`,
                    )}
                    <p
                      className="text-[10px] text-muted-foreground pt-1 leading-snug"
                      title={statutoryExplanations(estimate).join("\n")}
                    >
                      {estimate.age == null
                        ? `Age unknown — under-${estimate.rules.seniorAge} basis.`
                        : `Age ${estimate.age}.`}{" "}
                      SOCSO/EIS on RM{estimate.cappedWages.toFixed(2)}
                      {estimate.ot > 0 ? " (Basic + OT" : " (Basic"}
                      {estimate.basic + estimate.ot > estimate.rules.ceiling
                        ? `, capped at RM${estimate.rules.ceiling.toLocaleString()})`
                        : ")"}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="pt-1 space-y-1">
                <label className="text-muted-foreground">
                  Statutory Contribution (%)
                </label>
                <Input
                  type="number"
                  step="0.1"
                  autoFocus
                  value={percent}
                  onChange={(e) => setPercent(e.target.value)}
                  className="h-7 text-xs"
                  placeholder="15"
                />
                <p className="text-[10px] text-muted-foreground leading-snug">
                  A flat percentage of Basic Salary. The Payroll Summary does
                  not work this way — use it to quote a negotiated figure, not
                  to predict what will actually be paid.
                </p>
              </div>
            )}

            <div className="flex justify-between font-semibold pt-1 border-t">
              <span>
                Total Cost
                {adjusted && (
                  <span className="ml-1 text-[10px] font-normal text-primary">
                    adjusted
                  </span>
                )}
              </span>
              <span className="tabular-nums">{totalCost.toFixed(2)}</span>
            </div>
            {adjusted && (
              <button
                type="button"
                onClick={resetAll}
                className="text-[10px] text-muted-foreground hover:text-primary flex items-center gap-1"
              >
                <X className="w-3 h-3" /> Reset every adjustment
              </button>
            )}
            <Button
              size="sm"
              className="w-full h-7 text-xs mt-1"
              disabled={totalCost <= 0 || (mode === "payroll" && isLoading)}
              onClick={() => {
                onApply(totalCost);
                setOpen(false);
                setPercent("15");
                resetAll();
              }}
            >
              Apply to line item
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

// Prorated basic salary for a part-month: the same 26-day / 8-hour month the
// OT calculator uses, so a day is salary ÷ 26 and an hour is that ÷ 8. The
// only variable is how many days of that month the person actually worked.
//
// `monthlySalary` is deliberately passed in rather than read off the row: once
// a prorated figure has been applied the row no longer holds a full month, and
// prorating a prorated number compounds without anything on screen saying so.
function BasicSalaryProrateButton({
  monthlySalary,
  onApply,
}: {
  monthlySalary: number;
  onApply: (proratedSalary: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("");

  const dailyRate = monthlySalary / 26;
  const hourlyRate = dailyRate / 8;
  const daysNum = Number(days) || 0;
  const prorated = dailyRate * daysNum;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-muted-foreground hover:text-primary transition-colors"
          title="Prorated basic salary calculator"
        >
          <Calculator className="w-3.5 h-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 text-xs space-y-2" align="start">
        <p className="font-semibold text-sm">Prorated Basic Salary</p>
        {monthlySalary === 0 ? (
          <p className="text-muted-foreground">
            No monthly basic salary on record for this person — set the salary
            on their manpower record, or type the full month into this line
            first, so the daily rate can be derived from it.
          </p>
        ) : (
          <>
            <div className="flex justify-between text-muted-foreground">
              <span>Monthly Basic Salary</span>
              <span className="tabular-nums">{monthlySalary.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Daily Rate (÷26)</span>
              <span className="tabular-nums">{dailyRate.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Hourly Rate (÷8)</span>
              <span className="tabular-nums">{hourlyRate.toFixed(2)}</span>
            </div>
            <div className="pt-1 space-y-1">
              <label className="text-muted-foreground">
                Days Worked This Month
              </label>
              <Input
                type="number"
                step="0.5"
                autoFocus
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="h-7 text-xs"
                placeholder="e.g. 18"
              />
            </div>
            <div className="flex justify-between font-semibold pt-1 border-t">
              <span>Prorated Salary</span>
              <span className="tabular-nums">{prorated.toFixed(2)}</span>
            </div>
            <Button
              size="sm"
              className="w-full h-7 text-xs mt-1"
              disabled={daysNum <= 0}
              onClick={() => {
                onApply(prorated);
                setOpen(false);
                setDays("");
              }}
            >
              Apply to line item
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

export default function ProposalTable({
  contractId,
  sorContractId,
  onTotalChange,
  variant = "quotation",
  sorType,
  parentManpower,
}: ProposalTableProps) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const category = variant;
  const isSupportServices = sorType === "Support Services SoR";
  // Support Services lines hold a quantity of units (a salary, an OT cost, a
  // headcount), never a length of time — "Duration" reads as the wrong thing
  // entirely on that SoR.
  const durationLabel = isSupportServices ? "Unit Qty" : "Duration";
  /** Unit as displayed, overriding what an older row happens to store. */
  const unitOf = (row: any) =>
    isSupportServices && MONTHLY_MONEY_RATES.includes(row.rateType)
      ? MONTHLY_MONEY_UNIT
      : row.durationUnit || "";
  const isDirectSor = usesCustomSor(sorType);

  // Approval lock for whichever document this table is. A submitted quotation
  // and an approved invoice are both read-only until someone starts a
  // revision; the server refuses the write either way, so every edit
  // affordance below is switched off rather than left to fail on click.
  const documentState = useQuery({
    queryKey: documentQueryKey(contractId, variant),
    queryFn: () => getDocumentState(contractId, variant),
  });
  const locked = documentState.data?.locked ?? false;
  // Invoice lines are an exact copy of the job completion document, put
  // there only by Import in the invoice stage box — never added, edited or
  // deleted here (the server refuses it too).
  const importOnly = variant === "invoice";
  const readOnly = locked || importOnly;
  const readOnlyTitle = importOnly
    ? "Imported from the job completion document — correct it there and Import again"
    : "Approved and locked — click Revise to reopen it";

  /**
   * Approve the invoice. Goes straight from Draft — this button is the whole
   * approval step now, so there is no separate Finalise to insist on first.
   */
  const approveInvoice = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/contracts/${contractId}/invoice-approve`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Could not approve the invoice");
      return body;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: documentQueryKey(contractId, "invoice") });
      qc.invalidateQueries();
      toast({
        title: "Invoice approved and locked",
        description: "Start a revision to change it — the approved state is kept.",
      });
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not approve the invoice",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  const { data: proposals, isLoading: proposalsLoading } =
    useGetProposalsByContract(
      contractId,
      { category },
      {
        query: {
          queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
        },
      },
    );
  const { data: sorData } = useGetSorByContract(sorContractId, {
    query: {
      queryKey: getGetSorByContractQueryKey(sorContractId),
      enabled: !isSupportServices && !isDirectSor,
    },
  });
  const { data: supportServicesSorData } = useQuery({
    queryKey: ["support-services-sor", sorContractId],
    queryFn: async () => {
      const res = await fetch(
        `/api/contracts/${sorContractId}/support-services-sor`,
      );
      if (!res.ok) throw new Error("Failed to load Support Services SoR");
      return res.json();
    },
    enabled: isSupportServices,
  });
  const { data: directSorData } = useQuery({
    queryKey: ["direct-sor", sorContractId],
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${sorContractId}/direct-sor`);
      if (!res.ok) throw new Error("Failed to load Direct SoR");
      return res.json();
    },
    enabled: isDirectSor,
  });

  useEffect(() => {
    if (isSupportServices && proposals) {
      void qc.invalidateQueries({ queryKey: ["contract-support-profitability", contractId] });
      void qc.invalidateQueries({ predicate: (query) => {
        const key = query.queryKey[0];
        return typeof key === "string" && (key.endsWith("/children") || key === "srfs" || key === "contracts" || key === "/api/contracts");
      } });
    }
  }, [proposals, contractId, isSupportServices, qc]);
  const data = proposals ?? [];

  const [addingLineFor, setAddingLineFor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [qtyEditId, setQtyEditId] = useState<number | null>(null);
  const [qtyValue, setQtyValue] = useState("");
  const [durEditId, setDurEditId] = useState<number | null>(null);
  const [durValue, setDurValue] = useState("");
  const [uomEditId, setUomEditId] = useState<number | null>(null);
  const [uomValue, setUomValue] = useState("");
  const uomCancelled = useRef(false);
  const [deletingPosition, setDeletingPosition] = useState<string | null>(null);

  const createP = useCreateProposal();
  const updateP = useUpdateProposal();
  const deleteP = useDeleteProposal();

  const sorMap = useMemo(() => {
    const map: Record<
      string,
      {
        hourly?: number | null;
        daily?: number | null;
        monthly?: number | null;
        otHourly?: number | null;
        otSunday?: number | null;
        hourlyCode?: string | null;
        dailyCode?: string | null;
        monthlyCode?: string | null;
        otHourlyCode?: string | null;
        otSundayCode?: string | null;
      }
    > = {};
    for (const s of sorData ?? []) {
      if (s.itemDescription)
        map[s.itemDescription] = {
          hourly: s.hourlyNormal,
          daily: s.dailyNormal,
          monthly: s.monthlyRate,
          otHourly: s.otHourlyNormal,
          otSunday: s.otHourlySunday,
          hourlyCode: s.hourlyNormalCode,
          dailyCode: s.dailyNormalCode,
          monthlyCode: s.monthlyRateCode,
          otHourlyCode: s.otHourlyNormalCode,
          otSundayCode: s.otHourlySundayCode,
        };
    }
    return map;
  }, [sorData]);

  const sorItems = (sorData ?? [])
    .map((s: any) => s.itemDescription)
    .filter(Boolean);

  const grouped = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const row of data) {
      const pos = row.parentPosition || row.position || "(no group)";
      // Invoice lines synced from MCS are per-worker — group by worker so two
      // people in the same position don't get merged into one row group.
      const period = variant === "invoice" && row.serviceDateFrom && row.serviceDateTo
        ? ` (${row.serviceDateFrom.split("-").reverse().join("/")} to ${row.serviceDateTo.split("-").reverse().join("/")})`
        : "";
      const key = (row.workerName ? `${row.workerName} — ${pos}` : pos) + period;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return Array.from(map.entries());
  }, [data, variant]);

  /**
   * Height of exactly the first two position/worker blocks, so the line items
   * scroll on their own instead of pushing the rest of the stage off screen —
   * the same window the Stage 4 job completion claim uses.
   *
   * Measured rather than guessed: a block is however many rate lines it holds,
   * so no fixed pixel value fits two of them on every quotation. Left uncapped
   * while two or fewer blocks are on the table.
   */
  const tableRef = useRef<HTMLTableElement>(null);
  const [maxHeight, setMaxHeight] = useState<number>();
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || grouped.length <= 2) {
      setMaxHeight(undefined);
      return;
    }
    const starts = table.querySelectorAll<HTMLTableRowElement>(
      "tr[data-group-start]",
    );
    const head = table.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    if (starts.length < 3) return;
    const top = starts[0].getBoundingClientRect().top;
    const cut = starts[2].getBoundingClientRect().top;
    setMaxHeight(Math.round(head + (cut - top)));
  }, [grouped, editingId, addingLineFor]);

  // Total for onTotalChange callback (ref-guarded to avoid loop on parent re-render)
  const total = useMemo(() => {
    return data.reduce(
      (sum: number, row: any) => sum + (Number(row.totalAmount) || 0),
      0,
    );
  }, [data]);

  const onTotalChangeRef = useRef(onTotalChange);
  onTotalChangeRef.current = onTotalChange;
  const lastSent = useRef<number | null>(null);
  const hasSetBaseline = useRef(false);
  useEffect(() => {
    if (proposalsLoading) return; // wait for the real line items, not the empty pre-load state
    if (!hasSetBaseline.current) {
      // First time the actual data has loaded — record this as the
      // baseline without pushing it up. A manual override made from the
      // SRF list table should stick until someone actually edits a line
      // item here, not get silently overwritten just by opening this
      // stage and letting the existing line items load in.
      hasSetBaseline.current = true;
      lastSent.current = total;
      return;
    }
    if (lastSent.current !== total) {
      lastSent.current = total;
      onTotalChangeRef.current?.(total);
    }
  }, [total, proposalsLoading]);

  const rateTypeOptions = [
    { label: "Daily Normal", key: "daily", unit: "Day", defaultDuration: "0" },
    { label: "Month", key: "monthly", unit: "Month", defaultDuration: "0" },
    {
      label: "Hourly Normal",
      key: "hourly",
      unit: "Hours",
      defaultDuration: "0",
    },
    {
      label: "OT Normal",
      key: "otHourly",
      unit: "Hours",
      defaultDuration: "0",
    },
    {
      label: "OT Sun/PH",
      key: "otSunday",
      unit: "Hours",
      defaultDuration: "0",
    },
  ];

  const autoPrice = (parentPosition: string, rateType: string) => {
    const sor = sorMap[parentPosition];
    if (!sor) return null;
    const match = rateTypeOptions.find((r) => r.label === rateType);
    if (!match) return null;
    return sor[match.key as keyof typeof sor] ?? null;
  };

  const autoCode = (parentPosition: string, rateType: string) => {
    const sor = sorMap[parentPosition];
    if (!sor) return null;
    const match = rateTypeOptions.find((r) => r.label === rateType);
    if (!match) return null;
    return sor[`${match.key}Code` as keyof typeof sor] ?? null;
  };

  const buildBody = (f: Record<string, string>): any => {
    const unitPriceNum = f.unitPrice ? Number(f.unitPrice) : 0;
    return {
      category,
      position: f.parentPosition || "",
      parentPosition: f.parentPosition || "",
      contractItem: f.parentPosition || "",
      contractItemRate: unitPriceNum,
      proposedSalary: null,
      itemCode: f.itemCode || null,
      rateType: f.rateType || null,
      qty: f.qty || "1",
      uom: f.uom || "Pax",
      duration: f.duration || null,
      durationUnit: f.durationUnit || null,
      unitPrice: String(unitPriceNum),
    };
  };

  // ── Batch-create all 5 rate variants when a position is selected ──
  const handleAddFromSoR = async (parent: string) => {
    const sor = sorMap[parent];
    if (!sor) {
      toast({ title: "Position not found in SoR", variant: "destructive" });
      return;
    }

    const batch = rateTypeOptions.map((rt) => {
      const price = sor[rt.key as keyof typeof sor] as
        | number
        | null
        | undefined;
      const code = sor[`${rt.key}Code` as keyof typeof sor] as
        | string
        | null
        | undefined;
      return {
        category,
        parentPosition: parent,
        position: parent,
        contractItem: parent,
        contractItemRate: price ?? 0,
        itemCode: code || "",
        rateType: rt.label,
        qty: "1",
        uom: "Pax",
        duration: rt.defaultDuration,
        durationUnit: rt.unit,
        unitPrice: price != null ? String(price) : "0",
        proposedSalary: null,
      };
    });

    try {
      for (const body of batch) {
        await createP.mutateAsync({ id: contractId, data: body });
      }
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: `${batch.length} line items added for ${parent}` });
    } catch {
      toast({ title: "Failed to add lines", variant: "destructive" });
    }
  };

  // Same idea as handleAddFromSoR, but for Direct SoR: instead of a fixed
  // set of 5 rate variants, each item carries however many rate lines
  // the user actually defined, each with its own label and unit — the
  // unit becomes durationUnit here, same field Fixed SoR uses, just
  // sourced from something the user typed rather than a fixed menu.
  const handleAddFromDirectSor = async (parent: string) => {
    const item = (directSorData ?? []).find(
      (i: any) => i.itemDescription === parent,
    );
    if (!item || !item.lines || item.lines.length === 0) {
      toast({
        title: "No rate lines found for this position",
        description: "Add rate lines to it on the Schedule of Rate tab first.",
        variant: "destructive",
      });
      return;
    }

    const batch = item.lines.map((line: any) => ({
      category,
      parentPosition: parent,
      position: parent,
      contractItem: parent,
      contractItemRate: line.rate ?? 0,
      itemCode: line.itemCode || "",
      rateType: line.label,
      qty: "1",
      uom: "Pax",
      duration: "0",
      durationUnit: line.unit || "",
      unitPrice: line.rate != null ? String(line.rate) : "0",
      proposedSalary: null,
    }));

    try {
      for (const body of batch) {
        await createP.mutateAsync({ id: contractId, data: body });
      }
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: `${batch.length} line items added for ${parent}` });
    } catch {
      toast({ title: "Failed to add lines", variant: "destructive" });
    }
  };

  // Support Services can quote a named worker from the roster or a position
  // with a manually entered salary. Keep each mode's input separate.
  const [ssMode, setSsMode] = useState<"existing" | "manual">("existing");
  const [ssPersonId, setSsPersonId] = useState("");
  const [ssPosition, setSsPosition] = useState("");
  const [ssBasicSalary, setSsBasicSalary] = useState("");
  const [ssAdding, setSsAdding] = useState(false);
  const [addPickerValue, setAddPickerValue] = useState("");
  const ssPerson = ssMode === "existing"
    ? (parentManpower ?? []).find((person) => String(person.id) === ssPersonId)
    : undefined;
  const ssSalaryInput = ssMode === "existing"
    ? (ssPerson ? String(ssPerson.salary ?? 0) : "")
    : ssBasicSalary;

  const handleAddSupportServicesLine = async () => {
    const rateRow = (supportServicesSorData ?? []).find(
      (r: any) => r.itemDescription === ssPosition,
    );
    if (readOnly || ssAdding) return;
    if (!rateRow) {
      toast({
        title: "Position not found in Support Services SoR",
        variant: "destructive",
      });
      return;
    }
    if (ssMode === "existing" && !ssPerson?.name) {
      toast({ title: "Select existing manpower", variant: "destructive" });
      return;
    }
    const workerName = ssMode === "existing" ? ssPerson!.name! : null;
    if (data.some((row) =>
      (row.workerName || null) === workerName &&
      (row.parentPosition || row.position) === ssPosition,
    )) {
      toast({ title: "This selection is already in the quotation", variant: "destructive" });
      return;
    }
    const basicSalary = Number(ssSalaryInput);
    if (!ssSalaryInput.trim() || !Number.isFinite(basicSalary) || basicSalary < 0) {
      toast({ title: "Enter a valid basic salary (RM)", variant: "destructive" });
      return;
    }
    const workerAge = ssPerson ? ssPerson.age ?? ageFromNric(ssPerson.nric) : null;
    setSsAdding(true);

    // Named workers use their roster age. Manual quotes use the calculator's
    // existing unknown-age basis; either estimate can be adjusted on the line.
    let statutoryQty = 0;
    try {
      const estimate = basicSalary > 0
        ? await qc.fetchQuery({
            queryKey: statutoryEstimateKey(basicSalary, 0, workerAge),
            queryFn: () => fetchStatutoryEstimate({ basic: basicSalary, ot: 0, age: workerAge }),
            staleTime: Infinity,
          })
        : null;
      statutoryQty = estimate?.total ?? 0;
    } catch {
      toast({
        title: "Statutory contribution left at 0",
        description:
          "Couldn't reach the contribution tables — use the calculator on the line to fill it in.",
      });
    }

    const lines: {
      rateType: string;
      unitQty: number;
      unitPrice: number | null;
      itemCode: string;
      durationUnit: string;
    }[] = [
      {
        rateType: "Basic Salary",
        unitQty: basicSalary,
        unitPrice: rateRow.basicSalaryRate,
        itemCode: rateRow.basicSalaryCode || "",
        durationUnit: "",
      },
      {
        rateType: "Monthly Management Fee",
        unitQty: 1,
        unitPrice: rateRow.managementFeeRate,
        itemCode: rateRow.managementFeeCode || "",
        durationUnit: "",
      },
      {
        rateType: "Statutory Contribution",
        unitQty: statutoryQty,
        unitPrice: rateRow.statutoryContributionRate,
        itemCode: rateRow.statutoryContributionCode || "",
        durationUnit: "",
      },
      {
        rateType: "Normal OT Hours",
        unitQty: 0,
        unitPrice: rateRow.normalOtRate,
        itemCode: rateRow.normalOtCode || "",
        durationUnit: MONTHLY_MONEY_UNIT,
      },
      {
        rateType: "Sun/PH OT Hours",
        unitQty: 0,
        unitPrice: rateRow.sunPhOtRate,
        itemCode: rateRow.sunPhOtCode || "",
        durationUnit: MONTHLY_MONEY_UNIT,
      },
      {
        rateType: "Monthly Training Allocation",
        unitQty: 0,
        unitPrice: rateRow.trainingAllocationRate,
        itemCode: rateRow.trainingAllocationCode || "",
        durationUnit: "",
      },
    ];

    try {
      for (const line of lines) {
        await createP.mutateAsync({
          id: contractId,
          data: {
            category,
            parentPosition: ssPosition,
            position: ssPosition,
            contractItem: ssPosition,
            contractItemRate: line.unitPrice ?? 0,
            itemCode: line.itemCode,
            rateType: line.rateType,
            workerName,
            qty: "1",
            uom: "Pax",
            duration: String(line.unitQty),
            durationUnit: line.durationUnit,
            unitPrice: line.unitPrice != null ? String(line.unitPrice) : "0",
            proposedSalary: null,
          },
        });
      }
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({
        title: `${lines.length} line items added for ${workerName || ssPosition}`,
      });
      setSsPosition("");
      setSsPersonId("");
      setSsBasicSalary("");
    } catch {
      toast({ title: "Failed to add lines", variant: "destructive" });
    } finally {
      setSsAdding(false);
    }
  };

  const emptyLine = {
    parentPosition: "",
    itemCode: "",
    rateType: "Daily Normal",
    qty: "1",
    uom: "Pax",
    duration: "0",
    durationUnit: "Day",
    unitPrice: "",
  };
  const [editForm, setEditForm] = useState<Record<string, string>>(emptyLine);

  const handleAddLine = async (parent: string) => {
    const body = buildBody({ ...editForm, parentPosition: parent });
    try {
      await createP.mutateAsync({ id: contractId, data: body });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      setAddingLineFor(null);
      setEditForm(emptyLine);
      toast({ title: "Line item added" });
    } catch {
      toast({ title: "Failed to add line", variant: "destructive" });
    }
  };

  const startEdit = (row: any) => {
    setEditingId(row.id);
    setEditForm({
      parentPosition: row.parentPosition || row.position || "",
      itemCode: row.itemCode || "",
      rateType: row.rateType || "Daily Normal",
      qty: row.qty != null ? String(row.qty) : "1",
      uom: row.uom || "Pax",
      duration: row.duration != null ? String(row.duration) : "0",
      durationUnit: row.durationUnit || "Day",
      unitPrice: row.unitPrice != null ? String(row.unitPrice) : "",
    });
  };

  const handleUpdate = async () => {
    try {
      await updateP.mutateAsync({ id: editingId!, data: buildBody(editForm) });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      setEditingId(null);
      toast({ title: "Line updated" });
    } catch {
      toast({ title: "Update failed", variant: "destructive" });
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this line item?")) return;
    try {
      await deleteP.mutateAsync({ id });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: "Deleted" });
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  // Deletes every line item under one position group at once — the whole
  // "Operation Engineer" block (all 5 rate variants), not just one row
  // within it. Runs the deletes in parallel and refetches once at the end.
  const handleDeletePosition = async (parent: string, rows: any[]) => {
    if (
      !confirm(
        `Remove "${parent}" entirely? This deletes all ${rows.length} line item(s) under it — this can't be undone.`,
      )
    )
      return;
    setDeletingPosition(parent);
    try {
      await Promise.all(rows.map((row) => deleteP.mutateAsync({ id: row.id })));
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: `${parent} removed` });
    } catch {
      toast({
        title: "Failed to remove position",
        description: "Some line items may still remain — try again.",
        variant: "destructive",
      });
    } finally {
      setDeletingPosition(null);
    }
  };

  // Inline QTY edit
  const startQtyEdit = (row: any) => {
    setQtyEditId(row.id);
    setQtyValue(row.qty != null ? String(row.qty) : "1");
  };
  const saveQty = async (id: number) => {
    const newQty = Number(qtyValue);
    if (isNaN(newQty)) return;
    try {
      await updateP.mutateAsync({ id, data: { qty: String(newQty) } });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      setQtyEditId(null);
    } catch {
      toast({ title: "Qty update failed", variant: "destructive" });
    }
  };

  // Inline UOM edit. Free text (Pax, Month, Lot, ...) with a few common
  // units offered as suggestions. A blank or unchanged value saves nothing,
  // so a stray click never blanks the printed UOM.
  const startUomEdit = (row: any) => {
    uomCancelled.current = false;
    setUomEditId(row.id);
    setUomValue(row.uom ?? "");
  };
  const saveUom = async (row: any) => {
    const newUom = uomValue.trim();
    if (uomCancelled.current || !newUom || newUom === (row.uom ?? "")) {
      setUomEditId(null);
      return;
    }
    try {
      await updateP.mutateAsync({ id: row.id, data: { uom: newUom } });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      setUomEditId(null);
    } catch {
      toast({ title: "UOM update failed", variant: "destructive" });
    }
  };

  // Inline Duration edit
  const startDurEdit = (row: any) => {
    setDurEditId(row.id);
    setDurValue(row.duration != null ? String(row.duration) : "0");
  };
  const saveDur = async (id: number) => {
    const newDur = Number(durValue);
    if (isNaN(newDur)) return;
    try {
      await updateP.mutateAsync({ id, data: { duration: String(newDur) } });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      setDurEditId(null);
    } catch {
      toast({ title: `${durationLabel} update failed`, variant: "destructive" });
    }
  };

  // Shared "Apply" handler for the OT and Statutory Contribution
  // calculators — writes the computed TOTAL COST straight into
  // duration, with unitPrice locked to 1, same pattern Basic Salary already
  // uses (duration = the real dollar amount, rate ≈ 1) — so totalAmount
  // (duration × unitPrice, computed server-side) comes out to exactly the
  // total cost shown in the calculator, not an hours count.
  const applyOtCalculation = async (id: number, totalCost: number) => {
    try {
      await updateP.mutateAsync({
        id,
        data: {
          duration: String(totalCost),
          unitPrice: "1",
          durationUnit: MONTHLY_MONEY_UNIT,
        },
      });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: "OT total cost applied" });
    } catch {
      toast({
        title: "Failed to apply OT calculation",
        variant: "destructive",
      });
    }
  };

  /**
   * The person's full monthly basic salary, taken from the parent contract's
   * manpower roster so it survives a prorated figure being written onto the
   * line. Falls back to whatever the row holds for people who aren't on the
   * roster — better a prorate off the typed figure than no calculator at all.
   */
  /**
   * The worker's age, for the statutory calculator: EPF drops to 4% and SOCSO
   * moves to Category 2 from 60. Taken from the parent contract's roster, the
   * same place the Payroll Summary reads it, so a quotation and the claim it
   * becomes agree. Null where the line names no worker or the roster has no
   * IC — the under-60 basis, which is what the claim also falls back to.
   */
  const workerAgeFor = (row: any): number | null => {
    if (!row.workerName) return null;
    const person = (parentManpower ?? []).find(
      (m) => m.name === row.workerName && m.position === row.parentPosition,
    );
    if (!person) return null;
    return person.age ?? ageFromNric(person.nric);
  };

  const fullMonthlySalary = (row: any) => {
    if (!row.workerName) return Number(row.duration) || 0;
    const person = (parentManpower ?? []).find(
      (m) => m.name === row.workerName && m.position === row.parentPosition,
    );
    const fromRoster = Number(person?.salary);
    return Number.isFinite(fromRoster) && fromRoster > 0
      ? fromRoster
      : Number(row.duration) || 0;
  };

  // Unlike applyOtCalculation this touches `duration` alone: the Basic Salary
  // line keeps its own SoR unit price, which is not always RM1.
  const applyProratedSalary = async (id: number, amount: number) => {
    try {
      await updateP.mutateAsync({
        id,
        data: { duration: String(Math.round(amount * 100) / 100) },
      });
      qc.invalidateQueries({
        queryKey: getGetProposalsByContractQueryKey(contractId, { category }),
      });
      toast({ title: "Prorated basic salary applied" });
    } catch {
      toast({
        title: "Failed to apply prorated salary",
        variant: "destructive",
      });
    }
  };

  const numCell = (n: number | string | null | undefined) => {
    if (n == null) return "—";
    const num = typeof n === "string" ? parseFloat(n) : n;
    if (isNaN(num)) return "—";
    return num.toLocaleString("en-MY", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const formNumber = (
    key: string,
    placeholder: string,
    state: Record<string, string>,
    setState: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  ) => (
    <Input
      type="number"
      step="0.01"
      value={state[key] ?? ""}
      onChange={(e) => setState((p) => ({ ...p, [key]: e.target.value }))}
      placeholder={placeholder}
      className="h-7 text-xs px-2"
    />
  );

  return (
    <div className="bg-card border rounded-lg overflow-hidden">
      <div className="px-4 py-2.5 border-b bg-muted/30 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-semibold">
            {variant === "invoice"
              ? "Invoice Line Items"
              : "Quotation Line Items"}
          </h3>
          {/* Revise stays in the contract form's own workflow bar: that one
              also has to write the new status back into the form's state,
              which this table cannot reach. Here it is the lock and the
              history, next to the lines they describe. */}
          <DocumentApprovalBar
            contractId={contractId}
            kind={variant}
            showRevise={false}
          />
        </div>
        <div
          className={`flex items-center justify-end gap-2 flex-wrap ${importOnly ? "hidden" : ""}`}
        >
          {isSupportServices ? (
            <>
              <Select
                value={ssMode}
                onValueChange={(value) => {
                  setSsMode(value as "existing" | "manual");
                  setSsPosition("");
                  setSsPersonId("");
                }}
                disabled={readOnly || ssAdding}
              >
                <SelectTrigger aria-label="Quotation entry method" className="h-7 text-xs w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="existing">Existing Manpower</SelectItem>
                  <SelectItem value="manual">Position + Manual Salary</SelectItem>
                </SelectContent>
              </Select>
              <SearchableSelect
                value={ssPosition}
                onChange={(position) => {
                  setSsPosition(position);
                  setSsPersonId("");
                }}
                options={(supportServicesSorData ?? [])
                  .filter((rate: any) => ssMode === "existing" || !data.some((row) =>
                    !row.workerName && (row.parentPosition || row.position) === rate.itemDescription,
                  ))
                  .map((r: any) => ({ value: r.itemDescription, label: r.itemDescription }))}
                placeholder="Select Position…"
                searchPlaceholder="Search positions…"
                emptyText="No matching position available."
                className="h-7 text-xs w-44"
                disabled={readOnly || ssAdding}
              />
              {ssMode === "existing" && (
                <SearchableSelect
                  value={ssPersonId}
                  onChange={setSsPersonId}
                  options={(parentManpower ?? [])
                    .filter((person) => person.name && !data.some((row) =>
                      row.workerName === person.name &&
                      (row.parentPosition || row.position) === ssPosition,
                    ))
                    .map((person) => ({
                      value: String(person.id),
                      label: `${person.name} — ${person.position}`,
                    }))}
                  placeholder="Select Name…"
                  searchPlaceholder="Search by name or position…"
                  emptyText="No matching manpower available."
                  className="h-7 text-xs w-52"
                  disabled={readOnly || ssAdding || !ssPosition}
                />
              )}
              <Input
                type="number"
                min="0"
                step="0.01"
                aria-label="Basic Salary (RM)"
                placeholder="Basic Salary (RM)"
                value={ssSalaryInput}
                readOnly={ssMode === "existing"}
                title={ssMode === "existing" ? "Basic salary from the selected manpower record" : undefined}
                onChange={(e) => setSsBasicSalary(e.target.value)}
                disabled={readOnly || ssAdding}
                className="h-7 text-xs w-44"
              />
              <Button
                size="sm"
                className="h-7 text-xs gap-1"
                type="button"
                disabled={
                  readOnly || ssAdding || !ssPosition || !ssSalaryInput.trim() ||
                  (ssMode === "existing" && !ssPerson?.name) ||
                  !Number.isFinite(Number(ssSalaryInput)) || Number(ssSalaryInput) < 0
                }
                onClick={handleAddSupportServicesLine}
              >
                {ssAdding
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  : <Plus className="w-3.5 h-3.5" />} Add
              </Button>
            </>
          ) : isDirectSor ? (
            <SearchableSelect
              value={addPickerValue}
              onChange={(v) => {
                setAddPickerValue("");
                if (v) handleAddFromDirectSor(v);
              }}
              options={(() => {
                const existing = new Set(grouped.map(([p]) => p));
                return (directSorData ?? [])
                  .map((i: any) => i.itemDescription)
                  .filter((s: string) => s && !existing.has(s));
              })().map((s: string) => ({ value: s, label: s }))}
              placeholder="+ Add from Schedule of Rates"
              searchPlaceholder="Search position…"
              emptyText="All SoR items added"
              className="w-[240px] bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground border-0"
            />
          ) : (
            <SearchableSelect
              value={addPickerValue}
              onChange={(v) => {
                setAddPickerValue("");
                if (v) handleAddFromSoR(v);
              }}
              options={(() => {
                const existing = new Set(grouped.map(([p]) => p));
                return sorItems
                  .filter((s: string) => !existing.has(s))
                  .map((s: string) => ({ value: s, label: s }));
              })()}
              placeholder="+ Add from Schedule of Rates"
              searchPlaceholder="Search position…"
              emptyText="All SoR items added"
              className="w-[240px] bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground border-0"
            />
          )}
        </div>
      </div>

      {proposalsLoading ? (
        <div className="p-4 space-y-2">
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
        </div>
      ) : data.length === 0 ? (
        <div className="p-8 text-center">
          <Calculator className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
          <h4 className="text-sm font-semibold text-muted-foreground">
            No line items yet
          </h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
            {variant === "invoice"
              ? "Use Import in the Invoice Stage above once the job completion document is approved."
              : "Pick a position from the Schedule of Rates to auto-generate all rate variants."}
          </p>
        </div>
      ) : (
        <div className="overflow-auto overscroll-contain" style={{ maxHeight }}>
          <datalist id="proposal-uom-options">
            {["Pax", "Month", "Day", "Hour", "Lot", "Unit", "Trip"].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <table ref={tableRef} className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-10">
                  Item
                </th>
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-24">
                  Code
                </th>
                <th className="text-left px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10">
                  Description
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-14">
                  Qty
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-16">
                  UOM
                </th>
                <th className="text-center px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-28">
                  {durationLabel}
                </th>
                <th className="text-right px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-24">
                  Unit Price (RM)
                </th>
                <th className="text-right px-3 py-2 font-semibold text-primary-foreground bg-primary sticky top-0 z-10 w-24">
                  Total (RM)
                </th>
                <th className="px-3 py-2 w-16 bg-primary sticky top-0 z-10"></th>
              </tr>
            </thead>
            <tbody>
              {grouped.map(([parent, rows]) => (
                <Fragment key={parent}>
                  <tr
                    data-group-start=""
                    className="border-b border-border/60 bg-sky-50/30"
                  >
                    <td
                      className="px-3 py-1.5 font-bold text-primary text-[11px]"
                      colSpan={8}
                    >
                      {parent}
                    </td>
                    <td className="px-3 py-1">
                      {!importOnly && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0"
                        disabled={deletingPosition === parent}
                        onClick={() => handleDeletePosition(parent, rows)}
                        title={`Remove ${parent} entirely — all line items under it`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      </Button>
                      )}
                    </td>
                  </tr>
                  {rows.map((row: any, idx: number) => (
                    <tr
                      key={row.id}
                      className="border-b border-border/40 hover:bg-muted/20"
                    >
                      {editingId === row.id ? (
                        <td className="px-2 py-1.5" colSpan={9}>
                          <div className="grid grid-cols-12 gap-2 items-end">
                            <div className="col-span-1">
                              {formNumber(
                                "itemCode",
                                "Code",
                                editForm,
                                setEditForm,
                              )}
                            </div>
                            <div className="col-span-2">
                              <Select
                                value={editForm.rateType}
                                onValueChange={(v) => {
                                  const price = autoPrice(
                                    editForm.parentPosition || "",
                                    v,
                                  );
                                  const code = autoCode(
                                    editForm.parentPosition || "",
                                    v,
                                  );
                                  const unit =
                                    rateTypeOptions.find((r) => r.label === v)
                                      ?.unit || "Day";
                                  setEditForm((p) => ({
                                    ...p,
                                    rateType: v,
                                    unitPrice:
                                      price != null
                                        ? String(price)
                                        : p.unitPrice,
                                    itemCode:
                                      code != null ? String(code) : p.itemCode,
                                    durationUnit: unit,
                                  }));
                                }}
                              >
                                <SelectTrigger className="h-7 text-xs px-2">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {rateTypeOptions.map((r) => (
                                    <SelectItem key={r.label} value={r.label}>
                                      {r.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-1">
                              {formNumber("qty", "Qty", editForm, setEditForm)}
                            </div>
                            <div className="col-span-1">
                              <Input
                                className="h-7 text-xs px-2"
                                value={editForm.uom}
                                onChange={(e) =>
                                  setEditForm((p) => ({
                                    ...p,
                                    uom: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <div className="col-span-1">
                              {formNumber(
                                "duration",
                                isSupportServices ? "Unit Qty" : "Dur",
                                editForm,
                                setEditForm,
                              )}
                            </div>
                            <div className="col-span-1">
                              <Select
                                value={editForm.durationUnit}
                                onValueChange={(v) =>
                                  setEditForm((p) => ({
                                    ...p,
                                    durationUnit: v,
                                  }))
                                }
                              >
                                <SelectTrigger className="h-7 text-xs px-2">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Day">Day</SelectItem>
                                  <SelectItem value="Month">Month</SelectItem>
                                  <SelectItem value="Hours">Hours</SelectItem>
                                  <SelectItem value={MONTHLY_MONEY_UNIT}>
                                    {MONTHLY_MONEY_UNIT}
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="col-span-1">
                              {formNumber(
                                "unitPrice",
                                "Price",
                                editForm,
                                setEditForm,
                              )}
                            </div>
                            <div className="col-span-4 flex gap-1 items-end">
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={handleUpdate}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </div>
                        </td>
                      ) : (
                        <>
                          <td className="px-3 py-1.5 text-center tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-1.5 tabular-nums">
                            {row.itemCode || "—"}
                          </td>
                          <td className="px-3 py-1.5">
                            <span className="font-medium">{parent}</span>
                            <span className="text-muted-foreground">
                              {" "}
                              ({row.rateType || ""})
                            </span>
                            {variant === "invoice" &&
                              row.workerName &&
                              !row.isManuallyEdited && (
                                <span
                                  className="ml-1.5 text-[9px] px-1 py-0.5 rounded bg-sky-100 text-sky-700 align-middle"
                                  title="Imported from the job completion document"
                                >
                                  Imported
                                </span>
                              )}
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            {qtyEditId === row.id ? (
                              <Input
                                type="number"
                                step="0.01"
                                autoFocus
                                className="h-6 text-xs px-1 w-16 text-center mx-auto"
                                value={qtyValue}
                                onChange={(e) => setQtyValue(e.target.value)}
                                onBlur={() => saveQty(row.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveQty(row.id);
                                }}
                              />
                            ) : (
                              <span
                                className={
                                  readOnly
                                    ? `rounded px-1.5 py-0.5 inline-block tabular-nums ${importOnly ? "" : "cursor-not-allowed opacity-60"}`
                                    : "cursor-pointer hover:bg-primary/10 rounded px-1.5 py-0.5 inline-block tabular-nums"
                                }
                                onClick={() => {
                                  if (!readOnly) startQtyEdit(row);
                                }}
                                title={readOnly ? readOnlyTitle : "Click to edit qty"}
                              >
                                {numCell(row.qty)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            {uomEditId === row.id ? (
                              <Input
                                autoFocus
                                list="proposal-uom-options"
                                maxLength={20}
                                className="h-6 text-xs px-1 w-20 text-center mx-auto"
                                value={uomValue}
                                onChange={(e) => setUomValue(e.target.value)}
                                onBlur={() => saveUom(row)}
                                onKeyDown={(e) => {
                                  // Enter blurs, so the save runs once
                                  // (from onBlur), never twice.
                                  if (e.key === "Enter") e.currentTarget.blur();
                                  if (e.key === "Escape") {
                                    uomCancelled.current = true;
                                    setUomEditId(null);
                                  }
                                }}
                              />
                            ) : (
                              <span
                                className={
                                  readOnly
                                    ? `rounded px-1.5 py-0.5 inline-block ${importOnly ? "" : "cursor-not-allowed opacity-60"}`
                                    : "cursor-pointer hover:bg-primary/10 rounded px-1.5 py-0.5 inline-block"
                                }
                                onClick={() => {
                                  if (!readOnly) startUomEdit(row);
                                }}
                                title={readOnly ? readOnlyTitle : "Click to edit UOM"}
                              >
                                {row.uom || "—"}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-center tabular-nums">
                            {durEditId === row.id ? (
                              <Input
                                type="number"
                                step={isSupportServices ? "0.01" : "0.5"}
                                autoFocus
                                className="h-6 text-xs px-1 w-20 text-center mx-auto"
                                value={durValue}
                                onChange={(e) => setDurValue(e.target.value)}
                                onBlur={() => saveDur(row.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") saveDur(row.id);
                                }}
                              />
                            ) : (
                              <div className="flex items-center justify-center gap-1">
                                <span
                                  className={
                                    readOnly
                                      ? `rounded px-1.5 py-0.5 inline-block tabular-nums ${importOnly ? "" : "cursor-not-allowed opacity-60"}`
                                      : "cursor-pointer hover:bg-primary/10 rounded px-1.5 py-0.5 inline-block tabular-nums"
                                  }
                                  onClick={() => {
                                    if (!readOnly) startDurEdit(row);
                                  }}
                                  title={
                                    readOnly
                                      ? readOnlyTitle
                                      : `Click to edit ${durationLabel.toLowerCase()}`
                                  }
                                >
                                  {row.duration != null
                                    ? `${numCell(row.duration)} ${unitOf(row)}`
                                    : "—"}
                                </span>
                                {!importOnly &&
                                  (row.rateType === "Normal OT Hours" ||
                                  row.rateType === "Sun/PH OT Hours") && (
                                  <OtCalculatorButton
                                    row={row}
                                    siblingRows={rows.filter(
                                      (r: any) =>
                                        r.parentPosition ===
                                          row.parentPosition &&
                                        r.workerName === row.workerName,
                                    )}
                                    onApply={(totalCost) =>
                                      applyOtCalculation(row.id, totalCost)
                                    }
                                  />
                                )}
                                {row.rateType === "Basic Salary" && (
                                  <BasicSalaryProrateButton
                                    monthlySalary={fullMonthlySalary(row)}
                                    onApply={(prorated) =>
                                      applyProratedSalary(row.id, prorated)
                                    }
                                  />
                                )}
                                {row.rateType === "Statutory Contribution" && (
                                  <StatutoryCalculatorButton
                                    siblingRows={rows.filter(
                                      (r: any) =>
                                        r.parentPosition ===
                                          row.parentPosition &&
                                        r.workerName === row.workerName,
                                    )}
                                    workerAge={workerAgeFor(row)}
                                    onApply={(totalCost) =>
                                      applyOtCalculation(row.id, totalCost)
                                    }
                                  />
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">
                            {numCell(row.unitPrice)}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums font-semibold">
                            {numCell(row.totalAmount)}
                          </td>
                          <td className="px-3 py-1.5">
                            <div className={`flex gap-1 ${importOnly ? "hidden" : ""}`}>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 w-6 p-0"
                                onClick={() => startEdit(row)}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 w-6 p-0"
                                onClick={() => handleDelete(row.id)}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-red-500" />
                              </Button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  {addingLineFor === parent && (
                    <tr className="border-b border-border/40 bg-amber-50/30">
                      <td className="px-2 py-1.5" colSpan={9}>
                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-1">
                            {formNumber(
                              "itemCode",
                              "Code",
                              editForm,
                              setEditForm,
                            )}
                          </div>
                          <div className="col-span-2">
                            <Select
                              value={editForm.rateType}
                              onValueChange={(v) => {
                                const price = autoPrice(parent, v);
                                const code = autoCode(parent, v);
                                const unit =
                                  rateTypeOptions.find((r) => r.label === v)
                                    ?.unit || "Day";
                                setEditForm((p) => ({
                                  ...p,
                                  rateType: v,
                                  unitPrice:
                                    price != null ? String(price) : p.unitPrice,
                                  itemCode:
                                    code != null ? String(code) : p.itemCode,
                                  durationUnit: unit,
                                }));
                              }}
                            >
                              <SelectTrigger className="h-7 text-xs px-2">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {rateTypeOptions.map((r) => (
                                  <SelectItem key={r.label} value={r.label}>
                                    {r.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-1">
                            {formNumber("qty", "Qty", editForm, setEditForm)}
                          </div>
                          <div className="col-span-1">
                            <Input
                              className="h-7 text-xs px-2"
                              value={editForm.uom}
                              onChange={(e) =>
                                setEditForm((p) => ({
                                  ...p,
                                  uom: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="col-span-1">
                            {formNumber(
                              "duration",
                              isSupportServices ? "Unit Qty" : "Dur",
                              editForm,
                              setEditForm,
                            )}
                          </div>
                          <div className="col-span-1">
                            <Select
                              value={editForm.durationUnit}
                              onValueChange={(v) =>
                                setEditForm((p) => ({ ...p, durationUnit: v }))
                              }
                            >
                              <SelectTrigger className="h-7 text-xs px-2">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Day">Day</SelectItem>
                                <SelectItem value="Month">Month</SelectItem>
                                <SelectItem value="Hours">Hours</SelectItem>
                                <SelectItem value={MONTHLY_MONEY_UNIT}>
                                  {MONTHLY_MONEY_UNIT}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-1">
                            {formNumber(
                              "unitPrice",
                              "Price",
                              editForm,
                              setEditForm,
                            )}
                          </div>
                          <div className="col-span-4 flex gap-1 items-end">
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => handleAddLine(parent)}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              onClick={() => {
                                setAddingLineFor(null);
                                setEditForm(emptyLine);
                              }}
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!importOnly && addingLineFor !== parent && (
                    <tr className="border-b border-border/60">
                      <td className="px-3 py-1" colSpan={9}>
                        <button
                          className="text-[10px] text-primary hover:underline flex items-center gap-1"
                          onClick={() => {
                            setAddingLineFor(parent);
                            setEditForm(emptyLine);
                          }}
                        >
                          <Plus className="w-3 h-3" /> Add line for {parent}
                        </button>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}
