/**
 * Stock on hand, stock movements, low stock and the dashboard on the SIMS backend
 * (`/inventory/...`, `/dashboard`). The backend keeps quantities only: no stock value and no
 * reserved quantity, so those show as "—" and "0".
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { ApiError, ListParams, Paginated } from "@/types/api";
import { todayISO } from "@/lib/utils/format";
import type { ChartPoint, DashboardSummary, Product, StockLevel, StockMovement, StockSummary } from "@/types/models";
import { getAll, getList, getOne, listQuery, pesos, toId, type QueryResult, type Summary } from "./client";
import { kebab, snake } from "./enums";
import { toStockLevel, UNKNOWN, type StockRow } from "./catalog";

export interface BackendMovement {
  id: number;
  type: string;
  item: Summary;
  unit_of_measure: Summary | null;
  warehouse: Summary;
  location: Summary | null;
  quantity: number;
  unit_cost: string | null;
  balance_after: number;
  location_balance_after: number | null;
  source: { type: string; id: string | number; reference: string | null };
  reverses_movement_id: number | null;
  reversed_by_movement_id: number | null;
  remarks: string | null;
  posted_by: { id: string; name: string };
  posted_at: string;
}

/** Where the document behind a movement opens in the app. */
const SOURCE_DOCUMENT: Record<string, string> = {
  receiving: "receiving",
  issuance: "issuances",
  transfer: "stock-transfers",
  stock_return: "returns",
  adjustment: "stock-adjustments",
  physical_count: "physical-counts",
};

export function toMovement(row: BackendMovement): StockMovement {
  return {
    id: toId(row.id),
    reference: row.source.reference ?? `#${row.id}`,
    type: kebab(row.type) as StockMovement["type"],
    productId: toId(row.item.id),
    warehouseId: toId(row.warehouse.id),
    // Signed on the backend; the screens show the direction separately.
    quantity: Math.abs(row.quantity),
    inbound: row.quantity > 0,
    unitCost: row.unit_cost === null ? UNKNOWN : pesos(row.unit_cost),
    balanceAfter: row.balance_after,
    reason: row.remarks ?? "",
    performedBy: row.posted_by.name,
    createdAt: row.posted_at,
    sourceType: kebab(row.source.type),
    sourceId: toId(row.source.id),
    sourceDocument: SOURCE_DOCUMENT[row.source.type],
    sku: row.item.code,
    productName: row.item.name,
    unit: row.unit_of_measure?.code ?? "",
    warehouseName: row.warehouse.name,
    locationName: row.location ? `${row.location.code} – ${row.location.name}` : undefined,
  };
}

const STOCK_FILTERS = {
  warehouseId: "warehouse_id",
  productId: "item_id",
  categoryId: "item_category_id",
  itemType: "item_classification_id",
  locationId: "warehouse_location_id",
  stockStatus: (value: string) => ({ stock_status: snake(value) }),
  status: (value: string) => (["in-stock", "low-stock", "out-of-stock"].includes(value) ? { stock_status: snake(value) } : {}),
};

const MOVEMENT_FILTERS = {
  warehouseId: "warehouse_id",
  productId: "item_id",
  locationId: "warehouse_location_id",
  type: (value: string) => ({ type: snake(value) }),
  sourceType: (value: string) => ({ source_type: snake(value) }),
  from: "from",
  to: "to",
};

interface BackendDashboard {
  as_of: string;
  stock: { items: number; by_status: { in_stock: number; low_stock: number; out_of_stock: number }; quantity: number; value: null };
  movements: { daily: { period: string; in: number; out: number }[]; monthly: { period: string; in: number; out: number }[] };
  places: { warehouses: number; locations: number };
  waiting_documents: {
    receiving_reports: { inspection: number; posting: number };
    requisitions: { approval: number; issue: number };
    stock_transfers: { approval: number; posting: number };
    stock_adjustments: { approval: number; posting: number };
    stock_returns: { approval: number; posting: number };
    physical_counts: { approval: number; posting: number };
    property_documents: { approval: number; posting: number };
    property_counts: { approval: number; posting: number } | null;
  };
}

interface LowStockRow {
  item: Summary;
  category: Summary | null;
  unit_of_measure: Summary | null;
  preferred_supplier: Summary | null;
  stock_status: "low_stock" | "out_of_stock";
  quantity: number;
  reorder_level: number;
  shortage: number;
  reorder_quantity: number;
  min_stock: number | null;
  max_stock: number | null;
  suggested_quantity: number;
  unit_cost: string;
  last_moved_at: string | null;
}

/** A low-stock row as the app's Product (the reorder screens list products). */
export function lowStockProduct(row: LowStockRow): Product {
  return {
    id: toId(row.item.id),
    sku: row.item.code,
    name: row.item.name,
    description: "",
    categoryId: toId(row.category?.id),
    categoryName: row.category?.name ?? "",
    unit: row.unit_of_measure?.code ?? "",
    unitCost: pesos(row.unit_cost),
    reorderLevel: row.reorder_level,
    reorderQuantity: row.reorder_quantity,
    suggestedQuantity: row.suggested_quantity,
    preferredSupplierId: row.preferred_supplier ? toId(row.preferred_supplier.id) : null,
    supplierName: row.preferred_supplier?.name ?? null,
    status: "active",
    minStock: row.min_stock ?? 0,
    maxStock: row.max_stock ?? 0,
    totalStock: row.quantity,
    stockStatus: kebab(row.stock_status) as Product["stockStatus"],
    stockValue: UNKNOWN,
    createdAt: "",
    updatedAt: row.last_moved_at ?? "",
  };
}

const monthLabel = (period: string) => new Date(`${period.length === 7 ? `${period}-01` : period}T00:00:00`).toLocaleDateString("en-PH", period.length === 7 ? { month: "short" } : { month: "short", day: "numeric" });

export const inventory = {
  /** Stock on hand: per item and warehouse, or per location when a location is asked for. */
  stock(api: BaseQueryApi, params?: ListParams): Promise<QueryResult<Paginated<StockLevel>>> {
    const groupBy = params?.groupBy ? String(params.groupBy) : params?.locationId ? "location" : "warehouse";
    return getList<StockRow, StockLevel>(api, "inventory/stock", params, toStockLevel, { ...listQuery(params, STOCK_FILTERS), group_by: groupBy });
  },
  /** The Stock Management cards. The backend keeps no stock value, so value and its trend are unknown. */
  async summary(api: BaseQueryApi, warehouseId?: string): Promise<QueryResult<StockSummary>> {
    const result = await getOne<BackendDashboard>(api, "dashboard", { warehouse_id: warehouseId || undefined });
    if (result.error) return result;
    const { stock } = result.data;
    return { data: { totalItems: stock.items, totalValue: UNKNOWN, belowReorder: stock.by_status.low_stock, outOfStock: stock.by_status.out_of_stock, valueTrend: [] } };
  },
  movements: (api: BaseQueryApi, params?: ListParams) => getList<BackendMovement, StockMovement>(api, "inventory/movements", params, toMovement, listQuery(params, MOVEMENT_FILTERS)),
  /** Units of an item on hand in a warehouse. */
  async availability(api: BaseQueryApi, productId: string, warehouseId: string): Promise<QueryResult<{ productId: string; warehouseId: string; quantity: number }>> {
    const result = await getAll<StockRow>(api, "inventory/stock", { group_by: "warehouse", item_id: productId, warehouse_id: warehouseId }, 1);
    if (result.error) return result;
    return { data: { productId, warehouseId, quantity: result.data.reduce((sum, row) => sum + Number(row.quantity), 0) } };
  },
  lowStock: (api: BaseQueryApi, params?: ListParams) =>
    getList<LowStockRow, Product>(api, "inventory/low-stock", params, lowStockProduct, listQuery(params, { warehouseId: "warehouse_id", categoryId: "item_category_id", stockStatus: (value: string) => ({ stock_status: snake(value) }) })),

  async dashboard(api: BaseQueryApi, warehouseId?: string): Promise<QueryResult<DashboardSummary>> {
    const query = { warehouse_id: warehouseId || undefined };
    const [summary, low, recent] = await Promise.all([
      getOne<BackendDashboard>(api, "dashboard", query),
      getOne<LowStockRow[]>(api, "inventory/low-stock", { ...query, per_page: 5 }),
      getOne<BackendMovement[]>(api, "inventory/movements", { ...query, per_page: 8 }),
    ]);
    if (summary.error) return summary;
    if (low.error) return low;
    if (recent.error) return recent;
    const { stock, movements, places, waiting_documents: waiting } = summary.data;
    const movementTrend: ChartPoint[] = movements.daily.map((day) => ({ label: monthLabel(day.period), inbound: day.in, outbound: day.out }));
    const stockStatus: ChartPoint[] = [
      { label: "In stock", value: stock.by_status.in_stock },
      { label: "Low stock", value: stock.by_status.low_stock },
      { label: "Out of stock", value: stock.by_status.out_of_stock },
    ];
    return {
      data: {
        totals: {
          products: stock.items,
          inventoryValue: UNKNOWN,
          totalUnits: stock.quantity,
          lowStock: stock.by_status.low_stock,
          outOfStock: stock.by_status.out_of_stock,
          // Purchase orders are not in the SIMS backend; receiving reports waiting take their place.
          pendingPurchaseOrders: waiting.receiving_reports.inspection + waiting.receiving_reports.posting,
          pendingRequisitions: waiting.requisitions.approval + waiting.requisitions.issue,
          activeSuppliers: UNKNOWN,
        },
        movementTrend,
        valueByCategory: [],
        stockStatus,
        lowStockItems: (low.data ?? []).map(lowStockProduct),
        recentMovements: (recent.data ?? []).map(toMovement),
        places,
        waiting: {
          receiving: waiting.receiving_reports.inspection + waiting.receiving_reports.posting,
          requisitions: waiting.requisitions.approval + waiting.requisitions.issue,
          transfers: waiting.stock_transfers.approval + waiting.stock_transfers.posting,
          adjustments: waiting.stock_adjustments.approval + waiting.stock_adjustments.posting,
          returns: waiting.stock_returns.approval + waiting.stock_returns.posting,
          counts: waiting.physical_counts.approval + waiting.physical_counts.posting,
          property: waiting.property_documents.approval + waiting.property_documents.posting,
        },
      },
    };
  },
};

/**
 * The quick Adjust Stock and Transfer Stock forms. The backend changes stock only through
 * documents that someone else approves and posts, so each form files the matching document and
 * submits it for approval; the stock moves once it is posted.
 */
export const quickDocuments = {
  async adjust(
    api: BaseQueryApi,
    input: { productId: string; warehouseId: string; direction: "in" | "out"; quantity: number; reason: string },
  ): Promise<QueryResult<StockMovement>> {
    const { documents } = await import("./documents");
    const saved = await documents.save(api, "stock-adjustments", undefined, {
      date: todayISO(),
      submit: true,
      fields: {
        adjustmentType: input.direction === "in" ? "Stock In (Add)" : "Stock Out (Deduct)",
        warehouseId: input.warehouseId,
        reason: QUICK_ADJUSTMENT_REASONS.find(([prefix]) => input.reason.toLowerCase().startsWith(prefix))?.[1] ?? "Others",
        description: input.reason,
      },
      items: [{ refId: input.productId, quantity: input.quantity }],
    });
    if (saved.error) return { error: rename(saved.error, { "fields.description": "reason", "fields.warehouseId": "warehouseId", "items.0.refId": "productId", "items.0.quantity": "quantity" }) };
    return { data: pendingMovement(saved.data, "stock-adjustments", input.direction === "in" ? "adjustment-in" : "adjustment-out", input.warehouseId, input.quantity) };
  },
  async transfer(
    api: BaseQueryApi,
    input: { productId: string; fromWarehouseId: string; toWarehouseId: string; quantity: number; reason: string },
  ): Promise<QueryResult<StockMovement>> {
    const { documents } = await import("./documents");
    const saved = await documents.save(api, "stock-transfers", undefined, {
      date: todayISO(),
      submit: true,
      remarks: input.reason || undefined,
      fields: { transferType: "Inter-warehouse", fromWarehouseId: input.fromWarehouseId, toWarehouseId: input.toWarehouseId },
      items: [{ refId: input.productId, quantity: input.quantity }],
    });
    if (saved.error) return { error: rename(saved.error, { "fields.fromWarehouseId": "fromWarehouseId", "fields.toWarehouseId": "toWarehouseId", "items.0.refId": "productId", "items.0.quantity": "quantity", remarks: "reason" }) };
    return { data: pendingMovement(saved.data, "stock-transfers", "transfer-out", input.fromWarehouseId, input.quantity) };
  },
};

/** The quick Adjust Stock form's reason chips, matched onto the backend's adjustment reasons. */
const QUICK_ADJUSTMENT_REASONS: [string, string][] = [
  ["physical count", "Inventory Count Variance"],
  ["damaged", "Damaged / Expired"],
  ["found stock", "Found Stock"],
];

function pendingMovement(doc: { id: string; number: string; items: { code?: string; description?: string; unit?: string; refId: string }[] }, type: string, movement: StockMovement["type"], warehouseId: string, quantity: number): StockMovement {
  const line = doc.items[0];
  return {
    id: doc.id,
    reference: doc.number,
    type: movement,
    productId: line?.refId ?? "",
    warehouseId,
    quantity,
    unitCost: UNKNOWN,
    balanceAfter: UNKNOWN,
    reason: "",
    performedBy: "",
    createdAt: new Date().toISOString(),
    sourceDocument: type,
    sourceId: doc.id,
    pendingApproval: true,
    sku: line?.code,
    productName: line?.description,
    unit: line?.unit,
  };
}

function rename(error: ApiError, map: Record<string, string>): ApiError {
  if (!error.errors) return error;
  return { ...error, errors: Object.fromEntries(Object.entries(error.errors).map(([key, value]) => [map[key] ?? key, value])) };
}
