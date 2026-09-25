import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, supportServicesSorTable } from "@workspace/db";
import { requireContractSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

const RATE_FIELDS = [
  "basicSalaryRate",
  "managementFeeRate",
  "statutoryContributionRate",
  "normalOtRate",
  "sunPhOtRate",
  "trainingAllocationRate",
] as const;
const CODE_FIELDS = [
  "basicSalaryCode",
  "managementFeeCode",
  "statutoryContributionCode",
  "normalOtCode",
  "sunPhOtCode",
  "trainingAllocationCode",
] as const;

function toNum(v: unknown): number | null {
  return v == null || v === "" ? null : Number(v);
}
function computeRow(row: typeof supportServicesSorTable.$inferSelect) {
  const out: Record<string, unknown> = { ...row };
  for (const f of RATE_FIELDS) out[f] = toNum((row as any)[f]);
  return out;
}

router.get(
  "/contracts/:id/support-services-sor",
  async (req, res): Promise<void> => {
    const contractId = parseInt(req.params["id"] as string, 10);
    if (isNaN(contractId)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const rows = await db
      .select()
      .from(supportServicesSorTable)
      .where(eq(supportServicesSorTable.contractId, contractId));
    res.json(rows.map(computeRow));
  },
);

router.post(
  "/contracts/:id/support-services-sor",
  requireContractSuperAdmin,
  async (req, res): Promise<void> => {
    const contractId = parseInt(req.params["id"] as string, 10);
    if (isNaN(contractId)) {
      res.status(400).json({ error: "Invalid contract id" });
      return;
    }
    const body = req.body ?? {};
    if (!body.itemDescription) {
      res.status(400).json({ error: "itemDescription is required" });
      return;
    }
    const values: Record<string, unknown> = {
      contractId,
      itemDescription: body.itemDescription,
    };
    for (const f of RATE_FIELDS) values[f] = body[f] ?? null;
    for (const f of CODE_FIELDS) values[f] = body[f] || null;

    const [row] = await db
      .insert(supportServicesSorTable)
      .values(values as any)
      .returning();
    res.status(201).json(computeRow(row));
  },
);

router.patch("/support-services-sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body ?? {};
  const patch: Record<string, unknown> = {};
  for (const key of ["itemDescription", ...RATE_FIELDS, ...CODE_FIELDS]) {
    if (key in body) patch[key] = body[key];
  }
  const [row] = await db
    .update(supportServicesSorTable)
    .set(patch)
    .where(eq(supportServicesSorTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeRow(row));
});

router.delete("/support-services-sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .delete(supportServicesSorTable)
    .where(eq(supportServicesSorTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
