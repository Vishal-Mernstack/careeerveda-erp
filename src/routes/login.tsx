import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { getSessionProfile, loginFn } from "@/lib/backend/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

export const Route = createFileRoute("/login")({
  beforeLoad: async () => {
    const profile = await getSessionProfile();
    if (profile?.active) throw redirect({ to: "/" });
  },
  component: LoginPage,
});

function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await loginFn({
        data: { email, password, ...(mfaRequired && otp ? { otp } : {}) },
      });
      // A proxy/WAF rejection or other non-enveloped response can resolve to
      // undefined instead of throwing. Fail with a readable message rather than
      // letting the `in` check below raise "cannot use 'in' in undefined".
      if (!result || typeof result !== "object") {
        throw new Error("Sign-in could not be completed. Please refresh and try again.");
      }
      // A correct password on an MFA-protected account returns a challenge
      // instead of a session. Only then is the authenticator field shown.
      if ("mfaRequired" in result && result.mfaRequired) {
        setMfaRequired(true);
        setOtp("");
        return;
      }
      window.location.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  function useDifferentAccount() {
    setMfaRequired(false);
    setOtp("");
    setPassword("");
    setError(null);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-md border-slate-200 shadow-sm">
        <CardHeader className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-800">
            Internal System
          </div>
          <CardTitle className="text-2xl text-slate-950">Team Task & EOD</CardTitle>
          <CardDescription>
            {mfaRequired
              ? "Enter the 6-digit code from your authenticator app to finish signing in."
              : "Sign in to your private workspace. Work is visible only to you and Super Admin unless explicitly shared."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            {mfaRequired ? (
              <>
                <p className="text-sm text-slate-600">
                  Signing in as <span className="font-medium text-slate-900">{email}</span>
                </p>
                <div className="space-y-2">
                  <Label htmlFor="otp">Authenticator code</Label>
                  <Input
                    id="otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    pattern="[0-9]{6}"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                    placeholder="6-digit code"
                    required
                  />
                  <p className="text-xs text-slate-500">
                    Open Google Authenticator and enter the current code for this account.
                  </p>
                </div>
                <Button
                  type="submit"
                  className="w-full bg-blue-900 hover:bg-blue-800"
                  disabled={loading || otp.length !== 6}
                >
                  {loading ? "Verifying..." : "Verify code"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={useDifferentAccount}
                  disabled={loading}
                >
                  Use a different account
                </Button>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full bg-blue-900 hover:bg-blue-800"
                  disabled={loading}
                >
                  {loading ? "Signing in..." : "Sign in"}
                </Button>
              </>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
