/**
 * EPF, SOCSO and EIS contribution schedules, transcribed from the three
 * published rate documents:
 *
 *   - `attached_assets/NewContributionRateIncludingSKBBK.pdf` — Employees'
 *     Social Security Act 1969 (Act 4), new contribution rate including the
 *     Non-Employment Injury Security Scheme (SKBBK).
 *   - `attached_assets/151124-Rate Contribution ACT 800.pdf` — Employment
 *     Insurance System (Act 800).
 *   - `attached_assets/10. Effective 1 October 2025.pdf` — the EPF Act 1991
 *     (Act 452) Third Schedule, as amended by Act A1760/2025. See the EPF
 *     section further down for how its 401 bands per Part are applied.
 *
 * **None of the three is a percentage of wages.** All are stepped: the
 * monthly wage falls into a band and the band names a fixed ringgit amount.
 * The app used to approximate SOCSO and EIS as 1.75%/1.25% and 0.2% of the
 * capped wage, which reads plausibly but is wrong in every band — the
 * published amount is struck off the middle of the band, not its top, so the
 * flat percentage overstates the contribution at every salary (a RM3,000 wage
 * is RM51.65, not the RM52.50 that 1.75% gives). EPF errs the other way: its
 * amount is struck off the *top* of the band, so a flat rate understates it.
 *
 * The SOCSO and EIS bands are identical between the two Acts today. They are
 * still held as two separate tables, each mirroring its own document, because
 * they are two different Acts amended on their own schedules and a shared
 * band list would quietly mistranscribe the first one to diverge.
 *
 * Both of those tables end on an open band: wages above RM6,000 contribute
 * the same as the RM5,900–RM6,000 band, which is what the RM6,000 wage
 * ceiling means. EPF has no such ceiling.
 */

/** One row of a published contribution table. */
export type ContributionBand = {
  /** Row number in the published table, 1-based — what payroll would cite. */
  no: number;
  /** Top of the previous band; wages must exceed this to fall in here. */
  from: number;
  /** Wages up to and including this. Null on the final, open band. */
  upTo: number | null;
  /** Employer's contribution in ringgit for wages in this band. */
  employer: number;
};

/**
 * SOCSO has two categories, and which one applies is an age question:
 *
 *   1 — Employment Injury + Invalidity + SKBBK. Employees under 60.
 *   2 — Employment Injury + SKBBK only. Employees 60 and over, who are no
 *       longer covered by the Invalidity Scheme.
 *
 * This is the same age split the app already made when it switched between
 * 1.75% and 1.25%; the two categories are where those two figures came from.
 */
export type SocsoCategory = 1 | 2;

type SocsoRow = { upTo: number | null; category1: number; category2: number };

const SOCSO_ROWS: SocsoRow[] = [
  { upTo: 30, category1: 0.40, category2: 0.30 },
  { upTo: 50, category1: 0.70, category2: 0.50 },
  { upTo: 70, category1: 1.10, category2: 0.80 },
  { upTo: 100, category1: 1.50, category2: 1.10 },
  { upTo: 140, category1: 2.10, category2: 1.50 },
  { upTo: 200, category1: 2.95, category2: 2.10 },
  { upTo: 300, category1: 4.35, category2: 3.10 },
  { upTo: 400, category1: 6.15, category2: 4.40 },
  { upTo: 500, category1: 7.85, category2: 5.60 },
  { upTo: 600, category1: 9.65, category2: 6.90 },
  { upTo: 700, category1: 11.35, category2: 8.10 },
  { upTo: 800, category1: 13.15, category2: 9.40 },
  { upTo: 900, category1: 14.85, category2: 10.60 },
  { upTo: 1000, category1: 16.65, category2: 11.90 },
  { upTo: 1100, category1: 18.35, category2: 13.10 },
  { upTo: 1200, category1: 20.15, category2: 14.40 },
  { upTo: 1300, category1: 21.85, category2: 15.60 },
  { upTo: 1400, category1: 23.65, category2: 16.90 },
  { upTo: 1500, category1: 25.35, category2: 18.10 },
  { upTo: 1600, category1: 27.15, category2: 19.40 },
  { upTo: 1700, category1: 28.85, category2: 20.60 },
  { upTo: 1800, category1: 30.65, category2: 21.90 },
  { upTo: 1900, category1: 32.35, category2: 23.10 },
  { upTo: 2000, category1: 34.15, category2: 24.40 },
  { upTo: 2100, category1: 35.85, category2: 25.60 },
  { upTo: 2200, category1: 37.65, category2: 26.90 },
  { upTo: 2300, category1: 39.35, category2: 28.10 },
  { upTo: 2400, category1: 41.15, category2: 29.40 },
  { upTo: 2500, category1: 42.85, category2: 30.60 },
  { upTo: 2600, category1: 44.65, category2: 31.90 },
  { upTo: 2700, category1: 46.35, category2: 33.10 },
  { upTo: 2800, category1: 48.15, category2: 34.40 },
  { upTo: 2900, category1: 49.85, category2: 35.60 },
  { upTo: 3000, category1: 51.65, category2: 36.90 },
  { upTo: 3100, category1: 53.35, category2: 38.10 },
  { upTo: 3200, category1: 55.15, category2: 39.40 },
  { upTo: 3300, category1: 56.85, category2: 40.60 },
  { upTo: 3400, category1: 58.65, category2: 41.90 },
  { upTo: 3500, category1: 60.35, category2: 43.10 },
  { upTo: 3600, category1: 62.15, category2: 44.40 },
  { upTo: 3700, category1: 63.85, category2: 45.60 },
  { upTo: 3800, category1: 65.65, category2: 46.90 },
  { upTo: 3900, category1: 67.35, category2: 48.10 },
  { upTo: 4000, category1: 69.15, category2: 49.40 },
  { upTo: 4100, category1: 70.85, category2: 50.60 },
  { upTo: 4200, category1: 72.65, category2: 51.90 },
  { upTo: 4300, category1: 74.35, category2: 53.10 },
  { upTo: 4400, category1: 76.15, category2: 54.40 },
  { upTo: 4500, category1: 77.85, category2: 55.60 },
  { upTo: 4600, category1: 79.65, category2: 56.90 },
  { upTo: 4700, category1: 81.35, category2: 58.10 },
  { upTo: 4800, category1: 83.15, category2: 59.40 },
  { upTo: 4900, category1: 84.85, category2: 60.60 },
  { upTo: 5000, category1: 86.65, category2: 61.90 },
  { upTo: 5100, category1: 88.35, category2: 63.10 },
  { upTo: 5200, category1: 90.15, category2: 64.40 },
  { upTo: 5300, category1: 91.85, category2: 65.60 },
  { upTo: 5400, category1: 93.65, category2: 66.90 },
  { upTo: 5500, category1: 95.35, category2: 68.10 },
  { upTo: 5600, category1: 97.15, category2: 69.40 },
  { upTo: 5700, category1: 98.85, category2: 70.60 },
  { upTo: 5800, category1: 100.65, category2: 71.90 },
  { upTo: 5900, category1: 102.35, category2: 73.10 },
  { upTo: 6000, category1: 104.15, category2: 74.40 },
  { upTo: null, category1: 104.15, category2: 74.40 },];

type EisRow = { upTo: number | null; employer: number };

const EIS_ROWS: EisRow[] = [
  { upTo: 30, employer: 0.05 },
  { upTo: 50, employer: 0.10 },
  { upTo: 70, employer: 0.15 },
  { upTo: 100, employer: 0.20 },
  { upTo: 140, employer: 0.25 },
  { upTo: 200, employer: 0.35 },
  { upTo: 300, employer: 0.50 },
  { upTo: 400, employer: 0.70 },
  { upTo: 500, employer: 0.90 },
  { upTo: 600, employer: 1.10 },
  { upTo: 700, employer: 1.30 },
  { upTo: 800, employer: 1.50 },
  { upTo: 900, employer: 1.70 },
  { upTo: 1000, employer: 1.90 },
  { upTo: 1100, employer: 2.10 },
  { upTo: 1200, employer: 2.30 },
  { upTo: 1300, employer: 2.50 },
  { upTo: 1400, employer: 2.70 },
  { upTo: 1500, employer: 2.90 },
  { upTo: 1600, employer: 3.10 },
  { upTo: 1700, employer: 3.30 },
  { upTo: 1800, employer: 3.50 },
  { upTo: 1900, employer: 3.70 },
  { upTo: 2000, employer: 3.90 },
  { upTo: 2100, employer: 4.10 },
  { upTo: 2200, employer: 4.30 },
  { upTo: 2300, employer: 4.50 },
  { upTo: 2400, employer: 4.70 },
  { upTo: 2500, employer: 4.90 },
  { upTo: 2600, employer: 5.10 },
  { upTo: 2700, employer: 5.30 },
  { upTo: 2800, employer: 5.50 },
  { upTo: 2900, employer: 5.70 },
  { upTo: 3000, employer: 5.90 },
  { upTo: 3100, employer: 6.10 },
  { upTo: 3200, employer: 6.30 },
  { upTo: 3300, employer: 6.50 },
  { upTo: 3400, employer: 6.70 },
  { upTo: 3500, employer: 6.90 },
  { upTo: 3600, employer: 7.10 },
  { upTo: 3700, employer: 7.30 },
  { upTo: 3800, employer: 7.50 },
  { upTo: 3900, employer: 7.70 },
  { upTo: 4000, employer: 7.90 },
  { upTo: 4100, employer: 8.10 },
  { upTo: 4200, employer: 8.30 },
  { upTo: 4300, employer: 8.50 },
  { upTo: 4400, employer: 8.70 },
  { upTo: 4500, employer: 8.90 },
  { upTo: 4600, employer: 9.10 },
  { upTo: 4700, employer: 9.30 },
  { upTo: 4800, employer: 9.50 },
  { upTo: 4900, employer: 9.70 },
  { upTo: 5000, employer: 9.90 },
  { upTo: 5100, employer: 10.10 },
  { upTo: 5200, employer: 10.30 },
  { upTo: 5300, employer: 10.50 },
  { upTo: 5400, employer: 10.70 },
  { upTo: 5500, employer: 10.90 },
  { upTo: 5600, employer: 11.10 },
  { upTo: 5700, employer: 11.30 },
  { upTo: 5800, employer: 11.50 },
  { upTo: 5900, employer: 11.70 },
  { upTo: 6000, employer: 11.90 },
  { upTo: null, employer: 11.90 },];

/**
 * The band a wage falls in, or null where there are no wages at all.
 *
 * A worker with nothing claimed for the month contributes nothing — the first
 * band starts at wages *up to* RM30, meaning RM0.01 upwards, and reading a
 * zero wage into it would invent a RM0.40 contribution for someone who was
 * not paid. The flat-percentage calculation this replaced returned zero here
 * by arithmetic; the table has to say so on purpose.
 */
function bandFor<T extends { upTo: number | null }>(
  rows: T[],
  wages: number,
): { row: T; no: number; from: number } | null {
  if (!(wages > 0)) return null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.upTo === null || wages <= row.upTo)
      return { row, no: i + 1, from: i === 0 ? 0 : (rows[i - 1]!.upTo ?? 0) };
  }
  // Unreachable — the last row is always the open band — but a table edited
  // to drop it should fail loudly rather than silently contribute nothing.
  throw new Error(`No contribution band covers wages of ${wages}`);
}

/** Which SOCSO category an employee of this age falls into. */
export function socsoCategoryFor(age: number | null, seniorAge: number): SocsoCategory {
  return age != null && age >= seniorAge ? 2 : 1;
}

/** Employer SOCSO for a monthly wage, by category. Null band = no wages. */
export function socsoEmployer(
  wages: number,
  category: SocsoCategory,
): ContributionBand | null {
  const hit = bandFor(SOCSO_ROWS, wages);
  if (!hit) return null;
  return {
    no: hit.no,
    from: hit.from,
    upTo: hit.row.upTo,
    employer: category === 2 ? hit.row.category2 : hit.row.category1,
  };
}

/**
 * EIS stops at 60.
 *
 * Act 800 insures employees **under** the senior age; from 60 a worker is no
 * longer covered and neither side contributes — so the contribution is nil
 * regardless of what the wage band would otherwise say.
 *
 * This is the one age rule that is not in the published rate table, which
 * lists bands only. It is also the one place the three contributions diverge
 * on age: EPF moves to Part E and SOCSO to Category 2 at 60, both of which
 * still charge something; EIS simply ends.
 *
 * An unknown age is treated as under 60, the same assumption the other two
 * make — a worker with no IC on file keeps contributing rather than silently
 * being exempted.
 */
export function eisExemptAt(age: number | null, seniorAge: number): boolean {
  return age != null && age >= seniorAge;
}

/** Employer EIS for a monthly wage. Null = no wages. */
export function eisEmployer(wages: number): ContributionBand | null {
  const hit = bandFor(EIS_ROWS, wages);
  if (!hit) return null;
  return {
    no: hit.no,
    from: hit.from,
    upTo: hit.row.upTo,
    employer: hit.row.employer,
  };
}

/**
 * The wage ceiling both tables stop at. Kept here beside the tables that
 * embody it so the two cannot drift: the final band already caps the
 * contribution, and this is only used to describe the base on screen.
 */
export const CONTRIBUTION_CEILING = 6000;

/* ── EPF (Act 452, Third Schedule, effective 1 October 2025) ───────────── */

/**
 * EPF is **not** a percentage of wages either — it is a schedule, and the
 * app used to treat it as 13%/12%/4% of Basic Salary flat.
 *
 * `attached_assets/10. Effective 1 October 2025.pdf` is the Third Schedule as
 * amended by Act A1760/2025. It runs to 401 bands per Part, and within a band
 * the contribution is struck off the band's *ceiling*, not the wage — so a
 * RM3,010 salary contributes on RM3,100, and 13% flat understates it.
 *
 * Every one of the 1,203 published rows (Parts A, C and E) is reproduced
 * exactly by: **round the wage up to its band ceiling, apply the Part's rate,
 * round the result up to the next ringgit.** That is what this code does,
 * rather than transcribe 1,203 rows by hand — but it is the schedule's shape
 * only for as long as the schedule keeps it. Re-verify against the published
 * PDF on the next amendment before trusting the arithmetic over the paper.
 *
 * The band ceilings, from the document:
 *
 *   RM0.01 – RM10.00        NIL, in every Part
 *   RM10.01 – RM20.00       one RM10 band
 *   RM20.01 – RM5,000.00    RM20 steps
 *   RM5,000.01 – RM20,000   RM100 steps
 *   above RM20,000          no band — a straight percentage of actual wages
 *
 * Which Part applies is an age *and* citizenship question, and Parts B and D
 * were deleted by the 2025 amendment:
 *
 *   A — citizens, PRs, and non-citizens who elected before 1 Aug 1998,
 *       under 60.                          13% employer (12% above RM5,000) / 11%
 *   C — PRs and pre-1998 electors, 60+.    6.5% employer (6% above RM5,000) / 5.5%
 *   E — Malaysian citizens, 60+.           4% employer / nil employee
 *   F — non-citizens (post-1998).          2% / 2% of actual wages, no bands
 *
 * OT is excluded on purpose: overtime is not EPF "wages" under section 2 of
 * the Act, which is why EPF reads Basic Salary while SOCSO and EIS read
 * Basic + OT.
 */
export type EpfPart = "A" | "C" | "E" | "F";

/**
 * Who the employee is, for the purpose of picking a Part. Not their
 * nationality as such — a non-citizen who elected to contribute before
 * 1 August 1998 is on the citizen schedule for life.
 */
export type EpfStatus = "citizen" | "permanent-resident" | "non-citizen";

type EpfRates = {
  /** Employer rate at or below RM5,000 a month, and above it. */
  employer: [atOrBelow: number, above: number];
  employee: [atOrBelow: number, above: number];
};

const EPF_PART_RATES: Record<EpfPart, EpfRates> = {
  A: { employer: [0.13, 0.12], employee: [0.11, 0.11] },
  C: { employer: [0.065, 0.06], employee: [0.055, 0.055] },
  E: { employer: [0.04, 0.04], employee: [0, 0] },
  F: { employer: [0.02, 0.02], employee: [0.02, 0.02] },
};

/** Wages at or below this contribute nothing — the schedule's first band. */
const EPF_NIL_WAGES = 10;
/** Above this the schedule stops banding and names a flat percentage. */
export const EPF_TABLE_CEILING = 20000;
/** Where each Part's employer rate steps down. */
export const EPF_SALARY_THRESHOLD = 5000;
export const SENIOR_AGE = 60;

/** The Part an employee of this age and status contributes under. */
export function epfPartFor(age: number | null, status: EpfStatus = "citizen"): EpfPart {
  const senior = age != null && age >= SENIOR_AGE;
  if (status === "non-citizen") return "F";
  if (!senior) return "A";
  return status === "citizen" ? "E" : "C";
}

/**
 * One band of the Third Schedule.
 *
 * Shares `no`/`from`/`upTo` with the SOCSO and EIS bands so the UI can cite
 * all three the same way, and carries both sides because EPF — unlike the
 * two tables above — publishes an employee column the payslip needs.
 */
export type EpfBand = ContributionBand & { employee: number };

/**
 * The band ceiling a wage is struck off, or null where the schedule has no
 * band for it: no wages at all, or wages above RM20,000.
 *
 * `no` is the published row number, so payroll can cite "band 251" and find
 * that row in the PDF.
 */
function epfBandCeiling(wages: number): { no: number; from: number; upTo: number } | null {
  if (!(wages > 0) || wages > EPF_TABLE_CEILING) return null;
  if (wages <= EPF_NIL_WAGES) return { no: 1, from: 0, upTo: EPF_NIL_WAGES };
  if (wages <= 20) return { no: 2, from: EPF_NIL_WAGES, upTo: 20 };
  if (wages <= EPF_SALARY_THRESHOLD) {
    const upTo = Math.ceil(wages / 20) * 20;
    return { no: 1 + upTo / 20, from: upTo - 20, upTo };
  }
  const upTo = Math.ceil(wages / 100) * 100;
  return { no: 251 + (upTo - EPF_SALARY_THRESHOLD) / 100, from: upTo - 100, upTo };
}

export type EpfContribution = {
  part: EpfPart;
  /** The wage the contribution was read on — Basic Salary, never OT. */
  wages: number;
  /**
   * The schedule band. Null where the schedule has none: no wages, wages
   * above RM20,000, or Part F, which is a percentage of actual wages.
   */
  band: EpfBand | null;
  employer: number;
  employee: number;
  total: number;
  employerRate: number;
  employeeRate: number;
};

/**
 * Contributions are whole ringgit. The schedule rounds "to the next ringgit"
 * — up, not to nearest — and applying that to each side is what reproduces
 * the published employer and employee columns exactly.
 */
const toNextRinggit = (n: number) => Math.ceil(parseFloat(n.toFixed(6)));

/** EPF for a monthly wage under a given Part of the Third Schedule. */
export function epfContribution(wages: number, part: EpfPart): EpfContribution {
  const rates = EPF_PART_RATES[part];
  const tier = wages > EPF_SALARY_THRESHOLD ? 1 : 0;
  const employerRate = rates.employer[tier]!;
  const employeeRate = rates.employee[tier]!;

  // Part F has no bands, and above RM20,000 every Part stops banding: the
  // percentage falls on the actual wage rather than on a band ceiling.
  const ceiling = part === "F" ? null : epfBandCeiling(wages);
  const base = ceiling ? ceiling.upTo : Math.max(wages, 0);
  const nil = !(wages > 0) || (ceiling !== null && ceiling.no === 1);

  const employer = nil ? 0 : toNextRinggit(base * employerRate);
  const employee = nil ? 0 : toNextRinggit(base * employeeRate);
  return {
    part,
    wages: round2(wages),
    band: ceiling ? { ...ceiling, employer, employee } : null,
    employer,
    employee,
    total: employer + employee,
    employerRate,
    employeeRate,
  };
}

/* ── Employer statutory contributions ──────────────────────────────────── */

/**
 * How the three employer contributions are reached:
 *
 *   EPF   — read off the Act 452 Third Schedule on Basic Salary only. The
 *           Part depends on age and citizenship; the amount on the band the
 *           salary falls in, not on a flat percentage of it.
 *   SOCSO — read off the published Act 4 contribution table on Basic Salary
 *           + OT, capped at the RM6,000 wage ceiling. Category 1 under 60,
 *           Category 2 from 60.
 *   EIS   — read off the published Act 800 contribution table, same wage,
 *           but **nil from age 60**: Act 800 insures employees under 60 and
 *           coverage ends there. See `eisExemptAt`.
 *
 * **None of the three is a percentage of wages.** All are stepped schedules
 * — see the notes at the top of this file and above `EpfPart` for what a
 * flat percentage gets wrong in each.
 *
 * Where an age cannot be resolved the under-60 basis applies, which is the
 * same answer the app gave before ages were consulted at all.
 *
 * Citizenship defaults to Malaysian because every worker on this company's
 * payroll is one — confirmed by the business, not inferred — so payroll runs
 * on Parts A and E and the `status` argument is left at its default. It is a
 * parameter rather than a constant for the quotation calculator, which prices
 * positions and may need to price a foreign worker on Part F.
 *
 * This lives here, beside the tables, rather than in the route that first
 * needed it: the Payroll Summary, the Support Services claim and the
 * quotation's Statutory Contribution calculator must all reach the same
 * figure for the same worker, and three copies of these rules would drift.
 */
export type Statutory = {
  /** Employer EPF. The employee's own share is `epfEmployee`. */
  epf: number;
  socso: number;
  eis: number;
  /** Employer cost — the employee's EPF share is not part of it. */
  total: number;
  /** What went into it, so the UI can explain the figure rather than assert it. */
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 ceiling — the SOCSO and EIS base. */
  cappedWages: number;
  /** The Part's employer rate — what struck the band, not what was applied to `basic`. */
  epfRate: number;
  epfEmployeeRate: number;
  epfEmployee: number;
  epfPart: EpfPart;
  /** The Third Schedule band — null with no wages, above RM20,000, or on Part F. */
  epfBand: EpfBand | null;
  /** 1 = under 60, 2 = 60 and over (no Invalidity Scheme). */
  socsoCategory: SocsoCategory;
  /** The table band the wage was read from — null where there are no wages. */
  socsoBand: ContributionBand | null;
  /** Null with no wages, and null from age 60, where EIS no longer applies. */
  eisBand: ContributionBand | null;
  /** True from age 60: Act 800 coverage has ended, so EIS is nil. */
  eisExempt: boolean;
  age: number | null;
};

function round2(n: number) {
  return parseFloat(n.toFixed(2));
}

export function statutoryFor(
  basic: number,
  ot: number,
  age: number | null,
  status: EpfStatus = "citizen",
): Statutory {
  const socsoCategory = socsoCategoryFor(age, SENIOR_AGE);
  const cappedWages = Math.min(basic + ot, CONTRIBUTION_CEILING);

  const socsoBand = socsoEmployer(cappedWages, socsoCategory);
  const eisExempt = eisExemptAt(age, SENIOR_AGE);
  const eisBand = eisExempt ? null : eisEmployer(cappedWages);
  const epfPart = epfPartFor(age, status);
  const epfContrib = epfContribution(basic, epfPart);
  const epf = epfContrib.employer;
  const socso = socsoBand?.employer ?? 0;
  const eis = eisBand?.employer ?? 0;
  return {
    epf,
    socso,
    eis,
    total: round2(epf + socso + eis),
    basic: round2(basic),
    ot: round2(ot),
    cappedWages: round2(cappedWages),
    epfRate: epfContrib.employerRate,
    epfEmployeeRate: epfContrib.employeeRate,
    epfEmployee: epfContrib.employee,
    epfPart,
    epfBand: epfContrib.band,
    socsoCategory,
    socsoBand,
    eisBand,
    eisExempt,
    age,
  };
}
