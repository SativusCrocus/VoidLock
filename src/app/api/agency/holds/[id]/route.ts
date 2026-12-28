import { NextResponse } from "next/server";
import { db } from "@/db";
import { getSession } from "@/lib/session";
import { HoldConflictError, releaseHold } from "@/lib/voidlock-engine";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session || session.role !== "AGENCY") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const released = await releaseHold(db, {
      holdId: (await context.params).id,
      actor: session.sub,
      actorOrgId: session.orgId,
      actorRole: "AGENCY",
    });
    return NextResponse.json({ released });
  } catch (err) {
    if (err instanceof HoldConflictError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode },
      );
    }
    console.error("Agency release hold error:");
    return NextResponse.json(
      { error: "Failed to release hold" },
      { status: 500 },
    );
  }
}
