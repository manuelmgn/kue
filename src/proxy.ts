import { type NextRequest, NextResponse } from "next/server";
import { sanitizeNextPath } from "@/domain/auth-redirect";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";

const PUBLIC_AUTH_PATHS = new Set(["/login", "/register"]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_AUTH_PATHS.has(pathname)) {
    return true;
  }
  if (
    pathname === "/api/health" ||
    pathname === "/offline" ||
    pathname === "/robots.txt" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/apple-touch-icon-precomposed.png" ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/splash/")
  ) {
    return true;
  }
  return false;
}

function generateNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function applyCsp(request: NextRequest): { requestHeaders: Headers; csp: string } {
  const nonce = generateNonce();
  const csp = buildCspHeader(nonce);
  const requestHeaders = new Headers(request.headers);
  // Next.js extracts the nonce from the request CSP header and applies it to
  // framework and flight inline scripts automatically during dynamic rendering
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  return { requestHeaders, csp };
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const { requestHeaders, csp } = applyCsp(request);

  if (pathname.startsWith("/api/")) {
    // Route Handlers enforce full DB-backed session verification and return JSON 401/403
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }

  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (!isPublicPath(pathname) && !hasSessionCookie) {
    const loginUrl = new URL("/login", request.url);
    const nextValue = sanitizeNextPath(`${pathname}${search}`);
    if (nextValue !== "/") {
      loginUrl.searchParams.set("next", nextValue);
    }
    const response = NextResponse.redirect(loginUrl);
    response.headers.set("Content-Security-Policy", csp);
    return response;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|apple-touch-icon(?:-precomposed)?\\.png|icons/|splash/|manifest\\.webmanifest|sw\\.js|robots\\.txt).*)",
  ],
};
