# RUNBOOK — Your exact steps to the final, real-model version

## ⚡ FASTEST PATH: one command does steps 1–4
```bash
bash scripts/finalize.sh          # or: MODEL=qwen2.5:7b bash scripts/finalize.sh
```
Installs Ollama, pulls models, downloads the 5 official PDFs, ingests them
into a real-embedding KB (data/kb/v2), runs the real-model eval + ablation,
and appends a dated row to the accuracy log. If a government site has moved
a PDF, the script tells you exactly which file to fetch manually and where
to save it, then re-run — it skips everything already done.

After it finishes, only steps 5–6 below remain (testers + video).
The manual steps below are the same thing broken apart, if you prefer.


Everything below the line is already built and tested. These are the only
steps left, in order, with exact commands.

## Step 1 — Install Ollama + models (1 evening)
```bash
# https://ollama.com/download (Linux/Windows/Mac)
ollama pull llama3.1:8b        # or qwen2.5:7b if RAM ≤ 8GB
ollama pull nomic-embed-text   # embeddings
ollama serve                    # keep running in one terminal
```

## Step 2 — Collect the real Act/circular PDFs (1 evening)
Download from official sites only (threat model: checksummed sources):
- RBI Fair Practices Code + "Penal Charges in Loan Accounts" circular — rbi.org.in
- SARFAESI Act 2002 — indiacode.nic.in
- RERA Act 2016 — indiacode.nic.in
- Karnataka Rent Act 1999 — dpal.karnataka.gov.in

Put them in `data/sources/` and edit `data/sources/manifest.json`:
```json
{ "kbVersion": "v2", "files": [
  { "file": "rbi-fpc.pdf", "docId": "RBI-FPC-2023-114", "authority": "RBI", "lastVerifiedDate": "<today>" },
  { "file": "rbi-penal.pdf", "docId": "RBI-DoR-2023-101", "authority": "RBI", "lastVerifiedDate": "<today>" },
  { "file": "sarfaesi.pdf", "docId": "SARFAESI-2002", "authority": "SARFAESI", "lastVerifiedDate": "<today>" },
  { "file": "rera.pdf", "docId": "RERA-2016", "authority": "RERA", "lastVerifiedDate": "<today>" },
  { "file": "kra.pdf", "docId": "KRA-1999", "authority": "RentControlAct", "lastVerifiedDate": "<today>" }
] }
```

## Step 3 — Ingest with real embeddings (30 min)
```bash
npx tsx src/rag/ingest.ts data/sources/manifest.json --ollama
# → data/kb/v2/index.json + manifest.json (chunk counts, SHA-256 per source)
```
Then point the server/eval at v2: change `KB_DIR` in `src/server.ts`
(`data/kb/v1` → `data/kb/v2`).

## Step 4 — Real-model eval + ablation (1 evening) ← THE NUMBERS YOU QUOTE
In `src/eval/runEval.ts`, swap one line:
```ts
llm: new MockLlm(42)  →  llm: new OllamaAdapter("llama3.1:8b")
```
```bash
npm run eval
```
Copy the new `results/ABLATION.md` table into the README and add a dated
row to `docs/ACCURACY_LOG.md`. Delete/keep the MockLlm caveat accordingly.

## Step 5 — Real-user testing (parallel, 1 week)
5–10 classmates + ideally one CA. Protocol is in `docs/FAILURES.md`.
Log every failure honestly, dated.

## Step 6 — Demo video (1 evening, 2 minutes)
Script: (1) ask a math question → engine answer with draft label,
(2) ask a legal question → cited answer with §/¶ citation,
(3) ask something unanswerable → abstention,
(4) show the ablation table + risk-coverage curve,
(5) one line on RentFlow/anomaly-detection reuse. Use your real
anonymized rental numbers.

## Done criteria
- [ ] `bash scripts/finalize.sh` completed (does steps 1–4 AND auto-writes
      the real numbers into README + accuracy log — zero manual editing)
- [ ] Demo video recorded — just read docs/DEMO_SCRIPT.md aloud (2 min)
- [ ] (Optional, Tier 2) tester entries in FAILURES.md
