import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { createOvertimeRequest } from "@/lib/manpower-timesheet-api";

export function OvertimeRequestDialog() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const [companyName, setCompanyName] = useState("");
  const [dateOt, setDateOt] = useState("");
  const [timeFrom, setTimeFrom] = useState("");
  const [timeTo, setTimeTo] = useState("");
  const [purpose, setPurpose] = useState("");

  function resetForm() {
    setCompanyName("");
    setDateOt("");
    setTimeFrom("");
    setTimeTo("");
    setPurpose("");
  }

  const createMutation = useMutation({
    mutationFn: () =>
      createOvertimeRequest({
        companyName: companyName || null,
        dateOt,
        timeFrom,
        timeTo,
        purpose,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["overtime-requests"] });
      setOpen(false);
      resetForm();
      toast({ title: "OT request submitted" });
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
          <Plus className="w-3.5 h-3.5" /> Apply OT
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Application for Overtime Work</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="space-y-1.5">
            <Label>Company Name</Label>
            <Input
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Client the OT is for"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Date OT</Label>
            <Input
              type="date"
              value={dateOt}
              onChange={(e) => setDateOt(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Time From</Label>
              <Input
                type="time"
                value={timeFrom}
                onChange={(e) => setTimeFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Time To</Label>
              <Input
                type="time"
                value={timeTo}
                onChange={(e) => setTimeTo(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Purpose of Working Extra Time</Label>
            <Textarea
              rows={3}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            disabled={
              !dateOt ||
              !timeFrom ||
              !timeTo ||
              !purpose.trim() ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            Submit Request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
