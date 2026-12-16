import { mcsPlottedDates } from "../lib/mcsCompletionDate";
import { mcsOvertimeByMonth } from "../lib/mcsOvertime";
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
  manpowerTable,
  hrPayrollSummaryLinesTable,
  directSorItemsTable,
  directSorLinesTable,
  type McsCostLine,
  type McsCostEstimate,
  type McsCostRevision,
  type McsPayrollCostSource,
  type McsManualCostSource,
  type HrPayrollAdjustment,
} from "@workspace/db/schema";
import { eq, and, or, inArray, isNull, sql } from "drizzle-orm";
import { nameKey, namesOverlap } from "../lib/workerNames";
import { canAdministerContracts } from "../middlewares/auth";
import OpenAI from "openai";
import { mergeStripRows, type StripRead } from "../lib/ocrStripMerge";
import {
  hoursForDay,
  LUNCH_BREAK_HOURS,
  NORMAL_HOURS_WEEKDAY,
  NORMAL_HOURS_SATURDAY,
  LABUAN_PUBLIC_HOLIDAYS,
  LABUAN_HOLIDAY_NAMES,
  HOUR_GRANULARITY,
  OT_START_AFTER_HOURS,
  flagTimesWithoutHours,
  dayOfMonthFromKey,
  type DayExtras,
  type SrfKind,
  isoDate,
  parseIsoDate,
  daysBetween,
  monthPeriod,
  resolvePrintedDay,
  type DayHours,
  type Period,
} from "../lib/timesheetHours";

import {
  assertMcsEditable,
  assertSheetEditable,
  handleMcsLocked,
  usesMcsStage,
  sorTypeOf,
  MCS_FINALISED,
  McsLockedError,
} from "../lib/mcsStage";
import { claimOverridesSchema, parseClaim, combineClaims, claimTotal } from "@workspace/db/mcs-claims";
import { buildSamurClaim, samurDaysFromEntry } from "@workspace/db/samur-claims";
const router = Router();

class SamurClaimError extends Error {}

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
        "1": { "timeIn": "08:00", "timeOut": "17:00", "normal": 8, "ot": null, "sunPh": null, "otCrossedOut": false, "confidence": "high"|"medium"|"low" },
        "2": { "timeIn": "08:30", "timeOut": "19:15", "normal": 8, "ot": 2, "sunPh": null, "otCrossedOut": false, "confidence": "medium" }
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
4. Only include a day if at least one of timeIn or timeOut has something in it,
   or a figure is written in one of its hour columns.
5. If a time is written but you genuinely cannot make it out, return the string
   as best you can rather than null, and rate the row "low" — a reviewer can fix
   a wrong time, but cannot see one you dropped.
6. Do not correct what looks odd. A time out earlier than the time in is a night
   shift, not an error to fix — report both as written.

WRITTEN HOUR COLUMNS — a cross check only:
- "normal", "ot", "sunPh": the numbers written in that row's Normal Hours,
  OT Hours and Sun/PH OT columns, exactly as written. Blank or a dash is null.
  These are NOT used to calculate anything; they only flag a row where the
  paper and the clock times disagree, so copy them faithfully.
- "otCrossedOut": true if the OT figure on that row is crossed out, struck
  through, marked with an X, or annotated as not claimed (for example
  "x mau claim", "tak claim", "no claim"). Otherwise false.

CONFIDENCE — rate every day you include as "high", "medium" or "low", honestly.
A human reviewer uses this to decide which rows to check, so do not default to
"high".
- "high": both times are clearly legible, no inference involved.
- "medium": mostly legible, but something was smudged or slightly ambiguous
  (a digit that could be a 1 or a 7, an unclear minute).
- "low": messy handwriting, faint ink, an overwritten correction, or you had to
  make a real guess at a digit.`;

/**
 * The prompt for one close-up strip, read on its own.
 *
 * The vision model sees every image at a short side of about 768 px, so a
 * whole A4 page leaves each handwritten day row about 20 px tall. Read whole,
 * the model kept the digits but lost its place: on Azman's November sheet it
 * skipped the blank 22 Nov row and slid every later row up a day. Each strip
 * is therefore read separately, at full size, and must return every row it
 * shows in order, blank rows included, each labelled with its printed date,
 * so a lost row shows up as a gap in the labels (`lib/ocrStripMerge.ts`).
 */
const OCR_STRIP_PROMPT = `This image is one horizontal strip cut from a Lenog timesheet (handwritten
or printed). It shows some of the day rows of ONE worker's sheet.

Return ONLY valid JSON, no markdown:
{
  "rows": [
    { "label": "13-Nov", "timeIn": "07:30", "timeOut": "20:40", "normal": 8, "ot": 4, "sunPh": null, "otCrossedOut": false, "confidence": "high" },
    { "label": "14-Nov", "timeIn": null, "timeOut": null, "normal": null, "ot": null, "sunPh": null, "otCrossedOut": false, "confidence": "high" }
  ]
}

RULES:
- List EVERY day row whose Date cell is fully visible in this strip, from top
  to bottom, in order. INCLUDE BLANK ROWS with null values. Never skip a row.
- "label": copy the text of that row's own Date cell exactly ("13-Nov", "13").
- Read each row straight across, on the same printed line as its label.
  Never take a value from the row above or below.
- A row cut off at the top or bottom edge of the strip: leave it out; it is
  whole in the next strip.
- Ignore header rows, totals and signature blocks.
- timeIn / timeOut: as written ("730", "19:27", "8.00am" are all fine). Blank,
  dash, OFF, MC, AL or PH: null.
- normal / ot / sunPh: the numbers written in the Normal Hours, OT Hours and
  Sun/PH OT columns of that row, exactly as written. Blank is null.
- otCrossedOut: true if the OT figure of that row is crossed out, struck
  through, marked X, or annotated as not claimed ("x mau claim", "tak claim").
- confidence: "high", "medium" or "low", honestly, for that row.`;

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

/** A written hour figure, or null for a blank, a dash or anything not a number. */
const hoursOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= 24 ? n : null;
};

/** Monthly or daily, from what the editor sends; anything unclear is daily. */
const kindOf = (v: unknown): SrfKind => (v === "monthly" ? "monthly" : "daily");

/** The cross check figures and crossed out mark for one day, from any body. */
//
// The model reports the written columns as `normal`/`ot`/`sunPh`; a draft sent
// back for a re-plot carries them as `writtenNormal`/... because its own
// `normal`/`ot`/`sunPh` are the computed hours, which must never be mistaken
// for what the paper says.
function extrasOf(
  dv: Record<string, unknown>,
  kind: SrfKind,
  from: "sheet" | "draft",
): Required<DayExtras> {
  const key = (k: "normal" | "ot" | "sunPh") =>
    from === "sheet" ? k : `written${k[0]!.toUpperCase()}${k.slice(1)}`;
  return {
    kind,
    otCrossedOut: dv["otCrossedOut"] === true,
    writtenNormal: hoursOrNull(dv[key("normal")]),
    writtenOt: hoursOrNull(dv[key("ot")]),
    writtenSunPh: hoursOrNull(dv[key("sunPh")]),
  };
}

/** A day after the payroll rules have been applied, plus where it belongs. */
type ResolvedDay = DayHours & {
  /** What the sheet's own columns say, kept so a re-plot can cross check again. */
  writtenNormal: number | null;
  writtenOt: number | null;
  writtenSunPh: number | null;
  otCrossedOut: boolean;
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
  kind: SrfKind = "daily",
): {
  periodFrom: string;
  periodTo: string;
  periodSource: "editor" | "sheet" | "month";
  sheetMonth: number;
  sheetYear: number;
  sheetPeriodFrom: string | null;
  sheetPeriodTo: string | null;
  workers: OcrWorker[];
  unplacedDays: string[];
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

  // Row keys the model sent that could not be placed, so a sheet that comes
  // back with no days says why instead of looking blank.
  const unplaced: string[] = [];

  function normalizeDays(raw: unknown): Record<string, ResolvedDay> {
    const out: Record<string, ResolvedDay> = {};
    if (!raw || typeof raw !== "object") return out;
    // Days normally arrive as an object keyed by day; an array of rows that
    // each carry their own day or date is accepted too.
    const entries: [string, unknown][] = Array.isArray(raw)
      ? (raw as Record<string, unknown>[]).map((r) => [
          String(r?.["day"] ?? r?.["date"] ?? ""),
          r,
        ])
      : Object.entries(raw as Record<string, unknown>);
    for (const [day, v] of entries) {
      const printedDay = dayOfMonthFromKey(day);
      if (printedDay == null) {
        unplaced.push(day);
        continue;
      }
      const dv = (v ?? {}) as Record<string, unknown>;
      const timeIn = str(dv["timeIn"]);
      const timeOut = str(dv["timeOut"]);
      const extras = extrasOf(dv, kind, "sheet");
      // Nothing in either box is a day not worked, not a row to report. A row
      // with hours written but no times is kept, so the reviewer sees it.
      const anyWritten =
        !!extras.writtenNormal || !!extras.writtenOt || !!extras.writtenSunPh;
      const carried = Array.isArray(dv["_flags"])
        ? (dv["_flags"] as unknown[]).map(String)
        : [];
      if (timeIn == null && timeOut == null && !anyWritten && carried.length === 0)
        continue;
      // A row whose day number falls outside the period is dropped rather than
      // forced into it — on a 25th-to-24th sheet that is how a stray "30"
      // would otherwise land on the wrong month.
      const hit = resolvePrintedDay(printedDay, period);
      if (!hit) {
        unplaced.push(day);
        continue;
      }
      const hours = hoursForDay(timeIn, timeOut, hit.date, undefined, extras);
      hours.flags.push(...carried);
      if (timeIn == null && timeOut == null && anyWritten)
        hours.flags.push(
          "Hours are written but Time In and Time Out are blank. Enter the times by hand.",
        );
      out[String(hit.offset)] = {
        ...hours,
        writtenNormal: extras.writtenNormal,
        writtenOt: extras.writtenOt,
        writtenSunPh: extras.writtenSunPh,
        otCrossedOut: extras.otCrossedOut,
        confidence: normalizeConfidence(dv["confidence"]),
        date: isoDate(hit.date),
        printedDay,
        ambiguous: hit.ambiguous,
      };
    }
    flagTimesWithoutHours(Object.values(out));
    return out;
  }

  let workers: OcrWorker[] = [];
  if (Array.isArray(parsed["workers"])) {
    workers = (parsed["workers"] as Record<string, unknown>[]).map((w) => ({
      workerName: String(w["workerName"] ?? ""),
      position: String(w["position"] ?? ""),
      days: normalizeDays(w["days"] ?? w["rows"]),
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
    unplacedDays: unplaced.slice(0, 20),
  };
}

/** Close-up strips the editor may send with a page. More is never useful. */
const MAX_OCR_STRIPS = 6;

router.post(
  "/timesheets/ocr",
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "strips", maxCount: MAX_OCR_STRIPS },
  ]),
  async (req, res) => {
  try {
    const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const page = files["image"]?.[0];
    if (!page) {
      return res.status(400).json({ error: "No image file provided" });
    }
    const strips = files["strips"] ?? [];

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
    // Monthly or daily decides Saturday; the editor sends it from contracts.type.
    const kind = kindOf(body["kind"]);

    const openai = getOpenAI();
    const asImage = (f: Express.Multer.File) => ({
      type: "image_url" as const,
      image_url: {
        url: `data:${f.mimetype || "image/jpeg"};base64,${f.buffer.toString("base64")}`,
        detail: "high" as const,
      },
    });
    // The whole page first, for the header and the layout; then each strip,
    // labelled, at a size where a day row is several times taller.
    const model = process.env["OCR_MODEL"] || "gpt-4o";
    const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
      { type: "text", text: OCR_PROMPT },
      asImage(page),
    ];
    // Each strip is read on its own, alongside the whole page, at the same
    // time. A strip that fails is skipped; the whole-page read still stands.
    const stripReads = Promise.allSettled(
      strips.map(async (f): Promise<StripRead> => {
        const r = await openai.chat.completions.create({
          model,
          max_tokens: 4000,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "user",
              content: [{ type: "text", text: OCR_STRIP_PROMPT }, asImage(f)],
            },
          ],
        });
        const m = (r.choices[0]?.message?.content ?? "").match(/\{[\s\S]*\}/);
        return m ? (JSON.parse(m[0]) as StripRead) : { rows: [] };
      }),
    );

    const response = await openai.chat.completions.create({
      // OCR_MODEL lets a stronger vision model be tried without a code change.
      model,
      max_tokens: 16000,
      // A transcription, not a creative task: the same sheet should read the
      // same way twice.
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    });

    const raw = response.choices[0]?.message?.content ?? "";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return res
        .status(422)
        .json({ error: "Could not parse OCR response", raw });
    }

    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

    // Strips are cut from one page, so they can only be merged when the page
    // holds one worker; a multi-worker page keeps its whole-page read.
    const settled = await stripReads;
    const okStrips = settled
      .filter((r): r is PromiseFulfilledResult<StripRead> => r.status === "fulfilled")
      .map((r) => r.value);
    const workersRaw = Array.isArray(parsed["workers"])
      ? (parsed["workers"] as Record<string, unknown>[])
      : null;
    let stripNote: string | null = null;
    if (okStrips.length && workersRaw?.length === 1) {
      const w = workersRaw[0]!;
      const merged = mergeStripRows(
        (w["days"] ?? w["rows"]) as Record<string, unknown> | null,
        okStrips,
      );
      w["days"] = merged.days;
      delete w["rows"];
      stripNote = `${okStrips.length} of ${strips.length} close-up strips read, ${merged.stripDays} days placed from them`;
    } else if (strips.length) {
      stripNote =
        okStrips.length === 0
          ? "close-up strips could not be read; whole-page reading used"
          : "more than one worker on the page; whole-page reading used";
    }

    return res.json({
      stripNote,
      success: true,
      data: normalizeOcr(parsed, caller, kind),
      // The rules that produced the hours, so the reviewer can see the basis
      // rather than infer it from the numbers.
      rules: {
        kind,
        lunchBreakHours: LUNCH_BREAK_HOURS,
        lunchOnlyWhenCovering: "12:00-13:00",
        granularity: HOUR_GRANULARITY,
        normalHoursWeekday: NORMAL_HOURS_WEEKDAY,
        normalHoursSaturday: NORMAL_HOURS_SATURDAY,
        otStartAfterHours: OT_START_AFTER_HOURS,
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

  const kind = kindOf(body["kind"]);
  const days = (body["days"] ?? {}) as Record<string, unknown>;
  const out: Record<
    string,
    DayHours & {
      date: string;
      writtenNormal: number | null;
      writtenOt: number | null;
      writtenSunPh: number | null;
      otCrossedOut: boolean;
    }
  > = {};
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
    const extras = extrasOf(dv, kind, "draft");
    out[String(n)] = {
      ...hoursForDay(dv["timeIn"], dv["timeOut"], date, undefined, extras),
      ...{
        writtenNormal: extras.writtenNormal,
        writtenOt: extras.writtenOt,
        writtenSunPh: extras.writtenSunPh,
        otCrossedOut: extras.otCrossedOut,
      },
      date: isoDate(date),
    };
  }
  flagTimesWithoutHours(Object.values(out));
  res.json({ days: out });
});

/**
 * `GET /api/timesheets/holidays` — the Labuan public holidays the hours are
 * plotted against, so the review table can name a holiday on a day nobody
 * worked as well as on one they did. Read only.
 */
router.get("/timesheets/holidays", (_req, res) => {
  res.json({ holidays: LABUAN_HOLIDAY_NAMES });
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
        isPublicHoliday: e.isPublicHoliday,
      })),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Derived from the saved grid rather than submission dates or the range's
// unused trailing columns. CWC reads the same date for preview and printing.
router.get("/mcs/completion-date", async (req, res) => {
  const contractId = Number(req.query.contractId);
  if (!Number.isInteger(contractId) || contractId <= 0)
    return res.status(400).json({ error: "A valid contractId is required." });
  const sheets = await db.select({
    id: mcsSheets.id, month: mcsSheets.month, year: mcsSheets.year,
    dateFrom: mcsSheets.dateFrom, dateTo: mcsSheets.dateTo,
  }).from(mcsSheets).where(eq(mcsSheets.contractId, contractId));
  if (sheets.length === 0) return res.json({ date: null, startDate: null });
  const entries = await db.select().from(timesheetEntries)
    .where(inArray(timesheetEntries.mcsSheetId, sheets.map((sheet) => sheet.id)));
  return res.json(mcsPlottedDates(sheets, entries));
});

router.get("/contracts/:id/overtime-hours", async (req, res) => {
  const parentId = Number(req.params.id);
  if (!Number.isSafeInteger(parentId) || parentId <= 0)
    return res.status(400).json({ error: "A valid contract ID is required." });

  const rows = await db
    .select({
      srfId: contractsTable.id,
      sheet: {
        id: mcsSheets.id,
        month: mcsSheets.month,
        year: mcsSheets.year,
        dateFrom: mcsSheets.dateFrom,
        dateTo: mcsSheets.dateTo,
      },
      entry: timesheetEntries,
    })
    .from(contractsTable)
    .innerJoin(mcsSheets, eq(mcsSheets.contractId, contractsTable.id))
    .innerJoin(timesheetEntries, eq(timesheetEntries.mcsSheetId, mcsSheets.id))
    .where(eq(contractsTable.parentContractId, parentId));
  return res.json(mcsOvertimeByMonth(rows));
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
    await assertMcsEditable(Number((req.body as { contractId?: number })?.contractId) || null);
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
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.patch("/mcs/:sheetId", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
    const sheetId = Number(req.params["sheetId"]);
    const body = req.body as Record<string, unknown>;
    const updates: Record<string, unknown> = {};
    if (body["dateFrom"] !== undefined)
      updates.dateFrom = body["dateFrom"] ? String(body["dateFrom"]) : null;
    if (body["dateTo"] !== undefined)
      updates.dateTo = body["dateTo"] ? String(body["dateTo"]) : null;
    if (body["title"] !== undefined)
      updates.title = body["title"] ? String(body["title"]) : null;
    if (body["claimOverrides"] !== undefined) {
      const overrides = claimOverridesSchema.safeParse(body["claimOverrides"]);
      if (!overrides.success) {
        return res.status(400).json({ error: "Claim quantities must be finite, non-negative numbers." });
      }
      updates.claimOverrides = overrides.data;
    }
    const [updated] = await db
      .update(mcsSheets)
      .set(updates)
      .where(eq(mcsSheets.id, sheetId))
      .returning();
    return res.json(updated);
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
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
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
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
      ...buildSamurDayValues(body),
      ...buildDayFields(body),
    };

    const [created] = await db
      .insert(timesheetEntries)
      .values(entry)
      .returning();
    await recomputeMcsHasOt(sheetId);
    return res.status(201).json(created);
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.put("/mcs/:sheetId/entries/:entryId", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
    const entryId = Number(req.params["entryId"]);
    const body = req.body as Record<string, unknown>;

    const update = {
      workerName: String(body["workerName"] ?? ""),
      position: body["position"] ? String(body["position"]) : null,
      sorItemId: toIntOrNull(body["sorItemId"]),
      rowIndex: toIntOrNull(body["rowIndex"]),
      ...buildSamurDayValues(body),
      ...buildDayFields(body),
    };

    const [updated] = await db
      .update(timesheetEntries)
      .set(update)
      .where(and(eq(timesheetEntries.id, entryId), eq(timesheetEntries.mcsSheetId, Number(req.params["sheetId"]))))
      .returning();
    if (!updated) return res.status(404).json({ error: "Entry not found on this sheet" });

    await recomputeMcsHasOt(Number(req.params["sheetId"]));
    return res.json(updated);
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// DELETE a whole sheet + all its entries (user-initiated clear/discard)
router.delete("/mcs/:sheetId", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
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
      const remaining = await db.select({ snapshot: mcsSheets.claimSnapshot })
        .from(mcsSheets).where(eq(mcsSheets.contractId, contractId));
      const combined = combineClaims(remaining.map((period) => period.snapshot));
      await db
        .update(contractsTable)
        .set({
          mcsClaimValue: combined.lines.length ? combined.value.toFixed(2) : null,
          jobCompletionLines: combined.lines,
          mcsDocStatus: null, mcsApproved: false, cwcApproval: null,
          ...(remaining.length === 0 ? { mcsHasOt: false } : {}),
        })
        .where(eq(contractsTable.id, contractId));
      await recomputeMcsHasOt(sheetId, contractId);
      await syncContractCostFromSheets(contractId);
    }
    return res.json({ success: true });
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Sign the sheet as "Prepared By". The signer is always the session user —
// there is no userId in the body — so this can only ever apply your own
// signature, and the audit trail it writes is trustworthy.
router.post("/mcs/:sheetId/sign", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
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
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Remove the "Prepared By" signature. Restricted to whoever signed it and to
// super admins — nobody else gets to strip someone's signature off a
// document, but the signer must be able to undo an accidental press.
router.delete("/mcs/:sheetId/sign", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
    const sheetId = Number(req.params["sheetId"]);
    const user = req.user!;

    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (!sheet.preparedByUserId) return res.json(sheet);

    if (sheet.preparedByUserId !== user.id && !canAdministerContracts(user)) {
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
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

router.delete("/mcs/:sheetId/entries/:entryId", async (req, res) => {
  try {
    // Approved Fixed and Direct SoR MCS records are locked.
    await assertSheetEditable(Number(req.params["sheetId"]));
    const entryId = Number(req.params["entryId"]);
    const deleted = await db.delete(timesheetEntries)
      .where(and(eq(timesheetEntries.id, entryId), eq(timesheetEntries.mcsSheetId, Number(req.params["sheetId"]))))
      .returning({ id: timesheetEntries.id });
    if (!deleted.length) return res.status(404).json({ error: "Entry not found on this sheet" });
    await recomputeMcsHasOt(Number(req.params["sheetId"]));
    return res.json({ success: true });
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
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

/* ── MCS cost estimate ──────────────────────────────────────────────────
 *
 * What a sheet costs us, from somewhere other than the Schedule of Rates.
 * Two sources, one per SRF type: a Daily Manpower sheet is priced from an
 * hourly rate against the hours on the sheet, and a Monthly Manpower sheet
 * imports the worker's month from the HR Payroll Summary — a month of salary,
 * statutory contributions and adjustments is not a figure an hourly rate can
 * reconstruct. Either way it is a working figure until someone accepts it;
 * accepting locks it and pushes the total onto the SRF's Stage 5 Cost, and
 * changing it after that needs a revision with a reason.
 *
 * The lock is enforced here, not only in the editor. A disabled button stops
 * an honest mistake; it does not stop a second tab or a stale page, and this
 * decides what a client is billed.
 */

const round2 = (n: number): number => parseFloat(n.toFixed(2));

/** A stored `numeric` column as a number. Blank and junk are 0. */
const payNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Adjustment amounts are magnitudes — the list carries the sign. Same rule as
 * `adjustments`/`sum` in `routes/hrPayrollSummary.ts`, where it is written out
 * in full; repeated rather than shared because reaching across into the HR
 * router for it would make this route depend on that module's gate.
 */
const sumAdjustments = (list: HrPayrollAdjustment[] | null | undefined) =>
  (list ?? []).reduce((t, a) => t + Math.abs(payNum(a.amount)), 0);

/**
 * What one payroll month costs the company.
 *
 * Gross plus the employer's contributions, and nothing else. The employee's
 * own EPF, SOCSO, EIS and PCB come *out* of the worker's gross rather than
 * being spent on top of it, so including them would count the same ringgit
 * twice. Mirrors `totalsFor`'s `total` in `routes/hrPayrollSummary.ts`, which
 * is the figure the Payroll Summary calls Total Cost.
 */
function payrollCostOf(line: {
  basicSalary: string | number;
  otNormal: string | number;
  otSunPh: string | number;
  emplyrEpf: string | number;
  emplyrSocso: string | number;
  emplyrEis: string | number;
  hrdf: string | number;
  additions: HrPayrollAdjustment[] | null;
  deductions: HrPayrollAdjustment[] | null;
}): { gross: number; employerContributions: number; total: number } {
  const gross =
    payNum(line.basicSalary) +
    payNum(line.otNormal) +
    payNum(line.otSunPh) +
    sumAdjustments(line.additions) -
    sumAdjustments(line.deductions);
  const employerContributions =
    payNum(line.emplyrEpf) +
    payNum(line.emplyrSocso) +
    payNum(line.emplyrEis) +
    payNum(line.hrdf);
  return {
    gross: round2(gross),
    employerContributions: round2(employerContributions),
    total: round2(gross + employerContributions),
  };
}

/**
 * The cost lines a browser posted, made trustworthy.
 *
 * No line's total is believed as sent. A rate line's is recomputed from its own
 * inputs; a payroll line's is re-read from the payroll row it names, because
 * the amount is the whole point of the line and the client is not the authority
 * on what HR keyed in; a manual line's is recomputed from the two figures typed
 * into it, which is all there is — nothing stands behind a hand-keyed cost to
 * re-read it from, and it is trusted the way an hourly rate is trusted.
 *
 * A payroll line naming a month with no payroll row is dropped rather than
 * stored at zero — a cost of RM 0.00 reads as "this worker was free", which is
 * a different claim from "nothing has been keyed in for them yet". A manual
 * line adding up to nothing is dropped for the same reason.
 *
 * A manual line is never written back to `hr_payroll_summary_lines`. It stays
 * on this sheet: the HR ledger is HR's, and a contract administrator putting a
 * figure on an SRF is not the same act as payroll being run.
 */
async function parseCostLines(raw: unknown): Promise<McsCostLine[]> {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
  };

  const objects = raw.filter(
    (l): l is Record<string, unknown> => !!l && typeof l === "object",
  );

  // Every payroll row the batch refers to, in one query rather than one per
  // line: a full sheet is six workers a page.
  const wanted = objects
    .filter((l) => l["source"] === "payroll")
    .map((l) => {
      const p = (l["payroll"] ?? {}) as Record<string, unknown>;
      return {
        manpowerId: Number(p["manpowerId"]),
        year: Number(p["year"]),
        month: Number(p["month"]),
      };
    })
    .filter(
      (p) =>
        Number.isInteger(p.manpowerId) &&
        Number.isInteger(p.year) &&
        Number.isInteger(p.month),
    );

  const payrollByKey = new Map<string, McsPayrollCostSource & { total: number }>();
  if (wanted.length > 0) {
    const rows = await db
      .select()
      .from(hrPayrollSummaryLinesTable)
      .where(
        inArray(
          hrPayrollSummaryLinesTable.manpowerId,
          [...new Set(wanted.map((p) => p.manpowerId))],
        ),
      );
    for (const r of rows) {
      const c = payrollCostOf(r);
      payrollByKey.set(`${r.manpowerId}:${r.periodYear}:${r.periodMonth}`, {
        manpowerId: r.manpowerId,
        year: r.periodYear,
        month: r.periodMonth,
        gross: c.gross,
        employerContributions: c.employerContributions,
        total: c.total,
      });
    }
  }

  return objects
    .map((l): McsCostLine | null => {
      const workerName = String(l["workerName"] ?? "").trim();
      const position = l["position"] == null ? null : String(l["position"]);

      if (l["source"] === "payroll") {
        const p = (l["payroll"] ?? {}) as Record<string, unknown>;
        const hit = payrollByKey.get(
          `${Number(p["manpowerId"])}:${Number(p["year"])}:${Number(p["month"])}`,
        );
        if (!hit) return null;
        const { total, ...source } = hit;
        return {
          workerName,
          position,
          source: "payroll",
          // A payroll line prices a month, not hours. The rate fields stay on
          // the type so one shape covers both sources; they are zero here, and
          // the editor reads `source` rather than guessing from them.
          hourlyRate: 0,
          hoursPerDay: 0,
          otMultiplier: 0,
          sunPhMultiplier: 0,
          workingDays: 0,
          normalHours: 0,
          otHours: 0,
          sunPhHours: 0,
          payroll: source,
          manual: null,
          total,
        };
      }

      if (l["source"] === "manual") {
        const m = (l["manual"] ?? {}) as Record<string, unknown>;
        const gross = num(m["gross"]);
        const employerContributions = num(m["employerContributions"]);
        const total = round2(gross + employerContributions);
        if (total <= 0) return null;
        const note = String(m["note"] ?? "").trim();
        const manual: McsManualCostSource = {
          year: Number(m["year"]) || 0,
          month: Number(m["month"]) || 0,
          gross,
          employerContributions,
          note: note === "" ? null : note.slice(0, 500),
        };
        return {
          workerName,
          position,
          source: "manual",
          hourlyRate: 0,
          hoursPerDay: 0,
          otMultiplier: 0,
          sunPhMultiplier: 0,
          workingDays: 0,
          normalHours: 0,
          otHours: 0,
          sunPhHours: 0,
          payroll: null,
          manual,
          total,
        };
      }

      return rateLineFrom(l, num, workerName, position);
    })
    .filter((l): l is McsCostLine => l !== null && l.workerName !== "");
}

/**
 * One rate-priced line. The total is recomputed from the inputs rather than
 * trusted from the browser: the client shows a total; what gets stored — and
 * invoiced — is the total those inputs actually produce.
 */
function rateLineFrom(
  l: Record<string, unknown>,
  num: (v: unknown) => number,
  workerName: string,
  position: string | null,
): McsCostLine {
  const hourlyRate = num(l["hourlyRate"]);
  const period = l["period"] === "ta" ? "ta" : "normal";
  const hoursPerDay = period === "ta" ? 11 : num(l["hoursPerDay"]);
  const otMultiplier = num(l["otMultiplier"]);
  const sunPhMultiplier = period === "ta" ? 2 : num(l["sunPhMultiplier"]);
  const workingDays = num(l["workingDays"]);
  const normalHours = num(l["normalHours"]);
  const otHours = num(l["otHours"]);
  const sunPhHours = num(l["sunPhHours"]);
  return {
    workerName,
    position,
    source: "rate",
    period,
    hourlyRate,
    hoursPerDay,
    otMultiplier,
    sunPhMultiplier,
    workingDays,
    normalHours,
    otHours,
    sunPhHours,
    payroll: null,
    manual: null,
    total: round2(
      workingDays * hoursPerDay * hourlyRate +
        normalHours * hourlyRate +
        otHours * hourlyRate * otMultiplier +
        sunPhHours * hourlyRate * sunPhMultiplier,
    ),
  };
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

/**
 * `POST /api/mcs/payroll-lookup` — which of these names HR has payroll for.
 *
 * Answers the whole sheet at once rather than a name at a time: the editor
 * needs to know, before anything is clicked, which rows carry a name the
 * system has never heard of — that is what it marks in red — and one request
 * per worker would be six per page.
 *
 * A name is resolved against the manpower roster the way every other module
 * resolves one, through `workerNames`: tokens, not strings, and never on a
 * single given name alone. Records under the SRF's own contract family win
 * over a namesake elsewhere, since that is who the sheet is about; a match
 * found nowhere at all is what makes a row red.
 *
 * Lives on the MCS router, not the HR one. The HR router is gated on the
 * `hr_administration` module, and the people keying an MCS are contract
 * administrators who mostly do not hold it — putting the lookup there would
 * have made the feature invisible to exactly the people asking for it. Only
 * the three figures a cost needs are returned, never the employee's own
 * deductions or their IC.
 */
router.post("/mcs/payroll-lookup", async (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const names = (Array.isArray(body["names"]) ? body["names"] : [])
      .map((n) => String(n ?? "").trim())
      .filter((n) => n !== "")
      .slice(0, 200);
    const contractId = Number(body["contractId"]);

    if (names.length === 0) return res.json({ workers: [] });

    // The roster to resolve against: everyone under this SRF and under its
    // parent, since Monthly Manpower is registered on the parent contract and
    // the SRF only names who it covers this month.
    const family: number[] = [];
    if (Number.isInteger(contractId) && contractId > 0) {
      const [srf] = await db
        .select({
          id: contractsTable.id,
          parentContractId: contractsTable.parentContractId,
        })
        .from(contractsTable)
        .where(eq(contractsTable.id, contractId));
      if (srf) {
        family.push(srf.id);
        if (srf.parentContractId != null) family.push(srf.parentContractId);
      }
    }

    // Names are compared on tokens, which no index can answer, so the
    // comparison happens in memory — which is exactly why the query behind it
    // is kept narrow.
    const rosterWhere = (contracts: number[] | null) =>
      db
        .select({
          id: manpowerTable.id,
          name: manpowerTable.name,
          position: manpowerTable.position,
          status: manpowerTable.status,
          contractId: manpowerTable.contractId,
        })
        .from(manpowerTable)
        .where(
          and(
            isNull(manpowerTable.discardedAt),
            contracts
              ? inArray(manpowerTable.contractId, contracts)
              : undefined,
          ),
        );
    type RosterRow = Awaited<ReturnType<typeof rosterWhere>>[number];

    const matches = (roster: RosterRow[], name: string): RosterRow[] => {
      const key = nameKey(name);
      return roster.filter(
        (m) => nameKey(m.name) === key || namesOverlap(m.name, name),
      );
    };

    // The contract's own people first: reading every manpower row ever
    // registered, to cost six workers, is not a query worth running when the
    // people on the sheet are almost always the people on the contract.
    const familyRoster = family.length ? await rosterWhere(family) : [];

    // Only if someone on the sheet is not one of the contract's own do we go
    // wider — a namesake elsewhere still counts as existing in the system,
    // which is the question the red marker actually asks.
    const unmatched = names.filter((n) => matches(familyRoster, n).length === 0);
    const wideRoster = unmatched.length ? await rosterWhere(null) : familyRoster;

    const resolved = names.map((name) => {
      const inFamily = matches(familyRoster, name);
      const hits = inFamily.length > 0 ? inFamily : matches(wideRoster, name);
      if (hits.length === 0) return { name, match: null, ambiguous: false };
      // Same contract family first, then someone still Active, then whoever
      // came first. A namesake on another contract is a last resort, not a
      // silent substitution.
      const ranked = [...hits].sort((a, b) => {
        const fam =
          Number(family.includes(b.contractId)) -
          Number(family.includes(a.contractId));
        if (fam !== 0) return fam;
        const act =
          Number(b.status === "Active") - Number(a.status === "Active");
        if (act !== 0) return act;
        return a.id - b.id;
      });
      return {
        name,
        match: ranked[0]!,
        // Worth saying out loud: two people of the same name inside the same
        // contract family is a data problem the person needs to see.
        ambiguous:
          ranked.filter((m) => family.includes(m.contractId)).length > 1,
      };
    });

    const matchedIds = [
      ...new Set(
        resolved
          .map((r) => r.match?.id)
          .filter((id): id is number => typeof id === "number"),
      ),
    ];

    const lines = matchedIds.length
      ? await db
          .select()
          .from(hrPayrollSummaryLinesTable)
          .where(inArray(hrPayrollSummaryLinesTable.manpowerId, matchedIds))
      : [];

    const monthsByManpower = new Map<
      number,
      {
        year: number;
        month: number;
        gross: number;
        employerContributions: number;
        total: number;
        /** HRMS ECS payroll tag (reviewed, approved, rejected), or null for a row keyed here. */
        ecsStatus: string | null;
      }[]
    >();
    for (const l of lines) {
      const c = payrollCostOf(l);
      const list = monthsByManpower.get(l.manpowerId) ?? [];
      list.push({
        year: l.periodYear,
        month: l.periodMonth,
        gross: c.gross,
        employerContributions: c.employerContributions,
        total: c.total,
        ecsStatus: l.ecsWorkerMonthId != null ? (l.ecsStatus ?? "reviewed") : null,
      });
      monthsByManpower.set(l.manpowerId, list);
    }
    // Newest first: the month being keyed in is nearly always the latest one.
    for (const list of monthsByManpower.values())
      list.sort((a, b) => b.year - a.year || b.month - a.month);

    return res.json({
      workers: resolved.map((r) => ({
        name: r.name,
        manpowerId: r.match?.id ?? null,
        matchedName: r.match?.name ?? null,
        position: r.match?.position ?? null,
        status: r.match?.status ?? null,
        ambiguous: r.ambiguous,
        months: r.match ? (monthsByManpower.get(r.match.id) ?? []) : [],
      })),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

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
    await assertSheetEditable(Number(req.params["sheetId"]));
    const sheetId = Number(req.params["sheetId"]);
    const sheet = await loadSheet(sheetId);
    if (!sheet) return res.status(404).json({ error: "Sheet not found" });
    if (sheet.costAcceptedAt) {
      return res.status(423).json({
        error: `The cost is accepted and locked at R${sheet.costRevision}. Click Revise Cost to change it.`,
        locked: true,
      });
    }
    const lines = await parseCostLines(
      (req.body as Record<string, unknown>)["lines"],
    );
    const estimate = lines.length === 0 ? null : estimateFrom(lines);
    const [updated] = await db
      .update(mcsSheets)
      .set({ costEstimate: estimate })
      .where(eq(mcsSheets.id, sheetId))
      .returning();
    return res.json(updated);
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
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
    await assertSheetEditable(Number(req.params["sheetId"]));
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
    const posted = await parseCostLines(
      (req.body as Record<string, unknown>)["lines"],
    );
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
    if (handleMcsLocked(err, res)) return;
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
    await assertSheetEditable(Number(req.params["sheetId"]));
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
    if (handleMcsLocked(err, res)) return;
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Each period owns a reviewed snapshot. Finalising replaces only that period,
// then combines all accepted periods into the SRF's job completion document.
router.post("/mcs/:sheetId/accept-claim", async (req, res) => {
  try {
    const sheetId = Number(req.params["sheetId"]);
    // A combined finalisation must also retire an old claim from a range
    // whose workers were removed. Only a genuinely empty saved range may
    // submit an empty claim; ordinary claim validation remains unchanged.
    const emptyClaim = req.body?.value === 0 && Array.isArray(req.body?.lines) && req.body.lines.length === 0;
    let claim: ReturnType<typeof parseClaim>;
    try {
      claim = emptyClaim ? { value: 0, lines: [], claimOverrides: {} } : parseClaim(req.body);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : "Invalid Final Claim" });
    }
    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    if (!sheet?.contractId)
      return res.status(404).json({ error: "Sheet not found" });

    const updated = await db.transaction(async (tx) => {
      // Concurrent finalisations on different periods must not lose a period.
      const [srf] = await tx.select().from(contractsTable)
        .where(eq(contractsTable.id, sheet.contractId!)).for("update");
      if (!srf || !(await usesMcsStage(srf))) throw new Error("This SRF does not use an MCS claim.");
      if (srf.mcsDocStatus === "Approved") throw new McsLockedError(srf.mcsRevision);
      if (emptyClaim) {
        const entries = await tx.select().from(timesheetEntries).where(eq(timesheetEntries.mcsSheetId, sheetId));
        if (entries.some((entry) => entry.workerName?.trim()))
          throw new SamurClaimError("A populated MCS range needs a complete Final Claim. Map its SoR rates before finalising.");
      }
      if (!emptyClaim && await sorTypeOf(srf) === "Samur SOR") {
        try {
          const [savedSheet] = await tx.select().from(mcsSheets).where(eq(mcsSheets.id, sheetId));
          const entries = await tx.select().from(timesheetEntries).where(eq(timesheetEntries.mcsSheetId, sheetId)).orderBy(timesheetEntries.id);
          const items = await tx.select().from(directSorItemsTable).where(eq(directSorItemsTable.contractId, srf.parentContractId ?? srf.id)).orderBy(directSorItemsTable.id);
          const rateLines = items.length ? await tx.select().from(directSorLinesTable)
            .where(inArray(directSorLinesTable.directSorItemId, items.map((item) => item.id)))
            .orderBy(directSorLinesTable.sortOrder, directSorLinesTable.id) : [];
          const lines = buildSamurClaim(entries.map((entry) => ({
            workerName: entry.workerName ?? "", position: entry.position,
            sorItemId: entry.sorItemId, days: samurDaysFromEntry(entry),
          })), items.map((item) => ({ ...item, lines: rateLines.filter((line) => line.directSorItemId === item.id) })), savedSheet);
          const value = claimTotal(lines);
          if (Math.round(claim.value * 100) !== Math.round(value * 100))
            throw new Error("The saved Samur hours or registered rates changed. Reload the MCS and review its Final Claim before finalising.");
          claim = { value, lines, claimOverrides: {} };
        } catch (error) {
          throw new SamurClaimError(error instanceof Error ? error.message : "Invalid Samur Final Claim");
        }
      }
      await tx.update(mcsSheets).set({
        claimOverrides: claim.claimOverrides,
        claimSnapshot: emptyClaim ? null : {
          value: claim.value,
          lines: claim.lines,
          acceptedAt: new Date().toISOString(),
          acceptedByUserId: req.user?.id ?? null,
          acceptedByName: req.user ? `${req.user.firstName} ${req.user.lastName}`.trim() : null,
          dirty: false,
        },
      }).where(eq(mcsSheets.id, sheetId));
      const periods = await tx.select({ snapshot: mcsSheets.claimSnapshot })
        .from(mcsSheets).where(eq(mcsSheets.contractId, sheet.contractId!))
        .orderBy(mcsSheets.year, mcsSheets.month, mcsSheets.id);
      const combined = combineClaims(periods.map((period) => period.snapshot));
      const [row] = await tx
        .update(contractsTable)
        .set({
          mcsClaimValue: combined.value.toFixed(2),
          jobCompletionLines: combined.lines,
          mcsDocStatus: MCS_FINALISED,
          mcsApproved: false,
          cwcApproval: null,
        })
        .where(eq(contractsTable.id, sheet.contractId!)).returning();
      return row;
    });
    return res.json({
      mcsClaimValue: Number(updated.mcsClaimValue),
      mcsDocStatus: updated.mcsDocStatus,
      mcsApproved: updated.mcsApproved,
      cwcApproval: updated.cwcApproval,
    });
  } catch (err: unknown) {
    if (handleMcsLocked(err, res)) return;
    if (err instanceof SamurClaimError) return res.status(400).json({ error: err.message });
    const msg = err instanceof Error ? err.message : "Unknown error";
    return res.status(500).json({ error: msg });
  }
});

// Recompute whether the SRF's Manpower Control Sheet contains any OT hours and persist it on the
// contract. Drives the Stage 7 "OT form" requirement. Server-derived only —
// never set from the client. Non-critical: failures must not break entry writes.
async function recomputeMcsHasOt(sheetId: number, deletedSheetContractId?: number): Promise<void> {
  try {
    const [sheet] = await db
      .select()
      .from(mcsSheets)
      .where(eq(mcsSheets.id, sheetId));
    const contractId = sheet?.contractId ?? deletedSheetContractId;
    if (!contractId) return;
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
    const [srf] = await db.select().from(contractsTable).where(eq(contractsTable.id, contractId));
    const samur = !!srf && await sorTypeOf(srf) === "Samur SOR";
    const hasOt = entries.some((e) => {
      const rec = e as Record<string, unknown>;
      for (let d = 1; d <= 31; d++) {
        const ot = rec[`day${d}Ot`];
        if (ot != null && Number(ot) > 0) return true;
        if (samur && (Number(rec[`day${d}SunPh`]) > 0 || Number(rec[`day${d}Ph`]) > 0)) return true;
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

// These display-only cells never enter the hours or cost calculators.
function buildSamurDayValues(body: Record<string, unknown>) {
  if (!("samurDayValues" in body)) return {};
  const raw = body["samurDayValues"];
  const values: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (let day = 1; day <= 31; day++) {
      const value = (raw as Record<string, unknown>)[day];
      if (typeof value === "string" || typeof value === "number") values[day] = String(value);
    }
  }
  return { samurDayValues: values };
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
    if (`day${d}Ph` in body) {
      const ph = body[`day${d}Ph`];
      fields[`day${d}Ph`] = ph != null && ph !== "" ? String(ph) : null;
    }
  }
  return fields;
}

export default router;
