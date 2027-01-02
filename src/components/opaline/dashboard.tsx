import { Suspense } from "react";
import Link from "@/components/site-navigation";
import { TemperatureLink } from "@/components/market/temperature-link";
import { QuotaClock, QuotaLabel } from "@/components/quota/quota-clock";
import { quotaWindow } from "@/lib/quota-trial";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { HoldingsDataDialog } from "@/components/holdings/holdings-forms";
import { OverviewAttention } from "@/components/overview/overview-attention";
import { OverviewGoal } from "@/components/overview/overview-goal";
import { OverviewHero } from "@/components/overview/overview-hero";
import { OverviewRhythm } from "@/components/overview/overview-rhythm";
import { OverviewStart } from "@/components/overview/overview-start";
import { OverviewTrend } from "@/components/overview/overview-trend";
import { OverviewMoney } from "@/components/overview/overview-values";
import { PlanAttention } from "@qmp/pc/overview/plan-attention";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { QuotaNoticeDialog } from "@/components/quota/quota-notice";
import { loadOverviewPage } from "@/server/pages/overview";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaDailyStatus } from "@/server/jobs/quota-status";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";
import { closingQuote, formatIndex } from "@/lib/nasdaq-composite";
import { currentQuotaRows, estimatePurchasableQuota, hasQuotaConflict, sumVerifiedQuota } from "@/lib/nasdaq-quota-summary";
import { beijingTodayISO, formatMoney } from "@/lib/format";
import { loginHref } from "@/lib/auth-navigation";
import { RECORD_STATE_LABELS, recordAmountLabel } from "@/lib/record-filters";
import { AssetCard, Distribution } from "./assets";
import { FundMark } from "./fund-mark";
import { Icon } from "./icon";
import { pageVersion, withMarket } from "@/server/pages/version";
import { getCurrentUser } from "@/server/auth/context";
import { loadOverviewDca } from "@/server/overview/read";
import "./dashboard.css";

async function publicQuota() {
  const status = await readQuotaDailyStatus(await fundDatabase());
  if (status.marketClosed) return { date:status.date, closed:true, text:"今日休市", note:"暂无今日额度更新" };
  const user = await getCurrentUser();
  const catalog = user ? (await loadOverviewDca(user.id)).catalog : undefined;
  const rows = currentQuotaRows(catalog ?? await listNasdaqFundsForRuntime(),status.date)
    .filter(f => f.theme === "nasdaq_100" && f.currency === "CNY" && f.venue === "otc");
  const total = estimatePurchasableQuota(rows);
  const known = sumVerifiedQuota(rows,"direct").quotaGroups || sumVerifiedQuota(rows,"agency").quotaGroups;
  return { date:status.date, closed:false, text:known ? formatMoney(total.total) : "暂无可计入额度",
    note:`${total.coveredShares}/${total.totalShares} 只核实限额或暂停${rows.some(hasQuotaConflict) ? " · 共用额度待核实" : ""}` };
}

async function MarketMini({ version }: { version: string | null }) {
  const history = await loadCompositeHistory();
  const { bars, historical } = history;
  const { latest, delta, points, percent } = closingQuote(bars);
  const values = bars.slice(-25).map(bar => bar.close);
  const min = Math.min(...values), range = Math.max(...values) - min;
  const line = values.map((v,i) => i * 148 / (values.length - 1) + "," + (52 - 46 * (v - min) / (range || 1))).join(" ");
  return <>
    <QuotaRefresh version={await withMarket(version, history)} market />
    <Link className="op-card op-mini" href="/market">
    <div className="op-between"><h3>纳斯达克综合指数</h3><small>{historical && "历史 · "}美东 {latest.date} ↗</small></div>
    <div className="op-between"><div><b>{formatIndex(latest.close)}</b>
      <small className={delta < 0 ? "text-loss" : "text-gain"}>{points}　{percent}</small></div>
      <svg width="40%" height="57" viewBox="0 0 148 57" style={{color:delta < 0 ? "#26967c" : "#c25169"}}>
        <defs><linearGradient id="mini-shade" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".28"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/></linearGradient></defs>
        <polygon points={"0,57 " + line + " 148,57"} fill="url(#mini-shade)" />
        <polyline stroke="currentColor" fill="none" points={line} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </div>
    </Link>
  </>;
}

export async function Dashboard({ mobile }: { mobile: boolean }) {
  const version = await pageVersion();
  const [data, quota] = await Promise.all([loadOverviewPage(), publicQuota().catch(() => null)]);
  const wallet = <div className="op-wallet">
    <Link href="/quota" className="op-plastic">
      <div className="op-between">纳指 100 · 人民币场外<i>Nasdaq</i></div>
      <div><small>{quota?.closed ? "美股市场状态" : <>公开限额汇总 · 去重 · 未扣个人占用
        {quota && <QuotaClock day={quota.date} initial={quotaWindow(quota.date, false, new Date())}>
          <br />适用日 {quota.date} · <QuotaLabel reference="仅供当日参考">北京 15:00 前</QuotaLabel>
        </QuotaClock>}</>}</small>
        <b>{quota?.text ?? "暂时无法读取"}</b></div>
      <div className="op-between"><small>{quota?.note ?? "请稍后重试"}</small>{quota?.closed && <small>{quota.date}</small>}</div>
    </Link>
    <Link href="/quota" className="op-pill"><Icon name="quota" />查看额度</Link>
  </div>;
  const complete = quota && (!data || (data.history && data.notice && data.recent));
  const market = <Suspense fallback={<Link href="/market" className="op-card op-mini">查看纳指行情</Link>}><MarketMini version={complete ? version : null} /></Suspense>;
  if (!data) return <>
    <div className="op-title"><div><h1>总览</h1><p>访客模式</p></div></div>
    <div className="op-guest">
      <section className="op-card"><span className="pearlLogo" /><h2>登录后查看个人投资</h2>
        <p>访客可直接查看行情、查询额度和试算。</p>
        <div className="op-line"><Link href="/quota" className="op-pill">查看额度</Link>
          <Link href={loginHref("/")} className="op-pill op-dark">登录</Link></div>
      </section>
      <div>{wallet}{market}</div>
    </div>
  </>;
  const { overview, goal, history, notice, holdingStart, recent } = data;
  const { today, portfolio, dca, empty, quotaImpacts, quotaAssessments, contributions, settledFunds, pendingChannels, distribution } = overview;
  const day = new Date((today || beijingTodayISO()) + "T12:00:00+08:00");
  return <article>
    <div className="op-home">
      <div className="op-left">
        <header className="op-title"><div><h1>投资总览</h1><p>{quota?.closed ? "今天美股休市。" : "你的投资近况"}</p></div>
          <div className="op-line">
            {quota && !quota.closed && <Link className="op-pill op-dark" href="/dca?add=1"><Icon name="plus" />新增定投</Link>}
            {!mobile && <time dateTime={today} className="op-pill"><Icon name="calendar" />{day.toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"long",day:"numeric"})}</time>}
          </div>
        </header>
        <div className="op-lead">
          <AssetCard portfolio={portfolio} history={history} />
          <div className="op-middle">
            <OverviewGoal goal={goal} marketValue={portfolio.marketValue} unvaluedCount={portfolio.unvaluedCount} />
            <Distribution {...distribution} />
            {market}
          </div>
        </div>
      </div>
      <div className="op-right">
        {!mobile && <div className="op-between"><h2>额度雷达</h2>
          <Link className="op-round" href="/quota#movements" aria-label="查看额度变动"><Icon name="more" /></Link></div>}
        {wallet}
        <section className="op-card op-quick">
          <div className="op-between"><h3>我的定投</h3><Link href="/dca">执行中 {dca.activeCount} 笔 <Icon name="chev" /></Link></div>
          <div className="op-between">
            {quota && !quota.closed && <Link className="op-round" aria-label="新增定投" href="/dca?add=1"><Icon name="plus" /></Link>}
            {distribution.plans.slice(0,5).map((item,i) => <Link key={i} title={item.name} aria-label={item.name + " 定投计划"} href={"/dca?q=" + item.symbol}>
              <FundMark name={item.name} index={i} /></Link>)}
            {!dca.activeCount && <small>暂无执行中的计划</small>}
          </div>
        </section>
        <section id="recent" className="op-recent">
          <div className="op-between"><h3>最近记录</h3><Link href="/records">全部 <Icon name="chev" /></Link></div>
          {recent?.map((row,i) => <Link className="op-line" href={"/records?fund=" + row.symbol} key={row.id}>
            <FundMark name={row.name} index={i} />
            <div><b>{row.name}</b><small>{(row.recordedOn ?? row.executionOn)?.slice(5)} · {recordAmountLabel(row)}</small></div>
            <div><b><OverviewMoney value={row.cashDebited} /></b><small>{RECORD_STATE_LABELS[row.status]}</small></div>
          </Link>)}
          {!recent?.length && <small>{recent ? "暂无投资记录" : "暂时无法读取记录"}</small>}
        </section>
      </div>
    </div>
    <div className="op-more">
      <div className="grid min-w-0 gap-4">
        <OverviewHero {...{portfolio,contributions,settledFunds,holdingStart,today}} />
        <OverviewTrend compact={mobile} history={history} />
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <section className="workspace-panel space-y-4"><div className="op-between"><h2>今日待办</h2><HoldingsDataDialog kind="positions" /></div>
          {mobile ? <PlanQuotaAlert warnings={overview.warnings} /> : <PlanAttention overview={overview} />}
          <QuotaNoticeDialog notice={notice} />
          {dca.planCount > 0 && <Link href="/dca?scope=today#dca-plans" className="block text-sm">今日待记账 · {dca.todayPeriods} 期 <OverviewMoney value={dca.todayPlanned} /> ↗<br />今日已记账 <OverviewMoney value={dca.todayRecorded} /></Link>}
          <OverviewAttention {...{portfolio,pendingChannels}} />
          {empty && <OverviewStart />}
          <Suspense><TemperatureLink /></Suspense>
        </section>
        <OverviewRhythm today={today} dca={dca} assessments={quotaAssessments} impacts={quotaImpacts} />
      </div>
    </div>
  </article>;
}
