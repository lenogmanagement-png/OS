import { useEffect, useState } from "react";
import { Hash, Trash2, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { QuotationPreviewDialog } from "@/components/quotation-preview-dialog";

type RunningNumberRow = {
  id: number;
  runningNumber: number;
  yearMonth: string;
  srfReference: string;
  quotationNo: string;
  createdAt: string;
};

export default function QuotationRunningNumbers() {
  const { toast } = useToast();
  const [rows, setRows] = useState<RunningNumberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [srfReference, setSrfReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewSrf, setPreviewSrf] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/quotation-running-numbers");
      const data = await res.json();
      setRows(Array.isArray(data) ? data : []);
    } catch {
      toast({ title: "Failed to load registry", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleGenerate() {
    if (!srfReference.trim()) {
      toast({ title: "SRF Number is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/quotation-running-numbers/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ srfReference: srfReference.trim() }),
      });
      if (!res.ok) throw new Error("Failed to generate");
      const row = await res.json();
      toast({ title: `Generated ${row.quotationNo}` });
      setSrfReference("");
      setAdding(false);
      load();
    } catch {
      toast({ title: "Failed to generate", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm("Remove this entry from the registry?")) return;
    try {
      await fetch(`/api/quotation-running-numbers/${id}`, { method: "DELETE" });
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast({ title: "Entry removed" });
    } catch {
      toast({ title: "Failed to remove", variant: "destructive" });
    }
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Hash className="w-5 h-5 text-primary" />
            Quotation Running Number
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Company-wide log of every quotation number issued — this is what
            Stage 2 uses to automatically assign the next number. Format:{" "}
            <span className="font-mono">QT-MP-YYMM_NNN</span>, running number
            resets to 001 at the start of each month.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={load}
            className="gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
          {!adding && (
            <Button
              size="sm"
              onClick={() => setAdding(true)}
              className="gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Generate Next Number
            </Button>
          )}
        </div>
      </div>

      {adding && (
        <div className="bg-amber-50/50 border border-amber-200 rounded-lg p-3 flex items-end gap-2">
          <div className="flex-1">
            <label className="text-xs text-muted-foreground mb-1 block">
              SRF Number
            </label>
            <Input
              value={srfReference}
              onChange={(e) => setSrfReference(e.target.value)}
              placeholder="e.g. P1 02525"
              className="h-9 text-sm"
              autoFocus
            />
          </div>
          <Button size="sm" onClick={handleGenerate} disabled={saving}>
            {saving ? "Generating…" : "Generate"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setAdding(false);
              setSrfReference("");
            }}
          >
            Cancel
          </Button>
        </div>
      )}

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No quotation numbers generated yet.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                  Quotation No
                </th>
                <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                  SRF Number
                </th>
                <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                  Running No
                </th>
                <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                  Generated
                </th>
                <th className="px-2 py-2 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-t border-border hover:bg-muted/30"
                >
                  <td
                    className="px-4 py-2 font-mono font-medium text-primary cursor-pointer hover:underline"
                    onClick={() => setPreviewSrf(r.srfReference)}
                    title="Preview this quotation"
                  >
                    {r.quotationNo}
                  </td>
                  <td className="px-4 py-2">{r.srfReference}</td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {r.runningNumber}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {new Date(r.createdAt).toLocaleDateString("en-MY", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </td>
                  <td className="px-2 py-2">
                    <button
                      onClick={() => handleDelete(r.id)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                      title="Remove entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <QuotationPreviewDialog
        srfReference={previewSrf}
        open={!!previewSrf}
        onOpenChange={(open) => {
          if (!open) setPreviewSrf(null);
        }}
      />
    </div>
  );
}
