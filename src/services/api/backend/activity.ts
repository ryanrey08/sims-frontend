/**
 * The dashboard's recent activity (from the backend's audit trail) and the header search
 * (items and suppliers; the backend has no purchase orders).
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { ActivityLog } from "@/types/models";
import type { GlobalSearchResult } from "../endpoints/dashboardApi";
import { getOne, toId, type QueryResult, type Summary } from "./client";
import { fromEnum } from "./enums";

interface AuditEntry {
  id: string;
  action: string;
  record: { type: string; type_label: string; reference: string | null };
  user: { name: string | null } | null;
  created_at: string;
}

export async function recentActivities(api: BaseQueryApi, params?: { limit?: number } | void): Promise<QueryResult<ActivityLog[]>> {
  const result = await getOne<AuditEntry[]>(api, "audit-trail", { per_page: Math.min(params?.limit ?? 10, 100) });
  if (result.error) return result;
  return {
    data: result.data.map((entry) => ({
      id: entry.id,
      actor: entry.user?.name ?? "System",
      action: fromEnum(entry.action, []).toLowerCase(),
      target: entry.record.reference ?? entry.record.type_label,
      module: entry.record.type_label,
      createdAt: entry.created_at,
    })),
  };
}

interface Named extends Summary {
  description?: string | null;
  category?: Summary | null;
  tin?: string | null;
}

export async function globalSearch(api: BaseQueryApi, q: string): Promise<QueryResult<GlobalSearchResult>> {
  const [items, suppliers] = await Promise.all([
    getOne<Named[]>(api, "master-data/items", { search: q, per_page: 5 }),
    getOne<Named[]>(api, "master-data/suppliers", { search: q, per_page: 5 }),
  ]);
  if (items.error) return items;
  if (suppliers.error) return suppliers;
  return {
    data: {
      products: items.data.map((item) => ({ id: toId(item.id), title: item.name, subtitle: [item.code, item.category?.name].filter(Boolean).join(" · ") })),
      suppliers: suppliers.data.map((supplier) => ({ id: toId(supplier.id), title: supplier.name, subtitle: supplier.code })),
      purchaseOrders: [],
    },
  };
}
