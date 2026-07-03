import { useState, useRef, useCallback, useEffect, Fragment } from "react";
import { useSearch, useLocation } from "wouter";
import { Upload, Loader2, Plus, Trash2, FileSpreadsheet, FileText, Eye, X, CheckCircle, AlertCircle, ArrowLeft, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS_IN_MONTH = (m: number, y: number) => new Date(y, m, 0).getDate();

interface DayData { workingDay: number | null; normal: number | null; ot: number | null; sunPh: number | null; }
interface WorkerRow {
  id?: number;
  workerName: string;
  position: string;
  days: Record<number, DayData>;
}

function emptyWorker(): WorkerRow {
  return { workerName: "", position: "", days: {} };
}

function computeWorkingDay(normal: number | null, dayOfWeek: number): number | null {
  if (normal == null || normal === 0) return null;
  if (dayOfWeek === 0) return 0; // Sunday
  if (dayOfWeek === 6 && normal >= 6) return 1; // Saturday with 6+ hours
  if (dayOfWeek >= 1 && dayOfWeek <= 5 && normal >= 8) return 1; // Weekday with 8+ hours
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
  };
  for (let d = 1; d <= 31; d++) {
    const day = w.days[d];
    body[dayKey(d, "Normal")] = day?.normal ?? null;
    body[dayKey(d, "Ot")] = day?.ot ?? null;
    body[dayKey(d, "SunPh")] = day?.sunPh ?? null;
  }
  return body;
}

function apiToRow(entry: Record<string, unknown>): WorkerRow {
  const days: Record<number, DayData> = {};
  for (let d = 1; d <= 31; d++) {
    const n = entry[dayKey(d, "Normal")];
    const o = entry[dayKey(d, "Ot")];
    const s = entry[dayKey(d, "SunPh")];
    if (n != null || o != null || s != null) {
      const normal = n != null ? Number(n) : null;
      const dow = new Date(2024, 0, d).getDay(); // dummy date for day-of-week
      days[d] = {
        workingDay: computeWorkingDay(normal, dow),
        normal,
        ot: o != null ? Number(o) : null,
        sunPh: s != null ? Number(s) : null,
      };
    }
  }
  return {
    id: entry["id"] as number | undefined,
    workerName: String(entry["workerName"] ?? ""),
    position: String(entry["position"] ?? ""),
    days,
  };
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

export default function TimesheetMCS() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const urlContractId = params.get("contractId") ? Number(params.get("contractId")) : null;
  const urlMonth = params.get("month") ? Number(params.get("month")) : null;
  const urlYear = params.get("year") ? Number(params.get("year")) : null;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<null | { workerName: string; position: string; month: number; year: number; days: Record<string, { normal: number | null; ot: number | null; sunPh: number | null }> }>(null);
  const [ocrDraft, setOcrDraft] = useState<null | { workerName: string; position: string; month: number; year: number; days: Record<number, { normal: number | null; ot: number | null; sunPh: number | null }> }>(null);

  const now = new Date();
  const [month, setMonth] = useState(urlMonth ?? now.getMonth() + 1);
  const [year, setYear] = useState(urlYear ?? now.getFullYear());
  const [sheetId, setSheetId] = useState<number | null>(null);
  const [workers, setWorkers] = useState<WorkerRow[]>([emptyWorker()]);
  const [activeTab, setActiveTab] = useState<"upload" | "mcs">("upload");
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [contractLabel, setContractLabel] = useState<string | null>(null);

  const daysInMonth = DAYS_IN_MONTH(month, year);

  // Auto-load contract info + MCS sheet when launched from a contract
  useEffect(() => {
    if (!urlContractId) return;
    // Fetch contract to get a display label
    fetch(`/api/contracts/${urlContractId}`)
      .then(r => r.json())
      .then(c => {
        if (c?.ctrNumber) setContractLabel(`${c.ctrNumber}${c.srfReference ? ` — ${c.srfReference}` : ""}`);
      })
      .catch(() => {});
    // Auto-switch to MCS tab and load the sheet
    setActiveTab("mcs");
    autoLoadSheet(urlContractId, urlMonth ?? month, urlYear ?? year);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month: m, year: y, contractId: cid }),
        });
        const sh = await cr.json();
        sid = sh.id;
      }
      setSheetId(sid);
      const er = await fetch(`/api/mcs/${sid}/entries`);
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(entries.length > 0 ? entries.map(apiToRow) : [emptyWorker()]);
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
      setOcrResult(data);
      // Build editable draft from OCR result
      const totalDays = new Date(data.year, data.month, 0).getDate();
      const draftDays: Record<number, { normal: number | null; ot: number | null; sunPh: number | null }> = {};
      for (let d = 1; d <= totalDays; d++) {
        const v = data.days?.[String(d)];
        draftDays[d] = { normal: v?.normal ?? null, ot: v?.ot ?? null, sunPh: v?.sunPh ?? null };
      }
      setOcrDraft({
        workerName: data.workerName || "",
        position: data.position || "",
        month: data.month,
        year: data.year,
        days: draftDays,
      });
      if (data.month) setMonth(data.month);
      if (data.year) setYear(data.year);
      toast({ title: "OCR complete", description: `Extracted: ${data.workerName || "Unknown worker"}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "OCR failed";
      toast({ title: "OCR failed", description: msg, variant: "destructive" });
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
      days[d] = {
        workingDay: computeWorkingDay(normal, dow),
        normal,
        ot: v?.ot ?? null,
        sunPh: v?.sunPh ?? null,
      };
    }
    const newWorker: WorkerRow = { workerName: ocrDraft.workerName || "", position: ocrDraft.position || "", days };
    setWorkers(prev => {
      const hasEmpty = prev.length === 1 && !prev[0].workerName;
      if (prev.length >= 6 && !hasEmpty) {
        toast({ title: "Max 6 workers", description: "Remove a worker first", variant: "destructive" });
        return prev;
      }
      if (hasEmpty) return [newWorker];
      return [...prev, newWorker];
    });
    setOcrResult(null);
    setOcrDraft(null);
    setPreviewUrl(null);
    setActiveTab("mcs");
    toast({ title: "Added to MCS", description: `${ocrDraft.workerName} added to the sheet` });
  };

  const loadSheet = async () => {
    setLoadingSheet(true);
    try {
      const contractFilter = urlContractId ? `&contractId=${urlContractId}` : "";
      const res = await fetch(`/api/mcs?month=${month}&year=${year}${contractFilter}`);
      const sheets = await res.json();
      let sid: number;
      if (sheets.length > 0) {
        sid = sheets[0].id;
        setSheetId(sid);
      } else {
        const cr = await fetch("/api/mcs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month, year, ...(urlContractId ? { contractId: urlContractId } : {}) }),
        });
        const sh = await cr.json();
        sid = sh.id;
        setSheetId(sid);
      }
      const er = await fetch(`/api/mcs/${sid}/entries`);
      const entries: Record<string, unknown>[] = await er.json();
      setWorkers(entries.length > 0 ? entries.map(apiToRow) : [emptyWorker()]);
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
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month, year, ...(urlContractId ? { contractId: urlContractId } : {}) }),
        });
        const sh = await res.json();
        sid = sh.id;
        setSheetId(sid);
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
    setWorkers(prev => prev.filter((_, i) => i !== idx));
  };

  const updateWorkerField = (idx: number, field: "workerName" | "position", val: string) => {
    setWorkers(prev => prev.map((w, i) => i === idx ? { ...w, [field]: val } : w));
  };

  const updateDayCell = (workerIdx: number, day: number, type: "normal" | "ot" | "sunPh" | "workingDay", val: string) => {
    setWorkers(prev => prev.map((w, i) => {
      if (i !== workerIdx) return w;
      const dayData = { ...(w.days[day] ?? { workingDay: null, normal: null, ot: null, sunPh: null }) };
      const numVal = val === "" ? null : Number(val);
      dayData[type] = numVal;
      const dow = new Date(year, month - 1, day).getDay();

      if (type === "normal" && numVal != null) {
        // Auto-compute: full day → workingDay=1, normal hidden; partial → keep normal
        if (dow >= 1 && dow <= 5 && numVal >= 8) {
          dayData.workingDay = 1;
          dayData.normal = null;
        } else if (dow === 6 && numVal >= 6) {
          dayData.workingDay = 1;
          dayData.normal = null;
        } else {
          dayData.workingDay = null;
          dayData.normal = numVal;
        }
      }
      if (type === "workingDay" && numVal === 1) {
        dayData.normal = null; // Full day: don't show hours
      }
      if (type === "workingDay" && (numVal === 0 || numVal === null)) {
        // User cleared working day
      }
      return { ...w, days: { ...w.days, [day]: dayData } };
    }));
  };

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const monthName = MONTHS[month - 1];
    const title = `Manpower Control Sheet — ${monthName} ${year}`;

    const headers = ["No.", "Worker Name", "Position"];
    for (let d = 1; d <= daysInMonth; d++) headers.push(`${d}\nN`, `${d}\nOT`, `${d}\nS`);
    headers.push("Total N", "Total OT", "Total S/PH", "Grand Total");

    const rows: (string | number | null)[][] = [
      [title],
      [],
      headers,
    ];

    workers.forEach((w, i) => {
      if (!w.workerName.trim()) return;
      const row: (string | number | null)[] = [i + 1, w.workerName, w.position];
      for (let d = 1; d <= daysInMonth; d++) {
        const day = w.days[d];
        row.push(day?.normal ?? null, day?.ot ?? null, day?.sunPh ?? null);
      }
      const sums = sumWorker(w);
      row.push(sums.normal, sums.ot, sums.sunPh, sums.total);
      rows.push(row);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
    XLSX.utils.book_append_sheet(wb, ws, "MCS");
    XLSX.writeFile(wb, `MCS_${monthName}_${year}.xlsx`);
    toast({ title: "Exported", description: `MCS_${monthName}_${year}.xlsx downloaded` });
  };

  const exportPDF = () => {
    const monthName = MONTHS[month - 1];
    const printWin = window.open("", "_blank");
    if (!printWin) return;

    const dayHeaders = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const tableRows = workers.filter(w => w.workerName.trim()).map((w, i) => {
      const sums = sumWorker(w);
      const dayCells = dayHeaders.map(d => {
        const day = w.days[d];
        return `<td class="day">${day?.normal ?? ""}</td><td class="day ot">${day?.ot ?? ""}</td><td class="day sun">${day?.sunPh ?? ""}</td>`;
      }).join("");
      return `<tr>
        <td>${i + 1}</td>
        <td>${w.workerName}</td>
        <td>${w.position}</td>
        ${dayCells}
        <td><b>${sums.normal}</b></td>
        <td><b>${sums.ot}</b></td>
        <td><b>${sums.sunPh}</b></td>
        <td><b>${sums.total}</b></td>
      </tr>`;
    }).join("");

    const dayHeaderCells = dayHeaders.map(d => `<th colspan="3">${d}</th>`).join("");
    const subHeaderCells = dayHeaders.map(() => `<th>N</th><th>OT</th><th>S</th>`).join("");

    printWin.document.write(`<!DOCTYPE html><html><head>
      <title>MCS ${monthName} ${year}</title>
      <style>
        body { font-family: Arial, sans-serif; font-size: 9px; margin: 10px; }
        h2 { font-size: 13px; margin-bottom: 4px; color: #0C7159; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #999; padding: 2px 3px; text-align: center; white-space: nowrap; }
        th { background: #0C7159; color: white; font-size: 8px; }
        td:nth-child(1) { width: 22px; }
        td:nth-child(2), td:nth-child(3) { text-align: left; min-width: 80px; }
        .day { min-width: 14px; }
        .ot { background: #fff8e1; }
        .sun { background: #fce4ec; }
        tr:nth-child(even) { background: #f5f5f5; }
        @media print { @page { size: landscape; margin: 8mm; } }
      </style>
    </head><body>
      <h2>Manpower Control Sheet (MCS) — ${monthName} ${year}</h2>
      <table>
        <thead>
          <tr><th rowspan="2">No.</th><th rowspan="2">Worker Name</th><th rowspan="2">Position</th>${dayHeaderCells}<th rowspan="2">Tot N</th><th rowspan="2">Tot OT</th><th rowspan="2">Tot S</th><th rowspan="2">Total</th></tr>
          <tr>${subHeaderCells}</tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
      <script>window.onload=()=>{window.print();}<\/script>
    </body></html>`);
    printWin.document.close();
  };

  const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() - 2 + i);

  return (
    <div className="p-6 max-w-full">
      {/* Back to contract button */}
      {urlContractId && (
        <button
          onClick={() => navigate(`/contracts/${urlContractId}`)}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Contract Record
        </button>
      )}

      <div className="mb-5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Timesheet OCR & MCS</h1>
          <p className="text-sm text-muted-foreground mt-1">Upload a handwritten Lenog timesheet — GPT-4o extracts worker data into the Manpower Control Sheet</p>
        </div>

        {/* Contract context badge */}
        {contractLabel && (
          <div className="flex items-center gap-2 bg-primary/10 border border-primary/25 text-primary rounded-lg px-3 py-2 text-sm font-medium shrink-0">
            <Link2 className="w-4 h-4 shrink-0" />
            <span>Linked to: {contractLabel}</span>
          </div>
        )}
      </div>

      {/* Tab bar */}
      <div className="flex gap-2 mb-6 border-b border-border">
        {(["upload", "mcs"] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-5 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${activeTab === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {tab === "upload" ? "📷 Upload Timesheet" : "📋 Manpower Control Sheet"}
          </button>
        ))}
      </div>

      {activeTab === "upload" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Upload zone */}
          <div className="space-y-4">
            <div
              className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-all ${dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/60 hover:bg-muted/40"}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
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
                <button
                  onClick={() => { setPreviewUrl(null); setOcrResult(null); }}
                  className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1 hover:bg-black/80"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* OCR result */}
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
                    <Input
                      value={ocrDraft.workerName}
                      onChange={e => setOcrDraft(prev => prev ? { ...prev, workerName: e.target.value } : prev)}
                      className="h-7 text-sm mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Position</Label>
                    <Input
                      value={ocrDraft.position}
                      onChange={e => setOcrDraft(prev => prev ? { ...prev, position: e.target.value } : prev)}
                      className="h-7 text-sm mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Month / Year</Label>
                    <p className="font-medium mt-1">{MONTHS[(ocrDraft.month ?? 1) - 1]} {ocrDraft.year}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Days with data</Label>
                    <p className="font-medium mt-1">
                      {Object.entries(ocrDraft.days).filter(([_, v]) => v.normal != null || v.ot != null || v.sunPh != null).length} worked /&nbsp;
                      {new Date(ocrDraft.year, ocrDraft.month, 0).getDate()} total
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto rounded border border-border max-h-80">
                  <table className="text-xs w-full">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-muted">
                        <th className="px-2 py-1 text-left">Day</th>
                        <th className="px-2 py-1">Normal</th>
                        <th className="px-2 py-1">OT</th>
                        <th className="px-2 py-1">Sun/PH</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const totalDays = new Date(ocrDraft.year, ocrDraft.month, 0).getDate();
                        const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
                            setOcrDraft(prev => {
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
                              <td className="px-1 py-0.5">
                                <Input
                                  type="number" min="0" max="24" step="0.5"
                                  value={vals?.normal ?? ""}
                                  onChange={e => updateField("normal", e.target.value)}
                                  className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                />
                              </td>
                              <td className="px-1 py-0.5">
                                <Input
                                  type="number" min="0" max="24" step="0.5"
                                  value={vals?.ot ?? ""}
                                  onChange={e => updateField("ot", e.target.value)}
                                  className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                />
                              </td>
                              <td className="px-1 py-0.5">
                                <Input
                                  type="number" min="0" max="24" step="0.5"
                                  value={vals?.sunPh ?? ""}
                                  onChange={e => updateField("sunPh", e.target.value)}
                                  className="h-5 w-12 text-center text-xs px-0.5 py-0"
                                />
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>

                <div className="flex gap-2 pt-2">
                  <Button onClick={addOcrToMCS} className="flex-1 bg-primary text-white hover:bg-primary/90">
                    <Plus className="w-4 h-4 mr-1" /> Add to MCS
                  </Button>
                  <Button variant="outline" onClick={() => { setOcrResult(null); setOcrDraft(null); setPreviewUrl(null); }}>
                    Discard
                  </Button>
                </div>
              </div>
            ) : (
              <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
                <Eye className="w-8 h-8 mx-auto mb-3 opacity-30" />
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
          {/* MCS Controls */}
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <Label className="text-xs mb-1 block">Month</Label>
              <Select value={String(month)} onValueChange={v => setMonth(Number(v))}>
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((m, i) => (
                    <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1 block">Year</Label>
              <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map(y => (
                    <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={loadSheet} disabled={loadingSheet}>
              {loadingSheet ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
              Load Sheet
            </Button>
            <div className="flex-1" />
            <Button variant="outline" onClick={exportExcel} className="gap-2">
              <FileSpreadsheet className="w-4 h-4" /> Export Excel
            </Button>
            <Button variant="outline" onClick={exportPDF} className="gap-2">
              <FileText className="w-4 h-4" /> Export PDF
            </Button>
            <Button onClick={saveSheet} disabled={saving} className="bg-primary text-white hover:bg-primary/90 gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Save MCS
            </Button>
          </div>

          {/* Sheet title */}
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              Manpower Control Sheet — {MONTHS[month - 1]} {year}
            </h2>
            {workers.filter(w => w.workerName).length < 6 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (workers.length < 6) setWorkers(prev => [...prev, emptyWorker()]);
                }}
                className="gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Worker
              </Button>
            )}
          </div>

          {workers.length === 0 && (
            <div className="text-center py-16 text-muted-foreground border border-dashed rounded-xl">
              <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p>No workers yet. Upload a timesheet or click "Add Worker".</p>
            </div>
          )}

          {/* MCS Table — 4 rows per worker */}
          {workers.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="text-[10px] border-collapse min-w-full">
                <thead>
                  {/* Top header: Day # row */}
                  <tr className="bg-[#0C7159] text-white">
                    <th rowSpan={2} className="border border-white/20 px-1 py-1 text-center sticky left-0 bg-[#0C7159] z-10 w-[28px]">No</th>
                    <th rowSpan={2} className="border border-white/20 px-2 py-1 text-left sticky left-[28px] bg-[#0C7159] z-10 min-w-[110px]">Name</th>
                    <th rowSpan={2} className="border border-white/20 px-2 py-1 text-left sticky left-[138px] bg-[#0C7159] z-10 min-w-[80px]">Position</th>
                    <th className="border border-white/20 px-1 py-1 text-center w-[24px]">Day</th>
                    <th className="border border-white/20 px-1 py-1 text-center">Qty</th>
                    {Array.from({ length: daysInMonth }, (_, i) => (
                      <th key={i} className="border border-white/20 px-0.5 py-1 text-center w-[24px]">{i + 1}</th>
                    ))}
                    <th className="border border-white/20 px-1 py-1 text-center bg-[#094f42]">TOTAL Days</th>
                    <th colSpan={3} className="border border-white/20 px-1 py-1 text-center bg-[#094f42]">TOTAL Hours</th>
                  </tr>
                  {/* Second header: Day-of-week row */}
                  <tr className="bg-[#0e8b6e] text-white/90 text-[9px]">
                    <th className="border border-white/10 px-0.5 py-0.5"></th>
                    <th className="border border-white/10 px-0.5 py-0.5"></th>
                    {Array.from({ length: daysInMonth }, (_, i) => {
                      const d = i + 1;
                      const dow = ["S","M","T","W","T","F","S"][new Date(year, month - 1, d).getDay()];
                      const isWeekend = dow === "S";
                      return (
                        <th key={d} className={`border border-white/10 px-0.5 py-0.5 text-center ${isWeekend ? "text-amber-300 font-bold" : ""}`}>{dow}</th>
                      );
                    })}
                    <th className="border border-white/10 px-0.5 py-0.5"></th>
                    <th className="border border-white/10 px-0.5 py-0.5 text-center">OT Normal</th>
                    <th className="border border-white/10 px-0.5 py-0.5 text-center">OT Sun/PH</th>
                    <th className="border border-white/10 px-0.5 py-0.5 text-center">Grand Total</th>
                  </tr>
                </thead>
                <tbody>
                  {workers.map((w, wi) => {
                    const sums = sumWorker(w);
                    const workedDays = Object.entries(w.days).filter(([_, v]) => (v.normal ?? 0) > 0 || (v.ot ?? 0) > 0 || (v.sunPh ?? 0) > 0).length;
                    const SUB_ROWS: {
                      label: string;
                      color: string;
                      field: "normal" | "ot" | "sunPh" | null;
                      qty: string;
                      isWorkingDay?: boolean;
                    }[] = [
                      { label: "", color: "", field: null, qty: "" },
                      { label: "Normal Day", color: "", field: null, qty: "1", isWorkingDay: true },
                      { label: "Hourly Normal", color: "", field: "normal", qty: "1" },
                      { label: "OT Normal", color: "bg-amber-50/60", field: "ot", qty: "1" },
                      { label: "OT Sun/PH", color: "bg-rose-50/60", field: "sunPh", qty: "1" },
                    ];
                    return (
                      <Fragment key={wi}>
                        {SUB_ROWS.map((sub, ri) => (
                          <tr key={ri} className={`${wi % 2 === 0 ? "bg-white" : "bg-slate-50"} ${sub.label ? "border-t border-border" : ""}`}>
                            {/* No */}
                            {ri === 0 && (
                              <td rowSpan={5} className="border border-border px-1 py-0.5 text-center font-medium sticky left-0 bg-inherit z-10 align-top pt-2">{wi + 1}</td>
                            )}
                            {/* Name */}
                            {ri === 0 && (
                              <td rowSpan={5} className="border border-border px-1 py-0.5 sticky left-[28px] bg-inherit z-10 align-top pt-2">
                                <Input
                                  value={w.workerName}
                                  onChange={e => updateWorkerField(wi, "workerName", e.target.value)}
                                  className="h-6 text-[10px] min-w-[100px] border-0 focus-visible:ring-1 p-0"
                                  placeholder="Worker name"
                                />
                              </td>
                            )}
                            {/* Position */}
                            {ri === 0 && (
                              <td rowSpan={5} className="border border-border px-1 py-0.5 sticky left-[138px] bg-inherit z-10 align-top pt-2">
                                <Input
                                  value={w.position}
                                  onChange={e => updateWorkerField(wi, "position", e.target.value)}
                                  className="h-6 text-[10px] min-w-[70px] border-0 focus-visible:ring-1 p-0"
                                  placeholder="Position"
                                />
                              </td>
                            )}
                            {/* Label */}
                            <td className={`border border-border px-1 py-0.5 font-semibold ${sub.color} whitespace-nowrap`}>{sub.label}</td>
                            {/* Qty */}
                            <td className={`border border-border px-1 py-0.5 text-center ${sub.color}`}>{ri === 0 ? "" : "1"}</td>
                            {/* Day cells */}
                            {Array.from({ length: daysInMonth }, (_, di) => {
                              const d = di + 1;
                              const day = w.days[d];
                              const hasAny = (day?.normal ?? 0) > 0 || (day?.ot ?? 0) > 0 || (day?.sunPh ?? 0) > 0;
                              return (
                                <td key={d} className={`border border-border p-0 ${sub.color} ${sub.field ? "" : sub.isWorkingDay ? "" : "bg-muted/10"}`}>
                                  {sub.isWorkingDay ? (
                                    <span className={`block text-center py-0.5 ${(day?.workingDay ?? 0) > 0 ? "font-semibold text-green-700" : "text-muted-foreground/20"}`}>
                                      {(day?.workingDay ?? 0) > 0 ? "1" : "·"}
                                    </span>
                                  ) : sub.field ? (
                                    <input
                                      type="number"
                                      min="0" max="24" step="0.5"
                                      value={day?.[sub.field] ?? ""}
                                      onChange={e => {
                                        const f = sub.field;
                                        if (f) updateDayCell(wi, d, f, e.target.value);
                                      }}
                                      className="w-full text-center bg-transparent outline-none py-0.5 px-0 text-[10px]"
                                    />
                                  ) : (
                                    <span className="block text-center text-muted-foreground/20 select-none">·</span>
                                  )}
                                </td>
                              );
                            })}
                            {/* Totals */}
                            <td className={`border border-border px-1 py-0.5 text-center font-semibold ${sub.color}`}>
                              {ri === 0 ? (workedDays || "") : ri === 1 ? (sums.workingDays || "") : ri === 2 ? (sums.normal || "") : ri === 3 ? (sums.ot || "") : (sums.sunPh || "")}
                            </td>
                            <td className={`border border-border px-1 py-0.5 text-center font-semibold ${sub.color}`}>
                              {ri === 3 ? (sums.ot || "") : ""}
                            </td>
                            <td className={`border border-border px-1 py-0.5 text-center font-semibold ${sub.color}`}>
                              {ri === 4 ? (sums.sunPh || "") : ""}
                            </td>
                            <td className={`border border-border px-1 py-0.5 text-center font-bold ${sub.color}`}>
                              {ri === 0 ? (sums.total || "") : ""}
                            </td>
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
