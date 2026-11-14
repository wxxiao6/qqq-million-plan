"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { PLATFORM_ORDER, accountLabel } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveNamedPlatform } from "@/server/platforms/actions";
import { useNamedPlatforms } from "./platform-provider";

export function PurchasePlatformField({ id, label = "购买平台", value, onChange, includeDirect = false, includeLegacyOther = true,
  allowNamed = true, disabled = false, emptyLabel }: {
  id?: string; label?: string; value: string; onChange: (value: string) => void;
  includeDirect?: boolean; includeLegacyOther?: boolean; allowNamed?: boolean; disabled?: boolean; emptyLabel?: string;
}) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const { platforms, remember } = useNamedPlatforms();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    if (busy || disabled || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveNamedPlatform(name);
      if (!result.ok) { setError(result.error); return; }
      remember(result.platform);
      onChange(result.platform.key);
      setName("");
      setAdding(false);
    } catch {
      setError("暂时无法新增购买平台，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid min-w-0 gap-2">
    <Label htmlFor={fieldId}>{label}</Label>
    <div className="flex flex-wrap gap-2">
      <select id={fieldId} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled || busy}
        className="h-10 min-w-36 flex-1 rounded-lg border border-input bg-card px-3 text-sm">
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
        {PLATFORM_ORDER.filter((account) => (includeDirect || account !== "gf_direct") && (includeLegacyOther || account !== "other")).map((account) =>
          <option key={account} value={account}>{account === "other" ? "其他（未归类）" : accountLabel(account)}</option>)}
        {allowNamed && platforms.length ? <optgroup label="自定义代销平台">
          {platforms.map((platform) => <option key={platform.key} value={platform.key}>{platform.name}</option>)}
        </optgroup> : null}
      </select>
      {allowNamed && !adding ? <Button type="button" variant="outline" disabled={disabled} onClick={() => { setError(""); setAdding(true); }}>
        <Plus aria-hidden />新增购买平台
      </Button> : null}
    </div>
    {adding ? <div className="space-y-2 rounded-lg border border-border p-3" aria-busy={busy}>
      <Label htmlFor={`${fieldId}-name`}>新平台名称</Label>
      <Input id={`${fieldId}-name`} value={name} placeholder="例如 工商银行" disabled={disabled || busy}
        onChange={(event) => { setName(event.target.value); setError(""); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void add(); }
        }} />
      {error ? <p role="alert" className="text-xs text-loss">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setAdding(false); setName(""); setError(""); }}>取消新增</Button>
        <Button type="button" size="sm" disabled={disabled || busy || !name.trim()} onClick={add}>{busy ? "保存中…" : "保存平台"}</Button>
      </div>
    </div> : null}
  </div>;
}
