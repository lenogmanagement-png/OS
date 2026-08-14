import { Router } from "express";
import multer from "multer";
import { db } from "@workspace/db";
import {
  mcsSheets,
  timesheetEntries,
  contractsTable,
  manpowerProposalsTable,
  manpowerUsersTable,
  manpowerTimesheetPeriodsTable,
  manpowerTimesheetEntriesTable,
  manpowerTimesheetAttachmentsTable,
  signaturesTable,
} from "@workspace/db/schema";
import { eq, and, or, inArray } from "drizzle-orm";
import OpenAI from "openai";

const router = Router();

// Maximum number of workers OCR will read out of a single uploaded image.
// This is a limit on one image, not on the sheet — the editor adds pages on
// demand, so a sheet can hold any number of workers across several uploads.
const MAX_WORKERS = 12;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function getOpenAI() {
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  if (!apiKey || !baseURL)
    throw new Error("Replit OpenAI integration is not configured");
  return new OpenAI({ apiKey, baseURL });
}

const OCR_PROMPT = `You are analyzing a handwritten Lenog timesheet image.
A single timesheet image may contain MORE THAN ONE worker (up to ${MAX_WORKERS} workers).
Extract every worker present, and for each worker extract attendance and hours data for each day row, one row at a time.

Return ONLY valid JSON with no markdown, no explanation, no code fences:

{
  "month": number (1-12),
  "year": number (e.g. 2026),
  "workers": [
    {
      "workerName": "string",
      "position": "string",
      "days": {
        "1": { "normal": number|null, "ot": number|null, "sunPh": number|null, "confidence": "high"|"medium"|"low" },
        "2": { "normal": number|null, "ot": number|null, "sunPh": number|null, "confidence": "high"|"medium"|"low" }
      }
    }
  ]
}

WORKER RULES:
- Include one object in "workers" for EACH distinct person on the sheet. Do NOT merge two people into one.
- If only one worker is present, "workers" must still be an array with a single object.
- Never return more than ${MAX_WORKERS} workers; if more are present, return the first ${MAX_WORKERS}.
- "month" and "year" are shared across all workers on the sheet.

CRITICAL READING RULES — read each row independently, do NOT carry values between rows:
1. Each row represents ONE day. The day number is written on the LEFT of the row.
2. Each row has exactly 3 hour columns in order: NORMAL | OT | SUN/PH (Sunday/Public Holiday OT).
3. Read the value directly under each column header for that specific row only.
4. A dash (—), blank, or zero in a column means null for that field.
5. Do NOT let a value from one row bleed into an adjacent row.
6. Only OT column values belong in "ot". Only Sun/PH column values belong in "sunPh".
7. If a value is ambiguous, prefer null over guessing.
8. Only include days that have at least one non-null hour value.

CONFIDENCE RATING — for every day you include, also rate how sure you are about that
entire row's numbers as "high", "medium", or "low". This is shown to a human reviewer
so they know which rows to double-check, be honest and conservative, do not default to "high".
- "high": the handwriting/print is clearly legible, unambiguous, no guessing involved.
- "medium": mostly legible but one part was slightly unclear, smudged, or you had to infer
  something small (e.g. a digit that could be a 1 or a 7).
- "low": the row was hard to read, handwriting is messy, ink is faint, a number was
  ambiguous between multiple readings, or you had to make a real guess to fill it in.
- If you are not genuinely confident, rate it "medium" or "low" rather than "high" — an
  overconfident "high" defeats the entire purpose of this rating.

HOUR-SPLITTING RULES — when a timesheet shows ONLY a single total hours value per day (no separate Normal/OT/Sun columns), apply these rules based on the day of week:
- Monday–Friday (weekday): First 8 hours → "normal", any hours beyond 8 → "ot"
- Saturday: First 6 hours → "normal", any hours beyond 6 → "ot"
- Sunday: ALL hours → "sunPh" ("normal" = 0, "ot" = 0)
- Example: Monday with 10 hours → normal=8, ot=2, sunPh=null
- Example: Saturday with 10 hours → normal=6, ot=4, sunPh=null
- Example: Sunday with 8 hours → normal=0, ot=0, sunPh=8
- If the timesheet ALREADY has separate Normal/OT/Sun columns, read them directly without splitting.`;

type OcrConfidence = "high" | "medium" | "low";
type OcrWorker = {
  workerName: string;
  position: string;
  days: Record<
    string,
    {
      normal: number | null;
      ot: number | null;
      sunPh: number | null;
      confidence: OcrConfidence | null;
    }
  >;
};

function normalizeConfidence(v: unknown): OcrConfidence | null {
  return v === "high" || v === "medium" || v === "low" ? v : null;
}

// Normalize the model output into { month, year, workers[] }, tolerating a
// legacy single-worker object shape and capping at MAX_WORKERS.
function normalizeOcr(parsed: Record<string, unknown>): {
  month: number;
  year: number;
  workers: OcrWorker[];
} {
  const month = Number(parsed["month"]) || 0;
  const year = Number(parsed["year"]) || 0;

  function normalizeDays(raw: unknown): OcrWorker["days"] {
    const out: OcrWorker["days"] = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [day, v] of Object.entries(raw as Record<string, unknown>)) {
      const dv = (v ?? {}) as Record<string, unknown>;
      out[day] = {
        normal: dv["normal"] == null ? null : Number(dv["normal"]),
        ot: dv["ot"] == null ? null : Number(dv["ot"]),
        sunPh: dv["sunPh"] == null ? null : Number(dv["sunPh"]),
        confidence: normalizeConfidence(dv["confidence"]),
      };
    }
    return out;
  }

  let workers: OcrWorker[] = [];
  if (Array.isArray(parsed["workers"])) {
    workers = (parsed["workers"] as Record<string, unknown>[]).map((w) => ({
      workerName: String(w["workerName"] ?? ""),
      position: String(w["position"] ?? ""),
      days: normalizeDays(w["days"]),
    }));
  } else if (parsed["workerName"] != null || parsed["days"] != null) {
    // Legacy single-worker shape
    workers = [
      {
        workerName: String(parsed["workerName"] ?? ""),
        position: String(parsed["position"] ?? ""),
        days: normalizeDays(parsed["days"]),
      },
    ];
  }
  return { month, year, workers: workers.slice(0, MAX_WORKERS) };
}

router.post("/timesheets/ocr", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    const openai = getOpenAI();
    const base64 = req.file.buffer.toString("base64");
    const mimeType = req.file.mimetype || "image/jpeg";

    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      max_tokens: 16000,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: OCR_PROMPT },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64}`,
                detail: "high",
              },
            },
          ],
        },
      ],
    });

    const raw = response.choices[0]?.message?.content ?? "";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return res
        .status(422)
        .json({ error: "Could not parse OCR response", raw });
    }

    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    return res.json({ success: true, data: normalizeOcr(parsed) });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Second path into an MCS, alongside OCR — for workers who DO have a
// Manpower login account and a real digital timesheet, as opposed to
// daily/freelance workers who never will and still rely on OCR.
// "Eligible" means both HR-verified (see manpowerTimesheetPeriodsTable's
// `verified` column) AND locked — locked is deliberately not its own
// column, it's derived from "has at least one uploaded attachment",
// which is the same rule the Manpower-facing pages already enforce.
router.get("/manpower-timesheets/verified-eligible", async (req, res) => {
  try {
    const contractId = req.query["contractId"]
      ? Number(req.query["contractId"])
      : null;
    if (!contractId) {
      return res.status(400).json({ error: "contractId is required" });
    }

    // Contracts have a parent/child hierarchy — a client "section" is its
    // own row with its own CTR code, linked back to the master via
    // parentContractId. A Manpower account is attached to whichever
    // contract row it was actually linked to (master or a specific
    // section), and an MCS sheet is linked the same way — they don't
    // always point at the exact same row even when they're genuinely
    // the same overall contract. So eligibility is resolved by contract
    // FAMILY (the master plus every section under it), not exact id
    // equality.
    const [thisContract] = await db
      .select()
      .from(contractsTable)
      .where(eq(contractsTable.id, contractId));
    if (!thisContract) {
      return res.status(404).json({ error: "Contract not found" });
    }
    const masterId = thisContract.parentContractId ?? thisContract.id;

    const family = await db
      .select({ id: contractsTable.id })
      .from(contractsTable)
      .where(
        or(
          eq(contractsTable.id, masterId),
          eq(contractsTable.parentContractId, masterId),
        ),
      );
    const familyIds = family.map((c) => c.id);

    let workers = await db
      .select()
      .from(manpowerUsersTable)
      .where(inArray(manpowerUsersTable.attachedContractId, familyIds));
    if (workers.length === 0) return res.json([]);

    // If this contract row is itself a Monthly Manpower SRF with workers
    // already picked in Stage 1 ("Manpower Details" on the SRF form —
    // stored as manpowerRows, a JSON array right on the contract row
    // itself), narrow down to just those names and use the SRF's own
    // date range — this is what actually solves "too many timesheets to
    // pick from". manpowerRows stores names as plain text, not a link to
    // an actual Manpower account, so this match is by name (trimmed,
    // case-insensitive), not a hard id reference — a genuine mismatch in
    // spelling between the two would silently miss a real match.
    let srfDateStart: string | null = null;
    let srfDateEnd: string | null = null;
    if (thisContract.type === "Monthly Manpower") {
      srfDateStart = thisContract.dateStart;
      srfDateEnd = thisContract.dateEnd;

      console.log(
        `[diag] contractId=${contractId} raw manpowerRows=${JSON.stringify(thisContract.manpowerRows)}`,
      );
      const pickedNames = new Set(
        (thisContract.manpowerRows ?? [])
          .map((r) => (r.name ?? "").trim().toLowerCase())
          .filter((n) => n !== ""),
      );
      console.log(
        `[diag] pickedNames=${JSON.stringify(Array.from(pickedNames))} family workers before filter=${JSON.stringify(workers.map((w) => ({ id: w.id, name: w.name })))}`,
      );
      if (pickedNames.size > 0) {
        workers = workers.filter((w) =>
          pickedNames.has(w.name.trim().toLowerCase()),
        );
      }
      console.log(
        `[diag] workers after filter=${JSON.stringify(workers.map((w) => ({ id: w.id, name: w.name })))}`,
      );
    }
    if (workers.length === 0) return res.json([]);
    const workerById = new Map(workers.map((w) => [w.id, w]));

    let periods = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(
        and(
          inArray(
            manpowerTimesheetPeriodsTable.manpowerUserId,
            workers.map((w) => w.id),
          ),
          eq(manpowerTimesheetPeriodsTable.verified, true),
        ),
      );
    // Overlap, not exact match — a timesheet's own dates rarely line up
    // to the exact day against the SRF's boundary, but should still
    // count as "this month" if the ranges genuinely overlap at all.
    if (srfDateStart && srfDateEnd) {
      periods = periods.filter(
        (p) => p.dateStart <= srfDateEnd! && p.dateEnd >= srfDateStart!,
      );
    }
    if (periods.length === 0) return res.json([]);

    const attachments = await db
      .select()
      .from(manpowerTimesheetAttachmentsTable)
      .where(
        inArray(
          manpowerTimesheetAttachmentsTable.periodId,
          periods.map((p) => p.id),
        ),
      );
    const lockedPeriodIds = new Set(attachments.map((a) => a.periodId));

    const eligible = periods
      .filter((p) => lockedPeriodIds.has(p.id))
      .map((p) => {
        const worker = workerById.get(p.manpowerUserId)!;
        return {
          periodId: p.id,
          workerName: worker.name,
          position: worker.position,
          dateStart: p.dateStart,
          dateEnd: p.dateEnd,
        };
      });

    return res.json(eligible);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Full entry data for one verified, locked period — re-checks both
// conditions server-side rather than trusting that a periodId reaching
// here already passed the eligibility list, since nothing stops a client
// from requesting an id it never actually saw there.
router.get("/manpower-timesheets/:periodId/for-mcs", async (req, res) => {
  try {
    const periodId = Number(req.params["periodId"]);
    if (!Number.isInteger(periodId)) {
      return res.status(400).json({ error: "Invalid periodId" });
    }
    const [period] = await db
      .select()
      .from(manpowerTimesheetPeriodsTable)
      .where(eq(manpowerTimesheetPeriodsTable.id, periodId));
    if (!period || !period.verified) {
      return res.status(404).json({ error: "Not found or not verified" });
    }
    const [attachment] = await db
      .select()
      .from(manpowerTimesheetAttachmentsTable)
      .where(eq(manpowerTimesheetAttachmentsTable.periodId, periodId));
    if (!attachment) {
      return res.status(404).json({ error: "This timesheet isn't locked yet" });
    }
    const [worker] = await db
      .select()
      .from(manpowerUsersTable)
      .where(eq(manpowerUsersTable.id, period.manpowerUserId));
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }
    const entries = await db
      .select()
      .from(manpowerTimesheetEntriesTable)
      .where(eq(manpowerTimesheetEntriesTable.periodId, periodId));

    return res.json({
      workerName: worker.name,
      position: worker.position,
      dateStart: period.dateStart,
      dateEnd: period.dateEnd,
      entries: entries.map((e) => ({
        date: e.date,
        normalHours: e.normalHours,
        normalOtHours: e.normalOtHours,
        sunPhOtHours: e.sunPhOtHours,
      })),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.get("/mcs", async (req, res) => {
  try {
    const { month, year, contractId } = req.query;
    const conditions = [];
    if (month) conditions.push(eq(mcsSheets.month, Number(month)));
    if (year) conditions.push(eq(mcsSheets.year, Number(year)));
    if (contractId)
      conditions.push(eq(mcsSheets.contractId, Number(contractId)));

    const sheets =
      conditions.length > 0
        ? await db
            .select()
            .from(mcsSheets)
            .where(and(...conditions))
        : await db.select().from(mcsSheets);

    return res.json(sheets);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.post("/mcs", async (req, res) => {
  try {
    const body = req.body as {
      month: number;
      year: number;
      contractId?: number;
      title?: string;
      dateFrom?: string;
      dateTo?: string;
    };
    const { month, year, contractId, title, dateFrom, dateTo } = body;

    if (!month || !year) {
      return res.status(400).json({ error: "month and year are required" });
    }

    const [sheet] = await db
      .insert(mcsSheets)
      .values({
        month,
        year,
        contractId: contractId ?? null,
        title: title ?? null,
        dateFrom: dateFrom ?? null,
        dateTo: dateTo ?? null,
      })
      .returning();

    return res.status(201).json(sheet);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.patch("/mcs/:sheetId", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const body = req.body as Record<string, unknown>;
    const updates: Record<string, unknown> = {};
    if (body["dateFrom"] !== undefined)
      updates.dateFrom = body["dateFrom"] ? String(body["dateFrom"]) : null;
    if (body["dateTo"] !== undefined)
      updates.dateTo = body["dateTo"] ? String(body["dateTo"]) : null;
    if (body["title"] !== undefined)
      updates.title = body["title"] ? String(body["title"]) : null;
    const [updated] = await db
      .update(mcsSheets)
      .set(updates)
      .where(eq(mcsSheets.id, sheetId))
      .returning();
    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.get("/mcs/:sheetId/entries", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const entries = await db
      .select()
      .from(timesheetEntries)
      .where(eq(timesheetEntries.mcsSheetId, sheetId));
    return res.json(entries);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.post("/mcs/:sheetId/entries", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const body = req.body as Record<string, unknown>;

    const entry = {
      mcsSheetId: sheetId,
      workerName: String(body["workerName"] ?? ""),
      position: body["position"] ? String(body["position"]) : null,
      sorItemId: toIntOrNull(body["sorItemId"]),
      month: Number(body["month"]),
      year: Number(body["year"]),
      ...buildDayFields(body),
    };

    const [created] = await db
      .insert(timesheetEntries)
      .values(entry)
      .returning();
    await recomputeMcsHasOt(sheetId);
    return res.status(201).json(created);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.put("/mcs/:sheetId/entries/:entryId", async (req, res) => {
  try {
    const entryId = Number(req.params["entryId"]);
    const body = req.body as Record<string, unknown>;

    const update = {
      workerName: String(body["workerName"] ?? ""),
      position: body["position"] ? String(body["position"]) : null,
      sorItemId: toIntOrNull(body["sorItemId"]),
      ...buildDayFields(body),
    };

    const [updated] = await db
      .update(timesheetEntries)
      .set(update)
      .where(eq(timesheetEntries.id, entryId))
      .returning();

    await recomputeMcsHasOt(Number(req.params["sheetId"]));
    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// DELETE a whole sheet + all its entries (user-initiated clear/discard)
router.delete("/mcs/:sheetId", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    // grab contractId before deleting so we can clear derived fields afterwards
    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    const contractId = sheet?.contractId;
    await db
      .delete(timesheetEntries)
      .where(eq(timesheetEntries.mcsSheetId, sheetId));
    await db.delete(mcsSheets).where(eq(mcsSheets.id, sheetId));
    if (contractId) {
      // clear server-derived fields since the Manpower Control Sheet is gone
      await db
        .update(contractsTable)
        .set({ mcsClaimValue: null, mcsHasOt: false })
        .where(eq(contractsTable.id, contractId));
    }
    return res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Sign the sheet as "Prepared By". The signer is always the session user —
// there is no userId in the body — so this can only ever apply your own
// signature, and the audit trail it writes is trustworthy.
router.post("/mcs/:sheetId/sign", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const user = req.user!;

    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });

    // Refuse rather than sign with nothing to show: the whole point is
    // placing a real signature image on the printed document.
    const [signature] = await db
      .select()
      .from(signaturesTable)
      .where(eq(signaturesTable.userId, user.id));
    if (!signature) {
      return res.status(400).json({
        error:
          "You don't have a signature on file — upload one on your Account Profile first.",
      });
    }

    // Re-signing replaces the previous signer outright. The sheet carries one
    // "Prepared By" box, so there is only ever one holder of it.
    const [updated] = await db
      .update(mcsSheets)
      .set({
        preparedByUserId: user.id,
        preparedByName: `${user.firstName} ${user.lastName}`.trim(),
        preparedByPosition: user.position ?? null,
        preparedBySignedAt: new Date(),
      })
      .where(eq(mcsSheets.id, sheetId))
      .returning();

    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Remove the "Prepared By" signature. Restricted to whoever signed it and to
// super admins — nobody else gets to strip someone's signature off a
// document, but the signer must be able to undo an accidental press.
router.delete("/mcs/:sheetId/sign", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const user = req.user!;

    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (!sheet.preparedByUserId) return res.json(sheet);

    if (sheet.preparedByUserId !== user.id && user.role !== "super_admin") {
      return res.status(403).json({
        error: "Only the person who signed this sheet can remove it.",
      });
    }

    const [updated] = await db
      .update(mcsSheets)
      .set({
        preparedByUserId: null,
        preparedByName: null,
        preparedByPosition: null,
        preparedBySignedAt: null,
      })
      .where(eq(mcsSheets.id, sheetId))
      .returning();

    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.delete("/mcs/:sheetId/entries/:entryId", async (req, res) => {
  try {
    const entryId = Number(req.params["entryId"]);
    await db.delete(timesheetEntries).where(eq(timesheetEntries.id, entryId));
    await recomputeMcsHasOt(Number(req.params["sheetId"]));
    return res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Shape of one Final Claim breakdown row sent from the MCS editor when
// accepting — one per worker per rate type (Daily Normal / Month / Hourly
// Normal / OT Normal / OT Sun/PH), matching what the Final Claim panel
// already computed and the user reviewed before clicking Accept.
type McsSyncLine = {
  workerName: string;
  parentPosition: string;
  itemCode?: string | null;
  rateType: string;
  qty: number;
  uom: string;
  duration: number;
  durationUnit: string;
  unitPrice: number;
};

// Invoice line items auto-sync from the MCS Final Claim every time it's
// accepted, EXCEPT lines the user has directly edited through the Invoice
// Line Items table (Stage 6), which are matched by (workerName, rateType)
// and protected from being overwritten. Auto-synced rows whose worker/rate
// type no longer appears in the new claim (e.g. a worker was removed) are
// deleted — but only if they were never manually edited.
async function syncInvoiceLinesFromMcs(
  contractId: number,
  lines: McsSyncLine[],
): Promise<void> {
  const existing = await db
    .select()
    .from(manpowerProposalsTable)
    .where(
      and(
        eq(manpowerProposalsTable.contractId, contractId),
        eq(manpowerProposalsTable.category, "invoice"),
      ),
    );

  const existingByKey = new Map<string, (typeof existing)[number]>();
  for (const row of existing) {
    existingByKey.set(`${row.workerName ?? ""}::${row.rateType ?? ""}`, row);
  }

  const seenKeys = new Set<string>();
  for (const line of lines) {
    const key = `${line.workerName}::${line.rateType}`;
    seenKeys.add(key);
    const match = existingByKey.get(key);
    const totalAmount = (line.qty * line.duration * line.unitPrice).toFixed(2);

    if (match) {
      if (match.isManuallyEdited) continue; // protected — leave it exactly as the user set it
      await db
        .update(manpowerProposalsTable)
        .set({
          parentPosition: line.parentPosition,
          itemCode: line.itemCode ?? null,
          qty: String(line.qty),
          uom: line.uom,
          duration: String(line.duration),
          durationUnit: line.durationUnit,
          unitPrice: String(line.unitPrice),
          totalAmount,
          position: line.parentPosition,
          contractItem: line.parentPosition,
          contractItemRate: String(line.unitPrice),
        })
        .where(eq(manpowerProposalsTable.id, match.id));
    } else {
      await db.insert(manpowerProposalsTable).values({
        contractId,
        category: "invoice",
        workerName: line.workerName,
        parentPosition: line.parentPosition,
        itemCode: line.itemCode ?? null,
        rateType: line.rateType,
        qty: String(line.qty),
        uom: line.uom,
        duration: String(line.duration),
        durationUnit: line.durationUnit,
        unitPrice: String(line.unitPrice),
        totalAmount,
        isManuallyEdited: false,
        position: line.parentPosition,
        contractItem: line.parentPosition,
        contractItemRate: String(line.unitPrice),
      });
    }
  }

  // Remove auto-synced rows that no longer correspond to any current claim
  // line (e.g. the worker or that rate variant was removed from the MCS).
  for (const row of existing) {
    const key = `${row.workerName ?? ""}::${row.rateType ?? ""}`;
    if (!seenKeys.has(key) && !row.isManuallyEdited) {
      await db
        .delete(manpowerProposalsTable)
        .where(eq(manpowerProposalsTable.id, row.id));
    }
  }
}

// Explicitly accept a reviewed Final Claim total from the MCS "Final Claim"
// panel and persist it as contracts.mcsClaimValue. This is the ONLY way that
// field gets set — entry writes no longer auto-recompute it — because the
// panel supports per-line manual count overrides that only exist in the
// browser; accepting is how the reviewed number (overrides included) reaches
// the database. The client sends the total it's showing rather than us
// recomputing server-side, since the override values were never persisted.
// It also carries the per-worker breakdown so Stage 6's invoice line items
// can auto-sync in the same action — see syncInvoiceLinesFromMcs above.
router.post("/mcs/:sheetId/accept-claim", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const body = req.body as Record<string, unknown>;
    const rawValue = body["value"];
    const value = typeof rawValue === "number" ? rawValue : Number(rawValue);
    if (!Number.isFinite(value) || value < 0) {
      return res
        .status(400)
        .json({ error: "value must be a non-negative number" });
    }

    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet?.contractId)
      return res.status(404).json({ error: "Sheet not found" });

    const [updated] = await db
      .update(contractsTable)
      .set({
        mcsClaimValue: value.toFixed(2),
        mcsDocStatus: "Pending Approval",
      })
      .where(eq(contractsTable.id, sheet.contractId))
      .returning({ mcsClaimValue: contractsTable.mcsClaimValue });

    const rawLines = body["lines"];
    if (Array.isArray(rawLines)) {
      const lines: McsSyncLine[] = rawLines
        .filter(
          (l): l is Record<string, unknown> => !!l && typeof l === "object",
        )
        .map((l) => ({
          workerName: String(l["workerName"] ?? ""),
          parentPosition: String(l["parentPosition"] ?? ""),
          itemCode: l["itemCode"] != null ? String(l["itemCode"]) : null,
          rateType: String(l["rateType"] ?? ""),
          qty: Number(l["qty"]) || 0,
          uom: String(l["uom"] ?? "Pax"),
          duration: Number(l["duration"]) || 0,
          durationUnit: String(l["durationUnit"] ?? ""),
          unitPrice: Number(l["unitPrice"]) || 0,
        }))
        .filter((l) => l.workerName.trim() && l.rateType.trim());
      await syncInvoiceLinesFromMcs(sheet.contractId, lines);
    }

    return res.json({ mcsClaimValue: updated?.mcsClaimValue ?? null });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Recompute whether the SRF's Manpower Control Sheet contains any OT hours and persist it on the
// contract. Drives the Stage 7 "OT form" requirement. Server-derived only —
// never set from the client. Non-critical: failures must not break entry writes.
async function recomputeMcsHasOt(sheetId: number): Promise<void> {
  try {
    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet?.contractId) return;
    const contractId = sheet.contractId;
    const sheets = await db
      .select({ id: mcsSheets.id, dateFrom: mcsSheets.dateFrom })
      .from(mcsSheets)
      .where(eq(mcsSheets.contractId, contractId));
    const sheetIds = sheets.map((s) => s.id);
    if (sheetIds.length === 0) return;
    const entries = await db
      .select()
      .from(timesheetEntries)
      .where(inArray(timesheetEntries.mcsSheetId, sheetIds));
    const hasOt = entries.some((e) => {
      const rec = e as Record<string, unknown>;
      for (let d = 1; d <= 31; d++) {
        const ot = rec[`day${d}Ot`];
        if (ot != null && Number(ot) > 0) return true;
      }
      return false;
    });
    await db
      .update(contractsTable)
      .set({ mcsHasOt: hasOt })
      .where(eq(contractsTable.id, contractId));
  } catch {
    // non-critical derivation
  }
}

function toIntOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function buildDayFields(body: Record<string, unknown>) {
  const fields: Record<string, string | null> = {};
  for (let d = 1; d <= 31; d++) {
    const n = body[`day${d}Normal`];
    const o = body[`day${d}Ot`];
    const s = body[`day${d}SunPh`];
    fields[`day${d}Normal`] = n != null && n !== "" ? String(n) : null;
    fields[`day${d}Ot`] = o != null && o !== "" ? String(o) : null;
    fields[`day${d}SunPh`] = s != null && s !== "" ? String(s) : null;
  }
  return fields;
}

export default router;
