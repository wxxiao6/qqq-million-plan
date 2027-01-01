# 百万纳指计划

查纳指基金的场外申购额度，跟踪指数行情，按购买平台记录持仓和定投。
**本工具只记账，不替你下单或扣款。** 实际申购、扣款和成交以购买平台为准。

[电脑与平板](https://qqq-million-plan.cc.cd/) ·
[手机](https://qqq-million-plan.cc.cd/m) ·
[本地启动](#本地启动) · [开发与检查](#开发与检查) · [数据更新与部署](#数据更新与部署)

## 从哪里开始

手机打开电脑端页面时会临时跳转到对应的 `/m` 路径，保留查询参数。
电脑可直接打开 `/m` 预览手机版。调整窗口大小不会切换版本。
访客可以看总览、行情、研究和公开额度，也能试算。查看或修改个人账目需要登录。

| 模块 | 电脑与平板 | 手机 | 可以做什么 |
| --- | --- | --- | --- |
| 总览 | `/` | `/m` | 看公开额度和指数走势。登录后看资产、收益、目标进度和最近记录 |
| 行情 | `/market` | `/m/market` | 看纳斯达克综合指数日 K 线、纳指 100 温度计和策略实验室 |
| 额度雷达 | `/quota` | `/m/quota` | 按名称或代码找基金，比较直销与代销，查看变动和预告，试算单只额度 |
| 我的投资 | `/holdings` | `/m/holdings` | 登录后管理持仓、定投和投资记录 |

### 查一只基金还能投多少

1. 打开「额度雷达」，选择人民币或美元场外份额。默认看纳指 100。
   例如，查天弘标普 500 的 A 类 `007721` 或 C 类 `007722`，先把基金类型切到「标普 500」。
   共用额度只计一次，直销和代销小计不能直接相加。
2. 点开基金，选择渠道。北京时间 **15:00 前**，渠道资格和当日有效上限均已核实时，访客也可试算。
   暂停申购、上限未披露、规则过期或共用上限不一致时无法试算。「开放申购」也可能有额度限制。
3. 填写「已占用金额」和「本次拟投金额」。同一适用日、同一额度下的跨平台申购和定投都要计入，每笔只算一次。
   结果显示预计剩余或超限金额。试算只在当前页面进行，不保存、不改计划。

15:00 起不再沿用当日上限试算。美股休市时，雷达显示休市提示，隐藏今日额度汇总、渠道限额和试算。
仍可查基金资料、净值、费用和已有历史依据。历史额度不能代表下一交易日额度。

### 登录后管理投资

访客进入「我的投资」会先跳到登录页。每个数据库只支持一个个人账号。
首次使用时，在 `/login` 或 `/m/login` 选择「首次使用？创建个人账号」。
已有未归属的持仓、定投和资产快照将归入该账号。请在开放访问前完成初始化。

- **收益与持仓**（`/holdings`、`/m/holdings`）按基金和平台核对成本、市值、收益与在途申购。黄金和上海金可按「黄金基金」筛选。
- **我的定投**（`/dca`、`/m/dca`）选择符合条件的人民币场外份额和渠道，设置金额与频率，查看日历，暂停、恢复或结束计划。
- **投资记录**（`/records`、`/m/records`）筛选在途和已入账记录，按平台回单核对实扣，导出筛选范围内的 CSV。

正常到期的定投先记为在途，匹配申购归属日（T 日）的净值后，在原笔记录上估算份额并转入持仓。
自动记账不证明平台已扣款。「已核实实扣」与在途、已入账可能重叠，不能相加。
详见[定投记账与在途申购](docs/dca-pending-rules.md)、[个人可投余量](docs/personal-quota.md)和[金额与份额精度](docs/calculation-precision.md)。

### 查行情与历史研究

- 「行情 → 纳指温度计」在 `/market/temperature`。各指标的更新日期可能不同，见[温度计口径](docs/ndx-temperature.md)。
- 「行情 → 策略实验室」在 `/market/research`。研究基于截至 2026-12-18 的纳斯达克 100 价格指数样本，覆盖创新高、减仓买回、建仓节奏和生活费提取。
  切换条件只选择预先计算的结果，不读取个人账本。可下载[新高与减仓交易明细](public/research/ndx-highs-2026-12-18.xlsx)和[生活费提取回测明细](public/research/ndx-withdrawals-2026-12-18.xlsx)。
- 电脑从侧边快捷入口、手机从「更多工具」打开「纳指小助手」，可询问公开额度、温度和收盘行情。
  金额门槛仅用于助手回答。对话保留在页面内存中，模型只接收本次问题和上一次的结构化查询条件，不查询个人账本。请勿输入敏感信息。

### 添加到手机主屏幕

在浏览器打开 HTTPS 手机页面，点右上角「更多工具」中的手机图标。
iPhone 和 iPad 用 Safari 的「分享 → 添加到主屏幕」，安卓用 Chrome 或 Edge 的「安装应用」或「添加到主屏幕」。
安装后可能需要重新登录。查看最新数据和记账需要联网。离线时只显示连接提示，不缓存账号、持仓或 API 响应，也不排队提交记账。
收到更新提示后，先保存表单再刷新。

## 本地启动

以下步骤使用 **Node.js 22.19.0** 和 [pnpm 10.14.0](package.json)。
检出仓库后在根目录执行，无需密钥、Cloudflare 账号或已有账本。

```sh
pnpm install --frozen-lockfile
DISABLE_JOBS=1 pnpm dev --hostname localhost
```

打开 [电脑端](http://localhost:3000/) 或 [手机端](http://localhost:3000/m)。
请使用 `localhost` 访问，直接用 IP 提交登录表单可能被来源校验拒绝。
[健康检查](http://localhost:3000/api/health) 应返回 `ok: true`、
`sqliteExists: true`，且 `quotaUniverseRows` 大于零。

- **首次启动**时，`better-sqlite3` 会创建 `data/ledger.sqlite`。
  应用按文件名顺序执行 [SQL 迁移](db/migrations/)，无需手动建表。
  已有库会补跑未执行的迁移。初始化依赖[基金目录](config/nasdaq-funds.json)及渠道核验文件，请保留完整的 `config/`。
- **新库**有基金目录和少量历史数据，没有个人账目，也不会自动获得当日核验额度。
  用 `P0_TEST_DB` 指定测试库会额外载入测试额度快照，日常开发请勿设置该变量或 `CLOUDFLARE_RUNTIME`。
- **`DISABLE_JOBS=1`** 关闭本地定投和净值调度。总览、行情和温度计仍可能请求外部数据，失败时会回退到历史数据，请核对页面日期。

## 开发与检查

[电脑端](apps/pc/src/)和[手机端](apps/mobile/src/)共用一个 Next.js 应用、会话、API 和[页面数据](src/server/pages/)。
两端一起构建和发布。在根目录运行以下检查。

```sh
pnpm lint
pnpm --filter @qmp/pc typecheck
pnpm --filter @qmp/mobile typecheck
pnpm test
DISABLE_JOBS=1 pnpm build
```

- **核对本地账本**时运行 `pnpm ledger:audit --out-dir data/backups/precision-audit`。
  默认只读检查 `data/ledger.sqlite`，不读取密码和会话，报告写入 Git 忽略的目录。
- **验证 PWA** 时，先构建，再运行
  `DISABLE_JOBS=1 pnpm start --hostname localhost --port 3100`，
  打开[本地移动页](http://localhost:3100/m)。Service Worker 只在生产构建注册。
  修改离线资源时同步更新 [public/sw.js](public/sw.js) 的缓存版本。
- **新增页面**需在 `src/app/(pc)` 和 `src/app/m` 挂载，并登记到 [site-path.ts](src/lib/site-path.ts)。
  [公共样式](src/app/globals.css)中的 `pc:` 取决于页面的 `data-site`，与窗口宽度无关。
  站内链接和查询表单使用 [site-navigation.tsx](src/components/site-navigation.tsx)，登录回跳使用电脑端路径。
  [设备识别](src/proxy.ts)不改写 `/api/*`、`/records/export`、静态资源和写请求。
- **维护研究**时在 [research-paths.ts](src/lib/research-paths.ts) 登记路径，在[研究组件](src/components/market/research/)同步列表、正文、样本依据和下载文件。
  发布前核对样本区间、未结束的观察、比较基准和反例。

## 数据更新与部署

以下为仓库中的[调度配置](src/lib/job-schedule.ts)，时间均为北京时间。实际执行情况需查看对应环境的日志和回执。

| 执行位置 | 职责 |
| --- | --- |
| 本地 Node.js | 默认启动时补查到期定投，之后每日 00:00 检查。18:00–23:00 按小时同步净值 |
| Worker | 每日 00:00 检查到期定投，07:00 巡检额度回执，18:00–23:00 每小时同步净值。周一 01:00 更新基金概况 |
| 外部采集端 | 独立调度、采集和核验额度，生成上报文件。Worker 的回执巡检不会触发采集或补传 |

雷达上的「更新净值与额度」会请求天天基金，更新净值与代销额度。直销额度依赖外部上报。
`pnpm quota:run` 记录并尝试上报采集状态，`pnpm quota:upload` 上传已有文件，两者都可能访问[默认线上接口](config/quota-ingestion.json)。
本地启动无需运行这两个脚本。维护细节见[雷达基金目录](docs/radar-catalog.md)、[额度上报](docs/quota-ingestion.md)和[定时任务](docs/scheduled-jobs.md)。

### 服务端配置

- 本地开发按需在 `.env.local` 设置 `WORKERS_AI_DEV_ACCOUNT_ID` 和 `WORKERS_AI_DEV_TOKEN`，仅授予推理权限。
  联调会消耗真实额度。不要使用 `NEXT_PUBLIC_` 前缀。未配置凭据、达到每日上限或模型不可用时，常用问题仍可用基础查询（`fallback: true`）。
- 生产助手通过 `AI` 绑定调用 `@cf/zai-org/glm-4.7-flash`，`ASSISTANT_LIMIT` 按 IP 每分钟限 10 次。
  全站按 UTC 日期在 `app_kv` 中记录推理次数，每日最多 300 次，失败也计数。限流不保证账户零费用。
- 云端分批任务使用 `JOBS_SELF` 和 `CLOUD_JOB_TOKEN`，基金概况需要 `BIYING_LICENCE`。
  额度上报使用独立的 `QUOTA_INGEST_TOKEN`。生产密钥单独配置。不要提交密钥、`.env.local`、账本或备份。

### 生产发布边界

`pnpm build:cloudflare` 通过 OpenNext 构建 Cloudflare Worker，不会发布或迁移数据库。
[worker.mjs](worker.mjs) 处理请求和定时事件。
[wrangler.jsonc](wrangler.jsonc) 定义路由、绑定和 UTC 触发时间。
云端设置 `CLOUDFLARE_RUNTIME=1`，通过 `DB` 绑定访问 D1。

发布前核对目标环境和绑定，备份 D1，对照 `schema_migrations` 与迁移文件，按版本兼容要求单独安排数据库升级和代码发布。
本地 SQLite 初始化不会同步到 D1。可按[桌面预发布验收](docs/desktop-release-check.md)在隔离数据上检查升级流程。
