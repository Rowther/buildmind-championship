"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { ErrorNote } from "@/components/ui";

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<"request" | "reset" | "done">("request");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api<{ ok: boolean; reset_token?: string | null }>("/auth/password/forgot", {
        method: "POST",
        body: { email },
      });
      if (res.reset_token) {
        setToken(res.reset_token);
        setNotice("Development mode: reset token pre-filled below (email delivery is not configured yet).");
      } else {
        setNotice("If an account exists for that email, a reset token has been issued.");
      }
      setStep("reset");
    } catch (err: any) {
      setError(err.message || "Request failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/password/reset", {
        method: "POST",
        body: { token, new_password: newPassword },
      });
      setStep("done");
    } catch (err: any) {
      setError(err.message || "Reset failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-ivory p-6">
      <div className="card w-full max-w-md p-7">
        <p className="text-lg font-semibold tracking-tight">BuildMind</p>
        <h2 className="mt-3 text-xl font-semibold">Reset your password</h2>

        {step === "request" && (
          <form onSubmit={requestReset} className="mt-4 space-y-4">
            <p className="text-sm text-muted">Enter your account email to generate a password reset token.</p>
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                required
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.ae"
              />
            </div>
            {error && <ErrorNote>{error}</ErrorNote>}
            <button type="submit" className="btn btn-primary w-full" disabled={busy}>
              {busy ? "Requesting…" : "Request reset token"}
            </button>
          </form>
        )}

        {step === "reset" && (
          <form onSubmit={confirmReset} className="mt-4 space-y-4">
            {notice && <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-xs text-muted">{notice}</p>}
            <div>
              <label className="label" htmlFor="token">Reset token</label>
              <input
                id="token"
                required
                className="input"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="paste reset token"
              />
            </div>
            <div>
              <label className="label" htmlFor="newPassword">New password (min 10 characters)</label>
              <input
                id="newPassword"
                type="password"
                required
                minLength={10}
                className="input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••••"
              />
            </div>
            {error && <ErrorNote>{error}</ErrorNote>}
            <button type="submit" className="btn btn-primary w-full" disabled={busy}>
              {busy ? "Updating…" : "Set new password"}
            </button>
          </form>
        )}

        {step === "done" && (
          <div className="mt-4 space-y-4">
            <p className="rounded-lg border border-line bg-ivory px-3 py-2 text-sm">
              Your password has been updated. You can now sign in.
            </p>
            <Link href="/login" className="btn btn-primary inline-flex w-full justify-center">
              Go to sign in
            </Link>
          </div>
        )}

        <p className="mt-4 text-center text-xs text-muted">
          <Link href="/login" className="underline">Back to sign in</Link>
        </p>
      </div>
    </main>
  );
}
