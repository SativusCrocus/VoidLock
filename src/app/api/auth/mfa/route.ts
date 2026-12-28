import { cookies } from "next/headers";
import { pool } from "@/db";
import { challengeCookie, checkCode, digest } from "@/lib/mfa";
import {
  signSessionToken,
  setSessionCookie,
  roleHomePath,
} from "@/lib/session";
export async function POST(request: Request) {
  const jar = await cookies(),
    key = jar.get(challengeCookie)?.value,
    body = await request.json().catch(() => null);
  const denied = () =>
    Response.json(
      {
        error:
          "Code invalid, reused or expired. Sign in again after five attempts.",
      },
      { status: 401 },
    );
  if (!key || typeof body?.code !== "string" || !/^\d{6}$/.test(body.code))
    return denied();
  const hash = digest(key);
  const {
    rows: [user],
  } = await pool.query(
    `UPDATE users SET attempts=attempts+1 WHERE challenge=$1 AND challenge_until>now() AND attempts<5 RETURNING id,coalesce(mfa_secret,mfa_pending) AS sealed`,
    [hash],
  );
  if (!user) return denied();
  const step = await checkCode(user.id, user.sealed, body.code).catch(
    () => null,
  );
  if (!step) {
    await pool.query("INSERT INTO events(kind,actor) VALUES('mfa.denied',$1)", [
      user.id,
    ]);
    return denied();
  }
  const {
    rows: [s],
  } = await pool.query(
    `WITH success AS (
 UPDATE users u SET mfa_secret=coalesce(mfa_secret,mfa_pending),mfa_pending=null,last_step=$3,session_id=gen_random_uuid(),challenge=null,challenge_until=null
 FROM organizations o WHERE u.id=$1 AND o.id=u.org_id AND o.verified AND u.challenge=$2 AND u.challenge_until>now() AND last_step<$3
 RETURNING u.id AS sub,u.email,o.id AS "orgId",o.name AS "orgName",o.role,u.session_id AS sid
 ), logged AS (INSERT INTO events(kind,actor) SELECT 'mfa.login',sub FROM success)
 SELECT * FROM success`,
    [user.id, hash, step],
  );
  if (!s) return denied();
  await setSessionCookie(await signSessionToken(s));
  jar.set(challengeCookie, "", { path: "/api/auth", maxAge: 0 });
  return Response.json({ redirectTo: roleHomePath(s.role) });
}
