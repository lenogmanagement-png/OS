import { Router, type IRouter } from "express";
import { eq, sql, ilike, and } from "drizzle-orm";
import { db, contractsTable } from "@workspace/db";
import {
  CreateContractBody,
  UpdateContractBody,
  GetContractParams,
  UpdateContractParams,
  DeleteContractParams,
  ListContractsQueryParams,
  ListContractsResponse,
  GetContractResponse,
  UpdateContractResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

function toNumber(v: unknown): number {
  return Number(v ?? 0);
}

function computeFields(row: typeof contractsTable.$inferSelect) {
  const budget = toNumber(row.budgetAmount);
  const actual = toNumber(row.actualSpend);
  const variance = budget - actual;
  const variancePercent = budget !== 0 ? (variance / budget) * 100 : 0;
  return {
    ...row,
    contractValue: toNumber(row.contractValue),
    budgetAmount: budget,
    actualSpend: actual,
    committedSpend: toNumber(row.committedSpend),
    forecastedSpend: toNumber(row.forecastedSpend),
    variance,
    variancePercent,
    startDate: row.startDate ?? null,
    endDate: row.endDate ?? null,
    department: row.department ?? null,
    projectCode: row.projectCode ?? null,
    description: row.description ?? null,
    notes: row.notes ?? null,
  };
}

router.get("/contracts", async (req, res): Promise<void> => {
  const qp = ListContractsQueryParams.safeParse(req.query);
  const { status, type, search } = qp.success ? qp.data : { status: undefined, type: undefined, search: undefined };

  const conditions = [];
  if (status) conditions.push(eq(contractsTable.status, status));
  if (type) conditions.push(eq(contractsTable.contractType, type));
  if (search) conditions.push(
    sql`(${ilike(contractsTable.contractName, `%${search}%`)} OR ${ilike(contractsTable.clientVendor, `%${search}%`)} OR ${ilike(contractsTable.contractNumber, `%${search}%`)})`
  );

  const rows = await db
    .select()
    .from(contractsTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(contractsTable.createdAt);

  res.json(ListContractsResponse.parse(rows.map(computeFields)));
});

router.post("/contracts", async (req, res): Promise<void> => {
  const parsed = CreateContractBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [row] = await db.insert(contractsTable).values(parsed.data).returning();
  res.status(201).json(GetContractResponse.parse(computeFields(row)));
});

router.get("/contracts/:id", async (req, res): Promise<void> => {
  const params = GetContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [row] = await db.select().from(contractsTable).where(eq(contractsTable.id, params.data.id));
  if (!row) {
    res.status(404).json({ error: "Contract not found" });
    return;
  }

  res.json(GetContractResponse.parse(computeFields(row)));
});

router.patch("/contracts/:id", async (req, res): Promise<void> => {
  const params = UpdateContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateContractBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [row] = await db
    .update(contractsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(contractsTable.id, params.data.id))
    .returning();

  if (!row) {
    res.status(404).json({ error: "Contract not found" });
    return;
  }

  res.json(UpdateContractResponse.parse(computeFields(row)));
});

router.delete("/contracts/:id", async (req, res): Promise<void> => {
  const params = DeleteContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [row] = await db.delete(contractsTable).where(eq(contractsTable.id, params.data.id)).returning();
  if (!row) {
    res.status(404).json({ error: "Contract not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
