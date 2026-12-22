/**
 * SIMS users, roles and permissions on the shared backend routes (`/users`, `/roles`,
 * `/permissions` under /api/v1/sims). Roles hold the backend's own permission keys
 * (e.g. "stock_transfers.approve"); the role screens list and save those keys as they are.
 *
 * The backend creates a user with a temporary password it generates, changes a user's roles with
 * PUT users/{id}/roles and their access with activate / deactivate. It does not edit a user's
 * name or email, delete users, or keep departments.
 */
import type { BaseQueryApi } from "@reduxjs/toolkit/query/react";
import type { Permission } from "@/constants/permissions";
import type { ListParams, Paginated } from "@/types/api";
import type { PermissionDefinition, Role, User } from "@/types/models";
import { getAll, getList, getOne, listQuery, nullable, notSupported, remove, request, send, unwrap, type QueryResult } from "./client";

interface BackendRole {
  id: string;
  key: string | null;
  name: string;
  description: string | null;
  built_in: boolean;
  permissions: string[];
  users_count?: number;
  created_at: string;
  updated_at: string;
}

interface BackendUser {
  id: string;
  name: string;
  email: string;
  is_active: boolean;
  roles?: { id: string; key: string | null; name: string }[];
  last_login_at: string | null;
  created_at: string;
}

export interface CreatedUser extends User {
  /** Shown once to the administrator who created the account. */
  temporaryPassword?: string;
}

export function toRole(row: BackendRole): Role {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? "",
    permissions: row.permissions as Permission[],
    isSystem: row.built_in,
    userCount: row.users_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toUser(row: BackendUser): User {
  const roles = row.roles ?? [];
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    roleId: roles[0]?.id ?? "",
    roleName: roles.map((role) => role.name).join(", "),
    roleIds: roles.map((role) => role.id),
    // The backend has no departments.
    department: "",
    status: row.is_active ? "active" : "inactive",
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.created_at,
  };
}

/** "stock_transfers.approve" → module "Stock Transfers". */
function moduleOf(key: string) {
  const [group] = key.split(".");
  return group
    .replace(/^sims_/, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export const access = {
  async permissions(api: BaseQueryApi): Promise<QueryResult<PermissionDefinition[]>> {
    const result = await getOne<{ key: string; description: string }[]>(api, "permissions");
    if (result.error) return result;
    return { data: result.data.map((row) => ({ key: row.key as Permission, module: moduleOf(row.key), label: row.description })) };
  },
  roles: (api: BaseQueryApi, params?: ListParams) => getList<BackendRole, Role>(api, "roles", params ?? { pageSize: 100 }, toRole, listQuery(params ?? { pageSize: 100 })),
  role: async (api: BaseQueryApi, id: string): Promise<QueryResult<Role>> => {
    const result = await getOne<BackendRole>(api, `roles/${id}`);
    return result.error ? result : { data: toRole(result.data) };
  },
  async saveRole(api: BaseQueryApi, id: string | undefined, body: { name: string; description: string; permissions: string[] }): Promise<QueryResult<Role>> {
    const result = await send<BackendRole>(api, id ? "PATCH" : "POST", id ? `roles/${id}` : "roles", { name: body.name, description: nullable(body.description), permissions: body.permissions });
    return result.error ? result : { data: toRole(result.data) };
  },
  removeRole: (api: BaseQueryApi, id: string) => remove(api, `roles/${id}`),

  /** Users. The backend lists them in its own order, without search or filters. */
  async users(api: BaseQueryApi, params?: ListParams): Promise<QueryResult<Paginated<User>>> {
    const wanted = { roleId: params?.roleId, status: params?.status, search: params?.search };
    if (!wanted.roleId && !wanted.status && !wanted.search) return getList<BackendUser, User>(api, "users", params, toUser, listQuery({ page: params?.page, pageSize: params?.pageSize }));
    // Filters are applied here, over every user.
    const all = await getAll<BackendUser>(api, "users");
    if (all.error) return all;
    const search = String(wanted.search ?? "").toLowerCase();
    const rows = all.data
      .map(toUser)
      .filter((user) => (!wanted.roleId || user.roleIds?.includes(String(wanted.roleId))) && (!wanted.status || user.status === wanted.status))
      .filter((user) => !search || `${user.name} ${user.email}`.toLowerCase().includes(search));
    const pageSize = Number(params?.pageSize ?? 10);
    const page = Math.max(1, Number(params?.page ?? 1));
    return {
      data: {
        data: rows.slice((page - 1) * pageSize, page * pageSize),
        meta: { page, pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)), sortable: false },
      },
    };
  },
  user: async (api: BaseQueryApi, id: string): Promise<QueryResult<User>> => {
    const result = await getOne<BackendUser>(api, `users/${id}`);
    return result.error ? result : { data: toUser(result.data) };
  },
  async createUser(api: BaseQueryApi, body: { name: string; email: string; roleId: string }): Promise<QueryResult<CreatedUser>> {
    const result = await request<{ data: BackendUser; temporary_password?: string }>(
      api,
      { url: "users", method: "POST", body: { name: body.name, email: body.email, role_ids: body.roleId ? [body.roleId] : [] } },
      { role_ids: "roleId" },
    );
    if (result.error) return result;
    return { data: { ...toUser(unwrap<BackendUser>(result.data)), temporaryPassword: result.data.temporary_password } };
  },
  /** The backend edits a user's roles and access only. */
  async updateUser(api: BaseQueryApi, id: string, body: { roleId: string; status: User["status"] }, current?: User): Promise<QueryResult<User>> {
    const roles = await request<unknown>(api, { url: `users/${id}/roles`, method: "PUT", body: { role_ids: body.roleId ? [body.roleId] : [] } }, { role_ids: "roleId" });
    if (roles.error) return roles;
    if (!current || current.status !== body.status) {
      const step = await access.setStatus(api, id, body.status);
      if (step.error) return step;
    }
    return access.user(api, id);
  },
  async setStatus(api: BaseQueryApi, id: string, status: User["status"]): Promise<QueryResult<User>> {
    const result = await request<unknown>(api, { url: `users/${id}/${status === "active" ? "activate" : "deactivate"}`, method: "POST" });
    if (result.error) return result;
    return access.user(api, id);
  },
  removeUser: async (): Promise<QueryResult<{ message: string }>> => notSupported("Deleting users"),
};
