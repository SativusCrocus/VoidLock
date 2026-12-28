import { NextResponse } from "next/server";
import { db } from "@/db";
import { getSession } from "@/lib/session";
import { providerHoldActionSchema } from "@/lib/validation";
import {
  HoldConflictError,
  confirmHold,
  releaseHold,
} from "@/lib/voidlock-engine";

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
    const parsed = providerHoldActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Action must be CONFIRM or RELEASE" },
        { status: 400 },
      );
    }

    if (parsed.data.action === "CONFIRM") {
      const hold = await confirmHold(db, {
        holdId: (await context.params).id,
        actor: session.sub,
        providerOrgId: session.orgId,
      });
      return NextResponse.json({ hold: { id: hold.id, status: hold.status } });
    }

    const released = await releaseHold(db, {
      holdId: (await context.params).id,
      actor: session.sub,
      actorOrgId: session.orgId,
      actorRole: "PROVIDER",
    });
    return NextResponse.json({ released });
  } catch (err) {
    if (err instanceof HoldConflictError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode },
      );
    }
    console.error("Provider hold action error:");
    return NextResponse.json(
      { error: "Failed to process hold action" },
      { status: 500 },
    );
  }
}
