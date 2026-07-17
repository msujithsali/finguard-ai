# FinGuard

Multi-agent AI trust layer for Indian financial and legal context. Deterministic financial math engine, RAG pipeline with cosine vector search, and a Legal Rights Navigator covering RBI, SARFAESI, and consumer protection frameworks.

## Architecture
- **Coordinator Agent:** Routes queries to specialist agents
- **Financial Analyst Agent:** Deterministic math engine — never delegates calculations to LLM
- **RAG Pipeline:** Cosine vector search over Indian fin-legal knowledge base
- **Legal Rights Navigator:** RBI FPC, SARFAESI, Consumer Protection Act coverage
- **Trust Layer:** Brier score + ECE calibration metrics on every response
- **Ollama Adapter:** Local LLM inference, zero cloud cost

## Key Design Decision
Financial calculations are always deterministic — no LLM involvement in math. This is a hard architectural rule, not a preference.

## Tech Stack
TypeScript · Node.js · Ollama · Jest · RAG · Cosine Similarity

## Run
```bash
npm install
npm start
```

## Test
```bash
npm test
```
70+ passing tests

## Results
| Metric | Value |
|---|---|
| Tests passing | 70+ |
| Math engine | 100% deterministic |
| LLM backend | Ollama (local, free) |

## Honest Limitations
- Knowledge base covers sample RBI/SARFAESI documents — not a complete legal database
- Not a substitute for qualified legal or financial advice

## Author
M Sujith Sali | VTU Karnataka | 2027 Placements
