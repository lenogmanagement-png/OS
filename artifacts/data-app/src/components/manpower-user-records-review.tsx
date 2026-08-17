import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  FileText,
  CalendarDays,
  Clock,
  Printer,
  Check,
  Paperclip,
  Receipt,
  PenLine,
  Loader2,
  X,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { printArea } from "@/lib/print-utils";
import { ManpowerTimesheetDocument } from "@/components/manpower-timesheet-document";
import { LeaveApplicationDocument } from "@/components/leave-application-document";
import { OvertimeRequestDocument } from "@/components/overtime-request-document";
import { ClaimDocument } from "@/components/claim-document";
import { useAuth } from "@/components/auth-provider";
import {
  adminListManpowerUserClaims,
  adminVerifyClaim,
  adminSignClaim,
  adminUnsignClaim,
  adminListManpowerUserClaimAttachments,
  adminClaimAttachmentFileUrl,
  type ClaimSubmission,
} from "@/lib/manpower-timesheet-api";
import {
  adminListManpowerUserTimesheetPeriods,
  adminGetManpowerUserTimesheetPeriod,
  adminVerifyTimesheetPeriod,
  adminListManpowerUserTimesheetAttachments,
  adminTimesheetAttachmentFileUrl,
  adminListManpowerUserLeaveApplications,
  adminVerifyLeaveApplication,
  adminListManpowerUserLeaveAttachments,
  adminLeaveAttachmentFileUrl,
  adminListManpowerUserOvertimeRequests,
  adminVerifyOvertimeRequest,
  adminListManpowerUserOvertimeAttachments,
  adminOvertimeAttachmentFileUrl,
  type TimesheetPeriod,
  type LeaveApplication,
  type OvertimeRequest,
} from "@/lib/manpower-timesheet-api";

function periodRangeLabel(a: string, b: string): string {
  const fmt = (s: string) =>
    new Date(s + "T00:00:00").toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  return `${fmt(a)} – ${fmt(b)}`;
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="p-8 text-center text-sm text-muted-foreground">{text}</div>
  );
}

function fileSizeLabel(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// View-only — HR can open what a Manpower user uploaded, never upload or
// delete anything from this side. That stays exclusively on the
// Manpower-facing pages.
function AttachmentsList({
  attachments,
  isLoading,
  fileUrl,
}: {
  attachments:
    | { id: number; originalName: string; fileSize: number | null }[]
    | undefined;
  isLoading: boolean;
  fileUrl: (attachmentId: number) => string;
}) {
  return (
    <div className="border-t pt-3 space-y-2">
      <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
        <Paperclip className="w-3.5 h-3.5" /> Verified Document
      </p>
      {isLoading && <p className="text-xs text-muted-foreground">Loading…</p>}
      {!isLoading && (!attachments || attachments.length === 0) && (
        <p className="text-xs text-muted-foreground">Nothing uploaded yet.</p>
      )}
      {attachments && attachments.length > 0 && (
        <div className="space-y-1.5">
          {attachments.map((a) => (
            <a
              key={a.id}
              href={fileUrl(a.id)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 text-xs border rounded-md px-2.5 py-1.5 hover:bg-muted/40 transition-colors"
            >
              <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{a.originalName}</span>
              <span className="text-muted-foreground shrink-0 ml-auto">
                {fileSizeLabel(a.fileSize)}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// Shared row shell — a clickable box that turns green once verified,
// used identically across all three tabs so the "verified = green" rule
// looks and behaves the same everywhere.
function RecordRow({
  verified,
  onClick,
  children,
}: {
  verified: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between px-4 py-3 text-left transition-colors ${
        verified ? "bg-emerald-50 hover:bg-emerald-100/70" : "hover:bg-muted/40"
      }`}
    >
      {children}
      {verified && (
        <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0 ml-3">
          <Check className="w-3.5 h-3.5" /> Verified
        </span>
      )}
    </button>
  );
}

function VerifyButton({
  verified,
  onToggle,
  isPending,
}: {
  verified: boolean;
  onToggle: () => void;
  isPending: boolean;
}) {
  return (
    <Button
      variant={verified ? "outline" : "default"}
      className={
        verified ? "gap-1.5 text-emerald-700 border-emerald-300" : "gap-1.5"
      }
      disabled={isPending}
      onClick={onToggle}
    >
      <Check className="w-3.5 h-3.5" />
      {verified ? "Verified — Undo" : "Verify"}
    </Button>
  );
}

function TimesheetTab({
  userId,
  name,
  position,
}: {
  userId: number;
  name: string;
  position: string | null;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<number | null>(null);

  const { data: periods, isLoading } = useQuery({
    queryKey: ["admin-manpower-user-timesheets", userId],
    queryFn: () => adminListManpowerUserTimesheetPeriods(userId),
  });

  const { data: detail } = useQuery({
    queryKey: ["admin-manpower-user-timesheet-detail", userId, openId],
    queryFn: () => adminGetManpowerUserTimesheetPeriod(userId, openId!),
    enabled: openId != null,
  });

  const { data: attachments, isLoading: attachmentsLoading } = useQuery({
    queryKey: ["admin-manpower-user-timesheet-attachments", userId, openId],
    queryFn: () => adminListManpowerUserTimesheetAttachments(userId, openId!),
    enabled: openId != null,
  });

  const verifyMutation = useMutation({
    mutationFn: (verified: boolean) =>
      adminVerifyTimesheetPeriod(userId, openId!, verified),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admin-manpower-user-timesheets", userId],
      });
      queryClient.invalidateQueries({
        queryKey: ["admin-manpower-user-timesheet-detail", userId, openId],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update verification",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  if (isLoading) return <EmptyRow text="Loading…" />;
  if (!periods || periods.length === 0)
    return <EmptyRow text="No timesheets submitted yet." />;

  return (
    <div className="border rounded-lg divide-y divide-border">
      {periods.map((p: TimesheetPeriod) => (
        <RecordRow
          key={p.id}
          verified={p.verified}
          onClick={() => setOpenId(p.id)}
        >
          <div>
            <p className="text-sm font-medium">
              {periodRangeLabel(p.dateStart, p.dateEnd)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {p.client || "No client set"} · {p.location || "No location set"}
              {p.srfRef ? ` · SRF ${p.srfRef}` : ""}
            </p>
          </div>
        </RecordRow>
      ))}

      <Dialog
        open={openId != null}
        onOpenChange={(next) => !next && setOpenId(null)}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Timesheet</DialogTitle>
          </DialogHeader>
          {detail ? (
            <>
              <div className="manpower-timesheet-print-area">
                <ManpowerTimesheetDocument
                  period={detail}
                  entries={detail.entries}
                  name={name}
                  position={position}
                />
              </div>
              <AttachmentsList
                attachments={attachments}
                isLoading={attachmentsLoading}
                fileUrl={(attachmentId) =>
                  adminTimesheetAttachmentFileUrl(userId, attachmentId)
                }
              />
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  className="gap-1.5"
                  onClick={() =>
                    setTimeout(() => printArea("manpower-timesheet"), 50)
                  }
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </Button>
                <VerifyButton
                  verified={detail.verified}
                  isPending={verifyMutation.isPending}
                  onToggle={() => verifyMutation.mutate(!detail.verified)}
                />
              </DialogFooter>
            </>
          ) : (
            <EmptyRow text="Loading…" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LeaveTab({
  userId,
  name,
  nric,
  position,
}: {
  userId: number;
  name: string;
  nric: string;
  position: string | null;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<number | null>(null);

  const { data: applications, isLoading } = useQuery({
    queryKey: ["admin-manpower-user-leave", userId],
    queryFn: () => adminListManpowerUserLeaveApplications(userId),
  });

  const openApplication = applications?.find((a) => a.id === openId);

  const { data: attachments, isLoading: attachmentsLoading } = useQuery({
    queryKey: ["admin-manpower-user-leave-attachments", userId, openId],
    queryFn: () => adminListManpowerUserLeaveAttachments(userId, openId!),
    enabled: openId != null,
  });

  const verifyMutation = useMutation({
    mutationFn: (verified: boolean) =>
      adminVerifyLeaveApplication(userId, openId!, verified),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admin-manpower-user-leave", userId],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update verification",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  if (isLoading) return <EmptyRow text="Loading…" />;
  if (!applications || applications.length === 0)
    return <EmptyRow text="No leave applications yet." />;

  return (
    <div className="border rounded-lg divide-y divide-border">
      {applications.map((a: LeaveApplication) => (
        <RecordRow
          key={a.id}
          verified={a.verified}
          onClick={() => setOpenId(a.id)}
        >
          <div>
            <p className="text-sm font-medium">
              {a.leaveType} — {a.totalDays} day(s)
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {periodRangeLabel(a.dateFrom, a.dateTo)} ·{" "}
              <span
                className={
                  a.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {a.status === "cancellation_requested"
                  ? "Cancellation Pending"
                  : "Active"}
              </span>
            </p>
          </div>
        </RecordRow>
      ))}

      <Dialog
        open={openId != null}
        onOpenChange={(next) => !next && setOpenId(null)}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Leave Application</DialogTitle>
          </DialogHeader>
          {openApplication && (
            <>
              <div className="leave-application-print-area">
                <LeaveApplicationDocument
                  application={openApplication}
                  name={name}
                  nric={nric}
                  position={position}
                />
              </div>
              <AttachmentsList
                attachments={attachments}
                isLoading={attachmentsLoading}
                fileUrl={(attachmentId) =>
                  adminLeaveAttachmentFileUrl(userId, attachmentId)
                }
              />
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  className="gap-1.5"
                  onClick={() =>
                    setTimeout(() => printArea("leave-application"), 50)
                  }
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </Button>
                <VerifyButton
                  verified={openApplication.verified}
                  isPending={verifyMutation.isPending}
                  onToggle={() =>
                    verifyMutation.mutate(!openApplication.verified)
                  }
                />
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function OvertimeTab({ userId, name }: { userId: number; name: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<number | null>(null);

  const { data: requests, isLoading } = useQuery({
    queryKey: ["admin-manpower-user-overtime", userId],
    queryFn: () => adminListManpowerUserOvertimeRequests(userId),
  });

  const openRequest = requests?.find((r) => r.id === openId);

  const { data: attachments, isLoading: attachmentsLoading } = useQuery({
    queryKey: ["admin-manpower-user-overtime-attachments", userId, openId],
    queryFn: () => adminListManpowerUserOvertimeAttachments(userId, openId!),
    enabled: openId != null,
  });

  const verifyMutation = useMutation({
    mutationFn: (verified: boolean) =>
      adminVerifyOvertimeRequest(userId, openId!, verified),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admin-manpower-user-overtime", userId],
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to update verification",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  if (isLoading) return <EmptyRow text="Loading…" />;
  if (!requests || requests.length === 0)
    return <EmptyRow text="No OT requests yet." />;

  return (
    <div className="border rounded-lg divide-y divide-border">
      {requests.map((r: OvertimeRequest) => (
        <RecordRow
          key={r.id}
          verified={r.verified}
          onClick={() => setOpenId(r.id)}
        >
          <div>
            <p className="text-sm font-medium">
              {new Date(r.dateOt + "T00:00:00").toLocaleDateString("en-MY", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}{" "}
              · {r.timeFrom}–{r.timeTo}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {r.purpose} ·{" "}
              <span
                className={
                  r.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {r.status === "cancellation_requested"
                  ? "Cancellation Pending"
                  : "Active"}
              </span>
            </p>
          </div>
        </RecordRow>
      ))}

      <Dialog
        open={openId != null}
        onOpenChange={(next) => !next && setOpenId(null)}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>OT Form</DialogTitle>
          </DialogHeader>
          {openRequest && (
            <>
              <div className="overtime-request-print-area">
                <OvertimeRequestDocument request={openRequest} name={name} />
              </div>
              <AttachmentsList
                attachments={attachments}
                isLoading={attachmentsLoading}
                fileUrl={(attachmentId) =>
                  adminOvertimeAttachmentFileUrl(userId, attachmentId)
                }
              />
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  className="gap-1.5"
                  onClick={() =>
                    setTimeout(() => printArea("overtime-request"), 50)
                  }
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </Button>
                <VerifyButton
                  verified={openRequest.verified}
                  isPending={verifyMutation.isPending}
                  onToggle={() => verifyMutation.mutate(!openRequest.verified)}
                />
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function money(value: string | number): string {
  return Number(value).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function ClaimsTab({
  userId,
  name,
  nric,
  position,
}: {
  userId: number;
  name: string;
  nric: string;
  position: string | null;
}) {
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<number | null>(null);

  const { data: claims, isLoading } = useQuery({
    queryKey: ["admin-manpower-user-claims", userId],
    queryFn: () => adminListManpowerUserClaims(userId),
  });

  const openClaim = claims?.find((c) => c.id === openId);

  const { data: attachments, isLoading: attachmentsLoading } = useQuery({
    queryKey: ["admin-manpower-user-claim-attachments", userId, openId],
    queryFn: () => adminListManpowerUserClaimAttachments(userId, openId!),
    enabled: openId != null,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["admin-manpower-user-claims", userId],
    });

  const onMutationError = (title: string) => (err: unknown) =>
    toast({
      title,
      description: err instanceof Error ? err.message : String(err),
      variant: "destructive",
    });

  const verifyMutation = useMutation({
    mutationFn: (verified: boolean) =>
      adminVerifyClaim(userId, openId!, verified),
    onSuccess: invalidate,
    onError: onMutationError("Failed to update verification"),
  });

  const signMutation = useMutation({
    mutationFn: () => adminSignClaim(userId, openId!),
    onSuccess: () => {
      invalidate();
      toast({
        title: "Signed",
        description: "Your signature now appears on this claim form.",
      });
    },
    onError: onMutationError("Couldn't sign"),
  });

  const unsignMutation = useMutation({
    mutationFn: () => adminUnsignClaim(userId, openId!),
    onSuccess: () => {
      invalidate();
      toast({ title: "Signature removed" });
    },
    onError: onMutationError("Couldn't remove signature"),
  });

  const signBusy = signMutation.isPending || unsignMutation.isPending;

  if (isLoading) return <EmptyRow text="Loading…" />;
  if (!claims || claims.length === 0)
    return <EmptyRow text="No claims submitted yet." />;

  return (
    <div className="border rounded-lg divide-y divide-border">
      {claims.map((c: ClaimSubmission) => (
        <RecordRow key={c.id} verified={c.verified} onClick={() => setOpenId(c.id)}>
          <div>
            <p className="text-sm font-medium">
              RM {money(c.totalAmount)}{" "}
              <span className="text-muted-foreground font-normal">
                · {c.lines.length} item{c.lines.length === 1 ? "" : "s"}
              </span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {c.purpose} ·{" "}
              <span
                className={
                  c.status === "cancellation_requested" ? "text-amber-700" : ""
                }
              >
                {c.status === "cancellation_requested"
                  ? "Cancellation Pending"
                  : "Active"}
              </span>
              {c.verifiedByName ? ` · signed by ${c.verifiedByName}` : ""}
            </p>
          </div>
        </RecordRow>
      ))}

      <Dialog
        open={openId != null}
        onOpenChange={(next) => !next && setOpenId(null)}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Expense Claim</DialogTitle>
          </DialogHeader>
          {openClaim && (
            <>
              <div className="expense-claim-print-area">
                <ClaimDocument
                  claim={openClaim}
                  name={name}
                  nric={nric}
                  position={position}
                />
              </div>
              <AttachmentsList
                attachments={attachments}
                isLoading={attachmentsLoading}
                fileUrl={(attachmentId) =>
                  adminClaimAttachmentFileUrl(userId, attachmentId)
                }
              />
              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  className="gap-1.5"
                  onClick={() =>
                    setTimeout(() => printArea("expense-claim"), 50)
                  }
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </Button>
                {openClaim.verifiedByUserId ? (
                  // Only offered to the signer and to super admins; the
                  // server enforces the same rule and would 403 otherwise.
                  (currentUser?.id === openClaim.verifiedByUserId ||
                    currentUser?.role === "super_admin") && (
                    <Button
                      variant="ghost"
                      className="gap-1.5 text-muted-foreground"
                      disabled={signBusy}
                      onClick={() => unsignMutation.mutate()}
                    >
                      {signBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                      Remove Signature
                    </Button>
                  )
                ) : (
                  <Button
                    className="gap-1.5"
                    disabled={signBusy}
                    onClick={() => signMutation.mutate()}
                  >
                    {signBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PenLine className="w-3.5 h-3.5" />
                    )}
                    Verify &amp; Sign
                  </Button>
                )}
                {/* Kept alongside signing so a claim can be marked checked
                    without a signature, matching the other three tabs. */}
                <VerifyButton
                  verified={openClaim.verified}
                  isPending={verifyMutation.isPending}
                  onToggle={() => verifyMutation.mutate(!openClaim.verified)}
                />
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ManpowerUserRecordsReview({
  userId,
  name,
  nric,
  position,
  onBack,
}: {
  userId: number;
  name: string;
  nric: string;
  position: string | null;
  onBack: () => void;
}) {
  return (
    <div className="p-6 max-w-[1000px] mx-auto space-y-6">
      <button
        onClick={onBack}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to accounts
      </button>
      <div>
        <h1 className="text-lg font-bold">{name}</h1>
        <p className="text-xs text-muted-foreground mt-1">
          {position || "No position set"} — click a record to view, print, or
          verify it.
        </p>
      </div>

      <Tabs defaultValue="timesheet">
        <TabsList>
          <TabsTrigger value="timesheet" className="gap-1.5">
            <FileText className="w-3.5 h-3.5" /> Timesheet
          </TabsTrigger>
          <TabsTrigger value="leave" className="gap-1.5">
            <CalendarDays className="w-3.5 h-3.5" /> Leave Application
          </TabsTrigger>
          <TabsTrigger value="overtime" className="gap-1.5">
            <Clock className="w-3.5 h-3.5" /> OT Form
          </TabsTrigger>
          <TabsTrigger value="claims" className="gap-1.5">
            <Receipt className="w-3.5 h-3.5" /> Claims
          </TabsTrigger>
        </TabsList>
        <TabsContent value="timesheet" className="mt-3">
          <TimesheetTab userId={userId} name={name} position={position} />
        </TabsContent>
        <TabsContent value="leave" className="mt-3">
          <LeaveTab
            userId={userId}
            name={name}
            nric={nric}
            position={position}
          />
        </TabsContent>
        <TabsContent value="overtime" className="mt-3">
          <OvertimeTab userId={userId} name={name} />
        </TabsContent>
        <TabsContent value="claims" className="mt-3">
          <ClaimsTab
            userId={userId}
            name={name}
            nric={nric}
            position={position}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
