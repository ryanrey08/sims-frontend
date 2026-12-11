import { ALL_PERMISSIONS } from "@/constants/permissions";
import type { ApiCurrentUser, ApiRole, ApiSystemUser, LaravelPage } from "@/services/api/contracts";
import { getDb } from "../database/db";
import type { MockRole, MockUser } from "../database/types";

/**
 * Serializes mock rows into the backend's wire shapes (SystemUserResource,
 * CurrentSystemUserResource, RoleResource, Laravel paginator) so the mock and
 * the real API share one contract and one set of mappers.
 */

const SYSTEM = { key: "sims", name: "SIMS" } as const;

/** Built-in roles take their permissions from code: the super admin holds the whole catalog. */
export function grantedPermissions(role: MockRole): string[] {
  return role.key ? [...ALL_PERMISSIONS] : role.permissions;
}

export function rolesOf(user: MockUser) {
  const db = getDb();
  return user.roleIds.map((id) => db.roles.find((role) => role.id === id)).filter((role): role is MockRole => Boolean(role));
}

export function isSuperAdmin(user: MockUser) {
  return rolesOf(user).some((role) => role.key === "super_admin");
}

export function permissionsOf(user: MockUser): string[] {
  if (isSuperAdmin(user)) return [...ALL_PERMISSIONS];
  return [...new Set(rolesOf(user).flatMap(grantedPermissions))];
}

export function toApiUser(user: MockUser): ApiSystemUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    is_active: user.isActive,
    system: SYSTEM,
    roles: rolesOf(user).map((role) => ({ id: role.id, key: role.key, name: role.name })),
    last_login_at: user.lastLoginAt,
    created_at: user.createdAt,
  };
}

export function toApiCurrentUser(user: MockUser): ApiCurrentUser {
  return { ...toApiUser(user), is_super_admin: isSuperAdmin(user), permissions: permissionsOf(user) };
}

export function toApiRole(role: MockRole): ApiRole {
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    built_in: role.key !== null,
    permissions: grantedPermissions(role),
    users_count: getDb().users.filter((user) => user.roleIds.includes(role.id)).length,
    created_at: role.createdAt,
    updated_at: role.updatedAt,
  };
}

/** Laravel `->paginate($perPage)` over an already ordered list. */
export function laravelPage<T>(items: T[], query: Record<string, string>): LaravelPage<T> {
  const perPage = Math.min(Math.max(Number(query.per_page) || 15, 1), 100);
  const total = items.length;
  const lastPage = Math.max(Math.ceil(total / perPage), 1);
  const page = Math.max(Number(query.page) || 1, 1);
  const start = (page - 1) * perPage;
  const data = items.slice(start, start + perPage);
  return {
    data,
    meta: {
      current_page: page,
      from: data.length ? start + 1 : null,
      last_page: lastPage,
      per_page: perPage,
      to: data.length ? start + data.length : null,
      total,
    },
  };
}
