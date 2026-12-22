/**
 * One RTK Query endpoint, two data sources: the SIMS backend when it serves the resource
 * (isRealResource), the in-browser demo data otherwise. The screens use the same hook either way.
 */
import type { BaseQueryApi, FetchArgs } from "@reduxjs/toolkit/query/react";
import type { ApiError } from "@/types/api";
import { isRealResource } from "../apiConfig";
import type { QueryResult } from "./client";

type BaseQuery = (args: string | FetchArgs) => unknown;

export function dual<Arg, Result>(
  resource: string | ((arg: Arg) => string),
  mock: (arg: Arg) => string | FetchArgs,
  real: (api: BaseQueryApi, arg: Arg) => Promise<QueryResult<Result>>,
) {
  return async (arg: Arg, api: BaseQueryApi, _extra: unknown, baseQuery: BaseQuery) => {
    const name = typeof resource === "function" ? resource(arg) : resource;
    if (isRealResource(name)) return real(api, arg);
    return (await baseQuery(mock(arg))) as { data: Result } | { error: ApiError };
  };
}
