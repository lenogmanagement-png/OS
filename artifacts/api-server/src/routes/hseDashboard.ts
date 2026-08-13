import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { requireOperationOrSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

router.use("/hse/dashboard", requireOperationOrSuperAdmin);

const rowsOf = (r: any) => (r.rows ?? r) as any[];

/**
 * Incident categories, in the order the safety pyramid reads.
 *
 * `incident_register.incident_type` is free text — it predates this dashboard
 * and nothing has ever constrained it — so each category carries the spellings
 * seen in practice and matching is case-insensitive. Anything unmatched lands
 * in `other` rather than being dropped: a miscategorised incident is a data
 * problem to fix, but a silently discarded one is a reporting lie.
 *
 * `recordable` marks the three that feed TRCF (fatality is counted separately
 * as it dominates every other measure).
 */
const INCIDENT_CATEGORIES: {
  key: string;
  label: string;
  match: string[];
  recordable?: boolean;
}[] = [
  { key: "fatality", label: "Fatality", match: ["fatality", "fatal"] },
  { key: "lti", label: "Lost Time Injury", match: ["lti", "lost time injury", "lost time"], recordable: true },
  { key: "mtc", label: "Medical Treatment Case", match: ["mtc", "medical treatment"], recordable: true },
  { key: "fac", label: "First Aid Case", match: ["fac", "first aid"], recordable: true },
  { key: "nearMiss", label: "Near Miss", match: ["near miss", "nearmiss", "nm"] },
  { key: "fire", label: "Fire / Explosion", match: ["fire", "explosion"] },
  { key: "spill", label: "Spill / Release", match: ["spill", "release", "leak"] },
  { key: "assetDamage", label: "Asset Damage", match: ["asset", "property damage", "equipment damage"] },
  { key: "zeto", label: "ZeTo Rule Breach", match: ["zeto", "zero tolerance"] },
  { key: "nonConformance", label: "Non-Conformance", match: ["non-conformance", "nonconformance", "nc"] },
  { key: "occupational", label: "Occupational Illness", match: ["occupational", "illness"] },
  { key: "infringement", label: "Infringement", match: ["infringement", "violation"] },
];

function categorise(incidentType: string | null): string {
  const t = (incidentType ?? "").trim().toLowerCase();
  if (!t) return "other";
  for (const c of INCIDENT_CATEGORIES) {
    if (c.match.some((m) => t === m || t.includes(m))) return c.key;
  }
  return "other";
}

/**
 * Every figure the HSE MS dashboard shows, derived from live tables.
 *
 * The source report hardcoded all of it — manhours, incident counts, audit
 * closure and UAUC totals were literal arrays, per year and location. Deriving
 * it means one record edit moves every chart that depends on it, and no two
 * charts can disagree.
 *
 * Filters: `year`, `locationId`, `projectId`. Location is the dimension the
 * whole report is organised around, so it is honoured everywhere a table
 * carries it. Where a table has no project link the project filter cannot
 * apply; the response says so rather than quietly ignoring it.
 */
router.get("/hse/dashboard", async (req, res): Promise<void> => {
  const asId = (v: unknown) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const year = asId(req.query["year"]);
  const locationId = asId(req.query["locationId"]);
  const projectId = asId(req.query["projectId"]);
  const hasFilter = year != null || locationId != null || projectId != null;

  /** Location predicate for a table that carries `location_id`. */
  const loc = (alias: string) =>
    locationId == null
      ? sql``
      : sql` AND ${sql.raw(alias)}.location_id = ${locationId}`;

  /** Year predicate against a date column. */
  const yr = (alias: string, column: string) =>
    year == null
      ? sql``
      : sql` AND EXTRACT(YEAR FROM ${sql.raw(alias)}.${sql.raw(column)}) = ${year}`;

  // ── Safe manhours ────────────────────────────────────────────────────
  const [manhourTotals] = rowsOf(
    await db.execute(sql`
      SELECT COALESCE(SUM(m.manhours), 0)::numeric AS total,
             count(*)::int                         AS entries
      FROM safe_manhours m
      WHERE true
        ${year == null ? sql`` : sql` AND m.year = ${year}`}
        ${loc("m")}
    `),
  );

  const manhoursByMonth = rowsOf(
    await db.execute(sql`
      SELECT m.year, m.month,
             COALESCE(SUM(m.manhours), 0)::numeric AS manhours
      FROM safe_manhours m
      WHERE true
        ${year == null ? sql`` : sql` AND m.year = ${year}`}
        ${loc("m")}
      GROUP BY m.year, m.month
      ORDER BY m.year, m.month
    `),
  );

  const manhoursByLocation = rowsOf(
    await db.execute(sql`
      SELECT COALESCE(l.name, 'Unassigned') AS name,
             COALESCE(SUM(m.manhours), 0)::numeric AS manhours
      FROM safe_manhours m
      LEFT JOIN hse_locations l ON l.id = m.location_id
      WHERE true
        ${year == null ? sql`` : sql` AND m.year = ${year}`}
        ${loc("m")}
      GROUP BY l.name ORDER BY manhours DESC
    `),
  );

  const manhoursByWorkforce = rowsOf(
    await db.execute(sql`
      SELECT m.workforce_type AS name,
             COALESCE(SUM(m.manhours), 0)::numeric AS manhours
      FROM safe_manhours m
      WHERE true
        ${year == null ? sql`` : sql` AND m.year = ${year}`}
        ${loc("m")}
      GROUP BY m.workforce_type ORDER BY manhours DESC
    `),
  );

  const manhoursByYear = rowsOf(
    await db.execute(sql`
      SELECT m.year, COALESCE(SUM(m.manhours), 0)::numeric AS manhours
      FROM safe_manhours m
      WHERE true ${loc("m")}
      GROUP BY m.year ORDER BY m.year
    `),
  );

  // ── Incidents ────────────────────────────────────────────────────────
  const incidentRows = rowsOf(
    await db.execute(sql`
      SELECT i.id, i.incident_type, i.severity, i.status, i.incident_date,
             COALESCE(l.name, i.location, 'Unassigned') AS location_label,
             EXTRACT(YEAR FROM i.incident_date)::int    AS year
      FROM incident_register i
      LEFT JOIN hse_locations l ON l.id = i.location_id
      WHERE true ${yr("i", "incident_date")} ${loc("i")}
    `),
  );

  const byCategory: Record<string, number> = { other: 0 };
  for (const c of INCIDENT_CATEGORIES) byCategory[c.key] = 0;
  for (const r of incidentRows) byCategory[categorise(r.incident_type)]++;

  const recordableKeys = INCIDENT_CATEGORIES.filter((c) => c.recordable).map((c) => c.key);
  const recordable = recordableKeys.reduce((s, k) => s + (byCategory[k] ?? 0), 0);
  const totalManhours = Number(manhourTotals?.total ?? 0);

  /**
   * TRCF — total recordable case frequency, per 200,000 manhours.
   *
   * Null rather than 0 when there are no manhours to divide by: an empty
   * system reporting "0.00 TRCF" reads as a perfect safety record, which is
   * exactly the wrong conclusion to invite.
   */
  const trcf =
    totalManhours > 0
      ? Math.round((recordable / totalManhours) * 200000 * 100) / 100
      : null;

  const incidentsByLocation = Object.entries(
    incidentRows.reduce((acc: Record<string, number>, r: any) => {
      acc[r.location_label] = (acc[r.location_label] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([name, value]) => ({ name, value }));

  const incidentsBySeverity = Object.entries(
    incidentRows.reduce((acc: Record<string, number>, r: any) => {
      const k = (r.severity ?? "Unspecified") as string;
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([name, value]) => ({ name, value }));

  const incidentsByYear = rowsOf(
    await db.execute(sql`
      SELECT EXTRACT(YEAR FROM i.incident_date)::int AS year, count(*)::int AS value
      FROM incident_register i
      WHERE i.incident_date IS NOT NULL ${loc("i")}
      GROUP BY 1 ORDER BY 1
    `),
  );

  const openIncidents = incidentRows.filter(
    (r: any) => (r.status ?? "").toLowerCase() !== "closed",
  ).length;

  // ── UAUC ─────────────────────────────────────────────────────────────
  const uaucByClassification = rowsOf(
    await db.execute(sql`
      SELECT COALESCE(NULLIF(TRIM(u.classification), ''), 'Unclassified') AS name,
             count(*)::int AS value
      FROM uauc_reports u
      WHERE true ${yr("u", "observation_date")} ${loc("u")}
      GROUP BY 1 ORDER BY value DESC
    `),
  );

  const [uaucTotals] = rowsOf(
    await db.execute(sql`
      SELECT count(*)::int                                                       AS total,
             count(*) FILTER (WHERE lower(COALESCE(u.status,'')) = 'closed')::int AS closed,
             -- stop_work is a real boolean column, not text like the status
             -- fields beside it.
             count(*) FILTER (WHERE u.stop_work IS TRUE)::int AS stop_work
      FROM uauc_reports u
      WHERE true ${yr("u", "observation_date")} ${loc("u")}
    `),
  );

  const uaucByLocation = rowsOf(
    await db.execute(sql`
      SELECT COALESCE(l.name, NULLIF(TRIM(u.location), ''), 'Unassigned') AS name,
             count(*)::int AS value
      FROM uauc_reports u
      LEFT JOIN hse_locations l ON l.id = u.location_id
      WHERE true ${yr("u", "observation_date")} ${loc("u")}
      GROUP BY 1 ORDER BY value DESC
    `),
  );

  const uaucByMonth = rowsOf(
    await db.execute(sql`
      SELECT to_char(date_trunc('month', u.observation_date), 'Mon YY') AS month,
             date_trunc('month', u.observation_date)                    AS sort_key,
             count(*)::int AS value
      FROM uauc_reports u
      WHERE u.observation_date IS NOT NULL ${yr("u", "observation_date")} ${loc("u")}
      GROUP BY 1, 2 ORDER BY 2
    `),
  );

  // ── Audit and inspection ─────────────────────────────────────────────
  const [inspectionTotals] = rowsOf(
    await db.execute(sql`
      SELECT count(*)::int                                                          AS total,
             count(*) FILTER (WHERE lower(COALESCE(s.result,'')) = 'pass')::int      AS passed,
             count(*) FILTER (WHERE lower(COALESCE(s.result,'')) = 'fail')::int      AS failed,
             count(*) FILTER (WHERE s.case_status = 'open')::int                     AS open_cases,
             count(*) FILTER (WHERE s.case_status = 'closed')::int                   AS closed_cases,
             count(*) FILTER (WHERE NULLIF(TRIM(COALESCE(s.finding,'')), '') IS NOT NULL)::int AS findings
      FROM inspection_schedule s
      WHERE true ${yr("s", "inspection_date")} ${loc("s")}
    `),
  );

  const inspectionsByType = rowsOf(
    await db.execute(sql`
      SELECT COALESCE(NULLIF(TRIM(s.type), ''), 'Unspecified') AS name, count(*)::int AS value
      FROM inspection_schedule s
      WHERE true ${yr("s", "inspection_date")} ${loc("s")}
      GROUP BY 1 ORDER BY value DESC
    `),
  );

  const inspectionsByMonth = rowsOf(
    await db.execute(sql`
      SELECT to_char(date_trunc('month', s.inspection_date), 'Mon YY') AS month,
             date_trunc('month', s.inspection_date)                    AS sort_key,
             count(*)::int AS value,
             count(*) FILTER (WHERE lower(COALESCE(s.result,'')) = 'fail')::int AS failed
      FROM inspection_schedule s
      WHERE s.inspection_date IS NOT NULL ${yr("s", "inspection_date")} ${loc("s")}
      GROUP BY 1, 2 ORDER BY 2
    `),
  );

  // ── Open action items, BOC, toolbox (leading indicators) ─────────────
  const [actionTotals] = rowsOf(
    await db.execute(sql`
      SELECT count(*)::int                                             AS total,
             count(*) FILTER (WHERE o.status = 'open')::int             AS open,
             count(*) FILTER (
               WHERE o.status = 'open'
                 AND (o.corrective_action_due_date < CURRENT_DATE
                   OR o.preventive_action_due_date < CURRENT_DATE)
             )::int                                                     AS overdue
      FROM open_action_items o
    `),
  );

  const [bocTotals] = rowsOf(
    await db.execute(sql`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE lower(COALESCE(b.behaviour,'')) LIKE '%undesired%')::int AS undesired
      FROM boc_reports b
      WHERE true ${yr("b", "boc_date")} ${loc("b")}
    `),
  );

  const [toolboxTotals] = rowsOf(
    await db.execute(sql`
      SELECT count(*)::int AS total
      FROM toolbox_meetings t
      WHERE true ${yr("t", "meeting_date")}
    `),
  );

  // ── Plant entry validity ─────────────────────────────────────────────
  /**
   * PIMS validity is the earliest of the five base certificates and is never
   * stored — mirrored here from `withPimsValidity` in routes/hseManpower.ts.
   * A person missing any of the five has no PIMS validity at all, which is a
   * different state from "expired" and is counted separately.
   */
  const [entryTotals] = rowsOf(
    await db.execute(sql`
      WITH v AS (
        SELECT h.id,
               CASE WHEN h.ogsp_validity IS NULL OR h.cidb_validity IS NULL
                      OR h.medical_validity IS NULL OR h.e_vetting_validity IS NULL
                      OR h.safety_briefing_validity IS NULL
                    THEN NULL
                    ELSE LEAST(h.ogsp_validity, h.cidb_validity, h.medical_validity,
                               h.e_vetting_validity, h.safety_briefing_validity)
               END AS pims
        FROM hse_manpower h
      )
      SELECT count(*)::int                                                        AS total,
             count(*) FILTER (WHERE pims IS NULL)::int                            AS incomplete,
             count(*) FILTER (WHERE pims < CURRENT_DATE)::int                     AS expired,
             count(*) FILTER (WHERE pims >= CURRENT_DATE
                                AND pims <= CURRENT_DATE + 60)::int               AS expiring,
             count(*) FILTER (WHERE pims > CURRENT_DATE + 60)::int                AS valid
      FROM v
    `),
  );

  // ── Risk register ────────────────────────────────────────────────────
  const riskByBand = rowsOf(
    await db.execute(sql`
      SELECT CASE
               WHEN likelihood * severity >= 20 THEN 'Critical'
               WHEN likelihood * severity >= 10 THEN 'High'
               WHEN likelihood * severity >= 5  THEN 'Medium'
               ELSE 'Low'
             END AS name,
             count(*)::int AS value
      FROM hse_risk_register
      WHERE status = 'active' ${loc("hse_risk_register")}
      GROUP BY 1
    `),
  );

  // ── PPE ──────────────────────────────────────────────────────────────
  const ppeStock = rowsOf(
    await db.execute(sql`
      SELECT it.name, it.unit, it.min_stock, it.reorder_level,
             (COALESCE(rec.qty, 0) - COALESCE(iss.qty, 0))::int AS on_hand
      FROM hse_ppe_items it
      LEFT JOIN (
        SELECT r.item_id, SUM(r.quantity)::int AS qty FROM hse_ppe_receipts r
        WHERE true ${loc("r")}
        GROUP BY r.item_id
      ) rec ON rec.item_id = it.id
      LEFT JOIN (
        SELECT i.item_id, SUM(i.quantity)::int AS qty FROM hse_ppe_issuance i
        WHERE true ${loc("i")}
        GROUP BY i.item_id
      ) iss ON iss.item_id = it.id
      WHERE it.active = 1
      ORDER BY it.sort_order, it.name
    `),
  );

  // ── Health score ─────────────────────────────────────────────────────
  /**
   * Six criteria, mirroring the source report's weighting (20/20/15/15/15/15).
   *
   * Reported as null when there is nothing to score against — no manhours and
   * no records at all. A system with no data scoring 100 "Excellent" because
   * nothing bad has been recorded is the single most misleading thing this
   * dashboard could say.
   */
  const auditClosure =
    inspectionTotals?.total > 0
      ? Math.round((inspectionTotals.closed_cases / inspectionTotals.total) * 100)
      : null;

  const anyData =
    totalManhours > 0 || incidentRows.length > 0 || (inspectionTotals?.total ?? 0) > 0;

  let healthScore: number | null = null;
  let healthLabel: string | null = null;
  if (anyData) {
    let hs = 0;
    if (byCategory.fatality === 0) hs += 20;
    if (byCategory.lti === 0) hs += 20;
    if (trcf === 0) hs += 15;
    if (auditClosure != null && auditClosure >= 70) hs += 15;
    if (byCategory.zeto === 0) hs += 15;
    if (byCategory.fire === 0 && byCategory.spill === 0) hs += 15;
    healthScore = hs;
    healthLabel = hs >= 90 ? "Excellent" : hs >= 75 ? "Good" : hs >= 60 ? "Fair" : "Critical";
  }

  res.json({
    filters: {
      year,
      locationId,
      projectId,
      active: hasFilter,
      /**
       * No HSE table carries a project link yet, so the project filter cannot
       * narrow anything. Said out loud rather than silently ignored.
       */
      unfiltered:
        projectId != null
          ? ["Project filter — no HSE record carries a project link yet"]
          : [],
    },
    headline: {
      manhours: totalManhours,
      manhourEntries: manhourTotals?.entries ?? 0,
      recordableCases: recordable,
      trcf,
      totalIncidents: incidentRows.length,
      openIncidents,
      uauc: uaucTotals?.total ?? 0,
      inspections: inspectionTotals?.total ?? 0,
      auditClosure,
      healthScore,
      healthLabel,
    },
    manhours: {
      byMonth: manhoursByMonth,
      byLocation: manhoursByLocation,
      byWorkforce: manhoursByWorkforce,
      byYear: manhoursByYear,
    },
    incidents: {
      categories: INCIDENT_CATEGORIES.map((c) => ({
        key: c.key,
        label: c.label,
        value: byCategory[c.key] ?? 0,
        recordable: !!c.recordable,
      })).concat([
        { key: "other", label: "Uncategorised", value: byCategory.other, recordable: false },
      ]),
      byLocation: incidentsByLocation,
      bySeverity: incidentsBySeverity,
      byYear: incidentsByYear,
    },
    uauc: {
      byClassification: uaucByClassification,
      byLocation: uaucByLocation,
      byMonth: uaucByMonth,
      totals: uaucTotals,
    },
    audit: {
      totals: inspectionTotals,
      byType: inspectionsByType,
      byMonth: inspectionsByMonth,
    },
    actions: actionTotals,
    boc: bocTotals,
    toolbox: toolboxTotals,
    entry: entryTotals,
    risk: { byBand: riskByBand },
    ppe: {
      stock: ppeStock.map((r: any) => ({
        ...r,
        status:
          r.on_hand <= r.min_stock
            ? "critical"
            : r.on_hand <= r.reorder_level
              ? "reorder"
              : "ok",
      })),
    },
    kpi: {
      /**
       * Leading indicators are the proactive activity — things done to prevent
       * harm. Lagging are the outcomes. Kept as two explicit lists so the page
       * cannot quietly present one as the other.
       */
      leading: [
        { name: "UAUC observations", value: uaucTotals?.total ?? 0 },
        { name: "Inspections", value: inspectionTotals?.total ?? 0 },
        { name: "Toolbox meetings", value: toolboxTotals?.total ?? 0 },
        { name: "BOC observations", value: bocTotals?.total ?? 0 },
      ],
      lagging: [
        { name: "Recordable cases", value: recordable },
        { name: "Lost time injuries", value: byCategory.lti },
        { name: "Near misses", value: byCategory.nearMiss },
        { name: "Open action items", value: actionTotals?.open ?? 0 },
      ],
    },
  });
});

export default router;
