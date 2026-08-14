import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  SectionHeader,
  ReportCard,
  KpiRow,
  KpiTile,
  ReportTabsList,
  ReportTab,
} from "@/components/report-ui";
import {
  listWeeklyActivities,
  createWeeklyActivity,
  updateWeeklyActivity,
  deleteWeeklyActivity,
  type HseWeeklyActivity,
} from "@/lib/hse-weekly-activities-api";

const formSchema = z.object({
  activityDate: z.string().min(1, "Required"),
  activity: z.string().min(1, "Required"),
});
type FormValues = z.infer<typeof formSchema>;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function buildCalendarCells(year: number, month: number): (Date | null)[] {
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadingBlanks = firstDay.getDay();
  const cells: (Date | null)[] = Array(leadingBlanks).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  return cells;
}

function toDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default function HseWeeklyActivityPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<HseWeeklyActivity | null>(null);
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() }; });

  const { data: activities, isLoading } = useQuery({ queryKey: ["hse-weekly-activities"], queryFn: listWeeklyActivities });

  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { activityDate: "", activity: "" },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["hse-weekly-activities"] });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) => createWeeklyActivity(values),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Activity added" }); },
    onError: (err: unknown) => toast({ title: "Failed to save", description: String(err), variant: "destructive" }),
  });
  const updateMutation = useMutation({
    mutationFn: (values: FormValues) => updateWeeklyActivity(editing!.id, values),
    onSuccess: () => { invalidate(); setDialogOpen(false); toast({ title: "Activity updated" }); },
    onError: (err: unknown) => toast({ title: "Failed to update", description: String(err), variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteWeeklyActivity(id),
    onSuccess: () => { invalidate(); toast({ title: "Activity removed" }); },
    onError: (err: unknown) => toast({ title: "Failed to remove", description: String(err), variant: "destructive" }),
  });

  function openCreate(prefillDate?: string) {
    setEditing(null);
    reset({ activityDate: prefillDate ?? "", activity: "" });
    setDialogOpen(true);
  }
  function openEdit(a: HseWeeklyActivity) {
    setEditing(a);
    reset({ activityDate: a.activityDate, activity: a.activity });
    setDialogOpen(true);
  }
  function onSubmit(values: FormValues) {
    if (editing) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, HseWeeklyActivity[]>();
    activities?.forEach((a) => {
      const key = a.activityDate;
      map.set(key, [...(map.get(key) ?? []), a]);
    });
    return map;
  }, [activities]);

  const cells = buildCalendarCells(cursor.year, cursor.month);
  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleString("default", { month: "long", year: "numeric" });

  /** Counts for the summary row, all from the loaded schedule. */
  const todayKey = toDateKey(new Date());
  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;
  const inMonth = activities?.filter((a) => a.activityDate.startsWith(monthPrefix)).length ?? 0;
  const upcoming = activities?.filter((a) => a.activityDate >= todayKey).length ?? 0;

  return (
    <div className="p-6 space-y-5 max-w-[1700px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <CalendarDays className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          HSE Weekly Activity Schedule
        </h1>
        <span className="text-[11px] text-muted-foreground">
          Company-wide planning of HSE activities by date.
        </span>
        <div className="ml-auto">
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button onClick={() => openCreate()}><Plus className="h-4 w-4 mr-1" /> Add activity</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{editing ? "Edit activity" : "Add activity"}</DialogTitle></DialogHeader>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="activityDate">Date</Label>
                <Input id="activityDate" type="date" {...register("activityDate")} />
                {errors.activityDate && <p className="text-xs text-destructive">{errors.activityDate.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="activity">Activity</Label>
                <Input id="activity" placeholder="e.g. Toolbox talk, site inspection" {...register("activity")} />
                {errors.activity && <p className="text-xs text-destructive">{errors.activity.message}</p>}
              </div>
              <DialogFooter>
                <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                  {editing ? "Save changes" : "Add"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <SectionHeader>Activity Schedule</SectionHeader>

      <KpiRow cols={3}>
        <KpiTile
          label="Scheduled Total"
          value={activities?.length ?? 0}
          sub="All activities on record"
          accent="teal"
          icon={<CalendarDays className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="This Month"
          value={inMonth}
          sub={monthLabel}
          accent="blue"
          icon={<CalendarDays className="w-3.5 h-3.5" />}
        />
        <KpiTile
          label="Upcoming"
          value={upcoming}
          sub="Today onwards"
          accent="purple"
          icon={<CalendarDays className="w-3.5 h-3.5" />}
        />
      </KpiRow>

      <Tabs defaultValue="grid">
        <ReportTabsList>
          <ReportTab value="grid" icon={<CalendarDays className="w-3.5 h-3.5" />}>
            Calendar
          </ReportTab>
          <ReportTab value="list" icon={<Pencil className="w-3.5 h-3.5" />}>
            List
          </ReportTab>
        </ReportTabsList>

        <TabsContent value="grid" className="mt-5">
          <ReportCard title="Planning Calendar">
            <div className="flex items-center justify-between mb-3">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCursor((c) => { const m = c.month - 1; return m < 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: m }; })}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <p className="font-display text-[12px] font-bold uppercase tracking-[0.12em]">{monthLabel}</p>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setCursor((c) => { const m = c.month + 1; return m > 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: m }; })}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-xs">
              {WEEKDAYS.map((d) => (
                <div key={d} className="text-center font-display text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground py-1">
                  {d}
                </div>
              ))}
              {cells.map((date, i) => {
                if (!date) return <div key={i} className="min-h-[90px]" />;
                const key = toDateKey(date);
                const dayActivities = activitiesByDate.get(key) ?? [];
                const isToday = key === todayKey;
                return (
                  <div
                    key={i}
                    className={`min-h-[90px] border rounded-md p-1.5 space-y-1 ${
                      isToday ? "border-primary bg-primary/[0.06]" : "bg-muted/30"
                    }`}
                  >
                    <p className="text-[11px] text-muted-foreground tabular-nums">{date.getDate()}</p>
                    {dayActivities.map((a) => (
                      <p key={a.id} className="text-[11px] bg-primary/10 text-primary rounded px-1 py-0.5 truncate" title={a.activity}>{a.activity}</p>
                    ))}
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground mt-3">
              The calendar is read-only for planning. Add or edit activities from
              the List tab or the Add activity button.
            </p>
          </ReportCard>
        </TabsContent>

        <TabsContent value="list" className="mt-5">
          <ReportCard title="Scheduled Activities" bodyClassName="overflow-x-auto -mx-4 px-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Activity</TableHead>
                  <TableHead className="w-20"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground py-8">Loading...</TableCell></TableRow>}
                {!isLoading && activities?.length === 0 && (
                  <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground py-8">No activities scheduled yet.</TableCell></TableRow>
                )}
                {activities?.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{a.activityDate}</TableCell>
                    <TableCell>{a.activity}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(a)}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => deleteMutation.mutate(a.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ReportCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
