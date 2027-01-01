"use client";

import type { QuotaQuery } from "@/server/pages/quota";

export function StatusPicker({ status }: Pick<QuotaQuery, "status">) {
  return <select name="status" aria-label="申购状态" defaultValue={status}
    onChange={event => event.currentTarget.form?.requestSubmit()}>
    <option value="all">全部申购状态</option>
    <option value="open">开放申购</option>
    <option value="unknown">待核实</option>
    <option value="paused">暂停申购</option>
  </select>;
}
