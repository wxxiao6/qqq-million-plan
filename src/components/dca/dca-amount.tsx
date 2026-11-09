"use client";

import type { ComponentProps } from "react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { Money } from "@/components/money";

export function DcaAmount(props: ComponentProps<typeof Money>) {
  return useAmountVisibility() ? <Money {...props} /> : <span aria-label="金额已隐藏">••••</span>;
}
