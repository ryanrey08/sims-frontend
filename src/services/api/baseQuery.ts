import { fetchBaseQuery, type BaseQueryFn, type FetchArgs, type FetchBaseQueryError } from "@reduxjs/toolkit/query/react";
import type { ApiError } from "@/types/api";
import { toQueryString } from "@/lib/utils/query";
import { sessionExpired } from "@/store/features/authSlice";
import { apiConfig, shouldMock } from "./apiConfig";

export type AppBaseQuery = BaseQueryFn<string | FetchArgs, unknown, ApiError>;

/**
 * Real requests go to the same-origin proxy (src/app/api/backend), which adds the backend token
 * from the httpOnly cookie. The browser sends that cookie by itself; no token is handled here.
 */
const rawRealBaseQuery = fetchBaseQuery({
  baseUrl: apiConfig.baseUrl,
  timeout: apiConfig.timeoutMs,
  credentials: "same-origin",
  paramsSerializer: (params) => toQueryString(params),
  prepareHeaders: (headers) => {
    headers.set("Accept", "application/json");
    // Required by the proxy's cross-site check (rejectCrossSite in src/lib/server/backend.ts).
    headers.set("X-Requested-With", "XMLHttpRequest");
    return headers;
  },
});

/** Converts any fetchBaseQuery error into the app-wide ApiError shape. */
export function normalizeError(error: FetchBaseQueryError): ApiError {
  if (typeof error.status === "number") {
    // The backend answers with problem+json (`detail`); the mock API with `message`.
    const data = (error.data ?? {}) as { message?: string; detail?: string; errors?: Record<string, string[] | string> };
    const errors = data.errors
      ? Object.fromEntries(
          Object.entries(data.errors).map(([field, value]) => [field, Array.isArray(value) ? value : [value]]),
        )
      : undefined;
    const fallback =
      error.status === 401
        ? "Your session has expired. Please sign in again."
        : error.status === 403
          ? "You do not have permission to perform this action."
          : error.status === 404
            ? "The requested record was not found."
            : error.status >= 500
              ? "The server encountered an error. Please try again later."
              : "The request could not be completed.";
    // Laravel's generic 422 text says nothing; a form without that field shows the field's own message.
    const generic = !data.message && data.detail === "The given data was invalid.";
    const firstFieldError = errors ? Object.values(errors)[0]?.[0] : undefined;
    return { status: error.status, message: (generic && firstFieldError) || (data.message ?? data.detail ?? fallback), errors };
  }
  if (error.status === "FETCH_ERROR") {
    return { status: error.status, message: "Unable to reach the server. Check your connection or API URL." };
  }
  if (error.status === "TIMEOUT_ERROR") {
    return { status: error.status, message: "The server took too long to respond." };
  }
  if (error.status === "PARSING_ERROR") {
    return { status: error.status, message: "The server returned an unexpected response." };
  }
  return { status: "CUSTOM_ERROR", message: error.error };
}

/** Real backend: fetchBaseQuery + auth header + normalized errors + 401 handling. */
export const realBaseQuery: AppBaseQuery = async (args, api, extraOptions) => {
  const result = await rawRealBaseQuery(args, api, extraOptions);
  if (result.error) {
    const error = normalizeError(result.error);
    if (error.status === 401) api.dispatch(sessionExpired());
    return { error, meta: result.meta };
  }
  return { data: result.data, meta: result.meta };
};

/**
 * Mock backend: same request contract, served from an in-browser database.
 * Loaded lazily so the mock code is split out of the main bundle.
 */
const mockBaseQuery: AppBaseQuery = async (args, api, extraOptions) => {
  const { mockBaseQuery: handler } = await import("@/mocks/mockBaseQuery");
  return handler(args, api, extraOptions);
};

/**
 * The single base query used by the shared API slice: real or mock per request, decided by
 * {@link shouldMock} (NEXT_PUBLIC_API_MODE and NEXT_PUBLIC_API_REAL_RESOURCES).
 */
export const appBaseQuery: AppBaseQuery = (args, api, extraOptions) => {
  const url = typeof args === "string" ? args : args.url;
  return shouldMock(url) ? mockBaseQuery(args, api, extraOptions) : realBaseQuery(args, api, extraOptions);
};
