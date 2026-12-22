import type { ListParams, MessageResponse, Paginated } from "@/types/api";
import type { Product, PurchaseOrder, Supplier } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { suppliers } from "../backend/catalog";
import { dual } from "../backend/dual";
import { LIST_ID, provideListTags } from "../apiTags";

export type SupplierInput = Omit<Supplier, "id" | "createdAt" | "updatedAt" | "orderCount" | "totalPurchased">;

export const suppliersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getSuppliers: build.query<Paginated<Supplier>, ListParams>({
      queryFn: dual("suppliers", (params) => ({ url: "/suppliers", params: cleanParams(params) }), suppliers.list),
      providesTags: (result) => provideListTags("Supplier", result?.data),
    }),
    getSupplier: build.query<Supplier, string>({
      queryFn: dual("suppliers", (id) => `/suppliers/${id}`, suppliers.get),
      providesTags: (_result, _error, id) => [{ type: "Supplier", id }],
    }),
    getSupplierPurchaseOrders: build.query<PurchaseOrder[], string>({
      // Purchase orders are not in the SIMS backend: none to list for a backend supplier.
      queryFn: dual("suppliers", (id) => `/suppliers/${id}/purchase-orders`, async () => ({ data: [] as PurchaseOrder[] })),
      providesTags: [{ type: "PurchaseOrder", id: LIST_ID }],
    }),
    getSupplierProducts: build.query<Product[], string>({
      queryFn: dual("suppliers", (id) => `/suppliers/${id}/products`, suppliers.products),
      providesTags: [{ type: "Product", id: LIST_ID }],
    }),
    createSupplier: build.mutation<Supplier, SupplierInput>({
      queryFn: dual("suppliers", (body) => ({ url: "/suppliers", method: "POST", body }), suppliers.create),
      invalidatesTags: [{ type: "Supplier", id: LIST_ID }, "Dashboard", "Activity"],
    }),
    updateSupplier: build.mutation<Supplier, { id: string; body: SupplierInput }>({
      queryFn: dual("suppliers", ({ id, body }) => ({ url: `/suppliers/${id}`, method: "PUT", body }), (api, { id, body }) => suppliers.update(api, id, body)),
      invalidatesTags: (_result, _error, { id }) => [{ type: "Supplier", id }, { type: "Supplier", id: LIST_ID }, { type: "PurchaseOrder", id: LIST_ID }, { type: "Product", id: LIST_ID }, "Activity"],
    }),
    updateSupplierStatus: build.mutation<Supplier, { id: string; status: Supplier["status"] }>({
      queryFn: dual("suppliers", ({ id, status }) => ({ url: `/suppliers/${id}/status`, method: "PATCH", body: { status } }), (api, { id, status }) => suppliers.setStatus(api, id, status)),
      invalidatesTags: (_result, _error, { id }) => [{ type: "Supplier", id }, { type: "Supplier", id: LIST_ID }, "Dashboard"],
    }),
    deleteSupplier: build.mutation<MessageResponse, string>({
      queryFn: dual("suppliers", (id) => ({ url: `/suppliers/${id}`, method: "DELETE" }), suppliers.remove),
      invalidatesTags: (_result, _error, id) => [{ type: "Supplier", id }, { type: "Supplier", id: LIST_ID }, { type: "Product", id: LIST_ID }, "Dashboard", "Activity"],
    }),
  }),
});

export const {
  useGetSuppliersQuery,
  useGetSupplierQuery,
  useGetSupplierPurchaseOrdersQuery,
  useGetSupplierProductsQuery,
  useCreateSupplierMutation,
  useUpdateSupplierMutation,
  useUpdateSupplierStatusMutation,
  useDeleteSupplierMutation,
} = suppliersApi;
