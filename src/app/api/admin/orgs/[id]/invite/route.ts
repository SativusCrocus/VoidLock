import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { generateInviteToken } from "@/lib/password";
import { getSession } from "@/lib/session";

const INVITE_TTL_MS = 1000 * 60 * 60 * 48; // 48 hours

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = (await context.params).id;
  const { rawToken, tokenHash } = generateInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

  const [updated] = await db
    .update(organizations)
    .set({
      inviteTokenHash: tokenHash,
      inviteExpiresAt: expiresAt,
    })
    .where(
      and(
        eq(organizations.id, orgId),
        eq(organizations.verified, true),
        ne(organizations.role, "ADMIN"),
      ),
    )
    .returning({ id: organizations.id, name: organizations.name });

  if (!updated) {
    return NextResponse.json(
      { error: "Organization not found" },
      { status: 404 },
    );
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ?? new URL(_request.url).origin;
  const inviteUrl = `${baseUrl.replace(/\/$/, "")}/invite#token=${rawToken}`;

  return NextResponse.json({
    orgId: updated.id,
    orgName: updated.name,
    inviteUrl,
    expiresAt: expiresAt.toISOString(),
  });
}
