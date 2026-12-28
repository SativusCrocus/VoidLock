import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { holds, inventory, organizations } from "@/db/schema";
import { getSession } from "@/lib/session";
import { createOrgSchema } from "@/lib/validation";
import { expireStaleHolds } from "@/lib/voidlock-engine";

export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await expireStaleHolds(db);

  const orgList = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      role: organizations.role,
      contactEmail: organizations.contactEmail,
      contactPhone: organizations.contactPhone,
      verified: organizations.verified,
      hasPendingInvite: organizations.inviteTokenHash,
      inviteExpiresAt: organizations.inviteExpiresAt,
      createdAt: organizations.createdAt,
    })
    .from(organizations)
    .orderBy(desc(organizations.createdAt));

  const agencyOrg = alias(organizations, "agency_org");
  const providerOrg = alias(organizations, "provider_org");

  const auditLog = await db
    .select({
      holdId: holds.id,
      externalCaseRef: holds.externalCaseRef,
      status: holds.status,
      expiresAt: holds.expiresAt,
      createdAt: holds.createdAt,
      tier: inventory.tier,
      postcodeDistrict: inventory.postcodeDistrict,
      agencyName: agencyOrg.name,
      providerName: providerOrg.name,
    })
    .from(holds)
    .innerJoin(inventory, eq(holds.inventoryId, inventory.id))
    .innerJoin(agencyOrg, eq(holds.agencyOrgId, agencyOrg.id))
    .innerJoin(providerOrg, eq(inventory.providerOrgId, providerOrg.id))
    .orderBy(desc(holds.createdAt))
    .limit(100);

  return NextResponse.json({
    organizations: orgList.map((o) => ({
      ...o,
      hasPendingInvite: Boolean(o.hasPendingInvite),
    })),
    auditLog,
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = createOrgSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid organization data",
        },
        { status: 400 },
      );
    }

    const [created] = await db
      .insert(organizations)
      .values(parsed.data)
      .returning({
        id: organizations.id,
        name: organizations.name,
        role: organizations.role,
        contactEmail: organizations.contactEmail,
        contactPhone: organizations.contactPhone,
        verified: organizations.verified,
        createdAt: organizations.createdAt,
      });

    return NextResponse.json({ organization: created }, { status: 201 });
  } catch (err) {
    console.error("Create org error:");
    return NextResponse.json(
      { error: "Failed to create organization" },
      { status: 500 },
    );
  }
}
