import type { Metadata } from "next";
import { ChevronLeft, ChevronDown, CircleHelp } from "lucide-react";
import Link from "@/components/site-navigation";
import { TemperatureChart } from "@/components/market/temperature-chart";
import { PageHeader } from "@/components/region";
import { formatBeijingDateTime } from "@/lib/format";
import { formatIndex } from "@/lib/nasdaq-composite";
import { loadTemperature } from "@/server/market/temperature";
import { Dial, Indicators, Metrics, pct, rank } from "@/components/market/temperature-panels";
import "@/components/market/temperature.css";

export const metadata: Metadata = { title: "纳指温度计 · 纳斯达克 100 指数" };
export default async function TemperaturePage() {
  const d = await loadTemperature().catch(() => null);
  return (
    <article className="temperature-page">
      <PageHeader
        title="纳指温度计"
        aside={<Link href="/market" className="inline-flex min-h-10 items-center text-sm text-primary"><ChevronLeft size={16} />指数行情</Link>}
        meta={
          d && (
            <span className="inline-flex flex-wrap items-center gap-3">
              <b>纳斯达克 100 · NDX</b>
              <strong>{formatIndex(d.last.close)}</strong>
              <span className={d.day >= 0 ? "text-gain" : "text-loss"}>{pct(d.day)}</span>
              <span>{d.last.date} 美东收盘</span>
            </span>
          )
        }
      />
      {!d ? (
        <div role="alert" className="workspace-panel">
          暂时无法核实纳指 100 历史数据，请稍后刷新。
        </div>
      ) : (
        <>
          {(d.stale || d.failed.length > 0 || d.lagging || d.last.heat == null) && (
            <div className="heat-warning" role="status">
              {d.failed.length > 0 && `${d.failed.join("、")}更新失败，保留最近可核实的记录。`}
              {d.stale && "最新交易日收盘数据待核实。"}
              {d.lagging && "部分指标更新滞后，请核对下方数据日期。"}
              {d.last.heat == null && "缺少同期波动率或历史样本，暂停计算当日温度。"}
            </div>
          )}
          <Dial data={d} />
          <TemperatureChart history={d.history} compact />
          <Metrics data={d} />
          <details className="workspace-panel heat-method" id="heat-method">
            <summary>
              <CircleHelp size={16} />
              市场温度如何计算？<span>趋势、强弱和波动率 · 0–100°</span>
              <ChevronDown size={16} />
            </summary>
            <p>
              每个交易日分别计算收盘价相对 200 日均线的偏离度、14 日 RSI、VXN 在此前 1,260 个交易日的分位。低于当日值的样本计
              1，相同的计 0.5。VXN 取反向分位，三者的中位数四舍五入得到温度。
            </p>
            <p>
              最近一期的三个分位依次为 {rank(d.ranks.bias)}、{rank(d.ranks.rsi)}、
              {rank(d.ranks.vxn == null ? null : 100 - d.ranks.vxn)}。缺同日 VXN 或历史有效波动率少于 1,200
              条时留空。估值和全美股情绪单列，不参与评分。
            </p>
            <p>
              0–19° 极冷，20–39° 偏冷，40–59° 适中，60–79° 偏热，80–100°
              极热。温度描述相对历史的市场状态，不预测收益，也不会调整定投。
            </p>
          </details>
          <details className="mobile-disclosure"><summary>全部指标与数据来源<ChevronDown size={16} /></summary>
            <p className="mb-3 text-xs text-muted-foreground">北京时间 {formatBeijingDateTime(d.checked)} 核对</p>
            <Indicators data={d} />
          </details>
        </>
      )}
    </article>
  );
}
