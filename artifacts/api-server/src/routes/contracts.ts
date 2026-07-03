import { Router, type IRouter } from "express";
import { eq, ilike, and, sql, desc } from "drizzle-orm";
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

function toNum(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  return Number(v) || 0;
}

function toNumOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

function computeFields(row: typeof contractsTable.$inferSelect) {
  const cost = toNum(row.cost);
  const miscCost = toNum(row.miscCost);
  const totalCost = cost > 0 ? +(cost * (1 + miscCost)).toFixed(2) : null;
  const invoiceAmount = toNumOrNull(row.invoiceAmount);
  const profit = totalCost !== null && invoiceAmount !== null
    ? +((invoiceAmount - totalCost).toFixed(2))
    : null;
  const margin = profit !== null && invoiceAmount !== null && invoiceAmount > 0
    ? +((profit / invoiceAmount).toFixed(6))
    : null;

  return {
    ...row,
    quotationValue:  toNumOrNull(row.quotationValue),
    initialPoValue:  toNumOrNull(row.initialPoValue),
    poValue:         toNumOrNull(row.poValue),
    invoiceAmount,
    cost:            toNumOrNull(row.cost),
    miscCost:        toNumOrNull(row.miscCost),
    totalCost,
    profit,
    margin,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
  };
}

router.get("/contracts", async (req, res): Promise<void> => {
  const qp = ListContractsQueryParams.safeParse(req.query);
  const { paymentStatus, type, section, search } = qp.success
    ? qp.data
    : { paymentStatus: undefined, type: undefined, section: undefined, search: undefined };

  const conditions: any[] = [sql`${contractsTable.parentContractId} IS NULL`];
  if (paymentStatus) conditions.push(eq(contractsTable.paymentStatus, paymentStatus));
  if (type)          conditions.push(eq(contractsTable.type, type));
  if (section)       conditions.push(eq(contractsTable.section, section));
  if (search) {
    conditions.push(
      sql`(${ilike(contractsTable.quotationNo, `%${search}%`)}
        OR ${ilike(contractsTable.description, `%${search}%`)}
        OR ${ilike(contractsTable.srfReference, `%${search}%`)}
        OR ${ilike(contractsTable.invoiceNo, `%${search}%`)}
        OR ${ilike(contractsTable.requester, `%${search}%`)})`
    );
  }

  const rows = await db
    .select()
    .from(contractsTable)
    .where(and(...conditions))
    .orderBy(desc(contractsTable.ctrNumber));

  res.json(ListContractsResponse.parse(rows.map(computeFields)));
});

router.get("/contracts/:id/children", async (req, res): Promise<void> => {
  const params = GetContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const rows = await db
    .select()
    .from(contractsTable)
    .where(eq(contractsTable.parentContractId, params.data.id))
    .orderBy(contractsTable.createdAt);
  res.json(ListContractsResponse.parse(rows.map(computeFields)));
});

router.post("/contracts", async (req, res): Promise<void> => {
  if (!req.body.quotationNo) {
    req.body.quotationNo = `AUTO-${Date.now()}`;
  }
  const parsed = CreateContractBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const body = parsed.data as Record<string, unknown>;
  const [row] = await db.insert(contractsTable).values(body as any).returning();
  res.status(201).json(GetContractResponse.parse(computeFields(row)));
});

router.get("/contracts/:id", async (req, res): Promise<void> => {
  const params = GetContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await db.select().from(contractsTable).where(eq(contractsTable.id, params.data.id));
  if (!row) { res.status(404).json({ error: "Record not found" }); return; }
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
    .set({ ...(parsed.data as Record<string, unknown>) as any, updatedAt: new Date() })
    .where(eq(contractsTable.id, params.data.id))
    .returning();
  if (!row) { res.status(404).json({ error: "Record not found" }); return; }
  res.json(UpdateContractResponse.parse(computeFields(row)));
});

router.delete("/contracts/:id", async (req, res): Promise<void> => {
  const params = DeleteContractParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const id = params.data.id;
  // Prevent deleting a parent contract that still has children
  const children = await db.select().from(contractsTable).where(eq(contractsTable.parentContractId, id)).limit(1);
  if (children.length > 0) {
    res.status(409).json({ error: "Cannot delete a contract that has child records. Please reassign or delete the children first." });
    return;
  }
  const [row] = await db.delete(contractsTable).where(eq(contractsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Record not found" }); return; }
  res.sendStatus(204);
});

export default router;
