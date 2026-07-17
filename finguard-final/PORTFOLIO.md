# Three Projects, One Thesis: Systems You Can Actually Trust

## The narrative (interview version)
I run my family's rental business — 20+ shops, real loans, real tenants.
My three projects are not toy demos; they are three layers of the same
production concern, built on real data I'm accountable for.

### 1. RentFlow AI — the system of record
FastAPI/SQLAlchemy property management for rental shops and tenants.
Contribution reused downstream: the **append-only audit trail** — every
state change is logged, attributable, and immutable.

### 2. Packet Anomaly Detection — the watchdog
Network anomaly detection from my cybersecurity work. Contribution reused
downstream: **threshold-rule alerting** — every alert carries the rule ID,
the measured value, and the threshold that fired, like an IDS signature.

### 3. FinGuard — the trust layer (capstone)
A multi-agent financial/legal assistant that proves whether the AI
**honestly knows when it doesn't know**:
- Every number from a sandboxed deterministic engine (LLM never calculates)
- Every claim cited to Doc · page · § · ¶, with staleness expiry per authority
- Abstains below a confidence threshold chosen from a **measured
  risk-coverage curve**, calibration reported as Brier + ECE
- An **ablation study** (guardrails on vs off, same eval set) quantifies
  exactly what the trust layer buys
- Legal Rights Navigator drafts grievances from user facts —
  informational only, draft-labelled, never files anything

RentFlow's audit trail → FinGuard's draft log. The anomaly detector's
rule-ID alerts → FinGuard's Risk Assessor flags. One design language:
**every claim is backed by a number or marked as a limitation.**

## Defence one-liners
- "Why not let the LLM do the math?" → Measured: raw-LLM mental math was
  wrong on a large share of the answered set; the engine is exact and the
  eval proves the difference.
- "How do you know the confidence is honest?" → Brier/ECE on a fixed eval
  set + a reliability diagram; the abstention threshold comes from the
  risk-coverage curve, not a feeling.
- "What can't it do?" → Predict rates, pick stocks, plan litigation —
  routed out-of-scope by design and tested (8 unanswerable eval questions
  must abstain to pass).
