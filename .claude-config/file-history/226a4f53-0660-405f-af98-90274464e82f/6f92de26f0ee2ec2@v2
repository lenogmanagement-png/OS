import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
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
  createClaim,
  CLAIM_CATEGORIES,
  type ClaimCategory,
} from "@/lib/manpower-timesheet-api";

type DraftLine = {
  expenseDate: string;
  category: ClaimCategory;
  description: string;
  amount: string;
};

function emptyLine(): DraftLine {
  return { expenseDate: "", category: "Other", description: "", amount: "" };
}

// Mirrors the server's line validation so a typo is caught before a round
// trip. The server still re-checks — this is convenience, not the guard.
const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;

function lineIsComplete(l: DraftLine): boolean {
  return (
    !!l.expenseDate &&
    !!l.description.trim() &&
    AMOUNT_RE.test(l.amount.trim()) &&
    Number(l.amount) > 0
  );
}

export function ClaimSubmissionDialog() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const [companyName, setCompanyName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);

  function resetForm() {
    setCompanyName("");
    setPurpose("");
    setLines([emptyLine()]);
  }

  const updateLine = (idx: number, patch: Partial<DraftLine>) =>
    setLines((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)),
    );

  // Totalled in cents so the running figure matches what the server computes
  // and prints — adding floats gives 486.50000000000006 often enough to show.
  const total = lines.reduce(
    (sum, l) =>
      AMOUNT_RE.test(l.amount.trim())
        ? sum + Math.round(Number(l.amount) * 100)
        : sum,
    0,
  );

  const completeLines = lines.filter(lineIsComplete);
  const canSubmit = !!purpose.trim() && completeLines.length > 0;

  const createMutation = useMutation({
    mutationFn: () =>
      createClaim({
        companyName: companyName || null,
        purpose,
        // Blank rows are dropped rather than rejected: leaving an unused row
        // at the bottom of a form is normal, not an error worth blocking on.
        lines: completeLines.map((l) => ({
          expenseDate: l.expenseDate,
          category: l.category,
          description: l.description.trim(),
          amount: Number(l.amount).toFixed(2),
        })),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["claims"] });
      setOpen(false);
      resetForm();
      toast({
        title: "Claim submitted",
        description: "Open it to attach your receipts.",
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to submit",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-1.5">
          <Plus className="w-3.5 h-3.5" /> New Claim
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Expense Claim Submission</DialogTitle>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Company Name</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Client the expenses are for"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Claim For</Label>
              <Textarea
                rows={1}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="e.g. August 2026 Kerteh shutdown"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Expenses</Label>
              <span className="text-xs text-muted-foreground">
                One row per receipt
              </span>
            </div>

            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-start border rounded-md p-2"
                >
                  <div className="col-span-12 sm:col-span-3">
                    <Input
                      type="date"
                      aria-label="Expense date"
                      value={line.expenseDate}
                      onChange={(e) =>
                        updateLine(idx, { expenseDate: e.target.value })
                      }
                      className="text-xs"
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-3">
                    <Select
                      value={line.category}
                      onValueChange={(v) =>
                        updateLine(idx, { category: v as ClaimCategory })
                      }
                    >
                      <SelectTrigger className="text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CLAIM_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-12 sm:col-span-4">
                    <Input
                      aria-label="Description"
                      value={line.description}
                      onChange={(e) =>
                        updateLine(idx, { description: e.target.value })
                      }
                      placeholder="Description"
                      className="text-xs"
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-1">
                    <Input
                      aria-label="Amount"
                      inputMode="decimal"
                      value={line.amount}
                      onChange={(e) =>
                        updateLine(idx, { amount: e.target.value })
                      }
                      placeholder="0.00"
                      className="text-xs text-right"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        title="Remove this row"
                        onClick={() =>
                          setLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-muted-foreground hover:text-destructive transition-colors p-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1.5"
                onClick={() => setLines((prev) => [...prev, emptyLine()])}
              >
                <Plus className="w-3.5 h-3.5" /> Add Expense
              </Button>
              <p className="text-sm font-semibold">
                Total: RM{" "}
                {(total / 100).toLocaleString("en-MY", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Submit first, then open the claim to attach receipts and supporting
            documents.
          </p>
        </div>

        <DialogFooter>
          <Button
            disabled={!canSubmit || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            Submit Claim
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
