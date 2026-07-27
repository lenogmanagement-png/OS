import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, supportServicesSorTable } from "@workspace/db";

const router: IRouter = Router();

function toNum(v: unknown): number | null {
  return v == null || v === "" ? null : Number(v);
}
function computeRow(row: typeof supportServicesSorTable.$inferSelect) {
  return {
    ...row,
    basicSalaryRate: toNum(row.basicSalaryRate),
    managementFeeRate: toNum(row.managementFeeRate),
    statutoryContributionRate: toNum(row.statutoryContributionRate),
    normalOtRate: toNum(row.normalOtRate),
    sunPhOtRate: toNum(row.sunPhOtRate),
    trainingAllocationRate: toNum(row.trainingAllocationRate),
  };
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
    const [row] = await db
      .insert(supportServicesSorTable)
      .values({
        contractId,
        itemDescription: body.itemDescription,
        basicSalaryRate: body.basicSalaryRate ?? null,
        managementFeeRate: body.managementFeeRate ?? null,
        statutoryContributionRate: body.statutoryContributionRate ?? null,
        normalOtRate: body.normalOtRate ?? null,
        sunPhOtRate: body.sunPhOtRate ?? null,
        trainingAllocationRate: body.trainingAllocationRate ?? null,
      })
      .returning();
    res.status(201).json(computeRow(row));
  },
);

router.patch("/support-services-sor/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body ?? {};
  const patch: Record<string, unknown> = {};
  for (const key of [
    "itemDescription",
    "basicSalaryRate",
    "managementFeeRate",
    "statutoryContributionRate",
    "normalOtRate",
    "sunPhOtRate",
    "trainingAllocationRate",
  ]) {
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

router.delete("/support-services-sor/:id", async (req, res): Promise<void> => {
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
