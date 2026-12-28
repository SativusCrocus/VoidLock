import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  verifySessionToken,
  type SessionPayload,
} from "./token";
export * from "./token";
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session) return null;
  const { pool } = await import("../db");
  const { rowCount } = await pool.query(
    "SELECT 1 FROM users u JOIN organizations o ON o.id=u.org_id WHERE u.id=$1 AND o.id=$2 AND o.role=$3 AND o.verified AND u.email=$4 AND u.session_id=$5 AND u.mfa_secret IS NOT NULL",
    [session.sub, session.orgId, session.role, session.email, session.sid],
  );
  return rowCount ? session : null;
}
