import { test, expect } from "vitest";
import { db, pool } from "../../db";
import { inventory } from "../../db/schema";
import { eq } from "drizzle-orm";
import {
  placeAtomicHold,
  confirmHold,
  releaseHold,
  adjustProviderUnits,
  expireStaleHolds,
  searchAvailableInventory,
  HoldConflictError,
} from "../voidlock-engine";
import { searchInventorySchema } from "../validation";
test.skipIf(process.env.TEST_LOCAL_DB !== "yes")(
  "one unit survives contention, ownership checks, release and concurrent expiry",
  async () => {
    expect(new URL(process.env.DATABASE_URL!).hostname).toMatch(
      /^(localhost|127\.0\.0\.1)$/,
    );
    const providerOrgId = "30000000-0000-4000-8000-000000000001",
      agencyOrgId = "20000000-0000-4000-8000-000000000001";
    const [{ id: inventoryId }] = await db
      .insert(inventory)
      .values({
        providerOrgId,
        tier: "TEMP_UNIT",
        postcodeDistrict: "BD1",
        ratePence: 4200,
        ratePeriod: "NIGHTLY",
        availableUnits: 1,
        totalUnits: 1,
        verifiedAt: new Date(),
        constraints: {
          single_sex: "NONE",
          wheelchair_accessible: true,
          pets_allowed: false,
          family_sized: false,
        },
      })
      .returning();
    const lock = (n = 0) =>
      placeAtomicHold(db, {
        agencyOrgId,
        inventoryId,
        requestId: crypto.randomUUID(),
        filters: searchInventorySchema.parse({
          exclusion_districts: ["LS1", "LS6"],
        }),
      });
    try {
      const results = await searchAvailableInventory(
        db,
        searchInventorySchema.parse({ exclusionDistricts: ["bd1"] }),
        agencyOrgId,
      );
      expect(results.some((x) => x.id === inventoryId)).toBe(false);
      const jobs = await Promise.allSettled(
        Array.from({ length: 12 }, (_, n) => lock(n)),
      );
      const won = jobs.filter((x) => x.status === "fulfilled");
      expect(won).toHaveLength(1);
      const stock = async () =>
        Number(
          (
            await pool.query(
              "SELECT available_units FROM inventory WHERE id=$1",
              [inventoryId],
            )
          ).rows[0].available_units,
        );
      expect(await stock()).toBe(0);
      expect(
        (
          await pool.query(
            "SELECT id FROM holds WHERE inventory_id=$1 AND status='HELD'",
            [inventoryId],
          )
        ).rowCount,
      ).toBe(1);
      for (const r of jobs)
        if (r.status === "rejected")
          expect(r.reason).toBeInstanceOf(HoldConflictError);
      const holdId = won[0].value.id;
      await expect(
        adjustProviderUnits(db, { inventoryId, providerOrgId, delta: 1 }),
      ).rejects.toBeInstanceOf(HoldConflictError);
      await expect(
        confirmHold(db, {
          holdId,
          providerOrgId: providerOrgId.slice(0, -1) + "2",
        }),
      ).rejects.toBeInstanceOf(HoldConflictError);
      await releaseHold(db, {
        holdId,
        actorRole: "AGENCY",
        actorOrgId: agencyOrgId,
      });
      expect(await stock()).toBe(1);
      const h = await lock();
      await pool.query(
        "update holds set expires_at=now()-interval '1 second' where id=$1",
        [h.id],
      );
      await Promise.all([expireStaleHolds(db), expireStaleHolds(db)]);
      expect(
        (await pool.query("select status from holds where id=$1", [h.id]))
          .rows[0].status,
      ).toBe("EXPIRED");
      expect(await stock()).toBe(1);
      const last = await lock();
      expect(
        (await confirmHold(db, { holdId: last.id, providerOrgId })).status,
      ).toBe("CONFIRMED");
      await expect(lock()).rejects.toBeInstanceOf(HoldConflictError);
    } finally {
      await db.delete(inventory).where(eq(inventory.id, inventoryId));
      await pool.end();
    }
  },
  15000,
);
