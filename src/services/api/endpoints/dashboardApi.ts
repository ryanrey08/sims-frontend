import type { ActivityLog, DashboardSummary } from "@/types/models";
import { baseApi } from "../baseApi";
import { inventory } from "../backend/inventory";
import { dual } from "../backend/dual";
import { globalSearch, recentActivities } from "../backend/activity";

export interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
}
export interface GlobalSearchResult {
  products: SearchHit[];
  suppliers: SearchHit[];
  purchaseOrders: SearchHit[];
}

export const dashboardApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getDashboardSummary: build.query<DashboardSummary, { warehouseId?: string }>({
      queryFn: dual("dashboard", (params) => ({ url: "/dashboard/summary", params: params.warehouseId ? params : undefined }), (api, params) => inventory.dashboard(api, params.warehouseId)),
      providesTags: ["Dashboard", "Stock"],
    }),
    getRecentActivities: build.query<ActivityLog[], { limit?: number } | void>({
      queryFn: dual("dashboard", (params) => ({ url: "/dashboard/activities", params: params ?? undefined }), recentActivities),
      providesTags: ["Activity"],
    }),
    /** Used as a lazy query by the header search box. */
    globalSearch: build.query<GlobalSearchResult, string>({
      queryFn: dual("products", (q) => ({ url: "/search", params: { q } }), globalSearch),
      keepUnusedDataFor: 30,
    }),
  }),
});

export const { useGetDashboardSummaryQuery, useGetRecentActivitiesQuery, useLazyGlobalSearchQuery } = dashboardApi;
