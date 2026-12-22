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

/**
 * Frontend resources the SIMS backend (backend-api) serves, verified against its routes. In "real"
 * mode these go to the backend and everything else keeps the in-browser demo data, flagged on screen.
 * Keys are frontend resource names (document types, master-data registries, modules), not backend paths.
 */
export const BACKEND_RESOURCES = [
  "auth",
  "users",
  "roles",
  "permissions",
  "dashboard",
  "warehouses",
  "locations",
  "units",
  "item-classifications",
  "categories",
  "suppliers",
  "products",
  "employees",
  "property-classifications",
  "properties",
  "inventory",
  "stock-transfers",
  "stock-adjustments",
  "receiving",
  "issuances",
  "returns",
  "physical-counts",
  "property-assignments",
  "property-transfers",
  "property-returns",
  "property-disposals",
  "reports",
] as const;

export type BackendResource = (typeof BACKEND_RESOURCES)[number];

/**
 * Whether a frontend resource (e.g. "warehouses", "stock-transfers") is served by the real backend:
 * every supported resource in "real" mode; in "mock" mode only those named in
 * NEXT_PUBLIC_API_REAL_RESOURCES, so modules can be switched over one at a time.
 */
export function isRealResource(resource: string): boolean {
  if (apiConfig.mode === "real") return (BACKEND_RESOURCES as readonly string[]).includes(resource);
  return apiConfig.realResources.includes(resource);
}

/** Whether the backend serves any SIMS data in this build (real mode, or at least one real resource). */
export const usesBackend = apiConfig.mode === "real" || apiConfig.realResources.length > 0;

/**
 * Whether a request made through the shared base query goes to the in-browser mock API. Real-mode
 * endpoints call the backend client directly (services/api/backend/client.ts); only endpoints that
 * keep a plain `query`, such as sign-in, are routed here by their first path segment.
 */
export function shouldMock(url: string): boolean {
  const [resource] = resourcePath(url).split("/");
  return !(resource === "auth" && isRealResource("auth"));
}
