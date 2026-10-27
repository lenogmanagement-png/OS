import type { McsClaimSnapshot } from "@workspace/db";

type ClaimLine = {
  workerName?: string | null;
  parentPosition?: string | null;
  rateType?: string | null;
  itemCode?: string | null;
  qty?: unknown;
  uom?: string | null;
  duration?: unknown;
  durationUnit?: string | null;
  unitPrice?: unknown;
};

type Period = {
  month: number;
  year: number;
  dateFrom: string | null;
  dateTo: string | null;
  claimSnapshot: McsClaimSnapshot | null;
};

function lineKey(line: ClaimLine) {
  return JSON.stringify([
    line.workerName ?? "", line.parentPosition ?? "", line.rateType ?? "", line.itemCode ?? "",
    Number(line.qty), line.uom ?? "", Number(line.duration), line.durationUnit ?? "", Number(line.unitPrice),
  ]);
}

/** Match exact accepted claim lines; never infer a period from a worker name alone. */
export function withMcsInvoicePeriods<T extends ClaimLine>(lines: T[], periods: Period[]) {
  const sources = new Map<string, { serviceDateFrom: string; serviceDateTo: string }[]>();
  for (const period of periods) {
    if (!period.claimSnapshot || period.claimSnapshot.dirty) continue;
    const prefix = `${period.year}-${String(period.month).padStart(2, "0")}`;
    const dates = {
      serviceDateFrom: period.dateFrom ?? `${prefix}-01`,
      serviceDateTo: period.dateTo ?? `${prefix}-${new Date(Date.UTC(period.year, period.month, 0)).getUTCDate()}`,
    };
    for (const line of period.claimSnapshot.lines) {
      const key = lineKey(line);
      const queue = sources.get(key) ?? [];
      queue.push(dates);
      sources.set(key, queue);
    }
  }
  return lines.map((line) => ({
    ...line,
    serviceDateFrom: null as string | null,
    serviceDateTo: null as string | null,
    ...sources.get(lineKey(line))?.shift(),
  }));
}
