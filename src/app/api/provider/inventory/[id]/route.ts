import { NextResponse } from "next/server";
import { db } from "@/db";
import { getSession } from "@/lib/session";
import { adjustUnitsSchema } from "@/lib/validation";
import { HoldConflictError, adjustProviderUnits } from "@/lib/voidlock-engine";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session || session.role !== "PROVIDER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = adjustUnitsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Delta must be +1 or -1" },
        { status: 400 },
      );
    }

    const updated = await adjustProviderUnits(db, {
      inventoryId: (await context.params).id,
      actor: session.sub,
      providerOrgId: session.orgId,
      delta: parsed.data.delta,
    });

    return NextResponse.json({ listing: updated });
  } catch (err) {
    if (err instanceof HoldConflictError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode },
      );
    }
    console.error("Adjust units error:");
    return NextResponse.json(
      { error: "Failed to update availability" },
      { status: 500 },
    );
  }
}
