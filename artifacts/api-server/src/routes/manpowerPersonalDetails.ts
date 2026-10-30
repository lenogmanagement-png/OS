import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, manpowerPersonalDetailsTable, manpowerTable } from "@workspace/db";
import { hrmsLinks } from "./manpower";

const router: IRouter = Router();

const toNumOrNull = (v: unknown): number | null =>
  v == null ? null : Number(v);

function computeDetails(
  row: typeof manpowerPersonalDetailsTable.$inferSelect,
  phoneFromHrms: boolean,
) {
  return {
    ...row,
    heightCm: toNumOrNull(row.heightCm),
    weightKg: toNumOrNull(row.weightKg),
    phoneFromHrms,
  };
}

/**
 * Whether HRMS supplies this worker's phone: it does on a placement linked to
 * a person HRMS still has (lib/hrmsSync.ts), and the dialog shows the field
 * read-only. Everything else here stays ODOS's.
 */
async function phoneFromHrms(manpowerId: number): Promise<boolean> {
  const [row] = await db
    .select({ hrmsId: manpowerTable.hrmsId })
    .from(manpowerTable)
    .where(eq(manpowerTable.id, manpowerId));
  if (row?.hrmsId == null) return false;
  return (await hrmsLinks([row.hrmsId])).get(row.hrmsId) === "linked";
}

// Get personal details for a manpower entry — returns an empty shape
// (rather than a 404) if nothing has been filled in yet, so the frontend
// dialog can always render the same form either way.
router.get(
  "/manpower/:id/personal-details",
  async (req, res): Promise<void> => {
    const manpowerId = parseInt(req.params["id"] as string, 10);
    if (isNaN(manpowerId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [[row], fromHrms] = await Promise.all([
      db
        .select()
        .from(manpowerPersonalDetailsTable)
        .where(eq(manpowerPersonalDetailsTable.manpowerId, manpowerId)),
      phoneFromHrms(manpowerId),
    ]);
    if (!row) {
      res.json({
        phoneFromHrms: fromHrms,
        id: null,
        manpowerId,
        fullName: null,
        icPassportNo: null,
        currentAddress: null,
        telephoneNumber: null,
        dateOfBirth: null,
        placeOfBirth: null,
        emailAddress: null,
        epfAccountNo: null,
        sex: null,
        socsoNo: null,
        maritalStatus: null,
        incomeTaxNo: null,
        race: null,
        ogspNo: null,
        cidbNo: null,
        religion: null,
        nationality: null,
        bankAccNumber: null,
        bankAccName: null,
        educationDetails: null,
        heightCm: null,
        weightKg: null,
        emergency1Name: null,
        emergency1Address: null,
        emergency1Relationship: null,
        emergency1Telephone: null,
        emergency2Name: null,
        emergency2Address: null,
        emergency2Relationship: null,
        emergency2Telephone: null,
      });
      return;
    }
    res.json(computeDetails(row, fromHrms));
  },
);

// Upsert — creates the row on first save, updates it on every save after.
router.patch(
  "/manpower/:id/personal-details",
  async (req, res): Promise<void> => {
    const manpowerId = parseInt(req.params["id"] as string, 10);
    if (isNaN(manpowerId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const {
      manpowerId: _ignored,
      id: _ignoredId,
      createdAt: _c,
      updatedAt: _u,
      phoneFromHrms: _p,
      ...patch
    } = body as any;
    const fromHrms = await phoneFromHrms(manpowerId);
    if (fromHrms) delete patch.telephoneNumber;

    const [existing] = await db
      .select({ id: manpowerPersonalDetailsTable.id })
      .from(manpowerPersonalDetailsTable)
      .where(eq(manpowerPersonalDetailsTable.manpowerId, manpowerId));

    if (existing && Object.keys(patch).length === 0) {
      const [row] = await db
        .select()
        .from(manpowerPersonalDetailsTable)
        .where(eq(manpowerPersonalDetailsTable.manpowerId, manpowerId));
      res.json(computeDetails(row, fromHrms));
      return;
    }
    if (existing) {
      const [row] = await db
        .update(manpowerPersonalDetailsTable)
        .set(patch)
        .where(eq(manpowerPersonalDetailsTable.manpowerId, manpowerId))
        .returning();
      res.json(computeDetails(row, fromHrms));
      return;
    }

    const [row] = await db
      .insert(manpowerPersonalDetailsTable)
      .values({ ...patch, manpowerId })
      .returning();
    res.status(201).json(computeDetails(row, fromHrms));
  },
);

export default router;
