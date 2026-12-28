"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { InventoryConstraints } from "@/db/schema";

interface AnonymizedResult {
  id: string;
  tier: "EMERGENCY_BED" | "TEMP_UNIT" | "PRIVATE_RENTAL";
  postcodeDistrict: string;
  availableUnits: number;
  totalUnits: number;
  ratePence: number;
  ratePeriod: "NIGHTLY" | "MONTHLY";
  acceptsLha: boolean;
  acceptsCouncilGuarantee: boolean;
  requiresCouncilGuarantee: boolean;
  constraints: InventoryConstraints;
}

interface AgencyHoldRow {
  id: string;
  inventoryId: string;
  externalCaseRef: string;
  status: "HELD" | "CONFIRMED" | "EXPIRED" | "RELEASED";
  expiresAt: string;
  createdAt: string;
  tier: string;
  postcodeDistrict: string;
  ratePence: number;
  ratePeriod: string;
  providerName: string | null;
  providerContactEmail: string | null;
  providerContactPhone: string | null;
}

function formatGbp(pence: number, period: string) {
  return `£${(pence / 100).toFixed(2)}/${period === "NIGHTLY" ? "night" : "mo"}`;
}

function formatRemaining(expiresAt: string, nowMs: number) {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000),
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function AgencyDashboard() {
  // Filter sidebar state
  const [tier, setTier] = useState<string>("");
  const [ratePeriod, setRatePeriod] = useState<string>("");
  const [maxBudgetGbp, setMaxBudgetGbp] = useState<string>("");
  const [exclusionInput, setExclusionInput] = useState<string>("");
  const [acceptsCouncilGuaranteeOnly, setAcceptsCouncilGuaranteeOnly] =
    useState(false);
  const [acceptsLhaOnly, setAcceptsLhaOnly] = useState(false);
  const [noGuaranteeRequired, setNoGuaranteeRequired] = useState(false);
  const [singleSex, setSingleSex] = useState<string>("NONE");
  const [wheelchair, setWheelchair] = useState(false);
  const [pets, setPets] = useState(false);
  const [familySized, setFamilySized] = useState(false);

  // Results & Holds
  const [results, setResults] = useState<AnonymizedResult[]>([]);
  const [holds, setHolds] = useState<AgencyHoldRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Lock modal
  const [lockingListing, setLockingListing] = useState<AnonymizedResult | null>(
    null,
  );
  const [caseRef, setCaseRef] = useState("");
  const [locking, setLocking] = useState(false);

  const generation = useRef(0);
  const payload = useMemo(() => {
    const exclusionDistricts = exclusionInput
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    return {
      tier: tier || undefined,
      ratePeriod: ratePeriod || undefined,
      maxBudgetPence: maxBudgetGbp
        ? Math.round(Number(maxBudgetGbp) * 100)
        : undefined,
      exclusion_districts: [...new Set(exclusionDistricts)],
      acceptsCouncilGuaranteeOnly,
      acceptsLhaOnly,
      noCouncilGuaranteeRequired: noGuaranteeRequired,
      requiredConstraints: {
        ...(singleSex !== "NONE" ? { single_sex: singleSex } : {}),
        ...(wheelchair ? { wheelchair_accessible: true } : {}),
        ...(pets ? { pets_allowed: true } : {}),
        ...(familySized ? { family_sized: true } : {}),
      },
    };
  }, [
    tier,
    ratePeriod,
    maxBudgetGbp,
    exclusionInput,
    acceptsCouncilGuaranteeOnly,
    acceptsLhaOnly,
    noGuaranteeRequired,
    singleSex,
    wheelchair,
    pets,
    familySized,
  ]);

  const runSearch = useCallback(async () => {
    setSearching(true);
    const requestId = ++generation.current;
    setResults([]);
    setError(null);

    try {
      const res = await fetch("/api/agency/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (requestId !== generation.current) return;
      setSearching(false);

      if (!res.ok) {
        setError(data.error ?? "Search failed");
        return;
      }
      setResults(data.results ?? []);
    } catch {
      if (requestId === generation.current) {
        setSearching(false);
        setError("Search unavailable. Refresh the results or sign in again.");
      }
    }
  }, [payload]);
  const loadHolds = useCallback(async () => {
    const res = await fetch("/api/agency/holds", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setHolds(data.holds ?? []);
  }, []);

  useEffect(() => {
    setResults([]);
    generation.current++;
    const delay = setTimeout(() => void runSearch(), 300);
    void loadHolds();
    const poll = setInterval(() => void loadHolds(), 10_000);
    const tick = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => {
      clearInterval(poll);
      clearTimeout(delay);
      clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runSearch, loadHolds]);

  async function handleConfirmLock(e: FormEvent) {
    e.preventDefault();
    if (!lockingListing) return;
    setLocking(true);
    setError(null);

    try {
      const res = await fetch("/api/agency/holds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inventoryId: lockingListing.id,
          filters: payload,
          externalCaseRef: caseRef.trim(),
        }),
      });
      const data = await res.json();
      setLocking(false);

      if (!res.ok) {
        setError(data.error ?? "Could not lock unit");
        return;
      }
    } catch {
      setLocking(false);
      setError("Connection lost. Check My Holds before trying again.");
      return;
    }
    setLockingListing(null);
    setCaseRef("");
    await Promise.all([runSearch(), loadHolds()]);
  }

  async function handleReleaseHold(holdId: string) {
    setError(null);
    const res = await fetch(`/api/agency/holds/${holdId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to release hold");
      return;
    }
    await Promise.all([runSearch(), loadHolds()]);
  }

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12">
      {/* Left Sidebar: Deterministic Constraint Filters */}
      <aside className="rounded border border-neutral-800 bg-neutral-900 p-4 lg:col-span-3">
        <h2 className="border-b border-neutral-800 pb-2 font-mono text-xs font-bold uppercase tracking-wider text-white">
          Search criteria
        </h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="mt-4 space-y-3 text-xs"
        >
          <div>
            <label className="block font-semibold uppercase text-neutral-400">
              Tier
            </label>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-white"
            >
              <option value="">Any Tier</option>
              <option value="EMERGENCY_BED">Emergency bed</option>
              <option value="TEMP_UNIT">Temporary unit</option>
              <option value="PRIVATE_RENTAL">Private rental</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold uppercase text-neutral-400">
                Max Budget (£)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                placeholder="e.g. 70"
                value={maxBudgetGbp}
                onChange={(e) => setMaxBudgetGbp(e.target.value)}
                className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-2.5 py-2 font-mono text-white"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-neutral-400">
                Period
              </label>
              <select
                value={ratePeriod}
                onChange={(e) => setRatePeriod(e.target.value)}
                className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-white"
              >
                <option value="">Any</option>
                <option value="NIGHTLY">NIGHTLY</option>
                <option value="MONTHLY">MONTHLY</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="excluded"
              className="block font-semibold uppercase text-red-300"
            >
              Exclusion Districts (Server-Enforced)
            </label>
            <input
              type="text"
              id="excluded"
              placeholder="M14, M15, LS11"
              value={exclusionInput}
              onChange={(e) => setExclusionInput(e.target.value)}
              className="mt-1 w-full rounded border border-red-900 bg-neutral-950 px-2.5 py-2 font-mono uppercase text-white placeholder:text-neutral-600 focus:border-red-500 focus:outline-none"
            />
            <p className="mt-1 text-[10px] text-neutral-500">
              Separate up to 50 districts with commas. Use outward codes only.
            </p>
            <p role="status" className="text-red-200 break-words">
              {payload.exclusion_districts.length} selected{" "}
              {payload.exclusion_districts
                .filter((d) => /^[A-Z]{1,2}[0-9][0-9A-Z]?$/.test(d))
                .join(" · ")}
            </p>
          </div>

          <div>
            <label className="block font-semibold uppercase text-neutral-400">
              Single-Sex Requirement
            </label>
            <select
              value={singleSex}
              onChange={(e) => setSingleSex(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-white"
            >
              <option value="NONE">Any</option>
              <option value="FEMALE_ONLY">Female only</option>
              <option value="MALE_ONLY">Male only</option>
            </select>
          </div>

          <div className="space-y-2 border-t border-neutral-800 pt-3 text-neutral-200">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={wheelchair}
                onChange={(e) => setWheelchair(e.target.checked)}
              />
              Wheelchair Accessible
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pets}
                onChange={(e) => setPets(e.target.checked)}
              />
              Pets Allowed
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={familySized}
                onChange={(e) => setFamilySized(e.target.checked)}
              />
              Family Sized
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={acceptsLhaOnly}
                onChange={(e) => setAcceptsLhaOnly(e.target.checked)}
              />
              Accepts LHA
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={acceptsCouncilGuaranteeOnly}
                onChange={(e) =>
                  setAcceptsCouncilGuaranteeOnly(e.target.checked)
                }
              />
              Accepts council guarantee
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={noGuaranteeRequired}
                onChange={(e) => setNoGuaranteeRequired(e.target.checked)}
              />
              No Council Guarantee Required
            </label>
          </div>

          <button
            type="submit"
            disabled={searching}
            className="mt-2 w-full rounded bg-white px-3 py-2 font-bold text-neutral-950 hover:bg-neutral-200 disabled:opacity-50"
          >
            {searching ? "Searching..." : "Refresh matches"}
          </button>
        </form>
      </aside>

      {/* Main Content: Anonymized Results + Agency Holds */}
      <div className="space-y-6 lg:col-span-9">
        {error && (
          <div className="rounded border border-red-700 bg-red-950/60 px-4 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Anonymized Results Table */}
        <section className="rounded border border-neutral-800 bg-neutral-900">
          <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
              Matching listings ({results.length})
            </h2>
            <span className="font-mono text-[11px] text-neutral-500">
              Provider contact unlocked only after mutual confirmation
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-800 bg-neutral-950 font-mono uppercase text-neutral-400">
                <tr>
                  <th className="px-4 py-2.5">District</th>
                  <th className="px-4 py-2.5">Tier</th>
                  <th className="px-4 py-2.5">Rate / Terms</th>
                  <th className="px-4 py-2.5">Constraints</th>
                  <th className="px-4 py-2.5">Avail.</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800">
                {results.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-neutral-500">
                      No available units match the current hard constraints and
                      exclusion zones.
                    </td>
                  </tr>
                ) : (
                  results.map((item) => (
                    <tr key={item.id} className="hover:bg-neutral-800/30">
                      <td className="px-4 py-3 font-mono text-sm font-bold text-white">
                        {item.postcodeDistrict}
                      </td>
                      <td className="px-4 py-3 font-mono text-neutral-200">
                        {item.tier}
                      </td>
                      <td className="px-4 py-3 font-mono text-neutral-300">
                        <div>{formatGbp(item.ratePence, item.ratePeriod)}</div>
                        <div className="text-[11px] text-neutral-500">
                          {item.acceptsLha ? "LHA" : "No LHA"} ·{" "}
                          {item.requiresCouncilGuarantee
                            ? "Guarantee Req."
                            : item.acceptsCouncilGuarantee
                              ? "Guarantee optional"
                              : "Guarantee acceptance unconfirmed"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 font-mono text-[11px]">
                          {item.constraints.single_sex !== "NONE" && (
                            <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                              {item.constraints.single_sex === "FEMALE_ONLY"
                                ? "Female only"
                                : "Male only"}
                            </span>
                          )}
                          {item.constraints.wheelchair_accessible && (
                            <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                              WHEELCHAIR
                            </span>
                          )}
                          {item.constraints.pets_allowed && (
                            <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                              PETS
                            </span>
                          )}
                          {item.constraints.family_sized && (
                            <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5 text-neutral-200">
                              FAMILY
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-emerald-400">
                        {item.availableUnits}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setLockingListing(item);
                            setCaseRef("");
                          }}
                          className="rounded bg-sky-400 px-3 py-1.5 font-mono text-xs font-bold text-neutral-950 hover:bg-sky-300"
                        >
                          Lock for 30 Mins
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Agency Holds & Confirmed Provider Contact Reveal */}
        <section className="rounded border border-neutral-800 bg-neutral-900">
          <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
              My Holds &amp; Confirmed Placements ({holds.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadHolds()}
              className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
            >
              Refresh
            </button>
          </div>

          {holds.length === 0 ? (
            <p className="px-5 py-5 text-xs text-neutral-500">
              No holds placed yet.
            </p>
          ) : (
            <div className="divide-y divide-neutral-800">
              {holds.map((h) => (
                <div key={h.id} className="space-y-2 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-white">
                        {h.externalCaseRef}
                      </span>
                      <span className="rounded bg-neutral-800 px-2 py-0.5 font-mono text-xs text-neutral-200">
                        {h.postcodeDistrict} · {h.tier} ·{" "}
                        {formatGbp(h.ratePence, h.ratePeriod)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {h.status === "HELD" && (
                        <>
                          <span className="font-mono text-xs font-bold text-amber-400">
                            HELD ({formatRemaining(h.expiresAt, nowMs)})
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleReleaseHold(h.id)}
                            className="rounded border border-neutral-600 px-2.5 py-1 text-xs text-neutral-300 hover:border-white"
                          >
                            Release
                          </button>
                        </>
                      )}
                      {h.status === "CONFIRMED" && (
                        <span className="rounded border border-emerald-600 bg-emerald-950 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300">
                          CONFIRMED — COMPLETE OFFLINE
                        </span>
                      )}
                      {(h.status === "EXPIRED" || h.status === "RELEASED") && (
                        <span className="font-mono text-xs text-neutral-500">
                          {h.status}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Provider contact revealed ONLY on CONFIRMED */}
                  {h.status === "CONFIRMED" && h.providerContactEmail && (
                    <div className="rounded border border-emerald-700 bg-emerald-950/50 px-4 py-3 text-xs">
                      <p className="font-mono font-bold uppercase text-emerald-300">
                        Provider Contact Unlocked — {h.providerName}
                      </p>
                      <p className="mt-1 font-mono text-sm text-white">
                        Email: {h.providerContactEmail} &nbsp;|&nbsp; Phone:{" "}
                        {h.providerContactPhone}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Atomic Lock Modal (Prompts for opaque external_case_ref only) */}
      {lockingListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded border border-neutral-700 bg-neutral-900 p-6">
            <h3 className="font-mono text-sm font-bold uppercase text-white">
              Lock 1 Unit for 30 Minutes — {lockingListing.postcodeDistrict} (
              {lockingListing.tier})
            </h3>
            <p className="mt-1 text-xs text-neutral-400">
              Enter your internal opaque case reference only.{" "}
              <strong className="text-red-300">
                Never enter tenant names, emails, phone numbers, or DOBs.
              </strong>
            </p>

            {error && (
              <p role="alert" className="mt-3 text-red-300">
                {error}
              </p>
            )}
            <form onSubmit={handleConfirmLock} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-neutral-300">
                  External Case Ref
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  minLength={6}
                  maxLength={64}
                  placeholder="e.g. MCR-2026-0842"
                  value={caseRef}
                  onChange={(e) => setCaseRef(e.target.value)}
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm text-white focus:border-white focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLockingListing(null)}
                  className="rounded border border-neutral-700 px-4 py-2 text-xs text-neutral-300 hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={locking}
                  className="rounded bg-sky-400 px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-sky-300 disabled:opacity-50"
                >
                  {locking ? "Locking..." : "Confirm 30-Min Lock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
