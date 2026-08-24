/**
 * SOCSO and EIS employer contribution tables, transcribed from the two
 * published rate documents:
 *
 *   - `attached_assets/SOCSO - Contribution Table.pdf` — Employees' Social
 *     Security Act 1969 (Act 4), new contribution rate including the
 *     Non-Employment Injury Security Scheme (SKBBK).
 *   - `attached_assets/EIS -Rate Contribution ACT 800.pdf` — Employment
 *     Insurance System (Act 800).
 *
 * **Neither contribution is a percentage of wages.** Both are stepped: the
 * monthly wage falls into one of 65 bands and the band names a fixed ringgit
 * amount. The app used to approximate them as 1.75%/1.25% (SOCSO) and 0.2%
 * (EIS) of the capped wage, which reads plausibly but is wrong in every band
 * — the published amount is struck off the middle of the band, not its top,
 * so the flat percentage overstates the contribution at every salary (a
 * RM3,000 wage is RM51.65, not the RM52.50 that 1.75% gives).
 *
 * The bands are identical between the two Acts today. They are still held as
 * two separate tables, each mirroring its own document, because they are two
 * different Acts amended on their own schedules and a shared band list would
 * quietly mistranscribe the first one to diverge.
 *
 * Both tables end on an open band: wages above RM6,000 contribute the same as
 * the RM5,900–RM6,000 band, which is what the RM6,000 wage ceiling means.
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

/* ── Employer statutory contributions ──────────────────────────────────── */

/**
 * How the three employer contributions are reached:
 *
 *   EPF   — a percentage of Basic Salary only. 13%, or 12% where the monthly
 *           salary is above RM5,000, or 4% from age 60.
 *   SOCSO — read off the published Act 4 contribution table on Basic Salary
 *           + OT, capped at the RM6,000 wage ceiling. Category 1 under 60,
 *           Category 2 from 60.
 *   EIS   — read off the published Act 800 contribution table, same wage.
 *
 * **Only EPF is a percentage.** SOCSO and EIS are stepped tables — see the
 * note at the top of this file for why a flat percentage overstates them at
 * every salary.
 *
 * Where an age cannot be resolved the under-60 basis applies, which is the
 * same answer the app gave before ages were consulted at all.
 *
 * This lives here, beside the tables, rather than in the route that first
 * needed it: the Payroll Summary, the Support Services claim and the
 * quotation's Statutory Contribution calculator must all reach the same
 * figure for the same worker, and three copies of these rules would drift.
 */
export const EPF_RATE = 0.13;
export const EPF_RATE_ABOVE_THRESHOLD = 0.12;
export const EPF_RATE_SENIOR = 0.04;
export const EPF_SALARY_THRESHOLD = 5000;
export const SENIOR_AGE = 60;

export type Statutory = {
  epf: number;
  socso: number;
  eis: number;
  total: number;
  /** What went into it, so the UI can explain the figure rather than assert it. */
  basic: number;
  ot: number;
  /** Basic + OT after the RM6,000 ceiling — the SOCSO and EIS base. */
  cappedWages: number;
  epfRate: number;
  /** 1 = under 60, 2 = 60 and over (no Invalidity Scheme). */
  socsoCategory: SocsoCategory;
  /** The table band the wage was read from — null where there are no wages. */
  socsoBand: ContributionBand | null;
  eisBand: ContributionBand | null;
  age: number | null;
};

const round2 = (n: number) => parseFloat(n.toFixed(2));

export function statutoryFor(
  basic: number,
  ot: number,
  age: number | null,
): Statutory {
  const senior = age != null && age >= SENIOR_AGE;
  const epfRate = senior
    ? EPF_RATE_SENIOR
    : basic > EPF_SALARY_THRESHOLD
      ? EPF_RATE_ABOVE_THRESHOLD
      : EPF_RATE;
  const socsoCategory = socsoCategoryFor(age, SENIOR_AGE);
  const cappedWages = Math.min(basic + ot, CONTRIBUTION_CEILING);

  const socsoBand = socsoEmployer(cappedWages, socsoCategory);
  const eisBand = eisEmployer(cappedWages);
  const epf = round2(basic * epfRate);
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
    epfRate,
    socsoCategory,
    socsoBand,
    eisBand,
    age,
  };
}
