import { Router, type IRouter } from "express";
import { sql, isNotNull } from "drizzle-orm";
import { activeInMonth } from "@workspace/db/manpower-activity";
import { db, contractsTable, manpowerTable } from "@workspace/db";
import { isJobCompleted, hasStarted } from "../lib/srfRules";
import { cumulativeProgress } from "../lib/weeklyProgressCumulative";

/**
 * Weekly Contract Progress Update — one week's closure and service-confirmation
 * activity, per master contract.
 *
 * Aggregated in SQL rather than by pulling every SRF to the browser: the four
 * figures are counts and sums over ~1,000 SRFs across every contract, and the
 * page only ever shows one week of them.
 *
 * The week runs Saturday to Friday, by date (the report is written on a
 * Friday afternoon for the week ending that day). The caller sends any date
 * and gets the Saturday–Friday week it falls in, so an earlier week can be
 * reported on at any time. `contractId` narrows it to a comma-separated list
 * of master contracts; absent means every contract.
 */
const router: IRouter = Router();

/**
 * A YYYY-MM-DD prefix, or NULL when the column holds something else.
 *
 * The SRF date columns are `text`, not `date` — a legacy of the import path —
 * so they can hold anything anyone typed. Casting would raise on the first bad
 * row and take the whole report with it; taking the prefix and comparing as
 * text is safe, and lexicographic order on YYYY-MM-DD is chronological order.
 */
const dateish = (col: string) =>
  sql.raw(
    `CASE WHEN c.${col} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN left(c.${col}, 10) END`,
  );

/** Saturday of the Saturday–Friday week `date` falls in, as YYYY-MM-DD. */
function weekStartOf(date: Date): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // getUTCDay: 0 = Sunday … 6 = Saturday. Days since the last Saturday.
  const offset = (d.getUTCDay() + 1) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

/** Today in Malaysia, as YYYY-MM-DD — "this week" is the Malaysian week. */
function todayMyt(): Date {
  const s = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
  });
  return new Date(s + "T00:00:00Z");
}

/** Master contract ids from `?contractId=1,2,3`; empty means all. */
function contractIdsOf(value: unknown): number[] {
  return String(value ?? "")
    .split(",")
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const rowsOf = (r: unknown): any[] =>
  Array.isArray(r) ? r : ((r as { rows?: any[] })?.rows ?? []);

router.get("/contracts/weekly-progress", async (req, res): Promise<void> => {
  const asked = String(req.query.weekStart ?? "");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(asked)
    ? weekStartOf(new Date(asked + "T00:00:00Z"))
    : weekStartOf(todayMyt());
  const to = addDays(from, 6);
  const ids = contractIdsOf(req.query.contractId);
  const onlyContracts =
    ids.length > 0
      ? sql`AND m.id IN (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql``;

  /**
   * When an SRF closed.
   *
   * `srf_closure_date` is Stage 6's Closure Date — seeded from the moment
   * `srf_submission` turns "Complete" and permanent afterwards (see the PATCH
   * handler in routes/contracts.ts), so it is what the business says the
   * closure date is and it wins.
   *
   * `srf_closed_at` behind it is the untouched stamp of the same transition,
   * and covers SRFs closed after that column existed but before anyone had a
   * Closure Date field to type into. Both are null on everything closed
   * earlier still, so those fall back to the SC date and then the invoice
   * date — the two dates closest to closure that the record actually carries.
   * The client says as much on the card rather than presenting a proxy as the
   * thing itself.
   *
   * Timestamps are read in Malaysian local time: a Monday-morning close is
   * still the previous Sunday in UTC, which would report it in the wrong week.
   */
  const closedOn = sql`COALESCE(
    ${dateish("srf_closure_date")},
    to_char(c.srf_closed_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD'),
    ${dateish("sc_submission_date")},
    ${dateish("invoice_date")}
  )`;
  const scOn = dateish("sc_submission_date");
  // Paid: the server's stamp of the change to "Received Payment", in
  // Malaysian time. Nothing before 2026-09-25 carries one.
  const paidOn = sql.raw(
    `to_char(c.payment_received_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD')`,
  );

  /**
   * Closed, as the stored data actually spells it.
   *
   * Two values mean finished — "Complete", which the form writes, and
   * "Completed", which the bulk import wrote — and the live table holds far
   * more of the second than the first. Matching only "Complete" would report
   * almost every closure as never having happened. See SRF_COMPLETE_VALUES in
   * data-app/src/lib/srf-stages.ts, which this mirrors.
   *
   * Cancellation still wins over completion, the same way srfStatus() orders
   * them.
   */
  const isClosed = sql`(c.srf_submission IN ('Complete', 'Completed') AND c.cancelled = false)`;
  const inWeek = (expr: ReturnType<typeof sql>) =>
    sql`(${expr} >= ${from} AND ${expr} <= ${to})`;

  const rows = rowsOf(
    await db.execute(sql`
      WITH srf AS (
        SELECT c.parent_contract_id                       AS master_id,
               COALESCE(c.invoice_amount, 0)::numeric     AS amount,
               ${isClosed}                                AS is_closed,
               ${closedOn}                                AS closed_on,
               ${scOn}                                    AS sc_on,
               ${paidOn}                                  AS paid_on
        FROM contracts c
        WHERE c.parent_contract_id IS NOT NULL
          AND c.cancelled = false
      )
      SELECT m.id                            AS contract_id,
             m.ctr_number                    AS ctr_number,
             m.description                   AS description,
             m.plant                         AS plant,
             m.client                        AS client,
             count(*) FILTER (
               WHERE s.is_closed AND ${inWeek(sql`s.closed_on`)}
             )::int                          AS closure_count,
             COALESCE(sum(s.amount) FILTER (
               WHERE s.is_closed AND ${inWeek(sql`s.closed_on`)}
             ), 0)::numeric                  AS closure_amount,
             count(*) FILTER (WHERE ${inWeek(sql`s.sc_on`)})::int AS sc_count,
             COALESCE(sum(s.amount) FILTER (
               WHERE ${inWeek(sql`s.sc_on`)}
             ), 0)::numeric                  AS sc_amount,
             count(*) FILTER (WHERE ${inWeek(sql`s.paid_on`)})::int AS paid_count,
             COALESCE(sum(s.amount) FILTER (
               WHERE ${inWeek(sql`s.paid_on`)}
             ), 0)::numeric                  AS paid_amount
      FROM contracts m
      LEFT JOIN srf s ON s.master_id = m.id
      WHERE m.parent_contract_id IS NULL ${onlyContracts}
      GROUP BY m.id, m.ctr_number, m.description, m.plant, m.client
      ORDER BY m.ctr_number NULLS LAST, m.id
    `),
  );

  // Day by day, Saturday to Friday, for the week's trend chart.
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const dailyRows = rowsOf(
    await db.execute(sql`
      WITH srf AS (
        SELECT ${isClosed} AS is_closed,
               ${closedOn} AS closed_on,
               ${scOn}     AS sc_on,
               ${paidOn}   AS paid_on
        FROM contracts c
        JOIN contracts m ON m.id = c.parent_contract_id
        WHERE c.cancelled = false ${onlyContracts}
      )
      SELECT d.day,
             count(*) FILTER (WHERE s.is_closed AND s.closed_on = d.day)::int AS closed,
             count(*) FILTER (WHERE s.sc_on = d.day)::int                     AS sc,
             count(*) FILTER (WHERE s.paid_on = d.day)::int                   AS paid
      FROM unnest(ARRAY[${sql.join(
        days.map((d) => sql`${d}`),
        sql`, `,
      )}]::text[]) AS d(day)
      LEFT JOIN srf s ON s.closed_on = d.day OR s.sc_on = d.day OR s.paid_on = d.day
      GROUP BY d.day
      ORDER BY d.day
    `),
  );

  // The same SRF invoice amount follows it through closure, SC and payment.
  // Use each stage's own date so later stages catch up without double counting.
  const cumulativeDailyRows = rowsOf(
    await db.execute(sql`
      WITH srf AS (
        SELECT COALESCE(c.invoice_amount, 0)::numeric AS amount,
               ${isClosed} AS is_closed,
               ${closedOn} AS closed_on,
               ${scOn} AS sc_on,
               ${paidOn} AS paid_on
        FROM contracts c
        JOIN contracts m ON m.id = c.parent_contract_id
        WHERE c.cancelled = false AND m.parent_contract_id IS NULL ${onlyContracts}
      ), events AS (
        SELECT s.amount, e.event_date, e.measure
        FROM srf s
        CROSS JOIN LATERAL (VALUES
          (CASE WHEN s.is_closed THEN s.closed_on END, 'closed'),
          (s.sc_on, 'sc'),
          (s.paid_on, 'paid')
        ) AS e(event_date, measure)
        WHERE e.event_date IS NOT NULL AND e.event_date <= ${to}
      )
      SELECT event_date AS date,
             COALESCE(sum(amount) FILTER (WHERE measure = 'closed'), 0) AS closure_amount,
             COALESCE(sum(amount) FILTER (WHERE measure = 'sc'), 0) AS sc_amount,
             COALESCE(sum(amount) FILTER (WHERE measure = 'paid'), 0) AS paid_amount
      FROM events
      GROUP BY event_date
      ORDER BY event_date
    `),
  );
  const cumulative = cumulativeProgress(cumulativeDailyRows.map((r) => ({
    date: String(r.date),
    closureAmount: Number(r.closure_amount),
    scAmount: Number(r.sc_amount),
    paidAmount: Number(r.paid_amount),
  })), to);

  const out = rows.map((r) => ({
    contractId: Number(r.contract_id),
    ctrNumber: r.ctr_number ?? null,
    description: r.description ?? null,
    plant: r.plant ?? null,
    client: r.client ?? null,
    closureCount: Number(r.closure_count ?? 0),
    closureAmount: Number(r.closure_amount ?? 0),
    scCount: Number(r.sc_count ?? 0),
    scAmount: Number(r.sc_amount ?? 0),
    paidCount: Number(r.paid_count ?? 0),
    paidAmount: Number(r.paid_amount ?? 0),
  }));
  const sum = (k: keyof (typeof out)[number]) =>
    out.reduce((t, r) => t + (Number(r[k]) || 0), 0);

  res.json({
    weekStart: from,
    weekEnd: to,
    cumulative,
    rows: out,
    daily: dailyRows.map((r) => ({
      date: String(r.day),
      closed: Number(r.closed ?? 0),
      sc: Number(r.sc ?? 0),
      paid: Number(r.paid ?? 0),
    })),
    totals: {
      closureCount: sum("closureCount"),
      closureAmount: sum("closureAmount"),
      scCount: sum("scCount"),
      scAmount: sum("scAmount"),
      paidCount: sum("paidCount"),
      paidAmount: sum("paidAmount"),
    },
  });
});

/**
 * Pending PO — SRFs with no PO No. yet whose job is already running, or
 * starts within the next five days. Cancelled and closed SRFs are left out.
 *
 * "Running" is the same pair of rules the dashboard uses: started (a start
 * date on or before today, or none at all) and not completed. Ordered by
 * start date, soonest first, within each contract.
 */
router.get(
  "/contracts/weekly-progress/pending-po",
  async (req, res): Promise<void> => {
    const ids = new Set(contractIdsOf(req.query.contractId));
    const today = todayMyt().toISOString().slice(0, 10);
    const horizon = addDays(today, 5);

    const all = await db
      .select()
      .from(contractsTable);
    const parents = new Map(
      all.filter((r) => !r.parentContractId).map((r) => [r.id, r]),
    );

    const rows = all
      .filter((r) => {
        if (!r.parentContractId || r.cancelled) return false;
        if (ids.size > 0 && !ids.has(r.parentContractId)) return false;
        if (["Complete", "Completed"].includes((r.srfSubmission ?? "").trim()))
          return false;
        if ((r.poNo ?? "").trim()) return false;
        if (isJobCompleted(r)) return false;
        const start = (r.dateStart ?? "").trim().slice(0, 10);
        const ongoing = hasStarted(r, today);
        const startingSoon = !!start && start > today && start <= horizon;
        return ongoing || startingSoon;
      })
      .map((r) => {
        const parent = parents.get(r.parentContractId!);
        const start = (r.dateStart ?? "").trim().slice(0, 10) || null;
        const daysToStart =
          start && start > today
            ? Math.round(
                (new Date(start + "T00:00:00Z").getTime() -
                  new Date(today + "T00:00:00Z").getTime()) /
                  86_400_000,
              )
            : null;
        return {
          id: r.id,
          contractId: r.parentContractId,
          contractTitle:
            parent?.description || parent?.ctrNumber || "Unknown Contract",
          srfReference: r.srfReference,
          description: r.description,
          sectionFreeText: r.sectionFreeText?.trim() || null,
          quotationNo: r.quotationNo,
          quotationValue:
            r.quotationValue == null ? null : Number(r.quotationValue),
          dateStart: start,
          dateEnd: (r.dateEnd ?? "").trim().slice(0, 10) || null,
          status: daysToStart != null ? "Starting soon" : "Ongoing",
          daysToStart,
        };
      })
      .sort(
        (a, b) =>
          a.contractTitle.localeCompare(b.contractTitle) ||
          (a.dateStart ?? "").localeCompare(b.dateStart ?? ""),
      );

    res.json({ today, horizon, rows });
  },
);

/**
 * Next month's PO and SRF coverage for active manpower.
 *
 * The same rule as the contract workspace's PO/SRF Tracker, across every
 * contract (or the `contractId` list): a person is covered for a month when
 * a non-cancelled "Monthly Manpower" SRF of their own contract, dated in that
 * month (start date, else SRF date), lists them by name in its manpower
 * rows; an SRF with a PO No. gives them a PO. Names are matched trimmed and
 * case-insensitively, exactly as the tracker does. Active = `activeInMonth`
 * for the month asked about (a dated leaver counts up to their last month). `?month=YYYY-MM` picks another month; default is next month
 * in Malaysian time.
 */
router.get(
  "/contracts/weekly-progress/next-month-po",
  async (req, res): Promise<void> => {
    const ids = new Set(contractIdsOf(req.query.contractId));
    const asked = String(req.query.month ?? "");
    const month = /^\d{4}-\d{2}$/.test(asked)
      ? asked
      : (() => {
          const t = todayMyt();
          const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1));
          return d.toISOString().slice(0, 7);
        })();

    const monthOf = (raw: string | null | undefined): string | null => {
      const v = (raw ?? "").trim();
      if (!v) return null;
      if (/^\d{4}-\d{2}/.test(v)) return v.slice(0, 7);
      const d = new Date(v);
      return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 7);
    };
    const key = (n: string | null | undefined) => (n ?? "").trim().toLowerCase();

    const all = await db.select().from(contractsTable);
    const masters = all.filter(
      (r) => !r.parentContractId && (ids.size === 0 || ids.has(r.id)),
    );
    const masterIds = new Set(masters.map((m) => m.id));
    const srfs = all.filter(
      (r) =>
        r.parentContractId &&
        masterIds.has(r.parentContractId) &&
        !r.cancelled &&
        r.type === "Monthly Manpower" &&
        monthOf(r.dateStart || r.srfDate) === month,
    );
    const people = (await db.select().from(manpowerTable)).filter(
      (m) =>
        masterIds.has(m.contractId) &&
        // Active in the month asked about: someone leaving on 31 December is
        // not chased for a January PO (lib/db/src/manpowerActivity.ts).
        activeInMonth(m, month),
    );

    const code = (m: (typeof masters)[number]) =>
      m.description?.match(/^\s*\[([^\]]+)\]/)?.[1]?.trim() ||
      m.ctrNumber ||
      `#${m.id}`;

    const perPerson = people.map((p) => {
      const mine = srfs.filter(
        (s) =>
          s.parentContractId === p.contractId &&
          !!key(p.name) &&
          (s.manpowerRows ?? []).some((r) => key(r.name) === key(p.name)),
      );
      const withPo = mine.filter((s) => (s.poNo ?? "").trim());
      return {
        manpowerId: p.id,
        contractId: p.contractId,
        name: p.name,
        position: p.position,
        srfs: mine.map((s) => ({
          id: s.id,
          srfReference: s.srfReference,
          poNo: (s.poNo ?? "").trim() || null,
        })),
        hasSrf: mine.some((s) => (s.srfReference ?? "").trim()),
        hasPo: withPo.length > 0,
      };
    });

    const byContract = masters
      .map((m) => {
        const ps = perPerson.filter((p) => p.contractId === m.id);
        return {
          contractId: m.id,
          code: code(m),
          title: m.description || m.ctrNumber || `#${m.id}`,
          active: ps.length,
          withPo: ps.filter((p) => p.hasPo).length,
          srfNoPo: ps.filter((p) => !p.hasPo && p.hasSrf).length,
          noSrf: ps.filter((p) => !p.hasPo && !p.hasSrf).length,
        };
      })
      .filter((c) => c.active > 0)
      .sort((a, b) => a.code.localeCompare(b.code));

    const codeOf = new Map(byContract.map((c) => [c.contractId, c]));
    const missing = perPerson
      .filter((p) => !p.hasPo)
      .map((p) => ({
        ...p,
        contractCode: codeOf.get(p.contractId)?.code ?? "",
        contractTitle: codeOf.get(p.contractId)?.title ?? "",
        status: p.hasSrf ? "SRF, no PO" : "No SRF",
      }))
      .sort(
        (a, b) =>
          a.contractCode.localeCompare(b.contractCode) ||
          (a.name ?? "").localeCompare(b.name ?? ""),
      );

    res.json({
      month,
      totals: {
        active: perPerson.length,
        withPo: perPerson.filter((p) => p.hasPo).length,
        srfNoPo: perPerson.filter((p) => !p.hasPo && p.hasSrf).length,
        noSrf: perPerson.filter((p) => !p.hasPo && !p.hasSrf).length,
      },
      byContract,
      missing,
    });
  },
);

export default router;
