import type { ListParams, Paginated } from "@/types/api";
import type { StockLevel, StockMovement, StockSummary } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { inventory, quickDocuments } from "../backend/inventory";
import { dual } from "../backend/dual";

export interface AdjustmentRequest {
  productId: string;
  warehouseId: string;
  direction: "in" | "out";
  quantity: number;
  reason: string;
}

export interface TransferRequest {
  productId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  reason: string;
}

/** Every stock change refreshes stock-dependent views across modules. */
const STOCK_CHANGED = ["Stock", "Movement", "Dashboard", "Report", "Activity", "Requisition"] as const;

export const inventoryApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getStockLevels: build.query<Paginated<StockLevel>, ListParams>({
      queryFn: dual("inventory", (params) => ({ url: "/inventory/stock", params: cleanParams(params) }), inventory.stock),
      providesTags: ["Stock"],
    }),
    getStockSummary: build.query<StockSummary, { warehouseId?: string }>({
      queryFn: dual("inventory", (params) => ({ url: "/inventory/summary", params: cleanParams(params) }), (api, params) => inventory.summary(api, params.warehouseId)),
      providesTags: ["Stock"],
    }),
    getMovements: build.query<Paginated<StockMovement>, ListParams>({
      queryFn: dual("inventory", (params) => ({ url: "/inventory/movements", params: cleanParams(params) }), inventory.movements),
      providesTags: ["Movement"],
    }),
    getAvailability: build.query<{ productId: string; warehouseId: string; quantity: number }, { productId: string; warehouseId: string }>({
      queryFn: dual("inventory", (params) => ({ url: "/inventory/availability", params }), (api, params) => inventory.availability(api, params.productId, params.warehouseId)),
      providesTags: ["Stock"],
    }),
    createAdjustment: build.mutation<StockMovement, AdjustmentRequest>({
      queryFn: dual("stock-adjustments", (body) => ({ url: "/inventory/adjustments", method: "POST", body }), quickDocuments.adjust),
      invalidatesTags: [...STOCK_CHANGED],
    }),
    createTransfer: build.mutation<StockMovement, TransferRequest>({
      queryFn: dual("stock-transfers", (body) => ({ url: "/inventory/transfers", method: "POST", body }), quickDocuments.transfer),
      invalidatesTags: [...STOCK_CHANGED],
    }),
  }),
});

export const {
  useGetStockLevelsQuery,
  useGetStockSummaryQuery,
  useGetMovementsQuery,
  useLazyGetMovementsQuery,
  useGetAvailabilityQuery,
  useCreateAdjustmentMutation,
  useCreateTransferMutation,
} = inventoryApi;
