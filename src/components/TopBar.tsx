"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OrgRole } from "@/lib/session";

const ROLE_BADGE: Record<OrgRole, string> = {
  ADMIN: "bg-amber-400 text-neutral-950",
  AGENCY: "bg-sky-400 text-neutral-950",
  PROVIDER: "bg-emerald-400 text-neutral-950",
};

export function TopBar({
  orgName,
  role,
  email,
}: {
  orgName: string;
  role: OrgRole;
  email: string;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {" "}
      <header className="border-b border-neutral-800 bg-neutral-950 px-6 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-bold tracking-widest text-white">
              VoidLock
            </span>
            <span
              className={`rounded px-2 py-0.5 font-mono text-xs font-bold uppercase ${ROLE_BADGE[role]}`}
            >
              {role}
            </span>
            <span className="text-sm font-medium text-neutral-200">
              {orgName}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden font-mono text-xs text-neutral-400 sm:inline">
              {email}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="rounded border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-neutral-200 hover:border-neutral-500 hover:bg-neutral-800 disabled:opacity-50"
            >
              {signingOut ? "Signing out..." : "Sign Out"}
            </button>
          </div>
        </div>
      </header>
      <div className="desk">
        <small>PRIVATE NETWORK　 /　 {role}</small>
        <h1>
          {
            {
              AGENCY: "Find accommodation",
              PROVIDER: "Manage availability",
              ADMIN: "Network access",
            }[role]
          }
        </h1>
        <p>
          {
            {
              AGENCY:
                "Filter by district and needs. Hold one unit for 30 minutes while the provider reviews.",
              PROVIDER:
                "Update free units and review incoming holds before they expire.",
              ADMIN:
                "Verify partners offline before granting access. Each new link replaces the previous one.",
            }[role]
          }
        </p>
      </div>
    </>
  );
}
