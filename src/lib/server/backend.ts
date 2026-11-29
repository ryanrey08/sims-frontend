/**
 * SERVER-ONLY helpers for the same-origin proxy to the SIMS backend (src/app/api/backend).
 * Never import this from a client component: it reads server-only env vars and the auth cookie.
 *
 * Why a proxy:
 *  - The backend authenticates with bearer tokens. Here the token lives in an httpOnly cookie
 *    that browser JavaScript cannot read (so an injected script cannot steal it), and it
 *    survives a page refresh.
 *  - The backend only allows browser origins listed in its CORS_ALLOWED_ORIGINS. Calling it
 *    server-to-server avoids opening the backend to cross-site requests.
 */
import { NextResponse, type NextRequest } from "next/server";

/** httpOnly cookie that holds the backend token. */
export const AUTH_COOKIE = "sims_token";

const DEFAULT_TIMEOUT_MS = 15_000;

/** e.g. http://localhost:8080/api/v1/sims (no trailing slash). */
export function backendBaseUrl(): string | null {
  const raw = process.env.SIMS_BACKEND_API_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

function timeoutMs(): number {
  const n = Number(process.env.SIMS_BACKEND_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

/** problem+json in the same shape the backend uses, for errors raised by the proxy itself. */
export function problem(status: number, code: string, detail: string): NextResponse {
  return NextResponse.json(
    { type: "about:blank", title: code, status, code, detail },
    { status, headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store" } },
  );
}

/**
 * Whether the Origin header names the host the browser sent this request to. Compared with the
 * Host (or a reverse proxy's X-Forwarded-Host) header, not `req.nextUrl.origin`, which reports the
 * bind address (http://0.0.0.0:3000) in Docker or behind a proxy.
 */
function isSameHost(origin: string, req: NextRequest): boolean {
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false; // includes Origin: null
  }
  const forwarded = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwarded || req.headers.get("host") || req.nextUrl.host;
  return originHost.toLowerCase() === host.toLowerCase();
}

/**
 * CSRF protection for every proxy request (same rules as the eBudget frontend). The cookie is
 * SameSite=Lax; requests must also come from this origin (Sec-Fetch-Site / Origin) and carry the
 * X-Requested-With header the app's API client always sends. A custom header forces a CORS
 * preflight, which these handlers never approve, so another site cannot send it.
 * Returns the 403 response to send, or null when the request may go on.
 */
export function rejectCrossSite(req: NextRequest): NextResponse | null {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return problem(403, "forbidden", "Cross-site requests are not allowed.");
  const origin = req.headers.get("origin");
  if (origin && !isSameHost(origin, req)) return problem(403, "forbidden", "Cross-site requests are not allowed.");
  if (req.headers.get("x-requested-with") !== "XMLHttpRequest") {
    return problem(403, "forbidden", "Missing X-Requested-With header.");
  }
  return null;
}

export function readToken(req: NextRequest): string | null {
  return req.cookies.get(AUTH_COOKIE)?.value ?? null;
}

/** Secure cookies whenever the site is served over HTTPS (directly or behind a TLS-terminating proxy). */
const isSecure = (req: NextRequest) =>
  req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";

/** Stores the backend token. `expiresAt` makes it persistent ("keep me signed in"); otherwise it is a session cookie. */
export function setTokenCookie(res: NextResponse, req: NextRequest, token: string, expiresAt: Date | null): void {
  res.cookies.set({
    name: AUTH_COOKIE,
    value: token,
    httpOnly: true,
    secure: isSecure(req),
    sameSite: "lax",
    path: "/",
    ...(expiresAt ? { expires: expiresAt } : {}),
  });
}

export function clearTokenCookie(res: NextResponse): void {
  res.cookies.delete(AUTH_COOKIE);
}

export interface BackendResult {
  status: number;
  /** Raw response body (JSON text) or null for 204. */
  body: string | null;
  headers: Headers;
}

/**
 * Calls the backend. Returns an error marker when it cannot be reached (down, DNS, timeout) so
 * callers can answer with a clean 503/504 instead of leaking connection details.
 */
export async function callBackend(
  req: NextRequest,
  path: string,
  init: { method: string; token?: string | null; body?: BodyInit | null; contentType?: string | null },
): Promise<BackendResult | { error: "unavailable" | "timeout" | "not_configured" }> {
  const base = backendBaseUrl();
  if (!base) return { error: "not_configured" };

  const headers = new Headers({ Accept: "application/json" });
  if (init.contentType) headers.set("Content-Type", init.contentType);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  const requestId = req.headers.get("x-request-id");
  if (requestId && /^[A-Za-z0-9._-]{1,64}$/.test(requestId)) headers.set("X-Request-Id", requestId);
  // Lets the backend rate-limit and audit per browser, not per proxy. Caddy replaces any value a
  // client sends with the real address, and the app only listens on the loopback behind it. The
  // backend only trusts X-Forwarded-For from private networks.
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) headers.set("X-Forwarded-For", forwardedFor);

  try {
    const res = await fetch(`${base}${path}`, {
      method: init.method,
      headers,
      body: init.body ?? undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs()),
    });
    const body = res.status === 204 ? null : await res.text();
    return { status: res.status, body, headers: res.headers };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return { error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "unavailable" };
  }
}

export function unreachable(error: "unavailable" | "timeout" | "not_configured"): NextResponse {
  if (error === "timeout") return problem(504, "backend_timeout", "The SIMS service did not respond in time.");
  if (error === "not_configured") return problem(503, "backend_unavailable", "The SIMS service is not configured.");
  return problem(503, "backend_unavailable", "The SIMS service is currently unavailable.");
}

/** Response headers worth passing back to the browser. */
const PASS_HEADERS = ["content-type", "retry-after", "x-request-id"];

export function relay(result: BackendResult, bodyOverride?: string | null): NextResponse {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of PASS_HEADERS) {
    const v = result.headers.get(h);
    if (v) headers.set(h, v);
  }
  const body = bodyOverride !== undefined ? bodyOverride : result.body;
  return new NextResponse(result.status === 204 ? null : body, { status: result.status, headers });
}
