import { formatMoney } from "@/lib/format";
import { estimatePurchasableQuota, hasQuotaConflict, QUOTA_CHANNELS, sumVerifiedQuota } from "@/lib/nasdaq-quota-summary";
import type { QuotaHistory } from "@/server/funds/quota-history";

export function HistoricalQuota({ history, currency, scope }: {
  history: QuotaHistory; currency: "CNY" | "USD"; scope: string;
}) {
  const { day, receipt, catalogMatches } = history;
  const rows = history.rows.filter(row => row.currency === currency);
  const covered = rows.filter(row => row.agencyTradeStatus || row.directTradeStatus).length;
  const partial = rows.some(row => QUOTA_CHANNELS.some(ch => row[`${ch}Status`] !== "unavailable" && !row[`${ch}TradeStatus`]));
  const agency = sumVerifiedQuota(rows, "agency");
  const direct = sumVerifiedQuota(rows, "direct");
  const total = estimatePurchasableQuota(rows);
  const money = (value: number) => currency === "CNY" ? formatMoney(value) : formatMoney(value).replace("¥", "US$");
  const unavailable = !receipt ? "未找到该日有效回执，历史覆盖和额度未知。" :
    !rows.length ? "该日目录中没有可核对的匹配份额，历史额度未知。" :
    !covered ? "该日有回执，当前范围缺少可核实的规则，历史额度未知。" : null;
  return <section className="radar-past" aria-label="历史额度参考">
    <div>
      <h2 className="font-semibold">上一应更新日 <time dateTime={day}>{day}</time> · 历史参考</h2>
      <p>{scope} · {currency === "CNY" ? "人民币" : "美元"}场外</p>
      {unavailable ? <p>{unavailable}</p> : <>
        <p>{partial || !catalogMatches ? "部分核实" : "适用渠道均已核实"} · 覆盖 {covered}/{rows.length} 只份额</p>
        {partial && <p>每只份额至少核实一项规则才计入覆盖，未核实部分不计金额。</p>}
        {!catalogMatches && <p>该日目录无法完整还原，仅统计有日期依据的份额。</p>}
        {rows.some(hasQuotaConflict) && <p>共用上限不一致，冲突组未计入。</p>}
      </>}
    </div>
    {!unavailable && <div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        <div><dt>去重合计</dt><dd>{agency.quotaGroups || direct.quotaGroups ? money(total.total) : "—"}</dd></div>
        <div><dt>代销</dt><dd>{agency.quotaGroups ? money(agency.total) : "—"}</dd></div>
        <div><dt>直销</dt><dd>{direct.quotaGroups ? money(direct.total) : "—"}</dd></div>
      </dl>
      <p>仅计已核实的公开限额，渠道不可相加。暂停、未披露和待核实不计金额。</p>
    </div>}
    <p className="basis-full">仅限该日，不代表今天或下个交易日的额度，不用于试算或计划检查。</p>
  </section>;
}
