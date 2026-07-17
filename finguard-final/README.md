# FinGuard — Calibrated Trust Layer for Indian Fin-Legal AI

Most finance-AI projects answer questions. FinGuard proves whether the AI
**honestly knows when it doesn't know** — critical in Indian financial/legal
domains where data is sparse and mistakes are costly. Grounded in a real
rental business (20+ shops), real debt and property, and it reuses the audit
trail pattern from **RentFlow AI** and the anomaly-detection logic from a
prior **network packet anomaly detection** project.

## Quick start

```bash
npm install
npm test                 # 70 unit tests (math 100% cov, trust 96-100%)
npm run typecheck        # strict TS, zero errors
npx tsx src/eval/generateEvalSet.ts   # (re)build the 64-question eval set
npm run eval             # runs BOTH passes + ablation table + dashboard data
npm run ingest           # sample corpus → vector KB (data/kb/v1)
npm run serve            # live dashboard + Ask box at http://localhost:8787
```
Dashboard also opens from `file://ui/index.html` (charts + tables; the live
Ask box needs the server). Real-model setup: see **RUNBOOK.md**.

## Architecture

Coordinator routes queries to specialists, merges output, shows confidence:

| Agent | Status | Role |
|---|---|---|
| **Financial Analyst** | ✅ built | Deterministic math: EMI, debt ratios, net worth, avalanche/snowball simulator, stress tests. The LLM never calculates. |
| **Data Scientist** | ✅ built | 64-question eval set, Brier/ECE, reliability diagrams, risk–coverage curve, abstention mechanism, ablation study. |
| **Risk Assessor** | ✅ built | Deterministic rule flags: predatory rates, rent-to-income red flags, debt-burden breaches — every flag carries rule ID, measured value, threshold. |
| **Quantitative Strategist** | 🔶 partial | Payoff-strategy comparison by total interest + months is built; cash-flow forecasting is designed (see docs/DESIGN.md), not built. |
| **BI Specialist** | 🔶 partial | Trust dashboard + live Ask box built (`ui/index.html` + `src/server.ts`); monthly PDF reports are designed, not built. |
| **Legal Rights Navigator** | ✅ built | Grievance drafts (RBI Ombudsman, RERA, rent-dispute notice) from user facts + Dispute Case Builder with cited provisions and open questions. Informational only; missing facts are listed, never invented; never files anything. |

## Tier 1 trust guardrails (all built and tested)

1. **Deterministic math layer** — every number comes from sandboxed,
   unit-tested TypeScript (`src/agents/financialAnalyst.ts`). Missing data
   throws `MissingDataError`; the system says so instead of estimating.
2. **Staleness awareness** — every knowledge chunk stores
   `lastVerifiedDate` + `authority` with per-authority expiry (RBI: 30d,
   tax law: 365d…). Stale chunks render a visible ⚠️ banner.
3. **Granular citations** — `Doc RBI-FPC-2023-114 · p.3 · §4.2 · ¶2`,
   never "per guidelines". Shown next to every knowledge claim.
4. **Human-in-the-loop draft protocol** — every output is labelled
   `[UNVERIFIED PROPOSAL - DRAFT ONLY]`. Nothing is ever auto-executed.
5. **Selective prediction / abstention** — below the operating confidence
   threshold the system refuses: *"I don't have enough confidence to answer
   this reliably."* The threshold is chosen from a measured risk–coverage
   curve (target ≥ 94% answered-set accuracy), not picked by feel.
6. **Ablation study** — the same 64-question eval set is run twice via one
   config flag (`guardrails: true/false`). See `results/ABLATION.md`.

### Current ablation result (seeded simulation, seed 42)

| Metric | Guardrails ON | Raw LLM |
|---|---|---|
| Answered-set accuracy | 100.0% | 41.3% |
| Hallucination rate (uncited claims) | 0.0% | 48.4% |
| Abstention rate | 34.4% | 1.6% |
| Brier / ECE | 0.006 / 0.051 | 0.456 / 0.456 |

**Operating point:** threshold 0 → answers 100.0% of questions at 100.0% accuracy (target ≥ 94.0%).

**Read this honestly.** The guardrails-on pass validates *routing and
guardrail behaviour*: math questions hit the same engine that generated the
gold answers, so its 100% is a pipeline check, not a model benchmark. The
raw-LLM pass uses `MockLlm`, a **seeded simulation harness** whose error
rates (≈55% mental-math accuracy, ≈80% hallucination on unanswerables,
systematic overconfidence) stand in for a raw LLM so the entire pipeline is
reproducible with zero infrastructure. For model-specific numbers, run with
a real local model:

```ts
// src/eval/runEval.ts — swap one line:
llm: new OllamaAdapter("llama3.1:8b")   // requires: ollama serve
```

## Eval set (64 questions)

34 clear (deterministic math + cited knowledge) · 14 ambiguous
(missing data → must abstain) · 8 unanswerable (out of scope → must abstain)
· 8 composite (math + rule/knowledge chained). Grading is exact-match — no
LLM-as-judge anywhere.

## Tier 2 (documented as design, built light)

- **Real-user testing** — protocol + failure log template in
  `docs/FAILURES.md`; 5–10 real testers (classmates, ideally a CA) log
  failures manually. Automated state capture is a stretch goal.
- **Accuracy tracking** — manually updated, honestly dated log in
  `docs/ACCURACY_LOG.md`. Automated CI dashboard is a stretch goal.

## Known limitations (deliberate honesty)

- The vector KB currently holds a small sample corpus ingested by
  `src/rag/ingest.ts` (PDF/TXT → §/¶-cited chunks → versioned cosine index
  with SHA-256 source manifest). The pipeline is done; ingesting the full
  RBI/RERA/SARFAESI/Rent Control Act PDFs is a data task (RUNBOOK step 2–3).
- The offline HashEmbedder exercises the pipeline; retrieval quality numbers
  only count once `--ollama` embeddings (nomic-embed-text) are used.
- The guarded pass's calibration numbers are only meaningful once a real
  model sits behind the knowledge path.
- Legal Rights Navigator (Phase 3) is not built; it is informational-only by
  design and will never include court strategy or simulated representation.
- Confidence values on the guarded path are currently assigned by source
  type (engine 0.98, cited 0.85, uncited 0.35); learning them from data is
  the next calibration milestone.

## References

See also: docs/PRODUCTION_AUDIT.md (security/ops audit, verified by execution).

- Guo et al., 2017 — *On Calibration of Modern Neural Networks* (ECE, reliability diagrams)
- Geifman & El-Yaniv, 2017 — *Selective Classification for Deep Neural Networks* (risk–coverage)
- Kadavath et al., 2022 — *Language Models (Mostly) Know What They Know* (verbalized confidence)

## RAG pipeline (Phase 2)

`ingest.ts` extracts per-page text (pdf-parse), detects statutory section
headers (`4.2`, `31(1)`), chunks by paragraph with `Doc · p · § · ¶`
citations, stamps `lastVerifiedDate` + authority from the source manifest,
records SHA-256 per source file (threat model), embeds (Ollama
`nomic-embed-text`, or offline HashEmbedder for testing), and writes a
versioned snapshot to `data/kb/v{N}/` with a manifest. `VectorStore` does
exact cosine search and refuses to load an index built by a different
embedder. Flat search is exact and sufficient below ~10k chunks; FAISS is
the documented scale-up path.

## Live server

`npm run serve` — zero-dependency Node HTTP server, guardrails always on.
A deterministic intent parser routes free text: complete math → engine;
incomplete math → abstention listing the missing inputs; predictions/
court-strategy → out-of-scope abstention; everything else → cited vector
retrieval. `POST /api/ask`, `POST /api/grievance`.

## Cross-project narrative

RentFlow AI contributed the append-only audit-trail pattern (every
FinGuard answer is a logged, labelled draft); the packet-anomaly project
contributed threshold-rule detection (Risk Assessor flags carry rule ID +
measured value + threshold, exactly like an IDS alert). FinGuard adds the
third leg: **measured trust**.

---
*FinGuard is an informational tool. It is not a licensed financial or legal
advisor, and never claims to be. Every claim is backed by a number or marked
as a limitation.*
