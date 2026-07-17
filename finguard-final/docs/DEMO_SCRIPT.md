# 2-Minute Demo Video — read-aloud script (record your screen, read this)

Setup before recording: `npm run serve` → open http://localhost:8787.

**[0:00–0:15] Hook (dashboard headline on screen)**
"Most finance AI answers questions. FinGuard proves whether the AI honestly
knows when it doesn't know. I run my family's rental business — 20-plus
shops, real loans — so every number here is one I'm accountable for."

**[0:15–0:40] Deterministic math (type in the Ask box):**
`What is the EMI on 500000 at 11.5 for 60 months?`
"The language model never calculates. This number comes from a sandboxed,
unit-tested engine — 51 tests. And notice: every output is labelled an
unverified draft. Nothing is ever auto-executed."

**[0:40–1:05] Cited knowledge (type):**
`Can penal charges be capitalised on my loan default?`
"The answer cites the exact RBI document, page, section, and paragraph —
never 'per guidelines'. Sources carry a last-verified date and expire;
stale RBI circulars show a warning banner."

**[1:05–1:25] Honest refusal (type):**
`What EMI can I afford?`
"No income on file — so it abstains and says exactly what's missing,
instead of guessing. The refusal threshold isn't a feeling: it's chosen
from a measured risk-coverage curve." (point at the curve chart)

**[1:25–1:50] The evidence (scroll to ablation table)**
"Same 64-question eval, run twice — guardrails on versus a raw LLM.
[Read your real numbers from the table:] hallucination rate ___ versus ___,
answered-set accuracy ___ versus ___. Measured, reproducible with one
command, exact-match graded — no LLM judging itself."

**[1:50–2:00] Close**
"Built on RentFlow AI's audit trail and my anomaly-detection thresholding.
One rule across all three projects: every claim is backed by a number, or
marked as a limitation."
