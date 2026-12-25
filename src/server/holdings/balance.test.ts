import { describe, expect, it } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { localFundDatabase } from "../funds/database";
import { listPositionDetails, listPositions } from "../ledger";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import { saveNavChunkD1, updatePortfolioSnapshotD1 } from "../market/nav-d1";
import { confirmHoldingBalance, previewHoldingBalance, readHoldingBalanceBaselines, type HoldingBalanceInput } from "./balance";
import { readFundHoldingsD1 } from "./read-d1";
import { loadFundHoldings } from "./read";

const fixture = isolatedLedger();
const now = new Date("2026-11-09T06:00:00Z");
const owner = "balance-owner";
const input: HoldingBalanceInput = { account: "alipay", symbol: "016452", asOf: "2026-11-06", shares: "120", cost: "1200" };

function seedOwners() {
  fixture.db.prepare(`INSERT INTO users (id,email,password_hash,role,created_at) VALUES
    (?,'balance-owner@example.invalid','fixture','admin',?),
    ('other','balance-other@example.invalid','fixture','member',?)`).run(owner, now.toISOString(), now.toISOString());
}

function addLot(shares: number | null, recordedOn: string | null, options: {
  account?: string; status?: string; user?: string; tDate?: string; confirmedOn?: string; auto?: boolean; cost?: number;
} = {}) {
  return Number(fixture.db.prepare(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,recorded_on,
    updated_at,t_date,confirmed_on,t_nav,auto_generated,user_id) VALUES (?,'nasdaq',?,?,?,?,?,?,?,?,?,?,?)`).run(
    options.account ?? "alipay", input.symbol, shares, options.cost ?? (shares ?? 0) * 10, options.status ?? "settled", recordedOn,
    now.toISOString(), options.tDate ?? null, options.confirmedOn ?? null, options.auto ? 10 : null, options.auto ? 1 : 0, options.user ?? owner,
  ).lastInsertRowid);
}

async function preview(draft = input) {
  const result = await previewHoldingBalance(localFundDatabase(fixture.db), owner, draft, now);
  if (!result.ok) throw new Error(result.error);
  return result.preview;
}

const alipayShares = () => listPositionDetails(owner).filter((row) => row.account === "alipay" && row.status === "settled")
  .reduce((sum, row) => sum + (row.shares ?? 0), 0);

describe("dated platform holding balances", () => {
  it("covers historical and estimated lots, isolates platforms, and adds only later confirmations", async () => {
    seedOwners();
    addLot(100, "2026-11-01");
    addLot(20, "2026-11-05", { auto: true, tDate: "2026-11-05", confirmedOn: "2026-11-07" });
    addLot(25, "2026-11-01", { account: "jd" });
    addLot(99, "2026-11-01", { user: "other" });
    const pendingId = addLot(null, "2026-11-06", { status: "pending", tDate: "2026-11-06", cost: 40 });
    const db = localFundDatabase(fixture.db);
    const first = await preview();
    expect(first).toMatchObject({ before: { shares: 120, cost: 1200 }, after: { shares: 120, cost: 1200 },
      covered: { count: 2, estimatedCount: 1 }, pending: { count: 1, cash: 40 } });
    expect(await readHoldingBalanceBaselines(db, owner)).toEqual([]);
    const saved = await confirmHoldingBalance(db, owner, input, first.token, now);
    expect(saved).toMatchObject({ ok: true, baseline: { shares: 120, cost: 1200 } });
    expect(await confirmHoldingBalance(db, owner, input, first.token, now)).toEqual(saved);
    const repeat = await preview();
    expect(await confirmHoldingBalance(db, owner, input, repeat.token, now)).toEqual(saved);
    expect(await readHoldingBalanceBaselines(db, owner)).toHaveLength(1);
    expect(await readHoldingBalanceBaselines(db, "other")).toEqual([]);
    expect(alipayShares()).toBe(120);
    expect(listPositions()).toHaveLength(5);
    expect(listPositionDetails(owner).filter((row) => row.account === "jd").map((row) => row.shares)).toEqual([25]);

    addLot(10, "2026-11-08", { tDate: "2026-11-08", confirmedOn: "2026-11-08" });
    addLot(8, "2026-11-09", { tDate: "2026-11-04", confirmedOn: "2026-11-05" }); // Imported later with original platform dates.
    expect(alipayShares()).toBe(130);
    fixture.db.prepare("UPDATE positions SET status='settled',shares=4,confirmed_on='2026-11-09' WHERE id=?").run(pendingId);
    expect(alipayShares()).toBe(134); // Same cutoff T date, later actual confirmation.
    expect(listPositions()).toHaveLength(7);
  });

  it("keeps undated independent holdings and records revisions without recasting old snapshots", async () => {
    seedOwners();
    addLot(100, "2026-11-01");
    addLot(5, null);
    const db = localFundDatabase(fixture.db);
    const first = await preview();
    expect(first).toMatchObject({ before: { shares: 105, cost: 1050 }, after: { shares: 125, cost: 1250 }, undated: { count: 1, shares: 5 } });
    expect(await confirmHoldingBalance(db, owner, input, first.token, now)).toMatchObject({ ok: true });
    const zero = { ...input, shares: "0", cost: "0" };
    const revision = await preview(zero);
    expect(await confirmHoldingBalance(db, owner, zero, revision.token, now)).toMatchObject({ ok: true });
    expect((await readHoldingBalanceBaselines(db, owner)).map((row) => row.shares)).toEqual([0, 120]);
    expect(alipayShares()).toBe(5);
    expect(listPositions().map((row) => row.shares)).toEqual([100, 5]);
    expect(await previewHoldingBalance(db, owner, { ...input, asOf: "2026-11-05" }, now)).toMatchObject({ ok: false });
  });

  it("rejects a stale preview and conditionally blocks an atomic write after a concurrent change", async () => {
    seedOwners();
    const db = localFundDatabase(fixture.db);
    const first = await preview();
    addLot(10, "2026-11-06");
    expect(await confirmHoldingBalance(db, owner, input, first.token, now)).toMatchObject({ ok: false });
    const current = await preview();
    const concurrentDb: ReconcileD1 = {
      prepare: db.prepare,
      async batch(statements) {
        if (statements.length === 2) addLot(10, "2026-11-06");
        return db.batch(statements);
      },
    };
    expect(await confirmHoldingBalance(concurrentDb, owner, input, current.token, now)).toMatchObject({ ok: false });
    expect(await readHoldingBalanceBaselines(db, owner)).toEqual([]);
    expect(alipayShares()).toBe(20);
  });

  it("syncs and prices a baseline-only fund without creating a fake purchase", async () => {
    seedOwners();
    fixture.db.prepare(`INSERT INTO funds(code,name,currency,venue,is_nasdaq,source_url,updated_at)
      VALUES ('999978','场外测试基金','CNY','otc',0,'fixture',?)`).run(now.toISOString());
    const db = localFundDatabase(fixture.db);
    const draft = { ...input, symbol: "999978" };
    const first = await preview(draft);
    expect(first.covered.count).toBe(0);
    expect(await confirmHoldingBalance(db, owner, draft, first.token, now)).toMatchObject({ ok: true });
    expect(fixture.db.prepare("SELECT code FROM nav_sync_funds WHERE code=?").get(draft.symbol)).toEqual({ code: draft.symbol });
    await saveNavChunkD1(db, [{ code: draft.symbol, navDate: "2026-11-09", nav: 11, dailyChangePct: null, sourceUrl: "https://example.invalid" }], "test", now.toISOString());
    expect((await loadFundHoldings(owner)).positions).toMatchObject([{ symbol: draft.symbol, marketValue: 1320 }]);
    expect(listPositions()).toEqual([]);
  });

  it("uses the same calibrated current valuation for both runtime readers and scheduled snapshots", async () => {
    seedOwners();
    addLot(100, "2026-11-01");
    addLot(99, "2026-11-01", { user: "other" });
    const db = localFundDatabase(fixture.db);
    fixture.db.prepare("INSERT INTO nav_snapshots(symbol,as_of,nav,source) VALUES (?,'2026-11-06',11,'manual')").run(input.symbol);
    const first = await preview();
    expect(await confirmHoldingBalance(db, owner, input, first.token, now)).toMatchObject({ ok: true });
    const local = await loadFundHoldings(owner);
    const binding = {
      ...db,
      prepare(sql: string) {
        const statement = db.prepare(sql);
        // D1 accepts both a bare prepared query and a bound one.
        return Object.assign(statement.bind(), { bind: statement.bind });
      },
    };
    expect(await readFundHoldingsD1(binding, owner)).toEqual(local);
    expect(local.positions).toMatchObject([{ shares: 120, cost: 1200, marketValue: 1320, balanceAsOf: input.asOf, today: null }]);
    fixture.db.prepare("DELETE FROM positions WHERE user_id='other'").run();
    await updatePortfolioSnapshotD1(db, "2026-11-09");
    expect(fixture.db.prepare("SELECT dynamic_mv FROM portfolio_snapshots WHERE as_of='2026-11-09'").get()).toEqual({ dynamic_mv: 1320 });
  });
});
