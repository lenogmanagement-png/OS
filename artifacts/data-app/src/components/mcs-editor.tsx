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
} from "lucide-react";
import { printArea } from "@/lib/print-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useQueryClient } from "@tanstack/react-query";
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
type SrfKind = "monthly" | "daily";

// One plotted timesheet day as returned by the server plotting engine
// (artifacts/api-server/src/lib/timesheet-hours.ts). The server applies the
// hours rules; the browser only displays, lets the reviewer correct, and
// places the result into the MCS by real date.
interface OcrDay {
  date: string; // YYYY-MM-DD
  dayType: "weekday" | "saturday" | "sunday" | "holiday";
  holidayName: string | null;
  timeIn: string | null;
  timeOut: string | null;
  workedMinutes: number | null;
  workingDay: 1 | null;
  hourlyNormal: number | null;
  ot: number | null;
  sunPh: number | null;
  flags: string[];
  confidence?: OcrConfidence | null;
  writtenNormal?: number | null;
  writtenOt?: number | null;
  writtenSunPh?: number | null;
  otCrossedOut?: boolean;
}

interface OcrDraft {
  workerName: string;
  position: string;
  srfKind: SrfKind;
  period: { dateFrom: string; dateTo: string };
  days: Record<string, OcrDay>; // keyed by ISO date
  imageUrl?: string;
}

const MAX_SHEET_DAYS = 31;

function isoToDate(iso: string): Date {
  return new Date(iso + "T00:00:00");
}
function dateToIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDaysIso(iso: string, n: number): string {
  const d = isoToDate(iso);
  d.setDate(d.getDate() + n);
  return dateToIso(d);
}
function daysBetweenIso(a: string, b: string): number {
  return Math.round(
    (isoToDate(b).getTime() - isoToDate(a).getTime()) / 86400000,
  );
}
function isoRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDaysIso(d, 1))
    out.push(d);
  return out;
}
function fmtIsoShort(iso: string): string {
  const d = isoToDate(iso);
  return `${d.getDate()} ${MON_ABBR[d.getMonth()]} ${d.getFullYear()}`;
}
function kindOfContractType(type: unknown): SrfKind {
  return String(type ?? "")
    .trim()
    .toLowerCase() === "monthly manpower"
    ? "monthly"
    : "daily";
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

const WORKERS_PER_PAGE = 6;
const MAX_PAGES = 2;
const WORKER_SLOTS = WORKERS_PER_PAGE * MAX_PAGES; // 12 total
const MAX_WORKERS = WORKER_SLOTS;

function emptyWorker(): WorkerRow {
  return { workerName: "", position: "", qty: "", days: {} };
}
function emptyWorkers(n = WORKER_SLOTS): WorkerRow[] {
  return Array.from({ length: n }, emptyWorker);
}
function padWorkers(list: WorkerRow[], n = WORKER_SLOTS): WorkerRow[] {
  const out = list.slice();
  while (out.length < n) out.push(emptyWorker());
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

// A saved Normal value is read back as a Day mark (1) or as Hourly Normal
// hours. A Day mark is stored as 8 (see rowToApiBody). Saturday depends on
// the SRF type: Monthly Manpower Saturdays are always a Day; daily manpower
// Saturdays are Hourly Normal (first 6 hours) unless the 8 hour Day marker
// was stored.
function computeWorkingDay(
  normal: number | null,
  dayOfWeek: number,
  kind: SrfKind = "daily",
): number | null {
  if (normal == null || normal === 0) return null;
  if (dayOfWeek === 0) return 0;
  if (dayOfWeek === 6) return kind === "monthly" || normal >= 8 ? 1 : null;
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
  kind: SrfKind = "daily",
): WorkerRow {
  const days: Record<number, DayData> = {};
  for (let d = 1; d <= 31; d++) {
    const n = entry[dayKey(d, "Normal")];
    const o = entry[dayKey(d, "Ot")];
    const s = entry[dayKey(d, "SunPh")];
    if (n != null || o != null || s != null) {
      const normal = n != null ? Number(n) : null;
      const dow = periodDateFor(d, month, year, dateFrom).getDay();
      const wd = computeWorkingDay(normal, dow, kind);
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
function matchSorId(position: string, sorRows: SorRow[]): number | null {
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
function resolveSor(w: WorkerRow, sorRows: SorRow[]): SorRow | null {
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

export default function MCSEditor({
  contractId,
  sorContractId,
  initialMonth,
  initialYear,
  defaultTab = "upload",
}: {
  contractId?: number;
  sorContractId?: number;
  initialMonth?: number;
  initialYear?: number;
  defaultTab?: "upload" | "mcs";
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [acceptingClaim, setAcceptingClaim] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrDrafts, setOcrDrafts] = useState<OcrDraft[]>([]);
  // SRF type drives the hours rules. Read from the SRF when there is one;
  // on the standalone Timesheet page the user picks it.
  const [srfKind, setSrfKind] = useState<SrfKind>("daily");
  const [srfType, setSrfType] = useState<string | null>(null);
  const srfKindRef = useRef<SrfKind>("daily");
  const [pendingUploads, setPendingUploads] = useState(0);
  // Labuan public holidays (served by the API) so the review table can mark
  // PH days even when nothing was worked.
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch("/api/timesheets/holidays")
      .then((r) => (r.ok ? r.json() : {}))
      .then((h: Record<string, string> | null) => setHolidays(h ?? {}))
      .catch(() => {});
  }, []);
  const uploading = pendingUploads > 0;
  const [selectedDraft, setSelectedDraft] = useState(0);
  const skipAutoLoadRef = useRef(false);
  const loadRequestIdRef = useRef(0);

  // Schedule of Rates for the parent contract, used to derive the final claim.
  const { data: sorData } = useGetSorByContract(sorContractId ?? 0, {
    query: {
      queryKey: getGetSorByContractQueryKey(sorContractId ?? 0),
      enabled: !!sorContractId,
    },
  });
  const sorRows: SorRow[] = useMemo(
    () => (sorData ?? []) as SorRow[],
    [sorData],
  );

  const now = new Date();
  const [month, setMonth] = useState(initialMonth ?? now.getMonth() + 1);
  const [year, setYear] = useState(initialYear ?? now.getFullYear());
  // Flexible date range overrides the fixed 15th–14th period.
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [sheetId, setSheetId] = useState<number | null>(null);
  const [workers, setWorkers] = useState<WorkerRow[]>(emptyWorkers());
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
    return workers
      .map((w, idx) => ({ w, idx }))
      .filter(({ w }) => w.workerName.trim())
      .map(({ w, idx }) => {
        const sums = sumWorker(w);
        const sor = resolveSor(w, sorRows);
        const autoId = matchSorId(w.position, sorRows);
        const autoName =
          autoId != null
            ? (sorRows.find((r) => r.id === autoId)?.itemDescription ?? "")
            : "";
        const selectValue = w.sorItemId != null ? String(w.sorItemId) : "auto";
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
        const subRows: {
          label: string;
          rate: string;
          rateNum: number;
          count: number;
          value: number;
          key: string;
        }[] = [
          {
            label: "Month",
            rate:
              mn > 0
                ? `RM${mn.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                : "",
            rateNum: mn,
            count: counts[0],
            value: counts[0] * mn,
            key: keys[0],
          },
          {
            label: "Normal Days",
            rate:
              dn > 0
                ? `RM${dn.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                : "",
            rateNum: dn,
            count: counts[1],
            value: counts[1] * dn,
            key: keys[1],
          },
          {
            label: "Normal Hours",
            rate:
              hn > 0
                ? `RM${hn.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                : "",
            rateNum: hn,
            count: counts[2],
            value: counts[2] * hn,
            key: keys[2],
          },
          {
            label: "Normal OT Hours",
            rate:
              otn > 0
                ? `RM${otn.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                : "",
            rateNum: otn,
            count: counts[3],
            value: counts[3] * otn,
            key: keys[3],
          },
          {
            label: "Sun/PH OT Hours",
            rate:
              ots > 0
                ? `RM${ots.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`
                : "",
            rateNum: ots,
            count: counts[4],
            value: counts[4] * ots,
            key: keys[4],
          },
        ];
        const workerTotal = subRows.reduce((s, r) => s + r.value, 0);
        return {
          idx,
          workerName: w.workerName,
          position: w.position,
          autoName,
          selectValue,
          sor,
          subRows,
          workerTotal,
        };
      });
  }, [workers, sorRows, claimOverrides]);

  const claimTotal = useMemo(
    () =>
      Number(claimRows.reduce((sum, r) => sum + r.workerTotal, 0).toFixed(2)),
    [claimRows],
  );

  // The SRF record, fetched once per contract. Its Type decides the hours
  // rules (Monthly Manpower versus daily manpower), so sheet loaders await it
  // before turning saved values back into Day marks.
  const contractInfo = useMemo<Promise<Record<string, unknown> | null>>(
    () =>
      contractId
        ? fetch(`/api/contracts/${contractId}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    [contractId],
  );
  const resolveKind = async (): Promise<SrfKind> => {
    const c = await contractInfo;
    return c ? kindOfContractType(c.type) : srfKindRef.current;
  };

  // Pre-fill letterhead metadata from the contract.
  useEffect(() => {
    if (!contractId) return;
    let active = true;
    contractInfo
      .then((c: Record<string, unknown> | null) => {
        if (!active || !c) return;
        setSrfType((c.type as string) || null);
        setSrfKind(kindOfContractType(c.type));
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
  }, [contractId, contractInfo]);

  useEffect(() => {
    srfKindRef.current = srfKind;
  }, [srfKind]);

  // Keep workersRef in sync so effects can read current workers without dep issues.
  useEffect(() => {
    workersRef.current = workers;
  }, [workers]);

  // Reset sheet only when period or contract changes — NOT on tab switches.
  // Switching to the OCR tab must not wipe the in-memory Manpower Control Sheet grid.
  useEffect(() => {
    if (!skipAutoLoadRef.current) {
      setSheetId(null);
      setWorkers(emptyWorkers());
      // A date range belongs to one sheet; never carry it into another month.
      setDateFrom("");
      setDateTo("");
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
      } else {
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
      const kind = await resolveKind();
      if (requestId !== loadRequestIdRef.current) return;
      setWorkers(
        padWorkers(entries.map((e) => apiToRow(e, m, y, sheetDateFrom, kind))),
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
      setPendingUploads((n) => n + 1);
      // The month/year selected above the drop zone is only a fallback: the
      // timesheet's own dates decide the MCS period.
      const selectedMonth = month;
      const selectedYear = year;
      try {
        const fd = new FormData();
        fd.append("image", imageFile);
        fd.append("month", String(selectedMonth));
        fd.append("year", String(selectedYear));
        fd.append("srfKind", srfKindRef.current);
        if (contractId) fd.append("contractId", String(contractId));
        const res = await fetch("/api/timesheets/ocr", {
          method: "POST",
          body: fd,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "OCR failed");
        const data = json.data as {
          srfKind: SrfKind;
          period: { dateFrom: string; dateTo: string } | null;
          workers?: { workerName: string; position: string; days: OcrDay[] }[];
        };
        if (!data.period)
          throw new Error(
            "Could not work out the dates on this timesheet. Check the month selected above and try again.",
          );
        const period = data.period;
        const workersOut = Array.isArray(data.workers) ? data.workers : [];
        const newDrafts: OcrDraft[] = workersOut.map((w) => ({
          workerName: w.workerName || "",
          position: w.position || "",
          srfKind: data.srfKind,
          period,
          imageUrl: url,
          days: Object.fromEntries(w.days.map((d) => [d.date, d])),
        }));
        if (newDrafts.length === 0)
          throw new Error("No workers detected in the image");
        setOcrDrafts((prev) => [...prev, ...newDrafts].slice(0, MAX_WORKERS));
        const flagged = newDrafts.reduce(
          (n, d) =>
            n + Object.values(d.days).filter((x) => x.flags.length).length,
          0,
        );
        toast({
          title: "OCR complete",
          description: `${newDrafts.length} worker(s), ${fmtIsoShort(period.dateFrom)} to ${fmtIsoShort(period.dateTo)}.${flagged ? ` ${flagged} day(s) flagged for checking.` : ""}`,
        });
      } catch (err: unknown) {
        toast({
          title: "OCR failed",
          description: err instanceof Error ? err.message : "OCR failed",
          variant: "destructive",
        });
      } finally {
        setPendingUploads((n) => Math.max(0, n - 1));
      }
    },
    [toast, month, year, contractId],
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

  // Reviewer corrected a misread time: re-plot that day with the same
  // server rules (no AI call).
  const replotDraftDay = async (
    idx: number,
    date: string,
    patch: { timeIn?: string; timeOut?: string },
  ) => {
    const draft = ocrDrafts[idx];
    if (!draft) return;
    const prevDay = draft.days[date];
    const timeIn = patch.timeIn ?? prevDay?.timeIn ?? null;
    const timeOut = patch.timeOut ?? prevDay?.timeOut ?? null;
    try {
      const res = await fetch("/api/timesheets/plot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contractId: contractId ?? null,
          srfKind: draft.srfKind,
          days: [
            {
              date,
              timeIn: timeIn || null,
              timeOut: timeOut || null,
              writtenNormal: prevDay?.writtenNormal ?? null,
              writtenOt: prevDay?.writtenOt ?? null,
              writtenSunPh: prevDay?.writtenSunPh ?? null,
              otCrossedOut: prevDay?.otCrossedOut ?? false,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not re-plot");
      const plotted = json.days?.[0] as OcrDay | undefined;
      if (!plotted) return;
      setOcrDrafts((prev) =>
        prev.map((d, i) =>
          i === idx
            ? {
                ...d,
                days: {
                  ...d.days,
                  [date]: {
                    ...plotted,
                    timeIn: plotted.timeIn ?? (timeIn || null),
                    timeOut: plotted.timeOut ?? (timeOut || null),
                    writtenNormal: prevDay?.writtenNormal ?? null,
                    writtenOt: prevDay?.writtenOt ?? null,
                    writtenSunPh: prevDay?.writtenSunPh ?? null,
                    otCrossedOut: prevDay?.otCrossedOut ?? false,
                    confidence: null,
                    flags: [...plotted.flags, "Time corrected by reviewer."],
                  },
                },
              }
            : d,
        ),
      );
    } catch (err: unknown) {
      toast({
        title: "Could not re-plot this day",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    }
  };

  // Reviewer overrides a plotted value directly.
  const setDraftDayValue = (
    idx: number,
    date: string,
    field: "workingDay" | "hourlyNormal" | "ot" | "sunPh",
    raw: string,
  ) => {
    const parsed = raw === "" ? null : parseFloat(raw);
    const value =
      parsed == null || Number.isNaN(parsed)
        ? null
        : field === "workingDay"
          ? parsed > 0
            ? 1
            : null
          : parsed;
    setOcrDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const cur: OcrDay = d.days[date] ?? {
          date,
          dayType: "weekday",
          holidayName: null,
          timeIn: null,
          timeOut: null,
          workedMinutes: null,
          workingDay: null,
          hourlyNormal: null,
          ot: null,
          sunPh: null,
          flags: [],
        };
        return {
          ...d,
          days: { ...d.days, [date]: { ...cur, [field]: value } as OcrDay },
        };
      }),
    );
  };

  // Turn a draft's days into MCS columns for a sheet whose day 1 is `from`.
  const draftToDays = (
    draft: OcrDraft,
    from: string,
    to: string,
  ): Record<number, DayData> => {
    const days: Record<number, DayData> = {};
    for (const day of Object.values(draft.days)) {
      if (day.date < from || day.date > to) continue;
      if (
        day.workingDay == null &&
        day.hourlyNormal == null &&
        day.ot == null &&
        day.sunPh == null
      )
        continue;
      days[daysBetweenIso(from, day.date) + 1] = {
        workingDay: day.workingDay,
        normal: day.workingDay ? null : day.hourlyNormal,
        ot: day.ot,
        sunPh: day.sunPh,
      };
    }
    return days;
  };

  const sameName = (a: string, b: string) =>
    a.trim().replace(/\s+/g, " ").toLowerCase() ===
    b.trim().replace(/\s+/g, " ").toLowerCase();

  // Merge drafts into a worker list: same name (ignoring case and spacing)
  // updates that worker's days; a new name takes the next empty slot.
  const mergeDrafts = (
    list: WorkerRow[],
    drafts: OcrDraft[],
    from: string,
    to: string,
  ): { rows: WorkerRow[]; dropped: string[] } => {
    const rows = list.map((w) => ({ ...w, days: { ...w.days } }));
    const dropped: string[] = [];
    for (const draft of drafts) {
      const days = draftToDays(draft, from, to);
      if (Object.keys(days).length === 0) continue;
      const name = draft.workerName.trim();
      const existing = name
        ? rows.findIndex(
            (w) => w.workerName.trim() && sameName(w.workerName, name),
          )
        : -1;
      if (existing >= 0) {
        rows[existing].days = { ...rows[existing].days, ...days };
        if (!rows[existing].position && draft.position)
          rows[existing].position = draft.position;
        continue;
      }
      const row: WorkerRow = {
        workerName: name,
        position: draft.position || "",
        qty: "",
        sorItemId: matchSorId(draft.position, sorRows),
        days,
      };
      const empty = rows.findIndex((w) => !w.workerName.trim());
      if (empty >= 0) rows[empty] = row;
      else if (rows.length < MAX_WORKERS) rows.push(row);
      else dropped.push(name || "(no name)");
    }
    return { rows: padWorkers(rows.slice(0, MAX_WORKERS)), dropped };
  };

  const [addingToMcs, setAddingToMcs] = useState(false);

  const addAllOcrToMCS = async () => {
    if (ocrDrafts.length === 0) return;
    setAddingToMcs(true);
    try {
      const kind = await resolveKind();
      // The MCS period follows the timesheets. Several sheets for the same
      // period share one MCS; more than 31 days opens another sheet.
      const from = ocrDrafts
        .map((d) => d.period.dateFrom)
        .reduce((a, b) => (a < b ? a : b));
      const to = ocrDrafts
        .map((d) => d.period.dateTo)
        .reduce((a, b) => (a > b ? a : b));
      const chunks: { from: string; to: string }[] = [];
      for (let c = from; c <= to; c = addDaysIso(c, MAX_SHEET_DAYS)) {
        const end = addDaysIso(c, MAX_SHEET_DAYS - 1);
        chunks.push({ from: c, to: end < to ? end : to });
      }

      // Make sure we merge into the sheet that is already saved for this
      // month, not just whatever is in memory.
      let current = workers;
      let curSid = sheetId;
      let curFrom = dateFrom;
      let curTo = dateTo;
      if (contractId && curSid == null) {
        const res = await fetch(
          `/api/mcs?month=${month}&year=${year}&contractId=${contractId}`,
        );
        const sheets = res.ok ? await res.json() : [];
        if (Array.isArray(sheets) && sheets.length > 0) {
          curSid = sheets[0].id as number;
          curFrom = (sheets[0].dateFrom as string) || "";
          curTo = (sheets[0].dateTo as string) || "";
          const er = await fetch(`/api/mcs/${curSid}/entries`);
          const entries: Record<string, unknown>[] = er.ok
            ? await er.json()
            : [];
          current = padWorkers(
            entries.map((e) => apiToRow(e, month, year, curFrom || null, kind)),
          );
        }
      }
      const mm = String(month).padStart(2, "0");
      const monthEnd = `${year}-${mm}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
      const sheetFrom = curFrom && curTo ? curFrom : `${year}-${mm}-01`;
      const sheetTo = curFrom && curTo ? curTo : monthEnd;
      const hasNamed = current.some((w) => w.workerName.trim());

      const first = chunks[0];
      let base = first;
      if (hasNamed) {
        const fits = first.from >= sheetFrom && first.to <= sheetTo;
        if (!fits) {
          toast({
            title: "Different period",
            description: `This Manpower Control Sheet already covers ${fmtIsoShort(sheetFrom)} to ${fmtIsoShort(sheetTo)}, but the timesheet covers ${fmtIsoShort(first.from)} to ${fmtIsoShort(first.to)}. Select the month that matches the timesheet, or clear this sheet first.`,
            variant: "destructive",
          });
          return;
        }
        base = { from: sheetFrom, to: sheetTo };
      }

      const { rows, dropped } = mergeDrafts(
        current,
        ocrDrafts,
        base.from,
        base.to,
      );

      // Days beyond the first 31 go to their own sheet, saved straight away.
      const overflowNotes: string[] = [];
      for (const chunk of chunks.slice(1)) {
        const cs = isoToDate(chunk.from);
        const cm = cs.getMonth() + 1;
        const cy = cs.getFullYear();
        const q = `/api/mcs?month=${cm}&year=${cy}${contractId ? `&contractId=${contractId}` : ""}`;
        const existing = await (await fetch(q)).json();
        let sid: number;
        if (Array.isArray(existing) && existing.length > 0) {
          sid = existing[0].id;
          const er = await (await fetch(`/api/mcs/${sid}/entries`)).json();
          if (Array.isArray(er) && er.length > 0) {
            overflowNotes.push(
              `${fmtIsoShort(chunk.from)} to ${fmtIsoShort(chunk.to)} NOT added: the ${MONTHS[cm - 1]} ${cy} sheet already has entries.`,
            );
            continue;
          }
          await fetch(`/api/mcs/${sid}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dateFrom: chunk.from, dateTo: chunk.to }),
          });
        } else {
          const cr = await fetch("/api/mcs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              month: cm,
              year: cy,
              ...(contractId ? { contractId } : {}),
              dateFrom: chunk.from,
              dateTo: chunk.to,
            }),
          });
          sid = (await cr.json()).id;
        }
        const extra = mergeDrafts(
          emptyWorkers(),
          ocrDrafts,
          chunk.from,
          chunk.to,
        );
        for (const w of extra.rows) {
          if (!w.workerName.trim()) continue;
          await fetch(`/api/mcs/${sid}/entries`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(rowToApiBody(w, cm, cy)),
          });
        }
        overflowNotes.push(
          `${fmtIsoShort(chunk.from)} to ${fmtIsoShort(chunk.to)} saved to a new sheet under ${MONTHS[cm - 1]} ${cy}.`,
        );
      }

      skipAutoLoadRef.current = true;
      setSheetId(curSid);
      setDateFrom(base.from);
      setDateTo(base.to);
      setWorkers(rows);
      const count = ocrDrafts.length;
      setOcrDrafts([]);
      setSelectedDraft(0);
      setPreviewUrl(null);
      setActiveTab("mcs");
      const startMonth = isoToDate(base.from).getMonth() + 1;
      const monthNote =
        startMonth !== month
          ? ` Note: the timesheet starts in ${MONTHS[startMonth - 1]}, but ${MONTHS[month - 1]} is selected.`
          : "";
      toast({
        title: "Added to Manpower Control Sheet",
        description: `${count} worker(s) plotted for ${fmtIsoShort(base.from)} to ${fmtIsoShort(base.to)}. Click Save to keep them.${monthNote}${dropped.length ? ` Sheet is full (12 workers), not added: ${dropped.join(", ")}.` : ""}${overflowNotes.length ? ` ${overflowNotes.join(" ")}` : ""}`,
      });
    } catch (err: unknown) {
      toast({
        title: "Could not add to the sheet",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setAddingToMcs(false);
    }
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
      } else {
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
      const kind = await resolveKind();
      setWorkers(
        padWorkers(
          entries.map((e) => apiToRow(e, month, year, sheetDateFrom, kind)),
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

  const saveSheet = async () => {
    setSaving(true);
    try {
      let sid = sheetId;
      if (!sid) {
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
        sid = sh.id;
        setSheetId(sid);
      } else if (hasCustomRange) {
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
        r.subRows.map((s) => {
          const mapped = RATE_TYPE_MAP[s.label] ?? {
            rateType: s.label,
            durationUnit: "",
            codeKey: undefined as unknown as keyof SorRow,
          };
          const itemCode =
            mapped.codeKey && r.sor ? r.sor[mapped.codeKey] : null;
          return {
            workerName: r.workerName,
            parentPosition:
              r.sor?.itemDescription || r.autoName || r.position || "",
            itemCode: itemCode ? String(itemCode) : null,
            rateType: mapped.rateType,
            qty: 1,
            uom: "Pax",
            duration: s.count,
            durationUnit: mapped.durationUnit,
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
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium shrink-0">Hours rules:</span>
                {contractId ? (
                  <span
                    className="rounded-full border border-border px-2 py-0.5 text-foreground"
                    data-testid="srf-kind"
                  >
                    {srfKind === "monthly"
                      ? "Monthly Manpower"
                      : `Daily manpower${srfType ? ` (${srfType})` : ""}`}
                  </span>
                ) : (
                  <select
                    value={srfKind}
                    onChange={(e) => setSrfKind(e.target.value as SrfKind)}
                    className="h-7 text-xs px-2 rounded-md border border-border bg-background"
                  >
                    <option value="daily">Daily manpower</option>
                    <option value="monthly">Monthly Manpower</option>
                  </select>
                )}
                <span>
                  Hours come from Time In and Time Out; the MCS period follows
                  the timesheet dates.
                </span>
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
                      Reading {pendingUploads} timesheet
                      {pendingUploads === 1 ? "" : "s"}…
                    </p>
                    <p className="text-xs text-muted-foreground">
                      About 10 to 30 seconds per file
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Upload className="w-10 h-10" />
                    <p className="font-medium text-foreground">
                      Drop timesheet image(s) or PDF here
                    </p>
                    <p className="text-sm">
                      or click to browse — multiple files, up to {MAX_WORKERS}{" "}
                      workers
                    </p>
                  </div>
                )}
              </div>

              {(ocrDrafts[selectedDraft]?.imageUrl ?? previewUrl) && (
                <div className="relative rounded-lg overflow-hidden border border-border">
                  <a
                    href={
                      ocrDrafts[selectedDraft]?.imageUrl ?? previewUrl ?? "#"
                    }
                    target="_blank"
                    rel="noreferrer"
                    title="Open full size"
                  >
                    <img
                      src={
                        ocrDrafts[selectedDraft]?.imageUrl ?? previewUrl ?? ""
                      }
                      alt="Timesheet preview"
                      className="w-full object-contain max-h-[40rem]"
                    />
                  </a>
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
                      OCR Result: {ocrDrafts.length} worker(s)
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Check flagged days, then add
                    </span>
                  </div>

                  {/* Worker chips */}
                  <div className="flex flex-wrap gap-2">
                    {ocrDrafts.map((d, i) => {
                      const flagged = Object.values(d.days).filter(
                        (v) => v.flags.length > 0,
                      ).length;
                      return (
                        <button
                          type="button"
                          key={i}
                          onClick={() => setSelectedDraft(i)}
                          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${i === selectedDraft ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}
                        >
                          {flagged > 0 && (
                            <span
                              className="rounded-full bg-amber-500 text-white px-1.5 text-[10px] font-semibold"
                              title={`${flagged} day(s) flagged`}
                            >
                              {flagged}
                            </span>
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
                      const dates = isoRange(
                        draft.period.dateFrom,
                        draft.period.dateTo,
                      );
                      const DAY_NAMES = [
                        "Sun",
                        "Mon",
                        "Tue",
                        "Wed",
                        "Thu",
                        "Fri",
                        "Sat",
                      ];
                      const tot = Object.values(draft.days).reduce(
                        (a, v) => ({
                          wd: a.wd + (v.workingDay ?? 0),
                          hn: a.hn + (v.hourlyNormal ?? 0),
                          ot: a.ot + (v.ot ?? 0),
                          sp: a.sp + (v.sunPh ?? 0),
                        }),
                        { wd: 0, hn: 0, ot: 0, sp: 0 },
                      );
                      const flaggedDays = Object.values(draft.days).filter(
                        (v) => v.flags.length > 0,
                      ).length;
                      const numCell = (
                        date: string,
                        field: "hourlyNormal" | "ot" | "sunPh",
                        value: number | null | undefined,
                      ) => (
                        <Input
                          type="number"
                          min="0"
                          max="24"
                          step="0.5"
                          value={value ?? ""}
                          onChange={(e) =>
                            setDraftDayValue(
                              selectedDraft,
                              date,
                              field,
                              e.target.value,
                            )
                          }
                          className="h-5 w-11 text-center text-xs px-0.5 py-0"
                        />
                      );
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
                                Timesheet period
                              </Label>
                              <p className="font-medium mt-1 text-sm">
                                {fmtIsoShort(draft.period.dateFrom)} to{" "}
                                {fmtIsoShort(draft.period.dateTo)}
                              </p>
                            </div>
                            <div>
                              <Label className="text-xs text-muted-foreground">
                                Hours rules
                              </Label>
                              <p className="font-medium mt-1 text-sm">
                                {draft.srfKind === "monthly"
                                  ? "Monthly Manpower"
                                  : "Daily manpower"}
                              </p>
                            </div>
                          </div>
                          <div className="grid grid-cols-4 gap-2 text-center text-xs">
                            {[
                              ["Day", tot.wd],
                              ["Hourly Normal", tot.hn],
                              ["OT Normal", tot.ot],
                              ["OT Sun/PH", tot.sp],
                            ].map(([label, v]) => (
                              <div
                                key={label as string}
                                className="rounded-lg border border-border bg-muted/30 py-1.5"
                              >
                                <div className="text-muted-foreground">
                                  {label}
                                </div>
                                <div
                                  className="text-base font-semibold"
                                  data-testid={`ocr-total-${label}`}
                                >
                                  {v as number}
                                </div>
                              </div>
                            ))}
                          </div>
                          {flaggedDays > 0 && (
                            <div className="flex items-center gap-2 text-xs bg-amber-500/10 border border-amber-500/40 text-amber-700 dark:text-amber-300 rounded-lg px-3 py-2">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              {flaggedDays} day(s) flagged. Check them against
                              the sheet before adding. Editing a time re-plots
                              the day with the same rules.
                            </div>
                          )}
                          <div className="overflow-x-auto rounded border border-border max-h-[28rem]">
                            <table className="text-xs w-full">
                              <thead className="sticky top-0 z-10">
                                <tr className="bg-muted">
                                  <th className="px-2 py-1 text-left">Date</th>
                                  <th className="px-1 py-1">In</th>
                                  <th className="px-1 py-1">Out</th>
                                  <th className="px-1 py-1">Day</th>
                                  <th className="px-1 py-1">Hrly N</th>
                                  <th className="px-1 py-1">OT</th>
                                  <th className="px-1 py-1">Sun/PH</th>
                                  <th className="px-2 py-1 text-left">Check</th>
                                </tr>
                              </thead>
                              <tbody>
                                {dates.map((date) => {
                                  const v = draft.days[date];
                                  const dt = isoToDate(date);
                                  const dayName = DAY_NAMES[dt.getDay()];
                                  const isWeekend =
                                    dt.getDay() === 0 || dt.getDay() === 6;
                                  const holidayName =
                                    v?.holidayName ?? holidays[date] ?? null;
                                  const isHoliday = !!holidayName;
                                  const flagged = (v?.flags.length ?? 0) > 0;
                                  return (
                                    <tr
                                      key={`${selectedDraft}-${date}`}
                                      className={`border-t border-border ${flagged ? "bg-amber-500/15" : isHoliday ? "bg-violet-500/15" : isWeekend ? "bg-rose-500/10" : !v ? "bg-muted/30" : ""}`}
                                    >
                                      <td className="px-2 py-0.5 font-medium whitespace-nowrap">
                                        <span
                                          className={`inline-block w-7 text-[10px] font-semibold ${isWeekend || isHoliday ? "text-rose-600" : "text-muted-foreground"}`}
                                        >
                                          {dayName}
                                        </span>
                                        {dt.getDate()} {MON_ABBR[dt.getMonth()]}
                                        {isHoliday && (
                                          <span
                                            className="ml-1 text-[10px] font-semibold text-violet-600 dark:text-violet-300"
                                            title={holidayName ?? ""}
                                          >
                                            PH
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-0.5 py-0.5">
                                        <Input
                                          key={`in-${date}-${v?.timeIn ?? ""}`}
                                          defaultValue={v?.timeIn ?? ""}
                                          placeholder="--:--"
                                          onBlur={(e) => {
                                            const nv = e.target.value.trim();
                                            if (nv !== (v?.timeIn ?? ""))
                                              replotDraftDay(
                                                selectedDraft,
                                                date,
                                                {
                                                  timeIn: nv,
                                                },
                                              );
                                          }}
                                          className="h-5 w-14 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-0.5 py-0.5">
                                        <Input
                                          key={`out-${date}-${v?.timeOut ?? ""}`}
                                          defaultValue={v?.timeOut ?? ""}
                                          placeholder="--:--"
                                          onBlur={(e) => {
                                            const nv = e.target.value.trim();
                                            if (nv !== (v?.timeOut ?? ""))
                                              replotDraftDay(
                                                selectedDraft,
                                                date,
                                                {
                                                  timeOut: nv,
                                                },
                                              );
                                          }}
                                          className="h-5 w-14 text-center text-xs px-0.5 py-0"
                                        />
                                      </td>
                                      <td className="px-1 py-0.5 text-center">
                                        <input
                                          type="checkbox"
                                          checked={v?.workingDay === 1}
                                          onChange={(e) =>
                                            setDraftDayValue(
                                              selectedDraft,
                                              date,
                                              "workingDay",
                                              e.target.checked ? "1" : "",
                                            )
                                          }
                                          title="Day (top row)"
                                        />
                                      </td>
                                      <td className="px-0.5 py-0.5">
                                        {numCell(
                                          date,
                                          "hourlyNormal",
                                          v?.hourlyNormal,
                                        )}
                                      </td>
                                      <td className="px-0.5 py-0.5">
                                        {numCell(date, "ot", v?.ot)}
                                      </td>
                                      <td className="px-0.5 py-0.5">
                                        {numCell(date, "sunPh", v?.sunPh)}
                                      </td>
                                      <td className="px-2 py-0.5 text-[10px] leading-tight text-amber-700 dark:text-amber-300 min-w-[12rem]">
                                        {v?.flags.map((f, fi) => (
                                          <div key={fi}>{f}</div>
                                        ))}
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
                      disabled={addingToMcs}
                      className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      {addingToMcs ? (
                        <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                      ) : (
                        <Plus className="w-4 h-4 mr-1" />
                      )}{" "}
                      Add all to Manpower Control Sheet ({ocrDrafts.length})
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
                  • Upload several sheets — up to {MAX_WORKERS} workers
                  accumulate here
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
              <div className="flex-1" />
              <Button variant="outline" onClick={exportExcel} className="gap-2">
                <FileSpreadsheet className="w-4 h-4" /> Export Excel
              </Button>
              <Button
                variant="outline"
                onClick={() => printArea("mcs")}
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

            {/* Page 1 always shown; page 2 only when workers 7–12 are filled */}
            <div className="mcs-print-area">
              {Array.from(
                {
                  length: workers
                    .slice(WORKERS_PER_PAGE)
                    .some((w) => w.workerName.trim())
                    ? 2
                    : 1,
                },
                (_, pageIdx) => pageIdx,
              ).map((pageIdx) => {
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
                        Page {pageIdx + 1} of {MAX_PAGES}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Workers {start + 1}–{start + WORKERS_PER_PAGE}
                      </span>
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
                                                !sorRows.some(
                                                  (r) =>
                                                    r.itemDescription ===
                                                    w.position,
                                                ) && (
                                                  <option value={w.position}>
                                                    {w.position}
                                                  </option>
                                                )}
                                              {sorRows.map((r) => (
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
                            <div className="h-[72px] print:h-[65px] flex items-center justify-center">
                              <img
                                src={lenogStamp}
                                alt="Company stamp"
                                className="h-16 print:h-9 object-contain"
                              />
                            </div>
                            <div className="px-1 pb-1 space-y-1">
                              <div className="flex items-baseline gap-1">
                                <span>Name :</span>
                                <input
                                  value={meta.preparedName}
                                  onChange={(e) =>
                                    setMetaField("preparedName", e.target.value)
                                  }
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
                {sorRows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No Schedule of Rates found for this contract. Add SoR items
                    in Stage 2 to compute the final claim.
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
                            const sorName = r.sor
                              ? r.sor.itemDescription
                              : r.autoName || r.position || "—";
                            const hasSubRows = r.subRows.some((s) => s.rate);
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
                                        {sorRows.map((s) => (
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
                                    No SoR rates mapped
                                  </td>
                                  <td className="px-2 py-1 text-right font-semibold border border-border">
                                    —
                                  </td>
                                </tr>,
                              );
                            } else {
                              r.subRows.forEach((sub, si) => {
                                if (!sub.rate) return;
                                const isFirst =
                                  si === r.subRows.findIndex((s) => s.rate);
                                const isLast = si === r.subRows.length - 1;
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
                                          rowSpan={
                                            r.subRows.filter((s) => s.rate)
                                              .length
                                          }
                                          className="px-2 py-1 text-center border border-border align-middle"
                                        >
                                          {ri + 1}
                                        </td>
                                        <td
                                          rowSpan={
                                            r.subRows.filter((s) => s.rate)
                                              .length
                                          }
                                          className="px-2 py-1 font-medium whitespace-nowrap border border-border align-middle"
                                        >
                                          {r.workerName}
                                        </td>
                                        <td
                                          rowSpan={
                                            r.subRows.filter((s) => s.rate)
                                              .length
                                          }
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
                                              {sorRows.map((s) => (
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
                    <div className="flex items-center justify-between mt-2 gap-2">
                      <p className="text-[11px] text-muted-foreground">
                        This is the only place the Final Claim Amount can be
                        edited. Accept it to reflect this exact total (including
                        any manual count overrides above) in Stage 5.
                      </p>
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
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
