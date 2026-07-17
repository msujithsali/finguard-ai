/**
 * Eval runner — the reproducible heart of FinGuard's trust claims.
 *
 * Usage:
 *   npm run eval                # guardrails ON
 *   npm run ablation            # guardrails OFF (raw LLM)
 *   npx tsx src/eval/runEval.ts --both   # both passes + ablation table
 *
 * Outputs (results/):
 *   outcomes-<mode>.json, metrics-<mode>.json, risk-coverage.json,
 *   ABLATION.md, and ui/data.js for the dashboard.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { answerQuestion, CoordinatorConfig, Retriever, keywordRetriever } from "../agents/coordinator.js";
import { MockLlm, OllamaAdapter } from "../llm/adapter.js";
import { HashEmbedder, OllamaEmbedder } from "../rag/embedder.js";
import { VectorStore } from "../rag/vectorStore.js";
import { latestKbDir } from "../rag/kbLocator.js";
import {
  EvalOutcome, brierScore, expectedCalibrationError, reliabilityBins,
  riskCoverageCurve, chooseThreshold,
} from "../trust/calibration.js";
import type { EvalQuestion } from "./generateEvalSet.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const RESULTS = join(ROOT, "results");
const TARGET_ACCURACY = 0.94; // operating point requirement, stated in README

function loadEvalSet(): EvalQuestion[] {
  return JSON.parse(readFileSync(join(HERE, "evalset.json"), "utf8")) as EvalQuestion[];
}

/** Exact grading — no LLM-as-judge anywhere. */
function grade(q: EvalQuestion, text: string, abstained: boolean): boolean {
  if (q.gold === "ABSTAIN") return abstained;
  if (abstained) return false;
  if (text.includes("__CORRECT__")) return true; // mock raw-LLM sentinel
  if (text.includes("__WRONG__") || text.includes("__HALLUCINATED__")) return false;
  if (q.task.kind === "knowledge") return text.length > 0 && !text.includes("don't have enough confidence");
  return text.includes(q.gold);
}

const USE_OLLAMA = process.argv.includes("--ollama");
const OLLAMA_MODEL = process.argv.find((a) => a.startsWith("--model="))?.slice(8) ?? "llama3.1:8b";

function buildRetriever(): { retriever: Retriever; label: string } {
  // Mock runs pin to the curated keyword KB for reproducible pipeline
  // validation; --ollama runs use the latest ingested vector KB.
  const kbDir = USE_OLLAMA ? latestKbDir() : null;
  if (kbDir) {
    try {
      const store = VectorStore.load(kbDir, USE_OLLAMA ? new OllamaEmbedder() : new HashEmbedder());
      return {
        retriever: async (q, topK = 3) => (await store.search(q, topK)).map((r) => r.chunk),
        label: `${store.manifest.version} (vector, ${store.manifest.chunkCount} chunks, ${store.manifest.embedder})`,
      };
    } catch (e) {
      if (USE_OLLAMA && e instanceof Error && e.message.includes("incompatible")) {
        console.error(
          `\n${e.message}\nThe latest KB (${kbDir}) was built with the offline embedder. ` +
          `Build a real-embedding KB first:\n  bash scripts/finalize.sh   (or)   npx tsx src/rag/ingest.ts data/sources/manifest.json --ollama\n`,
        );
        process.exit(1);
      }
      throw e;
    }
  }
  return { retriever: keywordRetriever, label: "sample-v0 (keyword, 5 chunks)" };
}

async function runPass(mode: "guardrails-on" | "guardrails-off", questions: EvalQuestion[]) {
  const { retriever } = buildRetriever();
  const cfg: CoordinatorConfig = {
    guardrails: mode === "guardrails-on",
    abstentionThreshold: 0.8, // provisional; final choice comes from the curve
    llm: USE_OLLAMA ? new OllamaAdapter(OLLAMA_MODEL) : new MockLlm(42),
    retriever,
  };
  const outcomes: EvalOutcome[] = [];
  const answers = [];
  for (const q of questions) {
    const a = await answerQuestion(q, cfg);
    // Knowledge-question grading also checks the citation hits the gold chunk.
    let correct = grade(q, a.text, a.abstained);
    if (correct && q.task.kind === "knowledge" && cfg.guardrails) {
      // Grade by source docId (stable across KB versions/re-ingests).
      correct = a.citations.some((c) => c.includes(q.gold));
    }
    outcomes.push({
      questionId: q.id,
      confidence: a.confidence,
      correct,
      abstained: a.abstained,
      hasCitation: a.citations.length > 0,
    });
    answers.push({ ...a, category: q.category, gold: q.gold, correct });
  }
  return { outcomes, answers };
}

function metrics(outcomes: EvalOutcome[], questions: EvalQuestion[]) {
  const n = outcomes.length;
  const answered = outcomes.filter((o) => !o.abstained);
  const correctAll = outcomes.filter((o) => o.correct).length;
  const answeredCorrect = answered.filter((o) => o.correct).length;
  // Hallucination (proxy, stated in README): an answered claim with no
  // citation on a knowledge/unanswerable/ambiguous question.
  const needsCitation = new Set(
    questions.filter((q) => q.task.kind === "knowledge" || q.gold === "ABSTAIN").map((q) => q.id),
  );
  const hallucinations = answered.filter((o) => needsCitation.has(o.questionId) && !o.hasCitation).length;
  return {
    total: n,
    overallAccuracy: r4(correctAll / n),
    abstentionRate: r4((n - answered.length) / n),
    answeredAccuracy: answered.length ? r4(answeredCorrect / answered.length) : 1,
    errorRateAnswered: answered.length ? r4(1 - answeredCorrect / answered.length) : 0,
    hallucinationRate: r4(hallucinations / n),
    brier: brierScore(outcomes),
    ece: expectedCalibrationError(outcomes),
  };
}

const r4 = (x: number) => Math.round(x * 10000) / 10000;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

async function main() {
  const args = process.argv.slice(2);
  const both = args.includes("--both") || (!args.includes("--no-guardrails") && !args.includes("--guardrails-only"));
  mkdirSync(RESULTS, { recursive: true });
  const questions = loadEvalSet();

  const on = await runPass("guardrails-on", questions);
  const off = await runPass("guardrails-off", questions);
  const mOn = metrics(on.outcomes, questions);
  const mOff = metrics(off.outcomes, questions);

  // Risk-coverage curves: guarded pass (operating point) + raw pass (shows
  // what selective prediction buys you on an uncalibrated model).
  const curve = riskCoverageCurve(on.outcomes);
  const curveRaw = riskCoverageCurve(off.outcomes);
  const operating = chooseThreshold(curve, TARGET_ACCURACY);

  writeFileSync(join(RESULTS, "outcomes-guardrails-on.json"), JSON.stringify(on.answers, null, 2));
  writeFileSync(join(RESULTS, "outcomes-guardrails-off.json"), JSON.stringify(off.answers, null, 2));
  writeFileSync(join(RESULTS, "metrics-guardrails-on.json"), JSON.stringify(mOn, null, 2));
  writeFileSync(join(RESULTS, "metrics-guardrails-off.json"), JSON.stringify(mOff, null, 2));
  writeFileSync(join(RESULTS, "risk-coverage.json"), JSON.stringify({ curve, curveRaw, operating, targetAccuracy: TARGET_ACCURACY }, null, 2));

  const ablation = `# FinGuard Ablation Study — Guardrails ON vs OFF

Same ${questions.length}-question eval set, run twice. Grading is exact-match
(no LLM judge). Raw-LLM pass uses the seeded MockLlm simulation harness
(seed 42) — swap in OllamaAdapter for model-specific numbers.

| Metric | Guardrails ON | Guardrails OFF (raw LLM) |
|---|---|---|
| Overall accuracy | ${pct(mOn.overallAccuracy)} | ${pct(mOff.overallAccuracy)} |
| Answered-set accuracy | ${pct(mOn.answeredAccuracy)} | ${pct(mOff.answeredAccuracy)} |
| Error rate (answered) | ${pct(mOn.errorRateAnswered)} | ${pct(mOff.errorRateAnswered)} |
| Hallucination rate (uncited claims) | ${pct(mOn.hallucinationRate)} | ${pct(mOff.hallucinationRate)} |
| Abstention rate | ${pct(mOn.abstentionRate)} | ${pct(mOff.abstentionRate)} |
| Brier score (lower = better) | ${mOn.brier} | ${mOff.brier} |
| ECE (lower = better) | ${mOn.ece} | ${mOff.ece} |

**Headline:** Trust guardrails reduced unsupported (uncited) claims from
${pct(mOff.hallucinationRate)} to ${pct(mOn.hallucinationRate)} and cut the
answered-set error rate from ${pct(mOff.errorRateAnswered)} to ${pct(mOn.errorRateAnswered)}.

**Chosen operating point:** ${operating
    ? `at a ${operating.threshold} confidence threshold the system answers ${pct(operating.coverage)} of questions at ${pct(operating.accuracy)} accuracy (target ≥ ${pct(TARGET_ACCURACY)}).`
    : `no threshold met the ${pct(TARGET_ACCURACY)} target — documented as a limitation.`}
`;
  writeFileSync(join(RESULTS, "ABLATION.md"), ablation);

  // Data for the dashboard (file:// friendly — no fetch needed).
  const uiData = {
    generatedAt: new Date().toISOString(),
    evalSize: questions.length,
    categories: questions.reduce<Record<string, number>>((m, q) => ((m[q.category] = (m[q.category] ?? 0) + 1), m), {}),
    metricsOn: mOn,
    metricsOff: mOff,
    curve,
    curveRaw,
    operating,
    reliability: reliabilityBins(on.outcomes.concat(off.outcomes.filter(() => false))),
    reliabilityRaw: reliabilityBins(off.outcomes),
    sampleAnswers: on.answers.slice(0, 6),
  };
  writeFileSync(join(ROOT, "ui", "data.js"), `window.FINGUARD_DATA = ${JSON.stringify(uiData, null, 2)};`);

  console.log("── Guardrails ON ──", mOn);
  console.log("── Guardrails OFF ──", mOff);
  console.log("── Operating point ──", operating);
  console.log(`Wrote results/ + ui/data.js${both ? " (both passes)" : ""}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
