import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { holds, inventory, organizations } from "@/db/schema";
import { getSession } from "@/lib/session";
import { placeHoldSchema } from "@/lib/validation";
import {
  HoldConflictError,
  expireStaleHolds,
  gateProviderContact,
  placeAtomicHold,
} from "@/lib/voidlock-engine";

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "AGENCY") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await expireStaleHolds(db);

  const rows = await db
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
      accessible: sql<boolean>`${organizations.verified} AND (${inventory.providerOrgId}=${session.orgId} OR EXISTS(SELECT 1 FROM partners p WHERE p.agency_id=${session.orgId} AND p.provider_id=${inventory.providerOrgId} AND p.status='ACTIVE'))`,
      providerName: organizations.name,
      providerContactEmail: organizations.contactEmail,
      providerContactPhone: organizations.contactPhone,
    })
    .from(holds)
    .innerJoin(inventory, eq(holds.inventoryId, inventory.id))
    .innerJoin(organizations, eq(inventory.providerOrgId, organizations.id))
    .where(eq(holds.agencyOrgId, session.orgId))
    .orderBy(desc(holds.createdAt))
    .limit(50);

  // Strictly redact provider contact details unless status === CONFIRMED
  const sanitized = rows.map((row) => ({
    id: row.id,
    inventoryId: row.inventoryId,
    externalCaseRef: row.externalCaseRef,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    tier: row.tier,
    postcodeDistrict: row.postcodeDistrict,
    ratePence: row.ratePence,
    ratePeriod: row.ratePeriod,
    ...gateProviderContact(
      row.accessible ? row : { ...row, status: "RELEASED" },
    ),
  }));

  return NextResponse.json({ holds: sanitized });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "AGENCY") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = placeHoldSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid hold request" },
        { status: 400 },
      );
    }

    const hold = await placeAtomicHold(db, {
      inventoryId: parsed.data.inventoryId,
      filters: parsed.data.filters,
      agencyOrgId: session.orgId,
      requestId: parsed.data.requestId,
      actor: session.sub,
    });

    return NextResponse.json({ hold }, { status: 201 });
  } catch (err) {
    if (err instanceof HoldConflictError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode },
      );
    }
    if ((err as any)?.cause?.code === "23505")
      return NextResponse.json(
        { error: "Request already used." },
        { status: 409 },
      );
    console.error("Place hold error:");
    return NextResponse.json(
      { error: "Failed to place hold" },
      { status: 500 },
    );
  }
}
