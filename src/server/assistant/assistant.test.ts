import Database from "better-sqlite3";
import { afterEach, expect, it, vi } from "vitest";
import { suggestions, type Answer, type Query } from "@/lib/assistant";
import type { CatalogRow } from "@/server/funds/catalog";
import { localFundDatabase } from "@/server/funds/database";
import { quotaAnswer } from "./answer";
import { basicQuery, parseQuery } from "./intent";
import { dailyLimit, reserveInference } from "./usage";

const today = "2026-12-15";
const query = { kind: "quota", channel: "agency", theme: "nasdaq_100", status: "open", currency: "CNY", search: "", minimum: 500 } as const;
function row(code: string, fields: Partial<CatalogRow> = {}) {
  return { code, name: "纳指100指数A", theme: "nasdaq_100", venue: "otc", currency: "CNY", shareClass: "A",
    agencyStatus: "verified", agencyTradeStatus: "limited", agencyDailyLimit: 500, agencyQuoteObservedAt: "2026-12-14T16:00:00Z",
    agencyQuoteEffectiveOn: "2026-12-01", agencyQuoteSourceUrl: "https://example.test/notice", ...fields } as CatalogRow;
}
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("uses the radar's Beijing-day verification and excludes unconfirmed amounts, other currencies and channels", () => {
  const result = quotaAnswer(query, [row("000001"), row("000002", { agencyDailyLimit: 499 }),
    row("000003", { agencyQuoteObservedAt: "2026-12-14T15:59:59Z" }), row("000004", { agencyQuoteEffectiveOn: "2026-12-16" }),
    row("000005", { currency: "USD" }), row("000006", { agencyStatus: "unavailable" }),
    row("000007", { agencyTradeStatus: "open", agencyDailyLimit: null }), row("000008", { agencyTradeStatus: "paused" }),
    row("000009", { venue: "exchange" })], today);
  expect(result.text).toContain("有 1 只");
  expect(result.text).toContain("000001 纳指100指数A · ¥500/日");
  expect(result.text).not.toMatch(/00000[2-9]/);
  expect(result.text).toContain("2 只额度待核实");
  expect(result.text).toContain("1 只未披露上限");
});

it("retains leading zeros and shows unavailable data without substituting a stale limit", () => {
  const a = quotaAnswer({ ...query, status: "all", search: "000001", minimum: null }, [row("000001", { agencyQuoteSourceUrl: null }), row("000002")], today);
  expect(a.text).toContain("额度待核实");
  expect(a.text).not.toMatch(/500|000002/);
  expect(a.source?.href).toContain("q=000001");
});

it("accepts only known parameters from both the client and the model", () => {
  for (const raw of [{kind:"sql"}, {...query, theme:"constructor"}, {...query, minimum:-1}, {...query, minimum:"500"},
    {...query, currency:"all"}, {...query, channel:"exchange"}, {...query, search:"<script>"}]) expect(parseQuery(raw)).toBeNull();
  expect(parseQuery({...query, userId: "ignore", sql: "ignore"})).toEqual(query);
  expect(basicQuery("我应该买什么")).toBeNull();
  expect(suggestions.map(s => basicQuery(s)?.kind)).toEqual(["quota", "temperature", "composite"]);
});

it("caps reservations and restarts at UTC midnight without saving questions", async () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("CREATE TABLE app_kv(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
  const db = localFundDatabase(sqlite);
  const results = await Promise.all(Array.from({ length: dailyLimit + 3 }, () => reserveInference(db, new Date("2026-12-15T23:59:59Z"))));
  expect(results.filter(Boolean)).toHaveLength(dailyLimit);
  expect(await reserveInference(db, new Date("2026-12-16T00:00:00Z"))).toBe(true);
  expect(sqlite.prepare("SELECT * FROM app_kv ORDER BY key").all()).toEqual([
    {key: "assistant:usage:2026-12-15", value: String(dailyLimit)}, {key: "assistant:usage:2026-12-16", value: "1"},
  ]);
  sqlite.close();
});

const { run, limit, batch, history } = vi.hoisted(() => ({run: vi.fn(), limit: vi.fn(), batch: vi.fn(), history: vi.fn()}));
vi.mock("@opennextjs/cloudflare", () => ({getCloudflareContext: () => ({env: {
  AI: { run }, ASSISTANT_LIMIT: { limit }, DB: { prepare: () => ({bind: () => ({})}), batch },
}})}));
vi.mock("@/server/market/nasdaq-composite", () => ({loadCompositeHistory: history}));
async function post(question: string, previous?: Query) {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  const { POST } = await import("@/app/api/assistant/route");
  return POST(new Request("https://example.test/api/assistant", {method:"POST", headers:{"content-type":"application/json", "cf-connecting-ip":"192.0.2.1"},
    body: JSON.stringify({question, previous, privateData:"do-not-send"})}));
}

it("rejects invalid requests and rate limits before using the model or database", async () => {
  run.mockClear(); batch.mockClear(); limit.mockResolvedValue({success:false});
  expect((await post(" ")).status).toBe(400);
  expect((await post("x".repeat(161))).status).toBe(400);
  expect((await post("纳指行情")).status).toBe(429);
  expect(limit).toHaveBeenCalledWith({key:"192.0.2.1"});
  expect(batch).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled();
});

it("invokes the Worker binding with only the question and validated context, then uses verified page data", async () => {
  limit.mockResolvedValue({success:true}); batch.mockResolvedValue([{results:[{value:"1"}]}]);
  run.mockResolvedValue({choices:[{message:{content:'{"kind":"composite","answer":"invented"}'}}]});
  history.mockResolvedValue({bars:[{close:100},{date:today,open:105,high:111,low:99,close:110}], historical:true});
  const res = await post("纳综收盘如何？", query);
  expect(res.headers.get("cache-control")).toContain("no-store");
  const data = await res.json() as Answer;
  expect(data).toMatchObject({fallback:false, source:{href:"/market"}});
  expect(data.text).toContain("+10.00%"); expect(data.text).toContain("历史数据"); expect(data.text).not.toContain("invented");
  const [model, payload] = run.mock.calls.at(-1)!;
  expect(model).toBe("@cf/zai-org/glm-4.7-flash");
  expect(JSON.parse(payload.messages[1].content)).toEqual({question:"纳综收盘如何？",previous:query});
});

it("uses a labeled fallback when the daily budget or inference is unavailable", async () => {
  run.mockClear(); limit.mockResolvedValue({success:true}); batch.mockResolvedValue([{results:[]}]);
  history.mockResolvedValue({bars:[{close:100},{date:today,open:105,high:111,low:99,close:110}], historical:false});
  expect(await (await post(suggestions[2])).json()).toMatchObject({fallback:true,query:{kind:"composite"}});
  expect(run).not.toHaveBeenCalled();
  batch.mockResolvedValue([{results:[{}]}]);run.mockResolvedValue({choices:[{message:{content:'{"kind":"sql"}'}}]});
  expect((await post("随意查询")).status).toBe(503);
});
