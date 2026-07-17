/** Finds the highest-versioned KB snapshot (data/kb/v1, v2, …), or null. */
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const KB_ROOT = join("data", "kb");

export function latestKbDir(): string | null {
  if (!existsSync(KB_ROOT)) return null;
  const versions = readdirSync(KB_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^v\d+$/.test(d.name) && existsSync(join(KB_ROOT, d.name, "index.json")))
    .map((d) => Number(d.name.slice(1)))
    .sort((a, b) => b - a);
  return versions.length > 0 ? join(KB_ROOT, `v${versions[0]}`) : null;
}
