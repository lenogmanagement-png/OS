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

const GRADIENTS: Record<TaskCategory["color"], string> = {
  purple: "from-indigo-500 to-purple-600",
  blue: "from-sky-400 to-cyan-400",
  pink: "from-fuchsia-500 to-rose-500",
  orange: "from-orange-400 to-amber-400",
  emerald: "from-emerald-500 to-teal-500",
  rose: "from-rose-500 to-pink-500",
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
    <div className="p-6 space-y-5 max-w-[1900px] mx-auto">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold">Personal Workspace</h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {totalDue > 0
              ? `${totalDue} item${totalDue === 1 ? "" : "s"} waiting on you`
              : "Nothing waiting on you right now"}
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="flex items-center gap-1.5 text-xs border border-border rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted transition-colors"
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
            <div key={i} className="h-28 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div className="border border-dashed border-border rounded-xl p-12 text-center">
          <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            No task categories apply to your account yet.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {categories.map((c) => {
            const Icon = ICONS[c.icon];
            const isOpen = expanded === c.key;
            return (
              <button
                key={c.key}
                onClick={() => setExpanded(isOpen ? null : c.key)}
                className={`text-left rounded-xl p-5 bg-gradient-to-br ${GRADIENTS[c.color]} text-white shadow-sm transition-transform hover:-translate-y-0.5 relative overflow-hidden ${isOpen ? "ring-2 ring-offset-2 ring-primary" : ""}`}
              >
                <Icon className="absolute -right-2 -bottom-2 w-16 h-16 opacity-20" />
                <p className="text-3xl font-extrabold">{c.count}</p>
                <p className="text-xs font-semibold uppercase tracking-wide mt-1 opacity-95">
                  {c.label}
                </p>
                {c.count > 0 && (
                  <ChevronDown
                    className={`w-4 h-4 absolute top-4 right-4 transition-transform opacity-80 ${isOpen ? "rotate-180" : ""}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {activeCategory && (
        <div className="border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-muted/40 border-b border-border">
            <p className="text-sm font-semibold">
              {activeCategory.label} ({activeCategory.count})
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
                    className="border-b border-border/60 last:border-0 hover:bg-muted/20 cursor-pointer"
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
