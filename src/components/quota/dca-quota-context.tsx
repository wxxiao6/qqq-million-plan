"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { QuotaImpactContext } from "@/lib/quota-impact";

const DcaQuotaContext = createContext<QuotaImpactContext | null>(null);

export function DcaQuotaProvider({ context, children }: { context: QuotaImpactContext; children: ReactNode }) {
  return <DcaQuotaContext.Provider value={context}>{children}</DcaQuotaContext.Provider>;
}

export function useDcaQuotaContext() {
  return useContext(DcaQuotaContext);
}
