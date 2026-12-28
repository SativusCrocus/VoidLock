import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  roleHomePath,
  verifySessionToken,
  type OrgRole,
} from "./lib/token";

const PUBLIC_PATHS = [
  "/login",
  "/invite",
  "/api/auth/login",
  "/api/auth/mfa",
  "/api/auth/logout",
  "/api/auth/redeem-invite",
  "/api/cron/expire-holds",
];

function requiredRoleForPath(pathname: string): OrgRole | null {
  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    return "ADMIN";
  }
  if (
    pathname.startsWith("/provider") ||
    pathname.startsWith("/api/provider")
  ) {
    return "PROVIDER";
  }
  if (pathname.startsWith("/agency") || pathname.startsWith("/api/agency")) {
    return "AGENCY";
  }
  return null;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    Number(request.headers.get("content-length")) > 16384 &&
    pathname.startsWith("/api/")
  )
    return new NextResponse(null, { status: 413 });
  if (
    !/^[a-f0-9]{64}$/i.test(process.env.MFA_KEY || "") ||
    process.env.MFA_KEY === process.env.JWT_SECRET ||
    !process.env.DATABASE_URL ||
    (process.env.JWT_SECRET?.length ?? 0) < 32
  )
    return new NextResponse("Workspace unavailable", { status: 503 });
  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/cron/") &&
    request.headers.get("origin") !==
      (process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin)
  )
    return new NextResponse(null, { status: 403 });

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname === "/robots.txt"
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  // Root redirect
  if (pathname === "/") {
    const dest = session ? roleHomePath(session.role) : "/login";
    return NextResponse.redirect(new URL(dest, request.url));
  }

  // Public auth/cron paths
  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  const isApi = pathname.startsWith("/api/");

  if (!session) {
    if (isApi) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const requiredRole = requiredRoleForPath(pathname);
  if (requiredRole && session.role !== requiredRole) {
    if (isApi) {
      return NextResponse.json(
        { error: `Forbidden: requires ${requiredRole} role` },
        { status: 403 },
      );
    }
    return NextResponse.redirect(
      new URL(roleHomePath(session.role), request.url),
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*woff2).*)"],
};
