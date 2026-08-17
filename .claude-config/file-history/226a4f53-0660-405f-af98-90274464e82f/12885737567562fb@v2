import { useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload, FileText, Trash2, Loader2, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  listClaimAttachments,
  uploadClaimAttachments,
  deleteClaimAttachment,
  claimAttachmentFileUrl,
  type ClaimSubmission,
} from "@/lib/manpower-timesheet-api";

function fileSizeLabel(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function money(value: string | number): string {
  return Number(value).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancellation_requested: "Cancellation Pending",
};

export function ClaimDetailDialog({
  claim,
  open,
  onOpenChange,
}: {
  claim: ClaimSubmission;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: attachments, isLoading } = useQuery({
    queryKey: ["claim-attachments", claim.id],
    queryFn: () => listClaimAttachments(claim.id),
    enabled: open,
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadClaimAttachments(claim.id, files),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["claim-attachments", claim.id],
      });
      toast({ title: "Uploaded" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteClaimAttachment,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["claim-attachments", claim.id],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const signed = !!claim.verifiedByUserId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Claim #{claim.id} — RM {money(claim.totalAmount)}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Date Applied</p>
              <p className="font-medium">
                {new Date(claim.dateApplied + "T00:00:00").toLocaleDateString(
                  "en-MY",
                  { day: "2-digit", month: "short", year: "numeric" },
                )}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Status</p>
              <p
                className={
                  claim.status === "cancellation_requested"
                    ? "font-medium text-amber-700"
                    : "font-medium"
                }
              >
                {STATUS_LABELS[claim.status] ?? claim.status}
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs text-muted-foreground">Claim For</p>
            <p>{claim.purpose}</p>
          </div>

          {signed && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-emerald-800">
              <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs">
                Verified and signed by {claim.verifiedByName}
                {claim.verifiedByPosition ? `, ${claim.verifiedByPosition}` : ""}
                {claim.verifiedSignedAt
                  ? ` on ${new Date(claim.verifiedSignedAt).toLocaleDateString("en-GB")}`
                  : ""}
                .
              </p>
            </div>
          )}

          <div className="border rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-2 py-1.5">Date</th>
                  <th className="text-left px-2 py-1.5">Category</th>
                  <th className="text-left px-2 py-1.5">Description</th>
                  <th className="text-right px-2 py-1.5">RM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {claim.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {new Date(l.expenseDate + "T00:00:00").toLocaleDateString(
                        "en-MY",
                        { day: "2-digit", month: "short" },
                      )}
                    </td>
                    <td className="px-2 py-1.5">{l.category}</td>
                    <td className="px-2 py-1.5">{l.description}</td>
                    <td className="px-2 py-1.5 text-right">
                      {money(l.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/50 font-semibold">
                <tr>
                  <td className="px-2 py-1.5" colSpan={3}>
                    Total
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    {money(claim.totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="border-t pt-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Supporting Documents
            </p>
            <p className="text-xs text-muted-foreground">
              Receipts, invoices and anything else backing the amounts above.
              Max 10MB per file.
            </p>

            {isLoading && (
              <p className="text-xs text-muted-foreground">Loading…</p>
            )}

            {attachments && attachments.length > 0 && (
              <div className="space-y-1.5">
                {attachments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 border rounded-md px-2.5 py-1.5"
                  >
                    <a
                      href={claimAttachmentFileUrl(a.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 text-xs hover:underline truncate"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{a.originalName}</span>
                      <span className="text-muted-foreground shrink-0">
                        {fileSizeLabel(a.fileSize)}
                      </span>
                    </a>
                    {/* Once HR has signed, the receipts are part of what was
                        signed off on — the server refuses the delete too. */}
                    {!signed && (
                      <button
                        onClick={() => deleteMutation.mutate(a.id)}
                        disabled={deleteMutation.isPending}
                        className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
                        title="Remove"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const files = Array.from(e.target.files);
                  e.target.value = "";
                  uploadMutation.mutate(files);
                }
              }}
            />
            <Button
              variant="outline"
              size="sm"
              className="w-full gap-1.5"
              disabled={uploadMutation.isPending}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadMutation.isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              Upload Receipts
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
