"use client";

import { SecondFactor, type Challenge } from "@/components/SecondFactor";
import { useState, type FormEvent } from "react";

export default function LoginPage() {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Sign-in failed");
        setLoading(false);
        return;
      }
      setPassword("");
      setChallenge(data);
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  if (challenge) return <SecondFactor challenge={challenge} />;
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-sm rounded border border-neutral-800 bg-neutral-900 p-6">
        <div className="mb-6 border-b border-neutral-800 pb-4">
          <h1 className="font-mono text-lg font-bold tracking-widest text-white">
            VoidLock
          </h1>
          <p className="mt-1 text-xs text-neutral-400">
            Sign in to your placement desk
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wide text-neutral-300"
            >
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
              placeholder="name@example.invalid"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wide text-neutral-300"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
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
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <p className="mt-5 border-t border-neutral-800 pt-3 text-[11px] text-neutral-500">
          Closed network. New accounts require a one-time invite link issued by
          a VoidLock Administrator.
        </p>
      </div>
    </main>
  );
}
