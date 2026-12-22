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
 * Backend permission (App\Enums\Permission, SIMS's) → the screen permissions it opens. The screens
 * group permissions more coarsely than the backend; the backend still checks every action, and
 * document screens also look at the exact backend permission (`grants`) for approve and post.
 */
const PERMISSION_MAP: Record<string, Permission[]> = {
  "users.view": ["users.view"],
  "users.create": ["users.view", "users.manage"],
  "users.deactivate": ["users.view", "users.manage"],
  "roles.view": ["roles.manage"],
  "roles.manage": ["roles.manage"],
  "roles.assign": ["roles.manage"],
  "reports.view": ["reports.view"],
  "sims_reports.view": ["reports.view"],
  "sims_audit_trail.view": ["monitoring.view"],
  // Master data
  "units_of_measure.view": ["products.view"],
  "units_of_measure.manage": ["products.manage"],
  "item_classifications.view": ["products.view"],
  "item_classifications.manage": ["products.manage"],
  "item_categories.view": ["products.view"],
  "item_categories.manage": ["products.manage"],
  "items.view": ["products.view"],
  "items.manage": ["products.manage"],
  "sims_suppliers.view": ["suppliers.view"],
  "sims_suppliers.manage": ["suppliers.manage"],
  "warehouses.view": ["warehouses.view"],
  "warehouses.manage": ["warehouses.manage"],
  // Stock: the dashboard, stock on hand, movements and monitoring all need inventory.view.
  "inventory.view": ["inventory.view", "dashboard.view", "monitoring.view"],
  "receiving.view": ["inventory.view"],
  "receiving.manage": ["inventory.adjust"],
  "receiving.inspect": ["inventory.approve"],
  "receiving.accept": ["inventory.approve"],
  "stock_transfers.view": ["inventory.view"],
  "stock_transfers.manage": ["inventory.adjust"],
  "stock_transfers.approve": ["inventory.approve"],
  "stock_transfers.post": ["inventory.approve"],
  "stock_adjustments.view": ["inventory.view"],
  "stock_adjustments.manage": ["inventory.adjust"],
  "stock_adjustments.approve": ["inventory.approve"],
  "stock_adjustments.post": ["inventory.approve"],
  "stock_returns.view": ["inventory.view"],
  "stock_returns.manage": ["inventory.adjust"],
  "stock_returns.approve": ["inventory.approve"],
  "stock_returns.post": ["inventory.approve"],
  "physical_counts.view": ["inventory.view"],
  "physical_counts.manage": ["inventory.adjust"],
  "physical_counts.approve": ["inventory.approve"],
  "physical_counts.post": ["inventory.approve"],
  "requisitions.view": ["requisitions.view"],
  "requisitions.manage": ["requisitions.create"],
  "requisitions.approve": ["requisitions.approve"],
  "requisitions.issue": ["requisitions.approve"],
  // Property
  "property.view": ["property.view"],
  "property.manage": ["property.manage"],
  "property.approve": ["property.approve"],
  "property.post": ["property.approve"],
  "property_counts.view": ["property.view"],
  "property_counts.manage": ["property.manage"],
  "property_counts.approve": ["property.approve"],
  "property_counts.post": ["property.approve"],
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
    grants: user.permissions ?? [],
    isSuperAdmin: Boolean(user.is_super_admin),
  };
}
