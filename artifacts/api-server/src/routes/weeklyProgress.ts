import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

/**
 * Weekly Contract Progress Update — one week's closure and service-confirmation
 * activity, per master contract.
 *
 * Aggregated in SQL rather than by pulling every SRF to the browser: the four
 * figures are counts and sums over ~1,000 SRFs across every contract, and the
 * page only ever shows one week of them.
 *
 * The week is whatever seven days the caller asks for — the client sends the
 * Monday and this returns Monday through Sunday. Nothing here assumes the
 * current week, so an earlier week can be reported on at any time.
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

/** Monday of the week `date` falls in, as YYYY-MM-DD. */
function weekStartOf(date: Date): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // getUTCDay: 0 = Sunday. Monday-based weeks put Sunday six days after the
  // start, not on it.
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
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
    : weekStartOf(new Date());
  const to = addDays(from, 6);

  /**
   * When an SRF closed.
   *
   * `srf_closure_date` is Stage 6's Closure Date — seeded from the moment
   * `srf_submission` turns "Complete" and editable afterwards (see the PATCH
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
               ${inWeek(closedOn)}                        AS closed_this_week,
               ${inWeek(scOn)}                            AS sc_this_week
        FROM contracts c
        WHERE c.parent_contract_id IS NOT NULL
      )
      SELECT m.id                            AS contract_id,
             m.ctr_number                    AS ctr_number,
             m.description                   AS description,
             m.plant                         AS plant,
             m.client                        AS client,
             count(*) FILTER (
               WHERE s.is_closed AND s.closed_this_week
             )::int                          AS closure_count,
             COALESCE(sum(s.amount) FILTER (
               WHERE s.is_closed AND s.closed_this_week
             ), 0)::numeric                  AS closure_amount,
             count(*) FILTER (WHERE s.sc_this_week)::int AS sc_count,
             COALESCE(sum(s.amount) FILTER (
               WHERE s.sc_this_week
             ), 0)::numeric                  AS sc_amount
      FROM contracts m
      LEFT JOIN srf s ON s.master_id = m.id
      WHERE m.parent_contract_id IS NULL
      GROUP BY m.id, m.ctr_number, m.description, m.plant, m.client
      ORDER BY m.ctr_number NULLS LAST, m.id
    `),
  );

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
  }));

  res.json({
    weekStart: from,
    weekEnd: to,
    rows: out,
    totals: {
      closureCount: out.reduce((s, r) => s + r.closureCount, 0),
      closureAmount: out.reduce((s, r) => s + r.closureAmount, 0),
      scCount: out.reduce((s, r) => s + r.scCount, 0),
      scAmount: out.reduce((s, r) => s + r.scAmount, 0),
    },
  });
});

export default router;
