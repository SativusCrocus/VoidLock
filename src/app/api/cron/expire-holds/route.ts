import { NextResponse } from "next/server";
import { db, pool } from "@/db";
import { expireStaleHolds } from "@/lib/voidlock-engine";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const auth = request.headers.get("authorization");
  return auth === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await expireStaleHolds(db);
  const { rowCount } = await pool.query(
    "DELETE FROM holds WHERE status<>'HELD' AND closed_at < now()-interval '90 days'",
  );
  await pool.query(
    "DELETE FROM events WHERE occurred_at < now()-interval '180 days'",
  );
  await pool.query(
    "UPDATE users SET challenge=null,challenge_until=null,mfa_pending=null WHERE challenge_until<=now()",
  );
  await pool.query(
    "UPDATE organizations SET invite_token_hash=null,invite_expires_at=null WHERE invite_expires_at<=now()",
  );
  await pool.query(
    "UPDATE partners SET status='REVOKED',changed_at=now() WHERE status='PENDING' AND changed_at<=now()-interval '7 days'",
  );
  await pool.query(
    "DELETE FROM partners WHERE status='REVOKED' AND changed_at<now()-interval '90 days'",
  );
  return NextResponse.json({
    purged: rowCount,
    ok: true,
    expiredCount: result.expiredCount,
    ranAt: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  return GET(request);
}
