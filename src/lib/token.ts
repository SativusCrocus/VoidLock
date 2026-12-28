import { SignJWT, jwtVerify } from "jose";

export type OrgRole = "ADMIN" | "AGENCY" | "PROVIDER";

export interface SessionPayload {
  sub: string;
  sid: string;
  email: string;
  orgId: string;
  orgName: string;
  role: OrgRole;
}

export const SESSION_COOKIE_NAME = "voidlock_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 8;

function getJwtSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32)
    throw Error("Missing session configuration");
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  payload: SessionPayload,
): Promise<string> {
  return new SignJWT({
    sid: payload.sid,
    email: payload.email,
    orgId: payload.orgId,
    orgName: payload.orgName,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecretKey());
}

export async function verifySessionToken(
  token: string,
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.sid !== "string" ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.orgId !== "string" ||
      typeof payload.orgName !== "string" ||
      (payload.role !== "ADMIN" &&
        payload.role !== "AGENCY" &&
        payload.role !== "PROVIDER")
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      sid: payload.sid,
      email: payload.email,
      orgId: payload.orgId,
      orgName: payload.orgName,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export function roleHomePath(role: OrgRole): string {
  switch (role) {
    case "ADMIN":
      return "/admin";
    case "PROVIDER":
      return "/provider";
    case "AGENCY":
      return "/agency";
  }
}
