import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  adminListLeaveCancellationRequests,
  adminApproveLeaveCancellation,
  adminRejectLeaveCancellation,
} from "@/lib/manpower-users-admin-api";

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

export default function AdminLeaveCancellations() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: requests, isLoading } = useQuery({
    queryKey: ["admin-leave-cancellation-requests"],
    queryFn: adminListLeaveCancellationRequests,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["admin-leave-cancellation-requests"],
    });

  const approveMutation = useMutation({
    mutationFn: adminApproveLeaveCancellation,
    onSuccess: () => {
      invalidate();
      toast({
        title: "Cancellation approved — leave deleted, balance restored",
      });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to approve",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  const rejectMutation = useMutation({
    mutationFn: adminRejectLeaveCancellation,
    onSuccess: () => {
      invalidate();
      toast({ title: "Cancellation rejected — leave stays active" });
    },
    onError: (err: unknown) =>
      toast({
        title: "Failed to reject",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }),
  });

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-lg font-bold flex items-center gap-2">
          <CalendarX className="w-5 h-5 text-primary" />
          Leave Cancellation Requests
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          A Manpower user requested cancellation for each of these — approving
          deletes the leave application and restores their balance; rejecting
          leaves it active.
        </p>
      </div>

      <div className="border rounded-lg divide-y divide-border">
        {isLoading && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        )}
        {!isLoading && requests?.length === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No pending cancellation requests.
          </div>
        )}
        {requests?.map((r) => (
          <div key={r.id} className="px-4 py-3 space-y-2">
            <div>
              <p className="text-sm font-medium">
                {r.manpowerUserName} — {r.leaveType}, {r.totalDays} day(s)
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {rangeLabel(r.dateFrom, r.dateTo)}
                {r.remark ? ` · Original remark: ${r.remark}` : ""}
              </p>
              {r.cancellationRemark && (
                <p className="text-xs mt-1">
                  <span className="font-medium text-amber-700">
                    Reason for cancellation:
                  </span>{" "}
                  {r.cancellationRemark}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={approveMutation.isPending}
                onClick={() => approveMutation.mutate(r.id)}
              >
                Approve Cancellation
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={rejectMutation.isPending}
                onClick={() => rejectMutation.mutate(r.id)}
              >
                Reject
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
