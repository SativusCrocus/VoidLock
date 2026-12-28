import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, lte, notInArray, sql } from "drizzle-orm";
import type { Database } from "@/db";
import {
  holds,
  inventory,
  organizations,
  type Hold,
  type InventoryConstraints,
  type InventoryItem,
} from "@/db/schema";
import type { OrgRole } from "@/lib/session";

export class HoldConflictError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message);
    this.name = "HoldConflictError";
    this.statusCode = statusCode;
  }
}

export interface SearchFilters {
  tier?: "EMERGENCY_BED" | "TEMP_UNIT" | "PRIVATE_RENTAL";
  ratePeriod?: "NIGHTLY" | "MONTHLY";
  maxBudgetPence?: number;
  exclusionDistricts: string[];
  acceptsLhaOnly: boolean;
  acceptsCouncilGuaranteeOnly: boolean;
  noCouncilGuaranteeRequired: boolean;
  requiredConstraints: Partial<InventoryConstraints>;
}

export interface AnonymizedListing {
  id: string;
  tier: InventoryItem["tier"];
  postcodeDistrict: string;
  availableUnits: number;
  totalUnits: number;
  ratePence: number;
  ratePeriod: InventoryItem["ratePeriod"];
  acceptsLha: boolean;
  acceptsCouncilGuarantee: boolean;
  requiresCouncilGuarantee: boolean;
  constraints: InventoryConstraints;
  updatedAt: Date;
}

type SqlExecutor = Pick<Database, "execute">;

/**
 * Atomically expires all HELD rows past expires_at and increments
 * inventory.available_units back in a single PostgreSQL CTE.
 * Concurrent invocations cannot double-increment because PostgreSQL
 * row locks ensure each HELD row transitions to EXPIRED at most once.
 */
export async function expireStaleHolds(
  executor: SqlExecutor,
): Promise<{ expiredCount: number }> {
  const res = await executor.execute(sql`
    WITH expired AS (
      UPDATE holds
      SET status = 'EXPIRED'
      WHERE status = 'HELD' AND expires_at <= NOW()
      RETURNING id, inventory_id
    ),
    counts AS (
      SELECT inventory_id, COUNT(*)::int AS cnt
      FROM expired
      GROUP BY inventory_id
    ),
    restored AS (
      UPDATE inventory i
      SET available_units = LEAST(i.total_units, i.available_units + c.cnt),
          updated_at = NOW()
      FROM counts c
      WHERE i.id = c.inventory_id
      RETURNING c.cnt
    )
    SELECT COALESCE(SUM(cnt), 0)::int AS expired_count FROM counts
  `);

  const row = res.rows[0] as { expired_count?: number } | undefined;
  return { expiredCount: Number(row?.expired_count ?? 0) };
}

/**
 * Deterministic constraint search with lazy hold expiry and strict
 * server-side exclusion-zone enforcement. Returns anonymized listings only.
 */
export async function searchAvailableInventory(
  database: Database,
  filters: SearchFilters,
  agencyId: string,
): Promise<AnonymizedListing[]> {
  await expireStaleHolds(database);

  return database
    .select({
      id: inventory.id,
      tier: inventory.tier,
      postcodeDistrict: inventory.postcodeDistrict,
      availableUnits: inventory.availableUnits,
      totalUnits: inventory.totalUnits,
      ratePence: inventory.ratePence,
      ratePeriod: inventory.ratePeriod,
      acceptsLha: inventory.acceptsLha,
      acceptsCouncilGuarantee: inventory.acceptsCouncilGuarantee,
      requiresCouncilGuarantee: inventory.requiresCouncilGuarantee,
      constraints: inventory.constraints,
      updatedAt: inventory.updatedAt,
    })
    .from(inventory)
    .innerJoin(organizations, eq(inventory.providerOrgId, organizations.id))
    .where(and(...matchConditions(filters, agencyId)))
    .orderBy(asc(inventory.ratePence), asc(inventory.postcodeDistrict));
}

function matchConditions(filters: SearchFilters, agencyId: string) {
  const conditions = [
    sql`${inventory.verifiedAt}>clock_timestamp()-interval '24 hours'`,
    sql`(${inventory.providerOrgId}=${agencyId} OR (${organizations.role}='PROVIDER' AND EXISTS(SELECT 1 FROM partners p WHERE p.provider_id=${inventory.providerOrgId} AND p.agency_id=${agencyId} AND p.status='ACTIVE')))`,
    eq(organizations.verified, true),
    gt(inventory.availableUnits, 0),
  ];

  if (filters.tier) {
    conditions.push(eq(inventory.tier, filters.tier));
  }
  if (filters.ratePeriod) {
    conditions.push(eq(inventory.ratePeriod, filters.ratePeriod));
  }
  if (typeof filters.maxBudgetPence === "number") {
    conditions.push(lte(inventory.ratePence, filters.maxBudgetPence));
  }
  if (filters.exclusionDistricts.length > 0) {
    const normalized = filters.exclusionDistricts.map((d) =>
      d.trim().toUpperCase(),
    );
    conditions.push(notInArray(inventory.postcodeDistrict, normalized));
  }
  if (filters.acceptsLhaOnly) {
    conditions.push(eq(inventory.acceptsLha, true));
  }
  if (filters.acceptsCouncilGuaranteeOnly)
    conditions.push(eq(inventory.acceptsCouncilGuarantee, true));
  if (filters.noCouncilGuaranteeRequired) {
    conditions.push(eq(inventory.requiresCouncilGuarantee, false));
  }

  // Deterministic JSONB containment (@>) for requested hard constraints
  const containment: Record<string, unknown> = {};
  if (
    filters.requiredConstraints.single_sex &&
    filters.requiredConstraints.single_sex !== "NONE"
  ) {
    containment.single_sex = filters.requiredConstraints.single_sex;
  }
  if (filters.requiredConstraints.wheelchair_accessible === true) {
    containment.wheelchair_accessible = true;
  }
  if (filters.requiredConstraints.pets_allowed === true) {
    containment.pets_allowed = true;
  }
  if (filters.requiredConstraints.family_sized === true) {
    containment.family_sized = true;
  }

  if (Object.keys(containment).length > 0) {
    conditions.push(
      sql`${inventory.constraints} @> ${JSON.stringify(containment)}::jsonb`,
    );
  }

  return conditions;
}

/**
 * Atomically locks 1 available unit for 30 minutes using
 * SELECT ... FOR UPDATE SKIP LOCKED + conditional UPDATE available_units > 0.
 */
export async function placeAtomicHold(
  database: Database,
  params: {
    inventoryId: string;
    agencyOrgId: string;
    requestId: string;
    actor?: string;
    filters?: SearchFilters;
  },
): Promise<Hold> {
  return database.transaction(async (tx) => {
    await expireStaleHolds(tx);
    if (params.actor)
      await tx.execute(
        sql`SELECT set_config('voidlock.actor',${params.actor},true)`,
      );

    // Acquire row lock non-blockingly so racing transactions never double-book
    const lockRes = await tx.execute(sql`
      SELECT id, available_units
      FROM inventory
      WHERE id = ${params.inventoryId}
        AND available_units > 0
        AND verified_at>clock_timestamp()-interval '24 hours'
        AND EXISTS (SELECT 1 FROM organizations o WHERE o.id=inventory.provider_org_id AND o.verified AND
        (o.id=${params.agencyOrgId} OR (o.role='PROVIDER' AND EXISTS (SELECT 1 FROM partners p WHERE p.provider_id=o.id AND p.agency_id=${params.agencyOrgId} AND p.status='ACTIVE' FOR SHARE))))
      FOR UPDATE SKIP LOCKED
    `);

    if (lockRes.rows.length === 0) {
      throw new HoldConflictError(
        "Unit is no longer available or is currently locked by another placement.",
      );
    }

    // Recheck the submitted criteria while holding the inventory row lock.
    if (params.filters) {
      const eligible = await tx
        .select({ id: inventory.id })
        .from(inventory)
        .innerJoin(organizations, eq(inventory.providerOrgId, organizations.id))
        .where(
          and(
            eq(inventory.id, params.inventoryId),
            ...matchConditions(params.filters, params.agencyOrgId),
          ),
        )
        .limit(1);
      if (!eligible.length)
        throw new HoldConflictError(
          "Listing does not match the current search. Refresh results.",
        );
    }

    // Conditional decrement guarded by available_units > 0
    const decRes = await tx.execute(sql`
      UPDATE inventory
      SET available_units = available_units - 1,
          updated_at = NOW()
      WHERE id = ${params.inventoryId}
        AND available_units > 0
        AND NOT EXISTS (
          SELECT 1 FROM holds h
          WHERE h.inventory_id=inventory.id
            AND h.agency_org_id=${params.agencyOrgId}
            AND h.request_id=${params.requestId}
        )
      RETURNING id, available_units
    `);

    if (decRes.rows.length === 0) {
      throw new HoldConflictError(
        "This request has already been processed. Check your holds.",
      );
    }

    const [createdHold] = await tx
      .insert(holds)
      .values({
        inventoryId: params.inventoryId,
        agencyOrgId: params.agencyOrgId,
        requestId: params.requestId,
        externalCaseRef:
          "VL-" + randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase(),
        status: "HELD",
        expiresAt: sql`NOW() + INTERVAL '30 minutes'`,
      })
      .returning();

    return createdHold;
  });
}

/**
 * Provider confirms an active hold. Available units stay decremented.
 * Enforces strict provider ownership and non-expired HELD status.
 */
export async function confirmHold(
  database: Database,
  params: { actor?: string; holdId: string; providerOrgId: string },
): Promise<Hold> {
  return database.transaction(async (tx) => {
    await expireStaleHolds(tx);
    if (params.actor)
      await tx.execute(
        sql`SELECT set_config('voidlock.actor',${params.actor},true)`,
      );

    const res = await tx.execute(sql`
      UPDATE holds h
      SET status = 'CONFIRMED'
      FROM inventory i
      WHERE h.id = ${params.holdId}
        AND h.inventory_id = i.id
        AND i.provider_org_id = ${params.providerOrgId}
        AND h.status = 'HELD'
        AND h.expires_at > clock_timestamp()
        AND (h.agency_org_id=i.provider_org_id OR EXISTS(SELECT 1 FROM partners p WHERE p.agency_id=h.agency_org_id AND p.provider_id=i.provider_org_id AND p.status='ACTIVE' FOR SHARE))
      RETURNING h.*
    `);

    if (res.rows.length === 0) {
      throw new HoldConflictError(
        "Hold cannot be confirmed (not found, expired, or already processed).",
      );
    }

    const [confirmed] = await tx
      .select()
      .from(holds)
      .where(eq(holds.id, params.holdId))
      .limit(1);

    return confirmed;
  });
}

/**
 * Provider (owning inventory) or Agency (owning hold) releases an active HELD row
 * and atomically increments inventory.available_units back by 1.
 */
export async function releaseHold(
  database: Database,
  params: {
    actor?: string;
    holdId: string;
    actorOrgId: string;
    actorRole: OrgRole;
  },
): Promise<{ holdId: string; inventoryId: string }> {
  return database.transaction(async (tx) => {
    await expireStaleHolds(tx);
    if (params.actor)
      await tx.execute(
        sql`SELECT set_config('voidlock.actor',${params.actor},true)`,
      );

    let releasedInventoryId: string | undefined;

    if (params.actorRole === "PROVIDER") {
      const res = await tx.execute(sql`
        UPDATE holds h
        SET status = 'RELEASED'
        FROM inventory i
        WHERE h.id = ${params.holdId}
          AND h.inventory_id = i.id
          AND i.provider_org_id = ${params.actorOrgId}
          AND h.status = 'HELD'
        RETURNING h.inventory_id
      `);
      releasedInventoryId = (
        res.rows[0] as { inventory_id?: string } | undefined
      )?.inventory_id;
    } else if (params.actorRole === "AGENCY") {
      const res = await tx.execute(sql`
        UPDATE holds
        SET status = 'RELEASED'
        WHERE id = ${params.holdId}
          AND agency_org_id = ${params.actorOrgId}
          AND status = 'HELD'
        RETURNING inventory_id
      `);
      releasedInventoryId = (
        res.rows[0] as { inventory_id?: string } | undefined
      )?.inventory_id;
    } else {
      throw new HoldConflictError("Forbidden role for releasing hold", 403);
    }

    if (!releasedInventoryId) {
      throw new HoldConflictError(
        "Hold cannot be released (not found, expired, or already processed).",
      );
    }

    await tx.execute(sql`
      UPDATE inventory
      SET available_units = LEAST(total_units, available_units + 1),
          updated_at = NOW()
      WHERE id = ${releasedInventoryId}
    `);

    return { holdId: params.holdId, inventoryId: releasedInventoryId };
  });
}

/**
 * Atomic +1 / -1 availability stepper strictly scoped to the owning provider.
 */
export async function adjustProviderUnits(
  database: Database,
  params: {
    actor?: string;
    inventoryId: string;
    providerOrgId: string;
    delta: 1 | -1;
  },
): Promise<InventoryItem> {
  return database.transaction(async (tx) => {
    await expireStaleHolds(tx);
    if (params.actor)
      await tx.execute(
        sql`SELECT set_config('voidlock.actor',${params.actor},true)`,
      );
    await tx.execute(
      sql`SELECT id FROM inventory WHERE id=${params.inventoryId} AND provider_org_id=${params.providerOrgId} FOR UPDATE`,
    );
    const [updated] = await tx
      .update(inventory)
      .set({
        availableUnits: sql`${inventory.availableUnits} + ${params.delta}`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(inventory.id, params.inventoryId),
          eq(inventory.providerOrgId, params.providerOrgId),
          sql`${inventory.availableUnits} + ${params.delta} >= 0`,
          sql`${inventory.availableUnits} + ${params.delta} <= ${inventory.totalUnits} - (SELECT count(*) FROM holds WHERE inventory_id=${inventory.id} AND status='HELD')`,
        ),
      )
      .returning();

    if (!updated) {
      throw new HoldConflictError(
        params.delta === 1
          ? "Available units already at total capacity (or listing not found)."
          : "Available units already at 0 (or listing not found).",
      );
    }

    return updated;
  });
}

/**
 * Strictly gates provider contact details: ONLY revealed when a hold is CONFIRMED.
 */
export function gateProviderContact<
  T extends {
    status: Hold["status"];
    providerName: string;
    providerContactEmail: string;
    providerContactPhone: string;
  },
>(row: T) {
  if (row.status !== "CONFIRMED") {
    return {
      providerName: null,
      providerContactEmail: null,
      providerContactPhone: null,
    };
  }
  return {
    providerName: row.providerName,
    providerContactEmail: row.providerContactEmail,
    providerContactPhone: row.providerContactPhone,
  };
}
