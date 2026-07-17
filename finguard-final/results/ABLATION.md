# FinGuard Ablation Study — Guardrails ON vs OFF

Same 64-question eval set, run twice. Grading is exact-match
(no LLM judge). Raw-LLM pass uses the seeded MockLlm simulation harness
(seed 42) — swap in OllamaAdapter for model-specific numbers.

| Metric | Guardrails ON | Guardrails OFF (raw LLM) |
|---|---|---|
| Overall accuracy | 100.0% | 42.2% |
| Answered-set accuracy | 100.0% | 41.3% |
| Error rate (answered) | 0.0% | 58.7% |
| Hallucination rate (uncited claims) | 0.0% | 48.4% |
| Abstention rate | 34.4% | 1.6% |
| Brier score (lower = better) | 0.0057 | 0.4564 |
| ECE (lower = better) | 0.051 | 0.4558 |

**Headline:** Trust guardrails reduced unsupported (uncited) claims from
48.4% to 0.0% and cut the
answered-set error rate from 58.7% to 0.0%.

**Chosen operating point:** at a 0 confidence threshold the system answers 100.0% of questions at 100.0% accuracy (target ≥ 94.0%).
