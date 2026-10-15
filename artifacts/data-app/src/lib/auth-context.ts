import { createContext, useContext } from "react";
import type { PublicUser } from "@/lib/auth-api";

type AuthStatus = "checking" | "signed-out" | "signed-in" | "unavailable";
export interface AuthContextValue {
  user: PublicUser | null;
  status: AuthStatus;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

// Keep context identity independent of Fast Refresh updates to AuthProvider.
export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}

export type { AuthStatus };
