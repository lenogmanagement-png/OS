/**
 * Employer statutory contributions — EPF, SOCSO and EIS.
 *
 * The rules and the three published contribution schedules live server-side,
 * in `artifacts/api-server/src/lib/statutoryTables.ts`, and are asked for
 * rather than mirrored here. That is a deliberate exception to this app's
 * usual habit of duplicating a small derivation on both sides: EPF, SOCSO and
 * EIS are stepped schedules transcribed from three Acts, not formulas, and a
 * second hand-typed copy is exactly the mistranscription the server-side
 * comment warns about. The Payroll Summary, the Support Services claim and
 * the quotation calculator therefore all reach one implementation.
 */

/** One row of a published contribution table. */
export interface ContributionBand {
  /** Row number in the published table, 1-based — what payroll would cite. */
  no: number;
  from: number;
  /** Null on the final, open band. */
  upTo: number | null;
  employer: number;
}

/** Which EPF Third Schedule Part an employee contributes under. */
export type EpfPart = "A" | "C" | "E" | "F";

/** An EPF band carries both sides — the schedule publishes an employee column. */
export interface EpfBand extends ContributionBand {
  employee: number;
}

export interface StatutoryEstimate {
  /** Employer EPF, read off the Third Schedule band — not a % of `basic`. */
  epf: number;
  socso: number;
  eis: number;
  total: number;
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 ceiling — the SOCSO and EIS base. */
  cappedWages: number;
  /** The Part's employer rate — struck on the band ceiling, not on `basic`. */
  epfRate: number;
  epfEmployeeRate: number;
  epfEmployee: number;
  epfPart: EpfPart;
  /** Null with no wages, with wages above RM20,000, or on Part F. */
  epfBand: EpfBand | null;
  /** 1 = under 60, 2 = 60 and over (no Invalidity Scheme). */
  socsoCategory: 1 | 2;
  socsoBand: ContributionBand | null;
  /** Null with no wages, and null from age 60, where EIS no longer applies. */
  eisBand: ContributionBand | null;
  /** True from age 60: Act 800 coverage has ended, so EIS is nil. */
  eisExempt: boolean;
  age: number | null;
  rules: {
    ceiling: number;
    seniorAge: number;
    epfSalaryThreshold: number;
    /** Above this the EPF schedule stops banding and names a flat rate. */
    epfTableCeiling: number;
  };
}

export async function fetchStatutoryEstimate(input: {
  basic: number;
  ot?: number;
  age?: number | null;
}): Promise<StatutoryEstimate> {
  const params = new URLSearchParams({ basic: String(input.basic) });
  if (input.ot) params.set("ot", String(input.ot));
  // Age is genuinely optional: a quotation line names a position, often no
  // particular person. Omitted means "unknown", which the server treats as
  // the under-60 basis — not zero, which would read as a newborn.
  if (input.age != null) params.set("age", String(input.age));

  const res = await fetch(`/api/statutory/estimate?${params}`, {
    credentials: "include",
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return body as StatutoryEstimate;
}

/** Query key for the estimate — inputs only, so react-query caches per figure. */
export const statutoryEstimateKey = (
  basic: number,
  ot: number,
  age: number | null,
) => ["statutory-estimate", basic, ot, age] as const;

/**
 * Age from a Malaysian IC, whose first six digits are YYMMDD.
 *
 * Mirrors `ageFromNric` in `lib/db/src/schema/manpower.ts` and the copy in
 * `pages/contract-workspace.tsx`. The manpower roster already sends a derived
 * `age` back, and that is preferred where it is present — this is the
 * fallback for a row that carries an IC but no computed age.
 */
export function ageFromNric(nric: string | null | undefined): number | null {
  if (!nric) return null;
  const digits = String(nric).replace(/\D/g, "");
  if (digits.length < 6) return null;

  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (!mm || mm > 12 || !dd || dd > 31) return null;

  const now = new Date();
  const year = yy <= now.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const dob = new Date(year, mm - 1, dd);
  if (dob.getMonth() !== mm - 1 || dob.getDate() !== dd) return null;

  let age = now.getFullYear() - year;
  const monthsApart = now.getMonth() - (mm - 1);
  if (monthsApart < 0 || (monthsApart === 0 && now.getDate() < dd)) age--;
  return age >= 0 && age < 150 ? age : null;
}

const money = (n: number) =>
  n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The Part of the EPF Third Schedule an employee contributes under, in words.
 * Mirrors the copy in `support-services-claim-api.ts`, which the claim and the
 * Payroll Summary use — this module is the quotation calculator's own client.
 */
export const EPF_PART_LABEL: Record<EpfPart, string> = {
  A: "Part A (under 60)",
  C: "Part C (permanent resident, 60 and over)",
  E: "Part E (Malaysian citizen, 60 and over)",
  F: "Part F (non-citizen)",
};

/** "band 34 (RM2,900–RM3,000)" — how payroll cites a stepped contribution. */
export function bandLabel(band: ContributionBand | null): string {
  if (!band) return "no wages";
  return `band ${band.no} (RM${money(band.from)}–${
    band.upTo == null ? "above" : `RM${money(band.upTo)}`
  })`;
}

/**
 * The one-line explanation of each figure, matching the wording the Support
 * Services claim and the Payroll Summary already use in their hover text.
 */
export function statutoryExplanations(st: StatutoryEstimate): string[] {
  const pct = (r: number) => `${parseFloat((r * 100).toFixed(3))}%`;
  return [
    st.epfBand
      ? `EPF Third Schedule ${EPF_PART_LABEL[st.epfPart]}, ${bandLabel(st.epfBand)} on Basic Salary RM${money(st.basic)} — ${pct(st.epfRate)} of the band ceiling = RM${money(st.epf)}`
      : `EPF Third Schedule ${EPF_PART_LABEL[st.epfPart]}, ${pct(st.epfRate)} of Basic Salary RM${money(st.basic)} = RM${money(st.epf)}`,
    `SOCSO Category ${st.socsoCategory}, ${bandLabel(st.socsoBand)} on RM${money(st.cappedWages)} = RM${money(st.socso)}`,
    st.eisExempt
      ? `EIS nil — Act 800 covers employees under ${st.rules.seniorAge}, and this worker is ${st.age}`
      : `EIS ${bandLabel(st.eisBand)} on RM${money(st.cappedWages)} = RM${money(st.eis)}`,
    st.age == null
      ? `Age unknown — under-${st.rules.seniorAge} basis applied (EPF Part A, SOCSO Category 1, EIS charged)`
      : `Age ${st.age}`,
    st.ot > 0
      ? `SOCSO and EIS are read on Basic + OT (RM${money(st.basic)} + RM${money(st.ot)}), capped at RM${money(st.rules.ceiling)}`
      : `SOCSO and EIS are read on Basic Salary, capped at RM${money(st.rules.ceiling)}`,
  ];
}
