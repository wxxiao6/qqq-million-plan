import type { NamedPlatform } from "@/lib/named-platform";
import { decimal } from "@/lib/decimal";
import { INVALID_PLATFORM } from "@/server/platforms/named";
import { beijingTodayISO } from "@/lib/format";
import { MAX_RECONCILIATION_FILES, MAX_RECONCILIATION_ROWS, normalizeStatementRow, type DraftStatementRow, type StatementRow } from "@/lib/reconciliation-csv";
import { getDb } from "@/server/db";
import { applicationEvidenceSql, confirmationError, type ApplicationEvidence } from "@/server/ledger/application";
import { upsertTodaySnapshot } from "@/server/ledger";
import type { D1Statement, ReconcileD1 } from "@/server/ledger/reconcile-d1";
import { portfolioSnapshotStatement } from "@/server/market/nav-d1";

type Outcome = "matched" | "duplicate" | "conflict" | "unmatched" | "invalid";
type Counts = Record<Outcome, number> & { total: number };

export type ReconciliationLine = {
  file: number;
  line: number;
  input?: StatementRow;
  outcome: Outcome;
  message: string;
  priorCashCents?: number;
};

export type ReconciliationBatch = {
  id: string;
  createdAt: string;
  total: number;
  matched: number;
  duplicate: number;
  conflict: number;
  unmatched: number;
  invalid: number;
};

type Candidate = ApplicationEvidence & {
  id: number;
  account: string;
  platformKey?: string | null;
  symbol: string;
  executionOn: string;
  status: string;
  planId: number | null;
  cash: number;
  fee: number;
  cost: number;
  shares: number | null;
  confirmedOn: string | null;
  cutoff: string | null;
  eligible: number;
  fingerprint: string;
};

type Receipt = { positionId: number; account: string; reference: string | null; signature: string };
type Classified = ReconciliationLine & { candidate?: Candidate };
type Prepared = { rows: Classified[]; counts: Counts; stamp: string };
type Command = { sql: string; params: (string | number | null)[] };
type Failure = { ok: false; error: string };
const fail = (error: string): Failure => ({ ok: false, error });

const ACTIVE_RECORD = `p.status='pending' OR (p.status='settled' AND (p.auto_generated=1 OR p.t_nav IS NOT NULL))`;
const FINGERPRINT = `json_array(p.id,p.user_id,p.account,p.platform_key,p.exposure,p.symbol,p.application_on,p.execution_on,p.status,p.dca_plan_id,p.cost,
  p.cash_debited,p.fee_amount,p.shares,p.t_date,p.t_date_source,p.confirmed_on,p.cutoff_period,p.recorded_on,p.t_nav,p.auto_generated,p.updated_at)`;
const ACQUISITION = `p.exposure IN ('nasdaq','fund') AND p.execution_on IS NOT NULL
  AND EXISTS (SELECT 1 FROM funds f WHERE f.code=p.symbol AND f.currency='CNY' AND f.venue='otc')`;
const VALID_PLAN = `(p.dca_plan_id IS NULL OR EXISTS (SELECT 1 FROM dca_plans d
  WHERE d.id=p.dca_plan_id AND d.user_id=p.user_id AND d.symbol=p.symbol AND d.account=p.account AND d.platform_key IS p.platform_key))`;

const BATCH_COLUMNS = `id,created_at AS createdAt,total_rows AS total,updated_rows AS matched,duplicate_rows AS duplicate,
  conflict_rows AS conflict,unmatched_rows AS unmatched,invalid_rows AS invalid`;

function command(sql: string, ...params: Command["params"]): Command { return { sql, params }; }
function bind(db: ReconcileD1, item: Command): D1Statement { return db.prepare(item.sql).bind(...item.params); }

async function read<T>(item: Command, d1?: ReconcileD1): Promise<T[]> {
  if (d1) return (await d1.batch([bind(d1, item)]))[0].results as T[];
  return getDb().prepare(item.sql).all(...item.params) as T[];
}

function findBatch(userId: string, stamp: string, d1?: ReconcileD1, positionId?: number) {
  return read<ReconciliationBatch>(command(
    `SELECT ${BATCH_COLUMNS} FROM platform_reconciliation_batches WHERE user_id=? AND id=?
      AND (? IS NULL OR (updated_rows=1 AND EXISTS (SELECT 1 FROM platform_reconciliation_rows
        WHERE batch_id=? AND user_id=? AND position_id=?)))`, userId, stamp, positionId ?? null, stamp, userId, positionId ?? null,
  ), d1).then((rows) => rows[0] ?? null);
}

export function readRecentReconciliations(userId: string, d1?: ReconcileD1) {
  return read<ReconciliationBatch>(command(
    `SELECT ${BATCH_COLUMNS} FROM platform_reconciliation_batches WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 5`,
    userId,
  ), d1);
}

const effectiveAccount = (row: { account: string; platformKey?: string | null }) => row.platformKey ?? row.account;
const applicationKey = (row: { account: string; platformKey?: string | null; symbol: string; executionOn: string }) =>
  [effectiveAccount(row), row.symbol, row.executionOn].join(":");
const referenceKey = (account: string, reference: string) => `${account}:${reference}`;
const signature = (row: StatementRow) => JSON.stringify(row);
const moneyCents = (amount: number) => decimal(amount).times(100).toDecimalPlaces(0).toNumber();

function differences(row: Candidate, input: StatementRow) {
  return [
    [moneyCents(row.cash) !== input.cashCents, "扣款"],
    [moneyCents(row.fee) !== input.feeCents, "手续费"],
    [row.shares !== input.shares, "份额"],
    [row.tDate !== input.tDate, "T 日"],
    [row.confirmedOn !== input.confirmedOn, "确认日期"],
    [row.cutoff !== input.cutoff, "受理时段"],
  ].filter(([different]) => different).map(([, name]) => name);
}

function pushBucket<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

function classify(drafts: DraftStatementRow[], normalized: (StatementRow | string)[], candidates: Candidate[], receipts: Receipt[], today: string) {
  const byApplication = new Map<string, Candidate[]>();
  for (const candidate of candidates) pushBucket(byApplication, applicationKey(candidate), candidate);
  const byReference = new Map(receipts.filter((receipt) => receipt.reference)
    .map((receipt) => [referenceKey(receipt.account, receipt.reference!), receipt]));
  const byPosition = new Map(receipts.map((receipt) => [receipt.positionId, receipt]));
  const uploadReferences = new Map<string, Set<string>>();
  for (const input of normalized) {
    if (typeof input === "string" || !input.reference) continue;
    const key = referenceKey(effectiveAccount(input), input.reference);
    if (!uploadReferences.has(key)) uploadReferences.set(key, new Set());
    uploadReferences.get(key)!.add(signature(input));
  }

  const rows = normalized.map((input, index): Classified => {
    const { file, line } = drafts[index];
    if (typeof input === "string") return { file, line, outcome: "invalid", message: input };
    const row = { file, line, input };
    if (input.reference) {
      const key = referenceKey(effectiveAccount(input), input.reference);
      if (uploadReferences.get(key)!.size > 1) return { ...row, outcome: "conflict", message: "同一平台流水号在本批包含不同交易内容" };
      const receipt = byReference.get(key);
      if (receipt) return receipt.signature === signature(input)
        ? { ...row, outcome: "duplicate", message: "该平台流水已核对" }
        : { ...row, outcome: "conflict", message: "该平台流水号的核对内容不同，请单独检查" };
    }
    const matches = byApplication.get(applicationKey(input)) ?? [];
    if (matches.length > 1) return { ...row, outcome: "conflict", message: "同平台、基金和申购日存在多笔记录，需逐笔核对" };
    if (!matches.length) return { ...row, outcome: "unmatched", message: "找不到对应申购记录，可先在投资记录中补录" };
    const candidate = matches[0];
    const receipt = byPosition.get(candidate.id);
    if (receipt) return receipt.signature === signature(input)
      ? { ...row, outcome: "duplicate", message: "该申购记录已核对" }
      : { ...row, outcome: "conflict", message: "该申购已有其他核对凭据，请单独检查" };
    const conflict = confirmationError(candidate, input.executionOn, input.cutoff, input.tDate, today);
    if (conflict) return { ...row, outcome: "conflict", message: conflict };
    if (!candidate.eligible) {
      if (candidate.status === "pending") return { ...row, outcome: "conflict", message: "定投关联与记录归属不一致，需逐笔核对" };
      if (candidate.status !== "settled") return { ...row, outcome: "conflict", message: "本地记录已失败或撤单，需逐笔核对" };
      const changed = differences(candidate, input);
      return changed.length
        ? { ...row, outcome: "conflict", message: `已确认记录的${changed.join("、")}不同` }
        : { ...row, outcome: "duplicate", message: "本地记录已确认且字段一致" };
    }
    return { ...row, candidate, priorCashCents: moneyCents(candidate.cash), outcome: "matched", message: "唯一匹配，确认后更新本笔记录" };
  });

  const byCandidate = new Map<number, Classified[]>();
  for (const row of rows) if (row.candidate) pushBucket(byCandidate, row.candidate.id, row);
  for (const bucket of byCandidate.values()) {
    if (bucket.length < 2) continue;
    const identical = new Set(bucket.map((row) => signature(row.input!))).size === 1;
    for (const row of identical ? bucket.slice(1) : bucket) {
      row.outcome = identical ? "duplicate" : "conflict";
      row.message = identical ? "本批重复行" : "同一笔申购匹配到多个不同流水，需逐笔核对";
      delete row.candidate;
    }
  }

  const counts: Counts = { total: rows.length, matched: 0, duplicate: 0, conflict: 0, unmatched: 0, invalid: 0 };
  for (const row of rows) counts[row.outcome]++;
  return { rows, counts };
}

async function digest(payload: unknown) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function prepare(userId: string, drafts: DraftStatementRow[], d1?: ReconcileD1, today = beijingTodayISO(), positionId?: number): Promise<Prepared | Failure> {
  if (!Array.isArray(drafts) || !drafts.length || drafts.length > MAX_RECONCILIATION_ROWS
    || drafts.some((row) => !row || !Number.isInteger(row.file) || row.file < 1 || row.file > MAX_RECONCILIATION_FILES
      || !Number.isInteger(row.line) || row.line < 2 || row.line > MAX_RECONCILIATION_ROWS + 1)) {
    return fail(`每批最多选择 ${MAX_RECONCILIATION_FILES} 个文件，共 ${MAX_RECONCILIATION_ROWS} 行`);
  }
  if (positionId !== undefined && (drafts.length !== 1 || !Number.isSafeInteger(positionId) || positionId <= 0)) {
    return fail("请在原记录逐笔核对回单");
  }
  const platforms = await read<NamedPlatform>(command("SELECT key,name FROM purchase_platforms WHERE user_id=?", userId), d1);
  const owned = new Set(platforms.map(({ key }) => key));
  const normalized = drafts.map((draft) => {
    const row = normalizeStatementRow(draft, today, platforms);
    return typeof row === "string" || !row.platformKey || owned.has(row.platformKey) ? row : INVALID_PLATFORM;
  });
  const keys = new Map<string, StatementRow>();
  const references = new Map<string, [string, string]>();
  for (const row of normalized) {
    if (typeof row === "string") continue;
    keys.set(applicationKey(row), row);
    if (row.reference) references.set(referenceKey(effectiveAccount(row), row.reference), [effectiveAccount(row), row.reference]);
  }
  const requested = JSON.stringify([...keys.values()].map((row) => [effectiveAccount(row), row.symbol, row.executionOn]));
  const candidatesQuery = command(`SELECT p.id,p.account,p.platform_key AS platformKey,p.symbol,COALESCE(p.application_on,p.execution_on) AS executionOn,p.status,p.dca_plan_id AS planId,
      COALESCE(p.cash_debited,p.cost) AS cash,COALESCE(p.fee_amount,0) AS fee,p.cost,p.shares,
      ${applicationEvidenceSql},p.confirmed_on AS confirmedOn,p.cutoff_period AS cutoff,((${ACTIVE_RECORD}) AND ${VALID_PLAN}) AS eligible,${FINGERPRINT} AS fingerprint
    FROM positions p JOIN json_each(?) k ON COALESCE(p.platform_key,p.account)=json_extract(k.value,'$[0]')
      AND p.symbol=json_extract(k.value,'$[1]') AND COALESCE(p.application_on,p.execution_on)=json_extract(k.value,'$[2]')
    WHERE p.user_id=? AND ${ACQUISITION} ORDER BY p.id`, requested, userId);
  const receiptsQuery = command(`SELECT a.position_id AS positionId,COALESCE(a.platform_key,a.account) AS account,a.platform_reference AS reference,a.input_signature AS signature
    FROM platform_reconciliation_rows a WHERE a.user_id=? AND (
      EXISTS (SELECT 1 FROM json_each(?) k WHERE COALESCE(a.platform_key,a.account)=json_extract(k.value,'$[0]')
        AND a.symbol=json_extract(k.value,'$[1]') AND a.execution_on=json_extract(k.value,'$[2]'))
      OR EXISTS (SELECT 1 FROM json_each(?) k WHERE COALESCE(a.platform_key,a.account)=json_extract(k.value,'$[0]')
        AND a.platform_reference=json_extract(k.value,'$[1]')))`,
    userId, requested, JSON.stringify([...references.values()]));
  let candidates: Candidate[];
  let receipts: Receipt[];
  if (d1) {
    const [positionRows, auditRows] = await d1.batch([bind(d1, candidatesQuery), bind(d1, receiptsQuery)]);
    candidates = positionRows.results as Candidate[];
    receipts = auditRows.results as Receipt[];
  } else {
    const db = getDb();
    [candidates, receipts] = db.transaction(() => [
      db.prepare(candidatesQuery.sql).all(...candidatesQuery.params) as Candidate[],
      db.prepare(receiptsQuery.sql).all(...receiptsQuery.params) as Receipt[],
    ] as const)();
  }
  const preview = classify(drafts, normalized, candidates, receipts, today);
  // A row action may never retarget a different acquisition, even if it is the only match.
  // Keep all candidates during classification so an ambiguous match stays a conflict.
  if (positionId !== undefined) {
    const target = preview.rows[0].candidate;
    if (target && (target.id !== positionId || target.status !== "settled")) return fail("回单与所选估算记录不符，请刷新后核对原笔");
  }
  return { ...preview, stamp: await digest(positionId === undefined ? [userId, preview.rows] : [userId, preview.rows, positionId]) };
}

export async function previewReconciliation(userId: string, drafts: DraftStatementRow[], d1?: ReconcileD1, today?: string, positionId?: number) {
  const result = await prepare(userId, drafts, d1, today, positionId);
  if ("ok" in result) return result;
  return {
    ok: true as const,
    rows: result.rows.map(({ candidate, ...row }) => {
      // Keep the database fingerprint server-side; the digest covers it.
      void candidate;
      return row;
    }),
    counts: result.counts,
    stamp: result.stamp,
  };
}

function commandsFor(userId: string, preview: Prepared, now: string) {
  const patch = JSON.stringify(preview.rows.flatMap(({ input, candidate }) => {
    if (!input || !candidate) return [];
    return [{
      ...input,
      id: candidate.id,
      planId: candidate.planId,
      fingerprint: candidate.fingerprint,
      delta: input.cashCents - input.feeCents - moneyCents(candidate.cost),
      signature: signature(input),
    }];
  }));
  // Each stage uses one bounded JSON argument to keep the entire batch atomic.
  const input = `WITH input AS MATERIALIZED (SELECT value FROM json_each(?))`;
  const { counts, stamp } = preview;
  return [
    command(`${input}
      INSERT INTO app_kv(key,value) SELECT '__platform_reconciliation_guard__',NULL
      WHERE EXISTS (SELECT 1 FROM input i WHERE NOT EXISTS (
        SELECT 1 FROM positions p WHERE p.id=json_extract(i.value,'$.id') AND p.user_id=?
          AND ${FINGERPRINT}=json_extract(i.value,'$.fingerprint') AND (${ACTIVE_RECORD}) AND ${VALID_PLAN} AND ${ACQUISITION}
          AND (SELECT COUNT(*) FROM positions other WHERE other.user_id=p.user_id AND other.account=p.account AND other.platform_key IS p.platform_key
            AND other.symbol=p.symbol AND COALESCE(other.application_on,other.execution_on)=COALESCE(p.application_on,p.execution_on) AND other.exposure IN ('nasdaq','fund'))=1))`,
      patch, userId),
    command(`INSERT INTO platform_reconciliation_batches
      (id,user_id,created_at,total_rows,updated_rows,duplicate_rows,conflict_rows,unmatched_rows,invalid_rows)
      VALUES (?,?,?,?,?,?,?,?,?)`,
      stamp, userId, now, counts.total, counts.matched, counts.duplicate, counts.conflict, counts.unmatched, counts.invalid),
    command(`${input}
      INSERT INTO platform_reconciliation_rows(batch_id,user_id,position_id,account,symbol,execution_on,platform_reference,
        input_signature,cash_cents,fee_cents,shares,t_date,confirmed_on,cutoff_period,platform_key)
      SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.account'),json_extract(value,'$.symbol'),
        json_extract(value,'$.executionOn'),json_extract(value,'$.reference'),json_extract(value,'$.signature'),
        json_extract(value,'$.cashCents'),json_extract(value,'$.feeCents'),json_extract(value,'$.shares'),
        json_extract(value,'$.tDate'),json_extract(value,'$.confirmedOn'),json_extract(value,'$.cutoff'),json_extract(value,'$.platformKey') FROM input`,
      patch, stamp, userId),
    command(`${input}
      UPDATE positions SET status='settled',auto_generated=0,t_nav=NULL,shares=json_extract(i.value,'$.shares'),
        cutoff_period=json_extract(i.value,'$.cutoff'),t_date=json_extract(i.value,'$.tDate'),
        t_date_source=CASE WHEN positions.dca_plan_id IS NOT NULL THEN 'platform' END,
        recorded_on=json_extract(i.value,'$.tDate'),confirmed_on=json_extract(i.value,'$.confirmedOn'),
        cash_debited=json_extract(i.value,'$.cashCents')/100.0,fee_amount=json_extract(i.value,'$.feeCents')/100.0,
        cost=(json_extract(i.value,'$.cashCents')-json_extract(i.value,'$.feeCents'))/100.0,updated_at=?
      FROM input i WHERE positions.user_id=? AND positions.id=json_extract(i.value,'$.id')`,
      patch, now, userId),
    command(`${input}, deltas AS (
      SELECT json_extract(value,'$.planId') AS id,SUM(json_extract(value,'$.delta')) AS cents
      FROM input WHERE json_extract(value,'$.planId') IS NOT NULL GROUP BY id HAVING cents<>0
      )
      UPDATE dca_plans SET invested_total=MAX(0,CAST(ROUND(invested_total*100,0) AS INTEGER)+d.cents)/100.0,
        updated_at=? FROM deltas d WHERE dca_plans.user_id=? AND dca_plans.id=d.id`,
      patch, now, userId),
  ];
}

export async function applyReconciliation(userId: string, drafts: DraftStatementRow[], stamp: string, d1?: ReconcileD1, today = beijingTodayISO(), positionId?: number) {
  if (typeof stamp !== "string" || !/^[0-9a-f]{64}$/.test(stamp)) return fail("请先预览本批流水");
  if (positionId !== undefined && (!Number.isSafeInteger(positionId) || positionId <= 0)) return fail("请在原记录逐笔核对回单");
  const previous = await findBatch(userId, stamp, d1, positionId);
  if (previous) return { ok: true as const, batch: previous };
  const preview = await prepare(userId, drafts, d1, today, positionId);
  if ("ok" in preview) return preview;
  if (preview.stamp !== stamp) {
    const concurrent = await findBatch(userId, stamp, d1, positionId);
    return concurrent ? { ok: true as const, batch: concurrent } : fail("流水或账本已变化，请重新预览");
  }
  if (!preview.counts.matched) return fail("没有可安全更新的记录");

  const createdAt = new Date().toISOString();
  const commands = commandsFor(userId, preview, createdAt);
  try {
    if (d1) {
      await d1.batch([...commands.map((item) => bind(d1, item)), portfolioSnapshotStatement(d1, today) as D1Statement]);
    } else {
      const db = getDb();
      db.transaction(() => {
        for (const { sql, params } of commands) db.prepare(sql).run(...params);
        upsertTodaySnapshot();
      }).immediate();
    }
    return { ok: true as const, batch: { id: stamp, createdAt, ...preview.counts } };
  } catch {
    const concurrent = await findBatch(userId, stamp, d1, positionId);
    return concurrent ? { ok: true as const, batch: concurrent } : fail("核对未保存，记录可能已变化，请重新预览");
  }
}
