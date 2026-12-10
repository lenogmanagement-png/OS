import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Bell, AlertTriangle, AlertCircle } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { listNotifications } from "@/lib/process-ownership-api";

/**
 * Roughly four items tall, then it scrolls.
 *
 * A height rather than a count, because the items aren't a fixed size — a
 * long title wraps to two lines. The value is four average items; a list of
 * unusually tall ones will show the fourth part-cut, which is a fair cue
 * that there is more below.
 */
const ITEM_LIST_MAX_H = "max-h-[15.5rem] overflow-y-auto";

/**
 * Outstanding actions for the modules the signed-in user owns.
 *
 * The list is derived server-side on every read, so there is nothing to mark
 * as read: an item is present exactly while the condition that raised it is
 * still true. That also means a stale badge is impossible — it refetches on
 * an interval and whenever the window regains focus.
 */
export function NotificationBell() {
  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: listNotifications,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    // A user who owns nothing still gets an empty bell rather than an error.
    retry: false,
  });

  const items = data?.items ?? [];
  const critical = items.filter((i) => i.severity === "critical").length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          data-tour="header-notifications"
          className="relative p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          title={
            items.length
              ? `${items.length} item${items.length === 1 ? "" : "s"} need attention`
              : "Nothing needs attention"
          }
        >
          <Bell className="h-3.5 w-3.5" />
          {items.length > 0 && (
            <span
              className={cn(
                "absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-[3px] rounded-full",
                "text-[9px] font-bold leading-[14px] text-center text-white tabular-nums",
                critical > 0 ? "bg-destructive" : "bg-amber-600",
              )}
            >
              {items.length > 9 ? "9+" : items.length}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      {/* The panel itself doesn't scroll — the header stays put and only the
          list below it moves. See ITEM_LIST_MAX_H for the cut-off. */}
      <DropdownMenuContent
        align="end"
        className="w-80 max-h-[70vh] overflow-hidden"
      >
        <DropdownMenuLabel className="text-xs">
          Action needed
          {data && (
            <span className="block text-[10px] font-normal text-muted-foreground">
              {data.modules.length === 0
                ? "You don't own a module yet."
                : `Across ${data.modules.length} module${data.modules.length === 1 ? "" : "s"} you own.`}
            </span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            Nothing needs your attention.
          </p>
        )}
        <div className={items.length > 0 ? ITEM_LIST_MAX_H : undefined}>
          {items.map((i) => {
            const body = (
              <span className="flex items-start gap-2">
                {i.severity === "critical" ? (
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-destructive" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                )}
                <span className="min-w-0">
                  <span className="block text-[11px] font-medium leading-snug">
                    {i.title}
                  </span>
                  <span className="block text-[10px] text-muted-foreground leading-snug">
                    {i.detail}
                  </span>
                  <span className="block text-[9px] uppercase tracking-wide text-muted-foreground mt-0.5">
                    {i.moduleLabel}
                    {!i.href && " · needs a super admin"}
                  </span>
                </span>
              </span>
            );
            // No href means the page that fixes it is super-admin-only and this
            // viewer isn't one — still worth telling them, but a link they'd
            // bounce off is worse than none.
            return i.href ? (
              <Link
                key={i.id}
                href={i.href}
                className="block px-2 py-2 rounded-sm hover:bg-muted focus:bg-muted outline-none"
              >
                {body}
              </Link>
            ) : (
              <div key={i.id} className="block px-2 py-2 rounded-sm">
                {body}
              </div>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
