import type { ListParams, MessageResponse, Paginated } from "@/types/api";
import type { Product, StockLevel, StockMovement } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { items } from "../backend/catalog";
import { dual } from "../backend/dual";
import { LIST_ID, provideListTags } from "../apiTags";

export type ProductInput = Omit<Product, "id" | "createdAt" | "updatedAt" | "categoryName" | "supplierName" | "totalStock" | "reservedStock" | "stockValue" | "stockStatus">;

export const productsApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getProducts: build.query<Paginated<Product>, ListParams>({
      queryFn: dual("products", (params) => ({ url: "/products", params: cleanParams(params) }), items.list),
      providesTags: (result) => [...provideListTags("Product", result?.data), "Stock"],
    }),
    getProduct: build.query<Product, string>({
      queryFn: dual("products", (id) => `/products/${id}`, items.get),
      providesTags: (_result, _error, id) => [{ type: "Product", id }, "Stock"],
    }),
    getProductStock: build.query<StockLevel[], string>({
      queryFn: dual("products", (id) => `/products/${id}/stock`, items.stock),
      providesTags: ["Stock"],
    }),
    getProductMovements: build.query<StockMovement[], { id: string; limit?: number }>({
      queryFn: dual("products", ({ id, limit }) => ({ url: `/products/${id}/movements`, params: cleanParams({ limit }) }), (api, { id, limit }) => items.movements(api, id, limit)),
      providesTags: ["Movement"],
    }),
    createProduct: build.mutation<Product, ProductInput>({
      queryFn: dual("products", (body) => ({ url: "/products", method: "POST", body }), items.create),
      invalidatesTags: [{ type: "Product", id: LIST_ID }, { type: "Category", id: LIST_ID }, "Dashboard", "Activity"],
    }),
    updateProduct: build.mutation<Product, { id: string; body: ProductInput }>({
      queryFn: dual("products", ({ id, body }) => ({ url: `/products/${id}`, method: "PUT", body }), (api, { id, body }) => items.update(api, id, body)),
      invalidatesTags: [{ type: "Product", id: LIST_ID }, { type: "Category", id: LIST_ID }, "Stock", "Dashboard", "Report", "Activity"],
      // Manual cache update: write the saved record into the detail cache immediately.
      async onQueryStarted({ id }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(productsApi.util.upsertQueryData("getProduct", id, data));
        } catch {
          // form shows the error
        }
      },
    }),
    updateProductStatus: build.mutation<Product, { id: string; status: Product["status"] }>({
      queryFn: dual("products", ({ id, status }) => ({ url: `/products/${id}/status`, method: "PATCH", body: { status } }), (api, { id, status }) => items.setStatus(api, id, status)),
      invalidatesTags: [{ type: "Product", id: LIST_ID }, "Dashboard", "Activity"],
      // Optimistic update, rolled back if the request fails.
      async onQueryStarted({ id, status }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          productsApi.util.updateQueryData("getProduct", id, (draft) => {
            draft.status = status;
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),
    deleteProduct: build.mutation<MessageResponse, string>({
      queryFn: dual("products", (id) => ({ url: `/products/${id}`, method: "DELETE" }), items.remove),
      invalidatesTags: (_result, _error, id) => [{ type: "Product", id }, { type: "Product", id: LIST_ID }, { type: "Category", id: LIST_ID }, "Stock", "Dashboard", "Activity"],
    }),
  }),
});

export const {
  useGetProductsQuery,
  useLazyGetProductsQuery,
  useGetProductQuery,
  useGetProductStockQuery,
  useGetProductMovementsQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useUpdateProductStatusMutation,
  useDeleteProductMutation,
} = productsApi;
