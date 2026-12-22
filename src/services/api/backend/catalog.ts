/**
 * Warehouses, suppliers, item categories and items (the Item Master) on the SIMS backend
 * (`/master-data/...`), mapped to the app's models. Field names follow the backend's Form Requests:
 * WarehouseRequest, SupplierRequest, ItemCategoryRequest, ItemRequest.
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { ListParams, Paginated } from "@/types/api";
import type { Category, Product, StockLevel, StockMovement, Supplier, Warehouse } from "@/types/models";
import {
  getAll,
  getList,
  getOne,
  listQuery,
  nullable,
  pesos,
  remove,
  send,
  status,
  toId,
  toIntId,
  toPesos,
  type QueryResult,
  type Summary,
} from "./client";
import { fromEnum, toEnum } from "./enums";
import { toMovement, type BackendMovement } from "./inventory";

const activeFilter = (value: string) => ({ is_active: value === "active" ? 1 : 0 });

// Warehouses --------------------------------------------------------------------------------

interface BackendWarehouse {
  id: number;
  code: string;
  name: string;
  type: Warehouse["type"];
  address: string | null;
  region: string | null;
  city: string | null;
  barangay: string | null;
  postal_code: string | null;
  manager: string | null;
  phone: string | null;
  allow_transactions: boolean;
  allow_transfer: boolean;
  allow_physical_inventory: boolean;
  is_default_receiving: boolean;
  is_default_issuance: boolean;
  remarks: string | null;
  is_active: boolean;
  locations_count?: number;
  created_at: string;
  updated_at: string;
}

/** The backend keeps no stock value, so it shows as "—" (see client UNKNOWN). */
export const UNKNOWN = Number.NaN;

export function toWarehouse(row: BackendWarehouse): Warehouse {
  return {
    id: toId(row.id),
    code: row.code,
    name: row.name,
    type: row.type,
    address: row.address ?? "",
    region: row.region ?? "",
    city: row.city ?? "",
    barangay: row.barangay ?? "",
    postalCode: row.postal_code ?? "",
    manager: row.manager ?? "",
    phone: row.phone ?? "",
    status: status(row.is_active),
    allowTransactions: row.allow_transactions,
    allowTransfer: row.allow_transfer,
    allowPhysicalInventory: row.allow_physical_inventory,
    defaultReceiving: row.is_default_receiving,
    defaultIssuance: row.is_default_issuance,
    remarks: row.remarks ?? "",
    locationCount: row.locations_count,
    itemCount: undefined,
    totalUnits: UNKNOWN,
    stockValue: UNKNOWN,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const WAREHOUSE_FIELDS: Record<string, string> = {
  postal_code: "postalCode",
  is_default_receiving: "defaultReceiving",
  is_default_issuance: "defaultIssuance",
  is_active: "status",
};

function warehouseBody(input: Partial<Warehouse>) {
  return {
    code: input.code,
    name: input.name,
    type: input.type,
    address: nullable(input.address),
    region: nullable(input.region),
    city: nullable(input.city),
    barangay: nullable(input.barangay),
    postal_code: nullable(input.postalCode),
    manager: nullable(input.manager),
    phone: nullable(input.phone),
    allow_transactions: input.allowTransactions ?? true,
    allow_transfer: input.allowTransfer ?? true,
    allow_physical_inventory: input.allowPhysicalInventory ?? true,
    is_default_receiving: input.defaultReceiving ?? false,
    is_default_issuance: input.defaultIssuance ?? false,
    remarks: nullable(input.remarks),
    is_active: input.status !== "inactive",
  };
}

export const warehouses = {
  list: (api: BaseQueryApi, params?: ListParams) =>
    getList(api, "master-data/warehouses", params, toWarehouse, listQuery(params, { status: activeFilter, type: "type" })),
  /** A warehouse, with its stock totals from the dashboard (items and units on hand there). */
  async get(api: BaseQueryApi, id: string): Promise<QueryResult<Warehouse>> {
    const result = await getOne<BackendWarehouse>(api, `master-data/warehouses/${id}`);
    if (result.error) return result;
    const warehouse = toWarehouse(result.data);
    const dashboard = await getOne<{ stock: { items: number; quantity: number } }>(api, "dashboard", { warehouse_id: id });
    if (!dashboard.error) {
      warehouse.itemCount = dashboard.data.stock.items;
      warehouse.totalUnits = dashboard.data.stock.quantity;
    }
    return { data: warehouse };
  },
  create: (api: BaseQueryApi, body: Partial<Warehouse>) => mapped(send<BackendWarehouse>(api, "POST", "master-data/warehouses", warehouseBody(body), WAREHOUSE_FIELDS), toWarehouse),
  update: (api: BaseQueryApi, id: string, body: Partial<Warehouse>) =>
    mapped(send<BackendWarehouse>(api, "PATCH", `master-data/warehouses/${id}`, warehouseBody(body), WAREHOUSE_FIELDS), toWarehouse),
  remove: (api: BaseQueryApi, id: string) => remove(api, `master-data/warehouses/${id}`),
};

// Suppliers ---------------------------------------------------------------------------------

interface BackendSupplier {
  id: number;
  code: string;
  name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  tin: string | null;
  payment_terms: string;
  lead_time_days: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const PAYMENT_TERMS = ["COD", "Net 15", "Net 30", "Net 45", "Net 60"];

export function toSupplier(row: BackendSupplier): Supplier {
  return {
    id: toId(row.id),
    code: row.code,
    name: row.name,
    contactPerson: row.contact_person ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    address: row.address ?? "",
    tin: row.tin ?? "",
    paymentTerms: fromEnum(row.payment_terms, PAYMENT_TERMS),
    leadTimeDays: row.lead_time_days,
    status: status(row.is_active),
    // Purchase orders are not part of the SIMS backend.
    orderCount: undefined,
    totalPurchased: undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SUPPLIER_FIELDS = { contact_person: "contactPerson", payment_terms: "paymentTerms", lead_time_days: "leadTimeDays", is_active: "status" };

function supplierBody(input: Partial<Supplier>) {
  return {
    code: input.code,
    name: input.name,
    contact_person: nullable(input.contactPerson),
    email: nullable(input.email),
    phone: nullable(input.phone),
    address: nullable(input.address),
    tin: nullable(input.tin),
    payment_terms: input.paymentTerms ? toEnum(input.paymentTerms) : undefined,
    lead_time_days: input.leadTimeDays ?? 0,
    is_active: input.status !== "inactive",
  };
}

export const suppliers = {
  list: (api: BaseQueryApi, params?: ListParams) =>
    getList(api, "master-data/suppliers", params, toSupplier, listQuery(params, { status: activeFilter, paymentTerms: (value) => ({ payment_terms: toEnum(value) }) })),
  get: (api: BaseQueryApi, id: string) => mapped(getOne<BackendSupplier>(api, `master-data/suppliers/${id}`), toSupplier),
  create: (api: BaseQueryApi, body: Partial<Supplier>) => mapped(send<BackendSupplier>(api, "POST", "master-data/suppliers", supplierBody(body), SUPPLIER_FIELDS), toSupplier),
  update: (api: BaseQueryApi, id: string, body: Partial<Supplier>) =>
    mapped(send<BackendSupplier>(api, "PATCH", `master-data/suppliers/${id}`, supplierBody(body), SUPPLIER_FIELDS), toSupplier),
  setStatus: (api: BaseQueryApi, id: string, value: Supplier["status"]) =>
    mapped(send<BackendSupplier>(api, "PATCH", `master-data/suppliers/${id}`, { is_active: value === "active" }), toSupplier),
  remove: (api: BaseQueryApi, id: string) => remove(api, `master-data/suppliers/${id}`),
  /** Items that name this supplier as their preferred supplier. */
  products: async (api: BaseQueryApi, id: string): Promise<QueryResult<Product[]>> => {
    const result = await getAll<BackendItem>(api, "master-data/items", { preferred_supplier_id: id });
    return result.error ? result : { data: result.data.map(toProduct) };
  },
};

// Item categories ---------------------------------------------------------------------------

interface BackendCategory {
  id: number;
  parent: Summary | null;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  children_count?: number;
  created_at: string;
  updated_at: string;
}

export function toCategory(row: BackendCategory): Category {
  return {
    id: toId(row.id),
    code: row.code,
    name: row.name,
    description: row.description ?? "",
    status: status(row.is_active),
    productCount: undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const categoryBody = (input: Partial<Category>) => ({ code: input.code, name: input.name, description: nullable(input.description), is_active: input.status !== "inactive" });

export const categories = {
  list: (api: BaseQueryApi, params?: ListParams) => getList(api, "master-data/item-categories", params, toCategory, listQuery(params ?? { pageSize: 100 }, { status: activeFilter })),
  create: (api: BaseQueryApi, body: Partial<Category>) => mapped(send<BackendCategory>(api, "POST", "master-data/item-categories", categoryBody(body), { is_active: "status" }), toCategory),
  update: (api: BaseQueryApi, id: string, body: Partial<Category>) =>
    mapped(send<BackendCategory>(api, "PATCH", `master-data/item-categories/${id}`, categoryBody(body), { is_active: "status" }), toCategory),
  remove: (api: BaseQueryApi, id: string) => remove(api, `master-data/item-categories/${id}`),
};

// Items (Item Master) -----------------------------------------------------------------------

export interface BackendItem {
  id: number;
  code: string;
  barcode: string | null;
  name: string;
  short_description: string | null;
  description: string | null;
  kind: "supply" | "property";
  classification: Summary | null;
  category: Summary | null;
  unit_of_measure: Summary | null;
  preferred_supplier: Summary | null;
  default_warehouse: Summary | null;
  brand: string | null;
  model: string | null;
  account_code: string | null;
  unit_cost: string;
  unit_price: string | null;
  reorder_level: number;
  reorder_quantity: number;
  min_stock: number | null;
  max_stock: number | null;
  specifications: string | null;
  remarks: string | null;
  is_accountable_form: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface StockRow {
  item: Summary;
  category: Summary | null;
  unit_of_measure: Summary | null;
  warehouse: Summary | null;
  location: Summary | null;
  quantity: number;
  reorder_level: number;
  stock_status: "in_stock" | "low_stock" | "out_of_stock" | null;
  last_moved_at: string | null;
}

const stockStatus = (value: StockRow["stock_status"]) => (value ? (value.replace(/_/g, "-") as Product["stockStatus"]) : undefined);

export function toProduct(row: BackendItem): Product {
  return {
    id: toId(row.id),
    sku: row.code,
    name: row.name,
    description: row.description ?? "",
    categoryId: toId(row.category?.id),
    categoryName: row.category?.name ?? "",
    unit: row.unit_of_measure?.code ?? "",
    unitId: toId(row.unit_of_measure?.id),
    unitCost: pesos(row.unit_cost),
    reorderLevel: row.reorder_level,
    reorderQuantity: row.reorder_quantity,
    preferredSupplierId: row.preferred_supplier ? toId(row.preferred_supplier.id) : null,
    supplierName: row.preferred_supplier?.name ?? null,
    barcode: row.barcode ?? "",
    status: row.is_active ? "active" : "discontinued",
    itemType: row.classification?.name ?? "",
    itemClassificationId: toId(row.classification?.id),
    kind: row.kind,
    shortDescription: row.short_description ?? "",
    brand: row.brand ?? "",
    model: row.model ?? "",
    accountCode: row.account_code ?? "",
    minStock: row.min_stock ?? 0,
    maxStock: row.max_stock ?? 0,
    defaultWarehouseId: row.default_warehouse ? toId(row.default_warehouse.id) : null,
    unitPrice: row.unit_price === null ? 0 : pesos(row.unit_price),
    specifications: row.specifications ?? "",
    remarks: row.remarks ?? "",
    stockValue: UNKNOWN,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ITEM_FIELDS: Record<string, string> = {
  code: "sku",
  item_category_id: "categoryId",
  item_classification_id: "itemClassificationId",
  unit_of_measure_id: "unitId",
  unit_cost: "unitCost",
  unit_price: "unitPrice",
  reorder_level: "reorderLevel",
  reorder_quantity: "reorderQuantity",
  min_stock: "minStock",
  max_stock: "maxStock",
  preferred_supplier_id: "preferredSupplierId",
  default_warehouse_id: "defaultWarehouseId",
  short_description: "shortDescription",
  account_code: "accountCode",
  is_active: "status",
};

function itemBody(input: Partial<Product>) {
  return {
    code: input.sku,
    barcode: nullable(input.barcode),
    name: input.name,
    short_description: nullable(input.shortDescription),
    description: nullable(input.description),
    kind: input.kind ?? undefined,
    item_classification_id: toIntId(input.itemClassificationId),
    item_category_id: toIntId(input.categoryId),
    unit_of_measure_id: toIntId(input.unitId),
    preferred_supplier_id: toIntId(input.preferredSupplierId),
    default_warehouse_id: toIntId(input.defaultWarehouseId),
    brand: nullable(input.brand),
    model: nullable(input.model),
    account_code: nullable(input.accountCode),
    unit_cost: toPesos(input.unitCost),
    unit_price: input.unitPrice ? toPesos(input.unitPrice) : null,
    reorder_level: input.reorderLevel ?? 0,
    reorder_quantity: input.reorderQuantity ?? 1,
    min_stock: input.minStock ?? 0,
    max_stock: input.maxStock ?? 0,
    specifications: nullable(input.specifications),
    remarks: nullable(input.remarks),
    is_active: input.status !== "discontinued",
  };
}

const ITEM_FILTERS = {
  status: (value: string) => ({ is_active: value === "active" ? 1 : 0 }),
  categoryId: "item_category_id",
  itemClassificationId: "item_classification_id",
  supplierId: "preferred_supplier_id",
  preferredSupplierId: "preferred_supplier_id",
  kind: "kind",
};

/** Adds each item's stock on hand from inventory/stock?group_by=item: in all warehouses, or in one. */
async function withStock(api: BaseQueryApi, page: Paginated<Product>, warehouseId?: unknown): Promise<QueryResult<Paginated<Product>>> {
  if (page.data.length === 0) return { data: page };
  const scope = { group_by: "item", warehouse_id: warehouseId || undefined };
  const rows =
    page.data.length === 1
      ? await getAll<StockRow>(api, "inventory/stock", { ...scope, item_id: page.data[0].id }, 1)
      : await getAll<StockRow>(api, "inventory/stock", scope);
  if (rows.error) return rows;
  const byItem = new Map(rows.data.map((row) => [toId(row.item.id), row]));
  return {
    data: {
      ...page,
      data: page.data.map((product) => {
        const row = byItem.get(product.id);
        return row ? { ...product, totalStock: row.quantity, stockStatus: stockStatus(row.stock_status) } : product;
      }),
    },
  };
}

export const items = {
  async list(api: BaseQueryApi, params?: ListParams): Promise<QueryResult<Paginated<Product>>> {
    // "Item type" filters by classification; the list screen sends the classification's id.
    const query = listQuery(params, { ...ITEM_FILTERS, itemType: "item_classification_id" });
    if (params?.stockStatus) {
      // Only the stock list can filter by stock status: list from it, then read those items.
      const stock = await getList<StockRow, StockRow>(api, "inventory/stock", params, (row) => row, {
        ...listQuery(params, { categoryId: "item_category_id", itemType: "item_classification_id", warehouseId: "warehouse_id" }),
        group_by: "item",
        stock_status: String(params.stockStatus).replace(/-/g, "_"),
      });
      if (stock.error) return stock;
      const products = await Promise.all(stock.data.data.map((row) => getOne<BackendItem>(api, `master-data/items/${row.item.id}`)));
      const failed = products.find((result) => result.error);
      if (failed?.error) return { error: failed.error };
      return {
        data: {
          ...stock.data,
          data: products.map((result, index) => ({
            ...toProduct(result.data as BackendItem),
            totalStock: stock.data.data[index].quantity,
            stockStatus: stockStatus(stock.data.data[index].stock_status),
          })),
        },
      };
    }
    const page = await getList(api, "master-data/items", params, toProduct, query);
    return page.error ? page : withStock(api, page.data, params?.warehouseId);
  },
  async get(api: BaseQueryApi, id: string): Promise<QueryResult<Product>> {
    const result = await getOne<BackendItem>(api, `master-data/items/${id}`);
    if (result.error) return result;
    const page = await withStock(api, { data: [toProduct(result.data)], meta: { page: 1, pageSize: 1, total: 1, totalPages: 1 } });
    return page.error ? page : { data: page.data.data[0] };
  },
  /** Stock of one item per warehouse. */
  async stock(api: BaseQueryApi, id: string): Promise<QueryResult<StockLevel[]>> {
    const rows = await getAll<StockRow>(api, "inventory/stock", { group_by: "warehouse", item_id: id });
    if (rows.error) return rows;
    return { data: rows.data.map(toStockLevel) };
  },
  async movements(api: BaseQueryApi, id: string, limit = 20): Promise<QueryResult<StockMovement[]>> {
    const result = await getOne<BackendMovement[]>(api, "inventory/movements", { item_id: id, per_page: Math.min(limit, 100) });
    return result.error ? result : { data: (result.data ?? []).map(toMovement) };
  },
  create: (api: BaseQueryApi, body: Partial<Product>) => mapped(send<BackendItem>(api, "POST", "master-data/items", itemBody(body), ITEM_FIELDS), toProduct),
  update: (api: BaseQueryApi, id: string, body: Partial<Product>) => mapped(send<BackendItem>(api, "PATCH", `master-data/items/${id}`, itemBody(body), ITEM_FIELDS), toProduct),
  setStatus: (api: BaseQueryApi, id: string, value: Product["status"]) =>
    mapped(send<BackendItem>(api, "PATCH", `master-data/items/${id}`, { is_active: value === "active" }), toProduct),
  remove: (api: BaseQueryApi, id: string) => remove(api, `master-data/items/${id}`),
};

/** A stock-on-hand row as the app's StockLevel. */
export function toStockLevel(row: StockRow): StockLevel {
  const quantity = Number(row.quantity) || 0;
  return {
    id: [row.item.id, row.warehouse?.id ?? "all", row.location?.id ?? ""].join(":"),
    productId: toId(row.item.id),
    warehouseId: toId(row.warehouse?.id),
    quantity,
    updatedAt: row.last_moved_at ?? "",
    sku: row.item.code,
    productName: row.item.name,
    categoryName: row.category?.name ?? "",
    unit: row.unit_of_measure?.code ?? "",
    reorderLevel: row.reorder_level,
    warehouseName: row.warehouse?.name ?? "",
    warehouseCode: row.warehouse?.code ?? "",
    locationName: row.location ? `${row.location.code} – ${row.location.name}` : undefined,
    // The backend reserves nothing: every unit on hand is available.
    reserved: 0,
    available: quantity,
    value: UNKNOWN,
    unitCost: UNKNOWN,
    stockStatus: stockStatus(row.stock_status),
  };
}

export type { StockRow };

async function mapped<B, T>(promise: Promise<QueryResult<B>>, map: (row: B) => T): Promise<QueryResult<T>> {
  const result = await promise;
  return result.error ? result : { data: map(result.data) };
}
export { mapped };
