"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function QuotaError({ reset }: { reset: () => void }) {
  return <section role="alert" className="space-y-3 rounded-lg border border-[#eac78b] bg-[#fff7e6] p-6 text-[#76450b]">
    <h1 className="flex items-center gap-2 text-lg font-semibold"><TriangleAlert className="size-5" aria-hidden />暂时无法加载额度雷达</h1>
    <p className="text-sm">目前无法核实申购额度和定投影响。请先到购买平台查看最新规则，稍后再试。</p>
    <Button onClick={reset} variant="outline">重新加载</Button>
  </section>;
}
