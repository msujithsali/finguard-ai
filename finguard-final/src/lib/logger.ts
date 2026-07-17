/**
 * Structured logger — leveled JSON lines to stderr, zero dependencies.
 * Level via LOG_LEVEL env (debug|info|warn|error), default info.
 * Every entry: { ts, level, msg, ...fields } — grep/jq friendly.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function currentLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  return (raw in ORDER ? raw : "info") as LogLevel;
}

export function log(level: LogLevel, msg: string, fields: Record<string, unknown> = {}): void {
  if (ORDER[level] < ORDER[currentLevel()]) return;
  // Never log secrets/PII fields even if passed accidentally.
  const { password: _p, token: _t, apiKey: _k, ...safe } = fields as Record<string, unknown>;
  process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...safe }) + "\n");
}

export const logger = {
  debug: (msg: string, f?: Record<string, unknown>) => log("debug", msg, f),
  info: (msg: string, f?: Record<string, unknown>) => log("info", msg, f),
  warn: (msg: string, f?: Record<string, unknown>) => log("warn", msg, f),
  error: (msg: string, f?: Record<string, unknown>) => log("error", msg, f),
};
