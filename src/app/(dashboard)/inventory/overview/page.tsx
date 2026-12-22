import type { Metadata } from "next";
import { StockLevelsView } from "@/features/inventory/components/StockLevelsView";

export const metadata: Metadata = { title: "Inventory Management" };

/** Inventory Management > Inventory Management: the stock overview, under this menu. */
export default function Page() {
  return <StockLevelsView title="Inventory Management" description="Overview of stock levels, items below reorder level, and replenishment across warehouses." />;
}
