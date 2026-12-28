"use client";

import { SecondFactor, type Challenge } from "@/components/SecondFactor";
import { Suspense, useEffect, useState, type FormEvent } from "react";

function InviteForm() {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [token, setToken] = useState("");
  useEffect(() => {
    setToken(new URLSearchParams(location.hash.slice(1)).get("token") ?? "");
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/redeem-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Invite redemption failed");
        setLoading(false);
        return;
      }
      setPassword("");
      setChallenge(data);
    } catch {
      setError("Network error while redeeming invite");
      setLoading(false);
    }
  }

  if (challenge) return <SecondFactor challenge={challenge} />;
  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="token"
          className="block text-xs font-semibold uppercase tracking-wide text-neutral-300"
        >
          One-Time Invite Token
        </label>
        <input
          id="token"
          type="text"
          required
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-xs text-white focus:border-white focus:outline-none"
          placeholder="Paste token from admin invite link"
        />
      </div>

      <div>
        <label
          htmlFor="email"
          className="block text-xs font-semibold uppercase tracking-wide text-neutral-300"
        >
          Organization Email
        </label>
        <input
          id="email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
          placeholder="operator@example.invalid"
        />
      </div>

      <div>
        <label
          htmlFor="password"
          className="block text-xs font-semibold uppercase tracking-wide text-neutral-300"
        >
          Set Password (min 10 chars)
        </label>
        <input
          id="password"
          type="password"
          required
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
        />
      </div>

      {error && (
        <div className="rounded border border-red-700 bg-red-950/60 px-3 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded bg-white px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-neutral-200 disabled:opacity-50"
      >
        {loading ? "Activating Account..." : "Redeem Invite & Sign In"}
      </button>
    </form>
  );
}

export default function InvitePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-md rounded border border-neutral-800 bg-neutral-900 p-6">
        <div className="mb-6 border-b border-neutral-800 pb-4">
          <h1 className="font-mono text-lg font-bold tracking-widest text-white">
            VOIDLOCK — INVITE REDEMPTION
          </h1>
          <p className="mt-1 text-xs text-neutral-400">
            Activate your verified organization account. Tokens are strictly
            single-use.
          </p>
        </div>

        <Suspense
          fallback={
            <p className="text-xs text-neutral-400">Loading invite form...</p>
          }
        >
          <InviteForm />
        </Suspense>
      </div>
    </main>
  );
}
