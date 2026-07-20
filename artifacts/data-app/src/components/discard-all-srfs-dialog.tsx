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

export function DiscardAllSrfsDialog({
  contractId,
  ctrNumber,
  srfCount,
  open,
  onOpenChange,
  onDiscarded,
}: {
  contractId: number;
  ctrNumber?: string | null;
  srfCount: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDiscarded: () => void;
}) {
  const { toast } = useToast();
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const expected = ctrNumber || "DELETE";
  const canConfirm = confirmText.trim() === expected && !deleting;

  async function handleDiscard() {
    setDeleting(true);
    try {
      const res = await fetch(`/api/contracts/${contractId}/children`, {
        method: "DELETE",
      });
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
      toast({ title: `${body.deleted ?? 0} SRF record(s) discarded` });
      onOpenChange(false);
      setConfirmText("");
      onDiscarded();
    } catch (err) {
      toast({
        title: "Failed to discard SRFs",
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
            <AlertTriangle className="w-5 h-5" /> Discard All SRF Records
          </DialogTitle>
          <DialogDescription>
            This permanently deletes{" "}
            <span className="font-semibold text-foreground">
              all {srfCount} SRF record{srfCount === 1 ? "" : "s"}
            </span>{" "}
            under this contract, along with their attachments. This cannot be
            undone. The contract itself is not deleted.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="confirm-discard">
            Type <span className="font-mono font-semibold">{expected}</span> to
            confirm
          </Label>
          <Input
            id="confirm-discard"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={expected}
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
              : `Discard ${srfCount} SRF${srfCount === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
