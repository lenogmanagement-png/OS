import { taCostTotals } from "@/lib/mcs-ta-cost";
import { mcsRangeError } from "@/lib/mcs-periods";
import { usesCustomSor } from "@/lib/sor-types";
import { buildSamurClaim, samurHours, samurOvertimeHours, resolveSamurItem } from "@workspace/db/samur-claims";
import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  useImperativeHandle,
  type Ref,
  Fragment,
} from "react";
import {
  Upload,
  Loader2,
  Plus,
  Trash2,
  FileSpreadsheet,
  Printer,
  X,
  CheckCircle,
  AlertCircle,
  Calculator,
  FileCheck,
  PenLine,
  ChevronLeft,
  ChevronRight,
  Download,
  PencilLine,
  List,
} from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { isContractSuperAdmin } from "@/lib/auth-api";
import { useModulePermission } from "@/components/module-scope";
import { claimOverrideKey, persistedClaimOverrides } from "@/lib/mcs-claim-overrides";
import { printArea } from "@/lib/print-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  useGetSorByContract,
  getGetSorByContractQueryKey,
  getGetContractQueryKey,
  getGetProposalsByContractQueryKey,
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import * as pdfjsLib from "pdfjs-dist";
import McsCostCalculatorDialog, {
  costOf,
  money as costMoney,
  DEFAULT_HOURS_PER_DAY,
  DEFAULT_OT_MULTIPLIER,
  DEFAULT_SUN_PH_MULTIPLIER,
  type CostInput,
} from "@/components/mcs-cost-calculator-dialog";
import McsPayrollImportDialog, {
  monthLabel as payrollMonthLabel,
  type CostPick,
  type PayrollWorkerLookup,
} from "@/components/mcs-payroll-import-dialog";
import lenogHeader from "@/assets/lenog-header.jpg";
import lenogStamp from "@/assets/contractor-stamp.png";
import { McsStageBox, useMcsStage, mcsStageKey } from "@/components/mcs-stage-box";

// Vite-friendly worker setup — bundles pdf.js's worker as its own asset
// rather than needing it hosted separately.
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/**
 * Every page of a PDF timesheet, rendered to JPEGs the OCR can read.
 *
 * Three things this has to get right, each of which produced a blank result
 * before:
 *
 *   - **Every page, not just the first.** A timesheet PDF is routinely more
 *     than one page — a second crew, a continuation sheet, or a cover page
 *     with the roster behind it. Reading page 1 alone and saying nothing
 *     looked exactly like "the OCR found nothing".
 *   - **A canvas the browser will actually paint.** Browsers silently refuse
 *     a canvas past a few thousand pixels a side (and much less on iOS),
 *     handing back a blank bitmap rather than an error. A large-format or
 *     high-DPI scan at 2.5x clears that limit easily, so the scale is reduced
 *     per page to stay inside it.
 *   - **An opaque white page.** A PDF page carries no background of its own,
 *     and JPEG has no alpha channel — anything left transparent is composited
 *     to black on export, which turns black handwriting on nothing into black
 *     on black. pdf.js fills white by default; this asks for it explicitly so
 *     the guarantee is visible here rather than assumed from a dependency.
 */
const PDF_RENDER_SCALE = 2.5;
/** Longest side a rendered page may have. Below every browser's canvas limit. */
const PDF_MAX_PIXELS = 4000;
/** Pages read from one PDF. Beyond this the person is told, never truncated silently. */
const PDF_MAX_PAGES = 12;

/**
 * A page cut into overlapping horizontal strips for the OCR to read close up.
 *
 * The vision model shrinks every image until its short side is about 768 px,
 * so a whole A4 page leaves each of 31 handwritten day rows about 20 px tall.
 * At that size it kept the digits but lost its place, putting a Friday's OT on
 * Thursday and a neighbour's times on blank weekends. A strip no taller than
 * 768 px is read at full size, so each row is two to three times taller. The
 * strips overlap by a few rows so no row is ever cut in half without also
 * appearing whole in the next strip.
 *
 * Returns no strips for an image too short to need them. Any failure also
 * returns none: the full page alone is what was sent before, never worse.
 */
const OCR_STRIP_HEIGHT = 760;
const OCR_STRIP_OVERLAP = 180;
const OCR_STRIP_MAX_WIDTH = 1600;
const OCR_MAX_STRIPS = 6;

async function stripsForOcr(img: File): Promise<File[]> {
  try {
    const bitmap = await createImageBitmap(img);
    const scale = Math.min(1, OCR_STRIP_MAX_WIDTH / bitmap.width);
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    if (height <= OCR_STRIP_HEIGHT * 1.2) return [];
    const step = OCR_STRIP_HEIGHT - OCR_STRIP_OVERLAP;
    const count = Math.min(
      OCR_MAX_STRIPS,
      Math.ceil((height - OCR_STRIP_OVERLAP) / step),
    );
    // Spread the strips evenly so the last one ends on the bottom edge.
    const stripHeight = Math.min(
      height,
      Math.ceil((height + (count - 1) * OCR_STRIP_OVERLAP) / count),
    );
    const strips: File[] = [];
    for (let i = 0; i < count; i++) {
      const top = Math.min(
        height - stripHeight,
        Math.round(i * (stripHeight - OCR_STRIP_OVERLAP)),
      );
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = stripHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return [];
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, stripHeight);
      ctx.drawImage(
        bitmap,
        0,
        top / scale,
        bitmap.width,
        stripHeight / scale,
        0,
        0,
        width,
        stripHeight,
      );
      const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Failed to export strip"))),
          "image/jpeg",
          0.92,
        );
      });
      strips.push(
        new File([blob], `strip-${i + 1}.jpg`, { type: "image/jpeg" }),
      );
    }
    bitmap.close();
    return strips;
  } catch {
    return [];
  }
}

async function pdfPagesToImages(
  file: File,
): Promise<{ images: File[]; totalPages: number }> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const totalPages = pdf.numPages;
  const images: File[] = [];

  for (let n = 1; n <= Math.min(totalPages, PDF_MAX_PAGES); n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(
      PDF_RENDER_SCALE,
      PDF_MAX_PIXELS / Math.max(base.width, base.height),
    );
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    // Render through the canvas alone — passing a context as well is the
    // deprecated form, and pdf.js then ignores the context it was handed.
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    const blob: Blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Failed to export canvas"))),
        "image/jpeg",
        0.92,
      );
    });
    images.push(
      new File(
        [blob],
        file.name.replace(/\.pdf$/i, totalPages > 1 ? `-p${n}.jpg` : ".jpg"),
        { type: "image/jpeg" },
      ),
    );
  }
  return { images, totalPages };
}

const MONTHS = [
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
const MON_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const DOW_LETTER = ["S", "M", "T", "W", "T", "F", "S"];

interface DayData {
  workingDay: number | null;
  normal: number | null;
  ot: number | null;
  sunPh: number | null;
  ph?: number | null;
}
interface WorkerRow {
  id?: number;
  workerName: string;
  position: string;
  qty?: string;
  sorItemId?: number | null;
  days: Record<number, DayData>;
  samurDayValues?: Record<string, string>;
}

/* ── Cost estimate ─────────────────────────────────────────────────────── */

/** The rate a worker is costed at until someone types a different one. */
const DEFAULT_COST_INPUT: CostInput = {
  hourlyRate: 0,
  hoursPerDay: DEFAULT_HOURS_PER_DAY,
  otMultiplier: DEFAULT_OT_MULTIPLIER,
  sunPhMultiplier: DEFAULT_SUN_PH_MULTIPLIER,
};

/**
 * How a worker is identified across a reload, a reorder and the invoice sync.
 *
 * The name, not the row: rows move when a page is deleted or the sheet is
 * re-plotted from OCR, and a rate that followed the row rather than the person
 * would quietly reprice somebody.
 */
const costNameKey = (name: string): string =>
  name.trim().replace(/\s+/g, " ").toUpperCase();

/**
 * One worker's costed line, in the shape the server stores and returns.
 *
 * Three sources produce these: `rate` prices the sheet's hours against an
 * hourly rate (Daily Manpower), `payroll` carries a month imported from the HR
 * Payroll Summary (Monthly Manpower), and `manual` is a figure typed on the
 * sheet for a worker HR has no payroll row for. A line saved before the import
 * existed has no `source` and is a rate line. The rate fields are zero on the
 * other two — read `source`, never the rate, to tell them apart.
 */
interface McsCostLine extends CostInput {
  workerName: string;
  position: string | null;
  source?: "rate" | "payroll" | "manual";
  workingDays: number;
  normalHours: number;
  otHours: number;
  sunPhHours: number;
  payroll?: {
    manpowerId: number;
    year: number;
    month: number;
    gross: number;
    employerContributions: number;
  } | null;
  manual?: {
    year: number;
    month: number;
    gross: number;
    employerContributions: number;
    note: string | null;
  } | null;
  total: number;
}

interface McsCostEstimate {
  lines: McsCostLine[];
  total: number;
  savedAt: string;
}

/** A superseded cost, kept when an accepted one is revised. */
interface McsCostRevisionEntry {
  revision: number;
  reason: string;
  revisedByName: string | null;
  revisedAt: string;
  total: number;
  lines: McsCostLine[];
}

type OcrConfidence = "high" | "medium" | "low";
type OcrDayType = "weekday" | "saturday" | "sunday" | "holiday";

/**
 * One day of an OCR draft.
 *
 * The two clock times are what the sheet actually says; every hour figure is
 * derived from them by the server (`lib/timesheetHours.ts`) against the real
 * calendar. Editing a time here sends it back to be recomputed rather than
 * splitting the hours in the browser — the weekday rules live in one place.
 */
interface OcrDay {
  /** The date this row resolved to, `YYYY-MM-DD`. */
  date?: string;
  /** The day number printed on the sheet — 25..31 then 1..24 on a split month. */
  printedDay?: number;
  /** The period could hold this day-of-month twice; the first was taken. */
  ambiguous?: boolean;
  timeIn: string | null;
  timeOut: string | null;
  dayType: OcrDayType;
  isPublicHoliday?: boolean;
  /** The gazette name, where the date is a Labuan public holiday. */
  holidayName?: string | null;
  span: number | null;
  worked: number | null;
  /**
   * 1 where the server plotted this as a working day (top row). `normal` then
   * holds the hours that day stands for (8, or 6 on a Saturday). Absent on
   * drafts saved before the rule existed, which fall back to computeWorkingDay.
   */
  workingDay?: 1 | null;
  normal: number | null;
  ot: number | null;
  sunPh: number | null;
  overnight: boolean;
  issue: "missing-time" | "unreadable-time" | "zero-span" | null;
  confidence: OcrConfidence | null;
  /** Plain sentences for the reviewer: paper and clock disagree, OT crossed out, holiday. */
  flags?: string[];
  /** What the sheet's own hour columns say. A cross check, never the source. */
  writtenNormal?: number | null;
  writtenOt?: number | null;
  writtenSunPh?: number | null;
  /** The OT on this row is struck through or marked as not claimed. */
  otCrossedOut?: boolean;
}

/**
 * Sunday/Saturday/weekday from a date, for labelling a row the OCR returned
 * nothing for. Public holidays are deliberately not known here: the gazette
 * lives server-side, so a holiday shows as its weekday until the server has
 * classified a row it actually read.
 */
const dayTypeOf = (date: Date): OcrDayType => {
  const dow = date.getDay();
  return dow === 0 ? "sunday" : dow === 6 ? "saturday" : "weekday";
};

/** A day with nothing on it — the shape the grid renders for an unworked date. */
const emptyOcrDay = (dayType: OcrDayType = "weekday"): OcrDay => ({
  timeIn: null,
  timeOut: null,
  dayType,
  span: null,
  worked: null,
  normal: null,
  ot: null,
  sunPh: null,
  overnight: false,
  issue: null,
  confidence: null,
});

interface OcrDraft {
  workerName: string;
  position: string;
  month: number;
  year: number;
  /**
   * The period this reading covers, `YYYY-MM-DD`, as printed on the paper.
   *
   * The draft carries it rather than reading it off the editor: "this
   * timesheet is for" describes the record being filled in, which is
   * frequently a different month from the sheet in front of you, and letting
   * it decide is what put a 25 July – 24 August sheet onto a March grid.
   */
  periodFrom: string;
  periodTo: string;
  days: Record<number, OcrDay>;
  /**
   * When this draft was last plotted onto the sheet, if it has been. The
   * drafts outlive the button, so this is what tells "not applied yet" from
   * "applied, and still here in case a time needs correcting".
   */
  appliedAt?: number;
}

/**
 * OCR drafts outlive the component that made them.
 *
 * The drafts are a person's work — times corrected by hand, names fixed, rows
 * checked against the paper — and they used to live only in component state,
 * so anything that unmounted the editor threw them away without asking. That
 * includes leaving the stage, navigating away and reloading the page, none of
 * which is a decision to discard.
 *
 * `sessionStorage` rather than `localStorage`: this is work in progress, it
 * belongs to the browser tab it was started in, and it should not still be
 * sitting there next week. Keyed by contract so one record's drafts never
 * surface on another's.
 *
 * Every read and write is guarded — a private window, a full quota or a
 * blocked store must degrade to the old in-memory behaviour, never throw.
 */
/** Days covered by an inclusive `YYYY-MM-DD` range, capped at a sheet's 31. */
const periodDayCount = (from: string, to: string): number => {
  const a = new Date(from + "T00:00:00").getTime();
  const b = new Date(to + "T00:00:00").getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.min(31, Math.round((b - a) / 86_400_000) + 1);
};

const ocrStoreKey = (contractId?: number, period?: string | number) =>
  `mcs-ocr-drafts:${contractId ?? "standalone"}${period != null ? `:period:${period}` : ""}`;

type OcrSession = {
  drafts: OcrDraft[];
  selected: number;
};

function loadOcrSession(contractId?: number, period?: string | number): OcrSession | null {
  try {
    const raw = sessionStorage.getItem(ocrStoreKey(contractId, period));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OcrSession;
    if (!Array.isArray(parsed?.drafts) || parsed.drafts.length === 0) return null;
    return { drafts: parsed.drafts, selected: Number(parsed.selected) || 0 };
  } catch {
    return null;
  }
}

function saveOcrSession(contractId: number | undefined, session: OcrSession, period?: string | number) {
  try {
    if (session.drafts.length === 0) {
      sessionStorage.removeItem(ocrStoreKey(contractId, period));
      return;
    }
    sessionStorage.setItem(ocrStoreKey(contractId, period), JSON.stringify(session));
  } catch {
    // Out of quota or storage disabled — the drafts still work for this
    // mount, they simply will not survive one.
  }
}

/**
 * How many workers one OCR session may hold before they are added to the
 * sheet. The route caps a single image at the same number; this caps the
 * drafts accumulated across several uploads.
 */
const MAX_OCR_DRAFTS = 12;

// Who signed the sheet's "Prepared By" box. Name and position are the
// snapshot the server took at signing time, not the signer's current profile.
type PreparedBy = {
  userId: number;
  name: string;
  position: string | null;
  signedAt: string;
};

function preparedByFrom(
  sheet: Record<string, unknown> | null | undefined,
): PreparedBy | null {
  const userId = sheet?.["preparedByUserId"];
  if (userId == null) return null;
  return {
    userId: Number(userId),
    name: String(sheet?.["preparedByName"] ?? ""),
    position: sheet?.["preparedByPosition"]
      ? String(sheet["preparedByPosition"])
      : null,
    signedAt: String(sheet?.["preparedBySignedAt"] ?? ""),
  };
}

// Minimal Schedule-of-Rates shape used for claim computation and matching.
type SorRow = {
  id: number;
  itemDescription: string;
  hourlyNormal?: number | null;
  hourlyNormalCode?: string | null;
  dailyNormal?: number | null;
  dailyNormalCode?: string | null;
  monthlyRate?: number | null;
  monthlyRateCode?: string | null;
  otHourlyNormal?: number | null;
  otHourlyNormalCode?: string | null;
  otHourlySunday?: number | null;
  otHourlySundayCode?: string | null;
};

// The only fields the position dropdowns and the position→SoR matching ever
// touch. Fixed SoR rows and Direct SoR items are different tables with
// different rate shapes, but both expose an id and a position description,
// so everything that only picks a position works off this shape instead of
// branching on the SoR type.
type SorOption = { id: number; itemDescription: string };

// One user-defined rate line under a Direct SoR item. Unlike Fixed SoR's
// five predefined rate columns, a Direct SoR item carries an arbitrary list
// of these — see lib/db/src/schema/directSor.ts.
type DirectSorLine = {
  id: number;
  label: string;
  itemCode?: string | null;
  rate?: number | null;
  unit?: string | null;
  sortOrder?: number;
  mcsHourType?: string | null;
};

type DirectSorItem = SorOption & { lines?: DirectSorLine[] };

// One row of the Final Claim panel: a rate the worker is claimed against,
// the count being claimed at that rate, and their product. itemCode and
// durationUnit are only populated on the Direct SoR path, where each line
// names its own code and unit instead of mapping onto RATE_TYPE_MAP.
type ClaimSubRow = {
  label: string;
  rate: string;
  rateNum: number;
  count: number;
  value: number;
  key: string;
  itemCode?: string | null;
  durationUnit?: string;
  unassigned?: boolean;
};

export type McsPeriodClaim = {
  rows: {
    idx: number; workerName: string; position: string; autoName: string;
    resolvedName: string; selectValue: string; visibleSubRows: ClaimSubRow[]; workerTotal: number;
  }[];
  options: { id: number; itemDescription: string }[];
  total: number;
  cost: number | null;
  supported: boolean;
  isSamur: boolean;
  readOnly: boolean;
  loading: boolean;
  error: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  month: number;
  year: number;
  setSor: (index: number, value: string) => void;
  setQuantity: (key: string, value: number) => void;
};
export type McsPeriodController = {
  save: () => Promise<boolean>;
  accept: () => Promise<boolean>;
};

type StoredClaimSnapshot = {
  value: number;
  lines: {
    workerName: string; parentPosition: string; rateType: string;
    itemCode: string | null; qty: number; duration: number;
    durationUnit: string; unitPrice: number;
  }[];
};

// The printed template fits exactly six workers per page. The sheet used to
// be a fixed two pages (12 slots), which capped registration at 12 workers —
// and in practice at 6, because page 2 was only rendered once a worker in
// slots 7–12 already had a name, which there was no way to type. Pages are
// now added on demand, so `workers.length` is always a whole number of pages
// and is the single source of truth for how many pages exist.
const WORKERS_PER_PAGE = 6;

function pagesFor(workerCount: number): number {
  return Math.max(1, Math.ceil(workerCount / WORKERS_PER_PAGE));
}

function emptyWorker(): WorkerRow {
  return { workerName: "", position: "", qty: "", days: {} };
}
function emptyWorkers(pages = 1): WorkerRow[] {
  return Array.from({ length: pages * WORKERS_PER_PAGE }, emptyWorker);
}
// A stored slot beyond this is treated as junk rather than expanding the
// sheet to thousands of empty rows — 100 pages is already far past any
// real Manpower Control Sheet.
const MAX_SLOTS = 100 * WORKERS_PER_PAGE;

/**
 * Rebuilds the sheet exactly as it was plotted: every saved worker goes
 * back into the slot it was saved from, so a gap someone deliberately
 * left between two workers is still a gap. Nothing is sorted, compacted
 * or shuffled here.
 *
 * Rows saved before slots were recorded (rowIndex null) have no position
 * of their own, so they fill the first free slots in the order the server
 * returned them — the previous behaviour, and they pick up a real slot
 * the next time the sheet is saved.
 */
function placeWorkers(
  entries: { row: WorkerRow; slot: number | null }[],
): WorkerRow[] {
  const placed: (WorkerRow | undefined)[] = [];
  const loose: WorkerRow[] = [];
  for (const { row, slot } of entries) {
    if (slot != null && Number.isInteger(slot) && slot >= 0 && slot < MAX_SLOTS && !placed[slot])
      placed[slot] = row;
    else loose.push(row);
  }
  let cursor = 0;
  for (const row of loose) {
    while (placed[cursor]) cursor++;
    placed[cursor] = row;
  }
  return Array.from(
    { length: placed.length },
    (_, i) => placed[i] ?? emptyWorker(),
  );
}

/** Pads out to a whole number of pages, never shrinking the list. */
function padWorkers(list: WorkerRow[], minPages = 1): WorkerRow[] {
  const out = list.slice();
  const target =
    Math.max(minPages, pagesFor(out.length)) * WORKERS_PER_PAGE;
  while (out.length < target) out.push(emptyWorker());
  return out;
}

// Resolve the calendar date for a billing period day number.
// Default: a plain calendar month, day 1 through the last day of that month.
// When dateFrom is provided (flexible), day 1 = dateFrom, day N = dateFrom + (N-1).
function periodDateFor(
  dayNum: number,
  startMonth: number,
  startYear: number,
  dateFrom?: string | null,
): Date {
  if (dateFrom) {
    const base = new Date(dateFrom + "T00:00:00");
    base.setDate(base.getDate() + (dayNum - 1));
    return base;
  }
  return new Date(startYear, startMonth - 1, dayNum);
}

/**
 * The Normal hours a full working day is worth.
 *
 * Mirrors `NORMAL_HOURS_WEEKDAY` / `NORMAL_HOURS_SATURDAY` in the server's
 * `lib/timesheetHours.ts`. A working day is stored by putting a day's hours in
 * the Normal column — the schema has no working-day column — and writing a
 * flat 8 there used to overstate every Saturday by two hours.
 */
const fullDayNormalHours = (dayOfWeek: number) => (dayOfWeek === 6 ? 6 : 8);

/**
 * What a day's Normal hours are worth as a *working day*, which is what the
 * MCS's main row counts.
 *
 * A working day is stored by putting its hours in the Normal column (8 on a
 * weekday, 6 on a Saturday), so this is how the sheet reads one back. The rule
 * is the same one the timesheet OCR plots with (`lib/timesheetHours.ts` on the
 * server), agreed with operations in December 2026, so a sheet reloads exactly
 * as it was plotted:
 *
 *   **Monday to Friday** — 8 or more hours is one working day. Under 8 is not
 *   a day for either kind of SRF: the hours stay on Hourly Normal. (Monthly
 *   Manpower used to read a short day as a fraction, 4 hours as 0.5; that was
 *   replaced so seven hours on the paper reads as seven hours on the sheet.)
 *
 *   **Saturday** — Monthly Manpower counts any hours as one working day.
 *   Daily Manpower never counts Saturday as a day: the daily rate is a weekday
 *   rate, so Saturday's hours stay on Hourly Normal and bill hourly.
 *
 * Sunday returns 0 rather than null on purpose: it is never a working day, and
 * its hours belong in the Sun/PH row, but the distinction from "no data" is
 * what stops a Sunday's Normal hours being cleared out from under it.
 */
function computeWorkingDay(
  normal: number | null,
  dayOfWeek: number,
  isMonthlyManpower = false,
): number | null {
  if (normal == null || normal === 0) return null;
  if (dayOfWeek === 0) return 0;
  if (dayOfWeek === 6) return isMonthlyManpower && normal > 0 ? 1 : null;
  return normal >= fullDayNormalHours(dayOfWeek) ? 1 : null;
}

function dayKey(d: number, type: "Normal" | "Ot" | "SunPh" | "Ph") {
  return `day${d}${type}` as const;
}

function rowToApiBody(
  w: WorkerRow,
  month: number,
  year: number,
  dateFrom?: string | null,
  // Which slot on the sheet this worker was plotted into. Saved so the
  // sheet reloads exactly as it was laid out — see placeWorkers.
  rowIndex?: number,
) {
  const body: Record<string, unknown> = {
    workerName: w.workerName,
    position: w.position,
    month,
    year,
    sorItemId: w.sorItemId ?? null,
    rowIndex: rowIndex ?? null,
  };
  if (w.samurDayValues !== undefined) body.samurDayValues = w.samurDayValues;
  for (let d = 1; d <= 31; d++) {
    const day = w.days[d];
    const store = (v: number | null | undefined) =>
      v == null ? null : round2(v);
    body[dayKey(d, "Normal")] = store(day?.normal);
    body[dayKey(d, "Ot")] = store(day?.ot);
    body[dayKey(d, "SunPh")] = store(day?.sunPh);
    if (day && "ph" in day) body[dayKey(d, "Ph")] = store(day.ph);
    // Persist a working day inside the Normal column as the hours it stands
    // for — a full day is 8 on a weekday and 6 on a Saturday. A fraction typed
    // by hand stores as that fraction of them (0.5 as 4), and reads back as
    // those hours on Hourly Normal: see computeWorkingDay.
    if (day && (day.workingDay ?? 0) > 0 && day.normal == null) {
      body[dayKey(d, "Normal")] = round2(
        day.workingDay! *
          fullDayNormalHours(periodDateFor(d, month, year, dateFrom).getDay()),
      );
    }
  }
  return body;
}

function apiToRow(
  entry: Record<string, unknown>,
  month: number,
  year: number,
  dateFrom?: string | null,
  isMonthlyManpower = false,
  hoursOnly = false,
): WorkerRow {
  const days: Record<number, DayData> = {};
  for (let d = 1; d <= 31; d++) {
    const n = entry[dayKey(d, "Normal")];
    const o = entry[dayKey(d, "Ot")];
    const s = entry[dayKey(d, "SunPh")];
    const ph = hoursOnly ? entry[dayKey(d, "Ph")] : null;
    if (n != null || o != null || s != null || ph != null) {
      const normal = n != null ? round2(Number(n)) : null;
      const dow = periodDateFor(d, month, year, dateFrom).getDay();
      const wd = hoursOnly ? null : computeWorkingDay(normal, dow, isMonthlyManpower);
      days[d] = {
        workingDay: wd,
        normal: wd ? null : normal,
        ot: o != null ? round2(Number(o)) : null,
        sunPh: s != null ? round2(Number(s)) : null,
        ...(hoursOnly ? { ph: ph != null ? round2(Number(ph)) : null } : {}),
      };
    }
  }
  return {
    id: entry["id"] as number | undefined,
    workerName: String(entry["workerName"] ?? ""),
    position: String(entry["position"] ?? ""),
    qty: "",
    sorItemId: entry["sorItemId"] != null ? Number(entry["sorItemId"]) : null,
    days,
    ...(hoursOnly ? { samurDayValues: (entry["samurDayValues"] as Record<string, string> | null) ?? {} } : {}),
  };
}

function num(v: unknown): number {
  if (v == null || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Fuzzy-match a position string to a SoR row id. MUST mirror the server
// `matchSorRow` fuzzy branch in artifacts/api-server/src/routes/timesheets.ts.
function matchSorId<T extends SorOption>(
  position: string,
  sorRows: T[],
): number | null {
  const pos = (position ?? "").trim().toLowerCase();
  if (!pos) return null;
  const exact = sorRows.find(
    (r) => r.itemDescription.trim().toLowerCase() === pos,
  );
  if (exact) return exact.id;
  const partial = sorRows.find((r) => {
    const it = r.itemDescription.trim().toLowerCase();
    return it.length > 0 && (it.includes(pos) || pos.includes(it));
  });
  return partial?.id ?? null;
}

// Resolve the effective SoR row for a worker: explicit sorItemId first, then
// fuzzy match by position. MUST mirror the server resolution order.
function resolveSor<T extends SorOption>(
  w: WorkerRow,
  sorRows: T[],
): T | null {
  if (w.sorItemId != null) {
    const found = sorRows.find((r) => r.id === w.sorItemId);
    if (found) return found;
  }
  const id = matchSorId(w.position, sorRows);
  return id != null ? (sorRows.find((r) => r.id === id) ?? null) : null;
}

/**
 * Two decimals, everywhere on the sheet.
 *
 * Every figure the Manpower Control Sheet holds is a quantity of hours, days
 * or ringgit, and none of them is meaningful past two places. Floating point
 * does not agree: adding a column of halves and quarters produces totals like
 * `20.999999999999996`, and dividing hours into a fraction of a day gives
 * `0.9375`. Both used to reach the screen, the export and the database.
 *
 * Applied at the edges — on entry, on every sum, on the claim, and on what is
 * persisted — rather than only where a number is printed, so what is stored
 * and what is shown can never disagree.
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

// Claim = workingDays*dailyNormal + normalHrs*hourlyNormal + otHrs*otHourlyNormal
// + sunPhHrs*otHourlySunday. MUST mirror the server claim formula exactly.
function workerClaim(
  sums: { workingDays: number; normal: number; ot: number; sunPh: number },
  sor: SorRow | null,
): number {
  if (!sor) return 0;
  return round2(
    sums.workingDays * num(sor.dailyNormal) +
      sums.normal * num(sor.hourlyNormal) +
      sums.ot * num(sor.otHourlyNormal) +
      sums.sunPh * num(sor.otHourlySunday),
  );
}

function sumWorker(w: WorkerRow) {
  let normal = 0,
    ot = 0,
    sunPh = 0,
    ph = 0,
    workingDays = 0;
  for (const d of Object.values(w.days)) {
    normal += d.normal ?? 0;
    ot += d.ot ?? 0;
    sunPh += d.sunPh ?? 0;
    ph += d.ph ?? 0;
    workingDays += d.workingDay ?? 0;
  }
  return {
    normal: round2(normal),
    ot: round2(ot),
    sunPh: round2(sunPh + ph),
    ph: round2(ph),
    workingDays: round2(workingDays),
    total: round2(normal + ot + sunPh + ph),
  };
}

/**
 * Every worker who carries a rate, priced against the hours on the sheet.
 *
 * Module level so the memo that displays the estimate and the save that
 * persists it cannot disagree about what the figures are.
 */
/** A payroll line's rate fields, which a month of salary simply does not have. */
const NO_RATE: CostInput = {
  hourlyRate: 0,
  hoursPerDay: 0,
  otMultiplier: 0,
  sunPhMultiplier: 0,
};

/**
 * Every worker who carries a cost, whichever way it was arrived at.
 *
 * Module level so the memo that displays the estimate and the save that
 * persists it cannot disagree about what the figures are.
 *
 * A worker can hold a rate or a month, never both: only one of the two routes
 * is ever offered on a given SRF, and if a sheet somehow carried both, the
 * month wins — an imported figure is what HR keyed in and a hand-keyed one is
 * a deliberate act on this worker, either of which beats a rate that may
 * simply have been left behind.
 */
function costLinesFor(
  workers: WorkerRow[],
  inputs: Record<string, CostInput>,
  picks: Record<string, CostPick> = {},
  calendar?: { month: number; year: number; dateFrom: string | null },
): McsCostLine[] {
  const lines: McsCostLine[] = [];
  for (const w of workers) {
    const name = w.workerName.trim();
    if (!name) continue;
    const key = costNameKey(name);

    const pick = picks[key];
    if (pick) {
      const money = {
        year: pick.year,
        month: pick.month,
        gross: pick.gross,
        employerContributions: pick.employerContributions,
      };
      lines.push({
        workerName: name,
        position: w.position || null,
        source: pick.kind,
        ...NO_RATE,
        workingDays: 0,
        normalHours: 0,
        otHours: 0,
        sunPhHours: 0,
        payroll:
          pick.kind === "payroll" && pick.manpowerId != null
            ? { ...money, manpowerId: pick.manpowerId }
            : null,
        manual:
          pick.kind === "manual" ? { ...money, note: pick.note } : null,
        total: pick.total,
      });
      continue;
    }

    const input = inputs[key];
    if (!input) continue;
    const s = input.period === "ta" && calendar
      ? taCostTotals(Object.entries(w.days).map(([d, day]) => ({ ...day, dayOfWeek: periodDateFor(Number(d), calendar.month, calendar.year, calendar.dateFrom).getDay() })))
      : sumWorker(w);
    const totals = {
      workingDays: s.workingDays,
      normal: s.normal,
      ot: s.ot,
      sunPh: s.sunPh,
    };
    lines.push({
      workerName: name,
      position: w.position || null,
      source: "rate",
      ...input,
      workingDays: s.workingDays,
      normalHours: s.normal,
      otHours: s.ot,
      sunPhHours: s.sunPh,
      payroll: null,
      manual: null,
      total: costOf(input, totals),
    });
  }
  return lines;
}

function pageGrandFor(slice: WorkerRow[]) {
  const t = slice.reduce(
    (acc, w) => {
      const s = sumWorker(w);
      acc.workingDays += s.workingDays;
      acc.normal += s.normal;
      acc.ot += s.ot;
      acc.sunPh += s.sunPh;
      acc.ph += s.ph;
      return acc;
    },
    { workingDays: 0, normal: 0, ot: 0, sunPh: 0, ph: 0 },
  );
  return {
    workingDays: round2(t.workingDays),
    normal: round2(t.normal),
    ot: round2(t.ot),
    sunPh: round2(t.sunPh),
    ph: round2(t.ph),
  };
}

/** Underlined, editable metadata field used across the letterhead. */
function MetaField({
  label,
  value,
  onChange,
  type = "text",
  boldLabel = true,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  boldLabel?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-baseline gap-1 ${className}`}>
      <span className={`${boldLabel ? "font-bold" : ""} whitespace-nowrap`}>
        {label} :
      </span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 text-[10px] leading-tight focus:bg-yellow-50"
      />
    </div>
  );
}

/* ── Default MCS billing period ───────────────────────────────────────
   The sheet used to open on whatever month it happens to be today, which
   is almost never the month the job ran in. It now opens on the SRF's own
   dates instead:

   · Monthly manpower — the calendar month the job starts in, 1st to last
     day. That's exactly what the plain month view renders, so no custom
     range is set.
   · Daily manpower — a custom range starting on the SRF's start date. It
     runs to the SRF's end date, except that a shorter job is padded out
     to MCS_PERIOD_MIN_DAYS so the sheet always shows a full period.
*/
const MCS_PERIOD_MIN_DAYS = 30;

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function mcsPeriodFromSrf(
  dateStart?: string | null,
  dateEnd?: string | null,
  srfType?: string | null,
): { month: number; year: number; from: string; to: string } | null {
  if (!dateStart) return null;
  const start = new Date(dateStart + "T00:00:00");
  if (isNaN(start.getTime())) return null;
  const month = start.getMonth() + 1;
  const year = start.getFullYear();

  if ((srfType ?? "").toLowerCase().includes("monthly")) {
    return { month, year, from: "", to: "" };
  }

  const end = dateEnd ? new Date(dateEnd + "T00:00:00") : start;
  const spanDays = isNaN(end.getTime())
    ? 1
    : Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  const to = new Date(start);
  to.setDate(to.getDate() + Math.max(spanDays, MCS_PERIOD_MIN_DAYS) - 1);
  return { month, year, from: isoDay(start), to: isoDay(to) };
}

export type McsEditorProps = {
  contractId?: number;
  sorContractId?: number;
  sorType?: string | null;
  initialMonth?: number;
  initialYear?: number;
  // The SRF's own job period and type — they decide which month the sheet
  // opens on and, for daily manpower, its date range. See mcsPeriodFromSrf.
  srfDateStart?: string | null;
  srfDateEnd?: string | null;
  srfType?: string | null;
  defaultTab?: "upload" | "mcs";
  /** Fixed SoR stage box changes the SRF's MCS status / CWC; see McsStageBox. */
  onMcsStageChange?: (r: {
    mcsDocStatus?: string | null;
    mcsApproved?: boolean;
    cwcApproval?: string | null;
    srfSubmission?: string | null;
  }) => void;
};

export function McsPeriodEditor({
  contractId,
  sorContractId,
  sorType,
  initialMonth,
  initialYear,
  srfDateStart,
  srfDateEnd,
  srfType,
  defaultTab = "upload",
  onMcsStageChange,
  initialSheetId,
  initialDateFrom,
  initialDateTo,
  onAddDateRange,
  onPeriodCleared,
  onPeriodSaved,
  migrateLegacyOcr = false,
  sharedClaim = false,
  batchBusy = false,
  onClaimChange,
  controllerRef,
}: McsEditorProps & {
  initialSheetId?: number;
  initialDateFrom?: string | null;
  initialDateTo?: string | null;
  onAddDateRange?: (source: { id: number; month: number; year: number; dateFrom: string | null; dateTo: string | null }, range: { dateFrom: string; dateTo: string }) => Promise<void>;
  onPeriodCleared?: () => void;
  onPeriodSaved?: (period: { id: number; month: number; year: number; dateFrom: string | null; dateTo: string | null }) => void;
  migrateLegacyOcr?: boolean;
  sharedClaim?: boolean;
  batchBusy?: boolean;
  onClaimChange?: (claim: McsPeriodClaim) => void;
  controllerRef?: Ref<McsPeriodController>;
}) {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const { canWrite } = useModulePermission();
  const qc = useQueryClient();
  const periodRootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newRangeOpen, setNewRangeOpen] = useState(false);
  const [newRangeFrom, setNewRangeFrom] = useState("");
  const [newRangeTo, setNewRangeTo] = useState("");
  const [addingRange, setAddingRange] = useState(false);
  const [acceptingClaim, setAcceptingClaim] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // Restored from the session store on mount, so an unmount — a stage switch,
  // a navigation, a reload — is no longer a silent discard.
  const [ocrDrafts, setOcrDrafts] = useState<OcrDraft[]>(
    () => (loadOcrSession(contractId, initialSheetId ?? "draft") ?? (migrateLegacyOcr ? loadOcrSession(contractId) : null))?.drafts ?? [],
  );
  // The month/year printed on the last sheet read, when it disagrees with the
  // period the editor is on. Surfaced rather than applied — switching the
  // editor's month would re-key a grid the person may already have filled.
  /**
   * What the last sheet said about the period it covers, and what was actually
   * used to resolve its rows. A timesheet running 25 July – 24 August prints
   * day numbers that restart mid-sheet, so the period is what tells a "1" from
   * a "1" — this is surfaced rather than applied, because switching the grid's
   * range would re-key hours that may already have been typed in by hand.
   */
  const [sheetPeriod, setSheetPeriod] = useState<{
    month: number;
    year: number;
    from: string | null;
    to: string | null;
    usedFrom: string;
    usedTo: string;
    source: "editor" | "sheet" | "month";
  } | null>(null);
  // The hour rules the server applied, echoed back so the review panel can
  // state the basis instead of restating constants that might drift from it.
  const [ocrRules, setOcrRules] = useState({
    lunchBreakHours: 1,
    granularity: 0.5,
    normalHoursWeekday: 8,
    normalHoursSaturday: 6,
    publicHolidaysConfigured: 0,
  });
  // Labuan public holidays by date, so a holiday is named on the review table
  // even on a day nobody worked. Fetched once; a failure only loses the label.
  const [holidayNames, setHolidayNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    fetch("/api/timesheets/holidays", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (live && j?.holidays) setHolidayNames(j.holidays);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const [selectedDraft, setSelectedDraft] = useState(
    () => (loadOcrSession(contractId, initialSheetId ?? "draft") ?? (migrateLegacyOcr ? loadOcrSession(contractId) : null))?.selected ?? 0,
  );
  const skipAutoLoadRef = useRef(false);
  const loadRequestIdRef = useRef(0);

  const now = new Date();

  /**
   * The SRF record, for the manpower names its quotation was raised on — and,
   * on the standalone /timesheet-mcs page, for the job type and SoR type that
   * page has no way to pass in.
   *
   * Same query key the generated `useGetContract` hook uses, so this shares a
   * cache with Stage 1 rather than fetching the record a second time.
   */
  const { data: srfRecord } = useQuery({
    queryKey: getGetContractQueryKey(contractId ?? 0),
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${contractId}`);
      if (!res.ok) throw new Error("Failed to load the SRF");
      return res.json() as Promise<Record<string, unknown>>;
    },
    enabled: !!contractId,
  });

  /**
   * The parent's SoR type, when the caller did not pass one.
   *
   * Only the embedded editor in Stage 5 knows it up front. The standalone page
   * is opened straight from a link with nothing but a contract id, and without
   * this a Support Services SRF opened there would be offered a second route
   * to a cost it already gets through the claim. Fetched only in that case.
   */
  const parentContractId = (srfRecord?.["parentContractId"] ?? null) as
    | number
    | null;
  const { data: parentRecord } = useQuery({
    queryKey: getGetContractQueryKey(parentContractId ?? 0),
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${parentContractId}`);
      if (!res.ok) throw new Error("Failed to load the parent contract");
      return res.json() as Promise<Record<string, unknown>>;
    },
    enabled: sorType == null && parentContractId != null,
  });

  /** The prop when the caller knows, the record when only the URL does. */
  const effectiveSrfType =
    srfType ?? ((srfRecord?.["type"] ?? null) as string | null);
  const effectiveSorType =
    sorType ?? (((parentContractId ? parentRecord : srfRecord)?.["sorType"] ?? null) as string | null);
  const effectiveSorContractId = sorContractId ?? parentContractId ?? contractId;
  const isSamurSor = effectiveSorType === "Samur SOR";
  const isDirectSor = usesCustomSor(effectiveSorType);
  const { data: sorData } = useGetSorByContract(effectiveSorContractId ?? 0, {
    query: {
      queryKey: getGetSorByContractQueryKey(effectiveSorContractId ?? 0),
      enabled: !!effectiveSorContractId && effectiveSorType === "Fixed SoR",
    },
  });
  const sorRows = useMemo(() => (sorData ?? []) as SorRow[], [sorData]);
  const { data: directSorData } = useQuery({
    queryKey: ["direct-sor", effectiveSorContractId],
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${effectiveSorContractId}/direct-sor`);
      if (!res.ok) throw new Error("Failed to load Direct SoR");
      return res.json();
    },
    enabled: !!effectiveSorContractId && isDirectSor,
  });
  const directSorItems = useMemo(() => (directSorData ?? []) as DirectSorItem[], [directSorData]);
  const positionOptions: SorOption[] = isDirectSor ? directSorItems : sorRows;

  // Fixed SoR runs the MCS through the stage box (Finalise / Approve /
  // Revise). Once approved, every sheet of the SRF is locked — the server
  // refuses changes (lib/mcsStage.ts) and the controls below are disabled.
  const usesMcsStage = (effectiveSorType === "Fixed SoR" || isDirectSor) && !!contractId;
  const { data: mcsStage } = useMcsStage(contractId, usesMcsStage);
  const mcsLocked = usesMcsStage && mcsStage?.status === "Approved";
  const mcsReadOnly = mcsLocked || !canWrite || batchBusy;
  const mcsLockedRef = useRef(false);
  mcsLockedRef.current = mcsLocked;

  /**
   * Monthly Manpower bills the month and counts any Saturday as a day; Daily
   * Manpower bills the day and the hour. A short weekday is loose hours on
   * both (see computeWorkingDay).
   * Same test the SRF period uses, and `contracts.type` is where it comes from.
   */
  const isMonthlyManpower = (effectiveSrfType ?? "")
    .toLowerCase()
    .includes("monthly");
  /**
   * How the OCR plots a Saturday. Samur SoR bills plain hours, so it is read
   * as daily whatever the SRF type: a Monthly Saturday's day mark would put 6
   * hours on a Samur sheet for a 3 hour shift.
   */
  const ocrKind: "monthly" | "daily" =
    isMonthlyManpower && !isSamurSor ? "monthly" : "daily";

  /**
   * Whether to offer the per-worker cost pre-calculator under the name.
   *
   * Only a Daily Manpower SRF is billed on days and hours, so only there does
   * an hourly rate produce a meaningful figure — a Monthly Manpower sheet is
   * billed by the month. A Support Services SoR is excluded whatever its type:
   * its cost comes from the HR payroll summary, not from a rate, and offering
   * a rate-based estimate beside it would invite two different answers to the
   * same question.
   */
  const isDailyManpower = (effectiveSrfType ?? "")
    .toLowerCase()
    .includes("daily");
  const showCostCalculator =
    isDailyManpower && effectiveSorType !== "Support Services SoR";

  /**
   * Whether to offer the payroll import under the name instead.
   *
   * The mirror image of the calculator's rule, and for the same reason. A
   * Monthly Manpower worker is paid a month, not an hour, so their cost is the
   * month HR keyed into the Payroll Summary rather than anything a rate can
   * produce. Support Services is excluded on both sides: its cost already
   * reaches the SRF through the claim, and a second route to the same figure
   * would let the two disagree.
   */
  const showPayrollImport =
    isMonthlyManpower && effectiveSorType !== "Support Services SoR";
  /**
   * Whether the final claim bills days at all.
   *
   * A Monthly Manpower SRF is billed by the month plus its overtime, so the
   * day rate — and the normal-hour rate that stands in for part of a day — is
   * always 0 there: the only counts that move the claim are the months and
   * the OT hours. Support Services SoR is excluded; its claim is its own.
   */
  const monthlyClaimOnly =
    isMonthlyManpower && effectiveSorType !== "Support Services SoR";
  /** Either costing route — what makes the Total Cost column and Accept show. */
  const showCostEstimate = showCostCalculator || showPayrollImport;
  // Which worker's calculator is open, and the rate each worker is costed at.
  // Keyed by name rather than row index so a worker keeps their rate when the
  // sheet is reordered, a page is deleted, or the sheet is reloaded — the same
  // key the invoice sync matches lines on.
  const [calcWorkerIndex, setCalcWorkerIndex] = useState<number | null>(null);
  const [costInputs, setCostInputs] = useState<Record<string, CostInput>>({});
  // The month each worker's cost came from — imported or hand-keyed — keyed the
  // same way as the rates and for the same reason: a month that followed the
  // row rather than the person would recost somebody when a page is deleted or
  // the sheet reloads.
  const [costPicks, setCostPicks] = useState<Record<string, CostPick>>({});
  const [payrollWorkerIndex, setPayrollWorkerIndex] = useState<number | null>(
    null,
  );
  // Rows whose name is being typed rather than picked off the quotation —
  // backup manpower who were never quoted, and are often not on the roster
  // either. Transient and screen-only: the name itself is what persists.
  const [freeTextNameRows, setFreeTextNameRows] = useState<Set<number>>(
    () => new Set(),
  );
  // Set once the cost has been accepted: from then on the figures are the
  // accepted ones, not a live recompute, and the calculator is read-only.
  const [acceptedCost, setAcceptedCost] = useState<{
    estimate: McsCostEstimate;
    acceptedAt: string;
    acceptedByName: string | null;
  } | null>(null);
  const [costRevision, setCostRevision] = useState(0);
  const [costHistory, setCostHistory] = useState<McsCostRevisionEntry[]>([]);
  const [acceptingCost, setAcceptingCost] = useState(false);
  const [costHistoryOpen, setCostHistoryOpen] = useState(false);

  const srfPeriod = mcsPeriodFromSrf(srfDateStart, srfDateEnd, srfType);
  const [month, setMonth] = useState(
    initialMonth ?? srfPeriod?.month ?? now.getMonth() + 1,
  );
  const [year, setYear] = useState(
    initialYear ?? srfPeriod?.year ?? now.getFullYear(),
  );
  // Flexible date range overrides the fixed 15th–14th period.
  const [dateFrom, setDateFrom] = useState<string>(initialSheetId ? (initialDateFrom ?? "") : (srfPeriod?.from ?? ""));
  const [dateTo, setDateTo] = useState<string>(initialSheetId ? (initialDateTo ?? "") : (srfPeriod?.to ?? ""));
  // The SRF's dates usually arrive a render or two after this mounts (the
  // form resets asynchronously), so the defaults are applied once more when
  // they show up — but only while nothing has been loaded or edited, so a
  // saved sheet's own period and any manual change always win.
  const srfPeriodAppliedRef = useRef(false);
  const [sheetId, setSheetId] = useState<number | null>(initialSheetId ?? null);
  const [sheetClaimSnapshot, setSheetClaimSnapshot] = useState<StoredClaimSnapshot | null>(null);
  const sheetIdRef = useRef<number | null>(null);
  sheetIdRef.current = sheetId;
  const [signedBy, setSignedBy] = useState<PreparedBy | null>(null);
  const [signing, setSigning] = useState(false);
  const [workers, setWorkers] = useState<WorkerRow[]>(emptyWorkers());
  // Verified-timesheet picker — the second path into an MCS alongside
  // OCR, for workers who have a Manpower login and a real digital
  // timesheet instead of a handwritten paper one.
  const [verifiedPickerOpen, setVerifiedPickerOpen] = useState(false);
  const [verifiedEligible, setVerifiedEligible] = useState<
    {
      periodId: number;
      workerName: string;
      position: string | null;
      dateStart: string;
      dateEnd: string;
    }[]
  >([]);
  const [loadingVerified, setLoadingVerified] = useState(false);
  const [addingVerifiedId, setAddingVerifiedId] = useState<number | null>(null);
  // Ref to workers so effects can check memory state without adding workers as a dep.
  const workersRef = useRef<WorkerRow[]>(emptyWorkers());
  const [activeTab, setActiveTab] = useState<"upload" | "mcs">(defaultTab);
  const [claimOverrides, setClaimOverrides] = useState<Record<string, number>>(
    {},
  );
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [meta, setMeta] = useState({
    ctrNo: "",
    srfNo: "",
    poNo: "",
    project: "",
    client: "",
    submissionDate: "",
    location: "" as "" | "onshore" | "offshore",
    preparedName: "",
    preparedPos: "",
    reviewedName: "",
    reviewedPos: "",
    additionalInfo: "",
  });
  const setMetaField = (k: keyof typeof meta, v: string) =>
    setMeta((m) => ({ ...m, [k]: v }));

  const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() - 2 + i);

  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const hasCustomRange = !!dateFrom && !!dateTo;
  const monthLabel = hasCustomRange
    ? (() => {
        const startM = new Date(dateFrom + "T00:00:00").getMonth();
        const endM = new Date(dateTo + "T00:00:00").getMonth();
        return startM === endM
          ? MONTHS[startM].toUpperCase()
          : `${MONTHS[startM].toUpperCase()} - ${MONTHS[endM].toUpperCase()}`;
      })()
    : MONTHS[month - 1].toUpperCase();
  const yearLabel = hasCustomRange
    ? (() => {
        const startY = new Date(dateFrom + "T00:00:00").getFullYear();
        const endY = new Date(dateTo + "T00:00:00").getFullYear();
        return startY === endY ? String(startY) : `${startY} - ${endY}`;
      })()
    : String(year);

  // Billing period columns. Uses custom range if dateFrom/dateTo set, else a plain calendar month.
  const periodDays = useMemo(() => {
    const arr: {
      day: number;
      label: string;
      dow: string;
      isWeekend: boolean;
    }[] = [];
    if (hasCustomRange && dateFrom) {
      const base = new Date(dateFrom + "T00:00:00");
      const end = new Date(dateTo + "T00:00:00");
      let d = 1;
      for (
        let cur = new Date(base);
        cur <= end && d <= 31;
        cur.setDate(cur.getDate() + 1)
      ) {
        const dt = new Date(cur);
        arr.push({
          day: d,
          label: `${dt.getDate()}-${MON_ABBR[dt.getMonth()]}`,
          dow: DOW_LETTER[dt.getDay()],
          isWeekend: dt.getDay() === 0 || dt.getDay() === 6,
        });
        d++;
      }
      return arr;
    }
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month - 1, d);
      arr.push({
        day: d,
        label: `${d}-${MON_ABBR[month - 1]}`,
        dow: DOW_LETTER[dt.getDay()],
        isWeekend: dt.getDay() === 0 || dt.getDay() === 6,
      });
    }
    return arr;
  }, [month, year, nextMonth, nextYear, dateFrom, dateTo, hasCustomRange]);

  const sumsForWorker = (worker: WorkerRow) => {
    if (!isSamurSor) return sumWorker(worker);
    try {
      const hours = samurHours(worker.days, { month, year, dateFrom: hasCustomRange ? dateFrom : null, dateTo: hasCustomRange ? dateTo : null });
      return { normal: hours.normal, ot: hours.ot, sunPh: hours.sun_ph, ph: hours.ph, total: hours.total, workingDays: 0 };
    } catch {
      return { normal: 0, ot: 0, sunPh: 0, ph: 0, total: 0, workingDays: 0 };
    }
  };
  const totalsForPage = (slice: WorkerRow[]) => isSamurSor ? slice.reduce((totals, worker) => {
    const sums = sumsForWorker(worker);
    return { normal: round2(totals.normal + sums.normal), ot: round2(totals.ot + sums.ot), sunPh: round2(totals.sunPh + sums.sunPh), ph: round2(totals.ph + sums.ph), workingDays: 0 };
  }, { normal: 0, ot: 0, sunPh: 0, ph: 0, workingDays: 0 }) : pageGrandFor(slice);
  const grand = totalsForPage(workers);

  // `workers` is always padded to a whole number of pages, so its length is
  // the page count — no separate state to keep in sync with the grid.
  const pageCount = pagesFor(workers.length);
  const addPage = () => setWorkers((prev) => [...prev, ...emptyWorkers(1)]);

  const setWorkerSor = (idx: number, value: string) => {
    setWorkers((prev) =>
      prev.map((w, i) =>
        i === idx
          ? { ...w, sorItemId: value === "auto" ? null : Number(value) }
          : w,
      ),
    );
  };

  const samurPreview = useMemo(() => {
    if (!isSamurSor) return { rows: [], error: null };
    let error: string | null = null;
    const items = directSorItems.map((item) => ({ ...item, lines: item.lines ?? [] }));
    const rows = workers.flatMap((worker, idx) => {
      if (!worker.workerName.trim()) return [];
      try {
        return [{ worker, idx, assignedSources: resolveSamurItem(worker, items)?.lines.map((line) => !!line.mcsHourType) ?? [], lines: buildSamurClaim([worker], items, {
          month, year, dateFrom: hasCustomRange ? dateFrom : null, dateTo: hasCustomRange ? dateTo : null,
        }) }];
      } catch (cause) {
        error ??= cause instanceof Error ? cause.message : "Check the Samur SOR registration and plotted hours.";
        return [];
      }
    });
    return { rows, error };
  }, [isSamurSor, workers, directSorItems, month, year, hasCustomRange, dateFrom, dateTo]);

  const claimRows = useMemo(() => {
    const money = (n: number) =>
      n > 0
        ? `RM${n.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
        : "";

    // An approved claim prints its accepted rates and quantities, even if the
    // master rate card was changed afterwards.
    if (mcsLocked && sheetClaimSnapshot) {
      const grouped = new Map<string, StoredClaimSnapshot["lines"]>();
      for (const line of sheetClaimSnapshot.lines) {
        const key = `${line.workerName}::${line.parentPosition}`;
        grouped.set(key, [...(grouped.get(key) ?? []), line]);
      }
      return [...grouped.values()].map((lines, idx) => {
        const subRows: ClaimSubRow[] = lines.map((line, i) => ({
          label: line.rateType, rate: money(line.unitPrice), rateNum: line.unitPrice,
          count: line.qty * line.duration, value: round2(line.qty * line.duration * line.unitPrice),
          key: `accepted:${idx}:${i}`, itemCode: line.itemCode, durationUnit: line.durationUnit,
        }));
        return {
          idx, workerName: lines[0].workerName, position: lines[0].parentPosition,
          autoName: lines[0].parentPosition, resolvedName: lines[0].parentPosition,
          selectValue: "auto", sor: null, subRows, visibleSubRows: subRows,
          workerTotal: round2(subRows.reduce((sum, line) => sum + line.value, 0)),
        };
      });
    }

    if (isSamurSor) return samurPreview.rows.map(({ worker, idx, lines, assignedSources }) => {
      const subRows: ClaimSubRow[] = lines.map((line, index) => ({
        label: line.rateType, rate: money(line.unitPrice), rateNum: line.unitPrice,
        count: line.duration, value: round2(line.duration * line.unitPrice),
        key: `samur:${idx}:${index}`, itemCode: line.itemCode, durationUnit: line.durationUnit,
        unassigned: assignedSources?.[index] === false,
      }));
      return {
        idx, workerName: worker.workerName, position: worker.position,
        autoName: lines[0].parentPosition, resolvedName: lines[0].parentPosition,
        selectValue: worker.sorItemId != null ? String(worker.sorItemId) : "auto",
        sor: null, subRows, visibleSubRows: subRows,
        workerTotal: round2(subRows.reduce((sum, line) => sum + line.value, 0)),
      };
    });

    return workers
      .map((w, idx) => ({ w, idx }))
      .filter(({ w }) => w.workerName.trim())
      .map(({ w, idx }) => {
        const sums = sumWorker(w);
        const directItem = isDirectSor ? resolveSor(w, directSorItems) : null;
        const sor = isDirectSor ? null : resolveSor(w, sorRows);
        const autoId = matchSorId(w.position, positionOptions);
        const autoName =
          autoId != null
            ? (positionOptions.find((r) => r.id === autoId)?.itemDescription ??
              "")
            : "";
        const selectValue = w.sorItemId != null ? String(w.sorItemId) : "auto";

        let subRows: ClaimSubRow[];
        if (isDirectSor) {
          // Every rate line registered under the selected Direct SoR position
          // becomes its own claim line. There is deliberately no mapping onto
          // the five fixed rate types here — the whole point of Direct SoR is
          // that the list of rates is whatever that contract defined, so the
          // timesheet sums can't be attributed to particular lines. Counts
          // start at 1 for any line that carries a rate, the same default the
          // fixed path uses for its "Month" row, and are editable per line.
          subRows = (directItem?.lines ?? []).map((line) => {
            // Direct SoR lines are free text, so a day line is recognised by
            // its unit or label ("RM/Day", "Daily Rate") — word-bounded so
            // "Sunday" OT is not caught — and zeroed on a monthly claim.
            const isDayLine =
              /\b(day|days|daily)\b/i.test(`${line.unit ?? ""} ${line.label}`) &&
              !/\bOT\b|overtime/i.test(line.label);
            const rateNum =
              monthlyClaimOnly && isDayLine ? 0 : num(line.rate);
            const key = claimOverrideKey(w, idx, `direct:${line.id}`);
            const count =
              key in claimOverrides
                ? claimOverrides[key]
                : rateNum > 0
                  ? 1
                  : 0;
            return {
              label: line.label,
              rate: money(rateNum),
              rateNum,
              count,
              value: round2(count * rateNum),
              key,
              itemCode: line.itemCode ?? null,
              durationUnit: line.unit || "",
            };
          });
        } else {
          // Zero rates hide their rows below — except the day rate on a
          // monthly claim: the invoice still lists the position's Daily
          // Normal line, at RM0.00, so the client sees it was not charged.
          const dn = monthlyClaimOnly ? 0 : num(sor?.dailyNormal);
          const showZeroDayRate =
            monthlyClaimOnly && num(sor?.dailyNormal) > 0;
          const hn = monthlyClaimOnly ? 0 : num(sor?.hourlyNormal);
          const otn = num(sor?.otHourlyNormal);
          const ots = num(sor?.otHourlySunday);
          const mn = num(sor?.monthlyRate);
          // The Month row bills a whole month's engagement, so it only starts
          // at 1 for a Monthly Manpower SRF. A Daily Manpower SRF is billed on
          // the day and hour rows underneath it, and defaulting its Month to 1
          // charged a month's rate on top of the days actually worked. It
          // stays an editable count — a daily SRF that genuinely carries a
          // month line can still be typed up from 0.
          const defaults = [
            mn > 0 && isMonthlyManpower ? 1 : 0,
            sums.workingDays,
            sums.normal,
            sums.ot,
            sums.sunPh,
          ];
          const keys = [
            ...[0, 1, 2, 3, 4].map((rate) => claimOverrideKey(w, idx, `fixed:${rate}`)),
          ];
          const counts = defaults.map((d, i) => {
            const k = keys[i];
            return k in claimOverrides ? claimOverrides[k] : d;
          });
          const rates = [mn, dn, hn, otn, ots];
          subRows = [
            "Month",
            "Normal Days",
            "Normal Hours",
            "Normal OT Hours",
            "Sun/PH OT Hours",
          ].map((label, i) => ({
            label,
            rate: i === 1 && showZeroDayRate ? "RM0.00" : money(rates[i]),
            rateNum: rates[i],
            count: counts[i],
            value: round2(counts[i] * rates[i]),
            key: keys[i],
          }));
        }

        // Fixed SoR always builds all five rate rows and hides the ones the
        // contract has no rate for; Direct SoR shows every registered line,
        // rate or not, so a line missing a rate is visible rather than
        // silently dropped.
        const visibleSubRows = isDirectSor
          ? subRows
          : subRows.filter((r) => r.rate);
        const workerTotal = round2(
          visibleSubRows.reduce((s, r) => s + r.value, 0),
        );
        return {
          idx,
          workerName: w.workerName,
          position: w.position,
          autoName,
          resolvedName: (directItem ?? sor)?.itemDescription ?? "",
          selectValue,
          sor,
          subRows,
          visibleSubRows,
          workerTotal,
        };
      });
  }, [
    workers,
    sorRows,
    directSorItems,
    positionOptions,
    isDirectSor,
    isSamurSor,
    samurPreview,
    isMonthlyManpower,
    monthlyClaimOnly,
    claimOverrides,
    mcsLocked,
    sheetClaimSnapshot,
  ]);

  const claimTotal = useMemo(
    () => round2(claimRows.reduce((sum, r) => sum + r.workerTotal, 0)),
    [claimRows],
  );

  /* ── The quotation's name list ────────────────────────────────────────── */

  /**
   * The names the quotation was actually raised on, in its own order.
   *
   * A Monthly Manpower quotation names the people it covers — that is what the
   * client agreed to pay for, and it is what the payroll summary and the
   * manpower roster hold too. The sheet follows that list rather than free
   * text so all three can be matched to each other. A quotation with no names
   * (every Daily Manpower one, since Stage 1 only asks for names on a monthly
   * SRF) leaves the field as it always was: typed by hand and read by OCR.
   */
  const quotationNames: string[] = useMemo(() => {
    const rows = (srfRecord?.["manpowerRows"] ?? []) as
      | { name?: string | null }[]
      | null;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of rows ?? []) {
      const name = (r?.name ?? "").trim();
      if (!name || seen.has(costNameKey(name))) continue;
      seen.add(costNameKey(name));
      out.push(name);
    }
    return out;
  }, [srfRecord]);

  const quotationNameKeys = useMemo(
    () => new Set(quotationNames.map(costNameKey)),
    [quotationNames],
  );

  /**
   * Whether a name on the sheet is one the quotation actually carries.
   *
   * False is highlighted rather than blocked: sheets keyed in before the
   * quotation carried a name list, and rows the OCR read off paper, are both
   * legitimately in this state, and refusing them would strand real data. The
   * highlight says "check this", not "this is invalid" — and it is screen-only,
   * because it is a note to whoever is keying, not part of the document.
   */
  const nameOffQuotation = (name: string): boolean =>
    quotationNameKeys.size > 0 &&
    name.trim() !== "" &&
    !quotationNameKeys.has(costNameKey(name));

  /**
   * The dropdown runs on `costNameKey`, not on the written name.
   *
   * A sheet says AHMAD BIN ALI where the quotation says Ahmad Bin Ali — the
   * same person, and `nameOffQuotation` says so, because it normalises before
   * comparing. A `<select>`, though, matches its value against its options as
   * raw strings: the two spellings did not match, no option carried the
   * sheet's value, and the browser fell back to showing the first option —
   * the "Name…" placeholder. The name read as deleted while sitting untouched
   * in state. Both comparisons use the one key now, so a difference of case or
   * spacing cannot separate them.
   */
  /**
   * The dropdown option that opens the free-text field.
   *
   * Not every worker on a sheet was quoted. Backup manpower brought in to
   * cover are on no quotation and often on no roster either, and a list they
   * can never appear in would leave the sheet unable to name them at all. The
   * sentinel is a key no real name can produce — `costNameKey` strips
   * everything but letters, digits and single spaces.
   */
  const FREE_TEXT_OPTION = "__type-a-name__";

  const setFreeTextName = (row: number, on: boolean) =>
    setFreeTextNameRows((prev) => {
      const next = new Set(prev);
      if (on) next.add(row);
      else next.delete(row);
      return next;
    });

  const nameForKey = (key: string, current: string): string => {
    if (key === "") return "";
    // Selecting a quotation name adopts the quotation's spelling — following
    // the list is the point of the dropdown.
    const onQuotation = quotationNames.find((n) => costNameKey(n) === key);
    if (onQuotation) return onQuotation;
    // The off-quotation option, which is the row's own name: keep it verbatim.
    return costNameKey(current) === key ? current : key;
  };

  /* ── Payroll lookup ───────────────────────────────────────────────────── */

  /**
   * Which of the sheet's names the manpower roster knows, and what payroll
   * exists for them.
   *
   * Asked for the whole sheet at once and before anything is clicked: a row
   * whose name is in nobody's roster is marked red on the sheet itself, which
   * cannot wait for someone to open a dialog. Keyed on the names rather than
   * on the rows so re-plotting the sheet doesn't refetch.
   */
  const payrollNames = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const w of workers) {
      const n = w.workerName.trim();
      if (!n || seen.has(costNameKey(n))) continue;
      seen.add(costNameKey(n));
      out.push(n);
    }
    return out;
  }, [workers]);

  const payrollLookupQuery = useQuery({
    queryKey: ["mcs-payroll-lookup", contractId, [...payrollNames].sort()],
    queryFn: async () => {
      const res = await fetch("/api/mcs/payroll-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: payrollNames, contractId }),
      });
      if (!res.ok) throw new Error("Failed to look up payroll");
      const body = (await res.json()) as { workers: PayrollWorkerLookup[] };
      return body.workers ?? [];
    },
    enabled: showPayrollImport && payrollNames.length > 0,
  });

  const payrollByName = useMemo(() => {
    const map = new Map<string, PayrollWorkerLookup>();
    for (const w of payrollLookupQuery.data ?? [])
      map.set(costNameKey(w.name), w);
    return map;
  }, [payrollLookupQuery.data]);

  const lookupFor = (name: string): PayrollWorkerLookup | null =>
    payrollByName.get(costNameKey(name)) ?? null;

  /** A name the roster has never heard of — the red case on the sheet. */
  const nameNotInSystem = (name: string): boolean => {
    if (!showPayrollImport || !name.trim()) return false;
    const hit = lookupFor(name);
    return hit != null && hit.manpowerId == null;
  };

  /* ── Cost estimate ───────────────────────────────────────────────────── */

  // Every worker who has been given a rate or an imported payroll month,
  // priced against the hours the sheet currently shows. Live on purpose:
  // correcting an hour moves a rate-priced cost with it, so what is offered
  // for acceptance is never stale.
  const liveCostLines: McsCostLine[] = useMemo(
    () => costLinesFor(workers, costInputs, costPicks, { month, year, dateFrom: hasCustomRange ? dateFrom : null }),
    [workers, costInputs, costPicks, month, year, hasCustomRange, dateFrom],
  );

  const costLocked = acceptedCost != null;
  // Once accepted the figures are the accepted ones, not a recompute. An hour
  // edited afterwards must not silently reprice what was already billed —
  // that is what Revise Cost is for.
  const costLines = costLocked ? acceptedCost.estimate.lines : liveCostLines;
  const costTotal = costLocked
    ? acceptedCost.estimate.total
    : round2(costLines.reduce((sum, l) => sum + l.total, 0));
  /** Whether the calculator has been used at all — what makes Total Cost show. */
  const costUsed = costLines.length > 0;

  // Restores the cost state a sheet came back with. Mirrors applyPreparedBy:
  // both read a freshly loaded sheet row, and both must clear cleanly when
  // there is no sheet, or the previous SRF's figures would linger.
  const applyCostState = (sheet: Record<string, unknown> | null) => {
    setSheetClaimSnapshot((sheet?.["claimSnapshot"] ?? null) as StoredClaimSnapshot | null);
    const estimate = (sheet?.["costEstimate"] ?? null) as McsCostEstimate | null;
    const acceptedAt = (sheet?.["costAcceptedAt"] ?? null) as string | null;
    setCostRevision(Number(sheet?.["costRevision"] ?? 0) || 0);
    setCostHistory(
      (sheet?.["costRevisionHistory"] as McsCostRevisionEntry[] | null) ?? [],
    );
    setAcceptedCost(
      estimate && acceptedAt
        ? {
            estimate,
            acceptedAt,
            acceptedByName:
              (sheet?.["costAcceptedByName"] as string | null) ?? null,
          }
        : null,
    );
    // The rates and the imported months come back too, so reopening either
    // dialog shows what was actually used rather than the defaults. A line is
    // sorted by its `source`; one saved before the payroll import existed has
    // none and is a rate line, which is what it always was.
    const inputs: Record<string, CostInput> = {};
    const picks: Record<string, CostPick> = {};
    for (const l of estimate?.lines ?? []) {
      if (l.source === "payroll" && l.payroll) {
        picks[costNameKey(l.workerName)] = {
          kind: "payroll",
          ...l.payroll,
          total: l.total,
          note: null,
        };
        continue;
      }
      if (l.source === "manual" && l.manual) {
        picks[costNameKey(l.workerName)] = {
          kind: "manual",
          manpowerId: null,
          ...l.manual,
          total: l.total,
        };
        continue;
      }
      inputs[costNameKey(l.workerName)] = {
        period: l.period ?? "normal",
        hourlyRate: l.hourlyRate,
        hoursPerDay: l.hoursPerDay,
        otMultiplier: l.otMultiplier,
        sunPhMultiplier: l.sunPhMultiplier,
      };
    }
    setCostInputs(inputs);
    setCostPicks(picks);
  };

  // Keeps the working estimate on the sheet so a reload does not lose it.
  // Best-effort: failing to save a not-yet-accepted figure should not
  // interrupt whoever is typing, and accepting sends the lines again anyway.
  const persistCost = async (
    inputs: Record<string, CostInput>,
    picks: Record<string, CostPick> = costPicks,
  ) => {
    try {
      const { id } = await ensureSheet();
      await fetch(`/api/mcs/${id}/cost`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: costLinesFor(workers, inputs, picks, { month, year, dateFrom: hasCustomRange ? dateFrom : null }) }),
      });
    } catch {
      // non-critical — the estimate is recomputed from the grid on next use
    }
  };

  const applyCost = (idx: number, input: CostInput) => {
    const name = workers[idx]?.workerName ?? "";
    if (!name.trim()) return;
    const next = { ...costInputs, [costNameKey(name)]: input };
    setCostInputs(next);
    setCalcWorkerIndex(null);
    void persistCost(next);
  };

  const clearCost = (idx: number) => {
    const name = workers[idx]?.workerName ?? "";
    const next = { ...costInputs };
    delete next[costNameKey(name)];
    setCostInputs(next);
    setCalcWorkerIndex(null);
    void persistCost(next);
  };

  /** Attach a month — imported or hand-keyed — the way a rate attaches. */
  const applyCostPick = (idx: number, pick: CostPick) => {
    const name = workers[idx]?.workerName ?? "";
    if (!name.trim()) return;
    const next = { ...costPicks, [costNameKey(name)]: pick };
    setCostPicks(next);
    setPayrollWorkerIndex(null);
    void persistCost(costInputs, next);
  };

  const clearCostPick = (idx: number) => {
    const name = workers[idx]?.workerName ?? "";
    const next = { ...costPicks };
    delete next[costNameKey(name)];
    setCostPicks(next);
    setPayrollWorkerIndex(null);
    void persistCost(costInputs, next);
  };

  /**
   * Accept the cost: lock it, and push the total onto the SRF's Stage 5 Cost.
   *
   * It does not touch the invoice. The invoice takes its line items from the
   * Final Claim when the MCS is approved, priced from the Schedule of Rates —
   * what the client is billed. This is what the work costs us, and the two sit
   * opposite each other in Stage 5 as Cost against Final Claim Amount.
   */
  const acceptCost = async () => {
    if (!costUsed) return;
    setAcceptingCost(true);
    try {
      const { id } = await ensureSheet();
      const res = await fetch(`/api/mcs/${id}/cost/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: liveCostLines }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Failed to accept the cost");
      applyCostState(body);
      if (contractId) {
        // Both the record itself (its Cost field just changed) and the sheet
        // list Stage 5 reads to know the cost is locked.
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
        await qc.invalidateQueries({ queryKey: ["mcs-cost", contractId] });
      }
      toast({
        title: "Final Cost accepted",
        description: `RM ${costMoney(Number(body?.costEstimate?.total ?? costTotal))} now shows as Cost in Stage 5. The cost is locked until revised.`,
      });
    } catch (err) {
      toast({
        title: "Error",
        description:
          err instanceof Error ? err.message : "Failed to accept the cost",
        variant: "destructive",
      });
    } finally {
      setAcceptingCost(false);
    }
  };

  /** Reopen an accepted cost, keeping what it said and why it was reopened. */
  const reviseCost = async () => {
    if (!sheetId) return;
    const reason = window.prompt(
      "Why is this cost being revised? The reason is kept with the previous figures.",
    );
    if (reason == null) return;
    if (reason.trim().length < 3) {
      toast({
        title: "A reason is required",
        description: "Say briefly why the cost is being reopened.",
        variant: "destructive",
      });
      return;
    }
    setAcceptingCost(true);
    try {
      const res = await fetch(`/api/mcs/${sheetId}/cost/revise`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Failed to revise the cost");
      applyCostState(body);
      if (contractId) {
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
        await qc.invalidateQueries({ queryKey: ["mcs-cost", contractId] });
      }
      toast({
        title: `Cost reopened as R${Number(body?.costRevision ?? costRevision + 1)}`,
        description:
          "The accepted figures are kept in the cost history. Accept again when the new ones are right.",
      });
    } catch (err) {
      toast({
        title: "Error",
        description:
          err instanceof Error ? err.message : "Failed to revise the cost",
        variant: "destructive",
      });
    } finally {
      setAcceptingCost(false);
    }
  };

  // Pre-fill letterhead metadata from the contract.
  useEffect(() => {
    if (!contractId) return;
    let active = true;
    fetch(`/api/contracts/${contractId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c: Record<string, unknown> | null) => {
        if (!active || !c) return;
        setMeta((m) => ({
          ...m,
          ctrNo: (c.ctrNumber as string) || m.ctrNo,
          srfNo: (c.srfReference as string) || m.srfNo,
          poNo: (c.poNo as string) || m.poNo,
          project: (c.description as string) || m.project,
          client: (c.client as string) || m.client,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [contractId]);

  // Mirror the drafts into the session store on every change, so whatever
  // unmounts this component next finds them again on the way back.
  useEffect(() => {
    saveOcrSession(contractId, { drafts: ocrDrafts, selected: selectedDraft }, sheetId ?? initialSheetId ?? "draft");
    if (migrateLegacyOcr) {
      try { sessionStorage.removeItem(ocrStoreKey(contractId)); } catch { /* Storage may be blocked. */ }
    }
  }, [ocrDrafts, selectedDraft, contractId, sheetId, initialSheetId, migrateLegacyOcr]);

  // Keep workersRef in sync so effects can read current workers without dep issues.
  useEffect(() => {
    workersRef.current = workers;
  }, [workers]);

  // Reset sheet only when period or contract changes — NOT on tab switches.
  // Switching to the OCR tab must not wipe the in-memory Manpower Control Sheet grid.
  useEffect(() => {
    if (contractId && !effectiveSorType) return;
    if (!skipAutoLoadRef.current) {
      setSheetId(null);
      setSignedBy(null);
      setWorkers(emptyWorkers());
      setClaimOverrides({});
      if (contractId && (activeTab === "mcs" || sharedClaim)) {
        autoLoadSheet(contractId, month, year);
      }
    }
    skipAutoLoadRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, year, contractId, effectiveSorType]);

  // When switching TO the Manpower Control Sheet tab, auto-load from server only if memory is empty.
  useEffect(() => {
    if (activeTab !== "mcs" || !contractId || !effectiveSorType) return;
    const hasData = workersRef.current.some((w) => w.workerName.trim());
    if (!hasData) {
      autoLoadSheet(contractId, month, year);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, effectiveSorType]);

  // A signed sheet's Prepared By name/position come from the signature
  // snapshot rather than from free typing, so they are mirrored into the
  // letterhead fields, which go read-only for as long as the signature holds.
  const applyPreparedBy = (sheet: Record<string, unknown> | null) => {
    const pb = preparedByFrom(sheet);
    setSignedBy(pb);
    if (pb) {
      setMeta((m) => ({
        ...m,
        preparedName: pb.name,
        preparedPos: pb.position ?? "",
      }));
    }
    return pb;
  };

  // Both Save and Sign write to a sheet row, so a sheet that has never been
  // saved has to be created first. `created` lets callers skip a redundant
  // PATCH — a fresh sheet already carries the current date range.
  const ensureSheet = async (): Promise<{ id: number; created: boolean }> => {
    if (!canWrite || mcsLockedRef.current) throw new Error("This Manpower Control Sheet is read-only.");
    if (sheetIdRef.current) return { id: sheetIdRef.current, created: false };
    const res = await fetch("/api/mcs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        month,
        year,
        ...(contractId ? { contractId } : {}),
        ...(hasCustomRange ? { dateFrom, dateTo } : {}),
      }),
    });
    const sh = await res.json();
    if (!res.ok) throw new Error(sh?.error || "Failed to create the sheet");
    sheetIdRef.current = sh.id;
    setSheetId(sh.id);
    onPeriodSaved?.({ id: sh.id, month, year, dateFrom: hasCustomRange ? dateFrom : null, dateTo: hasCustomRange ? dateTo : null });
    return { id: sh.id, created: true };
  };

  // Applies the signed-in user's own signature — the server takes the signer
  // from the session, so there is nothing here that could sign as anyone else.
  const signSheet = async () => {
    setSigning(true);
    try {
      const { id: sid } = await ensureSheet();
      const res = await fetch(`/api/mcs/${sid}/sign`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Failed to sign the sheet");
      const pb = applyPreparedBy(body);
      // The position is a snapshot of the signer's profile taken by the
      // server, so a blank one means the account itself has no job title on
      // file — say so, otherwise the empty Position box looks like a bug.
      toast({
        title: "Signed",
        description: pb?.position
          ? `Prepared By now reads ${pb.name} — ${pb.position}.`
          : `Signed as ${pb?.name ?? "you"}, but your account has no position on file — a super admin sets it under Account Profiles. Type it into the Position box to fill it in for this sheet only.`,
      });
    } catch (err) {
      toast({
        title: "Couldn't sign",
        description: err instanceof Error ? err.message : "Failed to sign",
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  const unsignSheet = async () => {
    if (!sheetId) return;
    setSigning(true);
    try {
      const res = await fetch(`/api/mcs/${sheetId}/sign`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok)
        throw new Error(body?.error || "Failed to remove the signature");
      setSignedBy(null);
      toast({
        title: "Signature removed",
        description: "The Prepared By box is editable again.",
      });
    } catch (err) {
      toast({
        title: "Couldn't remove signature",
        description: err instanceof Error ? err.message : "Failed to remove",
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  useEffect(() => {
    if (srfPeriodAppliedRef.current) return;
    if (initialMonth || initialYear) return; // an explicit period was passed in
    if (sheetId !== null) return; // a saved sheet already set the period
    const period = mcsPeriodFromSrf(srfDateStart, srfDateEnd, srfType);
    if (!period) return;
    srfPeriodAppliedRef.current = true;
    setMonth(period.month);
    setYear(period.year);
    setDateFrom(period.from);
    setDateTo(period.to);
  }, [srfDateStart, srfDateEnd, srfType, initialMonth, initialYear, sheetId]);

  const autoLoadSheet = async (cid: number, m: number, y: number) => {
    const requestId = ++loadRequestIdRef.current;
    setLoadingSheet(true);
    try {
      const res = await fetch(
        `/api/mcs?month=${m}&year=${y}&contractId=${cid}`,
      );
      if (!res.ok) throw new Error("Failed to load the sheet");
      if (requestId !== loadRequestIdRef.current) return;
      const availableSheets = await res.json();
      const selectedId = sheetIdRef.current ?? initialSheetId;
      const sheets = selectedId != null
        ? availableSheets.filter((sheet: { id: number }) => sheet.id === selectedId)
        : availableSheets;
      if (requestId !== loadRequestIdRef.current) return;
      let sid: number;
      let sheetDateFrom: string | null = null;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        sheetDateFrom = sheets[0].dateFrom ?? null;
        setDateFrom(sheets[0].dateFrom ?? "");
        setDateTo(sheets[0].dateTo ?? "");
        applyPreparedBy(sheets[0]);
        applyCostState(sheets[0]);
        setClaimOverrides(sheets[0].claimOverrides ?? {});
      } else {
        setSignedBy(null);
        applyCostState(null);
        // Opening a period only reads it. Save, Sign or Finalise creates it.
        setSheetId(null);
        setClaimOverrides({});
        setWorkers(emptyWorkers());
        return;
      }
      setSheetId(sid);
      const er = await fetch(`/api/mcs/${sid}/entries`);
      if (!er.ok) throw new Error("Failed to load the sheet entries");
      if (requestId !== loadRequestIdRef.current) return;
      const entries: Record<string, unknown>[] = await er.json();
      if (requestId !== loadRequestIdRef.current) return;
      setWorkers(
        padWorkers(
          placeWorkers(
            entries.map((e) => ({
              row: apiToRow(e, m, y, sheetDateFrom, isMonthlyManpower, isSamurSor),
              slot: e["rowIndex"] == null ? null : Number(e["rowIndex"]),
            })),
          ),
        ),
      );
    } catch {
      toast({
        title: "Error",
        description: "Failed to load Manpower Control Sheet",
        variant: "destructive",
      });
    } finally {
      if (requestId === loadRequestIdRef.current) setLoadingSheet(false);
    }
  };

  /**
   * Point the Manpower Control Sheet at a period, given as two ISO dates.
   *
   * `dateFrom`/`dateTo` are what the grid keys its columns by; `month`/`year`
   * still label the sheet and drive its save key, and they follow the period's
   * first day. Setting all four together is what makes the grid actually
   * redraw on the sheet's own dates.
   */
  const applyPeriodToGrid = (from: string, to: string) => {
    const start = new Date(from + "T00:00:00");
    if (Number.isNaN(start.getTime())) return;
    setDateFrom(from);
    setDateTo(to);
    setMonth(start.getMonth() + 1);
    setYear(start.getFullYear());
  };

  const processFile = useCallback(
    async (file: File) => {
      const isImage = file.type.startsWith("image/");
      const isPdf = file.type === "application/pdf";
      if (!isImage && !isPdf) {
        toast({
          title: "Invalid file",
          description: "Please upload an image (JPG, PNG, etc.) or a PDF file",
          variant: "destructive",
        });
        return;
      }

      if (ocrDrafts.length >= MAX_OCR_DRAFTS) {
        toast({
          title: `${MAX_OCR_DRAFTS} timesheets already loaded`,
          description:
            "Add these to the Manpower Control Sheet (or remove some) before uploading more.",
          variant: "destructive",
        });
        return;
      }

      // A PDF becomes one image per page; an image is its own single page.
      let pages: File[];
      let totalPages = 1;
      try {
        if (isPdf) {
          const rendered = await pdfPagesToImages(file);
          pages = rendered.images;
          totalPages = rendered.totalPages;
        } else {
          pages = [file];
        }
      } catch {
        toast({
          title: "Couldn't read PDF",
          description: "The PDF may be corrupted or password-protected",
          variant: "destructive",
        });
        return;
      }
      if (pages.length === 0) {
        toast({
          title: "Nothing to read",
          description: "That PDF has no pages this app could render.",
          variant: "destructive",
        });
        return;
      }

      // The first page is what the preview shows — it is also proof of what
      // was actually sent, which is the fastest way to see a PDF that came
      // out blank.
      setPreviewUrl(URL.createObjectURL(pages[0]!));
      setUploading(true);
      // The period the editor is on decides the weekday of every row, and so
      // which hours are Normal, OT or Sun/PH. It is sent with the image: the
      // rules are applied server-side against this calendar, never against
      // whatever date the model thought it saw on the paper.
      const selectedMonth = month;
      const selectedYear = year;
      // Set by the reader below: whether the period came off the paper, which
      // is the only case where the grid should follow it.
      let detectedPeriod = false;
      // Rows the reading returned under a day the period could not place.
      const unplacedRows: string[] = [];
      // How the close-up strips went, page by page, for the result message.
      const stripNotes: string[] = [];

      const readPage = async (img: File): Promise<OcrDraft[]> => {
        const fd = new FormData();
        fd.append("image", img);
        for (const strip of await stripsForOcr(img)) fd.append("strips", strip);
        fd.append("month", String(selectedMonth));
        fd.append("year", String(selectedYear));
        fd.append("kind", ocrKind);
        // Both ends, or neither: one alone cannot resolve a day number that
        // restarts partway through the sheet.
        if (hasCustomRange && dateFrom && dateTo) {
          fd.append("dateFrom", dateFrom);
          fd.append("dateTo", dateTo);
        }
        const res = await fetch("/api/timesheets/ocr", {
          method: "POST",
          credentials: "include",
          body: fd,
        });
        // A proxy timeout or a restarting server answers with HTML, not
        // JSON; say what came back rather than "could not be read".
        const text = await res.text();
        let json: Record<string, unknown>;
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error(
            `server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ""}${text ? `: ${text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)}` : ""}`,
          );
        }
        if (!res.ok)
          throw new Error(
            `${(json.error as string) || "OCR failed"} (${res.status})`,
          );
        if (json.rules) setOcrRules(json.rules as typeof ocrRules);
        if (typeof json.stripNote === "string") stripNotes.push(json.stripNote);
        const data = json.data as {
          periodFrom: string;
          periodTo: string;
          periodSource: "editor" | "sheet" | "month";
          sheetMonth: number;
          sheetYear: number;
          sheetPeriodFrom: string | null;
          sheetPeriodTo: string | null;
          unplacedDays?: string[];
          workers?: {
            workerName: string;
            position: string;
            days: Record<string, OcrDay>;
          }[];
        };
        detectedPeriod = data.periodSource === "sheet";
        if (data.unplacedDays?.length)
          unplacedRows.push(...data.unplacedDays);
        // What the sheet says about itself, whichever form it took.
        setSheetPeriod({
          month: data.sheetMonth || 0,
          year: data.sheetYear || 0,
          from: data.sheetPeriodFrom,
          to: data.sheetPeriodTo,
          usedFrom: data.periodFrom,
          usedTo: data.periodTo,
          source: data.periodSource,
        });
        // Columns come from the period the server resolved — which is the
        // sheet's own dates whenever it states them.
        const start = new Date(data.periodFrom + "T00:00:00");
        const totalDays = periodDayCount(data.periodFrom, data.periodTo);
        return (Array.isArray(data.workers) ? data.workers : []).map((w) => {
          const draftDays: OcrDraft["days"] = {};
          for (let d = 1; d <= totalDays; d++) {
            const v = w.days?.[String(d)];
            draftDays[d] = v
              ? { ...emptyOcrDay(v.dayType), ...v }
              : emptyOcrDay(
                  dayTypeOf(
                    new Date(
                      start.getFullYear(),
                      start.getMonth(),
                      start.getDate() + (d - 1),
                    ),
                  ),
                );
          }
          return {
            workerName: w.workerName || "",
            position: w.position || "",
            month: start.getMonth() + 1,
            year: start.getFullYear(),
            periodFrom: data.periodFrom,
            periodTo: data.periodTo,
            days: draftDays,
          };
        });
      };

      try {
        // Pages are read one at a time rather than at once: a five-page PDF
        // firing five concurrent vision calls is what rate limits are for.
        const found: OcrDraft[] = [];
        const pageErrors: number[] = [];
        const pageErrorReasons: string[] = [];
        for (let i = 0; i < pages.length; i++) {
          try {
            found.push(...(await readPage(pages[i]!)));
          } catch (pageErr) {
            // One unreadable page must not discard the pages that did work.
            pageErrors.push(i + 1);
            pageErrorReasons.push(
              `page ${i + 1}: ${pageErr instanceof Error ? pageErr.message : String(pageErr)}`,
            );
          }
        }
        if (found.length === 0) {
          throw new Error(
            pageErrors.length
              ? `No workers detected — ${pageErrorReasons.join("; ")}`
              : "No workers detected in the image",
          );
        }
        // Never past the session cap, and never silently: dropping a worker
        // the image really contained would lose a person's whole month.
        const room = MAX_OCR_DRAFTS - ocrDrafts.length;
        const kept = found.slice(0, room);
        const dropped = found.length - kept.length;
        setOcrDrafts((prev) => [...prev, ...kept]);

        // The Manpower Control Sheet follows the paper. Where the timesheet
        // states the period it covers, the grid adopts those dates rather than
        // asking — its columns are that sheet's days, and leaving them on the
        // record's own month is what plotted a July sheet onto March.
        const first = kept[0];
        if (first && detectedPeriod) {
          applyPeriodToGrid(first.periodFrom, first.periodTo);
        }

        const notes: string[] = [];
        if (totalPages > pages.length)
          notes.push(
            `only the first ${pages.length} of ${totalPages} pages were read`,
          );
        if (pageErrors.length)
          notes.push(pageErrorReasons.join("; "));
        if (unplacedRows.length)
          notes.push(
            `${unplacedRows.length} row(s) could not be placed on a date (${unplacedRows.slice(0, 5).join(", ")})`,
          );
        if (dropped)
          notes.push(
            `${dropped} worker(s) not loaded — the ${MAX_OCR_DRAFTS}-timesheet limit was reached`,
          );
        toast({
          title: "OCR complete",
          description: `Extracted ${kept.length} worker(s) from ${pages.length} page(s)${notes.length ? ` — ${notes.join("; ")}` : ""}${stripNotes.length ? ` (${stripNotes.join("; ")})` : ""}`,
          variant: notes.length ? "destructive" : undefined,
        });
      } catch (err: unknown) {
        toast({
          title: "OCR failed",
          description: err instanceof Error ? err.message : "OCR failed",
          variant: "destructive",
        });
      } finally {
        setUploading(false);
      }
    },
    [toast, month, year, ocrDrafts.length, hasCustomRange, dateFrom, ocrKind],
  );

  const processFiles = useCallback(
    (files: FileList | File[]) => {
      for (const file of Array.from(files)) processFile(file);
    },
    [processFile],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) processFiles(e.target.files);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) processFiles(e.dataTransfer.files);
  };

  /**
   * Ctrl+V (Cmd+V) a screenshot straight onto the OCR Upload tab.
   *
   * Listens on the whole page while that tab is open, so there is nothing to
   * click first. Only a clipboard that holds an image is taken; pasting text
   * into a field (a name, a time) is left alone. A pasted image has no file
   * name, so it is given one with the time it was pasted.
   */
  useEffect(() => {
    if (activeTab !== "upload") return;
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const images = items
        .filter((it) => it.kind === "file" && it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter((f): f is File => f != null)
        .map(
          (f, i) =>
            new File(
              [f],
              `pasted-${new Date().toISOString().replace(/[:.]/g, "-")}-${i + 1}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`,
              { type: f.type },
            ),
        );
      if (images.length === 0) return;
      e.preventDefault();
      processFiles(images);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [activeTab, processFiles]);

  const updateDraftField = (
    idx: number,
    field: "workerName" | "position",
    val: string,
  ) => {
    setOcrDrafts((prev) =>
      prev.map((d, i) => (i === idx ? { ...d, [field]: val } : d)),
    );
  };

  /**
   * Re-derive the selected worker's hours from whatever times are on screen.
   *
   * Runs on blur after a time is corrected. It asks the server rather than
   * splitting the hours here: Saturday's six-hour cap, the lunch deduction and
   * the public-holiday list have one implementation, and a silent second copy
   * in the browser is how the two would come to disagree. A failure leaves the
   * typed time in place and says so — it never invents hours.
   */
  const recomputeDays = async () => {
    const draft = ocrDrafts[selectedDraft];
    if (!draft) return;
    const days: Record<
      string,
      Pick<
        OcrDay,
        "timeIn" | "timeOut" | "writtenNormal" | "writtenOt" | "writtenSunPh" | "otCrossedOut"
      >
    > = {};
    for (const [d, v] of Object.entries(draft.days)) {
      if (v.timeIn == null && v.timeOut == null) continue;
      // The sheet's own figures and crossed out mark go back with the times,
      // so a corrected row is cross checked again rather than losing its flags.
      days[d] = {
        timeIn: v.timeIn,
        timeOut: v.timeOut,
        writtenNormal: v.writtenNormal ?? null,
        writtenOt: v.writtenOt ?? null,
        writtenSunPh: v.writtenSunPh ?? null,
        otCrossedOut: v.otCrossedOut === true,
      };
    }
    try {
      const res = await fetch("/api/timesheets/hours", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          month: draft.month,
          year: draft.year,
          kind: ocrKind,
          // The draft's own period, so a corrected time lands on the date it
          // came from whatever the editor happens to be set to.
          ...(draft.periodFrom && draft.periodTo
            ? { dateFrom: draft.periodFrom, dateTo: draft.periodTo }
            : {}),
          days,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not recalculate");
      const recomputed = json.days as Record<string, OcrDay>;
      setOcrDrafts((prev) =>
        prev.map((pd, pi) => {
          if (pi !== selectedDraft) return pd;
          const next = { ...pd.days };
          for (const [d, v] of Object.entries(recomputed)) {
            const key = Number(d);
            // The confidence rating belongs to the OCR's reading, not to the
            // arithmetic — a corrected time keeps whatever the model said
            // about how clearly it could see the row.
            next[key] = { ...v, confidence: next[key]?.confidence ?? null };
          }
          return { ...pd, days: next };
        }),
      );
    } catch (err: unknown) {
      toast({
        title: "Could not recalculate the hours",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    }
  };

  const removeDraft = (idx: number) => {
    setOcrDrafts((prev) => prev.filter((_, i) => i !== idx));
    setSelectedDraft((s) => (s >= idx && s > 0 ? s - 1 : s));
  };

  const addAllOcrToMCS = () => {
    if (ocrDrafts.length === 0) return;
    const newWorkers: WorkerRow[] = ocrDrafts.map((draft) => {
      const days: Record<number, DayData> = {};
      // The sheet that was read decides how many columns it fills.
      const totalDays =
        periodDayCount(draft.periodFrom, draft.periodTo) ||
        new Date(draft.year, draft.month, 0).getDate();
      for (let d = 1; d <= totalDays; d++) {
        const v = draft.days[d];
        const normal = v?.normal ?? null;
        // Same rule as the review table: the resolved date wins over the
        // column index, so a full Saturday counts as one working day on the
        // date it actually is.
        const dow = (
          v?.date
            ? new Date(v.date + "T00:00:00")
            : periodDateFor(d, draft.month, draft.year, draft.periodFrom || null)
        ).getDay();
        // The server decided the day mark from the times (lib/timesheetHours.ts).
        // A draft saved before it did so has no workingDay field and is read
        // the way the sheet reads a stored day back.
        const wd = isSamurSor
          ? null
          : v && v.workingDay !== undefined
            ? v.workingDay === 1
              ? 1
              : dow === 0
                ? 0
                : null
            : computeWorkingDay(normal, dow, isMonthlyManpower);
        days[d] = {
          workingDay: wd,
          normal: wd ? null : normal,
          ot: v?.ot == null ? null : round2(v.ot),
          ...(isSamurSor ? samurOvertimeHours(v?.sunPh, v?.isPublicHoliday === true || v?.dayType === "holiday") : { sunPh: v?.sunPh == null ? null : round2(v.sunPh) }),
        };
      }
      const sorItemId = matchSorId(draft.position, positionOptions);
      return {
        workerName: draft.workerName || "",
        position: draft.position || "",
        qty: "",
        sorItemId,
        days,
      };
    });
    setWorkers((prev) => {
      const copy = prev.slice();
      for (const nw of newWorkers) {
        // A worker already on the sheet is UPDATED, not added again. The
        // drafts now stay after being applied, so this button can be pressed
        // twice — correcting a time and re-applying has to replace that
        // person's row rather than put a second copy of them on the sheet.
        const key = nw.workerName.trim().toLowerCase();
        const existing = key
          ? copy.findIndex((w) => w.workerName.trim().toLowerCase() === key)
          : -1;
        if (existing !== -1) {
          // Keep whatever was typed into the row by hand — the quantity, and
          // an SoR position picked manually where the draft matched nothing.
          copy[existing] = {
            ...copy[existing]!,
            position: nw.position || copy[existing]!.position,
            sorItemId: nw.sorItemId ?? copy[existing]!.sorItemId,
            days: nw.days,
          };
          continue;
        }
        const blank = copy.findIndex((w) => !w.workerName.trim());
        if (blank === -1) copy.push(nw);
        else copy[blank] = nw;
      }
      return padWorkers(copy);
    });
    // The grid must be on the same period as the reading being plotted onto
    // it, or column 1 is not the same day in both.
    const plotted = ocrDrafts[0];
    if (
      plotted?.periodFrom &&
      plotted.periodTo &&
      (dateFrom !== plotted.periodFrom || dateTo !== plotted.periodTo)
    ) {
      applyPeriodToGrid(plotted.periodFrom, plotted.periodTo);
    }
    const count = ocrDrafts.length;
    // The results stay. Applying them to the sheet is not a decision to throw
    // away the reading they came from — the paper is still the source, and a
    // time corrected afterwards has to be re-appliable. Only Discard all
    // clears them.
    const appliedAt = Date.now();
    setOcrDrafts((prev) => prev.map((d) => ({ ...d, appliedAt })));
    skipAutoLoadRef.current = true;
    setActiveTab("mcs");
    toast({
      title: "Added to Manpower Control Sheet",
      description: `${count} worker(s) plotted. The OCR results stay on the Upload tab until you discard them — correct a time there and press Add again to update the sheet.`,
    });
  };

  const loadSheet = async () => {
    setLoadingSheet(true);
    try {
      const contractFilter = contractId ? `&contractId=${contractId}` : "";
      const res = await fetch(
        `/api/mcs?month=${month}&year=${year}${contractFilter}`,
      );
      if (!res.ok) throw new Error("Failed to load the sheet");
      const availableSheets = await res.json();
      const selectedId = sheetIdRef.current ?? initialSheetId;
      const sheets = selectedId != null
        ? availableSheets.filter((sheet: { id: number }) => sheet.id === selectedId)
        : availableSheets;
      let sid: number;
      let sheetDateFrom: string | null = null;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        setSheetId(sid);
        sheetDateFrom = sheets[0].dateFrom ?? null;
        setDateFrom(sheets[0].dateFrom ?? "");
        setDateTo(sheets[0].dateTo ?? "");
        applyPreparedBy(sheets[0]);
        applyCostState(sheets[0]);
        setClaimOverrides(sheets[0].claimOverrides ?? {});
      } else {
        setSignedBy(null);
        applyCostState(null);
        setSheetId(null);
        setClaimOverrides({});
        setWorkers(emptyWorkers());
        return;
      }
      const er = await fetch(`/api/mcs/${sid}/entries`);
      if (!er.ok) throw new Error("Failed to load the sheet entries");
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(
        padWorkers(
          placeWorkers(
            entries.map((e) => ({
              row: apiToRow(e, month, year, sheetDateFrom, isMonthlyManpower, isSamurSor),
              slot: e["rowIndex"] == null ? null : Number(e["rowIndex"]),
            })),
          ),
        ),
      );
    } catch {
      toast({
        title: "Error",
        description: "Failed to load Manpower Control Sheet",
        variant: "destructive",
      });
    } finally {
      setLoadingSheet(false);
    }
  };

  /**
   * Save the sheet. Resolves true when every write landed — Finalise saves
   * first and only submits the Final Claim if this succeeded. `quiet` skips
   * the success toast (Finalise shows its own).
   */
  const saveSheet = async (opts?: { quiet?: boolean }): Promise<boolean> => {
    const failed = async (res: Response) => {
      if (res.ok) return;
      const body = await res.json().catch(() => null);
      throw new Error(body?.error || `Save failed (${res.status})`);
    };
    setSaving(true);
    try {
      const { id: sid, created } = await ensureSheet();
      if (!created && hasCustomRange) {
        // Persist date range changes on existing sheet
        await failed(
          await fetch(`/api/mcs/${sid}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dateFrom, dateTo }),
          }),
        );
      }
      for (const [idx, w] of workers.entries()) {
        if (!w.workerName.trim()) {
          if (w.id) {
            await failed(await fetch(`/api/mcs/${sid}/entries/${w.id}`, { method: "DELETE" }));
            delete w.id;
          }
          continue;
        }
        const body = rowToApiBody(
          w,
          month,
          year,
          hasCustomRange ? dateFrom : null,
          idx,
        );
        if (w.id) {
          await failed(
            await fetch(`/api/mcs/${sid}/entries/${w.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
          );
        } else {
          const res = await fetch(`/api/mcs/${sid}/entries`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          await failed(res);
          const created = await res.json();
          w.id = created.id;
        }
      }
      const savedOverrides = isSamurSor ? {} : persistedClaimOverrides(workers, claimOverrides);
      await failed(await fetch(`/api/mcs/${sid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimOverrides: savedOverrides }),
      }));
      setClaimOverrides(savedOverrides);
      setWorkers([...workers]);
      onPeriodSaved?.({ id: sid, month, year, dateFrom: hasCustomRange ? dateFrom : null, dateTo: hasCustomRange ? dateTo : null });
      if (usesMcsStage) onMcsStageChange?.({ mcsDocStatus: "", mcsApproved: false, cwcApproval: "" });
      if (!opts?.quiet)
        toast({
          title: "Saved",
          description: "Manpower Control Sheet saved to database",
        });
      return true;
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to save",
        variant: "destructive",
      });
      return false;
    } finally {
      setSaving(false);
      // A failed save may already have written some entries. Refresh the
      // derived CWC date from what actually reached the database as well.
      if (contractId) await qc.invalidateQueries({ queryKey: ["mcs-completion-date", contractId] });
      // Saving a finalised Fixed SoR MCS sends it back to Draft.
      if (usesMcsStage && contractId) {
        await qc.invalidateQueries({ queryKey: mcsStageKey(contractId) });
      }
    }
  };

  // Opens the picker and loads eligible (HR-verified AND locked)
  // timesheets for this sheet's own contract only — never across
  // contracts, matching how MCS itself is already scoped.
  const openVerifiedPicker = async () => {
    if (!contractId) {
      toast({
        title: "No contract linked",
        description: "This sheet needs to be linked to a contract first.",
        variant: "destructive",
      });
      return;
    }
    setVerifiedPickerOpen(true);
    setLoadingVerified(true);
    try {
      const res = await fetch(
        `/api/manpower-timesheets/verified-eligible?contractId=${contractId}`,
      );
      const rows = await res.json();
      setVerifiedEligible(Array.isArray(rows) ? rows : []);
    } catch {
      toast({
        title: "Error",
        description: "Failed to load verified timesheets",
        variant: "destructive",
      });
    } finally {
      setLoadingVerified(false);
    }
  };

  // Pulls one verified timesheet's entries into a normal, editable
  // WorkerRow — after this, it's the same as any hand-entered row, no
  // lock, no special marker, saved through the exact same saveSheet flow.
  const addVerifiedTimesheet = async (periodId: number) => {
    setAddingVerifiedId(periodId);
    try {
      const res = await fetch(`/api/manpower-timesheets/${periodId}/for-mcs`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "Failed to load this timesheet");
      }
      const data: {
        workerName: string;
        position: string | null;
        dateStart: string;
        dateEnd: string;
        entries: {
          date: string;
          normalHours: string | null;
          normalOtHours: string | null;
          sunPhOtHours: string | null;
          isPublicHoliday?: boolean;
        }[];
      } = await res.json();

      // The sheet follows the timesheet's own dates — but only when this
      // is the first real data going into an otherwise-empty sheet.
      // Adding a second worker to a sheet that already has one shouldn't
      // silently shift dates out from under existing rows.
      const sheetIsEmpty = workers.every((w) => !w.workerName.trim());
      if (sheetIsEmpty) {
        setDateFrom(data.dateStart);
        setDateTo(data.dateEnd);
      }
      const basisDateFrom = sheetIsEmpty ? data.dateStart : dateFrom || null;

      const days: Record<number, DayData> = {};
      for (const e of data.entries) {
        const entryDate = new Date(e.date + "T00:00:00");
        let dayNum: number;
        if (basisDateFrom) {
          const base = new Date(basisDateFrom + "T00:00:00");
          dayNum =
            Math.round(
              (entryDate.getTime() - base.getTime()) / (24 * 60 * 60 * 1000),
            ) + 1;
        } else {
          dayNum = entryDate.getDate();
        }
        if (dayNum < 1 || dayNum > 31) continue;
        const normal =
          e.normalHours != null ? round2(Number(e.normalHours)) : null;
        const wd = isSamurSor ? null : computeWorkingDay(
          normal,
          entryDate.getDay(),
          isMonthlyManpower,
        );
        days[dayNum] = {
          workingDay: wd,
          normal: wd ? null : normal,
          ot: e.normalOtHours != null ? round2(Number(e.normalOtHours)) : null,
          ...(isSamurSor ? samurOvertimeHours(e.sunPhOtHours, e.isPublicHoliday === true) : { sunPh: e.sunPhOtHours != null ? round2(Number(e.sunPhOtHours)) : null }),
        };
      }

      const newRow: WorkerRow = {
        workerName: data.workerName,
        position: data.position || "",
        qty: "",
        sorItemId: null,
        days,
      };

      setWorkers((prev) => {
        const next = [...prev];
        const emptyIdx = next.findIndex((w) => !w.workerName.trim());
        if (emptyIdx >= 0) next[emptyIdx] = newRow;
        else next.push(newRow);
        // Re-pad so the grid stays a whole number of pages when this pushes
        // past the last slot.
        return padWorkers(next);
      });

      setVerifiedPickerOpen(false);
      toast({
        title: "Added",
        description: `${data.workerName}'s verified timesheet was pulled in — remember to save the sheet.`,
      });
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to add",
        variant: "destructive",
      });
    } finally {
      setAddingVerifiedId(null);
    }
  };

  // The Final Claim Amount shown in Stage 5 only ever comes from here. Entry
  // writes above no longer auto-persist mcsClaimValue, because the panel below
  // supports manual per-line count overrides that only exist in this component's
  // state — accepting is how the reviewed total (overrides included) reaches
  // the database and becomes what Stage 5 displays.
  // Maps the Final Claim panel's row labels to the rate-type vocabulary the
  // Invoice Line Items table (ProposalTable) already uses, and the matching
  // duration unit for each.
  const RATE_TYPE_MAP: Record<
    string,
    { rateType: string; durationUnit: string; codeKey: keyof SorRow }
  > = {
    Month: {
      rateType: "Month",
      durationUnit: "Month",
      codeKey: "monthlyRateCode",
    },
    "Normal Days": {
      rateType: "Daily Normal",
      durationUnit: "Day",
      codeKey: "dailyNormalCode",
    },
    "Normal Hours": {
      rateType: "Hourly Normal",
      durationUnit: "Hours",
      codeKey: "hourlyNormalCode",
    },
    "Normal OT Hours": {
      rateType: "OT Normal",
      durationUnit: "Hours",
      codeKey: "otHourlyNormalCode",
    },
    "Sun/PH OT Hours": {
      rateType: "OT Sun/PH",
      durationUnit: "Hours",
      codeKey: "otHourlySundayCode",
    },
  };

  const acceptClaim = async (opts?: { quiet?: boolean }): Promise<boolean> => {
    const savedSheetId = sheetIdRef.current;
    if (!savedSheetId) return false;
    setAcceptingClaim(true);
    try {
      // One line per worker per rate variant, including zero-count ones —
      // matches the quotation document's pattern of always listing all 5
      // rate rows per position, showing "-" for the ones not actually used.
      const lines = claimRows.flatMap((r) =>
        r.visibleSubRows.map((s) => {
          // A Direct SoR line already names its own rate type, item code and
          // unit, so it goes straight through; only the fixed rate types need
          // translating into the vocabulary ProposalTable uses.
          const mapped = RATE_TYPE_MAP[s.label] ?? {
            rateType: s.label,
            durationUnit: "",
            codeKey: undefined as unknown as keyof SorRow,
          };
          const fixedItemCode =
            mapped.codeKey && r.sor ? r.sor[mapped.codeKey] : null;
          const itemCode = isDirectSor ? s.itemCode : fixedItemCode;
          return {
            workerName: r.workerName,
            parentPosition: r.resolvedName || r.autoName || r.position || "",
            itemCode: itemCode ? String(itemCode) : null,
            rateType: isDirectSor ? s.label : mapped.rateType,
            qty: 1,
            uom: "Pax",
            duration: s.count,
            durationUnit: isDirectSor
              ? (s.durationUnit ?? "")
              : mapped.durationUnit,
            unitPrice: s.rateNum,
          };
        }),
      );

      const res = await fetch(`/api/mcs/${savedSheetId}/accept-claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: claimTotal, lines, claimOverrides: isSamurSor ? {} : persistedClaimOverrides(workers, claimOverrides) }),
      });
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // response wasn't JSON — keep the generic status message
        }
        throw new Error(message);
      }
      const accepted = await res.json();
      setSheetClaimSnapshot({ value: claimTotal, lines });
      onMcsStageChange?.(accepted);
      // Includes the ticket, invoice eligibility, stage badges and SRF totals.
      await qc.invalidateQueries();
      if (!opts?.quiet) toast({
        title: usesMcsStage ? "Manpower Control Sheet finalised" : "Final Claim accepted",
        description: usesMcsStage
          ? `Combined Final Claim RM ${Number(accepted.mcsClaimValue).toLocaleString("en-MY", { minimumFractionDigits: 2 })} saved. Approve it to lock the sheet and release it to the invoice.`
          : `RM ${claimTotal.toLocaleString("en-MY", { minimumFractionDigits: 2 })} now reflected in Stage 5. The invoice takes it through Import once approved.`,
      });
      return true;
    } catch (err) {
      toast({
        title: "Error",
        description:
          err instanceof Error ? err.message : "Failed to accept Final Claim",
        variant: "destructive",
      });
      return false;
    } finally {
      setAcceptingClaim(false);
    }
  };

  useImperativeHandle(controllerRef, () => ({
    save: () => saveSheet({ quiet: true }),
    accept: () => acceptClaim({ quiet: true }),
  }));

  useEffect(() => {
    onClaimChange?.({
      rows: claimRows, options: positionOptions, total: claimTotal,
      cost: costUsed ? costTotal : null,
      supported: usesMcsStage, isSamur: isSamurSor, readOnly: mcsReadOnly,
      loading: loadingSheet || saving || acceptingClaim,
      error: samurPreview.error, dateFrom: dateFrom || null, dateTo: dateTo || null, month, year,
      setSor: setWorkerSor,
      setQuantity: (key, value) => setClaimOverrides((previous) => ({ ...previous, [key]: round2(value) })),
    });
    // The callbacks above use stable state setters; publish when their data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimRows, positionOptions, claimTotal, costUsed, costTotal, usesMcsStage, isSamurSor,
    mcsReadOnly, loadingSheet, saving, acceptingClaim, samurPreview.error, dateFrom, dateTo, month, year]);

  const clearSheet = async () => {
    if (!sheetId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/mcs/${sheetId}`, { method: "DELETE" });
      const result = await res.json().catch(() => null);
      if (!res.ok) throw new Error(result?.error || "Failed to discard the sheet");
      sheetIdRef.current = null;
      setSheetId(null);
      setSignedBy(null);
      applyCostState(null);
      setWorkers(emptyWorkers());
      onPeriodCleared?.();
      setClaimOverrides({});
      await qc.invalidateQueries();
      toast({
        title: "Cleared",
        description: "Manpower Control Sheet discarded",
      });
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to clear sheet",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteWorker = async (idx: number) => {
    const w = workers[idx];
    if (w.id && sheetId) {
      await fetch(`/api/mcs/${sheetId}/entries/${w.id}`, { method: "DELETE" });
      if (contractId) {
        await qc.invalidateQueries({ queryKey: getGetContractQueryKey(contractId) });
        await qc.invalidateQueries({ queryKey: ["mcs-completion-date", contractId] });
      }
    }
    setWorkers((prev) =>
      prev.map((row, i) => (i === idx ? emptyWorker() : row)),
    );
  };

  /**
   * Delete a whole page — any page, not only an empty last one.
   *
   * Saved rows have to go from the server too: `saveSheet` only upserts the
   * workers it can still see, so dropping a saved row from local state alone
   * would leave its entry on the sheet and it would reappear on the next
   * load. That is why removing a page used to be offered only while the last
   * one was blank; deleting the entries first is what lifts that restriction.
   */
  const deletePage = async (pageIdx: number) => {
    const start = pageIdx * WORKERS_PER_PAGE;
    const slice = workers.slice(start, start + WORKERS_PER_PAGE);
    const named = slice.filter((w) => w.workerName.trim());
    if (
      named.length > 0 &&
      !window.confirm(
        `Delete page ${pageIdx + 1}? ${named.length} worker${
          named.length === 1 ? "" : "s"
        } on it will be removed from this sheet.`,
      )
    )
      return;

    try {
      for (const w of slice) {
        if (w.id && sheetId)
          await fetch(`/api/mcs/${sheetId}/entries/${w.id}`, {
            method: "DELETE",
          });
      }
      if (contractId) {
        await qc.invalidateQueries({ queryKey: getGetContractQueryKey(contractId) });
        await qc.invalidateQueries({ queryKey: ["mcs-completion-date", contractId] });
      }
      const next =
        pagesFor(workers.length) <= 1
          ? workers
          : [
              ...workers.slice(0, start),
              ...workers.slice(start + WORKERS_PER_PAGE),
            ];
      setWorkers(next);
      // Everything below the deleted page has moved up, but the slots
      // stored against those rows still point at where they used to sit —
      // reloading before the next save would put a page-sized hole back
      // in the sheet. Restamp them now.
      if (sheetId) {
        for (const [idx, w] of next.entries()) {
          if (!w.id || !w.workerName.trim()) continue;
          await fetch(`/api/mcs/${sheetId}/entries/${w.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              rowToApiBody(
                w,
                month,
                year,
                hasCustomRange ? dateFrom : null,
                idx,
              ),
            ),
          });
        }
      }
      toast({ title: `Page ${pageIdx + 1} deleted` });
    } catch {
      toast({
        title: "Error",
        description: "Failed to delete the page",
        variant: "destructive",
      });
    }
  };

  const updateWorkerField = (
    idx: number,
    field: "workerName" | "position" | "qty",
    val: string,
  ) => {
    setWorkers((prev) =>
      prev.map((w, i) => (i === idx ? { ...w, [field]: val } : w)),
    );
  };

  const updateSamurDayValue = (workerIdx: number, day: number, value: string) => {
    setWorkers((prev) =>
      prev.map((worker, idx) =>
        idx === workerIdx
          ? { ...worker, samurDayValues: { ...worker.samurDayValues, [day]: value } }
          : worker,
      ),
    );
  };

  const updateDayCell = (
    workerIdx: number,
    day: number,
    type: "normal" | "ot" | "sunPh" | "ph" | "workingDay",
    val: string,
  ) => {
    setWorkers((prev) =>
      prev.map((w, i) => {
        if (i !== workerIdx) return w;
        const dd = {
          ...(w.days[day] ?? {
            workingDay: null,
            normal: null,
            ot: null,
            sunPh: null,
          }),
        };
        const raw = val === "" ? null : Number(val);
        if (raw != null && (!Number.isFinite(raw) || (isSamurSor && raw < 0))) return w;
        // Nothing on this sheet means anything past two decimals, so a typed
        // figure is held to the same precision as a derived one.
        const num = raw == null ? null : round2(raw);
        if (type === "normal") {
          dd.normal = num;
          if (isSamurSor) dd.workingDay = null;
        } else if (type === "workingDay") {
          dd.workingDay = num;
          // Any working day — a whole one or a Monthly Manpower fraction —
          // already stands for that day's Normal hours. Leaving hours beside
          // it would have the claim bill the same time twice.
          if (num != null && num > 0) dd.normal = null;
        } else {
          dd[type] = num;
        }
        return { ...w, days: { ...w.days, [day]: dd } };
      }),
    );
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const title = `Daily Manpower Timesheet — ${monthLabel} ${yearLabel}`;
    const headers = ["No.", "Name", "Position", "QTY"];
    for (const pd of periodDays)
      headers.push(
        `${pd.label}\n${isSamurSor ? "Entry" : "D"}`,
        `${pd.label}\nHN`,
        `${pd.label}\nOTN`,
        `${pd.label}\nOTS`,
        ...(isSamurSor ? [`${pd.label}\nOTPH`] : []),
      );
    headers.push(
      ...(isSamurSor ? [] : ["Total Days"]),
      "Total OT/hour N",
      "Total OT/hour OT",
      isSamurSor ? "Total OT Sunday Hours" : "Total OT/hour S",
      ...(isSamurSor ? ["Total OT PH Hours"] : []),
    );
    const rows: (string | number | null)[][] = [[title], [], headers];
    workers.forEach((w, i) => {
      if (!w.workerName.trim()) return;
      const s = sumsForWorker(w);
      const row: (string | number | null)[] = [
        i + 1,
        w.workerName,
        w.position,
        w.qty ?? "",
      ];
      for (const pd of periodDays) {
        const day = w.days[pd.day];
        row.push(
          isSamurSor ? w.samurDayValues?.[pd.day] ?? null : day?.workingDay ?? null,
          day?.normal ?? null,
          day?.ot ?? null,
          day?.sunPh ?? null,
          ...(isSamurSor ? [day?.ph ?? null] : []),
        );
      }
      row.push(
        ...(isSamurSor ? [] : [s.workingDays || null]),
        s.normal || null,
        s.ot || null,
        s.sunPh || null,
        ...(isSamurSor ? [s.ph || null] : []),
      );
      rows.push(row);
    });
    rows.push([]);
    if (!isSamurSor) rows.push(["", "", "", "TOTAL DAYS", grand.workingDays]);
    rows.push(["", "", "", "TOTAL NORMAL WORKING (HOURS)", grand.normal]);
    rows.push(["", "", "", "TOTAL OT (HOURS)", grand.ot]);
    rows.push(["", "", "", isSamurSor ? "TOTAL OT SUNDAY (HOURS)" : "TOTAL SUN & PH (HOURS)", grand.sunPh]);
    if (isSamurSor) rows.push(["", "", "", "TOTAL OT PH (HOURS)", grand.ph]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
    XLSX.utils.book_append_sheet(wb, ws, "Manpower Control Sheet");
    XLSX.writeFile(
      wb,
      `Manpower_Control_Sheet_${MON_ABBR[month - 1]}${MON_ABBR[nextMonth - 1]}_${year}.xlsx`,
    );
    toast({ title: "Exported", description: "Excel downloaded" });
  };

  const SUB_ROWS: { label: string; field: "normal" | "ot" | "sunPh" | "ph" | null }[] =
    [
      { label: "", field: null },
      { label: "HOURLY NORMAL", field: "normal" },
      { label: "OT NORMAL", field: "ot" },
      { label: isSamurSor ? "OT Sunday" : "OT SUN/PH", field: "sunPh" },
      ...(isSamurSor ? [{ label: "OT PH", field: "ph" as const }] : []),
    ];

  // Signing is the sign-off on the finished claim, so the control sits beside
  // "Accept Final Claim" at the bottom of the Final Claim card. That card only
  // renders for a contract with a linked Schedule of Rates, so the toolbar
  // still carries the control when there is no such card to hang it on —
  // hence the size argument, which matches whichever row it lands in.
  const signControl = (size: "sm" | "default") =>
    signedBy ? (
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">
          Signed by{" "}
          <span className="font-medium text-foreground">{signedBy.name}</span>
          {signedBy.position ? `, ${signedBy.position}` : ""}
          {signedBy.signedAt
            ? ` on ${new Date(signedBy.signedAt).toLocaleDateString("en-GB")}`
            : ""}
        </span>
        {/* The server enforces this too — showing the button only to the
            signer and super admins just avoids offering an action that would
            come back 403. */}
        {(currentUser?.id === signedBy.userId ||
          isContractSuperAdmin(currentUser)) && (
          <Button
            variant="ghost"
            size={size}
            onClick={unsignSheet}
            disabled={signing || mcsReadOnly}
            className="gap-2 text-muted-foreground shrink-0"
          >
            {signing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <X className="w-4 h-4" />
            )}{" "}
            Remove Signature
          </Button>
        )}
      </div>
    ) : (
      <Button
        variant="outline"
        size={size}
        onClick={signSheet}
        disabled={signing || mcsReadOnly}
        className="gap-2 shrink-0"
      >
        {signing ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <PenLine className="w-4 h-4" />
        )}{" "}
        Sign as Prepared By
      </Button>
    );

  const costAcceptance = showCostEstimate && costUsed && (
                      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 rounded-md border border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 px-3 py-2">
                        <div className="text-xs">
                          {costLocked ? (
                            <>
                              <span className="font-semibold text-amber-800 dark:text-amber-400">
                                Final Cost R{costRevision} accepted and locked
                              </span>
                              <span className="text-muted-foreground">
                                {" — RM "}
                                {costMoney(costTotal)}
                                {acceptedCost?.acceptedByName
                                  ? ` by ${acceptedCost.acceptedByName}`
                                  : ""}
                                {acceptedCost
                                  ? ` on ${new Date(acceptedCost.acceptedAt).toLocaleDateString("en-MY")}`
                                  : ""}
                                . This is the Cost shown in Stage 5.
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="font-semibold text-amber-800 dark:text-amber-400">
                                Total cost RM {costMoney(costTotal)}
                              </span>
                              <span className="text-muted-foreground">
                                {" — accepting writes this into Stage 5 Cost"}
                                {" and locks it"}
                                {costRevision > 0
                                  ? `, as R${costRevision}`
                                  : ""}
                                . It does not change the invoice.
                              </span>
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {costHistory.length > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 text-xs"
                              onClick={() => setCostHistoryOpen(true)}
                            >
                              History ({costHistory.length})
                            </Button>
                          )}
                          {costLocked ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1.5 text-xs"
                              disabled={acceptingCost}
                              onClick={reviseCost}
                            >
                              {acceptingCost ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <PenLine className="w-3.5 h-3.5" />
                              )}
                              Revise Cost
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              className="h-8 gap-1.5 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                              disabled={acceptingCost}
                              onClick={acceptCost}
                            >
                              {acceptingCost ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle className="w-3.5 h-3.5" />
                              )}
                              Accept Final Cost
                            </Button>
                          )}
                        </div>
                      </div>
                    );

  return (
    <div ref={periodRootRef} data-mcs-loading={loadingSheet ? "true" : "false"} className="border border-border rounded-xl overflow-hidden bg-card">
      {/* Header with tabs */}
      <div className="flex gap-0 border-b border-border">
        {(["upload", "mcs"] as const).map((tab) => (
          <button
            type="button"
            key={tab}
            data-mcs-tab={tab}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${activeTab === tab ? "border-primary text-primary bg-primary/5" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {tab === "upload"
              ? "📷 OCR Upload (Automate)"
              : "📋 Daily Manpower Timesheet"}
          </button>
        ))}
      </div>
      <div className="p-4">
        {activeTab === "upload" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Upload zone */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 bg-muted/40 border border-border rounded-lg p-3">
                <p className="text-xs font-medium text-muted-foreground shrink-0">
                  This timesheet is for:
                </p>
                <select
                  value={month}
                  disabled={!!initialSheetId}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  className="h-8 text-xs px-2 rounded-md border border-border bg-background"
                >
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={year}
                  disabled={!!initialSheetId}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="h-8 text-xs px-2 rounded-md border border-border bg-background"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div
                className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all ${dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/60 hover:bg-muted/40"}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  className="hidden"
                  onChange={handleFileChange}
                />
                {uploading ? (
                  <div className="flex flex-col items-center gap-3 text-primary">
                    <Loader2 className="w-10 h-10 animate-spin" />
                    <p className="font-medium">
                      Reading timesheet with GPT-4o Vision…
                    </p>
                    <p className="text-xs text-muted-foreground">
                      This takes 5–15 seconds per file
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Upload className="w-10 h-10" />
                    <p className="font-medium text-foreground">
                      Drop timesheet image(s) or PDF here
                    </p>
                    <p className="text-sm">
                      or click to browse — multiple files, any number of workers
                    </p>
                    <p className="text-sm">
                      or take a screenshot and press{" "}
                      <kbd className="rounded border border-border px-1 text-xs">
                        Ctrl
                      </kbd>{" "}
                      +{" "}
                      <kbd className="rounded border border-border px-1 text-xs">
                        V
                      </kbd>{" "}
                      anywhere on this tab
                    </p>
                  </div>
                )}
              </div>

              {previewUrl && (
                <div className="relative rounded-lg overflow-hidden border border-border">
                  <img
                    src={previewUrl}
                    alt="Timesheet preview"
                    className="w-full object-contain max-h-72"
                  />
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(null)}
                    className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1 hover:bg-black/80"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* OCR result editor */}
            <div>
              {ocrDrafts.length > 0 ? (
                <div className="border border-border rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-green-700 font-semibold">
                      <CheckCircle className="w-5 h-5" />
                      OCR Result — {ocrDrafts.length} of {MAX_OCR_DRAFTS}{" "}
                      timesheet(s) loaded
                      {ocrDrafts.some((d) => d.appliedAt) && (
                        <span className="font-normal text-muted-foreground">
                          ·{" "}
                          {ocrDrafts.filter((d) => d.appliedAt).length} already
                          on the sheet
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Review &amp; edit before adding
                    </span>
                  </div>

                  {/* One worker per page, with arrows — a sheet holding eight
                      people is eight pages, not eight stacked tables. */}
                  {ocrDrafts.length > 1 && (
                    <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2"
                        disabled={selectedDraft === 0}
                        onClick={() => setSelectedDraft((i) => Math.max(0, i - 1))}
                        title="Previous worker"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Prev
                      </Button>
                      <span className="text-xs font-medium">
                        {ocrDrafts[selectedDraft]?.workerName ||
                          `Worker ${selectedDraft + 1}`}
                        <span className="text-muted-foreground font-normal">
                          {" "}
                          — page {selectedDraft + 1} of {ocrDrafts.length}
                        </span>
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2"
                        disabled={selectedDraft >= ocrDrafts.length - 1}
                        onClick={() =>
                          setSelectedDraft((i) =>
                            Math.min(ocrDrafts.length - 1, i + 1),
                          )
                        }
                        title="Next worker"
                      >
                        Next
                        <ChevronRight className="w-4 h-4" />
                      </Button>
                    </div>
                  )}

                  {/* What period the rows were read against. When the sheet
                      states its own dates they are simply used — and the grid
                      has already followed them — so this reports rather than
                      asks. The case worth flagging is the opposite one: a
                      sheet that names no period, where the record's month had
                      to stand in and may well be the wrong month. */}
                  {sheetPeriod &&
                    (() => {
                      const pretty = (iso: string) => {
                        const d = new Date(iso + "T00:00:00");
                        return Number.isNaN(d.getTime())
                          ? iso
                          : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
                      };
                      if (sheetPeriod.source === "sheet") {
                        return (
                          <p className="text-[11px] text-muted-foreground">
                            Read as{" "}
                            <strong className="text-foreground">
                              {pretty(sheetPeriod.usedFrom)} –{" "}
                              {pretty(sheetPeriod.usedTo)}
                            </strong>{" "}
                            — the period printed on the timesheet. The Manpower
                            Control Sheet has been set to the same dates.
                          </p>
                        );
                      }
                      return (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          No period was printed on this timesheet that could be
                          read, so its rows were dated against{" "}
                          <strong>
                            {pretty(sheetPeriod.usedFrom)} –{" "}
                            {pretty(sheetPeriod.usedTo)}
                          </strong>
                          {sheetPeriod.source === "editor"
                            ? " — the range already set on this sheet."
                            : " — this record's month, which may not be the month on the paper."}{" "}
                          Check the dates below before adding, or set the
                          period above and upload again.
                        </div>
                      );
                    })()}

                  {/* Worker chips */}
                  <div className="flex flex-wrap gap-2">
                    {ocrDrafts.map((d, i) => {
                      const hasLow = Object.values(d.days).some(
                        (v) =>
                          (v.normal != null ||
                            v.ot != null ||
                            v.sunPh != null) &&
                          v.confidence === "low",
                      );
                      return (
                        <button
                          type="button"
                          key={i}
                          onClick={() => setSelectedDraft(i)}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${i === selectedDraft ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}
                        >
                          {hasLow && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0"
                              title="Has low-confidence rows"
                            />
                          )}
                          {d.appliedAt && (
                            <CheckCircle
                              className="w-3 h-3 shrink-0 text-emerald-600"
                              aria-label="Already plotted on the sheet"
                            />
                          )}
                          <span className="font-medium">
                            {d.workerName || `Worker ${i + 1}`}
                          </span>
                          <span className="text-muted-foreground">
                            {d.position ? `· ${d.position}` : ""}
                          </span>
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              removeDraft(i);
                            }}
                            className="ml-1 rounded-full p-0.5 hover:bg-black/10"
                            title="Remove worker"
                          >
                            <X className="w-3 h-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {ocrDrafts[selectedDraft] &&
                    (() => {
                      const draft = ocrDrafts[selectedDraft];
                      // Rows here are the days of the sheet that was read —
                      // taken from the draft, so what the editor is set to
                      // cannot shift them.
                      const totalDays =
                        periodDayCount(draft.periodFrom, draft.periodTo) ||
                        new Date(draft.year, draft.month, 0).getDate();
                      const worked = Object.values(draft.days).filter(
                        (v) =>
                          v.timeIn != null ||
                          v.timeOut != null ||
                          v.normal != null ||
                          v.ot != null ||
                          v.sunPh != null,
                      ).length;
                      /* Rows carrying something nobody could read. They are
                         not blanks — a blank is a day off — so they are
                         counted separately and shown before adding. */
                      const unreadable = Object.values(draft.days).filter(
                        (v) => v.issue === "unreadable-time",
                      ).length;
                      const DAY_NAMES = [
                        "Sun",
                        "Mon",
                        "Tue",
                        "Wed",
                        "Thu",
                        "Fri",
                        "Sat",
                      ];
                      return (
                        <>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Worker Name
                              </Label>
                              <Input
                                value={draft.workerName}
                                onChange={(e) =>
                                  updateDraftField(
                                    selectedDraft,
                                    "workerName",
                                    e.target.value,
                                  )
                                }
                                className="h-7 text-sm mt-1"
                              />
                            </div>
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Position
                              </Label>
                              <Input
                                value={draft.position}
                                onChange={(e) =>
                                  updateDraftField(
                                    selectedDraft,
                                    "position",
                                    e.target.value,
                                  )
                                }
                                className="h-7 text-sm mt-1"
                              />
                            </div>
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Month / Year
                              </Label>
                              <p className="font-medium mt-1">
                                {MONTHS[(draft.month ?? 1) - 1]} {draft.year}
                              </p>
                            </div>
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Days with data
                              </Label>
                              <p className="font-medium mt-1">
                                {worked} worked / {totalDays} total
                              </p>
                            </div>
                          </div>
                          {(() => {
                            const lowCount = Object.values(draft.days).filter(
                              (v) => v.confidence === "low",
                            ).length;
                            const medCount = Object.values(draft.days).filter(
                              (v) => v.confidence === "medium",
                            ).length;
                            if (
                              lowCount === 0 &&
                              medCount === 0 &&
                              unreadable === 0
                            )
                              return null;
                            return (
                              <div className="flex items-center gap-3 text-xs bg-muted/40 border border-border rounded-lg px-3 py-2">
                                <span className="font-medium text-muted-foreground">
                                  Before adding, double-check:
                                </span>
                                {lowCount > 0 && (
                                  <span className="flex items-center gap-1 text-red-700">
                                    <span className="w-1.5 h-1.5 rounded-full bg-red-500" />{" "}
                                    {lowCount} low-confidence day
                                    {lowCount === 1 ? "" : "s"}
                                  </span>
                                )}
                                {medCount > 0 && (
                                  <span className="flex items-center gap-1 text-amber-700">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />{" "}
                                    {medCount} medium-confidence day
                                    {medCount === 1 ? "" : "s"}
                                  </span>
                                )}
                                {unreadable > 0 && (
                                  <span className="flex items-center gap-1 text-red-700 font-medium">
                                    {unreadable} unreadable time
                                    {unreadable === 1 ? "" : "s"} — no hours
                                    counted
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                          <p className="text-[11px] text-muted-foreground">
                            Hours come from Time In and Time Out only. One
                            hour of lunch comes off when the shift covers 12:00
                            to 13:00. Mon to Fri, {ocrRules.normalHoursWeekday}h
                            or more (to the nearest {ocrRules.granularity}h) is
                            one Day; less goes on Hourly Normal. OT starts 9h
                            after Time In (9.5h on Friday, 7h on Saturday) and
                            counts completed half hours only. Saturday is{" "}
                            {ocrKind === "monthly"
                              ? "one Day for any hours (Monthly Manpower)"
                              : `up to ${ocrRules.normalHoursSaturday}h on Hourly Normal`}
                            . Sundays and Labuan public holidays are all Sun/PH.
                            Crossed out OT plots 0. The sheet's own hour
                            columns only flag a row when they disagree. Correct
                            a time and the hours recalculate.
                          </p>
                          <div className="overflow-x-auto rounded border border-border max-h-80">
                            <table className="text-xs w-full">
                              <thead className="sticky top-0 z-10">
                                <tr className="bg-muted">
                                  <th className="px-2 py-1 text-left">Day</th>
                                  <th className="px-2 py-1">Time In</th>
                                  <th className="px-2 py-1">Time Out</th>
                                  <th className="px-2 py-1">Worked</th>
                                  <th className="px-2 py-1" title="One working day on the MCS top row">Day</th>
                                  <th className="px-2 py-1" title="Hourly Normal">Hrly N</th>
                                  <th className="px-2 py-1">OT</th>
                                  <th className="px-2 py-1">Sun/PH</th>
                                  <th className="px-2 py-1">Confidence</th>
                                </tr>
                              </thead>
                              <tbody>
                                {Array.from({ length: totalDays }, (_, i) => {
                                  const d = i + 1;
                                  const vals = draft.days[d];
                                  /* The date the server resolved this row to
                                     is authoritative — on a sheet running
                                     25 July to 24 August the column index and
                                     the number printed on the row are seven
                                     apart, and only one of them is the date. */
                                  const dateObj = vals?.date
                                    ? new Date(vals.date + "T00:00:00")
                                    : periodDateFor(
                                        d,
                                        draft.month ?? 1,
                                        draft.year,
                                        draft.periodFrom || null,
                                      );
                                  const dayName = DAY_NAMES[dateObj.getDay()];
                                  const fullDate = `${dateObj.getDate()} ${MONTHS[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
                                  const hasData =
                                    vals &&
                                    (vals.timeIn != null ||
                                      vals.timeOut != null ||
                                      vals.normal != null ||
                                      vals.ot != null ||
                                      vals.sunPh != null);
                                  const isWeekend =
                                    dayName === "Sun" || dayName === "Sat";
                                  const updateField = (
                                    field: "normal" | "ot" | "sunPh",
                                    raw: string,
                                  ) => {
                                    const parsed =
                                      raw === "" ? null : parseFloat(raw);
                                    setOcrDrafts((prev) =>
                                      prev.map((pd, pi) =>
                                        pi === selectedDraft
                                          ? {
                                              ...pd,
                                              days: {
                                                ...pd.days,
                                                [d]: {
                                                  ...pd.days[d],
                                                  // Typing Hourly Normal makes
                                                  // the row hours, not a Day.
                                                  ...(field === "normal"
                                                    ? { workingDay: null }
                                                    : {}),
                                                  [field]: Number.isNaN(
                                                    parsed as number,
                                                  )
                                                    ? null
                                                    : parsed,
                                                },
                                              },
                                            }
                                          : pd,
                                      ),
                                    );
                                  };
                                  /* Editing a time only stores it; the hours
                                     are recomputed on blur by the server, so
                                     the weekday rules stay in one place. */
                                  const updateTime = (
                                    field: "timeIn" | "timeOut",
                                    raw: string,
                                  ) => {
                                    setOcrDrafts((prev) =>
                                      prev.map((pd, pi) =>
                                        pi === selectedDraft
                                          ? {
                                              ...pd,
                                              days: {
                                                ...pd.days,
                                                [d]: {
                                                  ...(pd.days[d] ??
                                                    emptyOcrDay()),
                                                  [field]:
                                                    raw.trim() === ""
                                                      ? null
                                                      : raw,
                                                },
                                              },
                                            }
                                          : pd,
                                      ),
                                    );
                                  };
                                  /* Mark or unmark the row as one working
                                     day. A Day stands for 8 hours (6 on a
                                     Saturday), exactly as the sheet stores it. */
                                  const toggleDay = () => {
                                    const isDay = vals?.workingDay === 1;
                                    setOcrDrafts((prev) =>
                                      prev.map((pd, pi) =>
                                        pi === selectedDraft
                                          ? {
                                              ...pd,
                                              days: {
                                                ...pd.days,
                                                [d]: {
                                                  ...(pd.days[d] ??
                                                    emptyOcrDay()),
                                                  workingDay: isDay ? null : 1,
                                                  normal: isDay
                                                    ? (vals?.worked ?? null)
                                                    : fullDayNormalHours(
                                                        dateObj.getDay(),
                                                      ),
                                                },
                                              },
                                            }
                                          : pd,
                                      ),
                                    );
                                  };
                                  const isoKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}-${String(dateObj.getDate()).padStart(2, "0")}`;
                                  const holiday =
                                    vals?.holidayName ?? holidayNames[isoKey] ?? null;
                                  const flags = vals?.flags ?? [];
                                  const canBeDay =
                                    dateObj.getDay() !== 0 && !holiday;
                                  const confidence = vals?.confidence ?? null;
                                  const confidenceRowClass = hasData
                                    ? confidence === "low"
                                      ? "bg-red-500/10"
                                      : confidence === "medium"
                                        ? "bg-amber-500/10"
                                        : confidence === "high"
                                          ? ""
                                          : "" // no confidence data (e.g. manually added row) — no tint either way
                                    : "";
                                  return (
                                    <tr
                                      key={d}
                                      className={`border-t border-border ${flags.length > 0 ? "bg-amber-500/15" : isWeekend || holiday ? "bg-rose-500/10" : !hasData ? "bg-muted/30" : confidenceRowClass}`}
                                    >
                                      <td className="px-2 py-0.5 font-medium whitespace-nowrap">
                                        <span
                                          className={`inline-block w-8 text-[10px] font-semibold ${isWeekend ? "text-rose-600" : "text-muted-foreground"}`}
                                        >
                                          {dayName}
                                        </span>
                                        <span>{fullDate}</span>
                                        {holiday && (
                                          <span
                                            className="ml-1 rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-700"
                                            title={holiday}
                                          >
                                            PH
                                          </span>
                                        )}
                                        {flags.length > 0 && (
                                          <div className="whitespace-normal text-[10px] font-normal leading-tight text-amber-600 dark:text-amber-400">
                                            {flags.map((f, fi) => (
                                              <div key={fi}>{f}</div>
                                            ))}
                                          </div>
                                        )}
                                        {vals?.ambiguous && (
                                          <span
                                            className="ml-1 text-amber-600"
                                            title="This period contains that day number twice — check the row landed on the right date"
                                          >
                                            !
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          value={vals?.timeIn ?? ""}
                                          placeholder="—"
                                          onChange={(e) =>
                                            updateTime("timeIn", e.target.value)
                                          }
                                          onBlur={recomputeDays}
                                          className="h-5 w-14 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          value={vals?.timeOut ?? ""}
                                          placeholder="—"
                                          onChange={(e) =>
                                            updateTime("timeOut", e.target.value)
                                          }
                                          onBlur={recomputeDays}
                                          className="h-5 w-14 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td
                                        className="px-1 py-0.5 text-center text-[10px] text-muted-foreground whitespace-nowrap"
                                        title={
                                          vals?.span != null
                                            ? `Clocked ${vals.span}h${vals.span - (vals.worked ?? 0) >= 0.75 ? `, less ${ocrRules.lunchBreakHours}h lunch` : ""}, counted as ${vals.worked}h to the nearest ${ocrRules.granularity}h${vals.overnight ? " — read as an overnight shift" : ""}`
                                            : undefined
                                        }
                                      >
                                        {vals?.worked ?? ""}
                                        {vals?.overnight && (
                                          <span title="Time out is before time in — read as an overnight shift">
                                            {" "}
                                            ⏻
                                          </span>
                                        )}
                                        {vals?.issue === "unreadable-time" && (
                                          <span
                                            className="text-red-600"
                                            title="Something is written here but could not be read — check the image"
                                          >
                                            {" "}
                                            ?
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-1 py-0.5 text-center">
                                        {canBeDay && (
                                          <button
                                            type="button"
                                            onClick={toggleDay}
                                            title={
                                              vals?.workingDay === 1
                                                ? "Plotted as one working day. Click to plot the hours on Hourly Normal instead."
                                                : "Click to plot this as one working day"
                                            }
                                            className={`h-5 w-6 rounded text-[11px] font-semibold border ${
                                              vals?.workingDay === 1
                                                ? "bg-primary text-primary-foreground border-primary"
                                                : "border-border text-muted-foreground"
                                            }`}
                                          >
                                            {vals?.workingDay === 1 ? "1" : "–"}
                                          </button>
                                        )}
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          type="number"
                                          min="0"
                                          max="24"
                                          step="0.5"
                                          value={
                                            vals?.workingDay === 1
                                              ? ""
                                              : (vals?.normal ?? "")
                                          }
                                          onChange={(e) =>
                                            updateField(
                                              "normal",
                                              e.target.value,
                                            )
                                          }
                                          className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          type="number"
                                          min="0"
                                          max="24"
                                          step="0.5"
                                          value={vals?.ot ?? ""}
                                          onChange={(e) =>
                                            updateField("ot", e.target.value)
                                          }
                                          className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          type="number"
                                          min="0"
                                          max="24"
                                          step="0.5"
                                          value={vals?.sunPh ?? ""}
                                          onChange={(e) =>
                                            updateField("sunPh", e.target.value)
                                          }
                                          className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-1 py-0.5 text-center">
                                        {hasData && confidence && (
                                          <span
                                            title={
                                              confidence === "high"
                                                ? "High confidence — minimal check needed"
                                                : confidence === "medium"
                                                  ? "Medium confidence — worth a glance"
                                                  : "Low confidence — please double-check this row against the original sheet"
                                            }
                                            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold border ${
                                              confidence === "high"
                                                ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                                                : confidence === "medium"
                                                  ? "bg-amber-100 text-amber-700 border-amber-300"
                                                  : "bg-red-100 text-red-700 border-red-300"
                                            }`}
                                          >
                                            <span
                                              className={`w-1.5 h-1.5 rounded-full ${
                                                confidence === "high"
                                                  ? "bg-emerald-500"
                                                  : confidence === "medium"
                                                    ? "bg-amber-500"
                                                    : "bg-red-500"
                                              }`}
                                            />
                                            {confidence === "high"
                                              ? "High"
                                              : confidence === "medium"
                                                ? "Med"
                                                : "Low"}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </>
                      );
                    })()}

                  <div className="flex gap-2 pt-2">
                    <Button
                      onClick={addAllOcrToMCS}
                      className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      <Plus className="w-4 h-4 mr-1" />
                      {ocrDrafts.every((d) => d.appliedAt)
                        ? `Update the sheet again (${ocrDrafts.length})`
                        : `Add all to Manpower Control Sheet (${ocrDrafts.length})`}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        // The only way these are thrown away, and it asks —
                        // everything else about them now survives a remount.
                        if (
                          !confirm(
                            `Discard ${ocrDrafts.length} OCR result${ocrDrafts.length === 1 ? "" : "s"}? Any corrections you made to the times will be lost.`,
                          )
                        )
                          return;
                        setOcrDrafts([]);
                        setSelectedDraft(0);
                        setPreviewUrl(null);
                        setSheetPeriod(null);
                      }}
                    >
                      Discard all
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
                  <AlertCircle className="w-8 h-8 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">
                    OCR result will appear here after upload
                  </p>
                </div>
              )}
              <div className="mt-4 rounded-lg bg-muted/50 border border-border p-4 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">
                  Tips for best results
                </p>
                <p>• Ensure the timesheet is flat, well-lit and in focus</p>
                <p>• Full sheet in frame — include header with worker name</p>
                <p>
                  • Upload several sheets — every worker read accumulates here
                </p>
                <p>
                  • Review extracted data before adding to Manpower Control
                  Sheet
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === "mcs" && (
          <div className="space-y-4">
            {/* Controls */}
            <div className="flex flex-wrap gap-3 items-end">
              <div>
                <Label className="text-xs mb-1 block">Period start month</Label>
                <Select
                  value={String(month)}
                  disabled={!!initialSheetId}
                  onValueChange={(v) => setMonth(Number(v))}
                >
                  <SelectTrigger className="w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m, i) => (
                      <SelectItem key={i} value={String(i + 1)}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs mb-1 block">Year</Label>
                <Select
                  value={String(year)}
                  disabled={!!initialSheetId}
                  onValueChange={(v) => setYear(Number(v))}
                >
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {years.map((y) => (
                      <SelectItem key={y} value={String(y)}>
                        {y}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs mb-1 block">Date from</Label>
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-40 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs mb-1 block">Date to</Label>
                <Input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-40 text-xs"
                />
              </div>
              <div className="text-xs text-muted-foreground pb-2">
                Period:{" "}
                <span className="font-semibold text-foreground">
                  {hasCustomRange && dateFrom && dateTo
                    ? `${new Date(dateFrom).getDate()} ${MON_ABBR[new Date(dateFrom).getMonth()]} – ${new Date(dateTo).getDate()} ${MON_ABBR[new Date(dateTo).getMonth()]} ${new Date(dateTo).getFullYear()}`
                    : `15 ${MON_ABBR[month - 1]} – 14 ${MON_ABBR[nextMonth - 1]} ${yearLabel}`}
                </span>
              </div>
              <Button
                variant="outline"
                onClick={loadSheet}
                disabled={loadingSheet}
              >
                {loadingSheet ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-1" />
                ) : null}{" "}
                Load Sheet
              </Button>
              <Button
                variant="outline"
                onClick={openVerifiedPicker}
                disabled={mcsReadOnly}
                className="gap-2"
              >
                <FileCheck className="w-4 h-4" /> Add from Verified Timesheet
              </Button>
              <Button
                variant="outline"
                onClick={addPage}
                disabled={mcsReadOnly}
                className="gap-2"
              >
                <Plus className="w-4 h-4" /> Add Page
              </Button>
              {usesMcsStage && onAddDateRange && (
                <Button
                  variant="outline"
                  disabled={mcsReadOnly || saving || addingRange || loadingSheet}
                  className="gap-2"
                  onClick={() => {
                    const end = dateTo || `${year}-${String(month).padStart(2, "0")}-${new Date(year, month, 0).getDate()}`;
                    const next = new Date(end + "T00:00:00Z");
                    next.setUTCDate(next.getUTCDate() + 1);
                    const from = next.toISOString().slice(0, 10);
                    setNewRangeFrom(from);
                    next.setUTCDate(next.getUTCDate() + 30);
                    setNewRangeTo(next.toISOString().slice(0, 10));
                    setNewRangeOpen(true);
                  }}
                >
                  <Plus className="w-4 h-4" /> Add Page with Different Dates
                </Button>
              )}
              {(!effectiveSorContractId || sharedClaim) && signControl("default")}
              <div className="flex-1" />
              <Button variant="outline" onClick={exportExcel} className="gap-2">
                <FileSpreadsheet className="w-4 h-4" /> Export Excel
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  printArea("mcs", {
                    isolate: true,
                    root: periodRootRef.current,
                    fileName: meta.srfNo ? `MCS-${meta.srfNo}` : "MCS",
                  })
                }
                className="gap-2"
              >
                <Printer className="w-4 h-4" /> Print / Save PDF
              </Button>
              <Button
                onClick={() => saveSheet()}
                disabled={saving || mcsReadOnly}
                className="bg-primary text-primary-foreground hover:bg-primary/90 gap-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{" "}
                Save Manpower Control Sheet
              </Button>
              <Button
                variant="destructive"
                onClick={clearSheet}
                disabled={saving || !sheetId || mcsReadOnly}
                className="gap-2"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}{" "}
                Clear
              </Button>
            </div>

            {/* One page per six workers — add more with "Add Page" above.
                The sheet scrolls inside its own box so the toolbar above it
                stays reachable; print has to undo that, or everything past
                the visible window would be clipped off the paper. */}
            {/* A Fixed SoR MCS that is approved is locked: a disabled fieldset
                disables every input, select and button in the sheet at once.
                display:contents keeps it out of the layout. */}
            <fieldset disabled={mcsReadOnly} className="contents">
            <div className="max-h-[75vh] overflow-auto overscroll-contain print:max-h-none print:overflow-visible">
            <div className="mcs-print-area">
              {Array.from({ length: pageCount }, (_, pageIdx) => {
                const start = pageIdx * WORKERS_PER_PAGE;
                const pageWorkerSlice = workers.slice(
                  start,
                  start + WORKERS_PER_PAGE,
                );
                const pg = totalsForPage(pageWorkerSlice);
                const pageTotalsRows = [
                  ...(isSamurSor ? [] : [{ label: "TOTAL DAYS", value: pg.workingDays || 0 }]),
                  {
                    label: "TOTAL NORMAL WORKING (HOURS)",
                    value: pg.normal || 0,
                  },
                  { label: "TOTAL OT (HOURS)", value: pg.ot || 0 },
                  { label: isSamurSor ? "TOTAL OT SUNDAY (HOURS)" : "TOTAL SUN & PH (HOURS)", value: pg.sunPh || 0 },
                  ...(isSamurSor ? [{ label: "TOTAL OT PH (HOURS)", value: pg.ph || 0 }] : []),
                ];

                return (
                  <div
                    key={pageIdx}
                    className={
                      pageIdx > 0
                        ? "mt-6 print:mt-0 print:break-before-page"
                        : ""
                    }
                  >
                    <div className="flex items-center gap-2 mb-1.5 print:hidden">
                      <span className="text-xs font-semibold bg-muted rounded px-2 py-0.5 text-muted-foreground">
                        Page {pageIdx + 1} of {pageCount}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Workers {start + 1}–{start + WORKERS_PER_PAGE}
                      </span>
                      {pageCount > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deletePage(pageIdx)}
                          className="h-6 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
                          title={`Delete page ${pageIdx + 1}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete page
                        </Button>
                      )}
                    </div>

                    {/* The printed template — Daily Manpower Timesheet */}
                    <div className="overflow-x-auto border border-border rounded-lg bg-card p-2 print:overflow-visible print:border-0 print:bg-transparent print:p-0 print:rounded-none">
                      <div className="bg-white min-w-[1000px] p-4 text-black [font-family:Arial,Helvetica,sans-serif] print:min-w-0 print:p-0">
                        {/* Header image */}
                        <img
                          src={lenogHeader}
                          alt="Lenog header"
                          className="h-16 print:h-10 w-auto mx-auto block ml-[0px] mr-[0px]"
                        />

                        {/* Metadata grid — boxed, matching the timesheet table's own bordered style */}
                        <div className="text-[10px] mt-2 mb-3 print:mt-1 print:mb-1">
                          <p className="font-bold text-[12px] mb-1">
                            DAILY MANPOWER TIMESHEET
                          </p>
                          <table className="w-full border-collapse text-[10px]">
                            <tbody>
                              <tr>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[80px]">
                                  PROJECT
                                </td>
                                <td
                                  className="border border-black px-2 py-1"
                                  colSpan={5}
                                >
                                  <input
                                    value={meta.project}
                                    onChange={(e) =>
                                      setMetaField("project", e.target.value)
                                    }
                                    className="w-full bg-transparent outline-none focus:bg-yellow-50"
                                  />
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[70px]">
                                  LOCATION
                                </td>
                                <td className="border border-black px-2 py-1 whitespace-nowrap">
                                  <label className="inline-flex items-center gap-1">
                                    Onshore
                                    <input
                                      type="checkbox"
                                      checked={meta.location === "onshore"}
                                      onChange={() =>
                                        setMetaField(
                                          "location",
                                          meta.location === "onshore"
                                            ? ""
                                            : "onshore",
                                        )
                                      }
                                      className="w-3 h-3 accent-black"
                                    />
                                  </label>
                                  <label className="inline-flex items-center gap-1 ml-2">
                                    Offshore
                                    <input
                                      type="checkbox"
                                      checked={meta.location === "offshore"}
                                      onChange={() =>
                                        setMetaField(
                                          "location",
                                          meta.location === "offshore"
                                            ? ""
                                            : "offshore",
                                        )
                                      }
                                      className="w-3 h-3 accent-black"
                                    />
                                  </label>
                                </td>
                              </tr>
                              <tr>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap">
                                  DATE
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[40px]">
                                  From
                                </td>
                                <td className="border border-black px-2 py-1">
                                  {periodDays[0]?.label || ""}
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[30px]">
                                  To
                                </td>
                                <td className="border border-black px-2 py-1">
                                  {periodDays[periodDays.length - 1]?.label ||
                                    ""}
                                </td>
                                <td className="border border-black px-2 py-1"></td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[70px]">
                                  P.O No.
                                </td>
                                <td className="border border-black px-2 py-1">
                                  <input
                                    value={meta.poNo}
                                    onChange={(e) =>
                                      setMetaField("poNo", e.target.value)
                                    }
                                    placeholder="P.O"
                                    className="w-full bg-transparent outline-none focus:bg-yellow-50"
                                  />
                                </td>
                              </tr>
                              <tr>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap">
                                  MONTH
                                </td>
                                <td className="border border-black px-2 py-1">
                                  {monthLabel}
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap w-[50px]">
                                  Year
                                </td>
                                <td className="border border-black px-2 py-1">
                                  {yearLabel}
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap">
                                  CLIENT
                                </td>
                                <td className="border border-black px-2 py-1">
                                  <input
                                    value={meta.client}
                                    onChange={(e) =>
                                      setMetaField("client", e.target.value)
                                    }
                                    className="w-full bg-transparent outline-none focus:bg-yellow-50"
                                  />
                                </td>
                                <td className="border border-black px-2 py-1 font-bold whitespace-nowrap">
                                  SRF No.
                                </td>
                                <td className="border border-black px-2 py-1">
                                  <input
                                    value={meta.srfNo}
                                    onChange={(e) =>
                                      setMetaField("srfNo", e.target.value)
                                    }
                                    placeholder="SRF"
                                    className="w-full bg-transparent outline-none focus:bg-yellow-50"
                                  />
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        {/* Timesheet table */}
                        <table
                          className="border-collapse w-full text-[9px] text-black"
                          style={{ tableLayout: "fixed" }}
                        >
                          <colgroup>
                            <col style={{ width: 26 }} />
                            <col style={{ width: 130 }} />
                            <col style={{ width: 96 }} />
                            <col style={{ width: 26 }} />
                            {periodDays.map((_, i) => (
                              <col key={i} style={{ width: 18 }} />
                            ))}
                            {!isSamurSor && <col style={{ width: 44 }} />}
                            <col style={{ width: 44 }} />
                          </colgroup>
                          <thead>
                            <tr>
                              <th rowSpan={2} className="border border-black">
                                No
                              </th>
                              <th rowSpan={2} className="border border-black">
                                Name
                              </th>
                              <th rowSpan={2} className="border border-black">
                                Position
                              </th>
                              <th className="border border-black">Day</th>
                              {periodDays.map((pd, i) => (
                                <th
                                  key={i}
                                  className={`border border-black ${pd.isWeekend ? "bg-gray-200" : ""}`}
                                >
                                  {pd.dow}
                                </th>
                              ))}
                              {!isSamurSor && <th
                                rowSpan={2}
                                className="border border-black leading-tight"
                              >
                                TOTAL<br />Days
                              </th>}
                              <th
                                rowSpan={2}
                                className="border border-black leading-tight"
                              >
                                TOTAL
                                <br />
                                {isSamurSor ? "Hours" : "OT/hour"}
                              </th>
                            </tr>
                            <tr>
                              <th className="border border-black">QTY</th>
                              {periodDays.map((pd, i) => (
                                <th
                                  key={i}
                                  className={`border border-black p-0 h-[56px] align-bottom ${pd.isWeekend ? "bg-gray-200" : ""}`}
                                >
                                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 whitespace-nowrap text-[9px] leading-none">
                                    {pd.label}
                                  </span>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {pageWorkerSlice.map((w, localWi) => {
                              const globalWi = start + localWi;
                              const s = sumsForWorker(w);
                              return (
                                <Fragment key={globalWi}>
                                  {SUB_ROWS.map((sub, ri) => {
                                    const isMain = ri === 0;
                                    return (
                                      <tr key={ri}>
                                        {isMain && (
                                          <td
                                            rowSpan={SUB_ROWS.length}
                                            className="border border-black text-center align-top font-medium"
                                          >
                                            {globalWi + 1}
                                          </td>
                                        )}
                                        {isMain && (
                                          <td
                                            rowSpan={SUB_ROWS.length}
                                            className="border border-black align-top p-0"
                                          >
                                            <div className="flex items-start">
                                              {/* The quotation's name list is
                                                  the sheet's vocabulary once
                                                  it has one — the same names
                                                  the roster and the payroll
                                                  summary hold, so the three
                                                  can be matched. A quotation
                                                  with no names (every daily
                                                  SRF) keeps the free-text
                                                  field the OCR writes into. */}
                                              {quotationNames.length > 0 &&
                                              !freeTextNameRows.has(globalWi) ? (
                                                <select
                                                  value={costNameKey(
                                                    w.workerName,
                                                  )}
                                                  onChange={(e) => {
                                                    if (
                                                      e.target.value ===
                                                      FREE_TEXT_OPTION
                                                    ) {
                                                      // Hand the row a blank
                                                      // field rather than
                                                      // keeping whichever
                                                      // quoted name was on it:
                                                      // this row is about to
                                                      // become somebody else.
                                                      setFreeTextName(
                                                        globalWi,
                                                        true,
                                                      );
                                                      updateWorkerField(
                                                        globalWi,
                                                        "workerName",
                                                        "",
                                                      );
                                                      return;
                                                    }
                                                    updateWorkerField(
                                                      globalWi,
                                                      "workerName",
                                                      nameForKey(
                                                        e.target.value,
                                                        w.workerName,
                                                      ),
                                                    );
                                                  }}
                                                  title={
                                                    nameOffQuotation(
                                                      w.workerName,
                                                    )
                                                      ? "This name is not on the quotation's manpower list — check it against the quotation"
                                                      : undefined
                                                  }
                                                  className={`flex-1 min-w-0 px-1 py-0.5 outline-none text-[9px] uppercase appearance-none print:appearance-none focus:bg-yellow-50 ${
                                                    nameOffQuotation(
                                                      w.workerName,
                                                    )
                                                      ? // Screen-only: a note
                                                        // to whoever is keying,
                                                        // not part of the
                                                        // client's document.
                                                        "bg-yellow-200 print:bg-transparent"
                                                      : "bg-transparent"
                                                  }`}
                                                >
                                                  <option value="">Name…</option>
                                                  {/* A name the quotation
                                                      does not carry is kept as
                                                      an option of its own, or
                                                      selecting it would be
                                                      impossible and the row
                                                      would silently blank. The
                                                      label is the bare name:
                                                      a select prints its
                                                      selected option's text,
                                                      so any note appended here
                                                      would end up on the
                                                      client's document. The
                                                      highlight and the tooltip
                                                      carry that instead. */}
                                                  {w.workerName.trim() &&
                                                    nameOffQuotation(
                                                      w.workerName,
                                                    ) && (
                                                      <option
                                                        value={costNameKey(
                                                          w.workerName,
                                                        )}
                                                      >
                                                        {w.workerName}
                                                      </option>
                                                    )}
                                                  {quotationNames.map((n) => (
                                                    <option
                                                      key={n}
                                                      value={costNameKey(n)}
                                                    >
                                                      {n}
                                                    </option>
                                                  ))}
                                                  <option
                                                    value={FREE_TEXT_OPTION}
                                                  >
                                                    Other — type a name…
                                                  </option>
                                                </select>
                                              ) : (
                                                <input
                                                  value={w.workerName}
                                                  onChange={(e) =>
                                                    updateWorkerField(
                                                      globalWi,
                                                      "workerName",
                                                      e.target.value,
                                                    )
                                                  }
                                                  autoFocus={freeTextNameRows.has(
                                                    globalWi,
                                                  )}
                                                  placeholder="Name"
                                                  title={
                                                    nameOffQuotation(
                                                      w.workerName,
                                                    )
                                                      ? "This name is not on the quotation's manpower list — check it against the quotation"
                                                      : undefined
                                                  }
                                                  className={`flex-1 min-w-0 px-1 py-0.5 outline-none text-[9px] uppercase focus:bg-yellow-50 ${
                                                    nameOffQuotation(
                                                      w.workerName,
                                                    )
                                                      ? "bg-yellow-200 print:bg-transparent"
                                                      : "bg-transparent"
                                                  }`}
                                                />
                                              )}
                                              {/* Switch to typing, keeping the
                                                  name. The "Other" option in
                                                  the list blanks the row,
                                                  because choosing it means the
                                                  row is becoming somebody else;
                                                  this is for correcting a name
                                                  that is already there — a
                                                  backup worker keyed in last
                                                  month, or a spelling the OCR
                                                  got slightly wrong. */}
                                              {quotationNames.length > 0 &&
                                                !freeTextNameRows.has(
                                                  globalWi,
                                                ) &&
                                                w.workerName.trim() && (
                                                  <button
                                                    type="button"
                                                    title="Type this name instead of picking it from the quotation"
                                                    onClick={() =>
                                                      setFreeTextName(
                                                        globalWi,
                                                        true,
                                                      )
                                                    }
                                                    className="px-0.5 pt-0.5 text-gray-400 hover:text-blue-600 print:hidden"
                                                  >
                                                    <PencilLine className="w-3 h-3" />
                                                  </button>
                                                )}
                                              {/* Back to the quotation's list.
                                                  Only shown once there is a
                                                  list to go back to. */}
                                              {quotationNames.length > 0 &&
                                                freeTextNameRows.has(
                                                  globalWi,
                                                ) && (
                                                  <button
                                                    type="button"
                                                    title="Pick from the quotation's manpower list instead"
                                                    onClick={() =>
                                                      setFreeTextName(
                                                        globalWi,
                                                        false,
                                                      )
                                                    }
                                                    className="px-0.5 pt-0.5 text-gray-400 hover:text-blue-600 print:hidden"
                                                  >
                                                    <List className="w-3 h-3" />
                                                  </button>
                                                )}
                                              {w.workerName.trim() && (
                                                <button
                                                  type="button"
                                                  title="Clear worker"
                                                  onClick={() =>
                                                    deleteWorker(globalWi)
                                                  }
                                                  className="px-0.5 pt-0.5 text-gray-400 hover:text-red-600 print:hidden"
                                                >
                                                  <Trash2 className="w-3 h-3" />
                                                </button>
                                              )}
                                            </div>
                                            {/* Cost pre-calculator. Screen
                                                only — the printed timesheet
                                                carries no cost at all. */}
                                            {showCostCalculator &&
                                              w.workerName.trim() && (
                                                <button
                                                  type="button"
                                                  title={
                                                    costLocked
                                                      ? `Cost accepted at R${costRevision} — click Revise Cost under Final Claim to reopen it`
                                                      : "Pre-calculate this worker's cost"
                                                  }
                                                  onClick={() =>
                                                    setCalcWorkerIndex(globalWi)
                                                  }
                                                  disabled={costLocked}
                                                  className="print:hidden flex items-center gap-0.5 px-1 pb-0.5 text-[8px] text-blue-600 hover:text-blue-800 hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed"
                                                >
                                                  <Calculator className="w-2.5 h-2.5" />
                                                  {(() => {
                                                    const line = costLines.find(
                                                      (l) =>
                                                        costNameKey(
                                                          l.workerName,
                                                        ) ===
                                                        costNameKey(
                                                          w.workerName,
                                                        ),
                                                    );
                                                    return line
                                                      ? `RM ${costMoney(line.total)}`
                                                      : "Cost";
                                                  })()}
                                                </button>
                                              )}
                                            {/* Payroll import — the monthly
                                                counterpart of the calculator
                                                above, and equally screen-only.
                                                Red when the roster has never
                                                heard of the name; that is a
                                                typo as often as it is genuine
                                                backup manpower, so it says so
                                                rather than blocking, and the
                                                dialog behind it can still take
                                                a hand-keyed figure. */}
                                            {showPayrollImport &&
                                              w.workerName.trim() &&
                                              (() => {
                                                const pick =
                                                  costPicks[
                                                    costNameKey(w.workerName)
                                                  ];
                                                const missing =
                                                  !pick &&
                                                  nameNotInSystem(w.workerName);
                                                const manual =
                                                  pick?.kind === "manual";
                                                return (
                                                  <button
                                                    type="button"
                                                    title={
                                                      costLocked
                                                        ? `Cost accepted at R${costRevision} — click Revise Cost under Final Claim to reopen it`
                                                        : missing
                                                          ? "This name does not exist in the system — correct it, or key the cost in by hand"
                                                          : pick
                                                            ? `${manual ? "Keyed in by hand for" : "Imported from"} ${payrollMonthLabel(pick.year, pick.month)}${manual ? "" : " payroll"} — click to change`
                                                            : "Import this worker's cost from the HR Payroll Summary, or key it in by hand"
                                                    }
                                                    onClick={() =>
                                                      setPayrollWorkerIndex(
                                                        globalWi,
                                                      )
                                                    }
                                                    disabled={costLocked}
                                                    className={`print:hidden flex items-center gap-0.5 px-1 pb-0.5 text-[8px] hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed ${
                                                      missing
                                                        ? "text-red-600 hover:text-red-700 font-semibold"
                                                        : manual
                                                          ? // A hand-keyed cost
                                                            // is not the HR
                                                            // ledger's word, so
                                                            // it never looks
                                                            // like an imported
                                                            // one.
                                                            "text-amber-600 hover:text-amber-700"
                                                          : "text-blue-600 hover:text-blue-800"
                                                    }`}
                                                  >
                                                    {missing ? (
                                                      <AlertCircle className="w-2.5 h-2.5" />
                                                    ) : manual ? (
                                                      <PencilLine className="w-2.5 h-2.5" />
                                                    ) : (
                                                      <Download className="w-2.5 h-2.5" />
                                                    )}
                                                    {missing
                                                      ? "Not in system"
                                                      : pick
                                                        ? `RM ${costMoney(pick.total)} · ${payrollMonthLabel(pick.year, pick.month)}${manual ? " (manual)" : ""}`
                                                        : "Import cost"}
                                                  </button>
                                                );
                                              })()}
                                          </td>
                                        )}
                                        {isMain ? (
                                          <td className="border border-black align-top p-0">
                                            <select
                                              value={w.position}
                                              onChange={(e) =>
                                                updateWorkerField(
                                                  globalWi,
                                                  "position",
                                                  e.target.value,
                                                )
                                              }
                                              className="w-full px-1 py-0.5 bg-transparent outline-none text-[9px] focus:bg-yellow-50 appearance-none print:appearance-none"
                                            >
                                              <option value="">
                                                Position…
                                              </option>
                                              {w.position &&
                                                !positionOptions.some(
                                                  (r) =>
                                                    r.itemDescription ===
                                                    w.position,
                                                ) && (
                                                  <option value={w.position}>
                                                    {w.position}
                                                  </option>
                                                )}
                                              {positionOptions.map((r) => (
                                                <option
                                                  key={r.id}
                                                  value={r.itemDescription}
                                                >
                                                  {r.itemDescription}
                                                </option>
                                              ))}
                                            </select>
                                          </td>
                                        ) : (
                                          <td className="border border-black align-top px-1 py-0.5 text-[8px] whitespace-nowrap">
                                            {sub.label}
                                          </td>
                                        )}
                                        {/* QTY */}
                                        <td className="border border-black p-0 text-center">
                                          {isMain && !isSamurSor ? (
                                            <input
                                              value={w.qty ?? ""}
                                              onChange={(e) =>
                                                updateWorkerField(
                                                  globalWi,
                                                  "qty",
                                                  e.target.value,
                                                )
                                              }
                                              className="w-full text-center bg-transparent outline-none text-[9px] px-0 focus:bg-yellow-50"
                                            />
                                          ) : (
                                            <span>1</span>
                                          )}
                                        </td>
                                        {/* Day cells */}
                                        {periodDays.map((pd, di) => {
                                          const day = w.days[pd.day];
                                          const value = sub.field == null
                                            ? (isSamurSor ? w.samurDayValues?.[pd.day] : day?.workingDay)
                                            : day?.[sub.field];
                                          return (
                                            <td
                                              key={di}
                                              className={`border border-black p-0 ${pd.isWeekend ? "bg-gray-100" : ""}`}
                                            >
                                              <input
                                                type="text"
                                                aria-label={isSamurSor && isMain ? `${w.workerName || "Worker"}, ${pd.label}, top row entry` : undefined}
                                                value={value ?? ""}
                                                onChange={(e) =>
                                                  isSamurSor && isMain
                                                    ? updateSamurDayValue(globalWi, pd.day, e.target.value)
                                                    : updateDayCell(
                                                        globalWi,
                                                        pd.day,
                                                        sub.field == null
                                                          ? "workingDay"
                                                          : (sub.field as
                                                              | "normal"
                                                              | "ot"
                                                              | "sunPh"
                                                              | "ph"),
                                                        e.target.value,
                                                      )
                                                }
                                                className="w-full text-center bg-transparent outline-none text-[9px] px-0 focus:bg-yellow-50"
                                              />
                                            </td>
                                          );
                                        })}
                                        {/* TOTAL Days */}
                                        {!isSamurSor && <td
                                          className={`border border-black text-center font-semibold ${isMain ? "" : "bg-gray-300"}`}
                                        >
                                          {isMain ? s.workingDays || "" : ""}
                                        </td>}
                                        {/* TOTAL OT/hour */}
                                        <td
                                          className={`border border-black text-center font-semibold ${sub.field == null ? "bg-gray-300" : ""}`}
                                        >
                                          {sub.field === "normal" ? s.normal || 0 : sub.field === "ot" ? s.ot || 0 : sub.field === "sunPh" ? s.sunPh || 0 : sub.field === "ph" ? s.ph || 0 : ""}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </Fragment>
                              );
                            })}
                            {/* Page subtotals */}
                            {pageTotalsRows.map((t, i) => (
                              <tr key={`tot-${i}`}>
                                <td
                                  colSpan={periodDays.length - 1}
                                  className="border-0 border-t-[1px] border-r-[1px] border-b-[1px] border-l-[1px] border-t-[color:var(--color-black)] border-r-[color:var(--color-black)] border-b-[color:var(--color-black)] border-l-[color:var(--color-black)]"
                                />
                                <td
                                  colSpan={isSamurSor ? 5 : 6}
                                  className="border border-black text-right font-bold bg-gray-300 px-1 whitespace-nowrap text-[8px]"
                                >
                                  {t.label}
                                </td>
                                <td className="border border-black text-center font-bold">
                                  {t.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>

                        {/* Footer: signatures */}
                        <div className="grid grid-cols-3 border border-black border-t-0 text-[9px]">
                          <div className="border-r border-black">
                            <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">
                              Prepared By:
                            </div>
                            <div className="relative h-[72px] print:h-[65px] flex items-center justify-center">
                              <img
                                src={lenogStamp}
                                alt="Company stamp"
                                className="h-16 print:h-9 object-contain"
                              />
                              {signedBy && (
                                <img
                                  // Sits over the company stamp the way a wet
                                  // signature does on the paper original —
                                  // the uploaded PNG's transparency keeps the
                                  // stamp readable underneath.
                                  src={`/api/signatures/user/${signedBy.userId}/file`}
                                  alt={`Signature of ${signedBy.name}`}
                                  className="absolute inset-0 m-auto h-14 print:h-8 object-contain pointer-events-none"
                                />
                              )}
                            </div>
                            <div className="px-1 pb-1 space-y-1">
                              <div className="flex items-baseline gap-1">
                                <span>Name :</span>
                                <input
                                  value={meta.preparedName}
                                  onChange={(e) =>
                                    setMetaField("preparedName", e.target.value)
                                  }
                                  // While signed, the name is the snapshot the
                                  // server took at signing time — typing over
                                  // it would make the document disagree with
                                  // the signature it carries.
                                  readOnly={!!signedBy}
                                  className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50"
                                />
                              </div>
                              <div className="flex items-baseline gap-1">
                                <span>Position :</span>
                                <input
                                  value={meta.preparedPos}
                                  onChange={(e) =>
                                    setMetaField("preparedPos", e.target.value)
                                  }
                                  // Locked only when signing actually supplied
                                  // a position. An account with no job title
                                  // on file would otherwise leave this blank
                                  // and uneditable, with nothing to disagree
                                  // with.
                                  readOnly={!!signedBy?.position}
                                  className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50"
                                />
                              </div>
                            </div>
                          </div>
                          <div className="border-r border-black">
                            <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">
                              Reviewed &amp; Approved By:
                            </div>
                            <div className="h-[72px] print:h-[65px]" />
                            <div className="px-1 pb-1 space-y-1">
                              <div className="flex items-baseline gap-1">
                                <span>Name :</span>
                                <input
                                  value={meta.reviewedName}
                                  onChange={(e) =>
                                    setMetaField("reviewedName", e.target.value)
                                  }
                                  className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50"
                                />
                              </div>
                              <div className="flex items-baseline gap-1">
                                <span>Position :</span>
                                <input
                                  value={meta.reviewedPos}
                                  onChange={(e) =>
                                    setMetaField("reviewedPos", e.target.value)
                                  }
                                  className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50"
                                />
                              </div>
                            </div>
                          </div>
                          <div>
                            <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">
                              Additional Information
                            </div>
                            <textarea
                              value={meta.additionalInfo}
                              onChange={(e) =>
                                setMetaField("additionalInfo", e.target.value)
                              }
                              className="w-full h-[118px] print:h-10 print:overflow-visible p-1 bg-transparent outline-none resize-none text-[9px] focus:bg-yellow-50"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
            </fieldset>

            {isSamurSor && !mcsLocked && samurPreview.error && <p className="text-sm text-destructive" role="alert">{samurPreview.error}</p>}
            {/* Claim Summary — cross-referenced with Schedule of Rates */}
            {sharedClaim && <fieldset disabled={mcsReadOnly} className="contents">{costAcceptance}</fieldset>}
            {!sharedClaim && effectiveSorContractId && effectiveSorType !== "Support Services SoR" ? (
              <div className="border border-border rounded-lg bg-card p-4">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <Calculator className="w-4 h-4 text-primary" />
                  <h3 className="font-semibold text-sm">Final Claim</h3>
                  {isSamurSor && <span className="text-xs text-muted-foreground">Plotted MCS hours × hourly rate</span>}
                  <span className="text-xs text-muted-foreground">
                    for period
                  </span>
                  <Select
                    value={String(month)}
                  disabled={!!initialSheetId}
                    onValueChange={(v) => setMonth(Number(v))}
                  >
                    <SelectTrigger className="h-7 w-32 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MONTHS.map((m, i) => (
                        <SelectItem key={i} value={String(i + 1)}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={String(year)}
                  disabled={!!initialSheetId}
                    onValueChange={(v) => setYear(Number(v))}
                  >
                    <SelectTrigger className="h-7 w-24 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {years.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">
                    × Schedule of Rates
                  </span>
                </div>
                {positionOptions.length === 0 && !sheetClaimSnapshot ? (
                  <p className="text-sm text-muted-foreground">
                    No {isSamurSor ? "Samur " : isDirectSor ? "Direct " : ""}Schedule of Rates found for
                    this contract. Add SoR items
                    {isDirectSor ? " and their rate lines" : ""} in Stage 2 to
                    compute the final claim.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <fieldset disabled={mcsReadOnly} className="contents">
                    <table className="w-full text-xs border border-border">
                      <thead>
                        <tr className="bg-primary/10 text-foreground">
                          <th className="px-2 py-1 text-center border border-border">
                            No
                          </th>
                          <th className="px-2 py-1 text-left border border-border">
                            Worker Name
                          </th>
                          <th className="px-2 py-1 text-left border border-border">
                            SoR Position
                          </th>
                          <th className="px-2 py-1 text-left border border-border">
                            Line Item
                          </th>
                          <th className="px-2 py-1 text-right border border-border">
                            Line Item Rate
                          </th>
                          <th className="px-2 py-1 text-right border border-border">
                            {isSamurSor ? "Hours / Qty" : "Count"}
                          </th>
                          <th className="px-2 py-1 text-right border border-border">
                            Value (Line Item Rate × Count)
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {claimRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-2 py-3 text-center text-muted-foreground border border-border"
                            >
                              Add named workers to the timesheet to compute the
                              claim.
                            </td>
                          </tr>
                        ) : (
                          claimRows.flatMap((r, ri) => {
                            const rows: React.ReactNode[] = [];
                            const sorName =
                              r.resolvedName || r.autoName || r.position || "—";
                            const hasSubRows = r.visibleSubRows.length > 0;
                            if (!hasSubRows) {
                              rows.push(
                                <tr
                                  key={`${r.idx}-0`}
                                  className="border-b border-border/40"
                                >
                                  <td className="px-2 py-1 text-center border border-border align-top">
                                    {ri + 1}
                                  </td>
                                  <td className="px-2 py-1 font-medium whitespace-nowrap border border-border align-top">
                                    {r.workerName}
                                  </td>
                                  <td className="px-2 py-1 border border-border align-top">
                                    <Select
                                      value={r.selectValue}
                                      onValueChange={(v) =>
                                        setWorkerSor(r.idx, v)
                                      }
                                    >
                                      <SelectTrigger className="h-6 w-48 text-xs">
                                        <SelectValue placeholder="Auto (by position)" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="auto">
                                          Auto (by position)
                                          {r.autoName
                                            ? ` → ${r.autoName}`
                                            : " → no match"}
                                        </SelectItem>
                                        {positionOptions.map((s) => (
                                          <SelectItem
                                            key={s.id}
                                            value={String(s.id)}
                                          >
                                            {s.itemDescription}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </td>
                                  <td
                                    className="px-2 py-1 text-center text-muted-foreground border border-border"
                                    colSpan={3}
                                  >
                                    {isDirectSor
                                      ? "No rate lines registered for this position"
                                      : "No SoR rates mapped"}
                                  </td>
                                  <td className="px-2 py-1 text-right font-semibold border border-border">
                                    —
                                  </td>
                                </tr>,
                              );
                            } else {
                              r.visibleSubRows.forEach((sub, si) => {
                                const isFirst = si === 0;
                                const isLast =
                                  si === r.visibleSubRows.length - 1;
                                rows.push(
                                  <tr
                                    key={`${r.idx}-${si}`}
                                    className={
                                      isLast
                                        ? "border-b border-border"
                                        : "border-b border-border/30"
                                    }
                                  >
                                    {isFirst && (
                                      <>
                                        <td
                                          rowSpan={r.visibleSubRows.length}
                                          className="px-2 py-1 text-center border border-border align-middle"
                                        >
                                          {ri + 1}
                                        </td>
                                        <td
                                          rowSpan={r.visibleSubRows.length}
                                          className="px-2 py-1 font-medium whitespace-nowrap border border-border align-middle"
                                        >
                                          {r.workerName}
                                        </td>
                                        <td
                                          rowSpan={r.visibleSubRows.length}
                                          className="px-2 py-1 border border-border align-middle"
                                        >
                                          <Select
                                            value={r.selectValue}
                                            onValueChange={(v) =>
                                              setWorkerSor(r.idx, v)
                                            }
                                          >
                                            <SelectTrigger className="h-6 w-48 text-xs">
                                              <SelectValue placeholder="Auto (by position)" />
                                            </SelectTrigger>
                                            <SelectContent>
                                              <SelectItem value="auto">
                                                Auto (by position)
                                                {r.autoName
                                                  ? ` → ${r.autoName}`
                                                  : " → no match"}
                                              </SelectItem>
                                              {positionOptions.map((s) => (
                                                <SelectItem
                                                  key={s.id}
                                                  value={String(s.id)}
                                                >
                                                  {s.itemDescription}
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        </td>
                                      </>
                                    )}
                                    <td className="px-2 py-1 text-left border border-border">
                                      {sub.label}
                                      {sub.unassigned && <span className="block text-[10px] text-muted-foreground">Not assigned</span>}
                                      {isSamurSor && sub.durationUnit === "Month" && <span className="block text-[10px] text-muted-foreground">Assign 1 per pax</span>}
                                    </td>
                                    <td className="px-2 py-1 text-right border border-border">
                                      {sub.rate}
                                    </td>
                                    <td className="px-2 py-0 text-right border border-border">
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={sub.count}
                                        readOnly={isSamurSor}
                                        title={sub.unassigned ? "Not assigned to MCS hours; no claim amount" : isSamurSor ? sub.durationUnit === "Month" ? "Assign 1 per pax" : "Calculated from plotted MCS hours" : undefined}
                                        onChange={(e) => {
                                          const val = parseFloat(
                                            e.target.value,
                                          );
                                          setClaimOverrides((prev) => ({
                                            ...prev,
                                            [sub.key]: Number.isNaN(val)
                                              ? 0
                                              : round2(val),
                                          }));
                                        }}
                                        className="w-20 text-right bg-transparent outline-none text-xs py-1 px-1 focus:bg-primary/10 rounded"
                                      />
                                    </td>
                                    <td className="px-2 py-1 text-right font-medium border border-border">
                                      RM{" "}
                                      {sub.value.toLocaleString("en-MY", {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}
                                    </td>
                                  </tr>,
                                );
                                if (isLast) {
                                  rows.push(
                                    <tr
                                      key={`${r.idx}-tot`}
                                      className="bg-primary/5 border-b border-border font-semibold"
                                    >
                                      <td
                                        className="px-2 py-1 text-right border border-border"
                                        colSpan={4}
                                      >
                                        Total
                                      </td>
                                      <td className="px-2 py-1 text-right border border-border" />
                                      <td className="px-2 py-1 text-right border border-border">
                                        RM{" "}
                                        {r.workerTotal.toLocaleString("en-MY", {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })}
                                      </td>
                                    </tr>,
                                  );
                                }
                              });
                            }
                            return rows;
                          })
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="bg-primary/10 font-bold">
                          {/* Total cost sits to the left of the claim, and
                              only once the calculator has actually been used —
                              a permanent RM 0.00 beside a real claim reads as
                              a figure rather than an absence. */}
                          {costUsed ? (
                            <>
                              <td
                                colSpan={2}
                                className="px-2 py-2 text-right border border-border"
                              >
                                TOTAL COST
                              </td>
                              <td className="px-2 py-2 text-right text-amber-700 dark:text-amber-500 text-sm whitespace-nowrap border border-border">
                                RM {costMoney(costTotal)}
                              </td>
                              <td
                                colSpan={2}
                                className="px-2 py-2 text-right border border-border"
                              >
                                FINAL CLAIM AMOUNT
                              </td>
                            </>
                          ) : (
                            <td
                              colSpan={5}
                              className="px-2 py-2 text-right border border-border"
                            >
                              FINAL CLAIM AMOUNT
                            </td>
                          )}
                          <td className="px-2 py-2 text-right border border-border" />
                          <td className="px-2 py-2 text-right text-primary text-sm whitespace-nowrap border border-border">
                            RM{" "}
                            {claimTotal.toLocaleString("en-MY", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                    {/* Cost acceptance. Separate act from Accept Final
                        Claim, and mutually exclusive with it: whichever is
                        accepted last is what the invoice line items hold. */}
                    {costAcceptance}

                </fieldset>
                    {usesMcsStage && mcsStage && contractId ? (
                      // Fixed SoR: Finalise / Approve / Revise replace the
                      // single Accept Final Claim button.
                      <div className="mt-2 space-y-2">
                        <div className="flex items-center justify-end">
                          {signControl("sm")}
                        </div>
                        <McsStageBox
                          srfId={contractId}
                          stage={mcsStage}
                          canFinalise={
                            !mcsReadOnly && claimRows.length > 0 && !samurPreview.error
                          }
                          finaliseHint={
                            samurPreview.error ?? (claimRows.length === 0
                                ? "The Final Claim has no lines yet — fill in the sheet first."
                                : undefined)
                          }
                          onFinalise={async () =>
                            (await saveSheet({ quiet: true })) &&
                            (await acceptClaim())
                          }
                          onRecord={(r) => onMcsStageChange?.(r)}
                        />
                      </div>
                    ) : (
                    <div className="flex items-center justify-end mt-2 gap-2">
                      <div className="flex items-center gap-2 shrink-0">
                        {signControl("sm")}
                        <Button
                          size="sm"
                          onClick={async () => (await saveSheet({ quiet: true })) && (await acceptClaim())}
                          disabled={
                            acceptingClaim || mcsReadOnly || claimRows.length === 0 || !!samurPreview.error
                          }
                          className="gap-2 shrink-0"
                        >
                          {acceptingClaim ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle className="w-4 h-4" />
                          )}{" "}
                          Accept Final Claim
                        </Button>
                      </div>
                    </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <Dialog
        open={newRangeOpen}
        onOpenChange={(open) => {
          if (!addingRange) setNewRangeOpen(open);
        }}
      >
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Add MCS page with different dates</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            The current page will be saved first. The new page has its own dates and
            worker hours under this SRF.
          </p>
          <div className="space-y-3">
            <div>
              <Label htmlFor={`mcs-range-from-${sheetId ?? "draft"}`}>
                Date from
              </Label>
              <Input
                id={`mcs-range-from-${sheetId ?? "draft"}`}
                type="date"
                value={newRangeFrom}
                onChange={(event) => setNewRangeFrom(event.target.value)}
                disabled={addingRange}
              />
            </div>
            <div>
              <Label htmlFor={`mcs-range-to-${sheetId ?? "draft"}`}>Date to</Label>
              <Input
                id={`mcs-range-to-${sheetId ?? "draft"}`}
                type="date"
                value={newRangeTo}
                onChange={(event) => setNewRangeTo(event.target.value)}
                disabled={addingRange}
              />
            </div>
          </div>
          <Button
            disabled={addingRange || mcsReadOnly}
            onClick={async () => {
              const error = mcsRangeError(newRangeFrom, newRangeTo);
              if (error) {
                toast({
                  title: "Check the dates",
                  description: error,
                  variant: "destructive",
                });
                return;
              }
              setAddingRange(true);
              try {
                if (!(await saveSheet({ quiet: true }))) return;
                if (!sheetIdRef.current)
                  throw new Error(
                    "Save the current sheet before adding another page.",
                  );
                await onAddDateRange?.(
                  {
                    id: sheetIdRef.current,
                    month,
                    year,
                    dateFrom: dateFrom || null,
                    dateTo: dateTo || null,
                  },
                  { dateFrom: newRangeFrom, dateTo: newRangeTo },
                );
                setNewRangeOpen(false);
              } catch (error) {
                toast({
                  title: "Couldn't add the page",
                  description:
                    error instanceof Error ? error.message : "Please try again.",
                  variant: "destructive",
                });
              } finally {
                setAddingRange(false);
              }
            }}
          >
            {addingRange && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add
            Page
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={verifiedPickerOpen} onOpenChange={setVerifiedPickerOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add from Verified Timesheet</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground -mt-2">
            Only timesheets HR has verified, from workers with a Manpower login
            on this contract, show up here. Freelance/daily workers without an
            account still go through OCR.
          </p>
          {loadingVerified && (
            <div className="p-6 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          )}
          {!loadingVerified && verifiedEligible.length === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No verified timesheets match this SRF's picked workers and date
              range yet. If a worker's timesheet is verified but still isn't
              showing here, check that their name matches exactly what was
              picked in Stage 1, and that their timesheet dates actually overlap
              this SRF's period.
            </div>
          )}
          {!loadingVerified && verifiedEligible.length > 0 && (
            <div className="space-y-1.5">
              {verifiedEligible.map((v) => (
                <button
                  key={v.periodId}
                  onClick={() => addVerifiedTimesheet(v.periodId)}
                  disabled={addingVerifiedId != null}
                  className="w-full flex items-center justify-between gap-2 border rounded-md px-3 py-2 text-left hover:bg-muted/40 transition-colors disabled:opacity-60"
                >
                  <div>
                    <p className="text-sm font-medium">{v.workerName}</p>
                    <p className="text-xs text-muted-foreground">
                      {v.position || "No position set"} · {v.dateStart} –{" "}
                      {v.dateEnd}
                    </p>
                  </div>
                  {addingVerifiedId === v.periodId ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Plus className="w-4 h-4 shrink-0 text-muted-foreground" />
                  )}
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Per-worker cost pre-calculator. Reads the sheet's own totals; writes
          nothing back, so closing it leaves the MCS exactly as it was. */}
      {showCostCalculator && calcWorkerIndex != null && (
        <McsCostCalculatorDialog
          open
          onOpenChange={(open) => !open && setCalcWorkerIndex(null)}
          workerName={workers[calcWorkerIndex]?.workerName ?? ""}
          position={workers[calcWorkerIndex]?.position ?? ""}
          totals={sumWorker(workers[calcWorkerIndex] ?? emptyWorker())}
          allowTaPeriod={effectiveSorType === "Fixed SoR"}
          taTotals={taCostTotals(Object.entries(workers[calcWorkerIndex]?.days ?? {}).map(([d, day]) => ({
            ...day, dayOfWeek: periodDateFor(Number(d), month, year, hasCustomRange ? dateFrom : null).getDay(),
          })))}
          // Each worker's rate is their own. The dialog opens on this
          // worker's saved rate, or on nothing — never carried over from
          // whoever was costed last, which would quietly reprice someone.
          input={
            costInputs[
              costNameKey(workers[calcWorkerIndex]?.workerName ?? "")
            ] ?? DEFAULT_COST_INPUT
          }
          onApply={(input) => applyCost(calcWorkerIndex, input)}
          onClear={
            costInputs[costNameKey(workers[calcWorkerIndex]?.workerName ?? "")]
              ? () => clearCost(calcWorkerIndex)
              : undefined
          }
        />
      )}

      {/* Per-worker payroll import — the monthly counterpart. Also writes
          nothing back to the grid: it records which month the cost came from,
          and the figure itself is re-read server-side when the estimate is
          saved or accepted. */}
      {showPayrollImport && payrollWorkerIndex != null && (
        <McsPayrollImportDialog
          open
          onOpenChange={(open) => !open && setPayrollWorkerIndex(null)}
          workerName={workers[payrollWorkerIndex]?.workerName ?? ""}
          position={workers[payrollWorkerIndex]?.position ?? ""}
          lookup={lookupFor(workers[payrollWorkerIndex]?.workerName ?? "")}
          loading={payrollLookupQuery.isLoading}
          sheetMonth={month}
          sheetYear={year}
          pick={
            costPicks[
              costNameKey(workers[payrollWorkerIndex]?.workerName ?? "")
            ] ?? null
          }
          onApply={(pick) => applyCostPick(payrollWorkerIndex, pick)}
          onClear={
            costPicks[
              costNameKey(workers[payrollWorkerIndex]?.workerName ?? "")
            ]
              ? () => clearCostPick(payrollWorkerIndex)
              : undefined
          }
        />
      )}

      {/* Cost history — every superseded accepted cost, with its reason. */}
      <Dialog open={costHistoryOpen} onOpenChange={setCostHistoryOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Cost revision history</DialogTitle>
          </DialogHeader>
          {costHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              This cost has never been revised. The first accepted figures are
              R0.
            </p>
          ) : (
            <div className="space-y-4">
              {[...costHistory].reverse().map((rev) => (
                <div key={rev.revision} className="border rounded-md">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                    <div>
                      <span className="font-semibold text-sm">
                        R{rev.revision}
                      </span>{" "}
                      <span className="text-xs text-muted-foreground">
                        reopened by {rev.revisedByName || "someone"} on{" "}
                        {new Date(rev.revisedAt).toLocaleString("en-MY")}
                      </span>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">
                      RM {costMoney(rev.total)}
                    </span>
                  </div>
                  <p className="px-3 py-2 text-xs">
                    <span className="text-muted-foreground">Reason: </span>
                    {rev.reason}
                  </p>
                  <table className="w-full text-xs border-t">
                    <thead className="bg-muted/30">
                      <tr>
                        <th className="px-2 py-1 text-left">Worker</th>
                        <th className="px-2 py-1 text-right">Rate</th>
                        <th className="px-2 py-1 text-right">Days</th>
                        <th className="px-2 py-1 text-right">Normal h</th>
                        <th className="px-2 py-1 text-right">OT h</th>
                        <th className="px-2 py-1 text-right">Sun/PH h</th>
                        <th className="px-2 py-1 text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rev.lines.map((l, i) => (
                        <tr key={i} className="border-t">
                          <td className="px-2 py-1">{l.workerName}{l.period === "ta" && <span className="block text-muted-foreground">TA Period</span>}</td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {costMoney(l.hourlyRate)}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {l.workingDays}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {l.normalHours}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {l.otHours}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums">
                            {l.sunPhHours}
                          </td>
                          <td className="px-2 py-1 text-right tabular-nums font-medium">
                            {costMoney(l.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
