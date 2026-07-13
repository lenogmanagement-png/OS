import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  FileText,
  ClipboardList,
  HardHat,
  ClipboardCheck,
  Receipt,
  Wallet,
  Send,
  RefreshCw,
  ChevronDown,
} from "lucide-react";

type TaskItem = {
  id: number;
  srfReference: string | null;
  ctrNumber: string | null;
  description: string | null;
  daysWaiting: number;
};

type TaskCategory = {
  key: string;
  label: string;
  count: number;
  color: "purple" | "blue" | "pink" | "orange" | "emerald" | "rose";
  icon:
    | "approval"
    | "quotation"
    | "po"
    | "job"
    | "mcs"
    | "invoice"
    | "payment"
    | "submission";
  stage: number;
  items: TaskItem[];
};

const ICONS: Record<
  TaskCategory["icon"],
  React.ComponentType<{ className?: string }>
> = {
  approval: CheckCircle2,
  quotation: FileText,
  po: ClipboardList,
  job: HardHat,
  mcs: ClipboardCheck,
  invoice: Receipt,
  payment: Wallet,
  submission: Send,
};

const ICON_STYLES: Record<
  TaskCategory["color"],
  { chip: string; icon: string; accent: string }
> = {
  purple: {
    chip: "bg-indigo-50 dark:bg-indigo-500/10",
    icon: "text-indigo-600 dark:text-indigo-400",
    accent: "bg-indigo-500",
  },
  blue: {
    chip: "bg-sky-50 dark:bg-sky-500/10",
    icon: "text-sky-600 dark:text-sky-400",
    accent: "bg-sky-500",
  },
  pink: {
    chip: "bg-rose-50 dark:bg-rose-500/10",
    icon: "text-rose-600 dark:text-rose-400",
    accent: "bg-rose-500",
  },
  orange: {
    chip: "bg-amber-50 dark:bg-amber-500/10",
    icon: "text-amber-600 dark:text-amber-400",
    accent: "bg-amber-500",
  },
  emerald: {
    chip: "bg-emerald-50 dark:bg-emerald-500/10",
    icon: "text-emerald-600 dark:text-emerald-400",
    accent: "bg-emerald-500",
  },
  rose: {
    chip: "bg-pink-50 dark:bg-pink-500/10",
    icon: "text-pink-600 dark:text-pink-400",
    accent: "bg-pink-500",
  },
};

export default function PersonalWorkspace() {
  const [, setLocation] = useLocation();
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data, isLoading, refetch, isFetching } = useQuery<{
    categories: TaskCategory[];
  }>({
    queryKey: ["workspace-tasks"],
    queryFn: async () => {
      const r = await fetch("/api/workspace/tasks");
      if (!r.ok) throw new Error("Failed to load tasks");
      return r.json();
    },
  });

  const categories = data?.categories ?? [];
  const activeCategory = categories.find((c) => c.key === expanded);
  const totalDue = categories.reduce((s, c) => s + c.count, 0);

  return (
    <div className="p-6 space-y-6 max-w-[1900px] mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Personal Workspace
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {totalDue > 0
              ? `${totalDue} item${totalDue === 1 ? "" : "s"} waiting on you`
              : "Nothing waiting on you right now"}
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-1.5 text-xs font-medium border border-border rounded-lg px-3 py-1.5 text-muted-foreground bg-card hover:bg-muted transition-colors"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`}
          />{" "}
          Refresh
        </button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-32 rounded-xl border border-border bg-card animate-pulse"
            />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div className="border border-dashed border-border rounded-xl p-12 text-center bg-card">
          <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            No task categories apply to your account yet.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {categories.map((c) => {
            const Icon = ICONS[c.icon];
            const style = ICON_STYLES[c.color];
            const isOpen = expanded === c.key;
            return (
              <button
                key={c.key}
                onClick={() => setExpanded(isOpen ? null : c.key)}
                className={`text-left rounded-xl border bg-card p-5 shadow-sm transition-all hover:shadow-md relative overflow-hidden ${
                  isOpen
                    ? "border-primary ring-1 ring-primary/30"
                    : "border-border hover:border-primary/30"
                }`}
              >
                <span
                  className={`absolute top-0 left-0 right-0 h-0.5 ${style.accent} ${c.count > 0 ? "opacity-100" : "opacity-0"}`}
                />
                <div className="flex items-start justify-between">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center ${style.chip}`}
                  >
                    <Icon className={`w-4 h-4 ${style.icon}`} />
                  </div>
                  {c.count > 0 && (
                    <ChevronDown
                      className={`w-4 h-4 text-muted-foreground/60 transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  )}
                </div>
                <p className="text-3xl font-bold mt-3 tabular-nums tracking-tight">
                  {c.count}
                </p>
                <p className="text-xs font-medium text-muted-foreground mt-1">
                  {c.label}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {activeCategory && (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-sm">
          <div className="px-4 py-3 bg-muted/40 border-b border-border">
            <p className="text-sm font-semibold">
              {activeCategory.label}{" "}
              <span className="text-muted-foreground font-normal">
                ({activeCategory.count})
              </span>
            </p>
          </div>
          {activeCategory.items.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              Nothing here right now.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/20 text-xs text-muted-foreground">
                  <th className="text-left px-4 py-2 font-medium">
                    SRF Reference
                  </th>
                  <th className="text-left px-4 py-2 font-medium">
                    CTR Number
                  </th>
                  <th className="text-left px-4 py-2 font-medium">
                    Description
                  </th>
                  <th className="text-right px-4 py-2 font-medium">Waiting</th>
                </tr>
              </thead>
              <tbody>
                {activeCategory.items.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() =>
                      setLocation(
                        `/contracts/${item.id}?stage=${activeCategory.stage}`,
                      )
                    }
                    className="border-b border-border/60 last:border-0 hover:bg-muted/20 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5 font-medium text-primary">
                      {item.srfReference || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {item.ctrNumber || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground truncate max-w-[320px]">
                      {item.description || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right text-muted-foreground">
                      {item.daysWaiting === 0
                        ? "Today"
                        : `${item.daysWaiting}d`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
