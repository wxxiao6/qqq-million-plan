"use client";

import { Suspense, useContext, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { pagePath } from "@/lib/site-path";
import { loginHref } from "@/lib/auth-navigation";
import { researchHome } from "@/lib/research-paths";
import Link, { PageForm, SiteContext } from "@/components/site-navigation";
import { AccountMenu } from "@/components/account-menu";
import { AmountVisibilityButton, NavigationLabel } from "@/components/nav-controls";
import { MarketAssistant } from "@/components/market-assistant";
import { InstallAppButton } from "@/components/pwa";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "./icon";

const investment = [
  ["/holdings", "收益与持仓", "split"],
  ["/dca", "我的定投", "calendar"],
  ["/records", "投资记录", "book"],
] as const;
const main = [
  ["/", "总览", "dash"], ["/market", "行情", "market"],
  ["/quota", "额度雷达", "quota"], ["/holdings", "我的投资", "invest"],
] as const;

function ModuleMap({ signedIn, close }: { signedIn: boolean; close: () => void }) {
  const rows = [
    signedIn ? [["/", "目标与资产", "市值、本金、收益与目标进度"],
      ["/#distribution", "分布与概览", "持仓与定投分布"], ["/#recent", "快捷入口", "最近投资记录"]] :
      [["/", "访客总览", "公开额度与指数走势"], [loginHref("/"), "登录查看个人投资", "持仓、目标与定投"]],
    [["/market", "指数行情", "日 K 线与收盘走势"], ["/market/temperature", "纳指温度计", "市场温度与指标日期"],
      [researchHome, "策略实验室", "历史研究与策略对比"]],
    [["/quota", "查额度", "搜索基金、切换币种与类型"], ["/quota#quota-results", "比较额度", "查看渠道与单只试算"],
      ["/quota#movements", "变动与预告", "查看待生效公告"]],
    [["/holdings", "收益与持仓", "查看市值、收益和净值日"], ["/dca", "我的定投", "管理计划、金额和频率"],
      ["/records", "投资记录", "全部记录、在途、已入账"]],
  ];
  return <div className="op-map-body">
    {main.map(([href, title, icon], i) => <section key={href}>
      <Link onClick={close} className="op-brand" href={href}>
        <span><Icon name={icon} /></span>{title}
        <small>{["登录后看全貌", "免登录可用", "免登录可用", "登录后查看"][i]}</small>
      </Link>
      {rows[i].map(([link, label, description]) => <Link onClick={close} key={link} href={link}>
        {label}<small>{description}</small><Icon name="chev" />
      </Link>)}
    </section>)}
    <div className="op-plastic">
      <div><b>从查额度到核对入账</b><p>查询额度与试算 → 登录后记录定投 → 核对投资记录 → 查看持仓收益</p></div>
      <Link href="/quota" onClick={close} className="op-pill op-dark">打开额度雷达<Icon name="arrow" /></Link>
    </div>
  </div>;
}

function GuestLink({ path }: { path: string }) {
  const query = useSearchParams().toString();
  return <Link className="op-avatar" title="访客登录" aria-label="登录"
    href={loginHref(query ? path + "?" + query : path)}>访</Link>;
}

export function AppNav({ user }: { user: { email: string } | null }) {
  const mobile = useContext(SiteContext) === "mobile";
  const path = pagePath(usePathname());
  const router = useRouter();
  const [panel, setPanel] = useState<"map" | "search" | null>(null);
  const selected = investment.find(([href]) => path === href || path.startsWith(href + "/"));
  const current = selected ? "/holdings" : path.startsWith("/market/") ? "/market" : path;
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" ||
        document.querySelector('[role=dialog],[role=alertdialog],[role=listbox]') ||
        (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable=true]"))) return;
      event.preventDefault();
      setPanel("search");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return <>
    <header className="op-header">
      <Link href="/" className="op-brand"><span className="pearlLogo" />百万纳指计划</Link>
      <nav aria-label="投资导航" className="op-nav">
        {main.map(([href, label, icon]) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>
          <Icon name={icon} /><NavigationLabel label={label} />
        </Link>)}
      </nav>
      <button type="button" className="op-search op-pill" aria-label="搜索基金" onClick={() => setPanel("search")}>
        <Icon name="search" /><span>搜索基金</span><small>⌘ K</small>
      </button>
      {user && !mobile && <AmountVisibilityButton />}
      {!mobile && <Link href="/quota#movements" className="op-round" onClick={() => {
        const panel = document.querySelector<HTMLDetailsElement>("#movements .radar-movements");
        if (panel) panel.open = true;
      }} title="额度变动" aria-label="额度变动"><Icon name="bell" /></Link>}
      {user ? <AccountMenu email={user.email} /> : path !== "/login" &&
        <Suspense fallback={<Link className="op-avatar" href={loginHref(path)}>访</Link>}><GuestLink path={path} /></Suspense>}
      {mobile && <button className="op-round" aria-label="更多工具" onClick={() => setPanel("map")}><Icon name="more" /></button>}
    </header>
    {!mobile && <aside className="op-rail" aria-label="快捷入口">
      <button className="op-round" title="返回上一页" aria-label="返回上一页" onClick={() => router.back()}><Icon name="back" /></button>
      <button className="op-round op-dark" title="模块地图" aria-label="模块地图" onClick={() => setPanel("map")}><Icon name="map" /></button>
      {investment.map(([href, title, icon]) => <Link key={href} className="op-round" title={title} aria-label={title} href={href}><Icon name={icon} /></Link>)}
      <MarketAssistant />
    </aside>}
    <Dialog open={!!panel} onOpenChange={open => { if (!open) setPanel(null); }}>
      <DialogContent className={panel === "map" ? "op-map" : ""}>
        <DialogTitle>{panel === "map" ? "模块地图" : "查找基金"}</DialogTitle>
        {panel === "map" ? <>
          <DialogDescription>查看公开行情和额度，登录后管理投资。</DialogDescription>
          <ModuleMap signedIn={!!user} close={() => setPanel(null)} />
          {mobile && <div className="op-map-tools">
            {user && <AmountVisibilityButton />}<MarketAssistant /><InstallAppButton />
          </div>}
        </> : <>
          <DialogDescription>按名称、基金公司或代码查询全部类型的场外基金。</DialogDescription>
          <PageForm action="/quota" className="flex gap-2" onSubmit={() => setPanel(null)}>
            <input type="hidden" name="type" value="all" />
            <input name="q" type="search" autoComplete="off" maxLength={100} aria-label="基金名称、公司或代码" placeholder="基金名称、公司或代码" className="min-w-0 flex-1 rounded-full bg-muted px-4" />
            <button className="op-pill op-dark" type="submit">查询</button>
          </PageForm>
        </>}
      </DialogContent>
    </Dialog>
    {selected && <section className="op-invest">
      <div className="op-title"><div><h1>我的投资</h1><p>持仓、定投和每一笔投资记录</p></div>
        {path !== "/dca" && <Link className="op-pill op-dark" href="/dca?add=1"><Icon name="plus" />新增定投</Link>}
      </div>
      <nav className="op-tabs" aria-label="我的投资">
        {investment.map(([href, title]) => <Link href={href} key={href} aria-current={selected[0] === href ? "page" : undefined}>{title}</Link>)}
      </nav>
    </section>}
  </>;
}
