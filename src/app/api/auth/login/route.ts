import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { organizations, users } from "@/db/schema";
import { verifyPassword } from "@/lib/password";
import { beginMfa } from "@/lib/mfa";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid email or password format" },
        { status: 400 },
      );
    }

    const { email, password } = parsed.data;

    const rows = await db
      .select({
        userId: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        orgId: organizations.id,
        orgName: organizations.name,
        role: organizations.role,
        verified: organizations.verified,
      })
      .from(users)
      .innerJoin(organizations, eq(users.orgId, organizations.id))
      .where(eq(users.email, email))
      .limit(1);

    const record = rows[0];
    if (record) {
      const attempt = await pool.query(
        "UPDATE users SET retry_after=clock_timestamp()+interval '2 seconds' WHERE id=$1 AND (retry_after IS NULL OR retry_after<=clock_timestamp()) RETURNING id",
        [record.userId],
      );
      if (!attempt.rowCount)
        return NextResponse.json(
          { error: "Try again shortly" },
          { status: 429 },
        );
    }
    const valid = verifyPassword(
      password,
      record?.passwordHash ?? "scrypt$dummy$" + "00".repeat(64),
    );
    if (!record || !valid) {
      if (record)
        await pool.query(
          "insert into events(kind,subject) values('login.denied',$1)",
          [record.userId],
        );
      return NextResponse.json(
        { error: "Invalid credentials" },
        { status: 401 },
      );
    }

    if (!record.verified) {
      return NextResponse.json(
        { error: "Organization is not verified. Contact VoidLock Admin." },
        { status: 403 },
      );
    }

    return await beginMfa(record.userId, record.email);
  } catch (err) {
    console.error("Login error:");
    return NextResponse.json(
      { error: "Authentication service error" },
      { status: 500 },
    );
  }
}
