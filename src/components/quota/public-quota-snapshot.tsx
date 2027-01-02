import { matchFundQuery } from "@/lib/fund-search";
import { Button } from "@/components/ui/button";
import { PageForm as Form } from "@/components/site-navigation";
import { FundSearch } from "@/components/fund-search";
import catalog from "../../../config/nasdaq-funds.json";
import snapshot from "../../../config/quota-public-snapshot.json";
import { PageHeader } from "@/components/region";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import { beijingTodayISO, formatBeijingDateTime } from "@/lib/format";

const quotes = new Map(snapshot.items.map((item) => [`${item.fundCode}:${item.channel}`, item]));

function PublicQuote({ code, channel, currency }: { code: string; channel: string; currency: string }) {
  const item = quotes.get(`${code}:${channel}`);
  if (!item) return <span className="text-muted-foreground">未确认</span>;
  return <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
    {item.status === "paused" ? "暂停申购" : item.status === "limited" && item.dailyLimit != null
      ? `${item.dailyLimit.toLocaleString("zh-CN")} ${currency}/日` : "开放申购（上限未披露）"}
  </a>;
}

export function PublicQuotaSnapshot({ search }: { search?: string }) {
  const closed = scheduledMarketClosure(beijingTodayISO());
  const query = search?.trim().slice(0, 100) ?? "";
  const matches = matchFundQuery(query);
  const visible = catalog.funds.filter(({ code, name, manager, shareClass, venue }) => venue === "otc" && matches({ symbol: code, name, manager, shareClass }));
  const currencies = [...new Set(visible.map((f) => f.currency))];
  return <>
    <PageHeader title="额度雷达" lead="最近一次成功接收的公开额度快照" />
    <div className="space-y-5">
      <div role="alert" className="rounded-lg border border-[#eac78b] bg-[#fff7e6] p-4 text-sm leading-relaxed text-[#76450b]">
        {closed ? <p>美股休市，当前为只读模式。下一交易日的额度尚未确认。</p> : <>
        <p className="font-semibold">暂时无法获取最新额度，当前为只读模式。请在购买平台核实后再申购。</p>
        <p className="mt-1 text-muted-foreground">
          快照日期 {snapshot.date} ·
          接收时间 {formatBeijingDateTime(snapshot.receivedAt)}（北京时间）。
          金额仅代表快照当天，共享额度不能相加。点击额度可查看公告依据。
        </p>
        </>}
      </div>
      <Form action="/quota" scroll={false} role="search" aria-label="快照基金查询" className="workspace-panel flex items-end gap-3">
        <div className="min-w-0 flex-1 max-w-[32rem]"><FundSearch includeManager name="q" query={query} /></div>
        <Button type="submit" className="h-10 px-5">查询</Button>
        <span role="status" className="ml-auto inline-flex h-10 items-center text-sm text-muted-foreground">共 {visible.length} 只基金</span>
      </Form>
      {currencies.map((currency) => <section key={currency} className="space-y-2" aria-label={currency}>
        <h2 className="text-lg font-semibold">{currency === "CNY" ? "人民币" : currency === "USD" ? "美元" : currency}额度</h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="stacked-list snapshot-list w-full pc:min-w-[39rem] text-left text-sm">
            <thead className="bg-muted/30"><tr>
              {(closed ? ["基金"] : ["基金", "直销", "代销"]).map((label) => <th key={label} scope="col" className="p-3 font-medium">{label}</th>)}
            </tr></thead>
            <tbody>
              {visible.filter((fund) => fund.currency === currency).map((fund) => <tr key={fund.code} className="border-t border-border">
                <th scope="row" className="p-3 font-normal"><span className="mr-2 font-mono">{fund.code}</span>{fund.name}</th>
                {!closed && ["direct", "agency"].map((channel) => <td key={channel} data-label={channel === "direct" ? "直销" : "代销"} className="whitespace-nowrap p-3 tabular-nums">
                  <PublicQuote code={fund.code} channel={channel} currency={currency} />
                </td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>)}
      {!visible.length ? <p className="text-sm text-muted-foreground">没有符合条件的基金。</p> : null}
    </div>
  </>;
}
