import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db, contractsTable, icpSrfCostsTable } from "@workspace/db";
import { logger } from "../lib/logger";
import {
  deriveIcpPayroll,
  isDailyManpower,
  isHrmsBearer,
  miscRateOf,
  revenueBasis,
} from "../lib/icpSrfCosts";

/* ── HRMS reads for the Independent Contractor Payroll link ──────────────
   Mounted under /api/integrations/hrms/v1, above the session line: the
   caller is HRMS's server, and ODOS_SYNC_SECRET as a bearer token is the
   whole of its authorization (lib/icpSrfCosts.ts). Read only.

     GET /icp/contracts               master contracts, for mapping an ICP
                                      category to a contract
     GET /icp/srfs?contractId=        that contract's Daily Manpower SRFs,
                                      for HR's searchable picker
     GET /icp/srfs/summary?ids=1,2    revenue, Misc Cost rate and MCS
                                      estimate per SRF, for the margin panel

   Every SRF of the contract is listed, whatever its status: HR picks
   whichever SRF the payroll belongs to (Jason, 15 Dec 2026). The status is
   sent so HRMS can show it beside the reference.
*/

const router: IRouter = Router();

router.use("/icp", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isHrmsBearer(req.get("authorization"))) {
    logger.warn({ path: req.path }, "HRMS ICP read refused");
    res.status(401).json({ error: "invalid_token" });
    return;
  }
  next();
});

type Row = typeof contractsTable.$inferSelect;

const shortText = (s: string | null | undefined, max = 70) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

export function contractLabel(row: Pick<Row, "id" | "ctrNumber" | "quotationNo" | "description" | "client">) {
  const code = row.ctrNumber?.trim() || row.quotationNo?.trim() || `#${row.id}`;
  const what = shortText(row.description) || shortText(row.client);
  return what ? `${code} · ${what}` : code;
}

export function srfLifecycle(row: Pick<Row, "cancelled" | "srfSubmission">) {
  if (row.cancelled) return "Cancelled" as const;
  if ((row.srfSubmission ?? "").trim().toLowerCase() === "complete") return "Closed" as const;
  return "Ongoing" as const;
}

const toNum = (v: unknown) => (v == null || v === "" ? null : Number(v));

function srfItem(row: Row, parent: Row | undefined) {
  return {
    id: row.id,
    contractId: row.parentContractId,
    contractLabel: parent ? contractLabel(parent) : null,
    srfReference: row.srfReference?.trim() || null,
    runningNumber: row.runningNumber?.trim() || null,
    description: shortText(row.description, 120) || null,
    dateStart: row.dateStart,
    dateEnd: row.dateEnd,
    type: row.type,
    status: srfLifecycle(row),
    /** Where the SRF opens in ODOS, relative to its web root. */
    cmPath: `/contracts/${row.parentContractId}?srf=${row.id}`,
  };
}

router.get("/icp/contracts", async (_req, res): Promise<void> => {
  const [parents, srfs] = await Promise.all([
    db
      .select()
      .from(contractsTable)
      .where(isNull(contractsTable.parentContractId))
      .orderBy(asc(contractsTable.ctrNumber), asc(contractsTable.id)),
    db
      .select({ parentContractId: contractsTable.parentContractId, type: contractsTable.type })
      .from(contractsTable),
  ]);
  const daily = new Map<number, number>();
  for (const s of srfs)
    if (s.parentContractId != null && isDailyManpower(s.type))
      daily.set(s.parentContractId, (daily.get(s.parentContractId) ?? 0) + 1);
  res.json({
    contracts: parents.map((p) => ({
      id: p.id,
      label: contractLabel(p),
      ctrNumber: p.ctrNumber,
      client: p.client,
      description: shortText(p.description, 120) || null,
      dailyManpowerSrfs: daily.get(p.id) ?? 0,
    })),
  });
});

router.get("/icp/srfs", async (req, res): Promise<void> => {
  const contractId = Number(req.query["contractId"]);
  if (!Number.isSafeInteger(contractId) || contractId <= 0) {
    res.status(400).json({ error: "contractId is required" });
    return;
  }
  const [parent] = await db
    .select()
    .from(contractsTable)
    .where(and(eq(contractsTable.id, contractId), isNull(contractsTable.parentContractId)));
  if (!parent) {
    res.status(404).json({ error: "contract_not_found" });
    return;
  }
  const children = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.parentContractId, contractId))
    .orderBy(asc(contractsTable.id));
  res.json({
    contract: { id: parent.id, label: contractLabel(parent) },
    srfs: children.filter((c) => isDailyManpower(c.type)).map((c) => srfItem(c, parent)),
  });
});

router.get("/icp/srfs/summary", async (req, res): Promise<void> => {
  const ids = String(req.query["ids"] ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .slice(0, 200);
  if (!ids.length) {
    res.json({ srfs: [] });
    return;
  }
  const rows = await db.select().from(contractsTable).where(inArray(contractsTable.id, ids));
  const parentIds = [...new Set(rows.map((r) => r.parentContractId).filter((v): v is number => v != null))];
  const [parents, costs] = await Promise.all([
    parentIds.length
      ? db.select().from(contractsTable).where(inArray(contractsTable.id, parentIds))
      : Promise.resolve([] as Row[]),
    db.select().from(icpSrfCostsTable).where(inArray(icpSrfCostsTable.srfId, ids)),
  ]);
  const parentById = new Map(parents.map((p) => [p.id, p]));
  const costById = new Map(costs.map((c) => [c.srfId, c]));
  res.json({
    srfs: rows
      .filter((r) => r.parentContractId != null)
      .map((r) => {
        const basis = revenueBasis(r);
        const misc = miscRateOf(r.miscCost);
        const estimate = toNum(r.cost);
        const cost = costById.get(r.id);
        return {
          ...srfItem(r, parentById.get(r.parentContractId!)),
          revenue: basis?.revenue ?? null,
          revenueSource: basis?.source ?? null,
          miscRate: misc,
          /** The SRF's own Cost (the accepted MCS estimate) and Total Cost with Misc. */
          estimatedCost: estimate,
          estimatedTotalCost: estimate != null && estimate > 0 ? +(estimate * (1 + misc)).toFixed(2) : null,
          poValue: toNum(r.poValue),
          /** What ODOS last received from HRMS; HRMS's own figure is newer. */
          icpReceived: cost ? deriveIcpPayroll(cost, r) : null,
        };
      }),
  });
});

export default router;
