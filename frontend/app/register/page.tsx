"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, setToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ErrorNote } from "@/components/ui";

type Mode = "unknown" | "bootstrap" | "invite";

export default function RegisterPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [mode, setMode] = useState<Mode>("unknown");
  const [organizationName, setOrganizationName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite") || params.get("invite_token");
    if (invite) setInviteToken(invite);

    api<{ bootstrapped: boolean }>("/auth/bootstrap-status")
      .then((r) => setMode(r.bootstrapped ? "invite" : "bootstrap"))
      .catch(() => setError("Cannot reach the BuildMind API."));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === "bootstrap"
          ? await api<{ access_token: string }>("/auth/bootstrap", {
              body: {
                organization_name: organizationName,
                full_name: fullName,
                email,
                password,
              },
            })
          : await api<{ access_token: string }>("/auth/register", {
              body: { email, password, full_name: fullName, invite_token: inviteToken || null },
            });
      setToken(res.access_token);
      await refresh();
      router.replace("/dashboard");
    } catch (err: any) {
      setError(err.message || "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-ivory p-6">
      <form onSubmit={submit} className="card w-full max-w-md p-7">
        <p className="text-lg font-semibold tracking-tight">BuildMind</p>
        <h2 className="mt-3 text-xl font-semibold">
          {mode === "bootstrap" ? "Create your organization" : "Join your organization"}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {mode === "bootstrap"
            ? "This first account becomes the organization owner and platform administrator."
            : "Registration is invitation-only. Paste the invitation token you received."}
        </p>

        <div className="mt-5 space-y-4">
          {mode === "bootstrap" && (
            <div>
              <label className="label" htmlFor="org">
                Organization name
              </label>
              <input
                id="org"
                required
                className="input"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="Al Faris Contracting"
              />
            </div>
          )}

          {mode === "invite" && (
            <div>
              <label className="label" htmlFor="invite">
                Invitation token
              </label>
              <input
                id="invite"
                required
                className="input"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="paste token"
              />
            </div>
          )}

          <div>
            <label className="label" htmlFor="name">
              Full name
            </label>
            <input
              id="name"
              required
              className="input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Sara Al Mansoori"
            />
          </div>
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
              Password (min 10 characters)
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={10}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••"
            />
          </div>
        </div>

        {error && (
          <div className="mt-4">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary mt-5 w-full"
          disabled={busy || mode === "unknown"}
        >
          {busy ? "Creating…" : mode === "bootstrap" ? "Create organization" : "Accept invitation"}
        </button>

        <p className="mt-4 text-center text-xs text-muted">
          Already have access?{" "}
          <Link href="/login" className="underline">
            Sign in
          </Link>
        </p>
      </form>
    </main>
  );
}
