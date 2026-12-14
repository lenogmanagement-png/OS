import { and, eq, gt, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import { manpowerTable } from "@workspace/db";
import { currentMonthMyt } from "@workspace/db/manpower-activity";

/**
 * `activeInMonth` (lib/db/src/manpowerActivity.ts) as a SQL condition, for
 * the queries that pick a month's roster in the database. Keep the two in
 * step: a dated placement is Active in every month that starts before its
 * inactive date; an undated one follows `status`. Discarded rows never are.
 */
export function activeInMonthSql(month: string = currentMonthMyt()): SQL {
  return and(
    isNull(manpowerTable.discardedAt),
    or(
      and(isNotNull(manpowerTable.inactiveFrom), gt(manpowerTable.inactiveFrom, `${month}-01`)),
      and(isNull(manpowerTable.inactiveFrom), eq(manpowerTable.status, "Active")),
    ),
  )!;
}
