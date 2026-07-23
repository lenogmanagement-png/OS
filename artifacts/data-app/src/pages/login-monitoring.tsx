import { useEffect, useState } from "react";
import { Clock, AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type SummaryUser = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  department: string | null;
  lastLogin: string | null;
  daysSinceLastLogin: number | null;
  isStale: boolean;
};

type DailyUser = {
  id: number;
  firstName: string;
  lastName: string;
  checkIns: Record<string, string | null>;
};

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-MY", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
function fmtDateTime(iso: string | null): string {
  if (!iso) return "Never logged in";
  return new Date(iso).toLocaleString("en-MY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function fmtDayLabel(dateKey: string): string {
  const d = new Date(dateKey + "T00:00:00");
  return d.toLocaleDateString("en-MY", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

export default function LoginMonitoring() {
  const [summary, setSummary] = useState<{
    staleAfterDays: number;
    users: SummaryUser[];
  } | null>(null);
  const [daily, setDaily] = useState<{
    dates: string[];
    users: DailyUser[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setLoadError(null);
    try {
      const [sRes, dRes] = await Promise.all([
        fetch("/api/auth/login-logs/summary"),
        fetch("/api/auth/login-logs/daily?days=14"),
      ]);
      if (!sRes.ok || !dRes.ok) {
        const body = await (sRes.ok ? dRes : sRes).json().catch(() => null);
        setLoadError(
          body?.error || `Request failed (${sRes.status}/${dRes.status})`,
        );
        return;
      }
      setSummary(await sRes.json());
      setDaily(await dRes.json());
    } catch {
      setLoadError("Failed to load — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const staleUsers = (summary?.users ?? []).filter((u) => u.isStale);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Clock className="w-5 h-5 text-primary" />
            Login Monitoring
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Every account is tracked here — flagged in red once it's been{" "}
            {summary?.staleAfterDays ?? 7}+ days since their last login.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} className="gap-1.5">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </Button>
      </div>

      {loadError ? (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800">
          {loadError}
        </div>
      ) : loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <>
          {staleUsers.length > 0 && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                <span className="font-semibold">{staleUsers.length}</span>{" "}
                account{staleUsers.length === 1 ? "" : "s"} haven't logged in
                for {summary?.staleAfterDays}+ days:{" "}
                {staleUsers
                  .map((u) => `${u.firstName} ${u.lastName}`)
                  .join(", ")}
              </p>
            </div>
          )}

          {/* Last-login summary */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b bg-muted/30">
              <h2 className="text-sm font-semibold">Last Login per User</h2>
            </div>
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                    Name
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                    Department
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                    Last Login
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground">
                    Days Since
                  </th>
                </tr>
              </thead>
              <tbody>
                {(summary?.users ?? [])
                  .slice()
                  .sort(
                    (a, b) =>
                      (b.daysSinceLastLogin ?? 9999) -
                      (a.daysSinceLastLogin ?? 9999),
                  )
                  .map((u) => (
                    <tr
                      key={u.id}
                      className={`border-t border-border ${u.isStale ? "bg-red-50/60" : ""}`}
                    >
                      <td className="px-4 py-2 font-medium">
                        {u.firstName} {u.lastName}
                      </td>
                      <td className="px-4 py-2 text-muted-foreground">
                        {u.department || "—"}
                      </td>
                      <td
                        className={`px-4 py-2 ${u.isStale ? "text-red-700 font-medium" : ""}`}
                      >
                        {fmtDateTime(u.lastLogin)}
                      </td>
                      <td
                        className={`px-4 py-2 ${u.isStale ? "text-red-700 font-medium" : "text-muted-foreground"}`}
                      >
                        {u.daysSinceLastLogin == null
                          ? "—"
                          : `${u.daysSinceLastLogin}d`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {/* Daily check-in time grid */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b bg-muted/30">
              <h2 className="text-sm font-semibold">
                Daily Check-In Time (last 14 days)
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                First login time each day — blank means no login that day.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="text-sm whitespace-nowrap">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-medium text-muted-foreground sticky left-0 bg-muted/50">
                      Name
                    </th>
                    {(daily?.dates ?? []).map((d) => (
                      <th
                        key={d}
                        className="px-3 py-2 text-center text-[10px] font-medium text-muted-foreground"
                      >
                        {fmtDayLabel(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(daily?.users ?? []).map((u) => (
                    <tr key={u.id} className="border-t border-border">
                      <td className="px-4 py-2 font-medium sticky left-0 bg-card">
                        {u.firstName} {u.lastName}
                      </td>
                      {(daily?.dates ?? []).map((d) => {
                        const t = u.checkIns[d];
                        return (
                          <td
                            key={d}
                            className={`px-3 py-2 text-center text-xs ${t ? "text-foreground" : "text-muted-foreground/40"}`}
                          >
                            {fmtTime(t)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
