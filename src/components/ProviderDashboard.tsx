"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { InventoryConstraints } from "@/db/schema";

interface ProviderListing {
  id: string;
  tier: "EMERGENCY_BED" | "TEMP_UNIT" | "PRIVATE_RENTAL";
  postcodeDistrict: string;
  totalUnits: number;
  availableUnits: number;
  ratePence: number;
  ratePeriod: "NIGHTLY" | "MONTHLY";
  verifiedAt: string | null;
  acceptsLha: boolean;
  acceptsCouncilGuarantee: boolean;
  requiresCouncilGuarantee: boolean;
  constraints: InventoryConstraints;
  updatedAt: string;
}

interface IncomingHold {
  id: string;
  inventoryId: string;

  status: "HELD" | "CONFIRMED" | "EXPIRED" | "RELEASED";
  expiresAt: string;
  createdAt: string;
  tier: string;
  postcodeDistrict: string;
  ratePence: number;
  ratePeriod: string;
  agencyName: string;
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

export function ProviderDashboard() {
  const [listings, setListings] = useState<ProviderListing[]>([]);
  const [incomingHolds, setIncomingHolds] = useState<IncomingHold[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Add Listing modal state
  const [showModal, setShowModal] = useState(false);
  const [tier, setTier] = useState<ProviderListing["tier"]>("EMERGENCY_BED");
  const [postcodeDistrict, setPostcodeDistrict] = useState("");
  const [totalUnits, setTotalUnits] = useState("4");
  const [availableUnits, setAvailableUnits] = useState("2");
  const [rateGbp, setRateGbp] = useState("45");
  const [ratePeriod, setRatePeriod] = useState<"NIGHTLY" | "MONTHLY">(
    "NIGHTLY",
  );
  const [acceptsLha, setAcceptsLha] = useState(true);
  const [acceptsCouncilGuarantee, setAcceptsCouncilGuarantee] = useState(false);
  const [requiresCouncilGuarantee, setRequiresCouncilGuarantee] =
    useState(false);
  const [singleSex, setSingleSex] = useState<
    "NONE" | "FEMALE_ONLY" | "MALE_ONLY"
  >("NONE");
  const [wheelchair, setWheelchair] = useState(false);
  const [pets, setPets] = useState(false);
  const [familySized, setFamilySized] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const res = await fetch("/api/provider/inventory", { cache: "no-store" });
    if (!res.ok) {
      setError("Failed to load provider inventory");
      setLoading(false);
      return;
    }
    const data = await res.json();
    setListings(data.listings ?? []);
    setIncomingHolds(data.incomingHolds ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    const poll = setInterval(() => void loadData(), 15_000);
    const tick = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [loadData]);

  async function handleStep(id: string, delta: 1 | -1) {
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/provider/inventory/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delta }),
    });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      setError(data.error ?? "Failed to adjust units");
      return;
    }
    setListings((prev) =>
      prev.map((item) => (item.id === id ? data.listing : item)),
    );
  }

  async function handleHoldAction(
    holdId: string,
    action: "CONFIRM" | "RELEASE",
  ) {
    setBusyId(holdId);
    setError(null);
    const res = await fetch(`/api/provider/holds/${holdId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      setError(data.error ?? "Failed to process hold");
      return;
    }
    await loadData();
  }

  async function handleAddListing(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const res = await fetch("/api/provider/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tier,
        postcodeDistrict: postcodeDistrict.trim().toUpperCase(),
        totalUnits: Number(totalUnits),
        availableUnits: Number(availableUnits),
        ratePence: Math.round(Number(rateGbp) * 100),
        ratePeriod,
        acceptsLha,
        acceptsCouncilGuarantee:
          acceptsCouncilGuarantee || requiresCouncilGuarantee,
        requiresCouncilGuarantee,
        constraints: {
          single_sex: singleSex,
          wheelchair_accessible: wheelchair,
          pets_allowed: pets,
          family_sized: familySized,
        },
      }),
    });

    const data = await res.json();
    setSubmitting(false);
    if (!res.ok) {
      setError(data.error ?? "Failed to create listing");
      return;
    }

    setShowModal(false);
    setPostcodeDistrict("");
    await loadData();
  }

  const activeHolds = incomingHolds.filter((h) => h.status === "HELD");
  const historyHolds = incomingHolds.filter((h) => h.status !== "HELD");

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-6 py-6">
      {error && (
        <div className="rounded border border-red-700 bg-red-950/60 px-4 py-2 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Incoming Active Holds Queue */}
      <section className="rounded border border-amber-700/70 bg-neutral-900">
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-amber-300">
            Incoming 30-Min Holds ({activeHolds.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadData()}
            className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-neutral-300 hover:bg-neutral-800"
          >
            Refresh
          </button>
        </div>

        {activeHolds.length === 0 ? (
          <p className="px-5 py-5 text-xs text-neutral-500">
            No active incoming holds.
          </p>
        ) : (
          <div className="divide-y divide-neutral-800">
            {activeHolds.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-white">
                      {h.id.slice(0, 8)}
                    </span>
                    <span className="rounded bg-neutral-800 px-2 py-0.5 font-mono text-xs text-neutral-200">
                      {h.postcodeDistrict} · {h.tier}
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-400">
                      Expires in {formatRemaining(h.expiresAt, nowMs)}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400">
                    Agency:{" "}
                    <span className="text-neutral-200">{h.agencyName}</span> ·{" "}
                    {formatGbp(h.ratePence, h.ratePeriod)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === h.id}
                    onClick={() => void handleHoldAction(h.id, "CONFIRM")}
                    className="rounded bg-emerald-400 px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-emerald-300 disabled:opacity-50"
                  >
                    Confirm Placement
                  </button>
                  <button
                    type="button"
                    disabled={busyId === h.id}
                    onClick={() => void handleHoldAction(h.id, "RELEASE")}
                    className="rounded border border-red-600 bg-red-950/60 px-3.5 py-2 text-xs font-bold text-red-200 hover:bg-red-900 disabled:opacity-50"
                  >
                    Release Hold
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Inventory with Ultra-Fast +1 / -1 Steppers */}
      <section className="rounded border border-neutral-800 bg-neutral-900">
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-white">
            Inventory ({listings.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="rounded bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-950 hover:bg-neutral-200"
          >
            + Add Listing
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-800 bg-neutral-950 font-mono uppercase text-neutral-400">
              <tr>
                <th className="px-4 py-2.5">District</th>
                <th className="px-4 py-2.5">Tier</th>
                <th className="px-4 py-2.5">Rate &amp; Terms</th>
                <th className="px-4 py-2.5">Hard Constraints</th>
                <th className="px-4 py-2.5 text-right">Available Units</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-neutral-400">
                    Loading inventory...
                  </td>
                </tr>
              ) : listings.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-neutral-500">
                    Add a listing to your organisation’s inventory.
                  </td>
                </tr>
              ) : (
                listings.map((item) => (
                  <tr key={item.id} className="hover:bg-neutral-800/30">
                    <td className="px-4 py-3 font-mono text-sm font-bold text-white">
                      {item.postcodeDistrict}
                      <p className="text-xs text-neutral-400">
                        {item.verifiedAt &&
                        new Date(item.verifiedAt).getTime() + 86400000 > nowMs
                          ? "Verified"
                          : "Hidden · verify in My inventory"}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-200">
                      {item.tier}
                    </td>
                    <td className="px-4 py-3 font-mono text-neutral-300">
                      <div>{formatGbp(item.ratePence, item.ratePeriod)}</div>
                      <div className="mt-0.5 text-[11px] text-neutral-500">
                        {item.acceptsLha ? "LHA OK" : "No LHA"} ·{" "}
                        {item.requiresCouncilGuarantee
                          ? "Council Guarantee Req."
                          : item.acceptsCouncilGuarantee
                            ? "Guarantee optional"
                            : "Guarantee acceptance unconfirmed"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-neutral-300">
                      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                        {item.constraints.single_sex !== "NONE" && (
                          <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5">
                            {item.constraints.single_sex === "FEMALE_ONLY"
                              ? "Female only"
                              : "Male only"}
                          </span>
                        )}
                        {item.constraints.wheelchair_accessible && (
                          <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5">
                            WHEELCHAIR
                          </span>
                        )}
                        {item.constraints.pets_allowed && (
                          <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5">
                            PETS
                          </span>
                        )}
                        {item.constraints.family_sized && (
                          <span className="rounded border border-neutral-700 bg-neutral-950 px-1.5 py-0.5">
                            FAMILY
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={
                            busyId === item.id || item.availableUnits <= 0
                          }
                          onClick={() => void handleStep(item.id, -1)}
                          className="h-8 w-9 rounded border border-neutral-600 bg-neutral-950 font-mono text-sm font-bold text-white hover:border-white disabled:opacity-30"
                        >
                          -1
                        </button>
                        <span className="w-16 text-center font-mono text-sm font-bold text-white">
                          {item.availableUnits} / {item.totalUnits}
                        </span>
                        <button
                          type="button"
                          disabled={
                            busyId === item.id ||
                            item.availableUnits >= item.totalUnits
                          }
                          onClick={() => void handleStep(item.id, 1)}
                          className="h-8 w-9 rounded border border-neutral-600 bg-neutral-950 font-mono text-sm font-bold text-white hover:border-white disabled:opacity-30"
                        >
                          +1
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Processed Holds */}
      {historyHolds.length > 0 && (
        <section className="rounded border border-neutral-800 bg-neutral-900">
          <div className="border-b border-neutral-800 px-5 py-3">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-neutral-400">
              Recent Processed Holds
            </h2>
          </div>
          <div className="divide-y divide-neutral-800 text-xs">
            {historyHolds.slice(0, 10).map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between px-5 py-2.5 text-neutral-400"
              >
                <span className="font-mono text-neutral-200">
                  {h.id.slice(0, 8)} · {h.postcodeDistrict} ({h.agencyName})
                </span>
                <span className="font-mono font-bold">{h.status}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add Listing Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-lg rounded border border-neutral-700 bg-neutral-900 p-6">
            <div className="mb-4 flex items-center justify-between border-b border-neutral-800 pb-3">
              <h3 className="font-mono text-sm font-bold uppercase text-white">
                Add Void Listing (Postcode District Only)
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-xs text-neutral-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleAddListing} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Tier
                  </label>
                  <select
                    value={tier}
                    onChange={(e) =>
                      setTier(e.target.value as ProviderListing["tier"])
                    }
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-white"
                  >
                    <option value="EMERGENCY_BED">EMERGENCY_BED</option>
                    <option value="TEMP_UNIT">TEMP_UNIT</option>
                    <option value="PRIVATE_RENTAL">PRIVATE_RENTAL</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Postcode District (e.g. M1, LS1)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    placeholder="M1"
                    value={postcodeDistrict}
                    onChange={(e) => setPostcodeDistrict(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono uppercase text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Total Units
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={totalUnits}
                    onChange={(e) => setTotalUnits(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Currently Available
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    required
                    value={availableUnits}
                    onChange={(e) => setAvailableUnits(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Rate (£ GBP)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={rateGbp}
                    onChange={(e) => setRateGbp(e.target.value)}
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold uppercase text-neutral-300">
                    Rate Period
                  </label>
                  <select
                    value={ratePeriod}
                    onChange={(e) =>
                      setRatePeriod(e.target.value as "NIGHTLY" | "MONTHLY")
                    }
                    className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-white"
                  >
                    <option value="NIGHTLY">NIGHTLY</option>
                    <option value="MONTHLY">MONTHLY</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold uppercase text-neutral-300">
                  Single-Sex Policy
                </label>
                <select
                  value={singleSex}
                  onChange={(e) =>
                    setSingleSex(
                      e.target.value as "NONE" | "FEMALE_ONLY" | "MALE_ONLY",
                    )
                  }
                  className="mt-1 w-full rounded border border-neutral-700 bg-neutral-950 px-3 py-2 text-white"
                >
                  <option value="NONE">Mixed / None</option>
                  <option value="FEMALE_ONLY">Female only</option>
                  <option value="MALE_ONLY">Male only</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-neutral-200">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={acceptsLha}
                    onChange={(e) => setAcceptsLha(e.target.checked)}
                  />
                  Accepts LHA
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={
                      requiresCouncilGuarantee || acceptsCouncilGuarantee
                    }
                    disabled={requiresCouncilGuarantee}
                    onChange={(e) =>
                      setAcceptsCouncilGuarantee(e.target.checked)
                    }
                  />
                  Accepts council guarantee
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={requiresCouncilGuarantee}
                    onChange={(e) =>
                      setRequiresCouncilGuarantee(e.target.checked)
                    }
                  />
                  Requires Council Guarantee
                </label>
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
              </div>

              <div className="flex justify-end gap-2 border-t border-neutral-800 pt-4">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded border border-neutral-700 px-4 py-2 text-neutral-300 hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded bg-white px-4 py-2 font-bold text-neutral-950 hover:bg-neutral-200 disabled:opacity-50"
                >
                  {submitting ? "Saving..." : "Publish Listing"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
