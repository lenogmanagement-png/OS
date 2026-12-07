import { Router } from "express";
import multer from "multer";
import { db } from "@workspace/db";
import {
  mcsSheets,
  timesheetEntries,
  contractsTable,
  manpowerProposalsTable,
} from "@workspace/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import OpenAI from "openai";
import { MULTER_UTF8_FILENAMES } from "../lib/stored-files";
import {
  plotDay,
  plotDays,
  srfKindFromContractType,
  type PlottedDay,
  type SrfKind,
  type TranscribedDay,
} from "../lib/timesheet-hours";
import { LABUAN_PUBLIC_HOLIDAYS } from "../lib/labuan-holidays";

const router = Router();

// Maximum number of workers a single Manpower Control Sheet supports.
const MAX_WORKERS = 12;

const upload = multer({
  storage: multer.memoryStorage(),
  ...MULTER_UTF8_FILENAMES,
  limits: { fileSize: 20 * 1024 * 1024 },
});

function getOpenAI() {
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  const baseURL = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  if (!apiKey || !baseURL)
    throw new Error("Replit OpenAI integration is not configured");
  return new OpenAI({ apiKey, baseURL });
}

// The model only TRANSCRIBES. It never calculates or splits hours: the
// plotting engine in ../lib/timesheet-hours.ts does that from Time In and
// Time Out, using the SRF type and the Labuan holiday calendar.
function buildOcrPrompt(hintMonth: number | null, hintYear: number | null) {
  const hint =
    hintMonth && hintYear
      ? `The user selected ${MONTH_NAMES[hintMonth - 1]} ${hintYear} for this upload. Use the month and year printed on the sheet; only fall back to ${MONTH_NAMES[hintMonth - 1]} ${hintYear} if the sheet does not show them.`
      : "Use the month and year printed on the sheet.";
  return `You are transcribing a Lenog timesheet image (handwritten or printed).
A single image may contain MORE THAN ONE worker (up to ${MAX_WORKERS}).
${hint}

YOUR ONLY JOB IS TO COPY WHAT IS WRITTEN. Do NOT calculate, split, round or
correct any hours. Another system does all calculations from the times.

Return ONLY valid JSON, no markdown, no code fences:

{
  "headerDateFrom": "YYYY-MM-DD" | null,
  "headerDateTo": "YYYY-MM-DD" | null,
  "firstRowDate": "YYYY-MM-DD" | null,
  "lastRowDate": "YYYY-MM-DD" | null,
  "workers": [
    {
      "workerName": "string",
      "position": "string",
      "rows": [
        {
          "date": "YYYY-MM-DD",
          "timeIn": "HH:MM" | null,
          "timeOut": "HH:MM" | null,
          "normal": number | null,
          "ot": number | null,
          "sunPh": number | null,
          "otCrossedOut": boolean,
          "unreadable": boolean,
          "confidence": "high" | "medium" | "low"
        }
      ]
    }
  ]
}

FIELD RULES
- headerDateFrom / headerDateTo: the period printed in the header (for example "Date From 1ST To 30TH, Month JUNE", or "DATE START 02.11.2026"). null if not printed.
- firstRowDate / lastRowDate: the first and last date printed in the DATE COLUMN of the table, including empty rows. The table may be split into a left half and a right half (for example 1 to 15 on the left, 16 to 31 on the right): read both halves.
- date: the full calendar date of that row as YYYY-MM-DD.
- timeIn / timeOut: copy the written time converted to 24 hour "HH:MM". "730" or "7:30" or "7.30" means "07:30"; "1927" means "19:27"; "4:30 PM" means "16:30"; "2335" means "23:35". If a time cannot be read, use null and set "unreadable": true.
- normal / ot / sunPh: the numbers written in the Normal Hours, OT Hours and Sun/PH OT columns of that row, exactly as written. Blank, dash or empty means null.
- otCrossedOut: true if the OT value of that row is crossed out, struck through, marked with an X, or annotated as not claimed (for example "x mau claim", "no claim", "tak claim"). Otherwise false.
- unreadable: true if any cell in that row is smudged or ambiguous.
- confidence: how sure you are about the times in that row. Be honest and conservative; do not default to "high".

ROW RULES
- Read each row independently. Never carry a value from one row into another.
- Include EVERY row that has any time or any number written. If a row has writing you cannot read, still include it with null values and "unreadable": true. Skip only rows that are completely empty.
- One object in "workers" for each distinct person. Never merge two people. Never return more than ${MAX_WORKERS} workers.`;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type OcrConfidence = "high" | "medium" | "low";

function normalizeConfidence(v: unknown): OcrConfidence | null {
  return v === "high" || v === "medium" || v === "low" ? v : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!ISO_DATE.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : s;
}

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000,
  );
}

export type PlottedWorker = {
  workerName: string;
  position: string;
  days: (PlottedDay & {
    confidence: OcrConfidence | null;
    writtenNormal: number | null;
    writtenOt: number | null;
    writtenSunPh: number | null;
    otCrossedOut: boolean;
  })[];
};

// Work out the timesheet period: the printed date column first (that is
// the sheet's own layout), then the header, then the dated rows, then the
// month the user selected.
function resolvePeriod(
  parsed: Record<string, unknown>,
  rowDates: string[],
  hintMonth: number | null,
  hintYear: number | null,
): { dateFrom: string; dateTo: string } | null {
  let from =
    isoOrNull(parsed["firstRowDate"]) ?? isoOrNull(parsed["headerDateFrom"]);
  let to =
    isoOrNull(parsed["lastRowDate"]) ?? isoOrNull(parsed["headerDateTo"]);
  const sorted = [...rowDates].sort();
  if (!from && sorted.length) from = sorted[0];
  if (!to && sorted.length) to = sorted[sorted.length - 1];
  if ((!from || !to) && hintMonth && hintYear) {
    const mm = String(hintMonth).padStart(2, "0");
    const last = new Date(Date.UTC(hintYear, hintMonth, 0)).getUTCDate();
    from = from ?? `${hintYear}-${mm}-01`;
    to = to ?? `${hintYear}-${mm}-${String(last).padStart(2, "0")}`;
  }
  if (!from || !to) return null;
  if (to < from) [from, to] = [to, from];
  // Rows outside the printed range widen the period rather than vanish.
  if (sorted.length && sorted[0] < from) from = sorted[0];
  if (sorted.length && sorted[sorted.length - 1] > to)
    to = sorted[sorted.length - 1];
  return { dateFrom: from, dateTo: to };
}

async function resolveSrfKind(
  contractId: number | null,
  fallback: unknown,
): Promise<{ kind: SrfKind; srfType: string | null }> {
  if (contractId) {
    const [row] = await db
      .select({ type: contractsTable.type })
      .from(contractsTable)
      .where(eq(contractsTable.id, contractId));
    if (row)
      return {
        kind: srfKindFromContractType(row.type),
        srfType: row.type ?? null,
      };
  }
  return {
    kind: fallback === "monthly" ? "monthly" : "daily",
    srfType: null,
  };
}

router.post("/timesheets/ocr", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const contractId = toIntOrNull(body["contractId"]);
    const hintMonth = toIntOrNull(body["month"]);
    const hintYear = toIntOrNull(body["year"]);
    const { kind, srfType } = await resolveSrfKind(contractId, body["srfKind"]);

    const openai = getOpenAI();
    const base64 = req.file.buffer.toString("base64");
    const mimeType = req.file.mimetype || "image/jpeg";

    const response = await openai.chat.completions.create({
      model: process.env["OCR_MODEL"] || "gpt-4o",
      max_tokens: 16000,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: buildOcrPrompt(hintMonth, hintYear) },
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
    return res.json({
      success: true,
      data: buildPlotResponse(parsed, kind, srfType, hintMonth, hintYear),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Turn the model's transcription into plotted MCS rows. Exported for the
// offline POC/test harness, which feeds it a recorded transcription.
export function buildPlotResponse(
  parsed: Record<string, unknown>,
  kind: SrfKind,
  srfType: string | null,
  hintMonth: number | null,
  hintYear: number | null,
) {
  const rawWorkers = Array.isArray(parsed["workers"])
    ? (parsed["workers"] as Record<string, unknown>[])
    : [];
  const transcribed = rawWorkers.slice(0, MAX_WORKERS).map((w) => {
    const rows = Array.isArray(w["rows"])
      ? (w["rows"] as Record<string, unknown>[])
      : [];
    const days: (TranscribedDay & { confidence: OcrConfidence | null })[] = [];
    for (const r of rows) {
      const date = isoOrNull(r["date"]);
      if (!date) continue;
      days.push({
        date,
        timeIn: r["timeIn"] == null ? null : String(r["timeIn"]),
        timeOut: r["timeOut"] == null ? null : String(r["timeOut"]),
        writtenNormal: numOrNull(r["normal"]),
        writtenOt: numOrNull(r["ot"]),
        writtenSunPh: numOrNull(r["sunPh"]),
        otCrossedOut: r["otCrossedOut"] === true,
        unreadable: r["unreadable"] === true,
        confidence: normalizeConfidence(r["confidence"]),
      });
    }
    return {
      workerName: String(w["workerName"] ?? ""),
      position: String(w["position"] ?? ""),
      days,
    };
  });

  const allDates = transcribed.flatMap((w) => w.days.map((d) => d.date));
  const period = resolvePeriod(parsed, allDates, hintMonth, hintYear);

  const workers: PlottedWorker[] = transcribed.map((w) => {
    // Keep the last row per date if the model repeated a date.
    const unique = new Map(w.days.map((d) => [d.date, d] as const));
    const plotted = plotDays(
      [...unique.values()],
      kind,
      LABUAN_PUBLIC_HOLIDAYS,
    );
    return {
      workerName: w.workerName,
      position: w.position,
      days: plotted.map((p) => {
        const src = unique.get(p.date);
        const confidence = src?.confidence ?? null;
        const flags = [...p.flags];
        if (confidence === "low")
          flags.push("Low reading confidence. Check against the sheet.");
        return {
          ...p,
          flags,
          confidence,
          writtenNormal: src?.writtenNormal ?? null,
          writtenOt: src?.writtenOt ?? null,
          writtenSunPh: src?.writtenSunPh ?? null,
          otCrossedOut: src?.otCrossedOut ?? false,
        };
      }),
    };
  });

  return {
    srfKind: kind,
    srfType,
    period,
    periodDays: period ? daysBetween(period.dateFrom, period.dateTo) + 1 : 0,
    workers,
  };
}

// Re-plot days after the reviewer corrects a misread time in the review
// screen. Same engine, same rules, no model call.
router.post("/timesheets/plot", async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const contractId = toIntOrNull(body["contractId"]);
    const { kind } = await resolveSrfKind(contractId, body["srfKind"]);
    const rawDays = Array.isArray(body["days"])
      ? (body["days"] as Record<string, unknown>[])
      : [];
    const days: TranscribedDay[] = [];
    for (const r of rawDays) {
      const date = isoOrNull(r["date"]);
      if (!date) continue;
      days.push({
        date,
        timeIn: r["timeIn"] == null ? null : String(r["timeIn"]),
        timeOut: r["timeOut"] == null ? null : String(r["timeOut"]),
        writtenNormal: numOrNull(r["writtenNormal"]),
        writtenOt: numOrNull(r["writtenOt"]),
        writtenSunPh: numOrNull(r["writtenSunPh"]),
        otCrossedOut: r["otCrossedOut"] === true,
        unreadable: false,
      });
    }
    // Every requested date gets an answer, even if it is now blank.
    const out = days.map(
      (d) =>
        plotDay(d, kind, LABUAN_PUBLIC_HOLIDAYS) ?? {
          date: d.date,
          dayType: "weekday" as const,
          holidayName: null,
          timeIn: null,
          timeOut: null,
          workedMinutes: null,
          workingDay: null,
          hourlyNormal: null,
          ot: null,
          sunPh: null,
          flags: [],
        },
    );
    return res.json({ srfKind: kind, days: out });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Holiday list for the review screen (so it can label PH days).
router.get("/timesheets/holidays", (_req, res) => {
  res.json(LABUAN_PUBLIC_HOLIDAYS);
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
