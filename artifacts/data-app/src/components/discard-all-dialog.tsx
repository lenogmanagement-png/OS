import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export function DiscardAllDialog({
  endpoint,
  itemLabel,
  count,
  confirmWord,
  open,
  onOpenChange,
  onDiscarded,
}: {
  endpoint: string; // e.g. `/api/contracts/${id}/manpower`
  itemLabel: string; // e.g. "manpower record" / "Schedule of Rate entry"
  count: number;
  confirmWord: string; // what the user must type — e.g. the CTR number, or "DELETE"
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDiscarded: () => void;
}) {
  const { toast } = useToast();
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const canConfirm = confirmText.trim() === confirmWord && !deleting;

  async function handleDiscard() {
    setDeleting(true);
    try {
      const res = await fetch(endpoint, { method: "DELETE" });
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = await res.json();
          if (body?.error) message = body.error;
        } catch {
          // not JSON — keep generic message
        }
        throw new Error(message);
      }
      const body = await res.json();
      toast({
        title: `${body.deleted ?? 0} ${itemLabel}${(body.deleted ?? 0) === 1 ? "" : "s"} discarded`,
      });
      onOpenChange(false);
      setConfirmText("");
      onDiscarded();
    } catch (err) {
      toast({
        title: `Failed to discard ${itemLabel}s`,
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setConfirmText("");
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-5 h-5" /> Discard All {itemLabel}s
          </DialogTitle>
          <DialogDescription>
            This permanently deletes{" "}
            <span className="font-semibold text-foreground">
              all {count} {itemLabel}
              {count === 1 ? "" : "s"}
            </span>{" "}
            under this contract. This cannot be undone. The contract itself is
            not deleted.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="confirm-discard-generic">
            Type <span className="font-mono font-semibold">{confirmWord}</span>{" "}
            to confirm
          </Label>
          <Input
            id="confirm-discard-generic"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={confirmWord}
            autoComplete="off"
          />
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleDiscard}
            disabled={!canConfirm}
            className="gap-2"
          >
            {deleting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Trash2 className="w-4 h-4" />
            )}
            {deleting
              ? "Discarding…"
              : `Discard ${count} ${itemLabel}${count === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
