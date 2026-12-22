import { apiConfig } from "@/services/api/apiConfig";

/**
 * Screens the SIMS backend has no endpoints for yet. With the backend on, they keep working on
 * the browser's demo data, and DemoDataNotice says so on each of them, so demo records are never
 * mistaken for real ones. Longest prefix wins. (Reports the backend lacks say so in place of data.)
 */
const DEMO_SCREENS: { prefix: string; what: string; partial?: boolean }[] = [
  { prefix: "/purchase-orders", what: "Purchase orders" },
  { prefix: "/documents/purchase-requests", what: "Purchase requests" },
  { prefix: "/documents/reconciliations", what: "Stock reconciliations" },
  { prefix: "/requisitions", what: "Supply requests" },
  { prefix: "/notifications", what: "Notifications" },
  { prefix: "/settings", what: "System settings" },
  { prefix: "/inventory/labels", what: "Barcode and label management" },
  { prefix: "/masters/label-codes", what: "Label codes" },
  { prefix: "/masters/label-templates", what: "Label templates" },
  { prefix: "/masters/label-prints", what: "Label print history" },
  { prefix: "/masters/work-orders", what: "Work orders" },
  { prefix: "/masters/generated-reports", what: "Generated reports" },
  { prefix: "/property/maintenance", what: "Maintenance and work orders" },
  { prefix: "/property/reports", what: "Work orders, labels and saved reports on this page", partial: true },
  { prefix: "/property/transactions", what: "Work orders on this page", partial: true },
  { prefix: "/inventory/reorder", what: "Purchase requests and purchase orders on this page", partial: true },
  { prefix: "/reports", what: "The valuation, movement and purchasing analytics" },
];

export function demoScreenFor(pathname: string) {
  if (apiConfig.mode !== "real") return null;
  const matches = DEMO_SCREENS.filter((screen) => pathname === screen.prefix || pathname.startsWith(`${screen.prefix}/`));
  return matches.sort((a, b) => b.prefix.length - a.prefix.length)[0] ?? null;
}
