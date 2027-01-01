import Link from "@/components/site-navigation";
import { ArrowUpRight, ChartNoAxesCombined, Waves, TrendingDown, Activity } from "lucide-react";
import { TemperatureMethodLink } from "@/components/market/temperature-method-link";
import { formatIndex } from "@/lib/nasdaq-composite";
import { heatLabel, heatText } from "@/lib/ndx-temperature";
import { sources, type Temperature } from "@/server/market/temperature";

export const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
export const rank = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const fearLabel = (n: number) => (n < 25 ? "极度恐惧" : n < 45 ? "恐惧" : n < 56 ? "中性" : n < 76 ? "贪婪" : "极度贪婪");

export function Dial({ data, preview }: { data: Temperature; preview?: boolean }) {
  const value = data.last.heat;
  const colors = ["#7cd1e1", "#97b5ef", "#b6aae8", "#ffbc87", "#f67e9f"];
  const xy = (deg: number, r: number) => [
    160 - Math.cos((deg * Math.PI) / 180) * r,
    140 - Math.sin((deg * Math.PI) / 180) * r,
  ];
  const angle = (value ?? 0) * 1.8;
  return (
    <section className="heat-dial" aria-label="纳指 100 市场温度">
      <header>
        <h2>纳指温度计</h2>
        {preview ? <Link className="op-round" href="/market/temperature" aria-label="查看纳指温度计"><ArrowUpRight size={16} /></Link> : <TemperatureMethodLink />}
      </header>
      <div className="dial-face">
        <svg viewBox="0 0 320 168" aria-hidden="true">
          <defs>
            <linearGradient id="heat-spectrum">
              {colors.map((color, i) => <stop key={color} offset={i / 4} stopColor={color} />)}
            </linearGradient>
          </defs>
          <path stroke="url(#heat-spectrum)" strokeWidth="25" strokeLinecap="round" fill="none" d="M42 140 A118 118 0 0 1 278 140" />
          {value != null && <path d={`M${xy(angle, 101).join(" ")} L${xy(angle, 136).join(" ")}`}
            stroke="#16151a" strokeWidth="4" strokeLinecap="round" />}
          <text x="43" y="166">
            极冷
          </text>
          <text x="277" y="166">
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
      <p>纳指 100 · 美东 {data.last.date}
        {preview && (data.lagging || data.stale || data.failed.length > 0) && <><br />部分指标更新滞后，请核对数据日期。</>}
      </p>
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

export function Metrics({ data: d, showRecentReturns = false }: { data: Temperature; showRecentReturns?: boolean }) {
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
    showRecentReturns ? {
      title: "近 21 个交易日涨跌幅",
      icon: ChartNoAxesCombined,
      value: pct(d.month),
      line: `近 5 个交易日 ${pct(d.week)}`,
      color: "#cc7841",
      values: d.history.slice(-22).map((point) => point.close),
    } : {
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

export function Indicators({ data: d }: { data: Temperature }) {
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
      <table className="stacked-list">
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
              <td data-label="观测值">{value}</td>
              <td data-label="历史分位">{p}</td>
              <td data-label="数据日期">{date}</td>
              <td data-label="计算口径">{method}</td>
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
