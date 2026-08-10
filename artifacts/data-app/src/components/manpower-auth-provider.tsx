import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import {
  fetchCurrentManpowerUser,
  manpowerLogin,
  manpowerLogout,
  ManpowerAuthApiError,
  type ManpowerUser,
} from "@/lib/manpower-auth-api";

type ManpowerAuthStatus = "checking" | "signed-out" | "signed-in";

interface ManpowerAuthContextValue {
  user: ManpowerUser | null;
  status: ManpowerAuthStatus;
  login: (idName: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const ManpowerAuthContext = createContext<ManpowerAuthContextValue | null>(
  null,
);

export function ManpowerAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ManpowerUser | null>(null);
  const [status, setStatus] = useState<ManpowerAuthStatus>("checking");

  const refresh = useCallback(async () => {
    try {
      const { user } = await fetchCurrentManpowerUser();
      setUser(user);
      setStatus("signed-in");
    } catch (err) {
      setUser(null);
      setStatus("signed-out");
      if (!(err instanceof ManpowerAuthApiError && err.status === 401)) {
        console.error("Failed to load current manpower user", err);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (idName: string, password: string) => {
    const { user } = await manpowerLogin(idName, password);
    setUser(user);
    setStatus("signed-in");
    return true;
  }, []);

  const logout = useCallback(async () => {
    await manpowerLogout();
    setUser(null);
    setStatus("signed-out");
  }, []);

  return (
    <ManpowerAuthContext.Provider
      value={{ user, status, login, logout, refresh }}
    >
      {children}
    </ManpowerAuthContext.Provider>
  );
}

export function useManpowerAuth(): ManpowerAuthContextValue {
  const ctx = useContext(ManpowerAuthContext);
  if (!ctx)
    throw new Error(
      "useManpowerAuth must be used within a ManpowerAuthProvider",
    );
  return ctx;
}
