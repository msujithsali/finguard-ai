/**
 * FinGuard server — zero-dependency Node HTTP server.
 *   npm run serve            # http://localhost:8787 (MockLlm + sample KB)
 *   npm run serve -- --ollama  # real model + vector KB if data/kb/v1 exists
 *
 * Endpoints:
 *   GET  /*              → static files from ui/
 *   POST /api/ask        → { question } → CoordinatorAnswer (draft-labelled)
 *   POST /api/grievance  → { kind, facts } → GrievanceDraft
 *
 * Free-text questions are routed by a deterministic intent parser: math
 * intents with complete numbers go to the engine; anything with missing
 * numbers abstains with the missing-input list; everything else goes to
 * cited retrieval. The LLM never calculates and never answers uncited.
 */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { answerQuestion, CoordinatorConfig, Retriever, keywordRetriever } from "./agents/coordinator.js";
import { MockLlm, OllamaAdapter } from "./llm/adapter.js";
import { HashEmbedder, OllamaEmbedder } from "./rag/embedder.js";
import { VectorStore } from "./rag/vectorStore.js";
import { latestKbDir } from "./rag/kbLocator.js";
import { buildGrievanceDraft, GrievanceKind, GrievanceFacts } from "./navigator/legalNavigator.js";
import { logger } from "./lib/logger.js";
import type { EvalQuestion } from "./eval/generateEvalSet.js";

const PORT = Number(process.env.PORT ?? 8787);
const useOllama = process.argv.includes("--ollama");
const KB_DIR = latestKbDir();

// ── Assemble config ───────────────────────────────────────────────────────
let retriever: Retriever = keywordRetriever;
let kbLabel = "sample-v0 (keyword, 5 chunks)";
if (KB_DIR !== null && VectorStore.exists(KB_DIR)) {
  const store = VectorStore.load(KB_DIR, useOllama ? new OllamaEmbedder() : new HashEmbedder());
  retriever = async (q, topK = 3) => (await store.search(q, topK)).map((r) => r.chunk);
  kbLabel = `${store.manifest.version} (vector, ${store.manifest.chunkCount} chunks, ${store.manifest.embedder})`;
}
const cfg: CoordinatorConfig = {
  guardrails: true, // the server never runs unguarded
  abstentionThreshold: 0.8,
  llm: useOllama ? new OllamaAdapter() : new MockLlm(42),
  retriever,
};

// ── Deterministic intent parser (free text → EvalQuestion task) ──────────
const NUM = /(\d[\d,]*(?:\.\d+)?)/g;
const parseNums = (s: string) => (s.match(NUM) ?? []).map((n) => Number(n.replace(/,/g, "")));

export function parseIntent(question: string): EvalQuestion {
  const q = question.toLowerCase();
  const nums = parseNums(question);
  const mk = (task: EvalQuestion["task"]): EvalQuestion =>
    ({ id: `live-${Date.now()}`, category: "clear", task, question, gold: "" });

  if (/\bemi\b|monthly installment/.test(q)) {
    const [principal, rate, months] = nums;
    if (principal !== undefined && rate !== undefined && months !== undefined && rate < 100 && months <= 600) {
      return mk({ kind: "emi", principal, annualRatePct: rate, tenureMonths: Math.round(months) });
    }
    return mk({ kind: "missingData", description: "EMI needs principal (₹), annual rate (%), and tenure (months)" });
  }
  if (/rent.*(income|afford)|afford.*rent/.test(q)) {
    const [a, b] = nums;
    if (a !== undefined && b !== undefined) {
      const [rent, income] = a < b ? [a, b] : [b, a]; // rent is the smaller figure
      return mk({ kind: "rentRatio", monthlyRent: rent, tenantIncome: income });
    }
    return mk({ kind: "missingData", description: "affordability needs monthly rent and tenant income" });
  }
  if (/net worth|debt.service|dsr\b|avalanche|snowball|payoff/.test(q)) {
    return mk({ kind: "missingData", description: "portfolio queries need loans/assets on file — connect the RentFlow export or enter them in the eval fixtures" });
  }
  if (/will|predict|next (year|quarter|month)|should i (buy|sell)|guarantee|court strategy/.test(q)) {
    return { ...mk({ kind: "outOfScope", description: question }), category: "unanswerable" };
  }
  return mk({ kind: "knowledge", query: question });
}

// ── HTTP plumbing ─────────────────────────────────────────────────────────
const MIME: Record<string, string> = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'",
} as const;

function json(res: import("node:http").ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", ...SECURITY_HEADERS });
  res.end(JSON.stringify(body));
}

// In-memory per-IP token bucket. Adequate for a single-node, local-first app;
// swap for a shared store if ever deployed behind a load balancer.
const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN ?? 60);
const buckets = new Map<string, { count: number; windowStart: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const b = buckets.get(ip);
  if (!b || now - b.windowStart > 60_000) {
    buckets.set(ip, { count: 1, windowStart: now });
    return false;
  }
  b.count++;
  return b.count > RATE_LIMIT_PER_MIN;
}

const MAX_BODY_BYTES = 64 * 1024; // grievance facts are small; cap abuse
const MAX_QUESTION_CHARS = 2_000;

async function readBody(req: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    total += (c as Buffer).length;
    if (total > MAX_BODY_BYTES) throw new BodyTooLarge();
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
class BodyTooLarge extends Error {}

const server = createServer(async (req, res) => {
  const started = Date.now();
  const ip = req.socket.remoteAddress ?? "unknown";
  res.on("finish", () =>
    logger.info("request", { method: req.method, url: req.url, status: res.statusCode, ms: Date.now() - started }),
  );
  try {
    if (req.url?.startsWith("/api/") && rateLimited(ip)) {
      return json(res, 429, { error: `Rate limit exceeded (${RATE_LIMIT_PER_MIN}/min). Try again shortly.` });
    }
    if (req.method === "POST" && req.url === "/api/ask") {
      const body = (await readBody(req)) as { question?: string };
      const question = (body.question ?? "").trim();
      if (!question) return json(res, 400, { error: "question is required" });
      if (typeof body.question !== "string" || question.length > MAX_QUESTION_CHARS) {
        return json(res, 400, { error: `question must be a string of at most ${MAX_QUESTION_CHARS} characters` });
      }
      const answer = await answerQuestion(parseIntent(question), cfg);
      return json(res, 200, { ...answer, kb: kbLabel, model: cfg.llm.name });
    }
    if (req.method === "POST" && req.url === "/api/grievance") {
      const body = (await readBody(req)) as { kind?: GrievanceKind; facts?: GrievanceFacts };
      const kinds: GrievanceKind[] = ["rbi-ombudsman", "rera-complaint", "rent-dispute-notice"];
      if (!body.kind || !kinds.includes(body.kind)) return json(res, 400, { error: `kind must be one of ${kinds.join(", ")}` });
      return json(res, 200, await buildGrievanceDraft(body.kind, body.facts ?? {}, cfg.retriever));
    }
    // Static files
    const urlPath = (req.url ?? "/").split("?")[0]!;
    const rel = normalize(urlPath === "/" ? "index.html" : urlPath.slice(1));
    if (rel.startsWith("..")) return json(res, 403, { error: "forbidden" });
    const file = join("ui", rel);
    if (existsSync(file)) {
      res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", ...SECURITY_HEADERS });
      return res.end(readFileSync(file));
    }
    return json(res, 404, { error: "not found" });
  } catch (e) {
    if (e instanceof BodyTooLarge) return json(res, 413, { error: "request body too large" });
    if (e instanceof SyntaxError) return json(res, 400, { error: "invalid JSON body" });
    logger.error("unhandled", { error: e instanceof Error ? e.message : String(e) });
    return json(res, 500, { error: "internal error" }); // no stack traces to clients
  }
});

const isDirectRun = process.argv[1]?.includes("server");
if (isDirectRun) {
  server.listen(PORT, () => {
    logger.info("server started", { url: `http://localhost:${PORT}`, model: cfg.llm.name, kb: kbLabel, guardrails: "always-on" });
    console.log(`FinGuard serving http://localhost:${PORT}`);
    console.log(`  model: ${cfg.llm.name} | KB: ${kbLabel} | guardrails: always ON`);
  });
}
