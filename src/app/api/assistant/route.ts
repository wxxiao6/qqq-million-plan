import { questionLimit, type Answer, type Query } from "@/lib/assistant";
import { answerQuery } from "@/server/assistant/answer";
import { basicQuery, inferQuery, parseQuery } from "@/server/assistant/intent";
import { reserveInference } from "@/server/assistant/usage";
import { fundDatabase } from "@/server/funds/database";

function reply(answer: Answer, status = 200) {
  return Response.json(answer, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readInput(request: Request) {
  const reader = request.body?.getReader();
  if (!reader || !request.headers.get("content-type")?.startsWith("application/json")) return null;
  const decoder = new TextDecoder();
  let body = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    body += decoder.decode(value, { stream: true });
    if (body.length > 2048) {
      await reader.cancel();
      return null;
    }
  }
  const raw = JSON.parse(body + decoder.decode());
  const question = typeof raw?.question === "string" ? raw.question.trim() : "";
  if (!question || question.length > questionLimit) return null;
  return { question, previous: parseQuery(raw.previous) };
}

async function resolveQuery(request: Request, question: string, previous: Query | null) {
  let ai: Ai | undefined;
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = getCloudflareContext().env as Cloudflare.Env;
    const key = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (!(await env.ASSISTANT_LIMIT.limit({ key })).success) return "limited";
    if (!env.AI) return null;
    ai = env.AI;
  } else if (process.env.NODE_ENV !== "development" || !process.env.WORKERS_AI_DEV_ACCOUNT_ID || !process.env.WORKERS_AI_DEV_TOKEN) {
    return null;
  }
  if (!await reserveInference(await fundDatabase())) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      inferQuery(ai, question, previous),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 15_000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  const input = await readInput(request).catch(() => null);
  if (!input) return reply({ text: `请输入 1 至 ${questionLimit} 个字符的问题。` }, 400);
  const { question, previous } = input;
  const inferred = await resolveQuery(request, question, previous).catch(() => {
    console.warn("[assistant] Workers AI 查询暂不可用");
    return null;
  });
  if (inferred === "limited") return reply({ text: "提问太快了，请稍等一分钟再试。" }, 429);
  const query = inferred ?? basicQuery(question);
  if (!query) return reply({ text: "AI 暂时不可用，请选择下方的常用问题，或稍后再试。", fallback: true }, 503);
  try {
    return reply({ ...await answerQuery(query), query, fallback: !inferred });
  } catch {
    return reply({ text: "暂时无法核实页面数据，请稍后再试。" }, 503);
  }
}
