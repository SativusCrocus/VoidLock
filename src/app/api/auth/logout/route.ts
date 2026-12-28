import { NextResponse } from "next/server";
import { pool } from "@/db";
import { getSession, clearSessionCookie } from "@/lib/session";

export async function POST() {
  const s = await getSession();
  if (s)
    await pool.query(
      "WITH gone AS (update users set session_id=null where id=$1 and session_id=$2 returning id) insert into events(kind,actor) select 'session.logout',id from gone",
      [s.sub, s.sid],
    );
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
