import type { Permission } from "@/constants/permissions";
import type { Paginated } from "@/types/api";
import type { AuthUser, PermissionDefinition, Role, RoleSummary, User } from "@/types/models";

/**
 * Wire contracts of the SIMS backend (backend-api, `/api/v1/sims/...`) and the
 * mappers that turn them into the frontend models. Source of truth:
 * app/Http/Resources/Api/V1/*Resource.php and app/Http/Controllers/Api/V1/System*Controller.php.
 * The mock API serves the same shapes, so these mappers run in both modes.
 */

/** Laravel JsonResource wrapper: `{ data: … }`. */
export interface ApiResource<T> {
  data: T;
}

/** Laravel paginated resource collection. */
export interface LaravelPage<T> {
  data: T[];
  links?: Record<string, string | null>;
  meta: {
    current_page: number;
    from: number | null;
    last_page: number;
    per_page: number;
    to: number | null;
    total: number;
    path?: string;
  };
}

export interface ApiRoleSummary {
  id: string;
  key: string | null;
  name: string;
}

/** SystemUserResource */
export interface ApiSystemUser {
  id: string;
  name: string;
  email: string;
  is_active: boolean;
  system: { key: string; name: string };
  roles?: ApiRoleSummary[];
  last_login_at: string | null;
  created_at: string;
}

/** CurrentSystemUserResource = SystemUserResource + access profile. */
export interface ApiCurrentUser extends ApiSystemUser {
  is_super_admin: boolean;
  permissions: string[];
}

/** RoleResource */
export interface ApiRole {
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

export interface ApiPermission {
  key: string;
  description: string;
}

/** POST /auth/login */
export interface ApiLoginResponse {
  token_type: "Bearer";
  access_token: string;
  expires_at: string;
  user: ApiCurrentUser;
}

/** POST /users (201): the resource plus a one-time temporary password. */
export interface ApiCreatedUser extends ApiResource<ApiSystemUser> {
  temporary_password: string;
}

// Mappers ----------------------------------------------------------------------

/** Accepts both `{ data: T }` (JsonResource) and a bare `T`. */
export function unwrap<T>(response: ApiResource<T> | T): T {
  if (response && typeof response === "object" && "data" in (response as object)) {
    return (response as ApiResource<T>).data;
  }
  return response as T;
}

export function fromLaravelPage<A, M>(page: LaravelPage<A>, map: (item: A) => M): Paginated<M> {
  return {
    data: page.data.map(map),
    meta: {
      page: page.meta.current_page,
      pageSize: page.meta.per_page,
      total: page.meta.total,
      totalPages: Math.max(page.meta.last_page, 1),
    },
  };
}

/** Frontend list params → backend `page` / `per_page` (users and roles accept nothing else). */
export function toPageParams(params?: { page?: number; pageSize?: number } | void) {
  const query: Record<string, number> = {};
  if (params?.page) query.page = params.page;
  if (params?.pageSize) query.per_page = Math.min(params.pageSize, 100);
  return query;
}

const roleNames = (roles: RoleSummary[]) => (roles.length ? roles.map((role) => role.name).join(", ") : "No role");

export function mapRoleSummary(role: ApiRoleSummary): RoleSummary {
  return { id: role.id, key: role.key, name: role.name };
}

export function mapUser(user: ApiSystemUser): User {
  const roles = (user.roles ?? []).map(mapRoleSummary);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    status: user.is_active ? "active" : "inactive",
    roles,
    roleName: roleNames(roles),
    lastLoginAt: user.last_login_at,
    createdAt: user.created_at,
  };
}

export function mapCurrentUser(user: ApiCurrentUser): AuthUser {
  const roles = (user.roles ?? []).map(mapRoleSummary);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    isActive: user.is_active,
    isSuperAdmin: user.is_super_admin,
    roles,
    roleName: roleNames(roles),
    permissions: user.permissions as Permission[],
    lastLoginAt: user.last_login_at,
  };
}

export function mapRole(role: ApiRole): Role {
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description ?? "",
    permissions: role.permissions,
    isSystem: role.built_in,
    userCount: role.users_count,
    createdAt: role.created_at,
    updatedAt: role.updated_at,
  };
}

export function mapPermission(permission: ApiPermission): PermissionDefinition {
  const prefix = permission.key.split(".")[0] ?? permission.key;
  const group = prefix.replace(/_/g, " ").replace(/^\w/, (char) => char.toUpperCase());
  return { key: permission.key, module: group, label: permission.description };
}
