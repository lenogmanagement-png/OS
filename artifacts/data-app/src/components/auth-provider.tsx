import { createContext, useContext, useState, useRef, useCallback, useEffect, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchCurrentUser, logoutUser, AuthApiError, type PublicUser } from "@/lib/auth-api";
import { resetRealtime } from "@/lib/realtime";

type AuthStatus = "checking" | "signed-out" | "signed-in" | "unavailable";
interface AuthContextValue {
  user: PublicUser | null;
  status: AuthStatus;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_CHANGE_KEY = "ops-auth-change";

// Only identity/authorization changes require discarding cached module data.
function permissionIdentity(user: PublicUser | null): string {
  return JSON.stringify(user && [user.id, user.status, user.role,
    user.moduleAccess, user.moduleViewOnly]);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("checking");
  const currentUser = useRef<PublicUser | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const generation = useRef(0);
  const queryClient = useQueryClient();

  const applyUser = useCallback((nextUser: PublicUser | null) => {
    if (permissionIdentity(currentUser.current) !== permissionIdentity(nextUser)) {
      // Cancel queries and discard cached data before another identity or
      // narrower permissions can render responses from the previous policy.
      queryClient.clear();
      resetRealtime();
    }
    currentUser.current = nextUser;
    setUser(nextUser);
    setStatus(nextUser ? "signed-in" : "signed-out");
  }, [queryClient]);

  const refresh = useCallback((): Promise<void> => {
    if (pending.current) return pending.current;
    const version = generation.current;
    const request = (async () => {
      try {
        const { user: nextUser } = await fetchCurrentUser();
        if (generation.current === version) applyUser(nextUser);
      } catch (err) {
        if (generation.current !== version) return;
        if (err instanceof AuthApiError && err.status === 401) {
          applyUser(null);
          return;
        }
        // A temporary network error is not a logout. Backend authorization
        // remains authoritative while a subsequent refresh retries.
        if (!currentUser.current) setStatus("unavailable");
        throw err;
      }
    })();
    pending.current = request;
    void request.finally(() => {
      if (pending.current === request) pending.current = null;
    }).catch(() => {});
    return request;
  }, [applyUser]);

  useEffect(() => {
    const recheck = () => { void refresh().catch(() => {}); };
    const whenVisible = () => {
      if (document.visibilityState === "visible") recheck();
    };
    recheck();
    window.addEventListener("focus", recheck);
    window.addEventListener("online", recheck);
    document.addEventListener("visibilitychange", whenVisible);
    const onStorage = (event: StorageEvent) => {
      if (event.key === AUTH_CHANGE_KEY) {
        generation.current++;
        pending.current = null;
        applyUser(null);
        recheck();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      generation.current++;
      pending.current = null;
      window.removeEventListener("focus", recheck);
      window.removeEventListener("online", recheck);
      document.removeEventListener("visibilitychange", whenVisible);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh, applyUser]);

  useEffect(() => {
    if (status !== "signed-in") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh().catch(() => {});
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [status, refresh]);

  const logout = useCallback(async () => {
    // Invalidate a /me response that started before logout.
    generation.current++;
    pending.current = null;
    await logoutUser();
    generation.current++;
    pending.current = null;
    applyUser(null);
    try { localStorage.setItem(AUTH_CHANGE_KEY, String(Date.now())); } catch { /* optional cross-tab signal */ }
  }, [applyUser]);

  return <AuthContext.Provider key={permissionIdentity(user)} value={{ user, status, logout, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
