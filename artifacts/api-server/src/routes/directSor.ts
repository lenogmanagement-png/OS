import { Router, type IRouter } from "express";
import { eq, asc, inArray } from "drizzle-orm";
import { db, directSorItemsTable, directSorLinesTable } from "@workspace/db";
import { requireContractSuperAdmin } from "../middlewares/auth";

const router: IRouter = Router();

function toNum(v: unknown): number | null {
  return v == null || v === "" ? null : Number(v);
}
function computeLine(row: typeof directSorLinesTable.$inferSelect) {
  return { ...row, rate: toNum(row.rate) };
}

// List every Direct SoR item for a contract, each with its own lines
// nested underneath — unlike the other two SoR types' flat row list,
// since a Direct SoR item's whole point is variable-length lines.
router.get("/contracts/:id/direct-sor", async (req, res): Promise<void> => {
  const contractId = parseInt(req.params["id"] as string, 10);
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const items = await db
    .select()
    .from(directSorItemsTable)
    .where(eq(directSorItemsTable.contractId, contractId));
  if (items.length === 0) {
    res.json([]);
    return;
  }

  const itemIds = items.map((i) => i.id);
  const allLines = await db
    .select()
    .from(directSorLinesTable)
    .where(inArray(directSorLinesTable.directSorItemId, itemIds))
    .orderBy(asc(directSorLinesTable.sortOrder));

  const linesByItem = new Map<number, (typeof allLines)[number][]>();
  for (const l of allLines) {
    const list = linesByItem.get(l.directSorItemId) ?? [];
    list.push(l);
    linesByItem.set(l.directSorItemId, list);
  }

  res.json(
    items.map((item) => ({
      ...item,
      lines: (linesByItem.get(item.id) ?? []).map(computeLine),
    })),
  );
});

router.post("/contracts/:id/direct-sor", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const contractId = parseInt(req.params["id"] as string, 10);
  if (isNaN(contractId)) {
    res.status(400).json({ error: "Invalid contract id" });
    return;
  }
  const itemDescription =
    typeof req.body?.itemDescription === "string"
      ? req.body.itemDescription.trim()
      : "";
  if (!itemDescription) {
    res.status(400).json({ error: "itemDescription is required" });
    return;
  }
  const [item] = await db
    .insert(directSorItemsTable)
    .values({ contractId, itemDescription })
    .returning();
  res.status(201).json({ ...item, lines: [] });
});

router.patch("/direct-sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const patch: Record<string, unknown> = {};
  if (typeof req.body?.itemDescription === "string") {
    patch.itemDescription = req.body.itemDescription;
  }
  const [item] = await db
    .update(directSorItemsTable)
    .set(patch)
    .where(eq(directSorItemsTable.id, id))
    .returning();
  if (!item) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(item);
});

// Deletes the item and, via the FK's onDelete: cascade, every line
// under it too.
router.delete("/direct-sor/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [item] = await db
    .delete(directSorItemsTable)
    .where(eq(directSorItemsTable.id, id))
    .returning();
  if (!item) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

router.post("/direct-sor/:id/lines", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const directSorItemId = parseInt(req.params["id"] as string, 10);
  if (isNaN(directSorItemId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const label =
    typeof req.body?.label === "string" ? req.body.label.trim() : "";
  if (!label) {
    res.status(400).json({ error: "label is required" });
    return;
  }
  const [item] = await db
    .select()
    .from(directSorItemsTable)
    .where(eq(directSorItemsTable.id, directSorItemId));
  if (!item) {
    res.status(404).json({ error: "Direct SoR item not found" });
    return;
  }
  const existing = await db
    .select({ sortOrder: directSorLinesTable.sortOrder })
    .from(directSorLinesTable)
    .where(eq(directSorLinesTable.directSorItemId, directSorItemId));
  const nextSortOrder =
    existing.length === 0
      ? 0
      : Math.max(...existing.map((e) => e.sortOrder)) + 1;

  const [line] = await db
    .insert(directSorLinesTable)
    .values({
      directSorItemId,
      label,
      itemCode: req.body?.itemCode || null,
      rate: req.body?.rate ?? null,
      unit: req.body?.unit || null,
      sortOrder: nextSortOrder,
    })
    .returning();
  res.status(201).json(computeLine(line));
});

router.patch("/direct-sor-lines/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const patch: Record<string, unknown> = {};
  for (const key of ["label", "itemCode", "rate", "unit", "sortOrder"]) {
    if (key in (req.body ?? {})) patch[key] = req.body[key];
  }
  const [line] = await db
    .update(directSorLinesTable)
    .set(patch)
    .where(eq(directSorLinesTable.id, id))
    .returning();
  if (!line) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(computeLine(line));
});

router.delete("/direct-sor-lines/:id", requireContractSuperAdmin, async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"] as string, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [line] = await db
    .delete(directSorLinesTable)
    .where(eq(directSorLinesTable.id, id))
    .returning();
  if (!line) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
