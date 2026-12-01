import { NextResponse, type NextRequest } from "next/server";

const SESSION_HINT_COOKIE = "cadence_session";
const REFRESH_COOKIE = "cadence_refresh_token";

function sanitizeNext(raw: string | null): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/login")) {
    return "/";
  }
  return trimmed;
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSessionCookie =
    request.cookies.has(SESSION_HINT_COOKIE) || request.cookies.has(REFRESH_COOKIE);

  if (pathname === "/login") {
    const reason = request.nextUrl.searchParams.get("reason");
    if (hasSessionCookie && !reason) {
      const target = sanitizeNext(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(new URL(target, request.url));
    }
    const res = NextResponse.next();
    if (reason && hasSessionCookie) {
      res.cookies.delete(SESSION_HINT_COOKIE);
    }
    return res;
  }

  if (!hasSessionCookie) {
    const loginUrl = new URL("/login", request.url);
    const fullTarget = `${pathname}${search}`;
    if (fullTarget && fullTarget !== "/") {
      loginUrl.searchParams.set("next", fullTarget);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/meetings/:path*"],
};
