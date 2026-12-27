# 百万纳指计划

一个用于查看纳指基金额度、记录持仓和管理定投的工具。

金额、份额、净值及汇总的计算口径见 [基金计算与小数规则](docs/calculation-precision.md)。

可运行 `pnpm ledger:audit --out-dir data/backups/precision-audit` 只读检查本地账本。检查报告保存在已忽略的目录，不会修改数据库，也不读取密码或会话信息。

## PC 与移动 Web

在仓库根目录运行 `pnpm dev`，同一个服务提供两端页面。PC 和平板使用 `/`、`/market`、`/quota` 等原路径。手机打开原链接时，服务端将页面临时重定向到 `/m`、`/m/market`、`/m/quota` 等对应地址，保留查询参数。桌面浏览器也能直接打开 `/m` 预览移动端。缩放窗口不会换端。

- `apps/pc/src` 和 `apps/mobile/src` 分别维护页面、导航与布局样式。两端沿用 `src/app/globals.css` 和 `src/app/theme.css` 的公共样式。共享组件中的 `pc:` 由页面所属项目决定。
- `src/app/(pc)` 和 `src/app/m` 负责挂载路由。新增页面需同时登记在 `src/lib/site-path.ts`。站内链接和查询表单使用 `src/components/site-navigation.tsx`，登录回跳参数使用原路径。
- `src/server/pages` 负责共享页面数据。两个项目使用同一套登录会话、Server Actions、API 和数据库。`/api/*`、`/records/export`、静态资源和写请求保持原地址。
- `src/proxy.ts` 优先排除已识别的平板，再读取 `Sec-CH-UA-Mobile` 和浏览器标识。设备信息不明确时使用 PC 端。浏览器的桌面模式可能影响识别。

分别运行 `pnpm --filter @qmp/pc typecheck` 和 `pnpm --filter @qmp/mobile typecheck` 检查两端。根目录的 `pnpm test`、`pnpm build` 和 `pnpm build:cloudflare` 都覆盖两个项目，一次构建并一起发布。

## 纳指雷达

- 查看人民币场外基金、场内 ETF、主动管理基金和美元计价 QDII 份额。
- 查看基金净值、日涨跌、申购状态、购买额度及手续费等信息，并按基金类型和销售渠道筛选。
- “标普 500”分类收录天弘 A 类 `007721`、C 类 `007722`，沿用每日额度采集与晚间净值同步。目录维护与发布见 [雷达基金目录](docs/radar-catalog.md)。
- 手动更新基金净值与额度，查看不同渠道的购买情况。

## 纳指策略实验室

从「行情 → 策略实验室」进入，电脑端为 `/market/research`，手机端为 `/m/market/research`。访客可读。现有研究覆盖创新高后的路径、减仓买回、建仓节奏和生活费提取。页面展示截至 2026-12-18 的纳斯达克 100 价格指数研究，不读取个人账本。切换条件只选择已计算的样本。

研究原文与结果保存在 `src/components/market/research` 的 `studies.ts`、`reports.tsx` 和 `evidence.ts`。新增研究时，在 `src/lib/research-paths.ts` 登记路径，补齐列表预览、正文和两端页面。有配套工作簿时，在 `article.tsx` 中按研究绑定下载。发布前核对样本区间、未结束的观察、比较基准和反例。可下载[新高与减仓交易明细](public/research/ndx-highs-2026-12-18.xlsx)和[生活费提取回测明细](public/research/ndx-withdrawals-2026-12-18.xlsx)，结果不随实时行情变化。

## 持仓管理

- 按基金和购买渠道记录、编辑持仓及在途申购。
- 查看持仓市值、买入成本、持有收益和单日收益。
- 按基金或销售渠道筛选持仓，查看组合汇总及各渠道明细。
- 黄金及上海金基金显示“黄金”标签，可通过“黄金基金”单独筛选；“其他基金”不再包含黄金和已单列的标普 500 基金。

## 纳指小助手

从右下角打开助手，可以问“哪些纳指基金代销日限额至少 500 元？”，再追问“那直销呢？”。也可以查询纳指 100 温度、纳斯达克综合指数收盘行情。回答附数据日期和对应页面入口。

`POST /api/assistant` 通过 Cloudflare Workers AI 的 `AI` 绑定调用 `@cf/zai-org/glm-4.7-flash`。模型只接收当前问题和上一次的结构化查询条件。服务端校验条件后复用页面数据生成回答，不查询个人持仓或定投记录。对话保留在当前页面内存中，请勿输入敏感信息。

- 在 Worker 上使用 `wrangler.jsonc` 中的 `AI` 和 `ASSISTANT_LIMIT` 绑定，无需配置模型密钥。每个 IP 每分钟限制 10 次。全站每日最多向模型发起 300 次请求，按 UTC 日期在已有的 `app_kv` 表计数，失败也计入。次数限制无法保证整个 Cloudflare 账户零费用。
- 本地运行 `pnpm dev` 后用 `localhost` 访问。要联调真实模型，在服务端进程中设置 `WORKERS_AI_DEV_ACCOUNT_ID` 和 `WORKERS_AI_DEV_TOKEN`，令牌只需有对应账户的 Workers AI 推理权限。联调会消耗真实额度。不要使用 `NEXT_PUBLIC_` 前缀。
- 未配置本地凭据、达到每日上限或模型不可用时，仍可选择常用问题进行基础查询。`fallback: true` 表示本次使用基础查询。额度来源页支持按渠道、类型、状态和关键词筛选，金额门槛仅在助手回答中生效。

## 定投管理

- 按基金和购买渠道创建定投计划，设置每期金额和执行频率。
- 查看计划状态、执行记录和定投日历，支持暂停、恢复及结束计划。
- 北京时间每日 00:00 检查到期期次。按申购归属日净值将原笔在途转入持仓，单列已核实实扣。详见[定投记账与在途申购](docs/dca-pending-rules.md)。

定投功能用于记账，不会在购买渠道发起交易；实际申购、扣款与成交情况以购买渠道为准。

## 添加为手机应用

打开移动端 HTTPS 页面（`/m`），点击右上角手机图标查看安装入口。iPhone / iPad 使用 Safari 的「分享 → 添加到主屏幕」；安卓使用 Chrome / Edge 的「安装应用」或「添加到主屏幕」。安装后以独立窗口启动，全站页面均可访问，首次可能需要重新登录。

查看金融数据和记账需要联网。离线时显示连接提示，不在 Service Worker 中缓存持仓、账号、API 或交易请求，也不离线提交记账。新版本准备好后会提示刷新，由用户保存表单后主动更新。

PWA Service Worker 仅在生产构建启用；本地验证可运行 `DISABLE_JOBS=1 pnpm build`，再 `pnpm start --port 3100`（localhost 支持 Service Worker）。离线资源变更时需同步更新 `public/sw.js` 中的缓存版本。
