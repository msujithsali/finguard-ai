# FinGuard — Phase 4 Production Design Doc

## Scaling plan
- Knowledge base grows from 5 sample chunks → full RBI/RERA/SARFAESI/Karnataka
  Rent Act corpus, chunked at paragraph granularity to preserve citations.
- Vector store: Chroma (dev) → FAISS flat index (prod); both zero-cost, local.
- LLM: Ollama-served local model; adapter interface (`src/llm/adapter.ts`)
  isolates model choice from the rest of the system.
- Coordinator stays stateless; portfolio data loads from RentFlow AI's
  existing SQLAlchemy store via a read-only export.

## Knowledge base versioning
- Each ingest is a versioned snapshot: `kb/v{N}/` with a manifest
  (chunk count, source docs, ingest date, git SHA of the chunker).
- `lastVerifiedDate` is set per-chunk at ingest; re-verification is a
  monthly manual pass over RBI chunks (30-day expiry) and an annual pass
  over statute chunks.
- Evals are pinned to a KB version — a metric is meaningless without the
  KB snapshot it was measured against.

## Monitoring & drift detection
- Weekly scheduled eval run against the pinned eval set; alert if
  answered-set accuracy drops >2pp or abstention rate moves >5pp.
- Staleness sweep: cron job lists chunks past expiry; count is a
  dashboard metric ("stale chunks: N").
- Confidence drift: track Brier/ECE per week; a rising ECE means the
  confidence heuristics need re-fitting.

## Threat model
| Threat | Mitigation |
|---|---|
| Prompt injection via retrieved chunk text | Chunks are data, not instructions: LLM prompt template quotes chunks inside delimiters; answers must cite or abstain. |
| Poisoned/forged source document | Ingest only from checksummed official PDFs; manifest records SHA-256 per source. |
| User over-trusting output | Draft-only label, confidence badge, staleness banners are non-removable UI elements. |
| Stale law presented as current | Per-authority expiry + visible banner + abstention on expired-critical chunks. |
| Auto-execution of financial action | No write-path exists; system emits drafts only, by construction. |
| Suspicious access patterns | Reuse packet-anomaly thresholding on request logs (rate, geography, off-hours). |

## Tier 2 items (documented, built light)
- Real-user testing: 5–10 testers, manual failure log (docs/FAILURES.md).
  Stretch: automated conversation-state capture on a "report issue" button.
- Accuracy tracking: manually dated log (docs/ACCURACY_LOG.md).
  Stretch: CI job that runs `npm run eval` on every push and commits the
  metrics JSON to a `metrics-history/` folder.

## Explicit non-goals
- Court-case strategy or simulated legal representation — never built.
- Paid APIs — the stack stays zero-cost.
- Autonomous execution of any financial/legal action.
