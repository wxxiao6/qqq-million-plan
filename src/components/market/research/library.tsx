import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight, ChevronDown, FlaskConical } from "lucide-react";
import { MarketTabs } from "@/components/market/market-tabs";
import { PageHeader } from "@/components/region";
import Link from "@/components/site-navigation";
import { researchSlugs, studyHref, type ResearchSlug } from "@/lib/research-paths";
import { sample, variants } from "./evidence";
import { BalancePlot, EntryComparison, Thresholds, WithdrawalSplit } from "./figures";
import { studies } from "./studies";
import styles from "./research.module.css";

export const metadata: Metadata = {
  title: "纳指策略实验室 · 百万纳指计划",
  description: "查看纳指 100 创新高后的走势、回撤买回、分批建仓与生活费提取的历史研究，比较收益和风险。",
};

const previews = {
  "new-highs": <Thresholds compact />,
  "sell-and-rebuy": <BalancePlot variant={variants[1]} />,
  "entry-timing": <EntryComparison />,
  withdrawals: <WithdrawalSplit />,
};
const captions = {
  "new-highs": "从 10,000 点出发，先到 11,000 点还是 9,000 点？",
  "sell-and-rebuy": "策略 B 每涨 5% 创新高就减仓，从卖出价跌 5% 再买回",
  "entry-timing": "一年后，一次买入跑赢各分批方案的比例",
  withdrawals: "同样一年的生活费，哪种方式卖出的份额更少？",
};

function StudyPreview({ slug }: { slug: ResearchSlug }) {
  const study = studies[slug];
  return (
    <Link href={studyHref(slug)} aria-labelledby={slug} className={styles.preview}>
      <div>
        <div className={styles.kicker}>{study.category}</div>
        <h2 id={slug}>{study.title}</h2>
        <p>{study.conclusion}</p>
      </div>
      <div className={styles.previewFigure}>
        <p>{captions[slug]}</p>
        {previews[slug]}
      </div>
      <span className={styles.read}>查看研究 <ArrowRight size={16} aria-hidden /></span>
    </Link>
  );
}

export default function ResearchLibrary({ mobile = false }: { mobile?: boolean }) {
  const tabs = <MarketTabs active="research" />;
  return (
    <article className={styles.library}>
      {mobile && tabs}
      <PageHeader
        title="纳指策略实验室"
        aside={!mobile && tabs}
        meta={<span className={styles.sample}>
          <span>纳斯达克 100（NDX）</span>
          <span>{sample.from} 至 {sample.through}</span>
          <span>{sample.sessions.toLocaleString("zh-CN")} 个交易日</span>
        </span>}
      />
      <section aria-label="已完成的研究" className={styles.grid}>
        {researchSlugs.map(slug => <StudyPreview key={slug} slug={slug} />)}
      </section>
      <details className={styles.queue}>
        <summary><FlaskConical size={17} aria-hidden />待验证的想法<ChevronDown size={17} aria-hidden /></summary>
        <ul>
          <li>纳指每跌 10% 就把定投金额翻倍，能改善收益吗？</li>
          <li>温度低于 20 度时加倍买入，或者高于 80 度时暂停定投，结果如何？</li>
          <li>相同预算下，每日定投和每月定投有什么差别？</li>
          <li>留出 20% 现金等大跌，能抵消踏空的损失吗？</li>
          <li>跌破 200 日均线后加仓，有多少次能降低持有成本？</li>
        </ul>
      </details>
      <footer className={styles.foot}>
        <span>固定历史样本，结果不代表未来表现。</span>
        <a href="https://historyofmarket.com/api/ndx/daily.json" target="_blank" rel="noreferrer">
          History of Market (historyofmarket.com) <ArrowUpRight size={14} aria-hidden />
        </a>
      </footer>
    </article>
  );
}
