import { useState } from "react";
import { useLocation, useSearch, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/components/auth-provider";
import { AuthApiError, fetchSsoConfig, ssoStartUrl } from "@/lib/auth-api";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

// Why a portal sign-in bounced back here — the `sso_error` values the server's
// /auth/sso/callback redirects with.
const SSO_ERRORS: Record<string, string> = {
  expired: "Sign-in took too long to complete. Try again.",
  failed:
    "Sign-in through the company portal didn't complete. Try again, or use your password below.",
  unavailable:
    "The company portal can't be reached right now. Use your password below, or try again shortly.",
  unverified:
    "The company portal didn't confirm your email address, so this system can't match you to an account. Contact your admin.",
  conflict:
    "This account is already linked to a different company portal login. Contact a super admin.",
  no_access:
    "Your Lenog account hasn't been given access to this system. Ask a Lenog superadmin to grant it.",
};

export default function Login() {
  const { login } = useAuth();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const ssoErrorKey = new URLSearchParams(search).get("sso_error");
  const ssoError = ssoErrorKey ? (SSO_ERRORS[ssoErrorKey] ?? SSO_ERRORS.failed) : null;
  const { data: sso } = useQuery({
    queryKey: ["sso-config"],
    queryFn: fetchSsoConfig,
    staleTime: Infinity,
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const outcome = await login(email, password);
      if (outcome === "approved") {
        setLocation("/");
      } else if (outcome === "pending") {
        setLocation("/account-status?status=pending");
      } else {
        setLocation("/account-status?status=rejected");
      }
    } catch (err) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "Something went wrong. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <img src={logoUrl} alt="Lenog" className="h-10 mb-2 object-contain" />
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Lenog Operation Department System</CardDescription>
        </CardHeader>
        {sso?.enabled && (
          <CardContent className="space-y-3 pb-0">
            <Button
              type="button"
              className="w-full"
              onClick={() => window.location.assign(ssoStartUrl())}
            >
              Sign in with company portal
            </Button>
            {ssoError && <p className="text-sm text-destructive">{ssoError}</p>}
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <div className="h-px flex-1 bg-border" />
              or use your password
              <div className="h-px flex-1 bg-border" />
            </div>
          </CardContent>
        )}
        <form onSubmit={handleSubmit}>
          <CardContent className={sso?.enabled ? "space-y-4 pt-3" : "space-y-4"}>
            <div className="space-y-2">
              <Label htmlFor="email">Work email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
          <CardFooter className="flex flex-col gap-3">
            <Button
              type="submit"
              variant={sso?.enabled ? "outline" : "default"}
              className="w-full"
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setLocation("/reset-password")}
            >
              Reset password
            </Button>
            <p className="text-sm text-muted-foreground">
              No account yet?{" "}
              <Link href="/register" className="underline underline-offset-2">
                Request access
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
