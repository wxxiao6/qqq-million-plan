import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight, ChevronDown, Download } from "lucide-react";
import Link from "@/components/site-navigation";
import { researchHome, researchSlugs, studyHref, type ResearchSlug } from "@/lib/research-paths";
import { sample } from "./evidence";
import { studies } from "./studies";
import { EntryReport, HighsReport, RebuyReport, WithdrawalReport } from "./reports";
import styles from "./research.module.css";

const reports = {
  "new-highs": HighsReport,
  "sell-and-rebuy": RebuyReport,
  "entry-timing": EntryReport,
  withdrawals: WithdrawalReport,
};

const highsWorkbook = { href: "/research/ndx-highs-2026-12-18.xlsx", label: "新高路径与减仓交易明细" };
const workbooks: Partial<Record<ResearchSlug, { href: string; label: string }>> = {
  "new-highs": highsWorkbook,
  "sell-and-rebuy": highsWorkbook,
  withdrawals: { href: "/research/ndx-withdrawals-2026-12-18.xlsx", label: "生活费提取回测明细" },
};

export function studyPage(id: ResearchSlug) {
  const study = studies[id];
  const metadata: Metadata = { title: `${study.title} · 纳指策略实验室`, description: study.conclusion };
  function Page() {
    return <ResearchArticle id={id} />;
  }
  return { Page, metadata };
}

function ResearchArticle({ id }: { id: ResearchSlug }) {
  const study = studies[id];
  const Report = reports[id];
  const workbook = workbooks[id];
  return (
    <article className={styles.article}>
      <Link href={researchHome} className={styles.back}><ArrowLeft size={16} aria-hidden />纳指策略实验室</Link>
      <header className={styles.head}>
        <div className={styles.kicker}>{study.category}</div>
        <h1>{study.title}</h1>
        <p>纳指 100（NDX）　{sample.from} 至 {sample.through}</p>
        <strong>{study.conclusion}</strong>
      </header>
      <div className={styles.columns}>
        <div className={styles.body}>
          <blockquote>{study.question}</blockquote>
          <Report />
          <details className={styles.method}>
            <summary>研究方法与数据来源<ChevronDown size={18} aria-hidden /></summary>
            <ol>{study.method.map(text => <li key={text}>{text}</li>)}</ol>
            <p>按美东交易日整理纳斯达克 100 价格指数收盘数据，共 {sample.sessions.toLocaleString("zh-CN")} 个交易日。不含股息、税费、汇率和交易成本。所有金额都是模拟值。</p>
            <p>
              日线来自 <a href="https://historyofmarket.com/api/ndx/daily.json" target="_blank" rel="noreferrer">History of Market (historyofmarket.com)</a>
              ，按 <a href="https://historyofmarket.com/license/" target="_blank" rel="noreferrer">CC BY 4.0</a> 筛选并计算。
              末日由 <a href="https://indexes.nasdaq.com/Index/History/NDX" target="_blank" rel="noreferrer">Nasdaq</a> 补齐，
              另用 <a href="https://fred.stlouisfed.org/series/NASDAQ100" target="_blank" rel="noreferrer">FRED</a> 交叉核对。
            </p>
          </details>
          {workbook && <a className={styles.download} href={workbook.href} download>
            <Download size={16} aria-hidden />下载{workbook.label}（Excel）
          </a>}
          <p className={styles.caption}>结果仅适用于所列规则和历史样本，不代表未来表现。</p>
        </div>
        <aside className={styles.sidebar}>
          <section>
            <h2>相关研究</h2>
            {researchSlugs.filter(other => other !== id).map(other =>
              <Link key={other} href={studyHref(other)}>{studies[other].title}<ArrowUpRight size={16} aria-hidden /></Link>
            )}
          </section>
          <section>
            <h2>待验证的问题</h2>
            <p>{study.followUp}</p>
          </section>
        </aside>
      </div>
    </article>
  );
}
