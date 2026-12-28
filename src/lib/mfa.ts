import { EncryptJWT, jwtDecrypt } from "jose";
import { Secret, TOTP } from "otpauth";
import { randomBytes, createHash } from "node:crypto";
import { pool } from "@/db";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import QRCode from "qrcode";

export const challengeCookie = "vl_challenge";
export function encryptionKey() {
  const value = process.env.MFA_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(value) || value === process.env.JWT_SECRET)
    throw Error("Missing independent MFA_KEY");
  return Buffer.from(value, "hex");
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function beginMfa(id: string, email: string, status = 200) {
  const secret = new Secret({ size: 20 });
  const token = randomBytes(32).toString("base64url");
  const sealed = await new EncryptJWT({ seed: secret.base32 })
    .setSubject(id)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .encrypt(encryptionKey());
  const r = await pool.query(
    `UPDATE users SET challenge=$2,challenge_until=now()+interval '5 minutes',attempts=0,
 mfa_pending=CASE WHEN mfa_secret is null THEN $3 END WHERE id=$1 RETURNING mfa_secret IS NULL AS setup`,
    [id, digest(token), sealed],
  );
  const uri = new TOTP({ issuer: "VoidLock", label: email, secret }).toString();
  const options = r.rows[0].setup
    ? { qr: await QRCode.toDataURL(uri, { width: 230 }), manual: secret.base32 }
    : {};
  (await cookies()).set(challengeCookie, token, {
    path: "/api/auth",
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 300,
  });
  return NextResponse.json(
    { mfa: true, ...options },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
export async function checkCode(id: string, encrypted: string, code: string) {
  const { payload } = await jwtDecrypt(encrypted, encryptionKey(), {
    subject: id,
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  const totp = new TOTP({ secret: String(payload.seed) });
  const timestamp = Date.now();
  const delta = totp.validate({ token: code, timestamp, window: 1 });
  return delta === null ? null : Math.floor(timestamp / 30000) + delta;
}
