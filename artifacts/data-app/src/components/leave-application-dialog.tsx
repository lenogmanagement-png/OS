import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import {
  createLeaveApplication,
  getLeaveBalance,
  LEAVE_TYPES,
  type LeaveType,
} from "@/lib/manpower-timesheet-api";

const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  Annual: "Annual Leave (Including Emergency Leave)",
  Compassionate: "Compassionate Leave",
  "Maternity/Paternity": "Maternity/Paternity Leave",
  Unpaid: "Unpaid leave",
};

function daysBetween(from: string, to: string): number {
  if (!from || !to) return 0;
  const a = new Date(from + "T00:00:00");
  const b = new Date(to + "T00:00:00");
  const diff =
    Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  return diff > 0 ? diff : 0;
}

export function LeaveApplicationDialog() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const [leaveType, setLeaveType] = useState<LeaveType>("Annual");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [remark, setRemark] = useState("");

  const { data: balance } = useQuery({
    queryKey: ["leave-balance"],
    queryFn: getLeaveBalance,
    enabled: open,
  });

  const totalDays = daysBetween(dateFrom, dateTo);
  const isTracked = leaveType !== "Unpaid";
  const remaining = isTracked ? balance?.[leaveType] : undefined;
  const exceedsBalance =
    isTracked && remaining != null && totalDays > remaining;

  function resetForm() {
    setLeaveType("Annual");
    setDateFrom("");
    setDateTo("");
    setRemark("");
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createLeaveApplication({
        leaveType,
        dateFrom,
        dateTo,
        totalDays: String(totalDays),
        remark: remark || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leave-applications"] });
      queryClient.invalidateQueries({ queryKey: ["leave-balance"] });
      setOpen(false);
      resetForm();
      toast({ title: "Leave application submitted" });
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
          <Plus className="w-3.5 h-3.5" /> Apply Leave
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Employee Leave Application</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Leave Type</Label>
            <div className="space-y-1.5">
              {LEAVE_TYPES.map((t) => (
                <label
                  key={t}
                  className="flex items-center justify-between gap-2 text-sm cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="leaveType"
                      checked={leaveType === t}
                      onChange={() => setLeaveType(t)}
                    />
                    {LEAVE_TYPE_LABELS[t]}
                  </span>
                  {t !== "Unpaid" && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {balance ? `${balance[t]} day(s) left` : "…"}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>From</Label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>To</Label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Total Days: <span className="font-semibold">{totalDays}</span>{" "}
            day(s)
            {isTracked && remaining != null && (
              <>
                {" "}
                · Balance after this application:{" "}
                <span
                  className={
                    exceedsBalance
                      ? "text-destructive font-semibold"
                      : "font-semibold"
                  }
                >
                  {(remaining - totalDays).toFixed(1)}
                </span>{" "}
                day(s)
              </>
            )}
          </p>
          {exceedsBalance && (
            <p className="text-xs text-destructive">
              Not enough {leaveType} leave balance for this many days.
            </p>
          )}

          <div className="space-y-1.5">
            <Label>Remark</Label>
            <Textarea
              rows={2}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={
              !dateFrom ||
              !dateTo ||
              totalDays <= 0 ||
              exceedsBalance ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            Submit Application
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
