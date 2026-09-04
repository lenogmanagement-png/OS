import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as pdfjsLib from "pdfjs-dist";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronRight,
  FileUp,
  Loader2,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useCanWrite } from "@/components/module-scope";
import { cn } from "@/lib/utils";
import {
  MONTH_NAMES,
  PAYROLL_MONEY_FIELDS,
  applyPayrollImport,
  clearPayrollLine,
  formatMoney,
  getPayrollMonth,
  matchPayrollRows,
  listPayrollContracts,
  listPayrollMonthContracts,
  listPayrollMonths,
  payrollTotals,
  readPayrollPage,
  rowHasFigures,
  savePayrollLine,
  toNum,
  type PayrollAdjustment,
  type PayrollBucketTotals,
  type PayrollImportProposal,
  type PayrollImportResult,
  type PayrollOcrRow,
  type PayrollMoneyField,
  type PayrollRow,
} from "@/lib/hr-payroll-api";

// Vite-friendly worker setup — bundles pdf.js's worker as its own asset rather
// than needing it hosted separately. Same setup mcs-editor.tsx uses.
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

// ─── PDF → page images ──────────────────────────────────────────────────
//
// The OCR reads images, so the PDF is rasterised here in the browser. The
// three constraints below each produced a blank result in the timesheet OCR
// before they were pinned down; the same reasoning applies unchanged here.
// See pdfPagesToImages in mcs-editor.tsx.

const PDF_RENDER_SCALE = 2.5;
/** Longest side a rendered page may have. Below every browser's canvas limit. */
const PDF_MAX_PIXELS = 4000;
/** Pages read from one PDF. Beyond this the person is told, never truncated silently. */
const PDF_MAX_PAGES = 12;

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

// ─── Inline cells ───────────────────────────────────────────────────────

/** Numeric cell that only commits on blur, so a refetch can't fight the cursor. */
function NumCell({
  value,
  onCommit,
  disabled,
}: {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value === 0 ? "" : String(value));
  useEffect(() => setDraft(value === 0 ? "" : String(value)), [value]);
  return (
    <input
      type="number"
      step="0.01"
      inputMode="decimal"
      disabled={disabled}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const n = draft.trim() === "" ? 0 : Number(draft);
        if (!Number.isFinite(n)) {
          setDraft(value === 0 ? "" : String(value));
          return;
        }
        if (n !== value) onCommit(n);
      }}
      placeholder="0"
      className={cn(
        "w-full min-w-[70px] rounded-sm bg-transparent px-1 py-0.5 text-right text-[11px] tabular-nums outline-none",
        "focus:bg-primary/[0.07] disabled:opacity-60",
      )}
    />
  );
}

function TextCell({
  value,
  onCommit,
  placeholder,
  disabled,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      placeholder={placeholder}
      className={cn(
        "w-full rounded-sm bg-transparent px-1 py-0.5 text-[11px] outline-none",
        "focus:bg-primary/[0.07] disabled:opacity-60",
        className,
      )}
    />
  );
}

/**
 * The free-text additions or deductions on one row.
 *
 * Kept in the cell rather than behind a dialog: an allowance and an advance
 * are the two things most likely to differ from last month, and a payroll
 * clerk working down a column should not have to open anything to see them.
 * Every change commits the whole list, so the parent never has to merge.
 */
function AdjustmentsCell({
  items,
  onChange,
  disabled,
  addLabel,
}: {
  items: PayrollAdjustment[];
  onChange: (items: PayrollAdjustment[]) => void;
  disabled?: boolean;
  addLabel: string;
}) {
  const edit = (i: number, patch: Partial<PayrollAdjustment>) =>
    onChange(items.map((a, j) => (j === i ? { ...a, ...patch } : a)));

  return (
    <div className="space-y-0.5">
      {items.map((a, i) => (
        <div key={i} className="flex items-center gap-0.5">
          <TextCell
            value={a.label}
            disabled={disabled}
            placeholder="Label"
            onCommit={(v) => edit(i, { label: v })}
          />
          <NumCell
            value={toNum(a.amount)}
            disabled={disabled}
            onCommit={(n) => edit(i, { amount: n })}
          />
          <button
            type="button"
            disabled={disabled}
            title="Remove"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-muted-foreground hover:text-destructive shrink-0 disabled:opacity-40"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled}
        title={addLabel}
        onClick={() => onChange([...items, { label: "", amount: 0 }])}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-[10px] disabled:opacity-40"
      >
        <Plus className="h-2.5 w-2.5" /> Add
      </button>
    </div>
  );
}

// ─── Front page: the month cards ────────────────────────────────────────

const now = new Date();
const CURRENT_YEAR = now.getFullYear();
const CURRENT_MONTH = now.getMonth() + 1;

/** Years offered in the picker: this one and the four before it. */
const YEAR_OPTIONS = Array.from({ length: 5 }, (_, i) => CURRENT_YEAR - i);

function MonthCards() {
  const [year, setYear] = useState(CURRENT_YEAR);
  // The brief: months up to the current one, with the rest available on
  // request so a year can be keyed ahead. Past years have no "up to" — every
  // month of a finished year is equally in the past.
  const [showAll, setShowAll] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["hr-payroll-months", year],
    queryFn: () => listPayrollMonths(year),
  });

  const visible = useMemo(() => {
    const months = data?.months ?? [];
    if (year !== CURRENT_YEAR || showAll) return months;
    return months.filter((m) => m.month <= CURRENT_MONTH);
  }, [data, year, showAll]);

  const yearTotal = (data?.months ?? []).reduce((t, m) => t + toNum(m.totalCost), 0);
  const yearFilled = (data?.months ?? []).reduce((t, m) => t + m.filledCount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Payroll Summary</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Monthly payroll cost for every worker on the manpower roster. Pick a
            month to key in figures, or import a payroll PDF.
          </p>
        </div>
        <div className="flex items-end gap-4">
          <div className="space-y-1">
            <Label className="text-muted-foreground text-xs">Year</Label>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="w-[120px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {YEAR_OPTIONS.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {year === CURRENT_YEAR && (
            <div className="flex items-center gap-2 pb-2">
              <Switch id="show-all" checked={showAll} onCheckedChange={setShowAll} />
              <Label htmlFor="show-all" className="text-xs font-normal">
                Show remaining months
              </Label>
            </div>
          )}
        </div>
      </div>

      <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          {data?.rosterCount ?? 0} active workers on the roster
        </span>
        <span>
          {yearFilled} payroll {yearFilled === 1 ? "row" : "rows"} keyed in for {year}
        </span>
        <span>
          Year total cost <strong className="text-foreground">RM {formatMoney(yearTotal)}</strong>
        </span>
      </div>

      {isLoading ? (
        <div className="text-muted-foreground flex items-center gap-2 py-12 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading months…
        </div>
      ) : error ? (
        <div className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-4 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert className="h-4 w-4" /> Could not load the months
          </div>
          <p className="text-muted-foreground text-xs">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((m) => {
            const complete = m.rosterCount > 0 && m.filledCount >= m.rosterCount;
            const future = year === CURRENT_YEAR && m.month > CURRENT_MONTH;
            return (
              <Link
                key={m.month}
                href={`/admin/payroll-summary/${year}/${m.month}`}
                className="group border-border hover:border-primary/50 hover:bg-accent/40 block rounded-lg border p-4 transition-colors"
              >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <CalendarDays className="text-muted-foreground h-4 w-4" />
                        <span className="font-medium">{MONTH_NAMES[m.month - 1]}</span>
                        <span className="text-muted-foreground text-xs">{year}</span>
                      </div>
                      <div className="text-muted-foreground mt-2 text-xs">
                        {m.filledCount} of {m.rosterCount} keyed in
                      </div>
                    </div>
                    <ChevronRight className="text-muted-foreground/50 group-hover:text-primary h-4 w-4" />
                  </div>

                  <div className="mt-3 text-lg font-semibold tabular-nums">
                    RM {formatMoney(m.totalCost)}
                  </div>
                  <div className="text-muted-foreground text-[11px]">total cost</div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {m.filledCount === 0 ? (
                      <Badge variant="outline" className="text-[10px]">
                        {future ? "Not yet due" : "Nothing keyed in"}
                      </Badge>
                    ) : complete ? (
                      <Badge className="text-[10px]">Complete</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        Partly keyed in
                      </Badge>
                    )}
                    {future && m.filledCount > 0 && (
                      <Badge variant="outline" className="text-[10px]">
                        Ahead of schedule
                      </Badge>
                    )}
                  </div>
              </Link>
            );
          })}
        </div>
      )}

      {!isLoading && !error && visible.length === 0 && (
        <p className="text-muted-foreground py-12 text-center text-sm">
          No months to show for {year}.
        </p>
      )}
    </div>
  );
}

// ─── The month's contracts ──────────────────────────────────────────────
//
// The step between picking a month and keying figures in. Payroll is worked
// contract by contract — that is how the payslip PDFs arrive and how the
// import matches — so the contract is the unit this screen is built around,
// with Overall kept as its own card for anyone who wants the whole roster in
// one table.

/** The path a card opens: a contract's worker list, or the whole roster. */
function workerListHref(year: number, month: number, contract: number | "overall") {
  return `/admin/payroll-summary/${year}/${month}/${contract}`;
}

/** The shared body of a card — the money and the keyed-in badge. */
function CardFigures({
  totals,
  headcount,
}: {
  totals: Pick<PayrollBucketTotals, "filledCount" | "totalCost">;
  headcount: number;
}) {
  const complete = headcount > 0 && totals.filledCount >= headcount;
  return (
    <>
      <div className="mt-3 text-lg font-semibold tabular-nums">
        RM {formatMoney(totals.totalCost)}
      </div>
      <div className="text-muted-foreground text-[11px]">total cost</div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {totals.filledCount === 0 ? (
          <Badge variant="outline" className="text-[10px]">
            Nothing keyed in
          </Badge>
        ) : complete ? (
          <Badge className="text-[10px]">Complete</Badge>
        ) : (
          <Badge variant="secondary" className="text-[10px]">
            {totals.filledCount} of {headcount} keyed in
          </Badge>
        )}
      </div>
    </>
  );
}

function ContractCards({ year, month }: { year: number; month: number }) {
  const [search, setSearch] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["hr-payroll-month-contracts", year, month],
    queryFn: () => listPayrollMonthContracts(year, month),
  });

  const visible = useMemo(() => {
    const list = data?.contracts ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) =>
      [c.label, c.description, c.ctrNumber, c.plant]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [data, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/admin/payroll-summary"
            className="text-muted-foreground hover:text-foreground mb-2 inline-flex items-center gap-1.5 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> All months
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {MONTH_NAMES[month - 1]} {year}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Pick the contract whose payroll you are keying in, or open the whole
            roster at once.
          </p>
        </div>
        {(data?.contracts.length ?? 0) > 6 && (
          <div className="relative w-full max-w-xs">
            <Search className="text-muted-foreground absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search contract, plant, CTR…"
              className="h-9 pl-8"
            />
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="text-muted-foreground flex items-center gap-2 py-12 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading contracts…
        </div>
      ) : error ? (
        <div className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-4 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert className="h-4 w-4" /> Could not load this month
          </div>
          <p className="text-muted-foreground text-xs">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {/* Overall first and set apart: it is the whole month, not one more
              contract, and it is the only way to reach anyone registered
              against no contract at all. */}
          <Link
            href={workerListHref(year, month, "overall")}
            className="group border-primary/40 hover:border-primary hover:bg-accent/40 block rounded-lg border p-4 transition-colors"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="text-muted-foreground h-4 w-4" />
                  <span className="font-medium">Overall</span>
                </div>
                <div className="text-muted-foreground mt-2 text-xs">
                  Every worker on the roster · {data?.overall.headcount ?? 0} active
                  {(data?.unassigned.headcount ?? 0) > 0 && (
                    <> · {data?.unassigned.headcount} on no contract</>
                  )}
                </div>
              </div>
              <ChevronRight className="text-muted-foreground/50 group-hover:text-primary h-4 w-4 shrink-0" />
            </div>
            {data && (
              <CardFigures totals={data.overall} headcount={data.overall.headcount} />
            )}
          </Link>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visible.map((c) => (
              <Link
                key={c.contractId}
                href={workerListHref(year, month, c.contractId)}
                className="group border-border hover:border-primary/50 hover:bg-accent/40 block rounded-lg border p-4 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2 className="text-muted-foreground h-4 w-4 shrink-0" />
                      <span className="truncate font-medium">{c.label}</span>
                    </div>
                    {c.description && (
                      <div className="text-muted-foreground mt-1 line-clamp-2 text-xs">
                        {c.description}
                      </div>
                    )}
                    <div className="text-muted-foreground mt-2 text-xs">
                      {c.headcount} {c.headcount === 1 ? "worker" : "workers"}
                      {c.isSrf ? " · SRF" : ""}
                    </div>
                  </div>
                  <ChevronRight className="text-muted-foreground/50 group-hover:text-primary h-4 w-4 shrink-0" />
                </div>
                <CardFigures totals={c} headcount={c.headcount} />
              </Link>
            ))}
          </div>

          {visible.length === 0 && (
            <p className="text-muted-foreground py-12 text-center text-sm">
              {(data?.contracts.length ?? 0) === 0
                ? "No active manpower on any contract yet, so there is nobody to pay."
                : "No contract matches that search."}
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ─── The month: one editable row per worker ─────────────────────────────

/** The columns, grouped the way the header spans them. */
const EARNINGS: PayrollMoneyField[] = ["basicSalary", "otNormal", "otSunPh"];
const EMPLOYEE: PayrollMoneyField[] = ["empEpf", "empSocso", "empEis", "pcb"];
const EMPLOYER: PayrollMoneyField[] = ["emplyrEpf", "emplyrSocso", "emplyrEis", "hrdf"];

const FRAME = "border border-border";

/** A row's editable state, as sent to the server. */
type Draft = Record<PayrollMoneyField, number> & {
  empCode: string;
  remark: string;
  additions: PayrollAdjustment[];
  deductions: PayrollAdjustment[];
};

function draftOf(r: PayrollRow): Draft {
  const figures = {} as Record<PayrollMoneyField, number>;
  for (const f of PAYROLL_MONEY_FIELDS) figures[f] = toNum(r[f]);
  return {
    ...figures,
    empCode: r.empCode ?? "",
    remark: r.remark ?? "",
    additions: r.additions ?? [],
    deductions: r.deductions ?? [],
  };
}

/**
 * One contract's worker list for a month — or the whole roster when the route
 * said `overall`.
 *
 * The contract comes from the URL rather than component state so that the
 * drill-down is a real place: the back button returns to the contract list,
 * and a link to one contract's payroll can be shared. Null is "all contracts",
 * which is fine for reading but not for importing — see the Import button.
 */
function MonthDetail({
  year,
  month,
  contractId,
}: {
  year: number;
  month: number;
  contractId: number | null;
}) {
  const { toast } = useToast();
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const contracts = useQuery({
    queryKey: ["hr-payroll-contracts"],
    queryFn: listPayrollContracts,
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["hr-payroll-month", year, month, contractId],
    queryFn: () => getPayrollMonth(year, month, contractId),
  });

  const chosenContract =
    contracts.data?.contracts.find((c) => c.contractId === contractId) ?? null;
  const contractLabel = chosenContract?.label ?? null;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["hr-payroll-month", year, month] });
    queryClient.invalidateQueries({ queryKey: ["hr-payroll-months", year] });
    // The contract cards carry the same figures this page just changed.
    queryClient.invalidateQueries({
      queryKey: ["hr-payroll-month-contracts", year, month],
    });
  };

  const save = useMutation({
    mutationFn: ({ manpowerId, draft }: { manpowerId: number; draft: Draft }) =>
      savePayrollLine(year, month, manpowerId, draft),
    onSuccess: invalidate,
    onError: (err: Error) =>
      toast({ title: "Could not save", description: err.message, variant: "destructive" }),
  });

  const clear = useMutation({
    mutationFn: (manpowerId: number) => clearPayrollLine(year, month, manpowerId),
    onSuccess: () => {
      invalidate();
      toast({ title: "Row cleared" });
    },
    onError: (err: Error) =>
      toast({ title: "Could not clear", description: err.message, variant: "destructive" }),
  });

  const rows = data?.rows ?? [];
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyFilled && !r.filled) return false;
      if (!q) return true;
      return [r.name, r.position, r.ctrNumber, r.plant, r.empCode]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, search, onlyFilled]);

  const monthTotals = useMemo(() => {
    let nett = 0;
    let total = 0;
    for (const r of rows) {
      if (!r.filled) continue;
      const t = payrollTotals(r);
      nett += t.nettWages;
      total += t.totalCost;
    }
    return { nett, total };
  }, [rows]);

  const commit = (row: PayrollRow, patch: Partial<Draft>) => {
    save.mutate({ manpowerId: row.manpowerId, draft: { ...draftOf(row), ...patch } });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/admin/payroll-summary/${year}/${month}`}
            className="text-muted-foreground hover:text-foreground mb-2 inline-flex items-center gap-1.5 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {MONTH_NAMES[month - 1]} {year}{" "}
            contracts
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {contractLabel ?? "Overall"}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {MONTH_NAMES[month - 1]} {year} ·{" "}
            {rows.filter((r) => r.filled).length} of {rows.length} workers keyed in ·
            Nett RM {formatMoney(monthTotals.nett)} · Total cost RM{" "}
            {formatMoney(monthTotals.total)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            onClick={() => setImportOpen(true)}
            disabled={!canWrite || contractId === null}
          >
            <FileUp className="mr-2 h-4 w-4" /> Import from PDF
          </Button>
          {canWrite && contractId === null && (
            <p className="text-muted-foreground text-xs">
              Choose a contract first — the import matches against its workers.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {/* Switching contract is a navigation, not a filter — the list is a
            place of its own, so the picker moves you to it. */}
        <Select
          value={contractId === null ? "overall" : String(contractId)}
          onValueChange={(v) =>
            navigate(workerListHref(year, month, v === "overall" ? "overall" : Number(v)))
          }
        >
          <SelectTrigger className="h-9 w-full max-w-md">
            <SelectValue placeholder="Contract" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="overall">
              Overall — all contracts{contracts.data ? ` (${contracts.data.total})` : ""}
            </SelectItem>
            {(contracts.data?.contracts ?? []).map((c) => (
              <SelectItem key={c.contractId} value={String(c.contractId)}>
                <span className="block max-w-[32rem] truncate">
                  {c.label} ({c.headcount})
                </span>
                {c.description && (
                  <span className="text-muted-foreground block max-w-[32rem] truncate text-xs">
                    {c.description}
                  </span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full max-w-xs">
          <Search className="text-muted-foreground absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, position, CTR…"
            className="h-9 pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="only-filled" checked={onlyFilled} onCheckedChange={setOnlyFilled} />
          <Label htmlFor="only-filled" className="text-xs font-normal">
            Only keyed-in rows
          </Label>
        </div>
      </div>

      {isLoading ? (
        <div className="text-muted-foreground flex items-center gap-2 py-12 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading workers…
        </div>
      ) : error ? (
        <div className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-lg border p-4 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert className="h-4 w-4" /> Could not load this month
          </div>
          <p className="text-muted-foreground text-xs">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center text-sm">
          {contractId === null
            ? "No active manpower on any contract yet, so there is nobody to pay."
            : `No active manpower registered against ${contractLabel ?? "this contract"}.`}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead className="bg-muted/50">
              <tr>
                <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 text-left")}>
                  Worker
                </th>
                <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 text-left")}>
                  Emp Code
                </th>
                <th colSpan={EARNINGS.length} className={cn(FRAME, "px-1.5 py-1")}>
                  Earnings
                </th>
                <th colSpan={2} className={cn(FRAME, "px-1.5 py-1")}>
                  Adjustments
                </th>
                <th colSpan={EMPLOYEE.length} className={cn(FRAME, "px-1.5 py-1")}>
                  Employee deductions
                </th>
                <th colSpan={EMPLOYER.length} className={cn(FRAME, "px-1.5 py-1")}>
                  Employer contributions
                </th>
                <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>
                  Nett Wages
                </th>
                <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1 min-w-[90px]")}>
                  Total Cost
                </th>
                <th rowSpan={2} className={cn(FRAME, "px-1.5 py-1")} />
              </tr>
              <tr>
                {[...EARNINGS].map((f) => (
                  <th key={f} className={cn(FRAME, "px-1.5 py-1 min-w-[80px]")}>
                    {f === "basicSalary" ? "Basic Salary" : f === "otNormal" ? "OT Normal" : "OT Sun/PH"}
                  </th>
                ))}
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[110px]")}>Additions</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[110px]")}>Deductions</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[75px]")}>EPF</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[75px]")}>SOCSO</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>EIS</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>PCB</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[75px]")}>EPF</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[75px]")}>SOCSO</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>EIS</th>
                <th className={cn(FRAME, "px-1.5 py-1 min-w-[70px]")}>HRDF</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const t = payrollTotals(r);
                const keyed = rowHasFigures(r);
                return (
                  <tr key={r.manpowerId} className={cn(!keyed && "opacity-70")}>
                    <td className={cn(FRAME, "px-1.5 py-1 align-top")}>
                      <div className="font-medium">{r.name ?? "(unnamed)"}</div>
                      <div className="text-muted-foreground text-[10px]">
                        {r.position}
                        {r.ctrNumber ? ` · ${r.ctrNumber}` : ""}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {!r.onRoster && (
                          <Badge variant="outline" className="px-1 py-0 text-[9px]">
                            Off roster
                          </Badge>
                        )}
                        {r.importedAt && (
                          <Badge variant="secondary" className="px-1 py-0 text-[9px]">
                            From PDF
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className={cn(FRAME, "px-0.5 align-top")}>
                      <TextCell
                        value={r.empCode ?? ""}
                        disabled={!canWrite}
                        placeholder="—"
                        onCommit={(v) => commit(r, { empCode: v })}
                      />
                    </td>
                    {EARNINGS.map((f) => (
                      <td key={f} className={cn(FRAME, "px-0.5 align-top")}>
                        <NumCell
                          value={toNum(r[f])}
                          disabled={!canWrite}
                          onCommit={(n) => commit(r, { [f]: n } as Partial<Draft>)}
                        />
                      </td>
                    ))}
                    {/* Additions and deductions sit between earnings and the
                        statutory columns, matching the header spans. */}
                    <td className={cn(FRAME, "px-1 py-1 align-top")}>
                      <AdjustmentsCell
                        items={r.additions ?? []}
                        disabled={!canWrite}
                        addLabel="Add an addition"
                        onChange={(items) => commit(r, { additions: items })}
                      />
                    </td>
                    <td className={cn(FRAME, "px-1 py-1 align-top")}>
                      <AdjustmentsCell
                        items={r.deductions ?? []}
                        disabled={!canWrite}
                        addLabel="Add a deduction"
                        onChange={(items) => commit(r, { deductions: items })}
                      />
                    </td>
                    {[...EMPLOYEE, ...EMPLOYER].map((f) => (
                      <td
                        key={f}
                        className={cn(
                          FRAME,
                          "px-0.5 align-top",
                          f === "emplyrEpf" && "border-l-2",
                        )}
                      >
                        <NumCell
                          value={toNum(r[f])}
                          disabled={!canWrite}
                          onCommit={(n) => commit(r, { [f]: n } as Partial<Draft>)}
                        />
                      </td>
                    ))}
                    <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums font-medium")}>
                      {formatMoney(t.nettWages)}
                    </td>
                    <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums font-semibold")}>
                      {formatMoney(t.totalCost)}
                    </td>
                    <td className={cn(FRAME, "px-1 text-center align-top")}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        disabled={!canWrite || !r.filled}
                        title="Clear this worker's figures for the month"
                        onClick={() => clear.mutate(r.manpowerId)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        year={year}
        month={month}
        contractId={contractId}
        contractLabel={contractLabel}
        onApplied={invalidate}
      />
    </div>
  );
}

// ─── PDF import, with a review step before anything is written ──────────

type ReviewRow = PayrollImportProposal & { include: boolean };

const MATCH_LABEL: Record<PayrollImportProposal["match"], string> = {
  nric: "Matched on IC",
  exact: "Matched on name",
  partial: "Close name match",
  duplicate: "Already used by another row",
  none: "No match",
};

function ImportDialog({
  open,
  onOpenChange,
  year,
  month,
  contractId,
  contractLabel,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  year: number;
  month: number;
  /** The contract being imported into. Never null — the button gates on it. */
  contractId: number | null;
  contractLabel: string | null;
  onApplied: () => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"pick" | "reading" | "review">("pick");
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<PayrollImportResult | null>(null);
  const [review, setReview] = useState<ReviewRow[]>([]);

  useEffect(() => {
    if (!open) {
      setStage("pick");
      setProgress("");
      setResult(null);
      setReview([]);
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [open]);

  async function handleFile(file: File) {
    setStage("reading");
    try {
      setProgress("Rendering the PDF…");
      const { images, totalPages } = await pdfPagesToImages(file);
      if (images.length === 0) throw new Error("That PDF has no readable pages");
      if (totalPages > PDF_MAX_PAGES) {
        toast({
          title: `Reading the first ${PDF_MAX_PAGES} pages`,
          description: `The PDF has ${totalPages}. Upload the rest separately.`,
        });
      }

      // One request per page. Each is a vision read of a dense register and
      // takes the better part of a minute, so the whole PDF in one call sits
      // past the proxy's patience and comes back as nothing at all. Reading
      // them one at a time also means page 4 failing still keeps pages 1-3.
      const rows: PayrollOcrRow[] = [];
      const pageErrors: { page: number; error: string }[] = [];
      let documentMonth: number | null = null;
      let documentYear: number | null = null;

      for (let i = 0; i < images.length; i++) {
        setProgress(
          `Reading page ${i + 1} of ${images.length}${
            rows.length ? ` — ${rows.length} row(s) so far` : ""
          }…`,
        );
        try {
          const page = await readPayrollPage(year, month, images[i]!);
          rows.push(...page.rows);
          if (documentMonth === null) documentMonth = page.documentMonth;
          if (documentYear === null) documentYear = page.documentYear;
        } catch (err) {
          pageErrors.push({
            page: i + 1,
            error: err instanceof Error ? err.message : "Unknown error",
          });
        }
      }

      // Nothing read at all is a failure, not an empty review screen. The
      // page reasons are carried into the message: the whole point of asking
      // for them is that whoever sees this can act on it.
      if (rows.length === 0) {
        throw new Error(
          pageErrors.length
            ? `No payroll rows could be read. ${pageErrors
                .map((p) => `Page ${p.page}: ${p.error}`)
                .join(" ")}`
            : "No payroll rows were found in that document.",
        );
      }

      setProgress(`Matching ${rows.length} row(s) to the roster…`);
      const matched = await matchPayrollRows(year, month, rows, contractId);
      setResult({
        year,
        month,
        sourceName: file.name,
        pagesRead: images.length - pageErrors.length,
        pageErrors,
        documentMonth,
        documentYear,
        proposals: matched.proposals,
        candidates: matched.candidates,
      });
      setReview(
        matched.proposals.map((p) => ({
          ...p,
          // A row nobody could be matched to cannot be applied until someone
          // picks the worker, so it starts unticked rather than looking ready.
          include: p.manpowerId !== null,
        })),
      );
      setStage("review");
    } catch (err) {
      toast({
        title: "Import failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
      setStage("pick");
    }
  }

  const apply = useMutation({
    mutationFn: async () => {
      const rows = review
        .filter((r) => r.include && r.manpowerId !== null)
        .map((r) => {
          const figures = {} as Record<PayrollMoneyField, number>;
          for (const f of PAYROLL_MONEY_FIELDS) figures[f] = r[f];
          return {
            manpowerId: r.manpowerId as number,
            ...figures,
            empCode: r.empCode,
            additions: r.additions,
            deductions: r.deductions,
          };
        });
      if (rows.length === 0) throw new Error("Nothing is ticked to import");
      return applyPayrollImport(year, month, rows, result?.sourceName ?? "Uploaded PDF");
    },
    onSuccess: (res) => {
      toast({
        title: `Imported ${res.applied} ${res.applied === 1 ? "worker" : "workers"}`,
        description: res.skipped.length
          ? `${res.skipped.length} row(s) skipped — see the table.`
          : undefined,
      });
      onApplied();
      onOpenChange(false);
    },
    onError: (err: Error) =>
      toast({ title: "Could not import", description: err.message, variant: "destructive" }),
  });

  const readyCount = review.filter((r) => r.include && r.manpowerId !== null).length;
  const unmatched = review.filter((r) => r.manpowerId === null).length;
  const wrongPeriod =
    result &&
    ((result.documentMonth !== null && result.documentMonth !== month) ||
      (result.documentYear !== null && result.documentYear !== year));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-6xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            Import payroll — {MONTH_NAMES[month - 1]} {year}
            {contractLabel ? ` · ${contractLabel}` : ""}
          </DialogTitle>
          <DialogDescription>
            The PDF is read by OCR and matched to
            {contractLabel ? ` the workers on ${contractLabel}` : " the manpower roster"}.
            Nothing is saved until you confirm below.
          </DialogDescription>
        </DialogHeader>

        {stage === "pick" && (
          <div className="space-y-4 py-4">
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="border-border hover:border-primary/50 hover:bg-accent/40 flex w-full flex-col items-center gap-2 rounded-lg border border-dashed p-10 transition-colors"
            >
              <FileUp className="text-muted-foreground h-8 w-8" />
              <span className="text-sm font-medium">Choose a payroll PDF</span>
              <span className="text-muted-foreground text-xs">
                Up to {PDF_MAX_PAGES} pages. A payroll register or a set of payslips
                both work.
              </span>
            </button>
          </div>
        )}

        {stage === "reading" && (
          <div className="text-muted-foreground flex flex-col items-center gap-3 py-16 text-sm">
            <Loader2 className="h-6 w-6 animate-spin" />
            {progress}
          </div>
        )}

        {stage === "review" && result && (
          <div className="space-y-3 overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span>
                <strong>{result.proposals.length}</strong> rows read from{" "}
                {result.pagesRead} page(s)
              </span>
              <span>
                <strong>{readyCount}</strong> ready to import
              </span>
              {unmatched > 0 && (
                <span className="text-amber-600 dark:text-amber-500">
                  {unmatched} unmatched — pick a worker or leave unticked
                </span>
              )}
            </div>

            {wrongPeriod && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  The document reads as{" "}
                  {result.documentMonth ? MONTH_NAMES[result.documentMonth - 1] : "?"}{" "}
                  {result.documentYear ?? "?"}, but you are importing into{" "}
                  {MONTH_NAMES[month - 1]} {year}. Check before applying.
                </span>
              </div>
            )}

            {result.pageErrors.length > 0 && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <div className="space-y-0.5">
                  {result.pageErrors.map((p) => (
                    <div key={p.page}>
                      <strong>Page {p.page} could not be read</strong> — {p.error}
                    </div>
                  ))}
                  <div className="text-muted-foreground">
                    The rows below are from the pages that did read. Upload the
                    failed page again on its own, or key those workers in by hand.
                  </div>
                </div>
              </div>
            )}

            <div className="max-h-[45vh] overflow-auto">
              <table className="w-full border-collapse text-[11px]">
                <thead className="bg-muted/50 sticky top-0">
                  <tr>
                    <th className={cn(FRAME, "px-1.5 py-1 w-8")} />
                    <th className={cn(FRAME, "px-1.5 py-1 text-left")}>Read from PDF</th>
                    <th className={cn(FRAME, "px-1.5 py-1 text-left min-w-[220px]")}>
                      Assign to worker
                    </th>
                    <th className={cn(FRAME, "px-1.5 py-1")}>Basic</th>
                    <th className={cn(FRAME, "px-1.5 py-1")}>OT Nrm</th>
                    <th className={cn(FRAME, "px-1.5 py-1")}>OT Sun/PH</th>
                    <th className={cn(FRAME, "px-1.5 py-1")}>Nett</th>
                    <th className={cn(FRAME, "px-1.5 py-1")}>Total Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {review.map((r, i) => (
                    <tr
                      key={r.index}
                      className={cn(r.manpowerId === null && "bg-amber-500/5")}
                    >
                      <td className={cn(FRAME, "px-1.5 py-1 text-center")}>
                        <input
                          type="checkbox"
                          checked={r.include}
                          disabled={r.manpowerId === null}
                          onChange={(e) =>
                            setReview((prev) =>
                              prev.map((p, j) =>
                                j === i ? { ...p, include: e.target.checked } : p,
                              ),
                            )
                          }
                        />
                      </td>
                      <td className={cn(FRAME, "px-1.5 py-1")}>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-muted-foreground text-[10px]">
                          {[r.empCode, r.nric].filter(Boolean).join(" · ") || "—"}
                        </div>
                        <div className="mt-0.5 flex gap-1">
                          <Badge
                            variant={r.confidence === "high" ? "secondary" : "outline"}
                            className="px-1 py-0 text-[9px]"
                          >
                            {r.confidence} confidence
                          </Badge>
                          <Badge variant="outline" className="px-1 py-0 text-[9px]">
                            {MATCH_LABEL[r.match]}
                          </Badge>
                        </div>
                      </td>
                      <td className={cn(FRAME, "px-1 py-1")}>
                        <select
                          value={r.manpowerId === null ? "" : String(r.manpowerId)}
                          onChange={(e) => {
                            const v = e.target.value === "" ? null : Number(e.target.value);
                            setReview((prev) =>
                              prev.map((p, j) =>
                                j === i
                                  ? { ...p, manpowerId: v, include: v !== null }
                                  : p,
                              ),
                            );
                          }}
                          className="border-input bg-background w-full rounded-sm border px-1 py-1 text-[11px]"
                        >
                          <option value="">— not imported —</option>
                          {result.candidates.map((c) => (
                            <option key={c.manpowerId} value={c.manpowerId}>
                              {c.name ?? "(unnamed)"}
                              {c.ctrNumber ? ` · ${c.ctrNumber}` : ""} · {c.position}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums")}>
                        {formatMoney(r.basicSalary)}
                      </td>
                      <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums")}>
                        {formatMoney(r.otNormal)}
                      </td>
                      <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums")}>
                        {formatMoney(r.otSunPh)}
                      </td>
                      <td className={cn(FRAME, "px-1 py-1 text-right tabular-nums")}>
                        {formatMoney(r.nettWages)}
                      </td>
                      <td className={cn(FRAME, "px-1 py-1 text-right font-semibold tabular-nums")}>
                        {formatMoney(r.totalCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-muted-foreground text-[11px]">
              Importing overwrites whatever is already keyed in for these workers in{" "}
              {MONTH_NAMES[month - 1]} {year}. Everything stays editable afterwards.
            </p>
          </div>
        )}

        <DialogFooter>
          {stage === "review" && (
            <>
              <Button variant="outline" onClick={() => setStage("pick")}>
                Choose a different PDF
              </Button>
              <Button onClick={() => apply.mutate()} disabled={apply.isPending || readyCount === 0}>
                {apply.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Import {readyCount} {readyCount === 1 ? "worker" : "workers"}
              </Button>
            </>
          )}
          {stage !== "review" && (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Payroll Summary — one component for all three screens, told apart by how
 * much the route carried, the same way the offer-letter register serves its
 * front page and each letter type:
 *
 *   /admin/payroll-summary                        the year's months
 *   /admin/payroll-summary/:year/:month           that month's contracts
 *   /admin/payroll-summary/:year/:month/:contract one contract's workers,
 *                                                 or every worker on `overall`
 *
 * A period that is not a real month falls back to the month cards, and a
 * contract segment that is neither `overall` nor a contract id falls back to
 * the contract list, so a hand-edited URL lands somewhere sensible instead of
 * on an empty table.
 */
export default function HrPayrollSummary() {
  const params = useParams<{ year?: string; month?: string; contract?: string }>();
  const year = Number(params.year);
  const month = Number(params.month);
  const validPeriod =
    Number.isInteger(year) && year >= 2000 && Number.isInteger(month) && month >= 1 && month <= 12;

  const raw = params.contract;
  const contractId = Number(raw);
  const scope: number | "overall" | null =
    raw === undefined
      ? null
      : raw === "overall"
        ? "overall"
        : Number.isInteger(contractId) && contractId > 0
          ? contractId
          : null;

  return (
    <div className="container mx-auto p-6">
      {!validPeriod ? (
        <MonthCards />
      ) : scope === null ? (
        <ContractCards year={year} month={month} />
      ) : (
        <MonthDetail
          year={year}
          month={month}
          contractId={scope === "overall" ? null : scope}
        />
      )}
    </div>
  );
}
