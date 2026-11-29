export type ApiMode = "mock" | "real";

function readMode(): ApiMode {
  const value = process.env.NEXT_PUBLIC_API_MODE;
  return value === "real" ? "real" : "mock";
}

/** Comma-separated resource names, e.g. "auth,users". Empty entries are ignored. */
function readList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().replace(/^\/+|\/+$/g, ""))
    .filter(Boolean);
}

/** Centralized API configuration, read from public (non-secret) environment variables. */
export const apiConfig = {
  /** "real": every request goes to the backend. "mock": only `realResources` do. */
  mode: readMode(),
  /**
   * In mock mode, the resources served by the real backend anyway, e.g. "auth" so people sign in
   * with real accounts while the screens the backend does not serve yet keep demo data.
   */
  realResources: readList(process.env.NEXT_PUBLIC_API_REAL_RESOURCES),
  /**
   * Where real requests go. Defaults to this app's own same-origin proxy (src/app/api/backend),
   * which keeps the backend token in an httpOnly cookie.
   */
  baseUrl: (process.env.NEXT_PUBLIC_API_BASE_URL || "/api/backend").replace(/\/$/, ""),
  mockDelayMs: Number(process.env.NEXT_PUBLIC_MOCK_DELAY_MS ?? 400),
  timeoutMs: 20000,
} as const;

/**
 * Stored in place of a token when the real token is in the httpOnly cookie. It is never sent
 * to the backend; the mock API accepts it so demo screens work for people signed in for real.
 */
export const COOKIE_SESSION_TOKEN = "httponly-cookie";

/** Path without query string or leading slash, e.g. "auth/me" or "users/42/status". */
export function resourcePath(url: string): string {
  return url.split("?")[0].replace(/^\/+/, "");
}

/** Whether a request goes to the in-browser mock API instead of the real backend. */
export function shouldMock(url: string): boolean {
  if (apiConfig.mode === "real") return false;
  const path = resourcePath(url);
  return !apiConfig.realResources.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** Whether a whole resource (e.g. "auth") is served by the real backend. */
export function isRealResource(resource: string): boolean {
  return !shouldMock(`/${resource}`);
}
