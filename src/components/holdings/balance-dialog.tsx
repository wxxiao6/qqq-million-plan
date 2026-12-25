"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Scale } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { FormError } from "@/components/form-error";
import { PurchasePlatformField } from "@/components/platforms/platform-field";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { effectivePlatformKey, isNamedPlatformKey } from "@/lib/named-platform";
import { purchasePlatform, rawAccountForPlatform } from "@/lib/purchase-platform";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney } from "@/lib/format";
import { notifySaved } from "@/lib/notify";
import { confirmHoldingBalanceAction, previewHoldingBalanceAction } from "@/server/holdings/balance-actions";
import type { HoldingBalanceBaseline, HoldingBalanceInput, HoldingBalancePreview } from "@/server/holdings/balance";

const savedAtFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Shanghai" });
const shareFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 8 });

function balanceText(balance: { shares: number; cost: number }, visible: boolean) {
  return visible ? `${shareFormat.format(balance.shares)} 份 · ${formatMoney(balance.cost)}` : "•••• 份 · ¥••••";
}

export function HoldingBalanceDialog({ funds, managers = {}, baselines, initialAccount, initialFund, today }: {
  funds: Record<string, string>; baselines: HoldingBalanceBaseline[];
  managers?: Record<string, string>; initialAccount: string; initialFund: string; today: string;
}) {
  const id = useId();
  const router = useRouter();
  const showAmounts = useAmountVisibility();
  const { names: platformNames } = useNamedPlatforms();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<HoldingBalanceInput>({
    account: rawAccountForPlatform(initialAccount) ?? "", platformKey: isNamedPlatformKey(initialAccount) ? initialAccount : undefined,
    symbol: initialFund, asOf: today, shares: "", cost: "",
  });
  const [preview, setPreview] = useState<HoldingBalancePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function change(field: keyof HoldingBalanceInput, value: string) {
    setDraft((old) => ({ ...old, [field]: value }));
    setPreview(null);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!preview) {
        const result = await previewHoldingBalanceAction({ ...draft, symbol: draft.symbol.trim(), shares: draft.shares.trim(), cost: draft.cost.trim() });
        if (result.ok) setPreview(result.preview);
        else setError(result.error);
        return;
      }
      const result = await confirmHoldingBalanceAction(preview.input, preview.token);
      if (!result.ok) {
        setPreview(null);
        setError(result.error);
        return;
      }
      setPreview(null);
      setDraft((old) => ({ ...old, shares: "", cost: "" }));
      setOpen(false);
      notifySaved("持仓基准已保存");
      router.refresh();
    } catch {
      setError("暂时无法完成，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => {
    if (busy) return;
    setOpen(next);
    if (!next) { setPreview(null); setError(null); }
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm"><Scale aria-hidden />校准当前总持仓</Button></DialogTrigger>
    <DialogContent className="max-h-[85vh] overflow-y-auto pc:max-w-xl">
      <DialogHeader>
        <DialogTitle>校准当前总持仓</DialogTitle>
        <DialogDescription>把某个平台上已确认的总份额和总成本记为基准。选择覆盖到哪一天，当日也包含在内。</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={submit}>
        {preview ? <BalancePreview preview={preview} visible={showAmounts} platform={purchasePlatform(preview.input, managers, platformNames).label} /> : <fieldset disabled={busy} className="grid grid-cols-2 gap-4">
          <PurchasePlatformField id={`${id}-account`} includeDirect emptyLabel="选择购买平台" disabled={busy}
            value={effectivePlatformKey(draft.account, draft.platformKey)} onChange={(value) => {
              setDraft((old) => ({ ...old, account: rawAccountForPlatform(value) ?? "", platformKey: isNamedPlatformKey(value) ? value : undefined }));
              setPreview(null);
              setError(null);
            }} />
          <div className="space-y-2">
            <Label htmlFor={`${id}-symbol`}>基金份额代码</Label>
            <Input id={`${id}-symbol`} list={`${id}-funds`} inputMode="numeric" maxLength={6} placeholder="六位代码" required value={draft.symbol} onChange={(event) => change("symbol", event.target.value)} />
            <datalist id={`${id}-funds`}>{Object.entries(funds).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</datalist>
            {funds[draft.symbol] ? <p className="text-xs text-muted-foreground">{funds[draft.symbol]}</p> : null}
          </div>
          <div className="col-span-2 space-y-2">
            <Label htmlFor={`${id}-date`}>覆盖截止日</Label>
            <Input type="date" id={`${id}-date`} max={today} required value={draft.asOf} onChange={(event) => change("asOf", event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-shares`}>平台总份额</Label>
            <Input id={`${id}-shares`} inputMode="decimal" placeholder="例如 120.00" required value={draft.shares} onChange={(event) => change("shares", event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-cost`}>平台总成本（元）</Label>
            <Input id={`${id}-cost`} inputMode="decimal" placeholder="按平台显示的总成本" required value={draft.cost} onChange={(event) => change("cost", event.target.value)} />
          </div>
        </fieldset>}
        {error ? <FormError error={error} /> : null}
        <DialogFooter>
          {preview ? <Button type="button" variant="outline" disabled={busy} onClick={() => { setPreview(null); setError(null); }}>返回修改</Button> : null}
          <Button type="submit" disabled={busy}>{busy ? "处理中…" : preview ? "保存持仓基准" : "预览覆盖与变化"}</Button>
        </DialogFooter>
      </form>
      {!preview && baselines.length ? <details className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">校准历史 · {baselines.length} 次</summary>
        <ul className="mt-3 divide-y divide-border">
          {baselines.map((baseline) => <li key={baseline.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
            <span>{purchasePlatform(baseline, managers, platformNames).label} · {funds[baseline.symbol] ?? baseline.symbol} · {baseline.symbol}</span>
            <span className="text-muted-foreground">覆盖至 {baseline.asOf} · {balanceText(baseline, showAmounts)} · 保存于 {savedAtFormat.format(new Date(baseline.createdAt))}</span>
          </li>)}
        </ul>
      </details> : null}
    </DialogContent>
  </Dialog>;
}

function BalancePreview({ preview, visible, platform }: { preview: HoldingBalancePreview; visible: boolean; platform: string }) {
  const { input, fundName, before, after, covered, later, undated, pending, baseline } = preview;
  return <section aria-label="持仓校准预览" className="space-y-3">
    <div className="rounded-xl border border-copper/25 bg-copper/5 p-4">
      <p className="font-medium">{platform} · {fundName} · {input.symbol}</p>
      <p className="mt-1 text-sm text-muted-foreground">覆盖至 {input.asOf}{baseline ? ` · 原基准覆盖至 ${baseline.asOf}` : ""}</p>
      <p className="mt-1 text-sm text-muted-foreground">录入的平台总量 {balanceText({ shares: Number(input.shares), cost: Number(input.cost) }, visible)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-muted-foreground">校准前</dt><dd className="mt-1 tabular-nums">{balanceText(before, visible)}</dd></div>
        <div><dt className="text-muted-foreground">校准后</dt><dd className="mt-1 font-semibold tabular-nums">{balanceText(after, visible)}</dd></div>
      </dl>
    </div>
    <ul className="space-y-2 text-sm leading-relaxed text-muted-foreground">
      <li>截止日内已计入持仓 {covered.count} 笔（含估算 {covered.estimatedCount} 笔），由基准覆盖，原记录保留。{covered.count ? ` ${balanceText(covered, visible)}。` : ""}{covered.count === 0 ? "当前没有可覆盖的流水，基准可补录缺失的期初持仓。" : ""}</li>
      <li>截止日后 {later.count} 笔，继续计入当前持仓。{later.count ? ` ${balanceText(later, visible)}。` : ""}</li>
      {undated.count ? <li className="text-limit">有 {undated.count} 笔缺少可判定的日期，保留为独立持仓。录入平台总量时请扣除这部分，避免重复。{balanceText(undated, visible)}。</li> : null}
      <li>待确认 {pending.count} 笔{pending.count ? `（${visible ? formatMoney(pending.cash) : "¥••••"}）` : ""}，单独列示。实际回单的确认日超过截止日后计入新增。</li>
    </ul>
  </section>;
}
