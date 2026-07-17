# Production Audit — 2026-07-11

Scope: single-node, local-first deployment (by design: zero-cost, no cloud).
Everything below was verified by execution, not inspection alone.

## Verified ✅
| Area | Finding |
|---|---|
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities. Runtime deps: 1 (pdf-parse). |
| Type safety | TS strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes; `tsc --noEmit` clean. |
| Tests | 70/70 passing. Coverage: math engine 100%, trust layer 96–100%, agents 94%, navigator 100%, vector store 100%. Uncovered remainder is CLI entry points and live-network branches (exercised via smoke tests instead). |
| Input validation | question: type/length-capped (2,000 chars) → 400. Invalid JSON → 400. Body > 64KB → 413. Grievance kind whitelist → 400. All verified with curl. |
| Rate limiting | Per-IP token bucket, 60/min default (env-tunable) → 429. Verified: 57×200 then 5×429. In-memory — adequate single-node; documented swap-out for LB deployments. |
| Path traversal | `..` normalized + rejected → 403. Verified with --path-as-is. |
| Security headers | nosniff, X-Frame-Options DENY, Referrer-Policy, CSP on all responses. CSP permits inline script/style (single-file dashboard) — acceptable local-first tradeoff; bundling would remove it. |
| Error handling | No stack traces to clients (500 → generic + structured server-side log). Ollama: 3 retries w/ exponential backoff on 5xx/network, fail-fast on 4xx with actionable message, hard 60s timeout per attempt. |
| Logging | Structured JSON lines (ts/level/msg/fields), LOG_LEVEL env, request logs w/ latency, secret fields stripped. Verified in smoke test. |
| Secrets | None exist (local LLM, no API keys). .env.example documents all config; .env gitignored. |
| Memory | Stateless request handling; only unbounded structure was the rate-limit map — windows reset per-minute and entries are overwritten per IP; bounded in practice. Eval/ingest are batch processes. |
| Auth | Deliberately none: local single-user app binding to localhost. Documented as a non-goal; adding auth is required before any multi-user/network exposure. |
| Data consistency | KB snapshots immutable + versioned + SHA-256 source manifest; embedder-mismatch loads rejected; evals pinned to KB version. |
| CI | GitHub Actions: typecheck → tests+coverage → eval-set generation → mock-mode eval, artifacts uploaded. |

## Accepted risks / known limits (documented, not hidden)
1. Rate limiter and static file cache are in-memory/per-process — fine for the
   intended single-node use; do not deploy behind a load balancer as-is.
2. CSP allows 'unsafe-inline' for the single-file dashboard.
3. No authentication — localhost-only by intent.
4. Mock-mode ablation numbers are pipeline validation; real numbers require
   `scripts/finalize.sh` (documented everywhere).
