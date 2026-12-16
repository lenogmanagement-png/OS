import { Router, type IRouter } from "express";
import { count, isNull, sql } from "drizzle-orm";
import { db, hrmsExternalManpowerTable, manpowerTable } from "@workspace/db";
import { requireSuperAdmin } from "../middlewares/auth";
import { logger } from "../lib/logger";
import { readSettings } from "./ssoAuth";
import {
  HRMS_PUSH_PATH,
  applyHrmsDelete,
  applyHrmsUpsert,
  hrmsSyncState,
  parseHrmsRecord,
  pullFromHrms,
  snapshotUrl,
  syncConfigured,
  validSeq,
  verifyHrmsSignature,
  type RawBodyRequest,
} from "../lib/hrmsSync";
import { applyIcpSrfCost, parseIcpSrfCostRecord } from "../lib/icpSrfCosts";
import { applyEcsMonth, ecsPayrollStatus, parseEcsMonthRecord } from "../lib/ecsPayroll";

/* ── HRMS → ODOS push receiver ────────────────────────────────────────────
   `POST /api/integrations/hrms/v1/external-manpower`. Public, because the
   caller is HRMS's server; the HMAC signature over the raw body (checked in
   lib/hrmsSync.ts) is the whole of its authorization.

   HRMS retries every non-2xx with backoff and tells HR "ODOS is not
   receiving", so: 401 for a bad signature or stale timestamp, 400 only for a
   body ODOS can't key (not JSON, no hrmsId or seq), 503 when ODOS isn't
   configured, and a 2xx for everything else — including events ODOS doesn't
   know, which are acknowledged and ignored. A database failure throws to the
   JSON error handler (500), and HRMS retries it.
*/

const router: IRouter = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.post("/external-manpower", async (req: RawBodyRequest, res): Promise<void> => {
  const check = verifyHrmsSignature(req);
  if (!check.ok) {
    logger.warn({ error: check.error }, "HRMS push refused");
    res.status(check.status).json({ error: check.error });
    return;
  }
  const body = req.body as { event?: unknown; record?: unknown; hrmsId?: unknown; seq?: unknown };
  const event = typeof body?.event === "string" ? body.event : "";
  const eventId = req.get("X-HRMS-Event-Id") ?? null;

  let outcome: string;
  if (event === "ping") {
    outcome = "pong";
  } else if (event === "external_manpower.upserted") {
    const record = parseHrmsRecord(body.record);
    if (!record) {
      res.status(400).json({ error: "record needs hrmsId and seq" });
      return;
    }
    outcome = await applyHrmsUpsert(record);
    logger.info({ eventId, hrmsId: record.hrmsId, seq: record.seq, outcome }, "HRMS upsert");
  } else if (event === "external_manpower.deleted") {
    const hrmsId = body.hrmsId;
    if (typeof hrmsId !== "number" || !Number.isSafeInteger(hrmsId) || hrmsId <= 0 || !validSeq(body.seq)) {
      res.status(400).json({ error: "delete needs hrmsId and seq" });
      return;
    }
    outcome = await applyHrmsDelete(hrmsId, body.seq);
    logger.info({ eventId, hrmsId, seq: body.seq, outcome }, "HRMS delete");
  } else if (event === "icp_srf_cost.upserted") {
    const record = parseIcpSrfCostRecord(body.record);
    if (!record) {
      res.status(400).json({ error: "record needs srfId and seq" });
      return;
    }
    outcome = await applyIcpSrfCost(record);
    logger.info({ eventId, srfId: record.srfId, seq: record.seq, outcome }, "HRMS ICP cost");
  } else if (event === "ecs_payroll_month.upserted") {
    const record = parseEcsMonthRecord(body.record);
    if (!record) {
      res.status(400).json({ error: "record needs workerMonthId and seq" });
      return;
    }
    // "unplaced" is still a 2xx: the record is kept and placed on a later
    // pull once its contract exists, so HRMS need not retry it.
    outcome = await applyEcsMonth(record);
    logger.info(
      { eventId, workerMonthId: record.workerMonthId, seq: record.seq, outcome },
      "HRMS ECS payroll month",
    );
  } else {
    outcome = "ignored";
    logger.info({ eventId, event }, "HRMS event ignored");
  }

  hrmsSyncState.lastPush = { event: event || "(none)", outcome, at: new Date().toISOString() };
  res.json({ ok: true, system: "ODOS", outcome });
});

export default router;

/* ── Settings panel (super admins) ───────────────────────────────────────
   Below the session line in routes/index.ts, so requireAuth has run. Shows
   whether the sync is set up and what it last did; never a record. */

export const hrmsSyncAdminRouter: IRouter = Router();

hrmsSyncAdminRouter.get("/admin/hrms-sync", requireSuperAdmin, async (_req, res): Promise<void> => {
  const settings = readSettings();
  const [[people], [placements]] = await Promise.all([
    db
      .select({
        live: sql<number>`(count(*) filter (where ${hrmsExternalManpowerTable.deletedAt} is null))::int`,
        deleted: sql<number>`(count(*) filter (where ${hrmsExternalManpowerTable.deletedAt} is not null))::int`,
        maxSeq: sql<number | null>`max(${hrmsExternalManpowerTable.seq})`,
      })
      .from(hrmsExternalManpowerTable),
    db
      .select({ linked: count() })
      .from(manpowerTable)
      .innerJoin(
        hrmsExternalManpowerTable,
        sql`${hrmsExternalManpowerTable.hrmsId} = ${manpowerTable.hrmsId}`,
      )
      .where(isNull(hrmsExternalManpowerTable.deletedAt)),
  ]);
  const [notOnContract] = await db
    .select({ n: count() })
    .from(hrmsExternalManpowerTable)
    .where(
      sql`${hrmsExternalManpowerTable.deletedAt} is null and not exists (select 1 from ${manpowerTable} where ${manpowerTable.hrmsId} = ${hrmsExternalManpowerTable.hrmsId})`,
    );
  res.setHeader("Cache-Control", "no-store");
  res.json({
    configured: syncConfigured(),
    // What goes into HRMS's ODOS_SYNC_URL. Built from the published sign-in
    // callback, since this server can't see its own public host.
    pushUrl: settings ? new URL(HRMS_PUSH_PATH, settings.redirectUri.origin).href : null,
    snapshotUrl: snapshotUrl(),
    people: {
      live: people.live,
      deleted: people.deleted,
      notOnContract: notOnContract.n,
      lastSeq: people.maxSeq == null ? null : Number(people.maxSeq),
    },
    linkedPlacements: placements.linked,
    ecsPayroll: await ecsPayrollStatus(),
    lastPush: hrmsSyncState.lastPush,
    lastPull: hrmsSyncState.lastPull,
  });
});

hrmsSyncAdminRouter.post("/admin/hrms-sync/pull", requireSuperAdmin, async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(await pullFromHrms());
});
