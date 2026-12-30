"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

interface OrgRow {
  id: string;
  name: string;
  role: "ADMIN" | "AGENCY" | "PROVIDER";
  contactEmail: string;
  contactPhone: string;
  verified: boolean;
  hasPendingInvite: boolean;
  inviteExpiresAt: string | null;
  createdAt: string;
}

interface AuditRow {
  holdId: string;

  status: "HELD" | "CONFIRMED" | "EXPIRED" | "RELEASED";
  expiresAt: string;
  createdAt: string;
  tier: string;
  postcodeDistrict: string;
  agencyName: string;
  providerName: string;
}

const STATUS_STYLE: Record<AuditRow["status"], string> = {
  HELD: "bg-amber-950 text-amber-300 border-amber-700",
  CONFIRMED: "bg-emerald-950 text-emerald-300 border-emerald-700",
  EXPIRED: "bg-neutral-900 text-neutral-400 border-neutral-700",
  RELEASED: "bg-sky-950 text-sky-300 border-sky-700",
};

export function AdminDashboard() {
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [auditLog, setAuditLog] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create org form
  const [name, setName] = useState("");
  const [role, setRole] = useState<"AGENCY" | "PROVIDER">("AGENCY");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [verified, setVerified] = useState(false);
  const [creating, setCreating] = useState(false);

  // Generated invite banner
  const [generatedInvite, setGeneratedInvite] = useState<{
    orgName: string;
    inviteUrl: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/admin/orgs", { cache: "no-store" });
    if (!res.ok) {
      setError("Failed to load admin data");
      setLoading(false);
      return;
    }
    const data = await res.json();
    setOrgs(data.organizations ?? []);
    setAuditLog(data.auditLog ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    if (!verified) return;
    setCreating(true);
    setError(null);

    const res = await fetch("/api/admin/orgs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        role,
        contactEmail,
        contactPhone,
        verified,
      }),
    });
    const data = await res.json();
    setCreating(false);

    if (!res.ok) {
      setError(data.error ?? "Failed to create organization");
      return;
    }

    setVerified(false);
    setName("");
    setContactEmail("");
    setContactPhone("");
    await loadData();
  }

  async function handleGenerateInvite(orgId: string) {
    setError(null);
    setCopied(false);
    const email = window.prompt(
      "Enter the verified recipient’s work email. Only this address can redeem the new link.",
    );
    if (!email) return;
    setGeneratedInvite(null);
    const res = await fetch(`/api/admin/orgs/${orgId}/invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to generate invite");
      return;
    }
    setGeneratedInvite({
      orgName: data.orgName,
      inviteUrl: data.inviteUrl,
      expiresAt: data.expiresAt,
    });
    await loadData();
  }

  async function copyInvite() {
    if (!generatedInvite) return;
    await navigator.clipboard.writeText(generatedInvite.inviteUrl);
    setCopied(true);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-6 py-6">
      {error && (
        <div className="rounded border border-red-700 bg-red-950/60 px-4 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {generatedInvite && (
        <div className="rounded border border-amber-500 bg-amber-950/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-amber-300">
                One-Time Invite Link — {generatedInvite.orgName}
              </p>
              <p className="mt-1 break-all font-mono text-xs text-white">
                {generatedInvite.inviteUrl}
              </p>
              <p className="mt-1 text-[11px] text-neutral-400">
                Expires {new Date(generatedInvite.expiresAt).toLocaleString()}.
                Shown once; invalidated immediately upon redemption.
              </p>
            </div>
            <button
              type="button"
              onClick={copyInvite}
              className="rounded bg-amber-400 px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-amber-300"
            >
              {copied ? "Copied" : "Copy Link"}
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Create Verified Org */}
      <section className="rounded border border-neutral-800 bg-neutral-900 p-5">
        <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
          1. Onboard Verified Organization
        </h2>
        <form
          onSubmit={handleCreateOrg}
          className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Organization Name"
            value={name}
            onChange={(e) => {
              setVerified(false);
              setName(e.target.value);
            }}
            className="rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
          />
          <select
            value={role}
            onChange={(e) => {
              setVerified(false);
              setRole(e.target.value as "AGENCY" | "PROVIDER");
            }}
            className="rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
          >
            <option value="AGENCY">AGENCY (Council / Charity)</option>
            <option value="PROVIDER">PROVIDER (Temporary housing)</option>
          </select>
          <input
            type="email"
            required
            placeholder="Contact Email"
            value={contactEmail}
            onChange={(e) => {
              setVerified(false);
              setContactEmail(e.target.value);
            }}
            className="rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Contact Phone"
            value={contactPhone}
            onChange={(e) => {
              setVerified(false);
              setContactPhone(e.target.value);
            }}
            className="rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white focus:border-white focus:outline-none"
          />
          <label className="col-span-full text-sm text-neutral-200">
            <input
              type="checkbox"
              checked={verified}
              required
              onChange={(e) => setVerified(e.target.checked)}
            />{" "}
            I checked this organisation and the recipient’s authority using an
            independent contact. The check is recorded in our private register.
          </label>
          <button
            type="submit"
            disabled={creating || !verified}
            className="rounded bg-white px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-neutral-200 disabled:opacity-50"
          >
            {creating ? "Creating..." : "Create Verified Org"}
          </button>
        </form>
      </section>

      {/* Section 2: Organizations & Invite Generation */}
      <section className="rounded border border-neutral-800 bg-neutral-900">
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
            2. Verified Organizations ({orgs.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
          >
            Refresh
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-800 bg-neutral-950 font-mono uppercase text-neutral-400">
              <tr>
                <th className="px-4 py-2.5">Organization</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Contact</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Invite Token</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-neutral-400">
                    Loading...
                  </td>
                </tr>
              ) : (
                orgs.map((org) => (
                  <tr key={org.id} className="hover:bg-neutral-800/40">
                    <td className="px-4 py-3 font-semibold text-white">
                      {org.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-300">
                      {org.role}
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-400">
                      {org.contactEmail} · {org.contactPhone}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded border border-emerald-700 bg-emerald-950 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                        {org.verified ? "VERIFIED" : "UNVERIFIED"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={org.role === "ADMIN" || !org.verified}
                        onClick={() => void handleGenerateInvite(org.id)}
                        className="rounded border border-neutral-600 bg-neutral-950 px-3 py-1 font-mono text-xs font-semibold text-white hover:border-white"
                      >
                        {org.hasPendingInvite
                          ? "Rotate 1-Time Invite"
                          : "Generate 1-Time Invite"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 3: System Audit Log */}
      <section className="rounded border border-neutral-800 bg-neutral-900">
        <div className="border-b border-neutral-800 px-5 py-3">
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
            3. Recent placement states
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-800 bg-neutral-950 font-mono uppercase text-neutral-400">
              <tr>
                <th className="px-4 py-2.5">Hold ID</th>
                <th className="px-4 py-2.5">District / Tier</th>
                <th className="px-4 py-2.5">Agency</th>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800">
              {auditLog.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-neutral-500">
                    No holds recorded yet.
                  </td>
                </tr>
              ) : (
                auditLog.map((row) => (
                  <tr key={row.holdId} className="hover:bg-neutral-800/40">
                    <td className="px-4 py-3 font-mono font-bold text-white">
                      {row.holdId.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-300">
                      {row.postcodeDistrict} · {row.tier}
                    </td>
                    <td className="px-4 py-3 text-neutral-300">
                      {row.agencyName}
                    </td>
                    <td className="px-4 py-3 text-neutral-300">
                      {row.providerName}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${STATUS_STYLE[row.status]}`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-400">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
