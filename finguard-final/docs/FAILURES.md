# Failure Log (Tier 2 — real-user testing protocol)

## Protocol
1. Recruit 5–10 testers (classmates; ideally one CA for domain review).
2. Each tester asks ≥10 questions: 5 about their own numbers, 3 legal/
   regulatory, 2 deliberately tricky (missing data / out of scope).
3. Log every failure below within 24h, honestly dated. A failure is:
   wrong number, wrong/missing citation, missing staleness banner,
   answered when it should have abstained, or abstained when it clearly
   had the data.

## Known high-confidence failure cases (documented per master prompt)
| # | Date | Question | What went wrong | Root cause | Status |
|---|---|---|---|---|---|
| 1 | 2026-07-10 | "Are deposit caps different for shops vs houses?" | Keyword retrieval returned the residential-deposit chunk with confidence 0.85 even though the commercial half is contract-governed — answer only half-relevant. | Toy keyword retrieval has no notion of partial coverage. | Open — vector retrieval + per-claim citation check in Phase 2. |
| 2 | 2026-07-10 | "What is SARFAESI?" (definition ask) | Retrieval matched the scope chunk; cited correctly but reads as scope, not definition. | No definitional chunk exists yet. | Open — ingest full Act text. |
| 3 | 2026-07-10 | Payoff simulator with EMI ≈ interest, extra > 0 | Converges but can take 500+ months; ordering surprises users. | Focus-loan strategy starves near-infeasible loans. | Documented — maxMonths safety valve throws; UX message planned. |
| 4 | 2026-07-10 | "Is 11.5% a good rate right now?" | Correctly abstains, but doesn't say *which* live benchmark it needs. | Generic abstention message. | Open — attach missing-input list (partially done for missingData tasks). |
| 5 | 2026-07-10 | Confidence 0.85 on all cited answers | Uniform source-type confidence can't separate strong from weak retrievals. | Heuristic, not learned. | Open — next calibration milestone. |

## Tester entries
| # | Date | Tester | Question | Failure | Severity |
|---|---|---|---|---|---|
| — | — | — | _awaiting real-user round_ | — | — |
