/** Permission keys shared by navigation, route guards and role management. */
export const PERMISSIONS = {
  dashboardView: "dashboard.view",
  productsView: "products.view",
  productsManage: "products.manage",
  suppliersView: "suppliers.view",
  suppliersManage: "suppliers.manage",
  warehousesView: "warehouses.view",
  warehousesManage: "warehouses.manage",
  inventoryView: "inventory.view",
  inventoryAdjust: "inventory.adjust",
  purchasingView: "purchasing.view",
  purchasingManage: "purchasing.manage",
  purchasingApprove: "purchasing.approve",
  requisitionsView: "requisitions.view",
  requisitionsCreate: "requisitions.create",
  requisitionsApprove: "requisitions.approve",
  inventoryApprove: "inventory.approve",
  propertyView: "property.view",
  propertyManage: "property.manage",
  propertyApprove: "property.approve",
  reportsView: "reports.view",
  monitoringView: "monitoring.view",
  // Identity and access: these keys are the backend's SIMS catalog
  // (GET /api/v1/sims/permissions), so they must match it exactly.
  usersView: "users.view",
  usersCreate: "users.create",
  usersDeactivate: "users.deactivate",
  rolesView: "roles.view",
  rolesManage: "roles.manage",
  rolesAssign: "roles.assign",
  reportsShare: "reports.share",
  settingsManage: "settings.manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[];

export const PERMISSION_LABELS: Record<Permission, string> = {
  "dashboard.view": "View dashboard",
  "products.view": "View products and categories",
  "products.manage": "Create, edit and delete products and categories",
  "suppliers.view": "View suppliers",
  "suppliers.manage": "Create, edit and delete suppliers",
  "warehouses.view": "View warehouses",
  "warehouses.manage": "Create, edit and delete warehouses",
  "inventory.view": "View stock levels and movements",
  "inventory.adjust": "Adjust, transfer and receive stock",
  "purchasing.view": "View purchase orders",
  "purchasing.manage": "Create and edit purchase orders",
  "purchasing.approve": "Approve or cancel purchase orders",
  "requisitions.view": "View supply requisitions",
  "requisitions.create": "Submit supply requisitions",
  "requisitions.approve": "Approve, reject and issue requisitions",
  "inventory.approve": "Approve inventory transactions",
  "property.view": "View property records",
  "property.manage": "Register, assign and transfer property",
  "property.approve": "Approve property transactions",
  "reports.view": "View and export reports",
  "monitoring.view": "View monitoring and audit trail",
  "users.view": "View users",
  "users.create": "Create users",
  "users.deactivate": "Deactivate and reactivate users",
  "roles.view": "View roles and the permission catalog",
  "roles.manage": "Create, edit and delete roles",
  "roles.assign": "Assign and remove roles on users",
  "reports.share": "Share this system's report datasets with other systems",
  "settings.manage": "Manage system settings",
};

/**
 * Permission keys the backend knows for SIMS. Everything else in PERMISSIONS
 * guards a module that has no backend endpoint yet (mock mode only).
 */
export const BACKEND_PERMISSIONS: Permission[] = [
  PERMISSIONS.usersView,
  PERMISSIONS.usersCreate,
  PERMISSIONS.usersDeactivate,
  PERMISSIONS.rolesView,
  PERMISSIONS.rolesManage,
  PERMISSIONS.rolesAssign,
  PERMISSIONS.reportsView,
  PERMISSIONS.reportsShare,
];

/** Human label for any permission key, including keys the frontend does not know yet. */
export function permissionLabel(key: string): string {
  return (PERMISSION_LABELS as Record<string, string>)[key] ?? key;
}
