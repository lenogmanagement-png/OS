import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { formatDistanceToNow, format } from "date-fns";
import {
  History,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  FileText,
  ClipboardList,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

type Activity = {
  id: number;
  entityType: string;
  entityId: number | null;
  entityLabel: string | null;
  action: string;
  summary: string | null;
  actor: string | null;
  createdAt: string;
};

const ACTION_STYLE: Record<
  string,
  { icon: any; ring: string; chip: string; label: string }
> = {
  created: {
    icon: Plus,
    ring: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
    label: "Created",
  },
  updated: {
    icon: Pencil,
    ring: "bg-blue-400/15 text-blue-600 dark:text-blue-400",
    chip: "bg-blue-400/15 text-blue-600 dark:text-blue-400 border-blue-400/30",
    label: "Updated",
  },
  deleted: {
    icon: Trash2,
    ring: "bg-red-500/15 text-red-600 dark:text-red-400",
    chip: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
    label: "Deleted",
  },
};

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return format(d, "EEEE, MMM d, yyyy");
}

export default function ActivityPage() {
  const { data, isLoading, refetch, isFetching } = useQuery<Activity[]>({
    queryKey: ["activity"],
    queryFn: async () => {
      const r = await fetch("/api/activity?limit=150");
      if (!r.ok) throw new Error("Failed to load activity");
      return r.json();
    },
  });

  const groups: { label: string; items: Activity[] }[] = [];
  (data ?? []).forEach((a) => {
    const label = dayLabel(a.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(a);
    else groups.push({ label, items: [a] });
  });

  return (
    <div className="p-6 space-y-5 max-w-[1800px] mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-bold">Activity Log</h1>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            A running history of every contract and SRF change.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => refetch()}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : !data || data.length === 0 ? (
        <div className="bg-card border rounded-xl p-12 text-center">
          <History className="w-10 h-10 mx-auto mb-3 text-muted-foreground/30" />
          <p className="text-sm font-medium">No activity yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Create or edit a contract or SRF and it will show up here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.label}>
              <h2 className="text-[11px] uppercase tracking-widest font-semibold text-muted-foreground mb-3 px-1">
                {g.label}
              </h2>
              <div className="bg-card border rounded-xl divide-y">
                {g.items.map((a) => {
                  const style = ACTION_STYLE[a.action] ?? ACTION_STYLE.updated;
                  const Icon = style.icon;
                  const EntityIcon =
                    a.entityType === "srf" ? ClipboardList : FileText;
                  const clickable =
                    a.action !== "deleted" && a.entityId != null;
                  const inner = (
                    <div className="flex items-start gap-3 px-4 py-3 hover:bg-muted/20 transition-colors">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${style.ring}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${style.chip}`}
                          >
                            {style.label}
                          </span>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <EntityIcon className="w-3 h-3" />
                            {a.entityType === "srf" ? "SRF" : "Contract"}
                          </span>
                          <span className="text-xs text-muted-foreground/60 ml-auto shrink-0">
                            {formatDistanceToNow(new Date(a.createdAt), {
                              addSuffix: true,
                            })}
                          </span>
                        </div>
                        <p className="text-sm mt-1 truncate">
                          {a.summary ||
                            `${a.entityLabel ?? "Record"} ${a.action}`}
                        </p>
                      </div>
                    </div>
                  );
                  return clickable ? (
                    <Link
                      key={a.id}
                      href={
                        a.entityType === "srf"
                          ? `/contracts/${a.entityId}/edit`
                          : `/contracts/${a.entityId}`
                      }
                      className="block"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div key={a.id}>{inner}</div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
