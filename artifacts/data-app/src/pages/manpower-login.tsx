import { useState } from "react";
import { useLocation } from "wouter";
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
import { useManpowerAuth } from "@/components/manpower-auth-provider";
import { ManpowerAuthApiError } from "@/lib/manpower-auth-api";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

// No CAPTCHA yet — deliberately deferred, see routes/manpowerAuth.ts on
// the backend for the same note.
export default function ManpowerLogin() {
  const { login } = useManpowerAuth();
  const [, setLocation] = useLocation();
  const [idName, setIdName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(idName, password);
      setLocation("/manpower");
    } catch (err) {
      setError(
        err instanceof ManpowerAuthApiError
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
          <CardTitle>Manpower Sign in</CardTitle>
          <CardDescription>Timesheet access — Lenog</CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="idName">ID Name</Label>
              <Input
                id="idName"
                type="text"
                autoComplete="username"
                required
                value={idName}
                onChange={(e) => setIdName(e.target.value)}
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
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
            <p className="text-xs text-muted-foreground text-center">
              Don't have an account? Ask your supervisor or HR to set one up for
              you.
            </p>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
