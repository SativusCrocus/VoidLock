import { NextResponse } from "next/server";
import { db } from "@/db";
import { expireStaleHolds } from "@/lib/voidlock-engine";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization");
  return auth === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await expireStaleHolds(db);
  return NextResponse.json({
    ok: true,
    expiredCount: result.expiredCount,
    ranAt: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  return GET(request);
}
