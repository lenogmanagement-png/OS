import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import { fetchCurrentUser, loginUser, logoutUser, AuthApiError, type PublicUser } from "@/lib/auth-api";

type AuthStatus = "checking" | "signed-out" | "signed-in";

interface AuthContextValue {
  user: PublicUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<"approved" | "pending" | "rejected">;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("checking");

  const refresh = useCallback(async () => {
    try {
      const { user } = await fetchCurrentUser();
      setUser(user);
      setStatus("signed-in");
    } catch (err) {
      setUser(null);
      setStatus("signed-out");
      if (!(err instanceof AuthApiError && err.status === 401)) {
        console.error("Failed to load current user", err);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await loginUser(email, password);
    if (result.status === "approved") {
      setUser(result.user);
      setStatus("signed-in");
    }
    return result.status;
  }, []);

  const logout = useCallback(async () => {
    await logoutUser();
    setUser(null);
    setStatus("signed-out");
  }, []);

  return (
    <AuthContext.Provider value={{ user, status, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
