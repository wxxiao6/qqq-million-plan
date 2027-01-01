"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CircleAlert, ShieldCheck, X } from "lucide-react";
import { FundMark } from "@/components/opaline/fund-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { calculateTrial, parseTrialCents, trialDayIssue, type TrialRule } from "@/lib/quota-trial";
import styles from "./quota-trial.module.css";

type Channel = {
  channel: string;
  label: string;
  rule: TrialRule;
  quote: ReactNode;
  fee: string;
  usage: ReactNode;
  evidence: ReactNode;
  action: ReactNode;
};

type Props = {
  code: string;
  name: string;
  currency: "CNY" | "USD";
  day: string;
  closed: boolean;
  channels: Channel[];
  facts: ReactNode;
  children: ReactNode;
  preferred: string;
};

export function QuotaTrial(props: Props) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(props.preferred);
  const line = props.channels.find(c => c.channel === selected) ?? props.channels[0];
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <button type="button" className="radar-open" onClick={event => {
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-channel]") : null;
        setSelected(target?.dataset.channel ?? props.preferred);
      }}>{props.children}</button>
    </DialogTrigger>
    {open && line && <TrialPanel {...props} line={line} select={setSelected} />}
  </Dialog>;
}

function TrialPanel({ code, name, currency, day, closed, channels, facts, line, select }: Props & {
  line: Channel; select: (key: string) => void;
}) {
  const rule = line.rule;
  const [dayIssue, setDayIssue] = useState(() => trialDayIssue(day, false, new Date()));
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const checkDay = () => setDayIssue(trialDayIssue(day, false, new Date()));
    const delay = Date.parse(day + "T15:00:00+08:00") - new Date().getTime();
    // Opening the drawer can itself straddle the cutoff.
    const timer = delay < 86400000 ? window.setTimeout(checkDay, Math.max(0, delay)) : undefined;
    window.addEventListener("focus", checkDay);
    document.addEventListener("visibilitychange", checkDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", checkDay);
      document.removeEventListener("visibilitychange", checkDay);
    };
  }, [day]);

  // On mobile the on-screen keyboard can shrink only the visual viewport.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function fitKeyboard() {
      if (!viewport || !panel.current) return;
      panel.current.style.setProperty("--visible-height", viewport.height + "px");
      panel.current.style.setProperty("--bottom-inset", Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px");
      if (document.activeElement instanceof HTMLInputElement && panel.current.contains(document.activeElement)) {
        document.activeElement.scrollIntoView({ block: "nearest" });
      }
    }
    fitKeyboard();
    viewport.addEventListener("resize", fitKeyboard);
    viewport.addEventListener("scroll", fitKeyboard);
    return () => {
      viewport.removeEventListener("resize", fitKeyboard);
      viewport.removeEventListener("scroll", fitKeyboard);
    };
  }, []);

  const terms = rule.kind === "reference" ? dayIssue ?? rule : rule;
  return <DialogContent ref={panel} className={styles.panel} showCloseButton={false}>
    <header className={styles.head}>
      <DialogTitle className="flex items-center gap-2">{closed ? "基金详情" : "额度详情与试算"}</DialogTitle>
      <DialogClose asChild>
        <Button type="button" variant="ghost" className="size-11 rounded-[8px]" aria-label="关闭详情"><X aria-hidden /></Button>
      </DialogClose>
    </header>
    <div className={styles.body}>
      <div className="op-line">
        <FundMark name={name} index={Number(code)} />
        <div><h3 className="font-semibold">{name}</h3>
        <DialogDescription className="mt-1 text-[13px]">
          {code} · {currency === "CNY" ? "人民币" : "美元"}场外
        </DialogDescription></div>
      </div>
      {facts}
      {!closed && <>
        <div className="op-segments radar-channels" role="group" aria-label="销售渠道">
          {channels.map(item => <button key={item.channel} type="button" aria-pressed={line === item}
            onClick={() => select(item.channel)}><strong>{item.label}</strong>{item.quote}</button>)}
        </div>
        <div className="op-between"><span>{line.label}购买手续费</span><b>{line.fee}</b></div>
        {line.usage}
      </>}
      {terms.kind === "reference" ?
        <CalculatorBody key={line.channel} day={day} currency={currency} rule={terms} /> :
        <section role="status" className={styles.unavailable}>
          <h3 className="flex items-center gap-2 text-base font-semibold"><CircleAlert size={18} aria-hidden />{terms.title}</h3>
          <p className="mt-2">查询日 {day}（北京时间）</p>
          <p>{terms.detail}</p>
        </section>}
      {!closed && <>
        <div className="radar-actions">{line.action}{line.evidence}</div>
        <p className={styles.privacy}><ShieldCheck size={16} aria-hidden />仅在本页计算，不保存、不下单、不修改定投。</p>
      </>}
    </div>
  </DialogContent>;
}

function AmountField({ label, symbol, value, onChange, allowZero = false }: {
  label: string; symbol: string; value: string; onChange: (value: string) => void; allowZero?: boolean;
}) {
  const id = useId();
  const [touched, setTouched] = useState(false);
  const cents = parseTrialCents(value);
  const error = !value.trim() ? (touched || value ? "请填写金额" : "") :
    cents == null ? "请填非负金额，整数最多 13 位，小数最多 2 位" :
    !allowZero && cents === 0 ? "拟投金额须大于 0" : "";
  return <div className="min-w-0">
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    <div className={styles.field}>
      <span aria-hidden>{symbol}</span>
      <Input type="text" inputMode="decimal" autoComplete="off" spellCheck={false} id={id}
        placeholder={allowZero ? "可填 0" : "大于 0"} value={value}
        aria-invalid={Boolean(error)} aria-describedby={error ? id + "-error" : undefined}
        onBlur={() => setTouched(true)} onChange={event => onChange(event.currentTarget.value)} />
    </div>
    {error && <p id={id + "-error"} role="alert" className="mt-1 text-xs text-gain">{error}</p>}
  </div>;
}

function CalculatorBody({ day, currency, rule }: Pick<Props, "day" | "currency"> & {
  rule: Extract<TrialRule, { kind: "reference" }>;
}) {
  const [used, setUsed] = useState("");
  const [proposed, setProposed] = useState("");
  const headline = useRef<HTMLHeadingElement>(null);
  const symbol = currency === "CNY" ? "¥" : "$";
  const money = (cents: number) => symbol + (cents / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  const { limitCents: limit } = rule;
  const usedCents = parseTrialCents(used);
  const proposedCents = parseTrialCents(proposed);
  const result = usedCents != null && proposedCents != null && proposedCents > 0
    ? calculateTrial(limit, usedCents, proposedCents) : null;
  const adjustment = result?.adjustment;
  return <>
    <section className={styles.rule}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span>适用日 {day} · 北京 15:00 前</span>
        <strong>公开上限 {money(limit)}</strong>
      </div>
      <p>{rule.scope}</p>
    </section>
    <div>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label="已占用金额" symbol={symbol} value={used} onChange={setUsed} allowZero />
        <AmountField label="本次拟投金额" symbol={symbol} value={proposed} onChange={setProposed} />
      </div>
      <p className={styles.hint}>只填同一适用日、同一额度下的申购和定投，含其他平台。同一笔只算一次。</p>
    </div>
    <section className={styles.result} data-over={Boolean(result?.over)}>
      <div role="status" aria-atomic="true">
        {result && usedCents != null ? <>
          <h3 ref={headline} tabIndex={-1}>{result.over ? `预计超限 ${money(result.over)}` :
            result.remaining ? `预计剩余 ${money(result.remaining)}` : "刚好达到限额"}</h3>
          <p>合计 {money(result.total)} · 上限 {money(limit)}</p>
          {usedCents >= limit && <p>{usedCents === limit ? "已占用金额已达上限。" : `此前已超限 ${money(usedCents - limit)}，请核对已占用金额。`}</p>}
        </> : <p>填好两笔金额后，即可查看试算结果。</p>}
      </div>
      {result && usedCents != null && <>
        <div className={styles.track} aria-hidden>
          {[Math.min(usedCents, limit), Math.min(limit, result.total) - Math.min(usedCents, limit), result.over].map((amount, i) =>
            <span key={i} style={{ width: `${amount * 100 / Math.max(limit, result.total)}%` }} />)}
        </div>
        <div className={styles.keys} aria-hidden><span>已占用</span><span>本次限额内</span>{result.over > 0 && <span>超出</span>}</div>
        {adjustment != null && <Button type="button" className="mt-4 min-h-11 w-full rounded-[8px] whitespace-normal"
          onClick={() => {
            setProposed(String(adjustment / 100));
            headline.current?.focus();
          }}>按剩余 {money(adjustment)} 重算</Button>}
      </>}
    </section>
    <p className="text-[13px] leading-relaxed text-muted-foreground">仅按公开申购上限估算，定投是否适用及实际能否买入以购买平台为准。</p>
  </>;
}
