# Accuracy Log (Tier 2 — manually updated, honestly dated)

| Date | KB version | Eval set | Mode | Answered-set acc. | Abstention | Notes |
|---|---|---|---|---|---|---|
| 2026-07-10 | sample-v0 (5 chunks) | v1 (64q) | guardrails ON, MockLlm seed 42 | 100.0% | 34.4% | Pipeline-validation run; math grading is engine-vs-engine (circular by design). |
| 2026-07-10 | sample-v0 (5 chunks) | v1 (64q) | guardrails OFF, MockLlm seed 42 | 41.3% | 1.6% | Simulated raw-LLM baseline; see README caveat. |
| _pending_ | sample-v0 | v1 | guardrails ON, ollama llama3.1:8b | — | — | First real-model run. |
