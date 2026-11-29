import { ALL_PERMISSIONS, type Permission } from "@/constants/permissions";
import type { AuthUser } from "@/types/models";

/** The current user as the backend returns it (CurrentSystemUserResource). */
export interface BackendCurrentUser {
  id: string | number;
  name: string;
  email: string;
  is_active?: boolean;
  is_super_admin?: boolean;
  roles?: Array<{ id: string | number; key: string | null; name: string }>;
  permissions?: string[];
}

/**
 * Backend permission → the SIMS permissions it grants. The backend's SIMS catalog only covers
 * users, roles and reports so far; SIMS's inventory, purchasing and other screens have no backend
 * permission yet, so only super admins (who hold every permission) see them.
 */
const PERMISSION_MAP: Record<string, Permission[]> = {
  "users.view": ["users.view"],
  "users.create": ["users.manage"],
  "users.deactivate": ["users.manage"],
  "roles.manage": ["roles.manage"],
  "roles.assign": ["roles.manage"],
  "reports.view": ["reports.view"],
};

function permissionsOf(user: BackendCurrentUser): Permission[] {
  if (user.is_super_admin) return [...ALL_PERMISSIONS];
  const granted = new Set<Permission>();
  for (const key of user.permissions ?? []) {
    for (const permission of PERMISSION_MAP[key] ?? []) granted.add(permission);
  }
  return ALL_PERMISSIONS.filter((permission) => granted.has(permission));
}

/** Accepts both `{ ...user }` and Laravel's wrapped `{ data: { ...user } }`. */
export function unwrapUser(body: unknown): BackendCurrentUser {
  const value = body as { data?: BackendCurrentUser } & BackendCurrentUser;
  return value?.data && typeof value.data === "object" && "email" in value.data ? value.data : value;
}

/** Maps the backend's current user to the shape the SIMS screens use. */
export function toAuthUser(user: BackendCurrentUser): AuthUser {
  const role = user.roles?.[0];
  return {
    id: String(user.id),
    name: user.name,
    email: user.email,
    roleId: role ? String(role.id) : "",
    roleName: role?.name ?? (user.is_super_admin ? "Super admin" : "No role"),
    // The backend has no departments yet.
    department: "",
    permissions: permissionsOf(user),
  };
}
