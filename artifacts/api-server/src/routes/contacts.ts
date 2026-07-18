import { Router, type IRouter } from "express";
import { eq, ilike, or } from "drizzle-orm";
import { db, contactsTable } from "@workspace/db";

const router: IRouter = Router();

function getRawId(req: { params: { id: string | string[] } }): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

// List contacts, optionally filtered by a search term across name/phone/email/department/section
router.get("/contacts", async (req, res): Promise<void> => {
  const search = (req.query.search as string | undefined)?.trim();
  const query = db.select().from(contactsTable);
  const rows = search
    ? await query
        .where(
          or(
            ilike(contactsTable.fullName, `%${search}%`),
            ilike(contactsTable.position, `%${search}%`),
            ilike(contactsTable.phoneNumber, `%${search}%`),
            ilike(contactsTable.email, `%${search}%`),
            ilike(contactsTable.department, `%${search}%`),
            ilike(contactsTable.section, `%${search}%`),
            ilike(contactsTable.claimResponsibility, `%${search}%`),
          ),
        )
        .orderBy(contactsTable.fullName)
    : await query.orderBy(contactsTable.fullName);
  res.json(rows);
});

// Create contact
router.post("/contacts", async (req, res): Promise<void> => {
  const body = req.body as Record<string, unknown>;
  if (
    !body.fullName ||
    typeof body.fullName !== "string" ||
    !body.fullName.trim()
  ) {
    res.status(400).json({ error: "Full name is required" });
    return;
  }
  const [row] = await db
    .insert(contactsTable)
    .values(body as any)
    .returning();
  res.status(201).json(row);
});

// Update contact
router.patch("/contacts/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const body = req.body as Record<string, unknown>;
  const [row] = await db
    .update(contactsTable)
    .set(body as any)
    .where(eq(contactsTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(row);
});

// Delete contact
router.delete("/contacts/:id", async (req, res): Promise<void> => {
  const id = parseInt(getRawId(req));
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .delete(contactsTable)
    .where(eq(contactsTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
