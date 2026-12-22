import type { Metadata } from "next";
import { MovementsView } from "@/features/inventory/components/MovementsView";

export const metadata: Metadata = { title: "Inventory Transaction" };

/** Inventory Transactions > Inventory Transaction: every posted transaction, newest first. */
export default function Page() {
  return <MovementsView title="Inventory Transaction" description="Every posted inventory transaction: receipts, issues, transfers, adjustments, returns and counts." />;
}
