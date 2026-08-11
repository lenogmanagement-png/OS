import { useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload, FileText, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  listLeaveAttachments,
  uploadLeaveAttachments,
  deleteLeaveAttachment,
  leaveAttachmentFileUrl,
  type LeaveApplication,
} from "@/lib/manpower-timesheet-api";

function rangeLabel(from: string, to: string): string {
  const fmt = (s: string) => {
    const d = new Date(s + "T00:00:00");
    return d.toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };
  return `${fmt(from)} – ${fmt(to)}`;
}

function fileSizeLabel(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const LEAVE_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  cancellation_requested: "Cancellation Pending",
};

export function LeaveApplicationDetailDialog({
  application,
  open,
  onOpenChange,
}: {
  application: LeaveApplication;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: attachments, isLoading } = useQuery({
    queryKey: ["leave-attachments", application.id],
    queryFn: () => listLeaveAttachments(application.id),
    enabled: open,
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) =>
      uploadLeaveAttachments(application.id, files),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["leave-attachments", application.id],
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
    mutationFn: deleteLeaveAttachment,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["leave-attachments", application.id],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to delete",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {application.leaveType} Leave — {application.totalDays} day(s)
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Period</p>
              <p className="font-medium">
                {rangeLabel(application.dateFrom, application.dateTo)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Status</p>
              <p
                className={
                  application.status === "cancellation_requested"
                    ? "font-medium text-amber-700"
                    : "font-medium"
                }
              >
                {LEAVE_STATUS_LABELS[application.status] ?? application.status}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Date Applied</p>
              <p className="font-medium">
                {new Date(
                  application.dateApplied + "T00:00:00",
                ).toLocaleDateString("en-MY", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </p>
            </div>
          </div>

          {application.remark && (
            <div>
              <p className="text-xs text-muted-foreground">Remark</p>
              <p>{application.remark}</p>
            </div>
          )}

          <div className="border-t pt-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Signed Leave Form
            </p>
            <p className="text-xs text-muted-foreground">
              Print the form from the leave list, get it signed, then upload a
              photo or scan of it here. Max 10MB per file.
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
                      href={leaveAttachmentFileUrl(a.id)}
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
                    <button
                      onClick={() => deleteMutation.mutate(a.id)}
                      disabled={deleteMutation.isPending}
                      className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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
              Upload Signed Form
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
