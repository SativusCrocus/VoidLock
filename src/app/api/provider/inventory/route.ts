import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { holds, inventory, organizations } from "@/db/schema";
import { getSession } from "@/lib/session";
import { createInventorySchema } from "@/lib/validation";
import { expireStaleHolds } from "@/lib/voidlock-engine";

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "PROVIDER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await expireStaleHolds(db);

  // Strict tenant isolation: only this provider's inventory
  const listings = await db
    .select()
    .from(inventory)
    .where(eq(inventory.providerOrgId, session.orgId))
    .orderBy(desc(inventory.updatedAt));

  // Strict tenant isolation: only holds on this provider's inventory
  const incomingHolds = await db
    .select({
      id: holds.id,
      inventoryId: holds.inventoryId,
      externalCaseRef: holds.externalCaseRef,
      status: holds.status,
      expiresAt: holds.expiresAt,
      createdAt: holds.createdAt,
      tier: inventory.tier,
      postcodeDistrict: inventory.postcodeDistrict,
      ratePence: inventory.ratePence,
      ratePeriod: inventory.ratePeriod,
      agencyName: organizations.name,
    })
    .from(holds)
    .innerJoin(inventory, eq(holds.inventoryId, inventory.id))
    .innerJoin(organizations, eq(holds.agencyOrgId, organizations.id))
    .where(eq(inventory.providerOrgId, session.orgId))
    .orderBy(desc(holds.createdAt))
    .limit(50);

  return NextResponse.json({ listings, incomingHolds });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "PROVIDER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = createInventorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid listing payload" },
        { status: 400 },
      );
    }

    const [created] = await db
      .insert(inventory)
      .values({
        providerOrgId: session.orgId,
        ...parsed.data,
        acceptsCouncilGuarantee:
          parsed.data.requiresCouncilGuarantee ||
          parsed.data.acceptsCouncilGuarantee,
      })
      .returning();

    return NextResponse.json({ listing: created }, { status: 201 });
  } catch (err) {
    console.error("Create listing error:");
    return NextResponse.json(
      { error: "Failed to create listing" },
      { status: 500 },
    );
  }
}
