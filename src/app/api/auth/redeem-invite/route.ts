import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { organizations, users } from "@/db/schema";
import { hashInviteToken, hashPassword } from "@/lib/password";
import {
  roleHomePath,
  setSessionCookie,
  signSessionToken,
} from "@/lib/session";
import { redeemInviteSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = redeemInviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid invite payload" },
        { status: 400 },
      );
    }

    const { token, email, password } = parsed.data;
    const tokenHash = hashInviteToken(token);

    const result = await db.transaction(async (tx) => {
      // Atomically consume the one-time invite token
      const [org] = await tx
        .update(organizations)
        .set({
          inviteTokenHash: null,
          inviteExpiresAt: null,
        })
        .where(
          and(
            eq(organizations.inviteTokenHash, tokenHash),
            eq(organizations.verified, true),
            gt(organizations.inviteExpiresAt, new Date()),
          ),
        )
        .returning({
          id: organizations.id,
          name: organizations.name,
          role: organizations.role,
        });

      if (!org || org.role === "ADMIN") {
        return {
          error: "Invite token is invalid, expired, or already used",
          status: 400 as const,
        };
      }

      // Check for duplicate email before inserting (transaction rolls back if thrown)
      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing.length > 0) {
        throw new Error("EMAIL_EXISTS");
      }

      const [createdUser] = await tx
        .insert(users)
        .values({
          orgId: org.id,
          email,
          passwordHash: hashPassword(password),
        })
        .returning({ id: users.id, email: users.email });

      return { user: createdUser, org };
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    const jwt = await signSessionToken({
      sub: result.user.id,
      email: result.user.email,
      orgId: result.org.id,
      orgName: result.org.name,
      role: result.org.role,
    });

    await setSessionCookie(jwt);

    return NextResponse.json(
      {
        role: result.org.role,
        orgName: result.org.name,
        redirectTo: roleHomePath(result.org.role),
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof Error && err.message === "EMAIL_EXISTS") {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 },
      );
    }
    console.error("Invite redemption error:");
    return NextResponse.json(
      { error: "Failed to redeem invite" },
      { status: 500 },
    );
  }
}
