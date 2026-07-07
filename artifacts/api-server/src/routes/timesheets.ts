import { Router } from "express";
import multer from "multer";
import { db } from "@workspace/db";
import { mcsSheets, timesheetEntries, contractsTable, scheduleOfRatesTable } from "@workspace/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import OpenAI from "openai";

const router = Router();

// Maximum number of workers a single Manpower Control Sheet supports.
const MAX_WORKERS = 12;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function getOpenAI() {
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  if (!apiKey || !baseURL) throw new Error("Replit OpenAI integration is not configured");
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
        "1": { "normal": number|null, "ot": number|null, "sunPh": number|null },
        "2": { "normal": number|null, "ot": number|null, "sunPh": number|null }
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

HOUR-SPLITTING RULES — when a timesheet shows ONLY a single total hours value per day (no separate Normal/OT/Sun columns), apply these rules based on the day of week:
- Monday–Friday (weekday): First 8 hours → "normal", any hours beyond 8 → "ot"
- Saturday: First 6 hours → "normal", any hours beyond 6 → "ot"
- Sunday: ALL hours → "sunPh" ("normal" = 0, "ot" = 0)
- Example: Monday with 10 hours → normal=8, ot=2, sunPh=null
- Example: Saturday with 10 hours → normal=6, ot=4, sunPh=null
- Example: Sunday with 8 hours → normal=0, ot=0, sunPh=8
- If the timesheet ALREADY has separate Normal/OT/Sun columns, read them directly without splitting.`;

type OcrWorker = {
  workerName: string;
  position: string;
  days: Record<string, { normal: number | null; ot: number | null; sunPh: number | null }>;
};

// Normalize the model output into { month, year, workers[] }, tolerating a
// legacy single-worker object shape and capping at MAX_WORKERS.
function normalizeOcr(parsed: Record<string, unknown>): { month: number; year: number; workers: OcrWorker[] } {
  const month = Number(parsed["month"]) || 0;
  const year = Number(parsed["year"]) || 0;
  let workers: OcrWorker[] = [];
  if (Array.isArray(parsed["workers"])) {
    workers = (parsed["workers"] as Record<string, unknown>[]).map((w) => ({
      workerName: String(w["workerName"] ?? ""),
      position: String(w["position"] ?? ""),
      days: (w["days"] ?? {}) as OcrWorker["days"],
    }));
  } else if (parsed["workerName"] != null || parsed["days"] != null) {
    // Legacy single-worker shape
    workers = [{
      workerName: String(parsed["workerName"] ?? ""),
      position: String(parsed["position"] ?? ""),
      days: (parsed["days"] ?? {}) as OcrWorker["days"],
    }];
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
      return res.status(422).json({ error: "Could not parse OCR response", raw });
    }

    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    return res.json({ success: true, data: normalizeOcr(parsed) });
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
    if (contractId) conditions.push(eq(mcsSheets.contractId, Number(contractId)));

    const sheets = conditions.length > 0
      ? await db.select().from(mcsSheets).where(and(...conditions))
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
      month: number; year: number; contractId?: number; title?: string;
      dateFrom?: string; dateTo?: string;
    };
    const { month, year, contractId, title, dateFrom, dateTo } = body;

    if (!month || !year) {
      return res.status(400).json({ error: "month and year are required" });
    }

    const [sheet] = await db.insert(mcsSheets).values({
      month,
      year,
      contractId: contractId ?? null,
      title: title ?? null,
      dateFrom: dateFrom ?? null,
      dateTo: dateTo ?? null,
    }).returning();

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
    if (body["dateFrom"] !== undefined) updates.dateFrom = body["dateFrom"] ? String(body["dateFrom"]) : null;
    if (body["dateTo"] !== undefined) updates.dateTo = body["dateTo"] ? String(body["dateTo"]) : null;
    if (body["title"] !== undefined) updates.title = body["title"] ? String(body["title"]) : null;
    const [updated] = await db.update(mcsSheets).set(updates).where(eq(mcsSheets.id, sheetId)).returning();
    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.get("/mcs/:sheetId/entries", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const entries = await db.select().from(timesheetEntries).where(
      eq(timesheetEntries.mcsSheetId, sheetId)
    );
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

    const [created] = await db.insert(timesheetEntries).values(entry).returning();
    await recomputeMcsHasOt(sheetId);
    await recomputeMcsClaim(sheetId);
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
    await recomputeMcsClaim(Number(req.params["sheetId"]));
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
    const [sheet] = await db.select().from(mcsSheets).where(eq(mcsSheets.id, sheetId));
    const contractId = sheet?.contractId;
    await db.delete(timesheetEntries).where(eq(timesheetEntries.mcsSheetId, sheetId));
    await db.delete(mcsSheets).where(eq(mcsSheets.id, sheetId));
    if (contractId) {
      // clear server-derived fields since the Manpower Control Sheet is gone
      await db.update(contractsTable)
        .set({ mcsClaimValue: null, mcsHasOt: false })
        .where(eq(contractsTable.id, contractId));
    }
    return res.json({ success: true });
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
    await recomputeMcsClaim(Number(req.params["sheetId"]));
    return res.json({ success: true });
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
    const [sheet] = await db.select().from(mcsSheets).where(eq(mcsSheets.id, sheetId));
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
    await db.update(contractsTable).set({ mcsHasOt: hasOt }).where(eq(contractsTable.id, contractId));
  } catch {
    // non-critical derivation
  }
}

function toIntOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function toNum(v: unknown): number {
  if (v == null || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Resolve the calendar date for a billing period day number.
// Default (fixed period): days 15..31 belong to start month; days 1..14 to next month.
// When dateFrom is provided (flexible period), day 1 = dateFrom, day N = dateFrom + (N-1).
// MUST mirror the client `periodDateFor` in mcs-editor.tsx.
function periodDateFor(dayNum: number, startMonth: number, startYear: number, dateFrom?: string | null): Date {
  if (dateFrom) {
    const base = new Date(dateFrom + "T00:00:00");
    base.setDate(base.getDate() + (dayNum - 1));
    return base;
  }
  if (dayNum >= 15) return new Date(startYear, startMonth - 1, dayNum);
  const nm = startMonth === 12 ? 1 : startMonth + 1;
  const ny = startMonth === 12 ? startYear + 1 : startYear;
  return new Date(ny, nm - 1, dayNum);
}

// MUST mirror the client `computeWorkingDay` in mcs-editor.tsx exactly, or the
// persisted claim will diverge from the on-screen Claim Summary panel.
function computeWorkingDay(normal: number | null, dayOfWeek: number): number | null {
  if (normal == null || normal === 0) return null;
  if (dayOfWeek === 0) return 0;
  if (dayOfWeek === 6 && normal >= 6) return 1;
  if (dayOfWeek >= 1 && dayOfWeek <= 5 && normal >= 8) return 1;
  return null;
}

// Reduce one persisted timesheet entry into { workingDays, normal, ot, sunPh }.
// Mirrors the client apiToRow + sumWorker so server and client agree.
function sumEntry(entry: Record<string, unknown>, dateFrom?: string | null): { workingDays: number; normal: number; ot: number; sunPh: number } {
  let workingDays = 0, normal = 0, ot = 0, sunPh = 0;
  const month = Number(entry["month"]);
  const year = Number(entry["year"]);
  for (let d = 1; d <= 31; d++) {
    const n = entry[`day${d}Normal`];
    const o = entry[`day${d}Ot`];
    const s = entry[`day${d}SunPh`];
    if (n == null && o == null && s == null) continue;
    const normalRaw = n != null ? Number(n) : null;
    const dow = periodDateFor(d, month, year, dateFrom).getDay();
    const wd = computeWorkingDay(normalRaw, dow);
    workingDays += wd ?? 0;
    normal += wd ? 0 : (normalRaw ?? 0);
    ot += o != null ? Number(o) : 0;
    sunPh += s != null ? Number(s) : 0;
  }
  return { workingDays, normal, ot, sunPh };
}

// Pick the SoR row for an entry: explicit sorItemId first, else case-insensitive
// fuzzy match of position -> itemDescription. MUST mirror the client matcher.
function matchSorRow(
  entry: Record<string, unknown>,
  sorRows: (typeof scheduleOfRatesTable.$inferSelect)[],
): (typeof scheduleOfRatesTable.$inferSelect) | null {
  const explicit = toIntOrNull(entry["sorItemId"]);
  if (explicit != null) {
    const found = sorRows.find((r) => r.id === explicit);
    if (found) return found;
  }
  const pos = String(entry["position"] ?? "").trim().toLowerCase();
  if (!pos) return null;
  const exact = sorRows.find((r) => r.itemDescription.trim().toLowerCase() === pos);
  if (exact) return exact;
  const partial = sorRows.find((r) => {
    const it = r.itemDescription.trim().toLowerCase();
    return it.length > 0 && (it.includes(pos) || pos.includes(it));
  });
  return partial ?? null;
}

// Recompute the Manpower Control Sheet-derived final claim amount for a contract and persist it on
// contracts.mcsClaimValue. Claim per worker = workingDays*dailyNormal +
// normalHrs*hourlyNormal + otHrs*otHourlyNormal + sunPhHrs*otHourlySunday, using
// the Schedule of Rates on the parent contract (or self if it is a parent).
// Server-derived only — never set from the client. Non-critical: failures must
// not break entry writes.
async function recomputeMcsClaim(sheetId: number): Promise<void> {
  try {
    const [sheet] = await db.select().from(mcsSheets).where(eq(mcsSheets.id, sheetId));
    if (!sheet?.contractId) return;
    const contractId = sheet.contractId;

    const [contract] = await db.select().from(contractsTable).where(eq(contractsTable.id, contractId));
    if (!contract) return;
    const sorContractId = contract.parentContractId ?? contractId;

    const sorRows = await db
      .select()
      .from(scheduleOfRatesTable)
      .where(eq(scheduleOfRatesTable.contractId, sorContractId))
      .orderBy(scheduleOfRatesTable.createdAt);

    const sheets = await db
      .select({ id: mcsSheets.id, dateFrom: mcsSheets.dateFrom })
      .from(mcsSheets)
      .where(eq(mcsSheets.contractId, contractId));
    const sheetIds = sheets.map((s) => s.id);
    if (sheetIds.length === 0) {
      await db.update(contractsTable).set({ mcsClaimValue: null }).where(eq(contractsTable.id, contractId));
      return;
    }

    const entries = await db
      .select()
      .from(timesheetEntries)
      .where(inArray(timesheetEntries.mcsSheetId, sheetIds));

    // Build a map of each entry's own sheet dateFrom so multi-sheet contracts
    // with different ranges compute correctly.
    const dateFromBySheetId = new Map<number, string | null>();
    for (const s of sheets) dateFromBySheetId.set(s.id, s.dateFrom ?? null);

    let total = 0;
    for (const e of entries) {
      const rec = e as Record<string, unknown>;
      if (!String(rec["workerName"] ?? "").trim()) continue;
      const entrySheetId = Number(rec["mcsSheetId"]);
      const entryDateFrom = dateFromBySheetId.get(entrySheetId) ?? null;
      const sums = sumEntry(rec, entryDateFrom);
      const sor = matchSorRow(rec, sorRows);
      if (!sor) continue;
      total +=
        sums.workingDays * toNum(sor.dailyNormal) +
        sums.normal * toNum(sor.hourlyNormal) +
        sums.ot * toNum(sor.otHourlyNormal) +
        sums.sunPh * toNum(sor.otHourlySunday);
    }

    const value = entries.length > 0 ? total.toFixed(2) : null;
    await db.update(contractsTable).set({ mcsClaimValue: value }).where(eq(contractsTable.id, contractId));
  } catch {
    // non-critical derivation
  }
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
