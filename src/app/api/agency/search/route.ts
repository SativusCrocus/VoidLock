import { NextResponse } from "next/server";
import { db } from "@/db";
import { getSession } from "@/lib/session";
import { searchInventorySchema } from "@/lib/validation";
import { searchAvailableInventory } from "@/lib/voidlock-engine";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "AGENCY") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = searchInventorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid search filters" },
        { status: 400 },
      );
    }

    const results = await searchAvailableInventory(
      db,
      parsed.data,
      session.orgId,
    );
    return NextResponse.json({ results });
  } catch (err) {
    console.error("Agency search error:");
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
