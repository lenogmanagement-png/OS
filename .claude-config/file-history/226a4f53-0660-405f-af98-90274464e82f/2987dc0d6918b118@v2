import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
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
import { useToast } from "@/hooks/use-toast";
import {
  requestClaimCancellation,
  type ClaimSubmission,
} from "@/lib/manpower-timesheet-api";

export function CancelClaimDialog({ claim }: { claim: ClaimSubmission }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [remark, setRemark] = useState("");

  const mutation = useMutation({
    mutationFn: () => requestClaimCancellation(claim.id, remark),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["claims"] });
      setOpen(false);
      setRemark("");
      toast({ title: "Cancellation requested — waiting for HR to approve" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to request cancellation",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          onClick={(e) => e.stopPropagation()}
        >
          Request Cancellation
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Request Cancellation</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-sm text-muted-foreground">
            Claim #{claim.id} — {claim.purpose}, RM{" "}
            {Number(claim.totalAmount).toLocaleString("en-MY", {
              minimumFractionDigits: 2,
            })}
            .
          </p>
          {claim.verifiedByName && (
            <p className="text-xs text-amber-700">
              This claim has already been signed by {claim.verifiedByName}.
            </p>
          )}
          <div className="space-y-1.5">
            <Label>Reason for cancellation</Label>
            <Textarea
              rows={3}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="Why are you cancelling this claim?"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={!remark.trim() || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Submit Request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
