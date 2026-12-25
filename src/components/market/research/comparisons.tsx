"use client";

import { useState } from "react";
import {
  baseline, ending, entry, formatNumber, percentOf, refillComparison, variants,
  withdrawalPlans, withdrawalRates, withdrawalSample, type WithdrawalRate,
} from "./evidence";
import { BalancePlot, EntryComparison } from "./figures";
import styles from "./research.module.css";

// Controls select a published comparison. No account data or new backtest is needed.
export function RebuyComparison() {
  const [index, setIndex] = useState(1);
  const variant = variants[index];
  const { id, step, reference, drop, cheaper, dearer, open } = variant;
  return (
    <section className={styles.section}>
      <header>
        <h2>减仓后，账户还剩多少？</h2>
        <div role="group" aria-label="选择减仓策略" className="choice-strip">
          {variants.map((v, i) => <button key={v.id} type="button" aria-pressed={index === i}
            aria-label={`策略 ${v.id}，涨 ${v.step}% 卖，从${v.reference}跌 ${v.drop}% 买`}
            onClick={() => setIndex(i)}>{v.id}</button>)}
        </div>
      </header>
      <div aria-live="polite">
        <p>策略 {id} 在创新高且累计上涨 {step}% 后卖出持仓的 5%，从{reference}下跌 {drop}% 后{reference === "最高点" ? "全部" : "逐笔"}买回。信号出现后的下一个交易日按收盘价成交。</p>
        <BalancePlot variant={variant} />
        <p className={styles.caption}>每年末总资产，含现金。首尾两年只统计样本覆盖的交易日。</p>
        <dl className={styles.metrics}>
          <div><dt>卖出笔数</dt><dd>{cheaper + dearer + open}</dd></div>
          <div><dt>低价买回</dt><dd>{cheaper}</dd></div>
          <div><dt>高价买回</dt><dd>{dearer}</dd></div>
          <div><dt>未买回</dt><dd>{open}</dd></div>
        </dl>
        <p>期末资产比持续定投少了 <strong>{formatNumber(ending(baseline) - ending(variant))} 万（{percentOf(ending(baseline) - ending(variant), ending(baseline))}）</strong>，其中已计入现金 {formatNumber(variant.cash)} 万。</p>
        <p>按期末点位折算，已买回的交易比一直持有{variant.closedEffect > 0 ? "多" : "少"}了 {formatNumber(Math.abs(variant.closedEffect))} 万{open > 0 && `，未买回的交易少了 ${formatNumber(-variant.openEffect)} 万`}。</p>
      </div>
      <details className={styles.disclosure}>
        <summary>查看逐年资产对比</summary>
        <table>
          <caption>单位为万，按各年最后一个样本交易日计算</caption>
          <thead><tr><th>年份</th><th>持续定投</th><th>策略 {id}</th><th>差额</th></tr></thead>
          <tbody>{baseline.annual.map((amount, i) => <tr key={i}>
            <th scope="row">{1996 + i}</th>
            <td>{formatNumber(amount)}</td>
            <td>{formatNumber(variant.annual[i])}</td>
            <td>{formatNumber(variant.annual[i] - amount)}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

export function EntryOutcomes() {
  const [afterHigh, setAfterHigh] = useState(false);
  const group = afterHigh ? entry.high : entry.month;
  const { count, plans, lump, examples, bestOfFour } = group;
  return <>
    <section className={styles.section}>
      <header>
        <h2>一次买入有多常跑赢分批买入？</h2>
        <div role="group" aria-label="选择建仓起点" className="choice-strip">
          <button type="button" aria-pressed={!afterHigh} onClick={() => setAfterHigh(false)}>每月初</button>
          <button type="button" aria-pressed={afterHigh} onClick={() => setAfterHigh(true)}>新高次日</button>
        </div>
      </header>
      <div aria-live="polite">
        <p>{afterHigh ? "从历史收盘新高的下一个交易日开始，剔除不足一年的 23 个起点" : "从每个月的第一个交易日开始"}，共 {count} 个起点。每组都有 100 万，比较一年后的总资产。</p>
        <EntryComparison group={group} />
        <p className={styles.caption}>横条表示一次买入跑赢对应分批方案的比例。各起点的观察期有重叠，不能视为独立试验。</p>
        <p>只与分 12 个月买入比较时，一次买入的胜率是 {percentOf(plans[2].wins, count)}。把四种方案放在一起，一次买入有 {bestOfFour} 次排第一，占 {percentOf(bestOfFour, count)}。</p>
      </div>
    </section>
    <section className={styles.section}>
      <h2>碰上大跌，一年后还剩多少钱？</h2>
      <table>
        <caption>{group.label}开始的 {count} 组样本，单位为万。各方案的最低值可能出现在不同年份。</caption>
        <thead><tr><th scope="col">买入方式</th><th scope="col">平均资产</th><th scope="col">最低资产</th></tr></thead>
        <tbody>{[lump, ...plans].map(r => <tr key={r.months}>
          <th scope="row">{r.months === 1 ? "一次买入" : `分 ${r.months} 个月`}</th>
          <td>{formatNumber(r.mean)}</td><td>{formatNumber(r.worst)}</td>
        </tr>)}</tbody>
      </table>
      <div className={styles.example}>
        {examples.map(({ start, once, split }) => <div key={start}>
          <h3>{start}开始</h3>
          <p>一年后，一次买入{once < 100 ? "只剩" : "有"} {formatNumber(once)} 万，分 12 个月买入有 {formatNumber(split)} 万。</p>
        </div>)}
      </div>
      <p>较早买入能让更多资金赶上上涨，也会让更多资金承受下跌。第二个例子中，分批买入减轻了亏损，仍未保住本金。</p>
    </section>
  </>;
}

export function WithdrawalOutcomes() {
  const [rate, setRate] = useState<WithdrawalRate>(3);
  const plans = withdrawalPlans.map(({ name, results }) => ({ name, ...results[rate] }));
  const paired = refillComparison[rate];
  const monthly = (rate * 10000 / 12).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  return <>
    <section className={styles.section}>
      <header>
        <h2>生活费能付满 20 年吗？</h2>
        <div role="group" aria-label="选择初始年提取率" className="choice-strip">
          {withdrawalRates.map(value => <button key={value} type="button" aria-pressed={rate === value}
            onClick={() => setRate(value)}>{value}%</button>)}
        </div>
      </header>
      <p aria-live="polite">初始 100 万，每年固定花 <strong>{rate} 万</strong>，平均每月 <strong>{monthly} 元</strong>。预留现金包含在 100 万里。现金花完后，五种方案都允许按月卖出补缺。</p>
      <p>从 1996 年 12 月到 2006 年 12 月，每个月开始一次，共 {withdrawalSample.windows} 个起点。新高补足组先留一年或两年生活费，之后在创新高的下一个交易日只补差额。</p>
      <table>
        <caption>年提 {rate}%，每组观察 240 个月。未能付满的起点按期末余额为零计入中位数。区间重叠，不能把次数当作未来概率。</caption>
        <thead><tr><th scope="col">提款方式</th><th scope="col">未付满 20 年<small>起点数</small></th><th scope="col">期末资产<small>中位数（万）</small></th></tr></thead>
        <tbody>{plans.map(plan => <tr key={plan.name}>
          <th scope="row">{plan.name}</th><td>{plan.failed}</td><td>{formatNumber(plan.median20)}</td>
        </tr>)}</tbody>
      </table>
      <p>最后两组都先留两年现金。相比用完后按月卖，逢新高就补满有 {paired.more} 次期末资产更多，{paired.less} 次更少，{paired.same} 次相同。先算每个起点的差额，再取中位数，补满组<strong>{paired.median > 0 ? "多" : "少"}了 {formatNumber(Math.abs(paired.median))} 万</strong>。</p>
    </section>
    <section className={styles.section}>
      <h2>如果从 2000 年 3 月 27 日的高点开始提款？</h2>
      <p>纳指 100 从这个高点一度下跌 82.90%，直到 2015 年 11 月 3 日才再次创新高。下跌时要凑够同样的生活费，需要卖出更多份额，留给反弹的份额也随之减少。</p>
      <table>
        <caption>每年固定花 {rate} 万。从高点开始单独观察 20 年，最多支付 240 个月。首次不足指现金和剩余持仓合计不够付当月生活费。</caption>
        <thead><tr><th scope="col">提款方式</th><th scope="col">付满月数</th><th scope="col">首次不足</th></tr></thead>
        <tbody>{plans.map(plan => <tr key={plan.name}>
          <th scope="row">{plan.name}</th><td>{plan.peakMonths}</td><td>{plan.firstMiss ?? "付满 20 年"}</td>
        </tr>)}</tbody>
      </table>
      <p>如果提早到 1996 年 12 月 18 日开始，同样每年花 {rate} 万，30 年共花 {rate * 30} 万。每月现卖组最后还剩 {formatNumber(plans[0].end30)} 万。只看这一个起点，很容易低估刚开始提款就遇到大跌的风险。</p>
      <details className={styles.disclosure}>
        <summary>查看年提 {rate}% 时五种方案的 30 年余额</summary>
        <table>
          <caption>1996 年 12 月 18 日至 2026 年 12 月 18 日，期末资产包含剩余现金。</caption>
          <thead><tr><th scope="col">提款方式</th><th scope="col">30 年后资产（万）</th></tr></thead>
          <tbody>{plans.map(plan => <tr key={plan.name}>
            <th scope="row">{plan.name}</th><td>{formatNumber(plan.end30)}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </section>
  </>;
}
