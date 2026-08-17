import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import {
  Users,
  Plus,
  Printer,
  QrCode,
  Trash2,
  Upload,
  Loader2,
  Lock,
  Unlock,
  Copy,
  ImageIcon,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { printArea } from "@/lib/print-utils";
import { ToolboxMeetingDocument } from "@/components/toolbox-meeting-document";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { TOOLBOX_CHECKLIST, checklistKey } from "@/lib/toolbox-checklist";
import {
  listToolboxMeetings,
  createToolboxMeeting,
  updateToolboxMeeting,
  deleteToolboxMeeting,
  deleteToolboxAttendee,
  uploadToolboxPhotos,
  deleteToolboxPhoto,
  toolboxPhotoUrl,
  attendanceUrl,
  MANPOWER_TYPE_LABELS,
  type ToolboxMeeting,
} from "@/lib/toolbox-api";

const EMPTY = {
  meetingDate: new Date().toISOString().slice(0, 10),
  meetingTime: "",
  location: "",
  // Starts as one empty row so the field looks like a normal input; more are
  // added on demand.
  topics: [""],
  ledBy: "",
  wlWs: "",
};

/**
 * How a meeting is named everywhere in the UI: Location - Date - Time - Led By.
 * Blank parts are dropped rather than left as empty gaps, so a meeting with
 * only a date still reads cleanly.
 */
function meetingTitle(m: {
  location: string | null;
  meetingDate: string;
  meetingTime: string | null;
  ledBy: string | null;
}): string {
  const parts = [m.location, longDate(m.meetingDate), m.meetingTime, m.ledBy]
    .map((p) => (p ?? "").trim())
    .filter(Boolean);
  return parts.join(" - ") || "Toolbox meeting";
}

function longDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * The QR the crew scans. Rendered to a canvas locally rather than fetched
 * from an image service — the URL embeds the meeting's attendance token, and
 * that should not travel to a third party.
 */
function AttendanceQr({ token }: { token: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const url = attendanceUrl(token);

  useEffect(() => {
    if (!canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, url, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: "M",
    }).catch(() => {
      /* A failed render just leaves the canvas blank; the link below still works. */
    });
  }, [url]);

  return (
    <div className="flex flex-col items-center gap-2">
      <canvas ref={canvasRef} className="rounded-md border bg-white p-2" />
      <p className="text-[10px] text-muted-foreground break-all text-center max-w-[260px]">
        {url}
      </p>
    </div>
  );
}

function MeetingDetail({
  meeting,
  isRefreshing,
  onRefresh,
  onClose,
}: {
  meeting: ToolboxMeeting;
  isRefreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ["toolbox-meetings"] });

  const toggleAttendance = useMutation({
    mutationFn: () =>
      updateToolboxMeeting(meeting.id, {
        attendanceOpen: !meeting.attendanceOpen,
      }),
    onSuccess: invalidate,
    onError: (e: unknown) =>
      toast({ title: "Could not update", description: String(e), variant: "destructive" }),
  });

  const removeAttendee = useMutation({
    mutationFn: deleteToolboxAttendee,
    onSuccess: invalidate,
  });

  const uploadPhotos = useMutation({
    mutationFn: (files: File[]) => uploadToolboxPhotos(meeting.id, files),
    onSuccess: () => {
      invalidate();
      toast({ title: "Photos uploaded" });
    },
    onError: (e: unknown) =>
      toast({
        title: "Upload failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  const removePhoto = useMutation({
    mutationFn: deleteToolboxPhoto,
    onSuccess: invalidate,
  });

  // The page-3 checklist. Held locally while it is being filled in and saved
  // on demand, rather than firing a PATCH on every tick — a briefing has
  // ~45 boxes and most get set in one pass.
  const [checklist, setChecklist] = useState<string[]>(meeting.checklist);
  const [otherTopics, setOtherTopics] = useState(meeting.otherTopics ?? "");
  const checklistDirty =
    otherTopics !== (meeting.otherTopics ?? "") ||
    checklist.length !== meeting.checklist.length ||
    checklist.some((k) => !meeting.checklist.includes(k));

  const saveChecklist = useMutation({
    mutationFn: () =>
      updateToolboxMeeting(meeting.id, {
        checklist,
        otherTopics: otherTopics.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      toast({ title: "Checklist saved" });
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not save checklist",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  const toggle = (key: string) =>
    setChecklist((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{meetingTitle(meeting)}</DialogTitle>
          <DialogDescription>
            {meeting.topics.length} topic{meeting.topics.length === 1 ? "" : "s"}
            {meeting.wlWs ? ` · WL/WS ${meeting.wlWs}` : ""}
          </DialogDescription>
        </DialogHeader>

        {meeting.topics.length > 1 && (
          <div className="rounded-md border bg-muted/30 px-3 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
              Topics covered ({meeting.topics.length})
            </p>
            <ol className="list-decimal list-inside space-y-0.5">
              {meeting.topics.map((t, i) => (
                <li key={i} className="text-xs">
                  {t}
                </li>
              ))}
            </ol>
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-5 py-1">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Attendance QR
              </p>
              <Badge variant={meeting.attendanceOpen ? "default" : "secondary"}>
                {meeting.attendanceOpen ? "Open" : "Closed"}
              </Badge>
            </div>
            <AttendanceQr token={meeting.attendanceToken} />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="flex-1 gap-1.5"
                onClick={() => {
                  navigator.clipboard
                    .writeText(attendanceUrl(meeting.attendanceToken))
                    .then(() => toast({ title: "Link copied" }))
                    .catch(() => toast({ title: "Could not copy", variant: "destructive" }));
                }}
              >
                <Copy className="w-3.5 h-3.5" /> Copy link
              </Button>
              <Button
                size="sm"
                variant={meeting.attendanceOpen ? "outline" : "default"}
                className="flex-1 gap-1.5"
                disabled={toggleAttendance.isPending}
                onClick={() => toggleAttendance.mutate()}
              >
                {meeting.attendanceOpen ? (
                  <>
                    <Lock className="w-3.5 h-3.5" /> Close
                  </>
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5" /> Reopen
                  </>
                )}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Show this to the crew before the briefing. Scanning it opens a
              form asking for name, NRIC and position — no login needed.
              Closing attendance stops further sign-ins.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Signed in ({meeting.attendees.length})
              </p>
              <button
                onClick={onRefresh}
                title="Check for new sign-ins"
                className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground -mt-1">
              Updates automatically every few seconds while this is open.
            </p>
            {meeting.attendees.length === 0 ? (
              <p className="text-xs text-muted-foreground border rounded-md p-4 text-center">
                Nobody has signed in yet.
              </p>
            ) : (
              <div className="border rounded-md divide-y max-h-[260px] overflow-y-auto">
                {meeting.attendees.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium truncate">{a.name}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {a.nric}
                        {a.position ? ` · ${a.position}` : ""}
                        {a.company ? ` · ${a.company}` : ""}
                      </p>
                    </div>
                    <Badge
                      variant="secondary"
                      className="text-[9px] px-1.5 py-0 shrink-0"
                    >
                      {MANPOWER_TYPE_LABELS[a.manpowerType] ?? a.manpowerType}
                    </Badge>
                    <button
                      onClick={() => removeAttendee.mutate(a.id)}
                      title="Remove"
                      className="text-muted-foreground hover:text-destructive shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Photographic evidence ({meeting.photos.length})
          </p>
          {meeting.photos.length > 0 && (
            <div className="grid grid-cols-4 gap-2">
              {meeting.photos.map((p) => (
                <div key={p.id} className="relative group">
                  <img
                    src={toolboxPhotoUrl(p.id)}
                    alt={p.originalName}
                    className="w-full h-20 object-cover rounded-md border"
                  />
                  <button
                    onClick={() => removePhoto.mutate(p.id)}
                    className="absolute top-1 right-1 bg-background/90 rounded p-0.5 text-muted-foreground hover:text-destructive"
                    title="Remove photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                const files = Array.from(e.target.files);
                e.target.value = "";
                uploadPhotos.mutate(files);
              }
            }}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-1.5"
            disabled={uploadPhotos.isPending}
            onClick={() => fileRef.current?.click()}
          >
            {uploadPhotos.isPending ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            Upload photos
          </Button>
        </div>

        <div className="space-y-3 border-t pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Briefing checklist
            </p>
            <Button
              size="sm"
              variant={checklistDirty ? "default" : "outline"}
              className="h-7 text-xs"
              disabled={!checklistDirty || saveChecklist.isPending}
              onClick={() => saveChecklist.mutate()}
            >
              {saveChecklist.isPending
                ? "Saving…"
                : checklistDirty
                  ? "Save checklist"
                  : "Saved"}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground -mt-1">
            Tick what was covered. This prints as page 2 of the report,
            following LENOG-ISO-HSE-F02.
          </p>

          <div className="grid md:grid-cols-2 gap-x-5 gap-y-3">
            {TOOLBOX_CHECKLIST.flatMap((pair) => [pair.left, pair.right]).map(
              (group) => (
                <div key={group.section} className="space-y-1">
                  <p className="text-[11px] font-semibold">{group.section}</p>
                  {group.items.map((item) => {
                    const key = checklistKey(group.section, item);
                    return (
                      <label
                        key={key}
                        className="flex items-start gap-2 text-[11px] cursor-pointer"
                      >
                        <Checkbox
                          checked={checklist.includes(key)}
                          onCheckedChange={() => toggle(key)}
                          className="mt-0.5"
                        />
                        <span className="leading-tight">{item}</span>
                      </label>
                    );
                  })}
                </div>
              ),
            )}
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-semibold">Other Topics</p>
            <Textarea
              rows={4}
              className="text-xs"
              placeholder="One per line — anything else raised during the briefing."
              value={otherTopics}
              onChange={(e) => setOtherTopics(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            className="gap-1.5"
            onClick={() => setTimeout(() => printArea("toolbox-meeting"), 50)}
          >
            <Printer className="w-4 h-4" /> Generate Report
          </Button>
        </DialogFooter>

        {/* Full-size, off-screen; the print stylesheet reveals it. */}
        <div className="toolbox-meeting-print-area fixed top-0 left-0 opacity-0 pointer-events-none -z-10">
          <ToolboxMeetingDocument meeting={meeting} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function HseToolboxPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [openId, setOpenId] = useState<number | null>(null);

  const { data: meetings = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ["toolbox-meetings"],
    queryFn: listToolboxMeetings,
    // Attendance arrives from other people's phones while this screen is
    // open, and the app disables refetch-on-focus globally, so a detail view
    // would otherwise sit on the snapshot it loaded with. Poll only while a
    // meeting is actually open — the list itself doesn't change on its own.
    refetchInterval: openId != null ? 5000 : false,
  });

  const create = useMutation({
    mutationFn: () =>
      createToolboxMeeting({
        meetingDate: form.meetingDate,
        meetingTime: form.meetingTime.trim() || null,
        location: form.location.trim() || null,
        // Blank rows are dropped rather than rejected — leaving a spare row
        // open and hitting save is normal.
        topics: form.topics.map((t) => t.trim()).filter(Boolean),
        ledBy: form.ledBy.trim() || null,
        wlWs: form.wlWs.trim() || null,
      }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["toolbox-meetings"] });
      setCreateOpen(false);
      setForm(EMPTY);
      // Straight into the detail view — the QR is the whole point of having
      // created it, and it is needed within seconds of the briefing starting.
      setOpenId(created.id);
    },
    onError: (e: unknown) =>
      toast({
        title: "Could not create",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
  });

  const remove = useMutation({
    mutationFn: deleteToolboxMeeting,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["toolbox-meetings"] });
      toast({ title: "Meeting deleted" });
    },
  });

  const openMeeting = meetings.find((m) => m.id === openId) ?? null;

  return (
    <div className="p-6 space-y-5 max-w-[1400px] mx-auto">
      <div className="flex items-center gap-2.5 flex-wrap">
        <Users className="w-5 h-5 text-primary" />
        <h1 className="font-display text-[22px] font-bold uppercase tracking-[0.16em] leading-none">
          Toolbox Meeting
        </h1>
        <Button
          size="sm"
          className="ml-auto gap-1.5"
          onClick={() => {
            setForm(EMPTY);
            setCreateOpen(true);
          }}
        >
          <Plus className="w-3.5 h-3.5" /> Register Toolbox Meeting
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground py-10 text-center">Loading…</p>
      ) : meetings.length === 0 ? (
        <div className="border rounded-lg p-10 text-center text-muted-foreground text-sm">
          <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p>No toolbox meetings recorded yet.</p>
        </div>
      ) : (
        <div className="border rounded-lg divide-y">
          {meetings.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <button
                className="flex-1 text-left min-w-0"
                onClick={() => setOpenId(m.id)}
              >
                <p className="text-sm font-medium truncate">{meetingTitle(m)}</p>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {m.topics.join(" · ") || "No topics recorded"}
                </p>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="secondary" className="gap-1">
                  <Users className="w-3 h-3" />
                  {m.attendees.length}
                </Badge>
                {m.photos.length > 0 && (
                  <Badge variant="secondary" className="gap-1">
                    <ImageIcon className="w-3 h-3" />
                    {m.photos.length}
                  </Badge>
                )}
                {m.attendanceOpen && (
                  <Badge variant="default" className="gap-1">
                    <QrCode className="w-3 h-3" /> Open
                  </Badge>
                )}
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        `Delete "${meetingTitle(m)}"? Its attendance list and photos go with it.`,
                      )
                    ) {
                      remove.mutate(m.id);
                    }
                  }}
                  title="Delete meeting"
                  className="text-muted-foreground hover:text-destructive p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Register Toolbox Meeting</DialogTitle>
            <DialogDescription>
              Once saved you get a QR code for the crew to sign in with.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-1">
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input
                type="date"
                className="h-9"
                value={form.meetingDate}
                onChange={(e) => setForm({ ...form, meetingDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Time</Label>
              <Input
                className="h-9"
                placeholder="e.g. 0700"
                value={form.meetingTime}
                onChange={(e) => setForm({ ...form, meetingTime: e.target.value })}
              />
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="text-xs">Location</Label>
              <Input
                className="h-9"
                placeholder="e.g. Jetty 3 walkway"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label className="text-xs">Topics</Label>
              {form.topics.map((t, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground w-4 shrink-0 tabular-nums">
                    {i + 1}.
                  </span>
                  <Input
                    className="h-9"
                    placeholder={
                      i === 0 ? "What the briefing covered" : "Another topic"
                    }
                    value={t}
                    onChange={(e) => {
                      const next = [...form.topics];
                      next[i] = e.target.value;
                      setForm({ ...form, topics: next });
                    }}
                  />
                  {form.topics.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          topics: form.topics.filter((_, j) => j !== i),
                        })
                      }
                      className="text-muted-foreground hover:text-destructive shrink-0"
                      title="Remove topic"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={() => setForm({ ...form, topics: [...form.topics, ""] })}
              >
                <Plus className="w-3 h-3" /> Add topic
              </Button>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Led By</Label>
              <Input
                className="h-9"
                value={form.ledBy}
                onChange={(e) => setForm({ ...form, ledBy: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">WL / WS</Label>
              <Input
                className="h-9"
                placeholder="Work leader / supervisor"
                value={form.wlWs}
                onChange={(e) => setForm({ ...form, wlWs: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !form.topics.some((t) => t.trim()) ||
                !form.meetingDate ||
                create.isPending
              }
              onClick={() => create.mutate()}
            >
              {create.isPending ? "Saving…" : "Save & show QR"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {openMeeting && (
        <MeetingDetail
          meeting={openMeeting}
          isRefreshing={isFetching}
          onRefresh={() => refetch()}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}
