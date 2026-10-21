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
const SALARY_RANGE_FIELDS = ["salaryRangeFrom", "salaryRangeTo"] as const;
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
  for (const f of [...RATE_FIELDS, ...SALARY_RANGE_FIELDS]) out[f] = toNum((row as any)[f]);
  return out;
}

function salaryRangeError(body: Record<string, unknown>): string | null {
  const from = toNum(body.salaryRangeFrom);
  const to = toNum(body.salaryRangeTo);
  if (from === null && to === null) return null;
  if (from === null || to === null) return "Enter both salary range amounts, or leave both blank.";
  for (const field of SALARY_RANGE_FIELDS) {
    const value = body[field];
    if ((typeof value !== "number" && typeof value !== "string") ||
        (typeof value === "string" && !value.trim()) ||
        !Number.isFinite(Number(value)) || Number(value) < 0) {
      return "Salary range amounts must be valid, non-negative numbers.";
    }
  }
  return from > to ? "Salary range From must not exceed To." : null;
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
    const rangeError = salaryRangeError(body);
    if (rangeError) {
      res.status(400).json({ error: rangeError });
      return;
    }
    const values: Record<string, unknown> = {
      contractId,
      itemDescription: body.itemDescription,
    };
    for (const f of RATE_FIELDS) values[f] = body[f] ?? null;
    for (const f of SALARY_RANGE_FIELDS) values[f] = toNum(body[f]);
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
  if (SALARY_RANGE_FIELDS.some((field) => field in body)) {
    const [existing] = await db.select().from(supportServicesSorTable)
      .where(eq(supportServicesSorTable.id, id));
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rangeError = salaryRangeError({ ...existing, ...body });
    if (rangeError) {
      res.status(400).json({ error: rangeError });
      return;
    }
  }
  const patch: Record<string, unknown> = {};
  for (const field of SALARY_RANGE_FIELDS) {
    if (field in body) patch[field] = toNum(body[field]);
  }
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
