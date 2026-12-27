import { describe, expect, it } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { DCA_BULK_CHUNK, DCA_BULK_TEMPLATE, readDcaBulkSource } from "@/lib/dca-bulk";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import { localFundDatabase } from "../funds/database";
import { commitDcaBulk, previewDcaBulk } from "./bulk";

const ledger = isolatedLedger();
const today = "2026-11-09";
const future = "2026-11-10";
const minimal = "购买平台,基金代码,每期金额,频率,起始日期,补录方式";
function symbols(count: number): string[] {
  return (ledger.db.prepare(`SELECT code FROM nasdaq_funds WHERE currency='CNY' AND market_type='otc' ORDER BY code LIMIT ?`).all(count) as { code: string }[])
    .map(({ code }) => code);
}
function plans() {
  return ledger.db.prepare("SELECT id,symbol,account,amount FROM dca_plans ORDER BY account,symbol").all();
}

describe("批量建立既有定投", () => {
  it("首期 T 早于申请日，批量预览和直接提交均拒绝", async () => {
    const [code] = symbols(1);
    const source = { text: [minimal + ",首期申请时间,平台申购归属日",
      `京东,${code},100,每日,${today},补录已有,${today} 14:59,2026-11-06`].join("\n"), defaultAccount: "" };
    const db = localFundDatabase(ledger.db);
    expect((await previewDcaBulk(db, source, today)).rows).toMatchObject([{ state: "invalid" }]);
    expect(await commitDcaBulk(db, source, [{ line: 2 }], today, today)).toMatchObject([{ state: "failed" }]);
    expect(plans()).toEqual([]);
  });
  it("批量补录与单笔创建按相同的首期证据和 15:00 分界处理", async () => {
    const [code] = symbols(1);
    const source = { text: [minimal + ",首期申请时间,平台申购归属日",
      `京东,${code},100,每日,${today},补录已有,${today} 15:00,`,
      `支付宝,${code},100,每日,${today},补录已有,${today} 15:00,${today}`,
    ].join("\n"), defaultAccount: "" };
    const db = localFundDatabase(ledger.db);
    const { rows } = await previewDcaBulk(db, source, today);
    expect(rows).toMatchObject([{ firstDate: future }, { firstDate: today }]);
    const selections = rows.map(({ line, receipt }) => ({ line, confirmedBackfill: receipt }));
    expect(await commitDcaBulk(db, source, selections, today, today)).toMatchObject([{ state: "created" }, { state: "created" }]);
    expect(ledger.db.prepare("SELECT account,t_date,t_date_source FROM positions").all())
      .toEqual([{ account: "alipay", t_date: today, t_date_source: "platform" }]);
    expect(ledger.db.prepare("SELECT account,first_t_source FROM dca_plans ORDER BY account").all())
      .toEqual([{ account: "alipay", first_t_source: "platform" }, { account: "jd", first_t_source: "inferred" }]);
  });
  it("预览与提交 5 项京东和 10 项支付宝计划，相同代码允许跨平台，重复和错误日期零写入", async () => {
    const funds = symbols(10);
    const jd = funds.slice(0, 5).map((code) => `京东,${code},20,每日,${future},`);
    const alipay = funds.map((code) => `支付宝,${code},10,每日,${future},`);
    const source = { text: [minimal, ...jd, ...alipay, jd[0], `招行,${funds[0]},10,每日,2026-02-30,`].join("\n"), defaultAccount: "" };
    const db = localFundDatabase(ledger.db);
    const { rows } = await previewDcaBulk(db, source, today);
    expect(rows.map((row) => row.state)).toEqual([...Array(15).fill("ready"), "skipped", "invalid"]);
    expect(rows[0]).toMatchObject({ account: "jd", firstDate: future, nextDate: future, receipt: { count: 0, total: 0, through: today } });
    expect(plans()).toEqual([]);
    const lines = rows.map(({ line }) => ({ line }));
    const outcomes = [];
    for (let index = 0; index < lines.length; index += DCA_BULK_CHUNK) {
      outcomes.push(...await commitDcaBulk(db, source, lines.slice(index, index + DCA_BULK_CHUNK), today, today));
    }
    expect(outcomes.map(({ state }) => state)).toEqual([...Array(15).fill("created"), "skipped", "failed"]);
    expect(plans()).toHaveLength(15);
    expect(ledger.db.prepare("SELECT account,COUNT(*) AS count FROM dca_plans GROUP BY account ORDER BY account").all()).toEqual([
      { account: "alipay", count: 10 }, { account: "jd", count: 5 },
    ]);
    expect(ledger.db.prepare("SELECT COUNT(*) AS count FROM positions").get()).toEqual({ count: 0 });
    expect(await commitDcaBulk(db, source, [{ line: 2 }], today, today)).toMatchObject([{ state: "skipped" }]);
    expect(plans()).toHaveLength(15);
  });

  it("历史补录必须匹配确认笔数、金额和日期；同一天重试不再生成记录", async () => {
    const [code] = symbols(1);
    const nav = ledger.db.prepare("INSERT OR REPLACE INTO nav_snapshots(symbol,as_of,nav,source) VALUES (?,?,1,'real')");
    for (const date of ["2026-11-03", "2026-11-04", "2026-11-05"]) nav.run(code, date);
    const source = { text: [DCA_BULK_TEMPLATE, `,${code},100,每日,,2026-11-05,补录已有,15:00 后,固定金额,1,"注释, 有逗号"`].join("\r\n"), defaultAccount: "jd" };
    const db = localFundDatabase(ledger.db);
    const { rows } = await previewDcaBulk(db, source, today);
    expect(rows).toMatchObject([{ requiresConfirmation: true, historicalCount: 2, receipt: { count: 3, total: 300, through: today } }]);
    const [row] = rows;
    expect(await commitDcaBulk(db, source, [{ line: row.line }], today, today)).toMatchObject([{ state: "failed" }]);
    expect(await commitDcaBulk(db, source, [{ line: row.line, confirmedBackfill: { ...row.receipt!, total: 200 } }], today, today)).toMatchObject([{ state: "failed" }]);
    await expect(commitDcaBulk(db, source, [{ line: row.line, confirmedBackfill: row.receipt }], today, future)).rejects.toThrow("重新预览");
    expect(plans()).toEqual([]);
    const selection = [{ line: row.line, confirmedBackfill: row.receipt }];
    expect(await commitDcaBulk(db, source, selection, today, today)).toEqual([{ line: row.line, state: "created" }]);
    expect(await commitDcaBulk(db, source, selection, today, today)).toMatchObject([{ state: "skipped" }]);
    expect(ledger.db.prepare("SELECT note FROM dca_plans").get()).toEqual({ note: "注释, 有逗号" });
    const history = ledger.db.prepare("SELECT execution_on,cash_debited,fee_amount,cutoff_period FROM positions ORDER BY execution_on").all();
    expect(history).toEqual(["2026-11-05", "2026-11-06", today].map((date) =>
      ({ execution_on: date, cash_debited: 100, fee_amount: 1, cutoff_period: "after_15" })));
  });

  it("某行写入失败后其他行仍可保存，重试仅补失败行", async () => {
    const [first, second] = symbols(2);
    const source = { text: [minimal, `京东,${first},10,每日,${future},`, `京东,${second},20,每日,${future},`].join("\n"), defaultAccount: "" };
    const original = localFundDatabase(ledger.db);
    let failedOnce = false;
    const db: ReconcileD1 = { ...original, batch: async (statements) => {
      const writes = statements as unknown as { sql: string; values: unknown[] }[];
      if (!failedOnce && writes.some(({ sql, values }) => sql.includes("__dca_create_guard__") && values[0] === first)) {
        failedOnce = true;
        throw new Error("fixture write failure");
      }
      return original.batch(statements);
    } };
    const review = await previewDcaBulk(db, source, today);
    expect(await commitDcaBulk(db, source, review.rows.map(({ line }) => ({ line })), today, today))
      .toMatchObject([{ state: "failed" }, { state: "created" }]);
    expect(plans()).toMatchObject([{ symbol: second }]);
    expect(await commitDcaBulk(db, source, [{ line: 2 }], today, today)).toEqual([{ line: 2, state: "created" }]);
    expect(plans()).toMatchObject([{ symbol: first }, { symbol: second }]);
  });

  it("识别带 BOM 的 TSV、保留空行后的表格行号并应用默认平台", async () => {
    const [code] = symbols(1);
    const source = { text: `\uFEFF基金代码\t每期金额\t频率\t周期日\t起始日期\n\n${code}\t12.50\t每两周\t周三\t${future}\n`, defaultAccount: "alipay" };
    expect(readDcaBulkSource(source)).toMatchObject([{ line: 3, cells: { symbol: code, amount: "12.50" } }]);
    const db = localFundDatabase(ledger.db);
    expect(await previewDcaBulk(db, source, today)).toMatchObject({ rows: [
      { line: 3, state: "ready", frequency: "每两周（周三）", account: "alipay", amount: 12.5, nextDate: "2026-11-11" },
    ] });
  });
});
