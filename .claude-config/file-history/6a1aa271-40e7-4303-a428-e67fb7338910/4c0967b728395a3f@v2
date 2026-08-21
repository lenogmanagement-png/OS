import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq, desc, asc, inArray } from "drizzle-orm";
import {
  db,
  oebtImprovementPlansTable,
  oebtImprovementProgressTable,
  oebtImprovementImagesTable,
  insertOebtImprovementPlanSchema,
  insertOebtImprovementProgressSchema,
  plannedPercentAt,
} from "@workspace/db";
import { requireModule } from "../middlewares/auth";
import { uploadDir } from "../lib/paths";

const IMAGES_DIR = uploadDir("uploads", "oebt-improvement");

/**
 * JPG and PNG only, as the register specifies. Checked on the mimetype *and*
 * the extension: a browser will happily send `application/octet-stream` for a
 * legitimate photo, and a renamed .exe will happily claim `image/png`.
 */
const ALLOWED_MIME = new Set(["image/jpeg", "image/jpg", "image/png"]);
const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png"]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, IMAGES_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIME.has(file.mimetype) && ALLOWED_EXT.has(ext)) {
      cb(null, true);
      return;
    }
    cb(new Error("Only JPG and PNG images can be uploaded"));
  },
});

const router: IRouter = Router();

router.use("/oebt/improvement-plans", requireModule("oebt"));

const displayName = (user?: { firstName?: string; lastName?: string }) =>
  [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();

/**
 * The whole register, each plan carrying its progress history and images.
 *
 * Assembled in three queries rather than a join: a plan has many of each, and
 * joining both at once multiplies the rows out. The register is small enough
 * that three round trips beat de-duplicating a cross product client-side.
 */
router.get("/oebt/improvement-plans", async (_req, res): Promise<void> => {
  const plans = await db
    .select()
    .from(oebtImprovementPlansTable)
    .orderBy(desc(oebtImprovementPlansTable.createdAt));

  if (plans.length === 0) {
    res.json([]);
    return;
  }

  const ids = plans.map((p) => p.id);
  const progress = await db
    .select()
    .from(oebtImprovementProgressTable)
    .where(inArray(oebtImprovementProgressTable.planId, ids))
    .orderBy(
      asc(oebtImprovementProgressTable.progressDate),
      asc(oebtImprovementProgressTable.id),
    );
  const images = await db
    .select()
    .from(oebtImprovementImagesTable)
    .where(inArray(oebtImprovementImagesTable.planId, ids))
    .orderBy(asc(oebtImprovementImagesTable.id));

  res.json(
    plans.map((plan) => {
      const history = progress.filter((r) => r.planId === plan.id);
      const latest = history[history.length - 1];
      return {
        ...plan,
        progress: history,
        images: images.filter((r) => r.planId === plan.id),
        // Derived, never stored: the current figure is simply the newest
        // update, so the table and the archive can never disagree.
        currentPercent: latest ? latest.actualPercent : 0,
        lastUpdatedAt: latest ? latest.progressDate : null,
      };
    }),
  );
});

router.post("/oebt/improvement-plans", async (req, res): Promise<void> => {
  const parsed = insertOebtImprovementPlanSchema.safeParse({
    ...req.body,
    // "Name register (auto by user)" — from the session, never the client.
    registeredBy: displayName(req.user) || req.user?.email || "Unknown",
    registeredById: req.user?.id ?? null,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [created] = await db
    .insert(oebtImprovementPlansTable)
    .values(parsed.data as any)
    .returning();
  res.status(201).json({ ...created, progress: [], images: [], currentPercent: 0 });
});

router.patch("/oebt/improvement-plans/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(oebtImprovementPlansTable)
    .where(eq(oebtImprovementPlansTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  const parsed = insertOebtImprovementPlanSchema.safeParse({
    ...existing,
    ...req.body,
    // Who registered the plan is part of the record, not something an edit
    // can reassign.
    registeredBy: existing.registeredBy,
    registeredById: existing.registeredById,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [updated] = await db
    .update(oebtImprovementPlansTable)
    .set(parsed.data as any)
    .where(eq(oebtImprovementPlansTable.id, id))
    .returning();
  res.json(updated);
});

/**
 * Deleting a plan takes its progress history and images with it (both cascade
 * on the FK). The image *files* are removed here as well — the rows are the
 * only index of them, so leaving them behind would orphan them on disk.
 */
router.delete("/oebt/improvement-plans/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const files = await db
    .select()
    .from(oebtImprovementImagesTable)
    .where(eq(oebtImprovementImagesTable.planId, id));

  const [deleted] = await db
    .delete(oebtImprovementPlansTable)
    .where(eq(oebtImprovementPlansTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Record not found" });
    return;
  }
  for (const file of files) {
    try {
      fs.unlinkSync(path.join(IMAGES_DIR, file.filename));
    } catch {
      // A missing file is not a failure worth failing the delete over — the
      // record is gone either way.
    }
  }
  res.json({ ok: true });
});

/**
 * Log progress. Append-only by design: this never updates the previous row,
 * which is what makes the earlier figure an archive rather than a casualty.
 */
router.post(
  "/oebt/improvement-plans/:id/progress",
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [plan] = await db
      .select()
      .from(oebtImprovementPlansTable)
      .where(eq(oebtImprovementPlansTable.id, id));
    if (!plan) {
      res.status(404).json({ error: "Record not found" });
      return;
    }

    const progressDate =
      typeof req.body?.progressDate === "string" && req.body.progressDate
        ? req.body.progressDate
        : new Date().toISOString().slice(0, 10);

    const parsed = insertOebtImprovementProgressSchema.safeParse({
      ...req.body,
      planId: id,
      progressDate,
      // The baseline for this date, unless the client sent its own.
      plannedPercent:
        req.body?.plannedPercent ??
        plannedPercentAt(plan.startDate, plan.targetDate, progressDate),
      recordedBy: displayName(req.user) || req.user?.email || "Unknown",
      recordedById: req.user?.id ?? null,
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [created] = await db
      .insert(oebtImprovementProgressTable)
      .values(parsed.data as any)
      .returning();

    // Reaching 100% closes the plan, and moving off 0% starts it. Anything
    // else is left alone: status is the owner's call, not the percentage's.
    const status =
      parsed.data.actualPercent >= 100
        ? "Completed"
        : plan.status === "Not Started" && parsed.data.actualPercent > 0
          ? "In Progress"
          : null;
    if (status && status !== plan.status) {
      await db
        .update(oebtImprovementPlansTable)
        .set({ status })
        .where(eq(oebtImprovementPlansTable.id, id));
    }

    res.status(201).json(created);
  },
);

/**
 * A progress entry can be removed if it was logged in error, which is the one
 * way the archive is allowed to change. Editing one is deliberately not
 * offered: correcting a reported figure means logging the correction.
 */
router.delete(
  "/oebt/improvement-plans/:id/progress/:progressId",
  async (req, res): Promise<void> => {
    const progressId = Number(req.params.progressId);
    if (!Number.isInteger(progressId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [deleted] = await db
      .delete(oebtImprovementProgressTable)
      .where(eq(oebtImprovementProgressTable.id, progressId))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json({ ok: true });
  },
);

router.post(
  "/oebt/improvement-plans/:id/images",
  upload.array("files"),
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length === 0) {
      res.status(400).json({ error: "No images uploaded" });
      return;
    }
    const inserted = await db
      .insert(oebtImprovementImagesTable)
      .values(
        files.map((f) => ({
          planId: id,
          filename: f.filename,
          originalName: f.originalname,
          mimeType: f.mimetype,
          fileSize: f.size,
          uploadedBy: displayName(req.user) || null,
        })),
      )
      .returning();
    res.status(201).json(inserted);
  },
);

/** Serves the file itself. Streamed from disk by the row's stored name. */
router.get(
  "/oebt/improvement-images/:imageId/file",
  async (req, res): Promise<void> => {
    const imageId = Number(req.params.imageId);
    if (!Number.isInteger(imageId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [image] = await db
      .select()
      .from(oebtImprovementImagesTable)
      .where(eq(oebtImprovementImagesTable.id, imageId));
    if (!image) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    const filePath = path.join(IMAGES_DIR, image.filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "File is no longer on disk" });
      return;
    }
    res.type(image.mimeType);
    res.sendFile(filePath);
  },
);

router.delete(
  "/oebt/improvement-images/:imageId",
  async (req, res): Promise<void> => {
    const imageId = Number(req.params.imageId);
    if (!Number.isInteger(imageId)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [deleted] = await db
      .delete(oebtImprovementImagesTable)
      .where(eq(oebtImprovementImagesTable.id, imageId))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    try {
      fs.unlinkSync(path.join(IMAGES_DIR, deleted.filename));
    } catch {
      // As above: the record is what the register indexes.
    }
    res.json({ ok: true });
  },
);

export default router;
