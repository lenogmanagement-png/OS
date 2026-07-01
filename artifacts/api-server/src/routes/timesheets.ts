import { Router } from "express";
import multer from "multer";
import { db } from "@workspace/db";
import { mcsSheets, timesheetEntries } from "@workspace/db/schema";
import { eq, and } from "drizzle-orm";
import OpenAI from "openai";

const router = Router();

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
Extract the following data and return ONLY valid JSON (no markdown, no explanation):

{
  "workerName": "string",
  "position": "string",
  "month": number (1-12),
  "year": number (e.g. 2024),
  "days": {
    "1": { "normal": number|null, "ot": number|null, "sunPh": number|null },
    "2": { "normal": number|null, "ot": number|null, "sunPh": number|null },
    ...up to 31
  }
}

Rules:
- normal = regular working hours
- ot = overtime hours  
- sunPh = Sunday/Public Holiday overtime hours
- Use null for days not worked or not shown
- Only include days that have data (skip fully empty days)
- Hours are typically 8 for normal days, variable for OT
- If a field is not visible or unclear, use null`;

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
      max_tokens: 2000,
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

    const parsed = JSON.parse(jsonMatch[0]);
    return res.json({ success: true, data: parsed });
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
    const { month, year, contractId, title } = req.body as {
      month: number; year: number; contractId?: number; title?: string;
    };

    if (!month || !year) {
      return res.status(400).json({ error: "month and year are required" });
    }

    const existing = await db.select().from(mcsSheets).where(
      and(
        eq(mcsSheets.month, month),
        eq(mcsSheets.year, year),
        contractId ? eq(mcsSheets.contractId, contractId) : eq(mcsSheets.month, month),
      )
    );

    if (existing.length > 0) {
      return res.json(existing[0]);
    }

    const [sheet] = await db.insert(mcsSheets).values({
      month,
      year,
      contractId: contractId ?? null,
      title: title ?? null,
    }).returning();

    return res.status(201).json(sheet);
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
      month: Number(body["month"]),
      year: Number(body["year"]),
      ...buildDayFields(body),
    };

    const [created] = await db.insert(timesheetEntries).values(entry).returning();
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
      ...buildDayFields(body),
    };

    const [updated] = await db
      .update(timesheetEntries)
      .set(update)
      .where(eq(timesheetEntries.id, entryId))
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
    return res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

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
