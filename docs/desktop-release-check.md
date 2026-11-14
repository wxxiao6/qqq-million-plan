# 桌面预发布验收

这套工具使用合成数据，在本地 Wrangler D1 和实际 OpenNext Worker 中验证指定的产品提交。发布和生产数据库核对在独立流程中处理。

## 本地命令

用独立 Git worktree 固定待验收提交，准备 Node 24 及锁定的依赖。OpenNext 需要 worktree 内的真实 `node_modules` 目录。macOS 可以用 `cp -cR` 克隆同锁文件的依赖目录。验收脚本要求显式给出当前提交，拒绝产品代码有未提交改动的工作树。

```bash
./scripts/check-desktop-release.sh prepare "$(git rev-parse HEAD)"
# 从上一步输出复制临时目录路径
fixture=/tmp/qdii-t17.XXXXXX
QDII_T17_FIXTURE="$fixture" node node_modules/vitest/vitest.mjs run src/test/release-d1-journey.test.ts
./scripts/check-desktop-release.sh build "$fixture"
./scripts/check-desktop-release.sh serve "$fixture" 4437
# 在另一个终端运行
./scripts/check-desktop-release.sh smoke "$fixture" 4437
```

可用 `QDII_NODE` 指定 Node 的绝对路径。默认基线是迁移到 048 的提交 `051ec108dd75d2747a4a44504098f8fdd7465f99`。`prepare` 归档该提交的迁移并种入旧记录，再应用待验收提交的迁移。预期逐行一致，合计 120 份、已确认成本 ¥120、待确认 ¥20。记录迁移名和顺序，049 留空。实际迁移状态见 `applied-migrations.json`，数据对比见 `legacy-rows.json` 与 `final-rows.json`。

自动验收与浏览器使用同一升级快照的独立副本。单个副本只运行一次验收，复跑重新执行 `prepare`。临时配置使用假 D1 ID、`--local` 和 loopback，关闭定时调度并省略线上路由和服务绑定。试验回退时，另复制升级库，用基线应用只读核对旧字段可读取。完整上线前需另行核对环境的已用迁移编号。

## 桌面操作

本地打开 `http://localhost:4437`。账号是 `t17-fixture`，使用验收脚本中的合成测试口令。页面用的测试代码和日期在 `browser-inputs.json`。资金、持仓和流水均为合成测试数据。

| 操作 | 核对项 |
| --- | --- |
| 访客访问雷达、总览、定投、持仓、投资记录和导出 | 雷达可读，私有页跳转登录并保留站内目标，导出和内部记账入口受保护。 |
| 额度雷达打开 990200 的代销规则，从该基金进入新增定投 | 带入基金、渠道和平台。仍须由用户确认保存，失效规则显示不可核实。 |
| 自动记账后，在投资记录对账 | `smoke` 对同一业务日触发两次真实 Worker 的自动记账。990201 京东、支付宝各一笔。导入 `receipt-alipay.csv` 和 `receipt-jd.csv`，同号凭据分别匹配。 |
| 批量建立既有定投 | 依次导入 `bulk-15.csv` 和 `bulk-65.csv`，分别增加 15 项与 65 项。按「验收批量」筛选，第一批京东 5 项、支付宝 10 项，之后两平台各 40 项。 |
| 我的定投调整 | 预览未来日期调整，日历按各期次的参数显示。取消和重试保持历史流水。固定日期的 ¥100、¥100、¥10、¥10 由 D1 探针逐期比对。 |
| 具名平台与持仓校准 | 在两家银行添加同一基金，各自可查。校准基准日前的流水仍在账本，估值覆盖已校准部分。D1 探针对照旧记录和两家银行的份额。 |
| 收益和目标 | 总览与持仓按同口径显示收益。校准与本金更新后核对收益曲线。切换金额隐藏时同步检查图表和目标。 |
| 1280、1440、1920 桌面视口 | 检查导航、弹窗首个焦点与 Esc、键盘可达、表格滚动、返回与刷新。记录每个视口的具体结果。 |

把通过情况、最终 SHA、版本、截图或日志位置，以及未覆盖的检查记录到发布验收证据。日志、测试 Cookie 和 D1 文件留在隔离临时目录。
