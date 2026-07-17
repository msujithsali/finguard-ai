/**
 * Auto-updates README.md's ablation section from results/*.json.
 * Called by scripts/finalize.sh after the real-model eval — no manual pasting.
 *   npx tsx scripts/updateReadme.ts [--real]   (--real = drop the simulation caveat)
 */
import { readFileSync, writeFileSync } from "node:fs";

const real = process.argv.includes("--real");
const on = JSON.parse(readFileSync("results/metrics-guardrails-on.json", "utf8"));
const off = JSON.parse(readFileSync("results/metrics-guardrails-off.json", "utf8"));
const rc = JSON.parse(readFileSync("results/risk-coverage.json", "utf8"));
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const heading = real
  ? "### Ablation result (real model — see docs/ACCURACY_LOG.md for run details)"
  : "### Current ablation result (seeded simulation, seed 42)";

const operating = rc.operating
  ? `\n**Operating point:** threshold ${rc.operating.threshold} → answers ${pct(rc.operating.coverage)} of questions at ${pct(rc.operating.accuracy)} accuracy (target ≥ ${pct(rc.targetAccuracy)}).\n`
  : `\n**Operating point:** no threshold met the ${pct(rc.targetAccuracy)} target — documented as a limitation.\n`;

const section = `${heading}

| Metric | Guardrails ON | Raw LLM |
|---|---|---|
| Answered-set accuracy | ${pct(on.answeredAccuracy)} | ${pct(off.answeredAccuracy)} |
| Hallucination rate (uncited claims) | ${pct(on.hallucinationRate)} | ${pct(off.hallucinationRate)} |
| Abstention rate | ${pct(on.abstentionRate)} | ${pct(off.abstentionRate)} |
| Brier / ECE | ${on.brier.toFixed(3)} / ${on.ece.toFixed(3)} | ${off.brier.toFixed(3)} / ${off.ece.toFixed(3)} |
${operating}`;

let readme = readFileSync("README.md", "utf8");
// Replace everything between the ablation heading and the next "**Read this" or "##".
const re = /### (?:Current ablation result|Ablation result)[^]*?(?=\*\*Read this honestly|\n## )/;
if (!re.test(readme)) {
  console.error("Could not locate the ablation section in README.md — no changes made.");
  process.exit(1);
}
readme = readme.replace(re, section + "\n");

if (real) {
  // Swap the simulation caveat for the real-run statement.
  readme = readme.replace(
    /\*\*Read this honestly\.\*\*[^]*?```\n/,
    "**Read this honestly.** These figures come from a real local-model run " +
      "(model + date in docs/ACCURACY_LOG.md). The guardrails-on math questions " +
      "are still graded engine-vs-engine (a routing check by construction); the " +
      "knowledge, abstention, and raw-LLM figures are genuine model measurements.\n\n",
  );
}
writeFileSync("README.md", readme);
console.log(`README ablation section updated${real ? " (real-model mode)" : ""}.`);
