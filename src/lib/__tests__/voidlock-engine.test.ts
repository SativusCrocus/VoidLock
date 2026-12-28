import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Database } from "@/db";
import type { Hold } from "@/db/schema";
import {
  generateInviteToken,
  hashInviteToken,
  hashPassword,
  verifyPassword,
} from "@/lib/password";
import {
  externalCaseRefSchema,
  postcodeDistrictSchema,
} from "@/lib/validation";
import {
  HoldConflictError,
  confirmHold,
  expireStaleHolds,
  gateProviderContact,
  placeAtomicHold,
  releaseHold,
} from "@/lib/voidlock-engine";

/**
 * Deterministic in-memory PostgreSQL transaction & row-lock harness that models:
 * - SELECT ... FOR UPDATE SKIP LOCKED (per-row exclusive lock; concurrent contenders skip)
 * - Atomic conditional UPDATE inventory SET available_units = available_units - 1 WHERE available_units > 0
 * - Atomic CTE hold expiry (each HELD row flips to EXPIRED at most once)
 */
interface MockInventoryRow {
  id: string;
  provider_org_id: string;
  total_units: number;
  available_units: number;
}

interface MockHoldRow {
  id: string;
  inventory_id: string;
  agency_org_id: string;
  external_case_ref: string;
  status: Hold["status"];
  expires_at: Date;
  created_at: Date;
}

function createTransactionalMockDb(
  initialInventory: MockInventoryRow[],
  initialHolds: MockHoldRow[] = [],
) {
  const invMap = new Map(initialInventory.map((r) => [r.id, { ...r }]));
  const holdMap = new Map(initialHolds.map((h) => [h.id, { ...h }]));
  const lockedInventoryIds = new Set<string>();

  function extractSql(query: unknown): { text: string; params: unknown[] } {
    const q = query as { queryChunks?: unknown[] };
    const chunks = q?.queryChunks ?? [];
    let text = "";
    const params: unknown[] = [];
    for (const chunk of chunks) {
      if (chunk && typeof chunk === "object" && "value" in chunk) {
        const val = (chunk as { value: unknown }).value;
        if (Array.isArray(val)) {
          text += val.join("");
        }
      } else {
        params.push(chunk);
        text += `$${params.length}`;
      }
    }
    return { text, params };
  }

  function runExpireCte(): number {
    const now = Date.now();
    let expiredCount = 0;
    for (const h of holdMap.values()) {
      if (h.status === "HELD" && h.expires_at.getTime() < now) {
        h.status = "EXPIRED";
        const inv = invMap.get(h.inventory_id);
        if (inv) {
          inv.available_units = Math.min(
            inv.total_units,
            inv.available_units + 1,
          );
        }
        expiredCount += 1;
      }
    }
    return expiredCount;
  }

  function buildExecutor(txLocks: Set<string>) {
    return {
      async execute(query: unknown) {
        const { text, params } = extractSql(query);

        // Yield to microtask queue to simulate realistic concurrent interleaving
        await Promise.resolve();

        if (text.includes("WITH expired AS")) {
          const expiredCount = runExpireCte();
          return { rows: [{ expired_count: expiredCount }] };
        }

        if (text.includes("FOR UPDATE SKIP LOCKED")) {
          const invId = String(params[0]);
          const inv = invMap.get(invId);
          if (
            !inv ||
            inv.available_units <= 0 ||
            lockedInventoryIds.has(invId)
          ) {
            return { rows: [] };
          }
          lockedInventoryIds.add(invId);
          txLocks.add(invId);
          return {
            rows: [{ id: inv.id, available_units: inv.available_units }],
          };
        }

        if (text.includes("SET available_units = available_units - 1")) {
          const invId = String(params[0]);
          const inv = invMap.get(invId);
          if (!inv || inv.available_units <= 0) {
            return { rows: [] };
          }
          inv.available_units -= 1;
          return {
            rows: [{ id: inv.id, available_units: inv.available_units }],
          };
        }

        if (text.includes("SET status = 'CONFIRMED'")) {
          const holdId = String(params[0]);
          const providerOrgId = String(params[1]);
          const h = holdMap.get(holdId);
          const inv = h ? invMap.get(h.inventory_id) : undefined;
          if (
            !h ||
            !inv ||
            inv.provider_org_id !== providerOrgId ||
            h.status !== "HELD" ||
            h.expires_at.getTime() <= Date.now()
          ) {
            return { rows: [] };
          }
          h.status = "CONFIRMED";
          return { rows: [h] };
        }

        if (text.includes("SET status = 'RELEASED'")) {
          const holdId = String(params[0]);
          const actorOrgId = String(params[1]);
          const h = holdMap.get(holdId);
          if (!h || h.status !== "HELD") return { rows: [] };
          const inv = invMap.get(h.inventory_id);
          const isProvider = text.includes("i.provider_org_id");
          const authorized = isProvider
            ? inv?.provider_org_id === actorOrgId
            : h.agency_org_id === actorOrgId;
          if (!authorized) return { rows: [] };
          h.status = "RELEASED";
          return { rows: [{ inventory_id: h.inventory_id }] };
        }

        if (text.includes("LEAST(total_units, available_units + 1)")) {
          const invId = String(params[0]);
          const inv = invMap.get(invId);
          if (inv) {
            inv.available_units = Math.min(
              inv.total_units,
              inv.available_units + 1,
            );
          }
          return { rows: [] };
        }

        throw new Error(`Unhandled SQL in mock: ${text}`);
      },

      insert() {
        return {
          values(vals: {
            inventoryId: string;
            agencyOrgId: string;
            externalCaseRef: string;
          }) {
            return {
              async returning() {
                const now = new Date();
                const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
                const row: MockHoldRow = {
                  id: randomUUID(),
                  inventory_id: vals.inventoryId,
                  agency_org_id: vals.agencyOrgId,
                  external_case_ref: vals.externalCaseRef,
                  status: "HELD",
                  expires_at: expiresAt,
                  created_at: now,
                };
                holdMap.set(row.id, row);
                return [
                  {
                    id: row.id,
                    inventoryId: row.inventory_id,
                    agencyOrgId: row.agency_org_id,
                    externalCaseRef: row.external_case_ref,
                    status: row.status,
                    expiresAt: row.expires_at,
                    createdAt: row.created_at,
                  },
                ];
              },
            };
          },
        };
      },

      select() {
        return {
          from() {
            return {
              where() {
                return {
                  async limit() {
                    const last = Array.from(holdMap.values()).at(-1);
                    if (!last) return [];
                    return [
                      {
                        id: last.id,
                        inventoryId: last.inventory_id,
                        agencyOrgId: last.agency_org_id,
                        externalCaseRef: last.external_case_ref,
                        status: last.status,
                        expiresAt: last.expires_at,
                        createdAt: last.created_at,
                      },
                    ];
                  },
                };
              },
            };
          },
        };
      },
    };
  }

  const db = {
    async execute(query: unknown) {
      return buildExecutor(new Set()).execute(query);
    },
    async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const txLocks = new Set<string>();
      const tx = buildExecutor(txLocks);
      try {
        return await fn(tx);
      } finally {
        for (const id of txLocks) {
          lockedInventoryIds.delete(id);
        }
      }
    },
  } as unknown as Database;

  return { db, invMap, holdMap };
}

describe("VoidLock Atomic Hold & Concurrency Safety", () => {
  it("prevents double-booking when 20 agencies race for 1 available bed", async () => {
    const invId = randomUUID();
    const providerId = randomUUID();
    const { db, invMap, holdMap } = createTransactionalMockDb([
      {
        id: invId,
        provider_org_id: providerId,
        total_units: 1,
        available_units: 1,
      },
    ]);

    const attempts = Array.from({ length: 20 }, (_, i) =>
      placeAtomicHold(db, {
        inventoryId: invId,
        agencyOrgId: randomUUID(),
        externalCaseRef: `MCR-2026-${String(i + 1).padStart(4, "0")}`,
      }),
    );

    const settled = await Promise.allSettled(attempts);
    const succeeded = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");

    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(19);
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        HoldConflictError,
      );
    }

    expect(invMap.get(invId)?.available_units).toBe(0);
    expect(holdMap.size).toBe(1);
  });

  it("never underflows available_units under concurrent multi-unit contention", async () => {
    const invId = randomUUID();
    const { db, invMap } = createTransactionalMockDb([
      {
        id: invId,
        provider_org_id: randomUUID(),
        total_units: 3,
        available_units: 3,
      },
    ]);

    // Sequential waves of concurrent contenders
    let wins = 0;
    for (let wave = 0; wave < 5; wave++) {
      const batch = await Promise.allSettled(
        Array.from({ length: 4 }, (_, j) =>
          placeAtomicHold(db, {
            inventoryId: invId,
            agencyOrgId: randomUUID(),
            externalCaseRef: `LDS-W${wave}-${j}`,
          }),
        ),
      );
      wins += batch.filter((r) => r.status === "fulfilled").length;
    }

    expect(wins).toBe(3);
    expect(invMap.get(invId)?.available_units).toBe(0);
  });

  it("atomically expires stale holds without double-incrementing under concurrent sweeps", async () => {
    const invId = randomUUID();
    const past = new Date(Date.now() - 60_000);
    const { db, invMap, holdMap } = createTransactionalMockDb(
      [
        {
          id: invId,
          provider_org_id: randomUUID(),
          total_units: 4,
          available_units: 2,
        },
      ],
      [
        {
          id: randomUUID(),
          inventory_id: invId,
          agency_org_id: randomUUID(),
          external_case_ref: "EXP-001",
          status: "HELD",
          expires_at: past,
          created_at: past,
        },
        {
          id: randomUUID(),
          inventory_id: invId,
          agency_org_id: randomUUID(),
          external_case_ref: "EXP-002",
          status: "HELD",
          expires_at: past,
          created_at: past,
        },
      ],
    );

    const results = await Promise.all([
      expireStaleHolds(db),
      expireStaleHolds(db),
      expireStaleHolds(db),
    ]);

    const totalExpired = results.reduce((acc, r) => acc + r.expiredCount, 0);
    expect(totalExpired).toBe(2);
    expect(invMap.get(invId)?.available_units).toBe(4);
    for (const h of holdMap.values()) {
      expect(h.status).toBe("EXPIRED");
    }
  });

  it("restores available_units on release and keeps decremented on provider confirm", async () => {
    const invId = randomUUID();
    const providerId = randomUUID();
    const agencyId = randomUUID();
    const { db, invMap } = createTransactionalMockDb([
      {
        id: invId,
        provider_org_id: providerId,
        total_units: 2,
        available_units: 2,
      },
    ]);

    const h1 = await placeAtomicHold(db, {
      inventoryId: invId,
      agencyOrgId: agencyId,
      externalCaseRef: "CASE-100",
    });
    expect(invMap.get(invId)?.available_units).toBe(1);

    await releaseHold(db, {
      holdId: h1.id,
      actorOrgId: agencyId,
      actorRole: "AGENCY",
    });
    expect(invMap.get(invId)?.available_units).toBe(2);

    const h2 = await placeAtomicHold(db, {
      inventoryId: invId,
      agencyOrgId: agencyId,
      externalCaseRef: "CASE-200",
    });
    expect(invMap.get(invId)?.available_units).toBe(1);

    const confirmed = await confirmHold(db, {
      holdId: h2.id,
      providerOrgId: providerId,
    });
    expect(confirmed.status).toBe("CONFIRMED");
    expect(invMap.get(invId)?.available_units).toBe(1);
  });
});

describe("VoidLock Regulatory Guardrails (Zero PII, Outward Postcode Only, Contact Gate)", () => {
  it("accepts UK outward postcode districts and rejects full postcodes or street addresses", () => {
    expect(postcodeDistrictSchema.parse("m1")).toBe("M1");
    expect(postcodeDistrictSchema.parse("LS11")).toBe("LS11");
    expect(postcodeDistrictSchema.parse("SW1A")).toBe("SW1A");

    expect(() => postcodeDistrictSchema.parse("M1 1AE")).toThrow();
    expect(() => postcodeDistrictSchema.parse("12 High Street")).toThrow();
    expect(() => postcodeDistrictSchema.parse("53.4808,-2.2426")).toThrow();
  });

  it("accepts opaque external_case_ref and rejects spaces or emails (PII guardrail)", () => {
    expect(externalCaseRefSchema.parse("MCR-2026-8841")).toBe("MCR-2026-8841");
    expect(externalCaseRefSchema.parse("LDS/HRA:0092")).toBe("LDS/HRA:0092");

    expect(() => externalCaseRefSchema.parse("Jane Doe")).toThrow();
    expect(() => externalCaseRefSchema.parse("tenant@example.com")).toThrow();
  });

  it("reveals provider contact details ONLY when hold status is CONFIRMED", () => {
    const base = {
      providerName: "Northern Sanctuary Refuges",
      providerContactEmail: "referrals@example.invalid",
      providerContactPhone: "0161 496 0301",
    };

    for (const status of ["HELD", "EXPIRED", "RELEASED"] as const) {
      expect(gateProviderContact({ ...base, status })).toEqual({
        providerName: null,
        providerContactEmail: null,
        providerContactPhone: null,
      });
    }

    expect(gateProviderContact({ ...base, status: "CONFIRMED" })).toEqual(base);
  });

  it("verifies scrypt password hashes and SHA-256 invite tokens", () => {
    const hash = hashPassword("VoidLockAdmin!2026");
    expect(verifyPassword("VoidLockAdmin!2026", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);

    const { rawToken, tokenHash } = generateInviteToken();
    expect(hashInviteToken(rawToken)).toBe(tokenHash);
    expect(rawToken).not.toBe(tokenHash);
  });
});
