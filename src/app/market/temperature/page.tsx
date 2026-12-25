import type { Metadata } from "next";
import { ArrowUpRight, ChartNoAxesCombined, ChevronDown, CircleHelp, Waves, TrendingDown, Activity } from "lucide-react";
import { MarketTabs } from "@/components/market/market-tabs";
import { TemperatureMethodLink } from "@/components/market/temperature-method-link";
import { TemperatureChart } from "@/components/market/temperature-chart";
import { PageHeader } from "@/components/region";
import { formatBeijingDateTime } from "@/lib/format";
import { formatIndex } from "@/lib/nasdaq-composite";
import { heatLabel, heatText } from "@/lib/ndx-temperature";
import { loadTemperature, sources, type Temperature } from "@/server/market/temperature";
import "./temperature.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "纳指温度计 · 纳斯达克 100 指数" };
const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
const rank = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const fearLabel = (n: number) => (n < 25 ? "极度恐惧" : n < 45 ? "恐惧" : n < 56 ? "中性" : n < 76 ? "贪婪" : "极度贪婪");

function Dial({ data }: { data: Temperature }) {
  const value = data.last.heat;
  const colors = ["#69b9f2", "#5fdac2", "#e0da86", "#ffac6e", "#fc7982"];
  const xy = (deg: number, r: number) => [
    160 - Math.cos((deg * Math.PI) / 180) * r,
    140 - Math.sin((deg * Math.PI) / 180) * r,
  ];
  const [x, y] = xy((value ?? 0) * 1.8, 118);
  return (
    <section className="heat-dial" aria-label="纳指 100 市场温度">
      <header>
        <h2>市场温度</h2>
        <TemperatureMethodLink />
      </header>
      <div className="dial-face">
        <svg viewBox="0 0 320 168" aria-hidden="true">
          {colors.map((color, i) => (
            <path
              key={color}
              stroke={color}
              strokeWidth="12"
              strokeLinecap="round"
              fill="none"
              d={`M${xy(i * 36 + 4, 118).join(" ")} A118 118 0 0 1 ${xy(i * 36 + 32, 118).join(" ")}`}
            />
          ))}
          {Array.from({ length: 41 }, (_, i) => (
            <path
              key={i}
              d={`M${xy(i * 4.5, 101).join(" ")} L${xy(i * 4.5, i % 4 === 0 ? 92 : 97).join(" ")}`}
              stroke="white"
              opacity={i % 4 === 0 ? 0.65 : 0.3}
            />
          ))}
          {value != null && (
            <>
              <circle cx={x} cy={y} r="12" fill="#0c3444" />
              <circle
                cx={x}
                cy={y}
                r="8"
                stroke="white"
                strokeWidth="3"
                fill={colors[Math.min(4, Math.floor(value / 20))]}
              />
            </>
          )}
          <text x="43" y="160">
            极冷
          </text>
          <text x="277" y="160">
            极热
          </text>
        </svg>
        <div>
          <strong>{heatText(value)}</strong>
          <span>{heatLabel(value)}</span>
        </div>
      </div>
      <dl>
        {[1, 5, 21].map((n) => (
          <div key={n}>
            <dt>{n === 1 ? "上个交易日" : `${n} 个交易日前`}</dt>
            <dd>{heatText(data.history.at(-1 - n)?.heat ?? null)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Spark({ values, color }: { values: (number | null)[]; color: string }) {
  const known = values.filter((n): n is number => n != null);
  if (known.length < 2) return null;
  const min = Math.min(...known),
    span = Math.max(...known) - min || 1;
  const path = values
    .map((v, i) =>
      v == null
        ? ""
        : `${values[i - 1] == null ? "M" : "L"}${((i * 110) / (values.length - 1)).toFixed(1)},${(
            41 -
            ((v - min) / span) * 36
          ).toFixed(1)}`
    )
    .join("");
  return (
    <svg viewBox="0 0 112 46" className="heat-spark" aria-hidden="true">
      <path d={path} stroke={color} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Metrics({ data: d }: { data: Temperature }) {
  const metrics = [
    {
      title: "滚动市盈率",
      icon: ChartNoAxesCombined,
      value: `${d.trailing.value.toFixed(2)} 倍`,
      line: `分位 ${rank(d.peRank)} · 样本始于 ${d.peStart.slice(0, 7)}`,
      color: "#3372b9",
      values: d.peSpark,
    },
    {
      title: "隐含波动率 VXN",
      icon: Waves,
      value: d.vxn?.toFixed(2) ?? "—",
      line: d.fear ? `美股恐惧贪婪 ${d.fear.value} · ${fearLabel(d.fear.value)}` : "美股情绪数据待核实",
      color: "#8161b1",
      values: d.sparks.vxn,
    },
    {
      title: "相对强弱 RSI (14)",
      icon: Activity,
      value: d.rsi.toFixed(2),
      line: `距 200 日均线 ${pct(d.ma[2].bias)}`,
      color: "#008775",
      values: d.sparks.rsi,
    },
    {
      title: "距历史收盘高点",
      icon: TrendingDown,
      value: pct(d.drawdown),
      line: `近一年最大回撤 ${pct(d.maxLoss)}`,
      color: "#cc7841",
      values: d.sparks.drawdown,
    },
  ];
  return (
    <div className="heat-metrics">
      {metrics.map(({ title, icon: Icon, value, line, color, values }) => (
        <article key={title} className="workspace-panel">
          <h3>
            <Icon size={16} color={color} />
            {title}
          </h3>
          <div className="flex items-center justify-between gap-2">
            <strong>{value}</strong>
            <Spark values={values} color={color} />
          </div>
          <p>{line}</p>
        </article>
      ))}
    </div>
  );
}

function Indicators({ data: d }: { data: Temperature }) {
  const day = d.last.date;
  const rows: [string, string, string, string, string, string][] = [
    [
      "滚动市盈率 PE (TTM)",
      `${d.trailing.value.toFixed(2)} 倍`,
      rank(d.peRank),
      d.trailing.date,
      `成分股市值加权，覆盖 ${d.coverage.toFixed(1)}% 权重。分位样本自 ${d.peStart} 起，共 ${d.peCount} 次观测。`,
      "pe",
    ],
    [
      "预期市盈率",
      `${d.forward.value.toFixed(2)} 倍`,
      "—",
      d.forward.date,
      "按公开 ETF 持仓权重和未来两个财年的一致预期，估算未来 12 个月盈利。",
      "pe",
    ],
    [
      "美股恐惧贪婪指数",
      d.fear ? `${d.fear.value} · ${fearLabel(d.fear.value)}` : "—",
      "—",
      d.fear?.date ?? "—",
      "全美股情绪参考，范围 0–100，越高越偏向贪婪。",
      "fear",
    ],
    [
      "纳指 100 波动率 VXN",
      d.vxn?.toFixed(2) ?? "—",
      rank(d.ranks.vxn),
      day,
      "期权隐含的未来 30 天年化波动率。温度使用反向分位。",
      "vxn",
    ],
    [
      "相对强弱 RSI (14)",
      d.rsi.toFixed(2),
      rank(d.ranks.rsi),
      day,
      "用 14 个交易日的 Wilder 平滑平均涨跌幅计算，范围 0–100。",
      "ndx",
    ],
    ...d.ma.map(({ n, level, bias }): [string, string, string, string, string, string] => [
      `${n} 日均线 MA${n}`,
      formatIndex(level),
      n === 200 ? rank(d.ranks.bias) : "—",
      day,
      `收盘价相对均线偏离 ${pct(bias)}。${n === 200 ? "分位按偏离度计算。" : ""}`,
      "ndx",
    ]),
    [
      "距历史收盘高点",
      pct(d.drawdown),
      "—",
      day,
      `相对 1985 年 10 月以来的最高收盘点位 ${formatIndex(d.high)} 计算。`,
      "ndx",
    ],
    ["近一年最大回撤", pct(d.maxLoss), "—", day, "近一个自然年内，从期间高点至其后低点的最大跌幅。", "ndx"],
    [
      "近期涨跌幅",
      pct(d.day),
      "—",
      day,
      `单日涨跌幅。近 5 个交易日 ${pct(d.week)}，近 21 个交易日 ${pct(d.month)}。`,
      "ndx",
    ],
  ];
  return (
    <section className="workspace-panel heat-details">
      <header>
        <h2>指标明细</h2>
        <span>各项按来源日期展示 · — 表示缺少数据或不计算分位</span>
      </header>
      <table>
        <thead>
          <tr>
            {["指标", "观测值", "历史分位", "数据日期", "计算口径", "来源"].map((t) => (
              <th key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, value, p, date, method, source]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{value}</td>
              <td>{p}</td>
              <td>{date}</td>
              <td>{method}</td>
              <td>
                <a
                  href={sources[source as keyof typeof sources]}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`查看${label}来源`}
                >
                  查看
                  <ArrowUpRight size={13} />
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        指数、波动率和估值数据来自{" "}
        <a href="https://historyofmarket.com/" target="_blank" rel="noreferrer">
          History of Market (historyofmarket.com)
        </a>
        ，按{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>{" "}
        整理并计算指标。美股情绪来自{" "}
        <a href={sources.fear} target="_blank" rel="noreferrer">
          Fear &amp; Greed Meter
        </a>
        。
      </footer>
    </section>
  );
}

export default async function TemperaturePage() {
  const d = await loadTemperature().catch(() => null);
  return (
    <article className="temperature-page">
      <PageHeader
        title="纳指温度计"
        aside={<MarketTabs temperature />}
        meta={
          d && (
            <span className="inline-flex flex-wrap items-center gap-3">
              <b>纳斯达克 100 · NDX</b>
              <strong>{formatIndex(d.last.close)}</strong>
              <span className={d.day >= 0 ? "text-gain" : "text-loss"}>{pct(d.day)}</span>
              <span>{d.last.date} 美东收盘</span>
              <span>北京时间 {formatBeijingDateTime(d.checked)} 核对</span>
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
          <div className="heat-overview">
            <Dial data={d} />
            <Metrics data={d} />
          </div>
          <TemperatureChart history={d.history} />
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
          <Indicators data={d} />
        </>
      )}
    </article>
  );
}
