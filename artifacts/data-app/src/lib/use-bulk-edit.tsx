import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

/**
 * Whole-table edit mode for the Contract Management registers that super
 * admins maintain (Schedule of Rate, Active Manpower).
 *
 * "Edit" turns every row into inputs at once; nothing is written until
 * "Save" — which first lists every change for review, with a way back to
 * editing — and then "Confirm Save", which PATCHes only the rows that
 * actually changed and leaves edit mode. Cancel (or navigating away) throws the drafts away — there is
 * no autosave by design, so a half-finished edit never reaches the rates
 * that quotations, MCS claims and the manpower costing read.
 *
 * Drafts are keyed by row id and held as strings, the same shape the tables'
 * existing `formInput` helper binds to, so each table keeps its own inputs
 * and only swaps where their value comes from.
 */
export type BulkChange = {
  id: number;
  row: string;
  fields: { label: string; from: string; to: string }[];
};

export function useBulkEdit<Row extends { id: number }>({
  rows,
  toForm,
  save,
  rowLabel,
  fieldLabels = {},
}: {
  rows: Row[];
  toForm: (row: Row) => Record<string, string>;
  /** Persist one changed row. Throw to report it as failed. */
  save: (id: number, form: Record<string, string>) => Promise<unknown>;
  /** How a row is named in the review of changes before saving. */
  rowLabel: (row: Row) => string;
  /** Human names for the form keys; a key without one is shown as-is. */
  fieldLabels?: Record<string, string>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, Record<string, string>>>(
    {},
  );
  const [originals, setOriginals] = useState<
    Record<number, Record<string, string>>
  >({});

  const dirtyIds = useMemo(
    () =>
      Object.keys(drafts)
        .map(Number)
        .filter(
          (id) =>
            JSON.stringify(drafts[id]) !== JSON.stringify(originals[id]),
        ),
    [drafts, originals],
  );

  // What the review dialog lists: per changed row, each field that differs.
  const changes = useMemo<BulkChange[]>(() => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    return dirtyIds.map((id) => {
      const before = originals[id] ?? {};
      const after = drafts[id] ?? {};
      const row = byId.get(id);
      return {
        id,
        row: (row && rowLabel(row)) || `Row ${id}`,
        fields: Object.keys(after)
          .filter((k) => (after[k] ?? "") !== (before[k] ?? ""))
          .map((k) => ({
            label: fieldLabels[k] ?? k,
            from: before[k] ?? "",
            to: after[k] ?? "",
          })),
      };
    });
    // rowLabel/fieldLabels are plain lookups supplied inline by each table.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirtyIds, drafts, originals, rows]);

  const start = useCallback(() => {
    const snap: Record<number, Record<string, string>> = {};
    for (const r of rows) snap[r.id] = toForm(r);
    setOriginals(snap);
    setDrafts(snap);
    setEditing(true);
  }, [rows, toForm]);

  const reset = () => {
    setEditing(false);
    setDrafts({});
    setOriginals({});
  };

  const cancel = () => {
    if (
      dirtyIds.length > 0 &&
      !confirm(
        `Discard unsaved changes to ${dirtyIds.length} row${dirtyIds.length === 1 ? "" : "s"}?`,
      )
    )
      return;
    reset();
  };

  /** The draft for one row; a row that appeared after Edit starts from itself. */
  const formFor = (row: Row) => drafts[row.id] ?? toForm(row);

  /** A `setForm`-shaped setter for one row, for the tables' `formInput`. */
  const setterFor =
    (row: Row): React.Dispatch<React.SetStateAction<Record<string, string>>> =>
    (update) =>
      setDrafts((prev) => {
        const current = prev[row.id] ?? toForm(row);
        const next = typeof update === "function" ? update(current) : update;
        return { ...prev, [row.id]: next };
      });

  /**
   * Save every changed row, one at a time. Rows that fail stay in edit mode
   * with their drafts intact so nothing typed is lost; rows that succeed are
   * marked clean so a retry does not send them twice.
   */
  const saveAll = async (): Promise<{ saved: number; failed: string[] }> => {
    setSaving(true);
    const failed: string[] = [];
    let saved = 0;
    try {
      for (const id of dirtyIds) {
        try {
          await save(id, drafts[id]!);
          saved++;
          setOriginals((prev) => ({ ...prev, [id]: drafts[id]! }));
        } catch (err) {
          failed.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (failed.length === 0) reset();
    } finally {
      setSaving(false);
    }
    return { saved, failed };
  };

  // Leaving the page mid-edit loses the drafts, which is the rule — but the
  // browser should at least ask first.
  useEffect(() => {
    if (!editing || dirtyIds.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editing, dirtyIds.length]);

  return {
    editing,
    saving,
    dirtyCount: dirtyIds.length,
    changes,
    start,
    cancel,
    saveAll,
    formFor,
    setterFor,
  };
}

export type BulkEdit = ReturnType<typeof useBulkEdit<any>>;

/**
 * The Edit button, or Save / Cancel while editing. Save opens a review of
 * every change; only "Confirm Save" in there writes anything, and "Back to
 * Edit" returns to the table with the drafts intact. `onSaved` runs after
 * any row was written, to refetch the table.
 */
export function BulkEditControls({
  bulk,
  onSaved,
  disabled,
}: {
  bulk: BulkEdit;
  onSaved: () => void;
  disabled?: boolean;
}) {
  const { toast } = useToast();
  const [reviewOpen, setReviewOpen] = useState(false);

  const onSave = () => {
    // Nothing to review — Save just leaves edit mode.
    if (bulk.dirtyCount === 0) {
      bulk.cancel();
      toast({ title: "No changes to save" });
      return;
    }
    setReviewOpen(true);
  };

  const onConfirm = async () => {
    const { saved, failed } = await bulk.saveAll();
    setReviewOpen(false);
    if (saved > 0) onSaved();
    if (failed.length > 0)
      toast({
        title: `${failed.length} row${failed.length === 1 ? "" : "s"} not saved`,
        description: `${failed[0]}${saved > 0 ? ` — ${saved} other change${saved === 1 ? " was" : "s were"} saved.` : ""} Still in edit mode.`,
        variant: "destructive",
      });
    else
      toast({ title: `${saved} row${saved === 1 ? "" : "s"} saved` });
  };

  if (!bulk.editing)
    return (
      <Button
        size="sm"
        variant="outline"
        className="gap-1.5 h-7 text-xs"
        onClick={bulk.start}
        disabled={disabled}
      >
        <Pencil className="w-3.5 h-3.5" /> Edit
      </Button>
    );
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="gap-1.5 h-7 text-xs"
        onClick={bulk.cancel}
        disabled={bulk.saving}
      >
        <X className="w-3.5 h-3.5" /> Cancel
      </Button>
      <Button
        size="sm"
        className="gap-1.5 h-7 text-xs"
        onClick={onSave}
        disabled={bulk.saving}
      >
        <Check className="w-3.5 h-3.5" />
        Save{bulk.dirtyCount > 0 ? ` (${bulk.dirtyCount})` : ""}
      </Button>

      <Dialog
        open={reviewOpen}
        onOpenChange={(open) => {
          if (!bulk.saving) setReviewOpen(open);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review changes</DialogTitle>
            <DialogDescription>
              {bulk.changes.length} row
              {bulk.changes.length === 1 ? "" : "s"} changed. Nothing is saved
              until you confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] overflow-y-auto rounded-md border border-border">
            <table className="w-full text-xs border-collapse [&_td]:border [&_td]:border-border/60 [&_th]:border [&_th]:border-border/60">
              <thead className="bg-muted sticky top-0">
                <tr>
                  <th className="text-left px-2 py-1.5 font-semibold text-muted-foreground">
                    Row
                  </th>
                  <th className="text-left px-2 py-1.5 font-semibold text-muted-foreground">
                    Field
                  </th>
                  <th className="text-left px-2 py-1.5 font-semibold text-muted-foreground">
                    Before
                  </th>
                  <th className="w-5"></th>
                  <th className="text-left px-2 py-1.5 font-semibold text-muted-foreground">
                    After
                  </th>
                </tr>
              </thead>
              <tbody>
                {bulk.changes.flatMap((c) =>
                  c.fields.map((f, i) => (
                    <tr key={`${c.id}-${f.label}`}>
                      {i === 0 && (
                        <td
                          rowSpan={c.fields.length}
                          className="px-2 py-1.5 align-top font-medium"
                        >
                          {c.row}
                        </td>
                      )}
                      <td className="px-2 py-1.5">{f.label}</td>
                      <td className="px-2 py-1.5 text-muted-foreground line-through decoration-muted-foreground/50">
                        {f.from || "—"}
                      </td>
                      <td className="text-center text-muted-foreground">
                        <ArrowRight className="w-3 h-3 inline" />
                      </td>
                      <td className="px-2 py-1.5 font-medium bg-yellow-50 dark:bg-yellow-400/15">
                        {f.to || "—"}
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setReviewOpen(false)}
              disabled={bulk.saving}
              className="gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Edit
            </Button>
            <Button
              onClick={onConfirm}
              disabled={bulk.saving}
              className="gap-1.5"
            >
              {bulk.saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              Confirm Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
