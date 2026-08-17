import { Router, type IRouter } from "express";
import { randomBytes } from "crypto";
import multer from "multer";
import path from "path";
import fs from "fs";
import { eq, desc, asc, inArray } from "drizzle-orm";
import {
  db,
  hseToolboxMeetingsTable,
  hseToolboxAttendeesTable,
  hseToolboxPhotosTable,
  insertHseToolboxMeetingSchema,
} from "@workspace/db";
import {
  requireOperationOrSuperAdmin,
  requireHseSuperAdmin,
} from "../middlewares/auth";
import { uploadDir } from "../lib/paths";

const UPLOADS_DIR = uploadDir("uploads-toolbox");

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
/** The printed form has room for one row of three photographs. */
const MAX_PHOTOS_PER_MEETING = 3;
const upload = multer({ storage, limits: { fileSize: MAX_FILE_SIZE } });

function handleUpload(req: any, res: any, next: any) {
  upload.array("files")(req, res, (err: any) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "Each photo must be 10MB or smaller" });
        return;
      }
      res.status(400).json({ error: err.message || "Upload failed" });
      return;
    }
    next();
  });
}

const router: IRouter = Router();

router.use("/hse/toolbox", requireOperationOrSuperAdmin);

/** Attendees and photos, attached to the meetings they belong to. */
async function withDetails<T extends { id: number }>(meetings: T[]) {
  if (meetings.length === 0) return [];
  const ids = meetings.map((m) => m.id);
  const [attendees, photos] = await Promise.all([
    db
      .select()
      .from(hseToolboxAttendeesTable)
      .where(inArray(hseToolboxAttendeesTable.meetingId, ids))
      .orderBy(asc(hseToolboxAttendeesTable.registeredAt)),
    db
      .select()
      .from(hseToolboxPhotosTable)
      .where(inArray(hseToolboxPhotosTable.meetingId, ids))
      .orderBy(asc(hseToolboxPhotosTable.id)),
  ]);
  return meetings.map((m) => ({
    ...m,
    attendees: attendees.filter((a) => a.meetingId === m.id),
    photos: photos.filter((p) => p.meetingId === m.id),
  }));
}

router.get("/hse/toolbox", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(hseToolboxMeetingsTable)
    .orderBy(desc(hseToolboxMeetingsTable.meetingDate), desc(hseToolboxMeetingsTable.id));
  res.json(await withDetails(rows));
});

router.post("/hse/toolbox", async (req, res): Promise<void> => {
  const parsed = insertHseToolboxMeetingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // 32 hex characters of CSPRNG output — this is the whole protection on the
  // public attendance form, so it is never derived from anything guessable
  // like the meeting id or date.
  const attendanceToken = randomBytes(16).toString("hex");
  const [created] = await db
    .insert(hseToolboxMeetingsTable)
    .values({ ...parsed.data, attendanceToken })
    .returning();
  res.status(201).json({ ...created, attendees: [], photos: [] });
});

router.patch("/hse/toolbox/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [existing] = await db
    .select()
    .from(hseToolboxMeetingsTable)
    .where(eq(hseToolboxMeetingsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  // Merge before validating so a partial PATCH still satisfies the full-record
  // schema — same convention as the rest of the API.
  const merged = { ...existing, ...req.body };
  const parsed = insertHseToolboxMeetingSchema.safeParse(merged);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // refNo is server-managed: it has its own endpoint below, so the edit form
  // cannot change the number printed on a controlled document.
  const [updated] = await db
    .update(hseToolboxMeetingsTable)
    .set({ ...parsed.data, refNo: existing.refNo })
    .where(eq(hseToolboxMeetingsTable.id, id))
    .returning();
  const [shaped] = await withDetails([updated]);
  res.json(shaped);
});

router.delete("/hse/toolbox/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(hseToolboxMeetingsTable)
    .where(eq(hseToolboxMeetingsTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  // Attendees and photo rows cascade. The image files are deliberately left
  // on disk, same as the other attachment modules here.
  res.json({ ok: true });
});

/** Remove someone signed in by mistake, or a duplicate under a typo'd NRIC. */
router.delete("/hse/toolbox/attendees/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(hseToolboxAttendeesTable)
    .where(eq(hseToolboxAttendeesTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Attendee not found" });
    return;
  }
  res.json({ ok: true });
});

router.post(
  "/hse/toolbox/:id/photos",
  handleUpload,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const [meeting] = await db
      .select()
      .from(hseToolboxMeetingsTable)
      .where(eq(hseToolboxMeetingsTable.id, id));
    if (!meeting) {
      res.status(404).json({ error: "Meeting not found" });
      return;
    }
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length === 0) {
      res.status(400).json({ error: "No files uploaded" });
      return;
    }

    // Checked against what is already stored, not just this request, so
    // uploading one at a time cannot get past the limit.
    const existing = await db
      .select({ id: hseToolboxPhotosTable.id })
      .from(hseToolboxPhotosTable)
      .where(eq(hseToolboxPhotosTable.meetingId, id));
    const room = MAX_PHOTOS_PER_MEETING - existing.length;
    if (files.length > room) {
      res.status(400).json({
        error:
          room <= 0
            ? `This meeting already has the maximum of ${MAX_PHOTOS_PER_MEETING} photos. Remove one first.`
            : `Only ${room} more photo${room === 1 ? "" : "s"} can be added — the maximum is ${MAX_PHOTOS_PER_MEETING}.`,
      });
      return;
    }
    const rows = await db
      .insert(hseToolboxPhotosTable)
      .values(
        files.map((f) => ({
          meetingId: id,
          fileName: f.filename,
          originalName: f.originalname,
          mimeType: f.mimetype,
          fileSize: f.size,
        })),
      )
      .returning();
    res.status(201).json(rows);
  },
);

router.delete("/hse/toolbox/photos/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [deleted] = await db
    .delete(hseToolboxPhotosTable)
    .where(eq(hseToolboxPhotosTable.id, id))
    .returning();
  if (!deleted) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  res.json({ ok: true });
});

router.get("/hse/toolbox/photos/:id/file", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const [row] = await db
    .select()
    .from(hseToolboxPhotosTable)
    .where(eq(hseToolboxPhotosTable.id, id));
  if (!row) {
    res.status(404).json({ error: "Photo not found" });
    return;
  }
  const filePath = path.join(UPLOADS_DIR, row.fileName);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "File missing on disk" });
    return;
  }
  if (row.mimeType) res.type(row.mimeType);
  res.sendFile(filePath);
});

/** Same rules as the inspection reference number — see that route. */
router.patch(
  "/hse/toolbox/:id/ref-no",
  requireHseSuperAdmin,
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const refNo = typeof req.body?.refNo === "string" ? req.body.refNo.trim() : "";
    const [updated] = await db
      .update(hseToolboxMeetingsTable)
      .set({ refNo: refNo || null })
      .where(eq(hseToolboxMeetingsTable.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Meeting not found" });
      return;
    }
    res.json(updated);
  },
);

export default router;
