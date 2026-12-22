import type { ListParams, MessageResponse, Paginated } from "@/types/api";
import type { Warehouse } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { warehouses } from "../backend/catalog";
import { dual } from "../backend/dual";
import { LIST_ID, provideListTags } from "../apiTags";

export type WarehouseInput = Omit<Warehouse, "id" | "createdAt" | "updatedAt" | "itemCount" | "totalUnits" | "stockValue" | "locationCount">;

export const warehousesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getWarehouses: build.query<Paginated<Warehouse>, ListParams | void>({
      queryFn: dual("warehouses", (params) => ({ url: "/warehouses", params: cleanParams(params ?? { pageSize: 100 }) }), (api, params) => warehouses.list(api, params ?? { pageSize: 100 })),
      providesTags: (result) => [...provideListTags("Warehouse", result?.data), "Stock"],
    }),
    getWarehouse: build.query<Warehouse, string>({
      queryFn: dual("warehouses", (id) => `/warehouses/${id}`, warehouses.get),
      providesTags: (_result, _error, id) => [{ type: "Warehouse", id }, "Stock"],
    }),
    createWarehouse: build.mutation<Warehouse, WarehouseInput>({
      queryFn: dual("warehouses", (body) => ({ url: "/warehouses", method: "POST", body }), warehouses.create),
      invalidatesTags: [{ type: "Warehouse", id: LIST_ID }, "Activity"],
    }),
    updateWarehouse: build.mutation<Warehouse, { id: string; body: WarehouseInput }>({
      queryFn: dual("warehouses", ({ id, body }) => ({ url: `/warehouses/${id}`, method: "PUT", body }), (api, { id, body }) => warehouses.update(api, id, body)),
      invalidatesTags: (_result, _error, { id }) => [{ type: "Warehouse", id }, { type: "Warehouse", id: LIST_ID }, "Stock", "Activity"],
    }),
    deleteWarehouse: build.mutation<MessageResponse, string>({
      queryFn: dual("warehouses", (id) => ({ url: `/warehouses/${id}`, method: "DELETE" }), warehouses.remove),
      invalidatesTags: (_result, _error, id) => [{ type: "Warehouse", id }, { type: "Warehouse", id: LIST_ID }],
    }),
  }),
});

export const { useGetWarehousesQuery, useGetWarehouseQuery, useCreateWarehouseMutation, useUpdateWarehouseMutation, useDeleteWarehouseMutation } =
  warehousesApi;
