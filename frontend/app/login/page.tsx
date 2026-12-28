"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { ErrorNote } from "@/components/ui";

export default function LoginPage() {
  const { login, user, ready } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waking, setWaking] = useState(false);
  const [bootstrapped, setBootstrapped] = useState<boolean | null>(null);

  useEffect(() => {
    const clearFields = () => {
      setEmail("");
      setPassword("");
      setError(null);
    };
    clearFields();
    window.addEventListener("pageshow", clearFields);
    return () => window.removeEventListener("pageshow", clearFields);
  }, []);

  useEffect(() => {
    if (ready && user) router.replace("/dashboard");
  }, [ready, user, router]);

  useEffect(() => {
    api<{ bootstrapped: boolean }>("/auth/bootstrap-status")
      .then((r) => setBootstrapped(r.bootstrapped))
      .catch(() => setBootstrapped(null));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setWaking(false);
    const wakeTimer = window.setTimeout(() => setWaking(true), 2500);
    try {
      await login(email, password);
      router.replace("/dashboard");
    } catch (err: any) {
      setPassword("");
      setError(err.message || "Login failed");
    } finally {
      window.clearTimeout(wakeTimer);
      setWaking(false);
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-arctic-deep p-12 text-white lg:flex">
        <div>
          <p className="text-lg font-semibold tracking-tight">BuildMind</p>
          <p className="mt-1 text-sm text-arctic">
            AI construction intelligence for the UAE built environment.
          </p>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl font-semibold leading-snug">
            Every project remembers what was built, agreed and approved.
          </h1>
          <p className="mt-4 text-sm text-arctic">
            Isolated project brains, specialist AI agents, governed approvals and commercial
            control — inside one workspace.
          </p>
        </div>
        <p className="text-xs text-arctic/80">
          Marina Tower · Interim Payment Certificate reconciliation · WIR evidence
        </p>
      </div>

      <div className="flex items-center justify-center p-8">
        <form onSubmit={submit} autoComplete="off" className="card w-full max-w-sm p-7">
          <h2 className="text-xl font-semibold">Sign in</h2>
          <p className="mt-1 text-sm text-muted">Use your BuildMind account.</p>

          {bootstrapped === false && (
            <p className="mt-4 rounded-lg bg-arctic/30 px-3 py-2 text-xs text-arctic-deep">
              No account exists yet.{" "}
              <Link href="/register" className="font-semibold underline">
                Create the first organization
              </Link>
              .
            </p>
          )}

          <div className="mt-5 space-y-4">
            <div>
              <label className="label" htmlFor="email">
                Email
              </label>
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
            <div>
              <label className="label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                className="input"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
              />
            </div>
          </div>

          {error && (
            <div className="mt-4">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}

          <button type="submit" className="btn btn-primary mt-5 w-full" disabled={busy}>
            {busy ? (waking ? "Waking server…" : "Signing in…") : "Sign in"}
          </button>
          {waking && (
            <p className="mt-2 text-center text-[11px] text-muted">
              Free-tier backend is waking from sleep (~15–30s on first load). Please hold on.
            </p>
          )}

          <div className="mt-5 rounded-xl border border-line bg-ivory/70 p-3.5 text-xs">
            <p className="font-semibold text-ink">Championship Demo Accounts</p>
            <div className="mt-2 space-y-1.5">
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-lg border border-line bg-white px-2.5 py-1.5 text-left hover:bg-arctic/15"
                onClick={() => {
                  setEmail("demo@buildmind.dev");
                  setPassword("BuildMind123!");
                }}
              >
                <span className="font-medium text-ink">Owner / Admin</span>
                <span className="font-mono text-[11px] text-muted">demo@buildmind.dev</span>
              </button>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-lg border border-line bg-white px-2.5 py-1.5 text-left hover:bg-arctic/15"
                onClick={() => {
                  setEmail("qs@buildmind.dev");
                  setPassword("BuildMind123!");
                }}
              >
                <span className="font-medium text-ink">Quantity Surveyor</span>
                <span className="font-mono text-[11px] text-muted">qs@buildmind.dev</span>
              </button>
            </div>
            <p className="mt-2 text-[10px] text-muted">Click a role to autofill demo credentials.</p>
          </div>

          <p className="mt-4 text-center text-xs text-muted">
            <Link href="/forgot-password" className="underline">
              Forgot password?
            </Link>
            {" · "}
            <Link href="/register" className="underline">
              Register with an invitation
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
