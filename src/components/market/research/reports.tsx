import { RebuyComparison, EntryOutcomes, WithdrawalOutcomes } from "./comparisons";
import { baseline, ending, formatNumber, nextClose, paths, percentOf, sample, variants, withdrawalSample } from "./evidence";
import { SummerPlot, Thresholds, WithdrawalSplit } from "./figures";
import styles from "./research.module.css";

export function HighsReport() {
  return <>
    <section className={styles.section}>
      <h2>先看新高后的下一个交易日</h2>
      <dl className={styles.metrics}>
        <div><dt>收盘新高</dt><dd>{sample.highs} 次</dd></div>
        <div><dt>继续创新高</dt><dd>{nextClose.higher} 次</dd></div>
        <div><dt>收盘下跌</dt><dd>{nextClose.lower} 次</dd></div>
        <div><dt>与前日持平</dt><dd>{nextClose.flat} 次</dd></div>
      </dl>
      <p>{percentOf(nextClose.higher, sample.highs)} 的新高在下一个交易日就被刷新了。但从 10,000 点涨到 10,001 点也算创新高，离 11,000 点还很远。</p>
    </section>
    <section className={styles.section}>
      <h2>到下一个新高，和再涨 10%，途中各跌了多少？</h2>
      <p>从 10,000 点出发，只要收盘超过 10,000 点，第一段就结束。第二段要一直跟到收盘达到 11,000 点，两段都从原来的 10,000 点算跌幅。</p>
      <table>
        <caption>只统计已到达目标的路径。跌幅按收盘价计算，跌幅达到 10% 的记录也计入跌幅达到 5% 的一行。</caption>
        <thead><tr><th scope="col">途中表现</th>{paths.map(p => <th key={p.target} scope="col">{p.target}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">已到达目标</th>{paths.map(p => <td key={p.target}>{p.complete} 次</td>)}</tr>
          <tr><th scope="row">从未跌破起点</th>{paths.map(p => <td key={p.target}>{p.neverBelow} 次</td>)}</tr>
          <tr><th scope="row">跌幅中位数</th>{paths.map(p => <td key={p.target}>{p.medianDrop.toFixed(2)}%</td>)}</tr>
          <tr><th scope="row">曾跌至少 5%</th>{paths.map(p => <td key={p.target}>{p.downFive} 次</td>)}</tr>
          <tr><th scope="row">曾跌至少 10%</th>{paths.map(p => <td key={p.target}>{p.downTen} 次</td>)}</tr>
        </tbody>
      </table>
      <p>517 次涨满 10% 的行情里，451 次曾跌破起点。途中跌幅的中位数是 4.18%，相当于从 10,000 点回落到约 9,582 点。</p>
      <p className={styles.caption}>截至样本结束，还有 1 次没等到下一个新高，14 次没涨满 10%。两类记录有重叠。</p>
    </section>
    <section className={styles.section}>
      <h2>如果等到涨 10%，中途能等到多大的跌幅？</h2>
      <p>把每次新高都换算为 10,000 点。上方目标固定在 11,000 点，下方分别设在 9,700、9,500 和 9,000 点。两条线先碰到哪条，就记在哪一边。</p>
      <Thresholds />
      <p>如果想等低 5% 再买，531 次中有 248 次先等到了。另有 283 次先涨了 10%，其中也可能经历过小幅下跌。</p>
      <p className={styles.caption}>那 14 次没有涨满 10% 的行情，都已经先跌了至少 10%。所以比较涨跌先后时，531 次新高都有结果。</p>
    </section>
    <section className={styles.section}>
      <h2>一次真实的回落，从 10,094 点跌到 9,588 点</h2>
      <SummerPlot />
      <p>2020 年 6 月 10 日，指数收于 10,094.26 点。次日就跌到 9,588.48 点，比起点低 5.01%。6 月 22 日首次再创新高，到 8 月 5 日才涨至 11,125.44 点。</p>
      <p>这次行情在第二组里算「先跌 5%」，在第三组里算「先涨 10%」。如果把后一种情况都理解为一路上涨，就会漏掉中间这次回落。</p>
    </section>
  </>;
}

export function RebuyReport() {
  return <>
    <section className={styles.section}>
      <h2>同样投入 460 万，持续定投的期末资产最高</h2>
      <p>首日投入 100 万，此后每月加 1 万。减仓组每次卖出当时持有份额的 5%，区别在于涨多少卖、从哪里算跌幅。</p>
      <table>
        <caption>期末总资产含现金，单位为万。年化按实际入金时间计算。</caption>
        <thead><tr><th scope="col">交易规则</th><th scope="col">期末资产</th><th scope="col">年化</th><th scope="col">最大回撤</th></tr></thead>
        <tbody>
          {[baseline, ...variants].map(r => <tr key={"id" in r ? r.id : r.name}>
            <th scope="row">{"id" in r ? <>{r.id}　涨 {r.step}% 卖<small>从{r.reference}跌 {r.drop}% 买</small></> : r.name}</th>
            <td>{formatNumber(ending(r))}</td><td>{r.xirr.toFixed(2)}%</td><td>{r.drawdown.toFixed(2)}%</td>
          </tr>)}
        </tbody>
      </table>
      <p>策略 C 把最大回撤从 82.90% 降到了 72.85%，同时期末资产少了 22.53%。如果目标是减轻下跌损失，就要同时衡量这个代价。</p>
    </section>
    <RebuyComparison />
    <section className={styles.section}>
      <h2>一次卖出，两种等法</h2>
      <p>2016 年 12 月 14 日，A 和 B 都在 4,921.22 点卖出。此后指数一度涨到 7,022.97 点，随后才从这个高点回落超过 5%。</p>
      <div className={styles.example}>
        <div><h3>A　从最高点跌 5%</h3><p>等了 419 天，2018 年 2 月 6 日才在 6,665.98 点买回。虽然等到了回撤，买价仍高出卖价 35.45%。</p></div>
        <div><h3>B　从卖出价跌 5%</h3><p>买回门槛固定在 4,675.16 点。直到 2026 年 12 月 18 日，这笔钱仍留在账户里，错过了后面的上涨。</p></div>
      </div>
      <p>策略 B 有 51 笔买得更便宜，另有 3 笔在信号出现后次日反弹，实际买得更贵。只看这 54 笔，买回后确实多了份额。但其余 11 笔未买回，错过的涨幅超过了前面省下的钱。</p>
    </section>
    <section className={styles.section}>
      <h2>换一个起点，减仓也有占优的时候</h2>
      <p>从 1996 年 12 月开始的十年，策略 B 跑赢持续定投 5.76%。从 2016 年 12 月开始的十年，它却落后了 15.78%。</p>
      <p>每年平移一次起点，共比较 21 个重叠的十年区间。策略 B 跑赢 4 次，跑输 10 次，另外 7 次没有触发卖出。完整 30 年的排名不能套用到每一个十年。</p>
    </section>
  </>;
}

export function EntryReport() {
  return <>
    <EntryOutcomes />
    <section className={styles.section}>
      <h2>建仓速度和目标仓位是两个问题</h2>
      <p>2000 年 3 月 27 日至 2002 年 10 月 7 日，纳指 100 从 4,704.73 点跌到 804.64 点，回撤 82.90%。直到 2015 年 11 月 3 日，收盘价才重新超过当时的高点。</p>
      <p>这里比较的是同一笔已有资金的投入节奏。它说明了尽早投入的历史收益和代价，不能据此推算个人应该投入多少资产，更不能把未来的收入当成今天就能投入的钱。</p>
    </section>
  </>;
}

export function WithdrawalReport() {
  return <>
    <section className={styles.section}>
      <h2>同样一年的生活费，哪种方式卖出的份额更少？</h2>
      <p>选出后续行情满一年的 {withdrawalSample.highs} 次新高。提前卖的方案在新高次日一次取够一年的生活费。按月卖的方案从一个月后开始，每月取相同的金额，共取 12 次。</p>
      <WithdrawalSplit />
      <p>与按月卖相比，提前卖一年生活费所需的份额多了 <strong>{withdrawalSample.medianExtra}%</strong>（中位数）。如果创新高后继续涨，晚些卖就能用更少的份额换到同样的生活费。</p>
      <p className={styles.caption}>2000 年 3 月 27 日是个反例。若在这个高点的次日就卖够一年，比按月卖少用 38.59% 的份额。连续新高会重复覆盖同一段行情。</p>
    </section>
    <WithdrawalOutcomes />
    <section className={styles.section}>
      <h2>把每月花多少钱和何时卖出分开考虑</h2>
      <div className={styles.example}>
        <div><h3>只等新高，也会取不出钱</h3><p>从 1996 年 12 月开始，每年花 3 万，先留一年现金，此后只准在新高次日补足。到 2001 年 4 月 18 日，持仓还有 199.77 万，现金却已不够支付当月生活费。</p></div>
        <div><h3>生活费上涨，储备也可能不够</h3><p>假设第一年花 3 万，以后每年多花 2%，五种方案各有 10 个起点没能付满 20 年。固定金额能维持多久，和能否维持购买力，是两个问题。</p></div>
      </div>
      <p>可以先从必要开支中扣除稳定收入，再按缺口估算储备。每月还差 2,500 元，一年就需要 3 万，两年需要 6 万。新高时可以检查还够花多久，现金用完也要有办法继续支付。</p>
    </section>
  </>;
}
