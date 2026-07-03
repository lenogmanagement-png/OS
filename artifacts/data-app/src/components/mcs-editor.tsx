import { useState, useRef, useCallback, useEffect, useMemo, Fragment } from "react";
import { Upload, Loader2, Plus, Trash2, FileSpreadsheet, FileText, X, CheckCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";
import lenogLogo from "@/assets/lenog-logo.png";
import lenogStamp from "@/assets/contractor-stamp.png";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const MON_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DOW_LETTER = ["S","M","T","W","T","F","S"];

interface DayData { workingDay: number | null; normal: number | null; ot: number | null; sunPh: number | null; }
interface WorkerRow {
  id?: number;
  workerName: string;
  position: string;
  qty?: string;
  days: Record<number, DayData>;
}

const WORKER_SLOTS = 6;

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

// Resolve the calendar date for a 15th->14th billing period day number.
// Days 15..31 belong to the start month; days 1..14 belong to the next month.
function periodDateFor(dayNum: number, startMonth: number, startYear: number): Date {
  if (dayNum >= 15) return new Date(startYear, startMonth - 1, dayNum);
  const nm = startMonth === 12 ? 1 : startMonth + 1;
  const ny = startMonth === 12 ? startYear + 1 : startYear;
  return new Date(ny, nm - 1, dayNum);
}

function computeWorkingDay(normal: number | null, dayOfWeek: number): number | null {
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
  const body: Record<string, unknown> = { workerName: w.workerName, position: w.position, month, year };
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

function apiToRow(entry: Record<string, unknown>, month: number, year: number): WorkerRow {
  const days: Record<number, DayData> = {};
  for (let d = 1; d <= 31; d++) {
    const n = entry[dayKey(d, "Normal")];
    const o = entry[dayKey(d, "Ot")];
    const s = entry[dayKey(d, "SunPh")];
    if (n != null || o != null || s != null) {
      const normal = n != null ? Number(n) : null;
      const dow = periodDateFor(d, month, year).getDay();
      const wd = computeWorkingDay(normal, dow);
      days[d] = {
        workingDay: wd,
        normal: wd ? null : normal,
        ot: o != null ? Number(o) : null,
        sunPh: s != null ? Number(s) : null,
      };
    }
  }
  return { id: entry["id"] as number | undefined, workerName: String(entry["workerName"] ?? ""), position: String(entry["position"] ?? ""), qty: "", days };
}

function sumWorker(w: WorkerRow) {
  let normal = 0, ot = 0, sunPh = 0, workingDays = 0;
  for (const d of Object.values(w.days)) {
    normal += d.normal ?? 0;
    ot += d.ot ?? 0;
    sunPh += d.sunPh ?? 0;
    workingDays += d.workingDay ?? 0;
  }
  return { normal, ot, sunPh, workingDays, total: normal + ot + sunPh };
}

async function toDataUrl(url: string): Promise<string> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as string);
      fr.onerror = () => resolve("");
      fr.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

/** Underlined, editable metadata field used across the letterhead. */
function MetaField({ label, value, onChange, type = "text", boldLabel = true, className = "" }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; boldLabel?: boolean; className?: string;
}) {
  return (
    <div className={`flex items-baseline gap-1 ${className}`}>
      <span className={`${boldLabel ? "font-bold" : ""} whitespace-nowrap`}>{label} :</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 text-[10px] leading-tight focus:bg-yellow-50"
      />
    </div>
  );
}

export default function MCSEditor({ contractId, initialMonth, initialYear, defaultTab = "upload" }: {
  contractId?: number; initialMonth?: number; initialYear?: number; defaultTab?: "upload" | "mcs";
}) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrDraft, setOcrDraft] = useState<null | { workerName: string; position: string; month: number; year: number; days: Record<number, { normal: number | null; ot: number | null; sunPh: number | null }> }>(null);

  const now = new Date();
  const [month, setMonth] = useState(initialMonth ?? now.getMonth() + 1);
  const [year, setYear] = useState(initialYear ?? now.getFullYear());
  const [sheetId, setSheetId] = useState<number | null>(null);
  const [workers, setWorkers] = useState<WorkerRow[]>(emptyWorkers());
  const [activeTab, setActiveTab] = useState<"upload" | "mcs">(defaultTab);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [meta, setMeta] = useState({
    ctrNo: "", srfNo: "", poNo: "", project: "", client: "", submissionDate: "",
    location: "" as "" | "onshore" | "offshore",
    preparedName: "", preparedPos: "", reviewedName: "", reviewedPos: "", additionalInfo: "",
  });
  const setMetaField = (k: keyof typeof meta, v: string) => setMeta((m) => ({ ...m, [k]: v }));

  const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() - 2 + i);

  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const monthLabel = `${MONTHS[month - 1].toUpperCase()} - ${MONTHS[nextMonth - 1].toUpperCase()}`;
  const yearLabel = nextYear === year ? String(year) : `${year} - ${nextYear}`;

  // Billing period columns: 15th of start month -> 14th of next month.
  const periodDays = useMemo(() => {
    const arr: { day: number; label: string; dow: string; isSun: boolean }[] = [];
    const lastStart = new Date(year, month, 0).getDate();
    for (let d = 15; d <= lastStart; d++) {
      const dt = new Date(year, month - 1, d);
      arr.push({ day: d, label: `${d}-${MON_ABBR[month - 1]}`, dow: DOW_LETTER[dt.getDay()], isSun: dt.getDay() === 0 });
    }
    for (let d = 1; d <= 14; d++) {
      const dt = new Date(nextYear, nextMonth - 1, d);
      arr.push({ day: d, label: `${d}-${MON_ABBR[nextMonth - 1]}`, dow: DOW_LETTER[dt.getDay()], isSun: dt.getDay() === 0 });
    }
    return arr;
  }, [month, year, nextMonth, nextYear]);

  const grand = useMemo(() => workers.reduce((acc, w) => {
    const s = sumWorker(w);
    acc.workingDays += s.workingDays; acc.normal += s.normal; acc.ot += s.ot; acc.sunPh += s.sunPh;
    return acc;
  }, { workingDays: 0, normal: 0, ot: 0, sunPh: 0 }), [workers]);

  const totalsRows = [
    { label: "TOTAL (HOURS)", value: grand.workingDays || 0 },
    { label: "TOTAL NORMAL WORKING (HOURS)", value: grand.normal || 0 },
    { label: "TOTAL OT (HOURS)", value: grand.ot || 0 },
    { label: "TOTAL SUN & PH (HOURS)", value: grand.sunPh || 0 },
  ];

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
        }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [contractId]);

  // Reset sheet when month/year changes to avoid saving into wrong sheet
  useEffect(() => {
    setSheetId(null);
    setWorkers(emptyWorkers());
    if (contractId && activeTab === "mcs") {
      autoLoadSheet(contractId, month, year);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, year, activeTab, contractId]);

  const autoLoadSheet = async (cid: number, m: number, y: number) => {
    setLoadingSheet(true);
    try {
      const res = await fetch(`/api/mcs?month=${m}&year=${y}&contractId=${cid}`);
      const sheets = await res.json();
      let sid: number;
      if (sheets.length > 0) {
        sid = sheets[0].id;
      } else {
        const cr = await fetch("/api/mcs", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month: m, year: y, contractId: cid }),
        });
        const sh = await cr.json();
        sid = sh.id;
      }
      setSheetId(sid);
      const er = await fetch(`/api/mcs/${sid}/entries`);
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(padWorkers(entries.map((e) => apiToRow(e, m, y))));
    } catch {
      toast({ title: "Error", description: "Failed to load MCS sheet", variant: "destructive" });
    } finally {
      setLoadingSheet(false);
    }
  };

  const processFile = useCallback(async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({ title: "Invalid file", description: "Please upload an image file (JPG, PNG, etc.)", variant: "destructive" });
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/timesheets/ocr", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "OCR failed");
      const data = json.data;
      const totalDays = new Date(data.year, data.month, 0).getDate();
      const draftDays: Record<number, { normal: number | null; ot: number | null; sunPh: number | null }> = {};
      for (let d = 1; d <= totalDays; d++) {
        const v = data.days?.[String(d)];
        draftDays[d] = { normal: v?.normal ?? null, ot: v?.ot ?? null, sunPh: v?.sunPh ?? null };
      }
      setOcrDraft({ workerName: data.workerName || "", position: data.position || "", month: data.month, year: data.year, days: draftDays });
      if (data.month) setMonth(data.month);
      if (data.year) setYear(data.year);
      toast({ title: "OCR complete", description: `Extracted: ${data.workerName || "Unknown worker"}` });
    } catch (err: unknown) {
      toast({ title: "OCR failed", description: err instanceof Error ? err.message : "OCR failed", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }, [toast]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const addOcrToMCS = () => {
    if (!ocrDraft) return;
    const days: Record<number, DayData> = {};
    const totalDays = new Date(ocrDraft.year, ocrDraft.month, 0).getDate();
    for (let d = 1; d <= totalDays; d++) {
      const v = ocrDraft.days[d];
      const normal = v?.normal ?? null;
      const dow = new Date(ocrDraft.year, ocrDraft.month - 1, d).getDay();
      const wd = computeWorkingDay(normal, dow);
      days[d] = { workingDay: wd, normal: wd ? null : normal, ot: v?.ot ?? null, sunPh: v?.sunPh ?? null };
    }
    const newWorker: WorkerRow = { workerName: ocrDraft.workerName || "", position: ocrDraft.position || "", qty: "", days };
    setWorkers((prev) => {
      const idx = prev.findIndex((w) => !w.workerName.trim());
      const copy = prev.slice();
      if (idx === -1) copy.push(newWorker); else copy[idx] = newWorker;
      return padWorkers(copy);
    });
    setOcrDraft(null);
    setPreviewUrl(null);
    setActiveTab("mcs");
    toast({ title: "Added to MCS", description: `${ocrDraft.workerName} added to the sheet` });
  };

  const loadSheet = async () => {
    setLoadingSheet(true);
    try {
      const contractFilter = contractId ? `&contractId=${contractId}` : "";
      const res = await fetch(`/api/mcs?month=${month}&year=${year}${contractFilter}`);
      const sheets = await res.json();
      let sid: number;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        setSheetId(sid);
      } else {
        const cr = await fetch("/api/mcs", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month, year, ...(contractId ? { contractId } : {}) }),
        });
        const sh = await cr.json();
        sid = sh.id;
        setSheetId(sid);
      }
      const er = await fetch(`/api/mcs/${sid}/entries`);
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(padWorkers(entries.map((e) => apiToRow(e, month, year))));
    } catch {
      toast({ title: "Error", description: "Failed to load MCS sheet", variant: "destructive" });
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
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month, year, ...(contractId ? { contractId } : {}) }),
        });
        const sh = await res.json();
        sid = sh.id;
        setSheetId(sid);
      }
      for (const w of workers) {
        if (!w.workerName.trim()) continue;
        const body = rowToApiBody(w, month, year);
        if (w.id) {
          await fetch(`/api/mcs/${sid}/entries/${w.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        } else {
          const res = await fetch(`/api/mcs/${sid}/entries`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const created = await res.json();
          w.id = created.id;
        }
      }
      setWorkers([...workers]);
      toast({ title: "Saved", description: "MCS saved to database" });
    } catch {
      toast({ title: "Error", description: "Failed to save", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const deleteWorker = async (idx: number) => {
    const w = workers[idx];
    if (w.id && sheetId) {
      await fetch(`/api/mcs/${sheetId}/entries/${w.id}`, { method: "DELETE" });
    }
    setWorkers((prev) => prev.map((row, i) => (i === idx ? emptyWorker() : row)));
  };

  const updateWorkerField = (idx: number, field: "workerName" | "position" | "qty", val: string) => {
    setWorkers((prev) => prev.map((w, i) => (i === idx ? { ...w, [field]: val } : w)));
  };

  const updateDayCell = (workerIdx: number, day: number, type: "normal" | "ot" | "sunPh" | "workingDay", val: string) => {
    setWorkers((prev) => prev.map((w, i) => {
      if (i !== workerIdx) return w;
      const dd = { ...(w.days[day] ?? { workingDay: null, normal: null, ot: null, sunPh: null }) };
      const num = val === "" ? null : Number(val);
      if (num != null && Number.isNaN(num)) return w;
      const dow = periodDateFor(day, month, year).getDay();
      if (type === "normal") {
        if (num != null && dow >= 1 && dow <= 5 && num >= 8) { dd.workingDay = 1; dd.normal = null; }
        else if (num != null && dow === 6 && num >= 6) { dd.workingDay = 1; dd.normal = null; }
        else { dd.workingDay = null; dd.normal = num; }
      } else if (type === "workingDay") {
        dd.workingDay = num;
        if (num === 1) dd.normal = null;
      } else {
        dd[type] = num;
      }
      return { ...w, days: { ...w.days, [day]: dd } };
    }));
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const title = `Daily Manpower Timesheet — ${monthLabel} ${yearLabel}`;
    const headers = ["No.", "Name", "Position", "QTY"];
    for (const pd of periodDays) headers.push(`${pd.label}\nD`, `${pd.label}\nHN`, `${pd.label}\nOTN`, `${pd.label}\nOTS`);
    headers.push("Total Days", "Total OT/hour N", "Total OT/hour OT", "Total OT/hour S");
    const rows: (string | number | null)[][] = [[title], [], headers];
    workers.forEach((w, i) => {
      if (!w.workerName.trim()) return;
      const s = sumWorker(w);
      const row: (string | number | null)[] = [i + 1, w.workerName, w.position, w.qty ?? ""];
      for (const pd of periodDays) {
        const day = w.days[pd.day];
        row.push(day?.workingDay ?? null, day?.normal ?? null, day?.ot ?? null, day?.sunPh ?? null);
      }
      row.push(s.workingDays || null, s.normal || null, s.ot || null, s.sunPh || null);
      rows.push(row);
    });
    rows.push([]);
    rows.push(["", "", "", "TOTAL (HOURS)", grand.workingDays]);
    rows.push(["", "", "", "TOTAL NORMAL WORKING (HOURS)", grand.normal]);
    rows.push(["", "", "", "TOTAL OT (HOURS)", grand.ot]);
    rows.push(["", "", "", "TOTAL SUN & PH (HOURS)", grand.sunPh]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
    XLSX.utils.book_append_sheet(wb, ws, "MCS");
    XLSX.writeFile(wb, `MCS_${MON_ABBR[month - 1]}${MON_ABBR[nextMonth - 1]}_${year}.xlsx`);
    toast({ title: "Exported", description: "Excel downloaded" });
  };

  const exportPDF = async () => {
    const printWin = window.open("", "_blank");
    if (!printWin) return;
    const [logoData, stampData] = await Promise.all([toDataUrl(lenogLogo), toDataUrl(lenogStamp)]);

    const dowCells = periodDays.map((pd) => `<th class="d${pd.isSun ? " sun" : ""}">${pd.dow}</th>`).join("");
    const dateCells = periodDays.map((pd) => `<th class="d${pd.isSun ? " sun" : ""}"><span class="vt">${pd.label}</span></th>`).join("");

    const bodyRows = workers.map((w, i) => {
      const s = sumWorker(w);
      const subs: { label: string; field: "normal" | "ot" | "sunPh" | null; total: string }[] = [
        { label: "", field: null, total: "" },
        { label: "Normal Hours", field: "normal", total: s.normal ? String(s.normal) : "0" },
        { label: "OT Normal", field: "ot", total: s.ot ? String(s.ot) : "0" },
        { label: "OT Sunday/PH", field: "sunPh", total: s.sunPh ? String(s.sunPh) : "0" },
      ];
      return subs.map((sub, ri) => {
        const isMain = ri === 0;
        const first = isMain
          ? `<td rowspan="4" class="c">${i + 1}</td><td rowspan="4" class="nm">${w.workerName || ""}</td><td class="ps">${w.position || ""}</td>`
          : `<td class="ps">${sub.label}</td>`;
        const qty = isMain ? `<td class="c">${w.qty || ""}</td>` : `<td class="c">1</td>`;
        const dayCells = periodDays.map((pd) => {
          const day = w.days[pd.day];
          let v = "";
          if (isMain) v = (day?.workingDay ?? 0) > 0 ? "1" : "";
          else if (sub.field) v = day?.[sub.field] != null ? String(day?.[sub.field]) : "";
          return `<td class="d${pd.isSun ? " sun" : ""}">${v}</td>`;
        }).join("");
        const totMonths = isMain ? `<td class="c b">${s.workingDays || ""}</td>` : `<td class="c gray"></td>`;
        const totOt = isMain ? `<td class="c gray"></td>` : `<td class="c b">${sub.total}</td>`;
        return `<tr>${first}${qty}${dayCells}${totMonths}${totOt}</tr>`;
      }).join("");
    }).join("");

    const totalCols = 4 + periodDays.length + 2;
    const totalsHtml = totalsRows.map((t) =>
      `<tr><td colspan="${totalCols - 7}" class="pad"></td><td class="tl" colspan="6">${t.label}</td><td class="c b">${t.value}</td></tr>`
    ).join("");

    const locOn = meta.location === "onshore" ? "X" : "";
    const locOff = meta.location === "offshore" ? "X" : "";

    printWin.document.write(`<!DOCTYPE html><html><head><title>Daily Manpower Timesheet</title><style>
      *{box-sizing:border-box}
      body{font-family:Arial,Helvetica,sans-serif;font-size:9px;color:#000;margin:8px}
      .lh{display:flex;align-items:flex-start;gap:10px}
      .lh img{height:42px}
      .addr{font-weight:bold;font-size:9px;line-height:1.15}
      .cbar{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:2px;margin-top:2px;font-size:8px}
      .cbar i{font-style:italic}
      .meta{display:flex;flex-direction:column;gap:2px;margin:4px 0 6px;font-size:10px}
      .meta .title{font-weight:bold;font-size:12px;margin-bottom:2px}
      .meta .row{display:flex;gap:18px}
      .meta .row > div{flex:1}
      .fld{display:flex;gap:4px;align-items:baseline}
      .fld b{white-space:nowrap}
      .fld .u{flex:1;border-bottom:1px solid #000;min-height:12px;padding:0 2px}
      .ck{display:inline-block;width:12px;height:12px;border:1px solid #000;text-align:center;line-height:12px;margin:0 2px}
      table{border-collapse:collapse;width:100%;table-layout:fixed}
      th,td{border:1px solid #000;font-size:8px;text-align:center;padding:0;height:14px;overflow:hidden}
      th{font-weight:bold}
      .nm,.ps{text-align:left;padding:0 3px;font-size:8px}
      .nm{width:130px}.ps{width:96px}
      td.c,th.c{width:26px}
      .d{width:15px}
      .sun{background:#eee}
      .gray{background:#c9c9c9}
      .b{font-weight:bold}
      .tot{width:44px}
      .vt{writing-mode:vertical-rl;transform:rotate(180deg);display:inline-block;white-space:nowrap;font-size:7px}
      thead th.d{height:44px;vertical-align:bottom}
      .pad{border:none}
      .tl{text-align:right;font-weight:bold;background:#d9d9d9;white-space:nowrap;padding:0 4px}
      .foot{display:grid;grid-template-columns:1fr 1fr 1fr;border:1px solid #000;border-top:none;margin-top:0;font-size:9px}
      .foot > div{border-right:1px solid #000}
      .foot > div:last-child{border-right:none}
      .foot .h{border-bottom:1px solid #000;background:#eee;text-align:center;font-weight:bold;padding:2px}
      .sig{height:70px;position:relative;text-align:center}
      .sig img{height:60px;margin-top:4px}
      .foot .ln{padding:2px 4px}
      .foot .ln .u{display:inline-block;border-bottom:1px solid #000;min-width:120px;min-height:11px}
      .info-lines div{border-bottom:1px solid #000;height:15px}
      @media print{@page{size:landscape;margin:6mm}}
    </style></head><body>
      <div class="lh">
        ${logoData ? `<img src="${logoData}" alt="Lenog" />` : `<div class="addr">LENOG</div>`}
        <div class="addr">LOT 31110 (PLOT 8), SIMPANG IKS, JALAN RANCHA-RANCHA LAMA, 87000,<br/>FEDERAL TERRITORY OF LABUAN, MALAYSIA</div>
      </div>
      <div class="cbar"><i>[FEDERAL TERRITORY OF LABUAN BRANCH]</i><span>&#9742; +6087-481 268 &nbsp;|&nbsp; +6019-922 0522 / +6019-989 6192 &nbsp;|&nbsp; &#9993; info@lenog.com.my</span></div>
      <div class="meta">
        <div class="title">DAILY MANPOWER TIMESHEET</div>
        <div class="row">
          <div class="fld"><b>PROJECT :</b><span class="u">${meta.project || ""}</span></div>
          <div class="fld"><b>CLIENT :</b><span class="u">${meta.client || ""}</span></div>
          <div></div>
        </div>
        <div class="row">
          <div class="fld"><b>DATE :</b> From <span class="u" style="max-width:60px">15th</span> To <span class="u" style="max-width:60px">14th</span></div>
          <div class="fld"><b>LOCATION :</b> / Onshore <span class="ck">${locOn}</span> Offshore <span class="ck">${locOff}</span></div>
          <div class="fld" style="gap:12px"><div class="fld" style="flex:1"><b>CTR No. :</b><span class="u">${meta.ctrNo || ""}</span></div><div class="fld" style="flex:1"><b>SRF No. :</b><span class="u">${meta.srfNo || ""}</span></div></div>
        </div>
        <div class="row">
          <div class="fld"><b>MONTH :</b> <span class="u">${monthLabel}</span> <b>Year :</b> <span class="u" style="max-width:80px">${yearLabel}</span></div>
          <div></div>
          <div class="fld"><b>PO No. :</b><span class="u">${meta.poNo || ""}</span></div>
        </div>
        <div class="row">
          <div></div>
          <div></div>
          <div class="fld"><b>SUBMISSION DATE :</b><span class="u">${meta.submissionDate || ""}</span></div>
        </div>
      </div>
      <table>
        <colgroup><col style="width:26px"><col style="width:130px"><col style="width:96px"><col style="width:26px">${periodDays.map(() => '<col style="width:15px">').join("")}<col style="width:44px"><col style="width:44px"></colgroup>
        <thead>
          <tr><th rowspan="2" class="c">No</th><th rowspan="2">Name</th><th rowspan="2">Position</th><th>Day</th>${dowCells}<th rowspan="2" class="tot">TOTAL<br/>Days</th><th rowspan="2" class="tot">TOTAL<br/>OT/hour</th></tr>
          <tr><th class="c">QTY</th>${dateCells}</tr>
        </thead>
        <tbody>
          ${bodyRows}
          ${totalsHtml}
        </tbody>
      </table>
      <div class="foot">
        <div>
          <div class="h">Prepared By:</div>
          <div class="sig">${stampData ? `<img src="${stampData}" alt="stamp" />` : ""}</div>
          <div class="ln">Name : <span class="u">${meta.preparedName || ""}</span></div>
          <div class="ln">Position : <span class="u">${meta.preparedPos || ""}</span></div>
        </div>
        <div>
          <div class="h">Reviewed &amp; Approved By:</div>
          <div class="sig"></div>
          <div class="ln">Name : <span class="u">${meta.reviewedName || ""}</span></div>
          <div class="ln">Position : <span class="u">${meta.reviewedPos || ""}</span></div>
        </div>
        <div>
          <div class="h">Additional Information</div>
          <div class="info-lines">${Array.from({ length: 5 }, () => "<div></div>").join("")}</div>
        </div>
      </div>
      <script>window.onload=()=>{setTimeout(()=>window.print(),250);}<\/script>
    </body></html>`);
    printWin.document.close();
  };

  const SUB_ROWS: { label: string; field: "normal" | "ot" | "sunPh" | null }[] = [
    { label: "", field: null },
    { label: "Normal Hours", field: "normal" },
    { label: "OT Normal", field: "ot" },
    { label: "OT Sunday/PH", field: "sunPh" },
  ];

  return (
    <div className="border border-border rounded-xl overflow-hidden bg-white">
      {/* Header with tabs */}
      <div className="flex gap-0 border-b border-border">
        {(["upload", "mcs"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`flex-1 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${activeTab === tab ? "border-primary text-primary bg-primary/5" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {tab === "upload" ? "📷 OCR Upload (Automate)" : "📋 Daily Manpower Timesheet"}
          </button>
        ))}
      </div>
      <div className="p-4">
        {activeTab === "upload" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Upload zone */}
            <div className="space-y-4">
              <div
                className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all ${dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/60 hover:bg-muted/40"}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                {uploading ? (
                  <div className="flex flex-col items-center gap-3 text-primary">
                    <Loader2 className="w-10 h-10 animate-spin" />
                    <p className="font-medium">Reading timesheet with GPT-4o Vision…</p>
                    <p className="text-xs text-muted-foreground">This takes 5–15 seconds</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Upload className="w-10 h-10" />
                    <p className="font-medium text-foreground">Drop timesheet image here</p>
                    <p className="text-sm">or click to browse — JPG, PNG, HEIC accepted</p>
                  </div>
                )}
              </div>

              {previewUrl && (
                <div className="relative rounded-lg overflow-hidden border border-border">
                  <img src={previewUrl} alt="Timesheet preview" className="w-full object-contain max-h-72" />
                  <button onClick={() => { setPreviewUrl(null); setOcrDraft(null); }} className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1 hover:bg-black/80">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* OCR result editor */}
            <div>
              {ocrDraft ? (
                <div className="border border-border rounded-xl p-5 space-y-4">
                  <div className="flex items-center gap-2 text-green-700 font-semibold">
                    <CheckCircle className="w-5 h-5" />
                    OCR Result — Edit before adding
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs text-muted-foreground">Worker Name</Label>
                      <Input value={ocrDraft.workerName} onChange={(e) => setOcrDraft((prev) => prev ? { ...prev, workerName: e.target.value } : prev)} className="h-7 text-sm mt-1" />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Position</Label>
                      <Input value={ocrDraft.position} onChange={(e) => setOcrDraft((prev) => prev ? { ...prev, position: e.target.value } : prev)} className="h-7 text-sm mt-1" />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Month / Year</Label>
                      <p className="font-medium mt-1">{MONTHS[(ocrDraft.month ?? 1) - 1]} {ocrDraft.year}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Days with data</Label>
                      <p className="font-medium mt-1">{Object.entries(ocrDraft.days).filter(([_, v]) => v.normal != null || v.ot != null || v.sunPh != null).length} worked / {new Date(ocrDraft.year, ocrDraft.month, 0).getDate()} total</p>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded border border-border max-h-80">
                    <table className="text-xs w-full">
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-muted"><th className="px-2 py-1 text-left">Day</th><th className="px-2 py-1">Normal</th><th className="px-2 py-1">OT</th><th className="px-2 py-1">Sun/PH</th></tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const totalDays = new Date(ocrDraft.year, ocrDraft.month, 0).getDate();
                          const DAY_NAMES = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
                          return Array.from({ length: totalDays }, (_, i) => {
                            const d = i + 1;
                            const dateObj = new Date(ocrDraft.year, (ocrDraft.month ?? 1) - 1, d);
                            const dayName = DAY_NAMES[dateObj.getDay()];
                            const fullDate = `${d} ${MONTHS[(ocrDraft.month ?? 1) - 1]} ${ocrDraft.year}`;
                            const vals = ocrDraft.days[d];
                            const hasData = vals && (vals.normal != null || vals.ot != null || vals.sunPh != null);
                            const isWeekend = dayName === "Sun" || dayName === "Sat";
                            const updateField = (field: "normal" | "ot" | "sunPh", raw: string) => {
                              const num = raw === "" ? null : parseFloat(raw);
                              setOcrDraft((prev) => {
                                if (!prev) return prev;
                                return { ...prev, days: { ...prev.days, [d]: { ...prev.days[d], [field]: isNaN(num as number) ? null : num } } };
                              });
                            };
                            return (
                              <tr key={d} className={`border-t border-border ${isWeekend ? "bg-rose-50/60" : !hasData ? "bg-muted/30" : ""}`}>
                                <td className="px-2 py-0.5 font-medium whitespace-nowrap">
                                  <span className={`inline-block w-8 text-[10px] font-semibold ${isWeekend ? "text-rose-600" : "text-muted-foreground"}`}>{dayName}</span>
                                  <span>{fullDate}</span>
                                </td>
                                <td className="px-1 py-0.5"><Input type="number" min="0" max="24" step="0.5" value={vals?.normal ?? ""} onChange={(e) => updateField("normal", e.target.value)} className="h-5 w-12 text-center text-xs px-0.5 py-0" /></td>
                                <td className="px-1 py-0.5"><Input type="number" min="0" max="24" step="0.5" value={vals?.ot ?? ""} onChange={(e) => updateField("ot", e.target.value)} className="h-5 w-12 text-center text-xs px-0.5 py-0" /></td>
                                <td className="px-1 py-0.5"><Input type="number" min="0" max="24" step="0.5" value={vals?.sunPh ?? ""} onChange={(e) => updateField("sunPh", e.target.value)} className="h-5 w-12 text-center text-xs px-0.5 py-0" /></td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex gap-2 pt-2">
                    <Button onClick={addOcrToMCS} className="flex-1 bg-primary text-white hover:bg-primary/90"><Plus className="w-4 h-4 mr-1" /> Add to MCS</Button>
                    <Button variant="outline" onClick={() => { setOcrDraft(null); setPreviewUrl(null); }}>Discard</Button>
                  </div>
                </div>
              ) : (
                <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
                  <AlertCircle className="w-8 h-8 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">OCR result will appear here after upload</p>
                </div>
              )}
              <div className="mt-4 rounded-lg bg-muted/50 border border-border p-4 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">Tips for best results</p>
                <p>• Ensure the timesheet is flat, well-lit and in focus</p>
                <p>• Full sheet in frame — include header with worker name</p>
                <p>• Works with Lenog-style handwritten timesheets</p>
                <p>• Review extracted data before adding to MCS</p>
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
                <Select value={String(month)} onValueChange={(v) => setMonth(Number(v))}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((m, i) => (<SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs mb-1 block">Year</Label>
                <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
                  <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {years.map((y) => (<SelectItem key={y} value={String(y)}>{y}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <div className="text-xs text-muted-foreground pb-2">
                Period: <span className="font-semibold text-foreground">15 {MON_ABBR[month - 1]} – 14 {MON_ABBR[nextMonth - 1]} {yearLabel}</span>
              </div>
              <Button variant="outline" onClick={loadSheet} disabled={loadingSheet}>
                {loadingSheet ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null} Load Sheet
              </Button>
              <div className="flex-1" />
              <Button variant="outline" onClick={exportExcel} className="gap-2"><FileSpreadsheet className="w-4 h-4" /> Export Excel</Button>
              <Button variant="outline" onClick={exportPDF} className="gap-2"><FileText className="w-4 h-4" /> Export PDF</Button>
              <Button onClick={saveSheet} disabled={saving} className="bg-primary text-white hover:bg-primary/90 gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save MCS
              </Button>
            </div>

            {/* The printed template — Daily Manpower Timesheet */}
            <div className="overflow-x-auto border border-border rounded-lg bg-white">
              <div className="min-w-[1000px] p-4 text-black [font-family:Arial,Helvetica,sans-serif]">
                {/* Letterhead */}
                <div className="flex items-start gap-3">
                  <img src={lenogLogo} alt="Lenog" className="h-11 w-auto" />
                  <div className="pt-1 text-[9px] font-bold leading-tight">
                    <p>LOT 31110 (PLOT 8), SIMPANG IKS, JALAN RANCHA-RANCHA LAMA, 87000,</p>
                    <p>FEDERAL TERRITORY OF LABUAN, MALAYSIA</p>
                  </div>
                </div>
                <div className="flex items-center justify-between border-b-2 border-black pb-1 mt-1 text-[8px]">
                  <span className="italic">[FEDERAL TERRITORY OF LABUAN BRANCH]</span>
                  <span>☎ +6087-481 268 &nbsp;|&nbsp; +6019-922 0522 / +6019-989 6192 &nbsp;|&nbsp; ✉ info@lenog.com.my</span>
                </div>

                {/* Metadata grid */}
                <div className="text-[10px] mt-2 mb-3 space-y-1">
                  <p className="font-bold text-[12px]">DAILY MANPOWER TIMESHEET</p>
                  <div className="flex gap-6 items-baseline">
                    <div className="flex-1"><MetaField label="PROJECT" value={meta.project} onChange={(v) => setMetaField("project", v)} /></div>
                    <div className="flex-1"><MetaField label="CLIENT" value={meta.client} onChange={(v) => setMetaField("client", v)} /></div>
                    <div className="flex-1" />
                  </div>
                  <div className="flex gap-6 items-baseline">
                    <div className="flex-1 flex items-baseline gap-1">
                      <span className="font-bold whitespace-nowrap">DATE :</span>
                      <span>From</span><span className="border-b border-black px-2">15th</span>
                      <span>To</span><span className="border-b border-black px-2">14th</span>
                    </div>
                    <div className="flex-1 flex items-center gap-1">
                      <span className="font-bold whitespace-nowrap">LOCATION :</span>
                      <span>/</span>
                      <label className="inline-flex items-center gap-1">Onshore
                        <input type="checkbox" checked={meta.location === "onshore"} onChange={() => setMetaField("location", meta.location === "onshore" ? "" : "onshore")} className="w-3 h-3 accent-black" />
                      </label>
                      <label className="inline-flex items-center gap-1 ml-2">Offshore
                        <input type="checkbox" checked={meta.location === "offshore"} onChange={() => setMetaField("location", meta.location === "offshore" ? "" : "offshore")} className="w-3 h-3 accent-black" />
                      </label>
                    </div>
                    <div className="flex-1 flex gap-3">
                      <MetaField label="CTR No." value={meta.ctrNo} onChange={(v) => setMetaField("ctrNo", v)} />
                      <MetaField label="SRF No." value={meta.srfNo} onChange={(v) => setMetaField("srfNo", v)} />
                    </div>
                  </div>
                  <div className="flex gap-6 items-baseline">
                    <div className="flex-1 flex items-baseline gap-1">
                      <span className="font-bold whitespace-nowrap">MONTH :</span>
                      <span className="border-b border-black px-2 flex-1">{monthLabel}</span>
                      <span className="font-bold whitespace-nowrap">Year :</span>
                      <span className="border-b border-black px-2">{yearLabel}</span>
                    </div>
                    <div className="flex-1" />
                    <div className="flex-1"><MetaField label="PO No." value={meta.poNo} onChange={(v) => setMetaField("poNo", v)} /></div>
                  </div>
                  <div className="flex gap-6 items-baseline">
                    <div className="flex-1" />
                    <div className="flex-1" />
                    <div className="flex-1"><MetaField label="SUBMISSION DATE" value={meta.submissionDate} onChange={(v) => setMetaField("submissionDate", v)} /></div>
                  </div>
                </div>

                {/* Timesheet table */}
                <table className="border-collapse w-full text-[9px] text-black" style={{ tableLayout: "fixed" }}>
                  <colgroup>
                    <col style={{ width: 26 }} />
                    <col style={{ width: 130 }} />
                    <col style={{ width: 96 }} />
                    <col style={{ width: 26 }} />
                    {periodDays.map((_, i) => (<col key={i} style={{ width: 16 }} />))}
                    <col style={{ width: 44 }} />
                    <col style={{ width: 44 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th rowSpan={2} className="border border-black">No</th>
                      <th rowSpan={2} className="border border-black">Name</th>
                      <th rowSpan={2} className="border border-black">Position</th>
                      <th className="border border-black">Day</th>
                      {periodDays.map((pd, i) => (
                        <th key={i} className={`border border-black ${pd.isSun ? "bg-gray-200" : ""}`}>{pd.dow}</th>
                      ))}
                      <th rowSpan={2} className="border border-black leading-tight">TOTAL<br />Days</th>
                      <th rowSpan={2} className="border border-black leading-tight">TOTAL<br />OT/hour</th>
                    </tr>
                    <tr>
                      <th className="border border-black">QTY</th>
                      {periodDays.map((pd, i) => (
                        <th key={i} className={`border border-black p-0 h-[46px] align-bottom ${pd.isSun ? "bg-gray-200" : ""}`}>
                          <span className="inline-block [writing-mode:vertical-rl] rotate-180 whitespace-nowrap text-[7px] leading-none">{pd.label}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {workers.map((w, wi) => {
                      const s = sumWorker(w);
                      return (
                        <Fragment key={wi}>
                          {SUB_ROWS.map((sub, ri) => {
                            const isMain = ri === 0;
                            return (
                              <tr key={ri}>
                                {isMain && <td rowSpan={4} className="border border-black text-center align-top font-medium">{wi + 1}</td>}
                                {isMain && (
                                  <td rowSpan={4} className="border border-black align-top p-0">
                                    <div className="flex items-start">
                                      <input
                                        value={w.workerName}
                                        onChange={(e) => updateWorkerField(wi, "workerName", e.target.value)}
                                        placeholder="Name"
                                        className="flex-1 min-w-0 px-1 py-0.5 bg-transparent outline-none text-[9px] uppercase focus:bg-yellow-50"
                                      />
                                      {w.workerName.trim() && (
                                        <button title="Clear worker" onClick={() => deleteWorker(wi)} className="px-0.5 pt-0.5 text-gray-400 hover:text-red-600"><Trash2 className="w-3 h-3" /></button>
                                      )}
                                    </div>
                                  </td>
                                )}
                                {isMain ? (
                                  <td className="border border-black align-top p-0">
                                    <input
                                      value={w.position}
                                      onChange={(e) => updateWorkerField(wi, "position", e.target.value)}
                                      placeholder="Position"
                                      className="w-full px-1 py-0.5 bg-transparent outline-none text-[9px] focus:bg-yellow-50"
                                    />
                                  </td>
                                ) : (
                                  <td className="border border-black align-top px-1 py-0.5 text-[8px] whitespace-nowrap">{sub.label}</td>
                                )}
                                {/* QTY */}
                                <td className="border border-black p-0 text-center">
                                  {isMain ? (
                                    <input
                                      value={w.qty ?? ""}
                                      onChange={(e) => updateWorkerField(wi, "qty", e.target.value)}
                                      className="w-full text-center bg-transparent outline-none text-[9px] px-0 focus:bg-yellow-50"
                                    />
                                  ) : (
                                    <span>1</span>
                                  )}
                                </td>
                                {/* Day cells */}
                                {periodDays.map((pd, di) => {
                                  const day = w.days[pd.day];
                                  const value = isMain ? day?.workingDay : (sub.field ? day?.[sub.field] : null);
                                  return (
                                    <td key={di} className={`border border-black p-0 ${pd.isSun ? "bg-gray-100" : ""}`}>
                                      <input
                                        value={value ?? ""}
                                        onChange={(e) => updateDayCell(wi, pd.day, isMain ? "workingDay" : (sub.field as "normal" | "ot" | "sunPh"), e.target.value)}
                                        className="w-full text-center bg-transparent outline-none text-[9px] px-0 focus:bg-yellow-50"
                                      />
                                    </td>
                                  );
                                })}
                                {/* TOTAL Days */}
                                <td className={`border border-black text-center font-semibold ${isMain ? "" : "bg-gray-300"}`}>
                                  {isMain ? (s.workingDays || "") : ""}
                                </td>
                                {/* TOTAL OT/hour */}
                                <td className={`border border-black text-center font-semibold ${isMain ? "bg-gray-300" : ""}`}>
                                  {isMain ? "" : ri === 1 ? (s.normal || 0) : ri === 2 ? (s.ot || 0) : (s.sunPh || 0)}
                                </td>
                              </tr>
                            );
                          })}
                        </Fragment>
                      );
                    })}
                    {/* Bottom totals */}
                    {totalsRows.map((t, i) => (
                      <tr key={`tot-${i}`}>
                        <td colSpan={periodDays.length - 1} className="border-0 border-t-[1px] border-r-[1px] border-b-[1px] border-l-[1px]" />
                        <td colSpan={6} className="border border-black text-right font-bold bg-gray-300 px-1 whitespace-nowrap text-[8px]">{t.label}</td>
                        <td className="border border-black text-center font-bold">{t.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Footer: signatures */}
                <div className="grid grid-cols-3 border border-black border-t-0 text-[9px]">
                  <div className="border-r border-black">
                    <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">Prepared By:</div>
                    <div className="h-[72px] flex items-center justify-center">
                      <img src={lenogStamp} alt="Company stamp" className="h-16 object-contain" />
                    </div>
                    <div className="px-1 pb-1 space-y-1">
                      <div className="flex items-baseline gap-1"><span>Name :</span><input value={meta.preparedName} onChange={(e) => setMetaField("preparedName", e.target.value)} className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50" /></div>
                      <div className="flex items-baseline gap-1"><span>Position :</span><input value={meta.preparedPos} onChange={(e) => setMetaField("preparedPos", e.target.value)} className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50" /></div>
                    </div>
                  </div>
                  <div className="border-r border-black">
                    <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">Reviewed &amp; Approved By:</div>
                    <div className="h-[72px]" />
                    <div className="px-1 pb-1 space-y-1">
                      <div className="flex items-baseline gap-1"><span>Name :</span><input value={meta.reviewedName} onChange={(e) => setMetaField("reviewedName", e.target.value)} className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50" /></div>
                      <div className="flex items-baseline gap-1"><span>Position :</span><input value={meta.reviewedPos} onChange={(e) => setMetaField("reviewedPos", e.target.value)} className="flex-1 min-w-0 border-b border-black bg-transparent outline-none px-1 focus:bg-yellow-50" /></div>
                    </div>
                  </div>
                  <div>
                    <div className="border-b border-black bg-gray-100 text-center font-bold py-0.5">Additional Information</div>
                    <textarea
                      value={meta.additionalInfo}
                      onChange={(e) => setMetaField("additionalInfo", e.target.value)}
                      className="w-full h-[118px] p-1 bg-transparent outline-none resize-none text-[9px] focus:bg-yellow-50"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
