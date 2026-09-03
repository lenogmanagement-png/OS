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
  type McsCostLine,
  type McsCostEstimate,
  type McsCostRevision,
} from "@workspace/db/schema";
import { eq, and, or, inArray, sql } from "drizzle-orm";
import OpenAI from "openai";
import {
  hoursForDay,
  LUNCH_BREAK_HOURS,
  NORMAL_HOURS_WEEKDAY,
  NORMAL_HOURS_SATURDAY,
  LABUAN_PUBLIC_HOLIDAYS,
  HOUR_GRANULARITY,
  isoDate,
  parseIsoDate,
  daysBetween,
  monthPeriod,
  resolvePrintedDay,
  type DayHours,
  type Period,
} from "../lib/timesheetHours";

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

/**
 * The OCR reads clock times and nothing else.
 *
 * It used to be asked for Normal/OT/Sun-PH hours directly, with the weekday
 * splitting rules written into the prompt — so the model was doing payroll
 * arithmetic from an image, on a calendar it was never given. Now it reports
 * what is physically in the two boxes and `lib/timesheetHours.ts` derives the
 * rest, against the real month.
 */
const OCR_PROMPT = `You are reading a Lenog monthly timesheet from an image.

The sheet may be HANDWRITTEN, printed/digital, or a mix of both — a printed
form filled in by hand is the common case. Read handwriting and print with the
same care; do not assume a faint or irregular figure is noise.

A single image may contain MORE THAN ONE worker (up to ${MAX_WORKERS}).
Extract every worker present.

For each worker, for each day row, report ONLY the TIME IN and TIME OUT exactly
as written. Do NOT calculate hours, do NOT split anything into normal/overtime,
do NOT total anything — hours are computed elsewhere and any arithmetic you do
here will be discarded.

Return ONLY valid JSON, no markdown, no explanation, no code fences:

{
  "month": number (1-12),
  "year": number (e.g. 2026),
  "periodFrom": "YYYY-MM-DD" or null,
  "periodTo": "YYYY-MM-DD" or null,
  "workers": [
    {
      "workerName": "string",
      "position": "string",
      "days": {
        "1": { "timeIn": "08:00", "timeOut": "17:00", "confidence": "high"|"medium"|"low" },
        "2": { "timeIn": "08:30", "timeOut": "19:15", "confidence": "medium" }
      }
    }
  ]
}

THE PERIOD THE SHEET COVERS:
- A timesheet is often NOT a calendar month. Look for a stated period such as
  "25/07/2026 - 24/08/2026", "Period: 25 July to 24 August 2026", or a From/To
  pair in the header.
- When you find one, return it as "periodFrom" and "periodTo" in YYYY-MM-DD.
  Take the year from the sheet; if only one year is printed, it applies to both
  ends unless the period obviously crosses into the next year (December to
  January).
- When the sheet names only a month, set both to null and fill "month"/"year".
- Never invent a period or a month you cannot see — return null or 0 instead.

DAY NUMBERS ON A PERIOD THAT CROSSES MONTHS:
- Report the day number EXACTLY as printed on the row. On a 25 July - 24 August
  sheet the rows run 25, 26 ... 31, then 1, 2 ... 24. That restart is expected.
- Do NOT renumber the rows 1..31, and do NOT convert them to a date yourself.
  The period above is what resolves them.

WORKER RULES:
- One object per DISTINCT person. Never merge two people into one.
- A single worker still returns an array of one.
- Never return more than ${MAX_WORKERS} workers; if more are present, return the first ${MAX_WORKERS}.

TIME RULES — read each row independently, never carry a value between rows:
1. Each row is ONE day. The day number is on the LEFT of the row.
2. Report times as written. "8", "8:00", "0800", "8.00am" are all acceptable —
   copy what is there rather than reformatting it.
3. A blank, a dash, or a marking such as OFF / MC / AL / PH means the worker did
   not clock that day: return null for both timeIn and timeOut.
4. Only include a day if at least one of timeIn or timeOut has something in it.
5. If a time is written but you genuinely cannot make it out, return the string
   as best you can rather than null, and rate the row "low" — a reviewer can fix
   a wrong time, but cannot see one you dropped.
6. Do not correct what looks odd. A time out earlier than the time in is a night
   shift, not an error to fix — report both as written.

CONFIDENCE — rate every day you include as "high", "medium" or "low", honestly.
A human reviewer uses this to decide which rows to check, so do not default to
"high".
- "high": both times are clearly legible, no inference involved.
- "medium": mostly legible, but something was smudged or slightly ambiguous
  (a digit that could be a 1 or a 7, an unclear minute).
- "low": messy handwriting, faint ink, an overwritten correction, or you had to
  make a real guess at a digit.`;

type OcrConfidence = "high" | "medium" | "low";

/** A day as the model reported it — two clock times and how sure it is. */
type OcrRawDay = {
  timeIn: string | null;
  timeOut: string | null;
  confidence: OcrConfidence | null;
};

type OcrWorker = {
  workerName: string;
  position: string;
  /** Keyed by offset in the period: "1" is the sheet's first day. */
  days: Record<string, ResolvedDay>;
};

function normalizeConfidence(v: unknown): OcrConfidence | null {
  return v === "high" || v === "medium" || v === "low" ? v : null;
}

const str = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
};

/** A day after the payroll rules have been applied, plus where it belongs. */
type ResolvedDay = DayHours & {
  confidence: OcrConfidence | null;
  /** The date this row is, resolved against the period. */
  date: string;
  /** The number printed on the row — 25..31 then 1..24 on a split-month sheet. */
  printedDay: number;
  /** The period could contain this day-of-month twice; the first was taken. */
  ambiguous: boolean;
};

/**
 * The period a sheet covers, from the strongest evidence available.
 *
 * **The dates printed on the paper win.** They are what the rows on that paper
 * mean, and they are the only evidence that belongs to the sheet being read —
 * the editor's "this timesheet is for" is a property of the record being
 * filled in, which is often a different month entirely. Letting the editor
 * decide is what put a sheet running 25 July to 24 August onto a March grid.
 *
 * The editor's range is the fallback for a sheet that states no period, and
 * the calendar month the fallback for a record that has no range either.
 */
function resolvePeriod(
  caller: { dateFrom: Date | null; dateTo: Date | null; month: number; year: number },
  sheet: { from: Date | null; to: Date | null },
): { period: Period; source: "editor" | "sheet" | "month" } {
  if (sheet.from && sheet.to)
    return { period: { from: sheet.from, to: sheet.to }, source: "sheet" };
  if (caller.dateFrom && caller.dateTo)
    return { period: { from: caller.dateFrom, to: caller.dateTo }, source: "editor" };
  const month = caller.month || new Date().getMonth() + 1;
  const year = caller.year || new Date().getFullYear();
  return { period: monthPeriod(month, year), source: "month" };
}

/**
 * Model output into `{ period, workers[] }`, with every hour derived.
 *
 * Days come back keyed by their **offset in the period** — 1 for the first day
 * of the sheet, whatever date that is — because that is how the MCS grid is
 * keyed. For a plain calendar month the offset and the printed day number are
 * the same, so both kinds of sheet leave here in one shape.
 */
function normalizeOcr(
  parsed: Record<string, unknown>,
  caller: { dateFrom: Date | null; dateTo: Date | null; month: number; year: number },
): {
  periodFrom: string;
  periodTo: string;
  periodSource: "editor" | "sheet" | "month";
  sheetMonth: number;
  sheetYear: number;
  sheetPeriodFrom: string | null;
  sheetPeriodTo: string | null;
  workers: OcrWorker[];
} {
  const sheetMonth = Number(parsed["month"]) || 0;
  const sheetYear = Number(parsed["year"]) || 0;
  const sheetFrom = parseIsoDate(parsed["periodFrom"]);
  const sheetTo = parseIsoDate(parsed["periodTo"]);
  // A period running backwards, or longer than a grid can hold, is a misread
  // rather than a period — ignore it and fall through to the next best source.
  const sheetUsable =
    sheetFrom && sheetTo && sheetTo >= sheetFrom && daysBetween(sheetFrom, sheetTo) < 31;

  const { period, source } = resolvePeriod(caller, {
    from: sheetUsable ? sheetFrom : null,
    to: sheetUsable ? sheetTo : null,
  });

  function normalizeDays(raw: unknown): Record<string, ResolvedDay> {
    const out: Record<string, ResolvedDay> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [day, v] of Object.entries(raw as Record<string, unknown>)) {
      const printedDay = Number(day);
      if (!Number.isInteger(printedDay) || printedDay < 1 || printedDay > 31) continue;
      const dv = (v ?? {}) as Record<string, unknown>;
      const timeIn = str(dv["timeIn"]);
      const timeOut = str(dv["timeOut"]);
      // Nothing in either box is a day not worked, not a row to report.
      if (timeIn == null && timeOut == null) continue;
      // A row whose day number falls outside the period is dropped rather than
      // forced into it — on a 25th-to-24th sheet that is how a stray "30"
      // would otherwise land on the wrong month.
      const hit = resolvePrintedDay(printedDay, period);
      if (!hit) continue;
      out[String(hit.offset)] = {
        ...hoursForDay(timeIn, timeOut, hit.date),
        confidence: normalizeConfidence(dv["confidence"]),
        date: isoDate(hit.date),
        printedDay,
        ambiguous: hit.ambiguous,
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
  return {
    periodFrom: isoDate(period.from),
    periodTo: isoDate(period.to),
    periodSource: source,
    sheetMonth,
    sheetYear,
    sheetPeriodFrom: sheetFrom ? isoDate(sheetFrom) : null,
    sheetPeriodTo: sheetTo ? isoDate(sheetTo) : null,
    workers: workers.slice(0, MAX_WORKERS),
  };
}

router.post("/timesheets/ocr", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    const body = req.body as Record<string, unknown>;
    const asInt = (v: unknown) => {
      const n = Number(v);
      return Number.isInteger(n) ? n : 0;
    };
    const month = asInt(body["month"]);
    const year = asInt(body["year"]);
    const caller = {
      month: month >= 1 && month <= 12 ? month : 0,
      year: year >= 1900 && year <= 2999 ? year : 0,
      dateFrom: parseIsoDate(body["dateFrom"]),
      dateTo: parseIsoDate(body["dateTo"]),
    };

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
    return res.json({
      success: true,
      data: normalizeOcr(parsed, caller),
      // The rules that produced the hours, so the reviewer can see the basis
      // rather than infer it from the numbers.
      rules: {
        lunchBreakHours: LUNCH_BREAK_HOURS,
        granularity: HOUR_GRANULARITY,
        normalHoursWeekday: NORMAL_HOURS_WEEKDAY,
        normalHoursSaturday: NORMAL_HOURS_SATURDAY,
        publicHolidaysConfigured: LABUAN_PUBLIC_HOLIDAYS.length,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

/**
 * `POST /api/timesheets/hours` — recompute one worker's days from clock times.
 *
 * The reviewer can correct a time the OCR misread, and the hours have to move
 * with it. This exists so that correction runs the *same* rules the upload ran
 * rather than a second copy of them in the browser: Saturday's six-hour cap
 * and the public-holiday list have exactly one implementation, and a change to
 * either reaches both paths at once.
 *
 * Pure arithmetic — nothing is read or written, and no model is called.
 */
router.post("/timesheets/hours", (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const month = Number(body["month"]);
  const year = Number(body["year"]);
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    res.status(400).json({ error: "Invalid month" });
    return;
  }
  if (!Number.isInteger(year) || year < 1900 || year > 2999) {
    res.status(400).json({ error: "Invalid year" });
    return;
  }
  // Keyed by offset in the period, exactly as the OCR route returns them, so
  // a correction lands on the day it came from however the sheet is dated.
  const from = parseIsoDate(body["dateFrom"]);
  const to = parseIsoDate(body["dateTo"]);
  const period: Period =
    from && to && to >= from ? { from, to } : monthPeriod(month, year);

  const days = (body["days"] ?? {}) as Record<string, unknown>;
  const out: Record<string, DayHours & { date: string }> = {};
  for (const [offset, v] of Object.entries(days)) {
    const n = Number(offset);
    if (!Number.isInteger(n) || n < 1 || n > 31) continue;
    const date = new Date(
      period.from.getFullYear(),
      period.from.getMonth(),
      period.from.getDate() + (n - 1),
    );
    if (date > period.to) continue;
    const dv = (v ?? {}) as Record<string, unknown>;
    out[String(n)] = {
      ...hoursForDay(dv["timeIn"], dv["timeOut"], date),
      date: isoDate(date),
    };
  }
  res.json({ days: out });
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
    // Explicit order, always. Without one Postgres hands back heap order,
    // which is roughly insertion order until a row is updated — an edited
    // worker's new tuple goes to the end of the heap, so saving a change
    // to row 2 moved that worker to the bottom of the sheet on the next
    // load. Slot order first, then id for anything saved before slots
    // existed.
    const entries = await db
      .select()
      .from(timesheetEntries)
      .where(eq(timesheetEntries.mcsSheetId, sheetId))
      .orderBy(
        sql`${timesheetEntries.rowIndex} ASC NULLS LAST`,
        timesheetEntries.id,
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
      rowIndex: toIntOrNull(body["rowIndex"]),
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
      rowIndex: toIntOrNull(body["rowIndex"]),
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

/* ── MCS cost estimate ──────────────────────────────────────────────────
 *
 * The cost calculator prices a Daily Manpower sheet from an hourly rate
 * instead of the Schedule of Rates. It is a working figure until someone
 * accepts it; accepting rebuilds the invoice line items from it and locks it,
 * and changing it after that needs a revision with a reason.
 *
 * The lock is enforced here, not only in the editor. A disabled button stops
 * an honest mistake; it does not stop a second tab or a stale page, and this
 * decides what a client is billed.
 */

const round2 = (n: number): number => parseFloat(n.toFixed(2));

function parseCostLines(raw: unknown): McsCostLine[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
  };
  return raw
    .filter((l): l is Record<string, unknown> => !!l && typeof l === "object")
    .map((l) => {
      const hourlyRate = num(l["hourlyRate"]);
      const hoursPerDay = num(l["hoursPerDay"]);
      const otMultiplier = num(l["otMultiplier"]);
      const sunPhMultiplier = num(l["sunPhMultiplier"]);
      const workingDays = num(l["workingDays"]);
      const normalHours = num(l["normalHours"]);
      const otHours = num(l["otHours"]);
      const sunPhHours = num(l["sunPhHours"]);
      // Recomputed from the inputs rather than trusted from the browser. The
      // client shows a total; what gets stored — and invoiced — is the total
      // those inputs actually produce.
      const total = round2(
        workingDays * hoursPerDay * hourlyRate +
          normalHours * hourlyRate +
          otHours * hourlyRate * otMultiplier +
          sunPhHours * hourlyRate * sunPhMultiplier,
      );
      return {
        workerName: String(l["workerName"] ?? "").trim(),
        position: l["position"] == null ? null : String(l["position"]),
        hourlyRate,
        hoursPerDay,
        otMultiplier,
        sunPhMultiplier,
        workingDays,
        normalHours,
        otHours,
        sunPhHours,
        total,
      };
    })
    .filter((l) => l.workerName !== "");
}

function estimateFrom(lines: McsCostLine[]): McsCostEstimate {
  return {
    lines,
    total: round2(lines.reduce((sum, l) => sum + l.total, 0)),
    savedAt: new Date().toISOString(),
  };
}

/**
 * Push the SRF's accepted cost onto the contract's Stage 5 Cost field.
 *
 * The cost does NOT touch the invoice. What the work costs us and what the
 * client is billed are different numbers with different sources: the invoice
 * line items come from the Manpower Control Sheet's Final Claim when the MCS
 * is approved, priced from the Schedule of Rates. This is the internal cost
 * that sits beside it in Stage 5 and drives Profit and Margin.
 *
 * Summed across every accepted sheet on the SRF rather than taken from the
 * one just accepted — an SRF spanning two periods has two sheets, and its
 * cost is both of them.
 *
 * When no sheet is accepted any more (the last one was reopened for revision)
 * the contract's cost is left exactly as it was rather than zeroed. Reopening
 * a figure for revision is not a statement that the work was free, and
 * blanking a real cost would be a data loss the person did not ask for.
 */
async function syncContractCostFromSheets(contractId: number): Promise<void> {
  const sheets = await db
    .select({
      costEstimate: mcsSheets.costEstimate,
      costAcceptedAt: mcsSheets.costAcceptedAt,
    })
    .from(mcsSheets)
    .where(eq(mcsSheets.contractId, contractId));

  const accepted = sheets.filter((s) => s.costAcceptedAt != null);
  if (accepted.length === 0) return;

  const total = round2(
    accepted.reduce((sum, s) => sum + (s.costEstimate?.total ?? 0), 0),
  );
  await db
    .update(contractsTable)
    .set({ cost: total.toFixed(2) })
    .where(eq(contractsTable.id, contractId));
}

async function loadSheet(sheetId: number) {
  const [sheet] = await db
    .select()
    .from(mcsSheets)
    .where(eq(mcsSheets.id, sheetId));
  return sheet ?? null;
}

/** Save the working estimate. Refused once it has been accepted. */
router.put("/mcs/:sheetId/cost", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const sheet = await loadSheet(sheetId);
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (sheet.costAcceptedAt) {
      return res.status(423).json({
        error: `The cost is accepted and locked at R${sheet.costRevision}. Click Revise Cost to change it.`,
        locked: true,
      });
    }
    const lines = parseCostLines((req.body as Record<string, unknown>)["lines"]);
    const estimate = lines.length === 0 ? null : estimateFrom(lines);
    const [updated] = await db
      .update(mcsSheets)
      .set({ costEstimate: estimate })
      .where(eq(mcsSheets.id, sheetId))
      .returning();
    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

/**
 * Accept the estimate: lock it, and push the total onto the SRF's Stage 5
 * Cost.
 *
 * It does not touch the invoice. The invoice takes its line items from the
 * Final Claim when the MCS is approved, priced from the Schedule of Rates;
 * this is the internal cost that sits opposite it.
 */
router.post("/mcs/:sheetId/cost/accept", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const user = req.user!;
    const sheet = await loadSheet(sheetId);
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (!sheet.contractId)
      return res.status(400).json({ error: "This sheet has no SRF" });
    if (sheet.costAcceptedAt) {
      return res.status(423).json({
        error: `The cost is already accepted at R${sheet.costRevision}. Click Revise Cost to change it.`,
        locked: true,
      });
    }

    // The estimate sent with the acceptance wins over anything saved earlier —
    // accepting is a deliberate act on the figures on screen. Falls back to
    // the stored one so an accept from a stale tab still accepts something.
    const posted = parseCostLines((req.body as Record<string, unknown>)["lines"]);
    const lines = posted.length > 0 ? posted : (sheet.costEstimate?.lines ?? []);
    if (lines.length === 0)
      return res
        .status(400)
        .json({ error: "There is no cost to accept — use the calculator first" });

    const estimate = estimateFrom(lines);

    const [updated] = await db
      .update(mcsSheets)
      .set({
        costEstimate: estimate,
        costAcceptedAt: new Date(),
        costAcceptedByUserId: user.id,
        costAcceptedByName: `${user.firstName} ${user.lastName}`.trim(),
      })
      .where(eq(mcsSheets.id, sheetId))
      .returning();

    // After the write, so the sum includes the sheet just accepted.
    await syncContractCostFromSheets(sheet.contractId);

    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

/**
 * Reopen an accepted cost, keeping what it said.
 *
 * The archive is written before anything changes, so the history holds the
 * accepted figures rather than the reopened ones. A reason is required: a
 * revision with no reason explains nothing to whoever reads it later.
 */
router.post("/mcs/:sheetId/cost/revise", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    const user = req.user!;
    const reason = String(
      (req.body as Record<string, unknown>)["reason"] ?? "",
    ).trim();
    if (reason.length < 3)
      return res
        .status(400)
        .json({ error: "Give a reason for the revision (at least 3 characters)" });

    const sheet = await loadSheet(sheetId);
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (!sheet.costAcceptedAt)
      return res
        .status(400)
        .json({ error: "This cost is not accepted, so there is nothing to revise" });

    const archived: McsCostRevision = {
      revision: sheet.costRevision,
      reason: reason.slice(0, 2000),
      revisedByUserId: user.id,
      revisedByName: `${user.firstName} ${user.lastName}`.trim() || null,
      revisedAt: new Date().toISOString(),
      total: sheet.costEstimate?.total ?? 0,
      lines: sheet.costEstimate?.lines ?? [],
    };

    const [updated] = await db
      .update(mcsSheets)
      .set({
        costAcceptedAt: null,
        costAcceptedByUserId: null,
        costAcceptedByName: null,
        costRevision: sheet.costRevision + 1,
        costRevisionHistory: [...(sheet.costRevisionHistory ?? []), archived],
      })
      .where(eq(mcsSheets.id, sheetId))
      .returning();

    // Drops this sheet's share of the SRF's cost while it is being revised.
    // If it was the only accepted sheet the contract keeps the figure it has
    // — see syncContractCostFromSheets on why reopening does not zero it.
    if (sheet.contractId) await syncContractCostFromSheets(sheet.contractId);

    return res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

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

    // The accepted cost does not conflict with this. The Final Claim prices
    // the client's invoice from the Schedule of Rates; the cost estimate is
    // what the work costs us, and lands on the contract's Cost field instead.
    // The two sit opposite each other in Stage 5 and are meant to differ.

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
