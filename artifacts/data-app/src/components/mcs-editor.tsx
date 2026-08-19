import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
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
} from "lucide-react";
import { useAuth } from "@/components/auth-provider";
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
import lenogHeader from "@/assets/lenog-header.jpg";
import lenogStamp from "@/assets/contractor-stamp.png";

// Vite-friendly worker setup — bundles pdf.js's worker as its own asset
// rather than needing it hosted separately.
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// OCR only understands raster images, so a PDF timesheet needs its first
// page rendered to a canvas and exported as a JPEG before it can be sent
// through the same upload path as a photographed/scanned image.
async function pdfFirstPageToImage(file: File): Promise<File> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.5 }); // higher scale = clearer OCR read
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to export canvas"))),
      "image/jpeg",
      0.92,
    );
  });
  return new File([blob], file.name.replace(/\.pdf$/i, ".jpg"), {
    type: "image/jpeg",
  });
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
}
interface WorkerRow {
  id?: number;
  workerName: string;
  position: string;
  qty?: string;
  sorItemId?: number | null;
  days: Record<number, DayData>;
}

type OcrConfidence = "high" | "medium" | "low";

interface OcrDraft {
  workerName: string;
  position: string;
  month: number;
  year: number;
  days: Record<
    number,
    {
      normal: number | null;
      ot: number | null;
      sunPh: number | null;
      confidence: OcrConfidence | null;
    }
  >;
}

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

function computeWorkingDay(
  normal: number | null,
  dayOfWeek: number,
): number | null {
  if (normal == null || normal === 0) return null;
  if (dayOfWeek === 0) return 0;
  if (dayOfWeek === 6 && normal >= 6) return 1;
  if (dayOfWeek >= 1 && dayOfWeek <= 5 && normal >= 8) return 1;
  return null;
}

function dayKey(d: number, type: "Normal" | "Ot" | "SunPh") {
  return `day${d}${type}` as const;
}

function rowToApiBody(w: WorkerRow, month: number, year: number) {
  const body: Record<string, unknown> = {
    workerName: w.workerName,
    position: w.position,
    month,
    year,
    sorItemId: w.sorItemId ?? null,
  };
  for (let d = 1; d <= 31; d++) {
    const day = w.days[d];
    body[dayKey(d, "Normal")] = day?.normal ?? null;
    body[dayKey(d, "Ot")] = day?.ot ?? null;
    body[dayKey(d, "SunPh")] = day?.sunPh ?? null;
    // Persist an explicit working-day mark inside the Normal column as a full 8h day
    if (day && (day.workingDay ?? 0) > 0 && day.normal == null) {
      body[dayKey(d, "Normal")] = 8;
    }
  }
  return body;
}

function apiToRow(
  entry: Record<string, unknown>,
  month: number,
  year: number,
  dateFrom?: string | null,
): WorkerRow {
  const days: Record<number, DayData> = {};
  for (let d = 1; d <= 31; d++) {
    const n = entry[dayKey(d, "Normal")];
    const o = entry[dayKey(d, "Ot")];
    const s = entry[dayKey(d, "SunPh")];
    if (n != null || o != null || s != null) {
      const normal = n != null ? Number(n) : null;
      const dow = periodDateFor(d, month, year, dateFrom).getDay();
      const wd = computeWorkingDay(normal, dow);
      days[d] = {
        workingDay: wd,
        normal: wd ? null : normal,
        ot: o != null ? Number(o) : null,
        sunPh: s != null ? Number(s) : null,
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

// Claim = workingDays*dailyNormal + normalHrs*hourlyNormal + otHrs*otHourlyNormal
// + sunPhHrs*otHourlySunday. MUST mirror the server claim formula exactly.
function workerClaim(
  sums: { workingDays: number; normal: number; ot: number; sunPh: number },
  sor: SorRow | null,
): number {
  if (!sor) return 0;
  return (
    sums.workingDays * num(sor.dailyNormal) +
    sums.normal * num(sor.hourlyNormal) +
    sums.ot * num(sor.otHourlyNormal) +
    sums.sunPh * num(sor.otHourlySunday)
  );
}

function sumWorker(w: WorkerRow) {
  let normal = 0,
    ot = 0,
    sunPh = 0,
    workingDays = 0;
  for (const d of Object.values(w.days)) {
    normal += d.normal ?? 0;
    ot += d.ot ?? 0;
    sunPh += d.sunPh ?? 0;
    workingDays += d.workingDay ?? 0;
  }
  return { normal, ot, sunPh, workingDays, total: normal + ot + sunPh };
}

function pageGrandFor(slice: WorkerRow[]) {
  return slice.reduce(
    (acc, w) => {
      const s = sumWorker(w);
      acc.workingDays += s.workingDays;
      acc.normal += s.normal;
      acc.ot += s.ot;
      acc.sunPh += s.sunPh;
      return acc;
    },
    { workingDays: 0, normal: 0, ot: 0, sunPh: 0 },
  );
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

export default function MCSEditor({
  contractId,
  sorContractId,
  sorType,
  initialMonth,
  initialYear,
  srfDateStart,
  srfDateEnd,
  srfType,
  defaultTab = "upload",
}: {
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
}) {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [acceptingClaim, setAcceptingClaim] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrDrafts, setOcrDrafts] = useState<OcrDraft[]>([]);
  const [selectedDraft, setSelectedDraft] = useState(0);
  const skipAutoLoadRef = useRef(false);
  const loadRequestIdRef = useRef(0);

  // Which Schedule of Rates the parent contract actually runs on. Fixed SoR
  // is the default; Direct SoR positions carry their own user-defined rate
  // lines instead of the five fixed rate columns, so only one of the two
  // queries below is ever enabled.
  const isDirectSor = sorType === "Direct SoR";

  // Schedule of Rates for the parent contract, used to derive the final claim.
  const { data: sorData } = useGetSorByContract(sorContractId ?? 0, {
    query: {
      queryKey: getGetSorByContractQueryKey(sorContractId ?? 0),
      enabled: !!sorContractId && !isDirectSor,
    },
  });
  const sorRows: SorRow[] = useMemo(
    () => (sorData ?? []) as SorRow[],
    [sorData],
  );

  // Direct SoR items, each with its registered rate lines nested underneath.
  // Same endpoint and query key ProposalTable uses, so the two share a cache.
  const { data: directSorData } = useQuery({
    queryKey: ["direct-sor", sorContractId],
    queryFn: async () => {
      const res = await fetch(`/api/contracts/${sorContractId}/direct-sor`);
      if (!res.ok) throw new Error("Failed to load Direct SoR");
      return res.json();
    },
    enabled: !!sorContractId && isDirectSor,
  });
  const directSorItems: DirectSorItem[] = useMemo(
    () => (directSorData ?? []) as DirectSorItem[],
    [directSorData],
  );

  // The one position list every dropdown and every position→SoR match reads,
  // whichever SoR type the contract is on.
  const positionOptions: SorOption[] = isDirectSor ? directSorItems : sorRows;

  const now = new Date();
  const srfPeriod = mcsPeriodFromSrf(srfDateStart, srfDateEnd, srfType);
  const [month, setMonth] = useState(
    initialMonth ?? srfPeriod?.month ?? now.getMonth() + 1,
  );
  const [year, setYear] = useState(
    initialYear ?? srfPeriod?.year ?? now.getFullYear(),
  );
  // Flexible date range overrides the fixed 15th–14th period.
  const [dateFrom, setDateFrom] = useState<string>(srfPeriod?.from ?? "");
  const [dateTo, setDateTo] = useState<string>(srfPeriod?.to ?? "");
  // The SRF's dates usually arrive a render or two after this mounts (the
  // form resets asynchronously), so the defaults are applied once more when
  // they show up — but only while nothing has been loaded or edited, so a
  // saved sheet's own period and any manual change always win.
  const srfPeriodAppliedRef = useRef(false);
  const [sheetId, setSheetId] = useState<number | null>(null);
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

  const grand = useMemo(
    () =>
      workers.reduce(
        (acc, w) => {
          const s = sumWorker(w);
          acc.workingDays += s.workingDays;
          acc.normal += s.normal;
          acc.ot += s.ot;
          acc.sunPh += s.sunPh;
          return acc;
        },
        { workingDays: 0, normal: 0, ot: 0, sunPh: 0 },
      ),
    [workers],
  );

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

  const claimRows = useMemo(() => {
    const money = (n: number) =>
      n > 0
        ? `RM${n.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
        : "";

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
            const rateNum = num(line.rate);
            const key = `${idx}-d${line.id}`;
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
              value: count * rateNum,
              key,
              itemCode: line.itemCode ?? null,
              durationUnit: line.unit || "",
            };
          });
        } else {
          const dn = num(sor?.dailyNormal);
          const hn = num(sor?.hourlyNormal);
          const otn = num(sor?.otHourlyNormal);
          const ots = num(sor?.otHourlySunday);
          const mn = num(sor?.monthlyRate);
          const defaults = [
            mn > 0 ? 1 : 0,
            sums.workingDays,
            sums.normal,
            sums.ot,
            sums.sunPh,
          ];
          const keys = [
            `${idx}-0`,
            `${idx}-1`,
            `${idx}-2`,
            `${idx}-3`,
            `${idx}-4`,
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
            rate: money(rates[i]),
            rateNum: rates[i],
            count: counts[i],
            value: counts[i] * rates[i],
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
        const workerTotal = visibleSubRows.reduce((s, r) => s + r.value, 0);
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
    claimOverrides,
  ]);

  const claimTotal = useMemo(
    () =>
      Number(claimRows.reduce((sum, r) => sum + r.workerTotal, 0).toFixed(2)),
    [claimRows],
  );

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

  // Keep workersRef in sync so effects can read current workers without dep issues.
  useEffect(() => {
    workersRef.current = workers;
  }, [workers]);

  // Reset sheet only when period or contract changes — NOT on tab switches.
  // Switching to the OCR tab must not wipe the in-memory Manpower Control Sheet grid.
  useEffect(() => {
    if (!skipAutoLoadRef.current) {
      setSheetId(null);
      setSignedBy(null);
      setWorkers(emptyWorkers());
      if (contractId && activeTab === "mcs") {
        autoLoadSheet(contractId, month, year);
      }
    }
    skipAutoLoadRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, year, contractId]);

  // When switching TO the Manpower Control Sheet tab, auto-load from server only if memory is empty.
  useEffect(() => {
    if (activeTab !== "mcs" || !contractId) return;
    const hasData = workersRef.current.some((w) => w.workerName.trim());
    if (!hasData) {
      autoLoadSheet(contractId, month, year);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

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
    if (sheetId) return { id: sheetId, created: false };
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
    setSheetId(sh.id);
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
      if (requestId !== loadRequestIdRef.current) return;
      const sheets = await res.json();
      if (requestId !== loadRequestIdRef.current) return;
      let sid: number;
      let sheetDateFrom: string | null = null;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        sheetDateFrom = sheets[0].dateFrom ?? null;
        if (sheets[0].dateFrom) setDateFrom(sheets[0].dateFrom);
        if (sheets[0].dateTo) setDateTo(sheets[0].dateTo);
        applyPreparedBy(sheets[0]);
      } else {
        setSignedBy(null);
        const cr = await fetch("/api/mcs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            month: m,
            year: y,
            contractId: cid,
            ...(hasCustomRange ? { dateFrom, dateTo } : {}),
          }),
        });
        if (requestId !== loadRequestIdRef.current) return;
        const sh = await cr.json();
        sid = sh.id;
      }
      setSheetId(sid);
      const er = await fetch(`/api/mcs/${sid}/entries`);
      if (requestId !== loadRequestIdRef.current) return;
      const entries: Record<string, unknown>[] = await er.json();
      if (requestId !== loadRequestIdRef.current) return;
      setWorkers(
        padWorkers(entries.map((e) => apiToRow(e, m, y, sheetDateFrom))),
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

      let imageFile: File;
      try {
        imageFile = isPdf ? await pdfFirstPageToImage(file) : file;
      } catch {
        toast({
          title: "Couldn't read PDF",
          description: "The PDF may be corrupted or password-protected",
          variant: "destructive",
        });
        return;
      }

      const url = URL.createObjectURL(imageFile);
      setPreviewUrl(url);
      setUploading(true);
      // The month/year the user explicitly selected above the drop zone is
      // authoritative — OCR's own reading of the date on the sheet is only
      // used as a sanity check, not to silently override that choice.
      const selectedMonth = month;
      const selectedYear = year;
      try {
        const fd = new FormData();
        fd.append("image", imageFile);
        const res = await fetch("/api/timesheets/ocr", {
          method: "POST",
          body: fd,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "OCR failed");
        const data = json.data as {
          month: number;
          year: number;
          workers?: OcrDraft[];
        };
        const workersOut = Array.isArray(data.workers) ? data.workers : [];
        const totalDays = new Date(selectedYear, selectedMonth, 0).getDate();
        const newDrafts: OcrDraft[] = workersOut.map((w) => {
          const draftDays: OcrDraft["days"] = {};
          for (let d = 1; d <= totalDays; d++) {
            const v = (
              w.days as Record<
                string,
                {
                  normal: number | null;
                  ot: number | null;
                  sunPh: number | null;
                  confidence?: OcrConfidence | null;
                }
              >
            )?.[String(d)];
            draftDays[d] = {
              normal: v?.normal ?? null,
              ot: v?.ot ?? null,
              sunPh: v?.sunPh ?? null,
              confidence: v?.confidence ?? null,
            };
          }
          return {
            workerName: w.workerName || "",
            position: w.position || "",
            month: selectedMonth,
            year: selectedYear,
            days: draftDays,
          };
        });
        if (newDrafts.length === 0)
          throw new Error("No workers detected in the image");
        // No client-side cap: the sheet grows a page at a time now, so
        // silently dropping drafts past the twelfth would lose work. The OCR
        // route still caps what a single image can yield.
        setOcrDrafts((prev) => [...prev, ...newDrafts]);
        const mismatch =
          data.month &&
          data.year &&
          (data.month !== selectedMonth || data.year !== selectedYear);
        toast({
          title: "OCR complete",
          description: mismatch
            ? `Extracted ${newDrafts.length} worker(s) for ${MONTHS[selectedMonth - 1]} ${selectedYear} — note: the sheet itself looks like it's dated ${MONTHS[(data.month || 1) - 1]} ${data.year}, double-check that's right.`
            : `Extracted ${newDrafts.length} worker(s)`,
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
    [toast, month, year],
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

  const updateDraftField = (
    idx: number,
    field: "workerName" | "position",
    val: string,
  ) => {
    setOcrDrafts((prev) =>
      prev.map((d, i) => (i === idx ? { ...d, [field]: val } : d)),
    );
  };

  const removeDraft = (idx: number) => {
    setOcrDrafts((prev) => prev.filter((_, i) => i !== idx));
    setSelectedDraft((s) => (s >= idx && s > 0 ? s - 1 : s));
  };

  const addAllOcrToMCS = () => {
    if (ocrDrafts.length === 0) return;
    const newWorkers: WorkerRow[] = ocrDrafts.map((draft) => {
      const days: Record<number, DayData> = {};
      const totalDays = new Date(draft.year, draft.month, 0).getDate();
      for (let d = 1; d <= totalDays; d++) {
        const v = draft.days[d];
        const normal = v?.normal ?? null;
        const dow = periodDateFor(
          d,
          draft.month,
          draft.year,
          dateFrom || null,
        ).getDay();
        const wd = computeWorkingDay(normal, dow);
        days[d] = {
          workingDay: wd,
          normal: wd ? null : normal,
          ot: v?.ot ?? null,
          sunPh: v?.sunPh ?? null,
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
        const idx = copy.findIndex((w) => !w.workerName.trim());
        if (idx === -1) copy.push(nw);
        else copy[idx] = nw;
      }
      return padWorkers(copy);
    });
    const count = ocrDrafts.length;
    setOcrDrafts([]);
    setSelectedDraft(0);
    setPreviewUrl(null);
    skipAutoLoadRef.current = true;
    setActiveTab("mcs");
    toast({
      title: "Added to Manpower Control Sheet",
      description: `${count} worker(s) added to the sheet`,
    });
  };

  const loadSheet = async () => {
    setLoadingSheet(true);
    try {
      const contractFilter = contractId ? `&contractId=${contractId}` : "";
      const res = await fetch(
        `/api/mcs?month=${month}&year=${year}${contractFilter}`,
      );
      const sheets = await res.json();
      let sid: number;
      let sheetDateFrom: string | null = null;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        setSheetId(sid);
        sheetDateFrom = sheets[0].dateFrom ?? null;
        if (sheets[0].dateFrom) setDateFrom(sheets[0].dateFrom);
        if (sheets[0].dateTo) setDateTo(sheets[0].dateTo);
        applyPreparedBy(sheets[0]);
      } else {
        setSignedBy(null);
        const cr = await fetch("/api/mcs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            month,
            year,
            ...(contractId ? { contractId } : {}),
            ...(hasCustomRange ? { dateFrom, dateTo } : {}),
          }),
        });
        const sh = await cr.json();
        sid = sh.id;
        setSheetId(sid);
      }
      const er = await fetch(`/api/mcs/${sid}/entries`);
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(
        padWorkers(entries.map((e) => apiToRow(e, month, year, sheetDateFrom))),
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

  const saveSheet = async () => {
    setSaving(true);
    try {
      const { id: sid, created } = await ensureSheet();
      if (!created && hasCustomRange) {
        // Persist date range changes on existing sheet
        await fetch(`/api/mcs/${sid}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dateFrom, dateTo }),
        });
      }
      for (const w of workers) {
        if (!w.workerName.trim()) continue;
        const body = rowToApiBody(w, month, year);
        if (w.id) {
          await fetch(`/api/mcs/${sid}/entries/${w.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        } else {
          const res = await fetch(`/api/mcs/${sid}/entries`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const created = await res.json();
          w.id = created.id;
        }
      }
      setWorkers([...workers]);
      toast({
        title: "Saved",
        description: "Manpower Control Sheet saved to database",
      });
    } catch {
      toast({
        title: "Error",
        description: "Failed to save",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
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
        const normal = e.normalHours != null ? Number(e.normalHours) : null;
        const wd = computeWorkingDay(normal, entryDate.getDay());
        days[dayNum] = {
          workingDay: wd,
          normal: wd ? null : normal,
          ot: e.normalOtHours != null ? Number(e.normalOtHours) : null,
          sunPh: e.sunPhOtHours != null ? Number(e.sunPhOtHours) : null,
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

  const acceptClaim = async () => {
    if (!sheetId) return;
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

      const res = await fetch(`/api/mcs/${sheetId}/accept-claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: claimTotal, lines }),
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
      if (contractId) {
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
        await qc.invalidateQueries({
          queryKey: getGetProposalsByContractQueryKey(contractId, {
            category: "invoice",
          }),
        });
      }
      toast({
        title: "Final Claim accepted",
        description: `RM ${claimTotal.toLocaleString("en-MY", { minimumFractionDigits: 2 })} now reflected in Stage 5, invoice line items synced`,
      });
    } catch (err) {
      toast({
        title: "Error",
        description:
          err instanceof Error ? err.message : "Failed to accept Final Claim",
        variant: "destructive",
      });
    } finally {
      setAcceptingClaim(false);
    }
  };

  const clearSheet = async () => {
    if (!sheetId) return;
    setSaving(true);
    try {
      await fetch(`/api/mcs/${sheetId}`, { method: "DELETE" });
      setSheetId(null);
      setSignedBy(null);
      setWorkers(emptyWorkers());
      setClaimOverrides({});
      if (contractId)
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
      toast({
        title: "Cleared",
        description: "Manpower Control Sheet discarded",
      });
    } catch {
      toast({
        title: "Error",
        description: "Failed to clear sheet",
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
      if (contractId)
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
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
      if (contractId)
        await qc.invalidateQueries({
          queryKey: getGetContractQueryKey(contractId),
        });
      setWorkers((prev) => {
        if (pagesFor(prev.length) <= 1) return prev;
        return [
          ...prev.slice(0, start),
          ...prev.slice(start + WORKERS_PER_PAGE),
        ];
      });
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

  const updateDayCell = (
    workerIdx: number,
    day: number,
    type: "normal" | "ot" | "sunPh" | "workingDay",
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
        const num = val === "" ? null : Number(val);
        if (num != null && Number.isNaN(num)) return w;
        if (type === "normal") {
          dd.normal = num;
        } else if (type === "workingDay") {
          dd.workingDay = num;
          if (num === 1) dd.normal = null;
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
        `${pd.label}\nD`,
        `${pd.label}\nHN`,
        `${pd.label}\nOTN`,
        `${pd.label}\nOTS`,
      );
    headers.push(
      "Total Days",
      "Total OT/hour N",
      "Total OT/hour OT",
      "Total OT/hour S",
    );
    const rows: (string | number | null)[][] = [[title], [], headers];
    workers.forEach((w, i) => {
      if (!w.workerName.trim()) return;
      const s = sumWorker(w);
      const row: (string | number | null)[] = [
        i + 1,
        w.workerName,
        w.position,
        w.qty ?? "",
      ];
      for (const pd of periodDays) {
        const day = w.days[pd.day];
        row.push(
          day?.workingDay ?? null,
          day?.normal ?? null,
          day?.ot ?? null,
          day?.sunPh ?? null,
        );
      }
      row.push(
        s.workingDays || null,
        s.normal || null,
        s.ot || null,
        s.sunPh || null,
      );
      rows.push(row);
    });
    rows.push([]);
    rows.push(["", "", "", "TOTAL DAYS", grand.workingDays]);
    rows.push(["", "", "", "TOTAL NORMAL WORKING (HOURS)", grand.normal]);
    rows.push(["", "", "", "TOTAL OT (HOURS)", grand.ot]);
    rows.push(["", "", "", "TOTAL SUN & PH (HOURS)", grand.sunPh]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
    XLSX.utils.book_append_sheet(wb, ws, "Manpower Control Sheet");
    XLSX.writeFile(
      wb,
      `Manpower_Control_Sheet_${MON_ABBR[month - 1]}${MON_ABBR[nextMonth - 1]}_${year}.xlsx`,
    );
    toast({ title: "Exported", description: "Excel downloaded" });
  };

  const SUB_ROWS: { label: string; field: "normal" | "ot" | "sunPh" | null }[] =
    [
      { label: "", field: null },
      { label: "HOURLY NORMAL", field: "normal" },
      { label: "OT NORMAL", field: "ot" },
      { label: "OT SUN/PH", field: "sunPh" },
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
          currentUser?.role === "super_admin") && (
          <Button
            variant="ghost"
            size={size}
            onClick={unsignSheet}
            disabled={signing}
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
        disabled={signing}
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

  return (
    <div className="border border-border rounded-xl overflow-hidden bg-card">
      {/* Header with tabs */}
      <div className="flex gap-0 border-b border-border">
        {(["upload", "mcs"] as const).map((tab) => (
          <button
            type="button"
            key={tab}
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
                      OCR Result — {ocrDrafts.length} worker(s) detected
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Review &amp; edit before adding
                    </span>
                  </div>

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
                      const totalDays = new Date(
                        draft.year,
                        draft.month,
                        0,
                      ).getDate();
                      const worked = Object.values(draft.days).filter(
                        (v) =>
                          v.normal != null || v.ot != null || v.sunPh != null,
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
                              (v) =>
                                (v.normal != null ||
                                  v.ot != null ||
                                  v.sunPh != null) &&
                                v.confidence === "low",
                            ).length;
                            const medCount = Object.values(draft.days).filter(
                              (v) =>
                                (v.normal != null ||
                                  v.ot != null ||
                                  v.sunPh != null) &&
                                v.confidence === "medium",
                            ).length;
                            if (lowCount === 0 && medCount === 0) return null;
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
                              </div>
                            );
                          })()}
                          <div className="overflow-x-auto rounded border border-border max-h-80">
                            <table className="text-xs w-full">
                              <thead className="sticky top-0 z-10">
                                <tr className="bg-muted">
                                  <th className="px-2 py-1 text-left">Day</th>
                                  <th className="px-2 py-1">Normal</th>
                                  <th className="px-2 py-1">OT</th>
                                  <th className="px-2 py-1">Sun/PH</th>
                                  <th className="px-2 py-1">Confidence</th>
                                </tr>
                              </thead>
                              <tbody>
                                {Array.from({ length: totalDays }, (_, i) => {
                                  const d = i + 1;
                                  const dateObj = periodDateFor(
                                    d,
                                    draft.month ?? 1,
                                    draft.year,
                                  );
                                  const dayName = DAY_NAMES[dateObj.getDay()];
                                  const fullDate = `${d} ${MONTHS[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
                                  const vals = draft.days[d];
                                  const hasData =
                                    vals &&
                                    (vals.normal != null ||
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
                                  const confidence = vals?.confidence ?? null;
                                  const confidenceRowClass = hasData
                                    ? confidence === "low"
                                      ? "bg-red-50"
                                      : confidence === "medium"
                                        ? "bg-amber-50"
                                        : confidence === "high"
                                          ? ""
                                          : "" // no confidence data (e.g. manually added row) — no tint either way
                                    : "";
                                  return (
                                    <tr
                                      key={d}
                                      className={`border-t border-border ${isWeekend ? "bg-rose-50/60" : !hasData ? "bg-muted/30" : confidenceRowClass}`}
                                    >
                                      <td className="px-2 py-0.5 font-medium whitespace-nowrap">
                                        <span
                                          className={`inline-block w-8 text-[10px] font-semibold ${isWeekend ? "text-rose-600" : "text-muted-foreground"}`}
                                        >
                                          {dayName}
                                        </span>
                                        <span>{fullDate}</span>
                                      </td>
                                      <td className="px-1 py-0.5">
                                        <Input
                                          type="number"
                                          min="0"
                                          max="24"
                                          step="0.5"
                                          value={vals?.normal ?? ""}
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
                      <Plus className="w-4 h-4 mr-1" /> Add all to Manpower
                      Control Sheet ({ocrDrafts.length})
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setOcrDrafts([]);
                        setSelectedDraft(0);
                        setPreviewUrl(null);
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
                className="gap-2"
              >
                <FileCheck className="w-4 h-4" /> Add from Verified Timesheet
              </Button>
              <Button variant="outline" onClick={addPage} className="gap-2">
                <Plus className="w-4 h-4" /> Add Page
              </Button>
              {!sorContractId && signControl("default")}
              <div className="flex-1" />
              <Button variant="outline" onClick={exportExcel} className="gap-2">
                <FileSpreadsheet className="w-4 h-4" /> Export Excel
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  printArea("mcs", {
                    isolate: true,
                    fileName: meta.srfNo ? `MCS-${meta.srfNo}` : "MCS",
                  })
                }
                className="gap-2"
              >
                <Printer className="w-4 h-4" /> Print / Save PDF
              </Button>
              <Button
                onClick={saveSheet}
                disabled={saving}
                className="bg-primary text-primary-foreground hover:bg-primary/90 gap-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{" "}
                Save Manpower Control Sheet
              </Button>
              <Button
                variant="destructive"
                onClick={clearSheet}
                disabled={saving || !sheetId}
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
            <div className="max-h-[75vh] overflow-auto overscroll-contain print:max-h-none print:overflow-visible">
            <div className="mcs-print-area">
              {Array.from({ length: pageCount }, (_, pageIdx) => {
                const start = pageIdx * WORKERS_PER_PAGE;
                const pageWorkerSlice = workers.slice(
                  start,
                  start + WORKERS_PER_PAGE,
                );
                const pg = pageGrandFor(pageWorkerSlice);
                const pageTotalsRows = [
                  { label: "TOTAL DAYS", value: pg.workingDays || 0 },
                  {
                    label: "TOTAL NORMAL WORKING (HOURS)",
                    value: pg.normal || 0,
                  },
                  { label: "TOTAL OT (HOURS)", value: pg.ot || 0 },
                  { label: "TOTAL SUN & PH (HOURS)", value: pg.sunPh || 0 },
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
                            <col style={{ width: 44 }} />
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
                              <th
                                rowSpan={2}
                                className="border border-black leading-tight"
                              >
                                TOTAL
                                <br />
                                Days
                              </th>
                              <th
                                rowSpan={2}
                                className="border border-black leading-tight"
                              >
                                TOTAL
                                <br />
                                OT/hour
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
                              const s = sumWorker(w);
                              return (
                                <Fragment key={globalWi}>
                                  {SUB_ROWS.map((sub, ri) => {
                                    const isMain = ri === 0;
                                    return (
                                      <tr key={ri}>
                                        {isMain && (
                                          <td
                                            rowSpan={4}
                                            className="border border-black text-center align-top font-medium"
                                          >
                                            {globalWi + 1}
                                          </td>
                                        )}
                                        {isMain && (
                                          <td
                                            rowSpan={4}
                                            className="border border-black align-top p-0"
                                          >
                                            <div className="flex items-start">
                                              <input
                                                value={w.workerName}
                                                onChange={(e) =>
                                                  updateWorkerField(
                                                    globalWi,
                                                    "workerName",
                                                    e.target.value,
                                                  )
                                                }
                                                placeholder="Name"
                                                className="flex-1 min-w-0 px-1 py-0.5 bg-transparent outline-none text-[9px] uppercase focus:bg-yellow-50"
                                              />
                                              {w.workerName.trim() && (
                                                <button
                                                  type="button"
                                                  title="Clear worker"
                                                  onClick={() =>
                                                    deleteWorker(globalWi)
                                                  }
                                                  className="px-0.5 pt-0.5 text-gray-400 hover:text-red-600"
                                                >
                                                  <Trash2 className="w-3 h-3" />
                                                </button>
                                              )}
                                            </div>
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
                                          {isMain ? (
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
                                          const value = isMain
                                            ? day?.workingDay
                                            : sub.field
                                              ? day?.[sub.field]
                                              : null;
                                          return (
                                            <td
                                              key={di}
                                              className={`border border-black p-0 ${pd.isWeekend ? "bg-gray-100" : ""}`}
                                            >
                                              <input
                                                value={value ?? ""}
                                                onChange={(e) =>
                                                  updateDayCell(
                                                    globalWi,
                                                    pd.day,
                                                    isMain
                                                      ? "workingDay"
                                                      : (sub.field as
                                                          | "normal"
                                                          | "ot"
                                                          | "sunPh"),
                                                    e.target.value,
                                                  )
                                                }
                                                className="w-full text-center bg-transparent outline-none text-[9px] px-0 focus:bg-yellow-50"
                                              />
                                            </td>
                                          );
                                        })}
                                        {/* TOTAL Days */}
                                        <td
                                          className={`border border-black text-center font-semibold ${isMain ? "" : "bg-gray-300"}`}
                                        >
                                          {isMain ? s.workingDays || "" : ""}
                                        </td>
                                        {/* TOTAL OT/hour */}
                                        <td
                                          className={`border border-black text-center font-semibold ${isMain ? "bg-gray-300" : ""}`}
                                        >
                                          {isMain
                                            ? ""
                                            : ri === 1
                                              ? s.normal || 0
                                              : ri === 2
                                                ? s.ot || 0
                                                : s.sunPh || 0}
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
                                  colSpan={6}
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

            {/* Claim Summary — cross-referenced with Schedule of Rates */}
            {sorContractId ? (
              <div className="border border-border rounded-lg bg-card p-4">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <Calculator className="w-4 h-4 text-primary" />
                  <h3 className="font-semibold text-sm">Final Claim</h3>
                  <span className="text-xs text-muted-foreground">
                    for period
                  </span>
                  <Select
                    value={String(month)}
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
                {positionOptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No {isDirectSor ? "Direct " : ""}Schedule of Rates found for
                    this contract. Add SoR items
                    {isDirectSor ? " and their rate lines" : ""} in Stage 2 to
                    compute the final claim.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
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
                            Count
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
                                        onChange={(e) => {
                                          const val = parseFloat(
                                            e.target.value,
                                          );
                                          setClaimOverrides((prev) => ({
                                            ...prev,
                                            [sub.key]: Number.isNaN(val)
                                              ? 0
                                              : val,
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
                          <td
                            colSpan={5}
                            className="px-2 py-2 text-right border border-border"
                          >
                            FINAL CLAIM AMOUNT
                          </td>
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
                    <div className="flex items-center justify-end mt-2 gap-2">
                      <div className="flex items-center gap-2 shrink-0">
                        {signControl("sm")}
                        <Button
                          size="sm"
                          onClick={acceptClaim}
                          disabled={
                            acceptingClaim || !sheetId || claimRows.length === 0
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
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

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
    </div>
  );
}
