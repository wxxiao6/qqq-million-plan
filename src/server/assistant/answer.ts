import type { Answer, Query } from "@/lib/assistant";
import { FUND_THEME_LABELS } from "@/lib/fund-theme";
import { matchFundQuery } from "@/lib/fund-search";
import { beijingTodayISO } from "@/lib/format";
import { closingQuote, formatIndex } from "@/lib/nasdaq-composite";
import { currentQuotaRows } from "@/lib/nasdaq-quota-summary";
import { heatLabel, heatText } from "@/lib/ndx-temperature";
import type { CatalogRow } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";
import { loadTemperature } from "@/server/market/temperature";

const formatPercentChange = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const statusLabels = { open: "可申购", paused: "暂停申购", unknown: "待核实", all: "全部状态" };

export function quotaAnswer(q: Extract<Query, { kind: "quota" }>, rows: CatalogRow[], today: string): Answer {
  const { channel, status, currency, theme, search, minimum } = q;
  const matches = matchFundQuery(search);
  const candidates = currentQuotaRows(rows, today).filter(row => row.venue === "otc" && row[`${channel}Status`] !== "unavailable" &&
    (theme === "all" || row.theme === theme) && (currency === "all" || row.currency === currency) &&
    matches({ symbol: row.code, name: row.name, shareClass: row.shareClass }));
  const unknown = candidates.filter(row => !row[`${channel}TradeStatus`]).length;
  const undisclosed = candidates.filter(row => row[`${channel}TradeStatus`] === "open").length;
  const found = candidates.filter(row => {
    const state = row[`${channel}TradeStatus`];
    const limit = row[`${channel}DailyLimit`];
    if (minimum !== null && (limit === null || limit < minimum)) return false;
    return status === "all" || (status === "open" ? state === "limited" || state === "open" : (state ?? "unknown") === status);
  }).sort((a, b) => (b[`${channel}DailyLimit`] ?? -1) - (a[`${channel}DailyLimit`] ?? -1));
  const scope = [theme === "all" ? "全部类型" : FUND_THEME_LABELS[theme], search, channel === "direct" ? "直销" : "代销",
    currency === "all" ? "全部币种" : currency === "USD" ? "美元" : "人民币", statusLabels[status],
    minimum === null ? "" : `日限额 ≥ ${minimum.toLocaleString("zh-CN")}`].filter(Boolean).join(" · ");
  const lines = found.slice(0, 6).map(row => {
    const state = row[`${channel}TradeStatus`];
    const limit = row[`${channel}DailyLimit`];
    const label = limit !== null ? `${row.currency === "USD" ? "$" : "¥"}${limit.toLocaleString("zh-CN")}/日` :
      state === "open" ? "开放申购，上限未披露" : state === "paused" ? "暂停申购" : "额度待核实";
    return `${row.code} ${row.name} · ${label}`;
  });
  const params = new URLSearchParams({ channel, usdChannel: channel, type: theme, status, q: search });
  return {
    text: [`${today}（北京时间） · 场外`, scope, `符合条件的有 ${found.length} 只${found.length > 6 ? "，列出前 6 只" : ""}。`, ...lines,
      unknown && (minimum !== null || status === "open" || status === "paused") ? `另有 ${unknown} 只额度待核实。` : "",
      minimum !== null && undisclosed ? `${undisclosed} 只未披露上限，未计入。` : "",
      found.length && status !== "paused" && status !== "unknown" ? "共享额度不能相加，实际可购金额以平台为准。" : ""].filter(Boolean).join("\n"),
    source: { label: "查看额度雷达", href: `/quota?${params}` },
  };
}

export async function answerQuery(query: Query): Promise<Answer> {
  switch (query.kind) {
    case "quota": return quotaAnswer(query, await listNasdaqFundsForRuntime(), beijingTodayISO());
    case "composite": {
      const { bars, historical } = await loadCompositeHistory();
      const { latest, points, percent } = closingQuote(bars);
      const periods = [5, 21].flatMap(n => {
        const prior = bars.at(-1 - n);
        return prior ? [`近 ${n} 个交易日 ${formatPercentChange((latest.close / prior.close - 1) * 100)}`] : [];
      });
      return {
        text: `${latest.date} 美东收盘，纳斯达克综合指数报 ${formatIndex(latest.close)} 点，较前收盘 ${points} 点（${percent}）。\n开盘 ${formatIndex(latest.open)}，最高 ${formatIndex(latest.high)}，最低 ${formatIndex(latest.low)}。${periods.length ? `\n${periods.join("，")}。` : ""}${historical ? "\n最新日线待核实，以上是历史数据。" : ""}`,
        source: { label: "查看指数行情", href: "/market" },
      };
    }
    case "temperature": {
      const d = await loadTemperature();
      return {
        text: `${d.last.date} 美东收盘，纳指 100 温度 ${heatText(d.last.heat)}（${heatLabel(d.last.heat)}），收盘 ${formatIndex(d.last.close)} 点。\n当日 ${formatPercentChange(d.day)}，近 5 个交易日 ${formatPercentChange(d.week)}，近 21 个交易日 ${formatPercentChange(d.month)}。距历史收盘高点 ${formatPercentChange(d.drawdown)}。${d.stale || d.failed.length || d.lagging ? "\n部分数据更新滞后，请以标注日期为准。" : ""}`,
        source: { label: "查看纳指温度计", href: "/market/temperature" },
      };
    }
    case "unsupported": return { text: "我能查询场外基金当日申购额度、纳指 100 温度和纳斯达克综合指数行情。暂不支持这个问题。" };
  }
}
