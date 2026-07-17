#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
# FinGuard — ONE-SHOT FINALIZATION
# Run this on your laptop from the project root:
#     bash scripts/finalize.sh
# It does RUNBOOK steps 1–4 end to end: install Ollama, pull models,
# download the official Act/circular PDFs, ingest → data/kb/v2,
# run the REAL-MODEL eval + ablation, and print your final numbers.
# Re-runnable: every step skips what's already done.
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail
cd "$(dirname "$0")/.."
MODEL="${MODEL:-llama3.1:8b}"   # override: MODEL=qwen2.5:7b bash scripts/finalize.sh

step() { printf "\n\033[1;33m━━ %s\033[0m\n" "$1"; }

# ── Step 1: Ollama + models ──────────────────────────────────────────────
step "1/5 Ollama"
if ! command -v ollama >/dev/null 2>&1; then
  case "$(uname -s)" in
    Linux)  curl -fsSL https://ollama.com/install.sh | sh ;;
    Darwin) echo "Install Ollama from https://ollama.com/download then re-run."; exit 1 ;;
    *)      echo "Windows: install from https://ollama.com/download then re-run in Git Bash/WSL."; exit 1 ;;
  esac
fi
if ! curl -s -m 3 http://localhost:11434/api/tags >/dev/null; then
  (ollama serve >/tmp/ollama.log 2>&1 &)
  sleep 5
fi
ollama list | grep -q "${MODEL%%:*}"        || ollama pull "$MODEL"
ollama list | grep -q "nomic-embed-text"    || ollama pull nomic-embed-text
echo "✓ Ollama ready ($MODEL + nomic-embed-text)"

# ── Step 2: Official source PDFs ─────────────────────────────────────────
step "2/5 Source PDFs (official sites only — checksummed at ingest)"
mkdir -p data/sources
dl() { # dl <output-file> <url> [fallback-instruction]
  local out="data/sources/$1"; local url="$2"
  if [ -s "$out" ]; then echo "✓ $1 (already present)"; return 0; fi
  if curl -fSL --retry 3 -m 120 -o "$out" "$url"; then echo "✓ $1"; else
    echo "✗ $1 — auto-download failed (government sites reorganize URLs)."
    echo "  Get it manually: $3"
    echo "  Save as: $out   then re-run this script."
    rm -f "$out"; MISSING=1
  fi
}
MISSING=0
dl rbi-penal-charges.pdf \
  "https://rbidocs.rbi.org.in/rdocs/notification/PDFs/NT102PENALCHARGES92D8283AF9F4451BAF584D260ED18F5F.PDF" \
  "rbi.org.in → Notifications → search 'Penal Charges in Loan Accounts' (Aug 2023)"
dl rbi-fair-practices.pdf \
  "https://rbidocs.rbi.org.in/rdocs/notification/PDFs/60862.pdf" \
  "rbi.org.in → search 'Fair Practices Code for Lenders'"
dl sarfaesi-2002.pdf \
  "https://www.indiacode.nic.in/bitstream/123456789/2006/1/200254.pdf" \
  "indiacode.nic.in → search 'SARFAESI Act 2002' → download PDF"
dl rera-2016.pdf \
  "https://www.indiacode.nic.in/bitstream/123456789/2158/1/A2016-16.pdf" \
  "indiacode.nic.in → search 'Real Estate (Regulation and Development) Act 2016'"
dl karnataka-rent-act.pdf \
  "https://dpal.karnataka.gov.in/storage/pdf-files/34%20of%202001%20(E).pdf" \
  "dpal.karnataka.gov.in → Acts → 'Karnataka Rent Act 1999' (Act 34 of 2001)"
[ "$MISSING" = "1" ] && { echo; echo "Fix the ✗ files above, then re-run. Nothing else is lost."; exit 1; }

# ── Step 3: Manifest + ingest with real embeddings ───────────────────────
step "3/5 Ingest → data/kb/v2 (real embeddings)"
TODAY=$(date +%F)
cat > data/sources/manifest.json << EOF
{
  "kbVersion": "v2",
  "files": [
    { "file": "rbi-penal-charges.pdf",  "docId": "RBI-DoR-2023-101", "authority": "RBI",            "lastVerifiedDate": "$TODAY" },
    { "file": "rbi-fair-practices.pdf", "docId": "RBI-FPC-2023-114",      "authority": "RBI",            "lastVerifiedDate": "$TODAY" },
    { "file": "sarfaesi-2002.pdf",      "docId": "SARFAESI-2002",    "authority": "SARFAESI",       "lastVerifiedDate": "$TODAY" },
    { "file": "rera-2016.pdf",          "docId": "RERA-2016",        "authority": "RERA",           "lastVerifiedDate": "$TODAY" },
    { "file": "karnataka-rent-act.pdf", "docId": "KRA-1999",         "authority": "RentControlAct", "lastVerifiedDate": "$TODAY" }
  ]
}
EOF
npx tsx src/rag/ingest.ts data/sources/manifest.json --ollama

# ── Step 4: REAL-MODEL eval + ablation ───────────────────────────────────
step "4/5 Real-model eval (the numbers you quote)"
npx tsx src/eval/runEval.ts --both --ollama --model="$MODEL"
echo
cat results/ABLATION.md

# ── Step 5: Log it honestly ──────────────────────────────────────────────
step "5/5 Accuracy log"
ACC=$(python3 -c "import json;print(json.load(open('results/metrics-guardrails-on.json'))['answeredAccuracy'])" 2>/dev/null || echo "?")
ABS=$(python3 -c "import json;print(json.load(open('results/metrics-guardrails-on.json'))['abstentionRate'])" 2>/dev/null || echo "?")
echo "| $TODAY | v2 (full corpus) | v1 (64q) | guardrails ON, ollama $MODEL | $ACC | $ABS | First real-model run (scripts/finalize.sh). |" >> docs/ACCURACY_LOG.md
echo "✓ Appended to docs/ACCURACY_LOG.md"
npx tsx scripts/updateReadme.ts --real && echo "✓ README ablation table updated with real numbers"

printf "\n\033[1;32m━━ DONE ━━\033[0m\n"
echo "Real numbers: already written into README.md + results/ABLATION.md"
echo "Dashboard:    npm run serve  →  http://localhost:8787 (now uses kb/v2 + $MODEL)"
echo "Left for you: record the 2-min video reading docs/DEMO_SCRIPT.md (testers optional, Tier 2)."
