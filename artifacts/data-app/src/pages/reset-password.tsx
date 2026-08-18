import { useState } from "react";
import { useLocation, Link } from "wouter";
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
import { CheckCircle2, Clock, KeyRound } from "lucide-react";
import {
  startPasswordReset,
  completePasswordReset,
  AuthApiError,
} from "@/lib/auth-api";
import logoUrl from "@assets/logo_lenog_1783142058982.jpeg";

/**
 * Staff password reset, gated on a super admin.
 *
 * "email" → the person enters their work email. If no reset has been
 * allowed for that account yet, the server just records the request and we
 * land on "pending", telling them to let a super admin know. Once the
 * super admin allows it in the Users module, the same email submission
 * comes back with a one-shot token and we move straight to "password",
 * where the new password is set.
 */
type Step = "email" | "pending" | "password" | "done";

export default function ResetPassword() {
  const [, setLocation] = useLocation();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const outcome = await startPasswordReset(email.trim());
      if (outcome.status === "allowed") {
        setToken(outcome.token);
        setStep("password");
      } else {
        setStep("pending");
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

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      await completePasswordReset(token, password);
      setStep("done");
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
          <CardTitle>Reset password</CardTitle>
          <CardDescription>
            {step === "password"
              ? "Choose a new password for your account."
              : "A super admin has to allow the reset before you can set a new password."}
          </CardDescription>
        </CardHeader>

        {step === "email" && (
          <form onSubmit={handleEmailSubmit}>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="reset-email">Work email</Label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Checking..." : "Continue"}
              </Button>
              <p className="text-sm text-muted-foreground">
                Remembered it?{" "}
                <Link
                  href="/login/staff"
                  className="underline underline-offset-2"
                >
                  Back to sign in
                </Link>
              </p>
            </CardFooter>
          </form>
        )}

        {step === "pending" && (
          <>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-50 dark:bg-amber-400/10 p-3">
                <Clock className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                <div className="text-sm">
                  <p className="font-medium text-amber-800 dark:text-amber-200">
                    Request recorded — please wait
                  </p>
                  <p className="text-muted-foreground mt-1">
                    Let a super admin know you're resetting your password. Once
                    they allow it in the Users module, come back here, enter
                    your work email again and you'll be able to set a new
                    password.
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setError(null);
                  setStep("email");
                }}
              >
                <KeyRound className="h-4 w-4 mr-1.5" /> Try again
              </Button>
              <Link
                href="/login/staff"
                className="text-sm text-muted-foreground underline underline-offset-2"
              >
                Back to sign in
              </Link>
            </CardFooter>
          </>
        )}

        {step === "password" && (
          <form onSubmit={handlePasswordSubmit}>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  At least 8 characters.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
            </CardContent>
            <CardFooter>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Saving..." : "Set new password"}
              </Button>
            </CardFooter>
          </form>
        )}

        {step === "done" && (
          <>
            <CardContent>
              <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-400/10 p-3">
                <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" />
                <div className="text-sm">
                  <p className="font-medium text-emerald-800 dark:text-emerald-200">
                    Password updated
                  </p>
                  <p className="text-muted-foreground mt-1">
                    You can sign in with your new password now. Any other
                    sessions you had open have been signed out.
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter>
              <Button
                className="w-full"
                onClick={() => setLocation("/login/staff")}
              >
                Go to sign in
              </Button>
            </CardFooter>
          </>
        )}
      </Card>
    </div>
  );
}
