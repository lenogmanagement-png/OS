import { useState } from "react";
import { useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/auth-provider";
import {
  AuthApiError,
  devLogin,
  fetchDevLoginConfig,
  fetchSsoConfig,
  ssoStartUrl,
} from "@/lib/auth-api";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

// Why a Lenog sign-in bounced back here — the `sso_error` values the server's
// /auth/sso/callback redirects with.
const SSO_ERRORS: Record<string, string> = {
  expired: "Sign-in took too long to complete. Try again.",
  failed: "Sign-in through Lenog didn't complete. Try again.",
  unavailable: "Lenog can't be reached right now. Try again shortly.",
  unverified:
    "Lenog didn't confirm your email address, so this system can't match you to an account. Contact your admin.",
  conflict:
    "This account is already linked to a different Lenog login. Contact a super admin.",
  no_access:
    "Your Lenog account hasn't been given access to this system. Ask a Lenog superadmin to grant it.",
};

/**
 * Sign-in is only through Lenog: there is no password here. The person's
 * Lenog email picks their account in this system, and that account's role
 * and module access decide what they see.
 *
 * Deliberately a button rather than an automatic redirect. Signing out lands
 * here, and Lenog signs an already-signed-in person straight back in — an
 * automatic redirect would make signing out impossible.
 */
export default function Login() {
  const search = useSearch();
  const ssoErrorKey = new URLSearchParams(search).get("sso_error");
  const ssoError = ssoErrorKey ? (SSO_ERRORS[ssoErrorKey] ?? SSO_ERRORS.failed) : null;
  const { data: sso, isLoading } = useQuery({
    queryKey: ["sso-config"],
    queryFn: fetchSsoConfig,
    staleTime: Infinity,
  });

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background bg-[radial-gradient(900px_480px_at_50%_-10%,hsl(var(--primary)/0.14),transparent_70%),radial-gradient(700px_400px_at_100%_100%,hsl(var(--primary)/0.07),transparent_70%)]">
      <Card className="w-full max-w-sm border-border/60 bg-card/85 backdrop-blur-xl shadow-2xl shadow-primary/10">
        <CardHeader className="items-center text-center">
          <img src={logoUrl} alt="Lenog" className="h-10 mb-2 object-contain rounded-lg" />
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Lenog Operation Department System</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? null : sso?.enabled ? (
            <Button
              type="button"
              className="w-full"
              onClick={() => window.location.assign(ssoStartUrl())}
            >
              Sign in with Lenog
            </Button>
          ) : (
            <p className="text-sm text-destructive">
              Lenog sign-in isn't configured on this server, so nobody can sign
              in. Contact your admin.
            </p>
          )}
          {ssoError && <p className="text-sm text-destructive">{ssoError}</p>}
          <DevSignIn />
          {sso?.portalUrl && (
            <Button asChild variant="outline" className="w-full">
              <a href={sso.portalUrl}>Go to Lenog</a>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Workspace-preview only: Lenog won't send people back to the preview, so the
 * developer signs in with a passcode as the account named in DEV_LOGIN_EMAIL.
 * The server reports it disabled on the published site, so this renders
 * nothing there.
 */
function DevSignIn() {
  const { refresh } = useAuth();
  const { data } = useQuery({
    queryKey: ["dev-login-config"],
    queryFn: fetchDevLoginConfig,
    staleTime: Infinity,
    retry: false,
  });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data?.enabled) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await devLogin(code);
      await refresh();
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border border-dashed p-3">
      <p className="text-xs font-medium">Development preview sign-in</p>
      <Input
        type="password"
        autoComplete="off"
        placeholder="Developer passcode"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <Button type="submit" variant="outline" className="w-full" disabled={busy || !code}>
        {busy ? "Signing in…" : "Sign in (development)"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}
