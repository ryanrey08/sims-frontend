"use client";

import { usePathname } from "next/navigation";
import { Info } from "lucide-react";
import { demoScreenFor } from "@/config/backendCoverage";

/** Says, on screens the SIMS server does not serve yet, that their records are demo data. */
export function DemoDataNotice() {
  const screen = demoScreenFor(usePathname());
  if (!screen) return null;
  return (
    <div role="note" className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900 print:hidden">
      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>
        <b>Demo data.</b> {screen.what} are not on the SIMS server yet, so {screen.partial ? "they" : "this screen"} still {screen.partial ? "show" : "shows"} sample records kept in this browser. Changes here are not saved to the server.
      </p>
    </div>
  );
}
