"use client";
import { useState } from "react";
export type Challenge = { manual?: string; qr?: string };
export function SecondFactor({ challenge }: { challenge: Challenge }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <main className="min-h-screen grid place-items-center p-5">
      <form
        className="max-w-md rounded bg-neutral-900 p-7 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const code = new FormData(e.currentTarget).get("code");
            const r = await fetch("/api/auth/mfa", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code }),
            });
            const data = await r.json();
            if (r.ok) {
              location.replace(data.redirectTo);
              return;
            }
            setError(data.error);
          } catch {
            setError("Connection failed. Please sign in again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="text-2xl">Verify your sign-in</h1>
        {challenge.qr && (
          <>
            <p>
              Scan this private code with your authenticator app. Keep it on
              your own device.
            </p>
            <img
              className="mx-auto rounded"
              width="230"
              height="230"
              alt="Authenticator enrolment"
              src={challenge.qr}
            />
            <details>
              <summary>Manual setup key</summary>
              <code className="break-all">{challenge.manual}</code>
            </details>
          </>
        )}
        <label className="block">
          Six-digit authenticator code
          <input
            name="code"
            className="block w-full p-3 rounded bg-neutral-950 tracking-widest"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="bg-white rounded w-full" disabled={busy}>
          Verify and continue
        </button>
        <a href="/login" className="block text-sm">
          Restart sign-in
        </a>
      </form>
    </main>
  );
}
