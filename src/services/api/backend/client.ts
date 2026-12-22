/**
 * Client for the SIMS backend (backend-api, Laravel), used by the RTK Query endpoints in real mode.
 *
 * Requests go through `realBaseQuery`: the same-origin proxy (/api/backend) adds the token from the
 * httpOnly cookie, and errors arrive as RFC 9457 problem+json, normalized to ApiError. This module
 * adds what every resource needs on top: the backend's Laravel pagination, its query parameters,
 * field names in validation errors, numeric ids and peso strings.
 */
import type { BaseQueryApi, FetchArgs } from "@reduxjs/toolkit/query/react";
import type { ApiError, ListParams, Paginated } from "@/types/api";
import { realBaseQuery } from "../baseQuery";

/** The backend's page size limit (config/api.php `max_per_page`). */
export const BACKEND_MAX_PER_PAGE = 100;
/** Lookups never fetch more than this many pages (1,000 records), to stay inside the rate limit. */
const MAX_LOOKUP_PAGES = 10;

export type QueryResult<T> = { data: T; error?: undefined } | { error: ApiError; data?: undefined };

/** A Laravel paginated resource collection. */
export interface LaravelPage<T> {
  data: T[];
  meta?: { current_page?: number; per_page?: number; total?: number; last_page?: number; [key: string]: unknown };
}

/** A Laravel single resource, which may or may not be wrapped in `data`. */
export function unwrap<T>(body: unknown): T {
  const value = body as { data?: T } | null;
  return value && typeof value === "object" && "data" in value && value.data !== undefined && !Array.isArray(value) ? (value.data as T) : (body as T);
}

/** Calls the backend. Field names in validation errors are renamed with `fieldMap` (snake_case to the form's names). */
export async function request<T>(
  api: BaseQueryApi,
  args: string | FetchArgs,
  fieldMap?: Record<string, string>,
): Promise<QueryResult<T>> {
  const result = await realBaseQuery(args, api, {});
  if (result.error) return { error: renameErrors(result.error, fieldMap) };
  return { data: result.data as T };
}

/** GET a single resource and unwrap Laravel's `data`. */
export async function getOne<T>(api: BaseQueryApi, url: string, params?: Record<string, unknown>): Promise<QueryResult<T>> {
  const result = await request<unknown>(api, { url, params: compact(params) });
  return result.error ? result : { data: unwrap<T>(result.data) };
}

/** POST/PUT/PATCH a body and unwrap the resource it returns. */
export async function send<T>(
  api: BaseQueryApi,
  method: "POST" | "PUT" | "PATCH",
  url: string,
  body: unknown,
  fieldMap?: Record<string, string>,
): Promise<QueryResult<T>> {
  const result = await request<unknown>(api, { url, method, body }, fieldMap);
  return result.error ? result : { data: unwrap<T>(result.data) };
}

export async function remove(api: BaseQueryApi, url: string): Promise<QueryResult<{ message: string }>> {
  const result = await request<unknown>(api, { url, method: "DELETE" });
  return result.error ? result : { data: { message: "Deleted." } };
}

/**
 * The query string for a backend list: page and per_page from the screen's page and page size,
 * `search`, and the screen's filters renamed with `filterMap` (screen name → backend name).
 * Empty values are left out. The backend keeps its own order, so sortBy is not sent.
 */
export function listQuery(params: ListParams | undefined, filterMap: Record<string, string | ((value: string) => Record<string, unknown>)> = {}): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (!params) return query;
  if (params.page) query.page = params.page;
  if (params.pageSize) query.per_page = Math.min(Number(params.pageSize), BACKEND_MAX_PER_PAGE);
  if (typeof params.search === "string" && params.search.trim()) query.search = params.search.trim();
  for (const [name, target] of Object.entries(filterMap)) {
    const value = params[name];
    if (value === undefined || value === null || value === "" || value === "all") continue;
    if (typeof target === "function") Object.assign(query, target(String(value)));
    else query[target] = value;
  }
  return compact(query) ?? {};
}

/** Converts a Laravel page into the app's Paginated shape. */
export function toPaginated<B, T>(page: LaravelPage<B>, map: (row: B) => T, params?: ListParams): Paginated<T> {
  const rows = (page.data ?? []).map(map);
  const perPage = Number(page.meta?.per_page ?? params?.pageSize ?? rows.length) || rows.length || 1;
  const total = Number(page.meta?.total ?? rows.length);
  return {
    data: rows,
    meta: {
      page: Number(page.meta?.current_page ?? params?.page ?? 1),
      pageSize: perPage,
      total,
      totalPages: Math.max(Number(page.meta?.last_page ?? Math.ceil(total / perPage)), 1),
      sortable: false,
    },
  };
}

/**
 * A list for the screens. A page of up to 100 is one request; a bigger page size (the screens'
 * lookups and summary cards ask for "all") reads up to 10 pages of 100 and returns them as one.
 */
export async function getList<B, T>(
  api: BaseQueryApi,
  url: string,
  params: ListParams | undefined,
  map: (row: B) => T,
  /** The backend query: usually listQuery(params, filters). */
  query: Record<string, unknown> = {},
): Promise<QueryResult<Paginated<T>>> {
  const wanted = Number(params?.pageSize ?? 10);
  if (wanted <= BACKEND_MAX_PER_PAGE) {
    const result = await request<LaravelPage<B>>(api, { url, params: compact(query) });
    return result.error ? result : { data: toPaginated(result.data, map, params) };
  }
  const { page: _page, per_page: _perPage, ...rest } = query;
  void _page;
  void _perPage;
  const all = await getAll<B>(api, url, rest, Math.ceil(wanted / BACKEND_MAX_PER_PAGE));
  if (all.error) return all;
  const rows = all.data.map(map);
  return { data: { data: rows, meta: { page: 1, pageSize: rows.length || 1, total: rows.length, totalPages: 1, sortable: false } } };
}

/** Every page of a list (up to `maxPages` × 100 records). */
export async function getAll<B>(api: BaseQueryApi, url: string, query: Record<string, unknown> = {}, maxPages = MAX_LOOKUP_PAGES): Promise<QueryResult<B[]>> {
  const rows: B[] = [];
  const pages = Math.min(Math.max(maxPages, 1), MAX_LOOKUP_PAGES);
  for (let page = 1; page <= pages; page += 1) {
    const result = await request<LaravelPage<B>>(api, { url, params: compact({ ...query, page, per_page: BACKEND_MAX_PER_PAGE }) });
    if (result.error) return result;
    rows.push(...(result.data.data ?? []));
    const last = Number(result.data.meta?.last_page ?? 1);
    if (page >= last) break;
  }
  return { data: rows };
}

/** For a feature the backend does not offer: a clear error instead of a 404. */
export function notSupported(feature: string): { error: ApiError } {
  return { error: { status: "CUSTOM_ERROR", message: `${feature} is not available on the SIMS server yet.` } };
}

// Value helpers ---------------------------------------------------------------------------

/** Backend ids are numbers (master data) or ULIDs (documents, users); the screens use strings. */
export const toId = (value: unknown): string => (value === null || value === undefined ? "" : String(value));
/** A screen id back to the backend's integer id, or null when empty. */
export const toIntId = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
/** Pesos arrive as decimal strings ("1234.50"). */
export const pesos = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
/** Pesos to send: a string with at most 2 decimals, as the backend's peso rule wants. */
export const toPesos = (value: unknown): string => (Math.round((Number(value) || 0) * 100) / 100).toFixed(2);
/** Empty strings become null, so optional backend fields are cleared rather than set to "". */
export const nullable = (value: unknown): string | null => (typeof value === "string" ? (value.trim() === "" ? null : value.trim()) : value === undefined ? null : (value as string | null));
export const status = (isActive: unknown): "active" | "inactive" => (isActive === false ? "inactive" : "active");

/** A summary the backend embeds for a cited record: `{ id, code, name }`. */
export interface Summary {
  id: number | string;
  code: string;
  name: string;
}
export const summaryLabel = (summary: Summary | null | undefined) => (summary ? `${summary.code} – ${summary.name}` : "");

/** Snake_case → camelCase, for validation error keys. */
export const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());

function compact(params: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!params) return undefined;
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "");
  return entries.length ? Object.fromEntries(entries.map(([key, value]) => [key, typeof value === "boolean" ? (value ? 1 : 0) : value])) : undefined;
}

/**
 * Validation errors name the backend's fields (`postal_code`, `lines.0.item_id`). The forms use their
 * own names, so each is renamed: an exact entry in `fieldMap` first, otherwise camelCase.
 */
function renameErrors(error: ApiError, fieldMap: Record<string, string> = {}): ApiError {
  if (!error.errors) return error;
  const renamed: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(error.errors)) {
    const target = fieldMap[key] ?? fieldMap[key.replace(/\.\d+\./, ".*.")]?.replace("*", key.match(/\.(\d+)\./)?.[1] ?? "*") ?? camel(key);
    renamed[target] = [...(renamed[target] ?? []), ...messages];
  }
  return { ...error, errors: renamed };
}
