import { useState, useMemo, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { ChildRecord, ColumnDef } from "@/components/srf-list";

/**
 * Fields where one shared value across many SRFs is almost always a
 * mistake — they identify a single record rather than describe it. They
 * stay selectable (one PO or one invoice genuinely can cover several
 * SRFs, and that is the whole reason someone reaches for a bulk update),
 * but picking one puts a warning in front of the Apply button.
 */
const IDENTITY_FIELDS = new Set(["quotationNo", "poNo", "invoiceNo", "description"]);

/**
 * One value for every row, or a value worked out per row. A per-row value
 * returns `undefined` when that row has nothing to take it from.
 */
export type BulkValue =
  | string
  | number
  | null
  | ((row: ChildRecord) => string | number | null | undefined);

export type BulkResult = {
  ok: number;
  failures: { ref: string; error: string }[];
  /** Rows dropped because they are cancelled or open by someone else. */
  skippedLocked: number;
};

export default function SrfBulkUpdateDialog({
  open,
  onOpenChange,
  sorType,
  columns,
  selectedRows,
  lockedIds,
  progress,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The parent contract's SoR — gates Fixed-SoR-only options. */
  sorType?: string | null;
  /** Editable columns only — the parent filters `readonly` out. */
  columns: ColumnDef[];
  selectedRows: ChildRecord[];
  lockedIds: Set<number>;
  progress: { done: number; total: number } | null;
  onApply: (
    field: keyof ChildRecord,
    value: BulkValue,
  ) => Promise<BulkResult>;
}) {
  const [fieldKey, setFieldKey] = useState<string>("");
  const [raw, setRaw] = useState("");
  const [clearValue, setClearValue] = useState(false);
  // Fixed SoR only: set each SRF's closure amendment to its Invoice Date
  // instead of one typed date.
  const [followInvoice, setFollowInvoice] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);

  const col = useMemo(
    () => columns.find((c) => String(c.key) === fieldKey),
    [columns, fieldKey],
  );

  // Every reopen starts clean — a value left over from the last run is the
  // one thing you never want pre-filled on a destructive-ish bulk action.
  useEffect(() => {
    if (!open) return;
    setFieldKey("");
    setRaw("");
    setClearValue(false);
    setFollowInvoice(false);
    setResult(null);
  }, [open]);

  // Switching column throws the old value away: a date string in a number
  // column (or vice versa) would otherwise sail straight through.
  useEffect(() => {
    setRaw("");
    setClearValue(false);
    setFollowInvoice(false);
  }, [fieldKey]);

  const canFollowInvoice =
    sorType === "Fixed SoR" && (fieldKey === "srfClosureDate" || fieldKey === "returnCloseDate");
  const followingInvoice = canFollowInvoice && followInvoice;
  // The list shows an invoice date only once the invoice is approved, so
  // that is the date followed; rows without one are reported, not blanked.
  const noInvoiceDateCount = followingInvoice
    ? selectedRows.filter(
        (r) => !r.cancelled && !lockedIds.has(r.id) && !r.invoiceDate,
      ).length
    : 0;

  const lockedCount = selectedRows.filter(
    (r) => r.cancelled || lockedIds.has(r.id),
  ).length;
  const targetCount = selectedRows.length - lockedCount;
  const cancelledCount = selectedRows.filter((r) => r.cancelled).length;
  const openElsewhereCount = selectedRows.filter(
    (r) => !r.cancelled && lockedIds.has(r.id),
  ).length;
  const busy = progress != null;

  // Mirrors EditableCellContent's commitText — percentages are typed as
  // whole numbers and stored as decimals, blanks become null.
  const toPayload = (): { value: BulkValue } | { error: string } => {
    if (!col) return { error: "Pick a column first." };
    if (followingInvoice)
      return { value: (r) => (r.invoiceDate ? r.invoiceDate : undefined) };
    if (clearValue) return { value: null };
    const text = raw.trim();
    if (text === "")
      return {
        error: "Enter a value, or tick “Clear the column” to empty it.",
      };
    if (col.type === "number") {
      const n = Number(text);
      if (!Number.isFinite(n)) return { error: "That isn't a number." };
      return { value: col.isPct ? n / 100 : n };
    }
    return { value: text };
  };

  const payload = col ? toPayload() : null;
  const problem = payload && "error" in payload ? payload.error : null;
  const canApply =
    !!col && !busy && targetCount > 0 && payload != null && "value" in payload;

  async function apply() {
    if (!col || !payload || !("value" in payload)) return;
    const res = await onApply(col.key, payload.value);
    setResult(res);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk update SRFs</DialogTitle>
          <DialogDescription>
            Sets one column to the same value on every selected SRF. Each
            record is saved individually, so the usual rules — record locks,
            submitted-quotation locks, the activity log — all still apply.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>
                {result.ok} SRF{result.ok === 1 ? "" : "s"} updated
              </span>
            </div>
            {result.skippedLocked > 0 && (
              <div className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  {result.skippedLocked} skipped — cancelled or open by someone
                  else. They are still selected. Restore cancelled SRFs before
                  editing them, or retry once the record is free.
                </span>
              </div>
            )}
            {result.failures.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                  <XCircle className="w-4 h-4" />
                  <span>{result.failures.length} failed</span>
                </div>
                <div className="max-h-40 overflow-y-auto rounded-md border border-border divide-y divide-border text-xs">
                  {result.failures.map((f, i) => (
                    <div key={i} className="px-2 py-1.5">
                      <span className="font-medium">{f.ref}</span>
                      <span className="text-muted-foreground"> — {f.error}</span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Failed rows stay selected and their values are kept in the
                  save banner above the table, so you can retry them there.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Column to update</Label>
              <Select value={fieldKey} onValueChange={setFieldKey}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Pick a column…" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {columns.map((c) => (
                    <SelectItem key={String(c.key)} value={String(c.key)}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {col && (
              <div className="space-y-1.5">
                <Label className="text-xs">
                  New value
                  {col.isCurrency ? " (RM)" : col.isPct ? " (%)" : ""}
                </Label>
                {col.type === "select" ? (
                  <Select
                    value={clearValue ? "" : raw}
                    onValueChange={setRaw}
                    disabled={clearValue}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Pick a value…" />
                    </SelectTrigger>
                    <SelectContent>
                      {(col.options ?? []).map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    type={
                      col.type === "date"
                        ? "date"
                        : col.type === "number"
                          ? "number"
                          : "text"
                    }
                    value={followingInvoice ? "" : raw}
                    disabled={clearValue || followingInvoice}
                    onChange={(e) => setRaw(e.target.value)}
                    className="h-9"
                  />
                )}
                {fieldKey === "srfClosureDate" && (
                  <p className="text-xs text-muted-foreground">
                    Existing closure dates are permanent. Changes to filled dates go to Return Close Date; clearing keeps the original date.
                  </p>
                )}
                {canFollowInvoice && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground pt-1 cursor-pointer">
                    <Checkbox
                      checked={followInvoice}
                      onCheckedChange={(v) => {
                        setFollowInvoice(v === true);
                        if (v === true) setClearValue(false);
                      }}
                    />
                    Follow each SRF's Invoice Date
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs text-muted-foreground pt-1 cursor-pointer">
                  <Checkbox
                    checked={clearValue}
                    onCheckedChange={(v) => {
                      setClearValue(v === true);
                      if (v === true) setFollowInvoice(false);
                    }}
                  />
                  Clear the column (set it empty on every selected SRF)
                </label>
              </div>
            )}

            {col && IDENTITY_FIELDS.has(String(col.key)) && !clearValue && (
              <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-400/10 border border-amber-200 dark:border-amber-400/30 rounded-md px-2 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  “{col.label}” normally identifies a single SRF. Only do this
                  if the same {col.label.toLowerCase()} really does cover all{" "}
                  {targetCount} of them.
                </span>
              </div>
            )}

            <div className="text-xs text-muted-foreground border-t border-border pt-3">
              {targetCount} SRF{targetCount === 1 ? "" : "s"} will be updated
              {cancelledCount > 0 && (
                <span> — {cancelledCount} cancelled and will be skipped</span>
              )}
              {noInvoiceDateCount > 0 && (
                <span className="text-amber-700 dark:text-amber-300">
                  {" "}
                  — {noInvoiceDateCount} ha{noInvoiceDateCount === 1 ? "s" : "ve"}{" "}
                  no approved invoice date and will be skipped
                </span>
              )}
              {openElsewhereCount > 0 && (
                <span className="text-amber-700 dark:text-amber-300">
                  {" "}
                  — {openElsewhereCount} of the {selectedRows.length} selected{" "}
                  {openElsewhereCount === 1 ? "is" : "are"} open by someone else
                  and will be skipped
                </span>
              )}
              .
            </div>

            {problem && (
              <p
                className={
                  raw.trim() === ""
                    ? "text-xs text-muted-foreground"
                    : "text-xs text-red-600 dark:text-red-400"
                }
              >
                {problem}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button onClick={apply} disabled={!canApply}>
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Updating {progress!.done} / {progress!.total}…
                  </>
                ) : (
                  `Update ${targetCount} SRF${targetCount === 1 ? "" : "s"}`
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
