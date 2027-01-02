"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PlanQuotaContext } from "@/lib/plan-quota-preview";

const DcaQuotaContext = createContext<PlanQuotaContext | null>(null);

export function DcaQuotaProvider({ context, children }: { context: PlanQuotaContext; children: ReactNode }) {
  return <DcaQuotaContext.Provider value={context}>{children}</DcaQuotaContext.Provider>;
}

export function useDcaQuotaContext() {
  return useContext(DcaQuotaContext);
}
