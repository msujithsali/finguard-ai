/**
 * Tier 1 Guardrails #2 (Staleness Awareness) and #4 (Granular Citations).
 * Every knowledge chunk carries provenance and a freshness contract.
 */

export type SourceAuthority = "RBI" | "RERA" | "SARFAESI" | "RentControlAct" | "IncomeTax" | "Other";

/** Expiry thresholds in days, per source authority. */
export const STALENESS_THRESHOLD_DAYS: Record<SourceAuthority, number> = {
  RBI: 30, // circulars/notices change fast
  RERA: 180,
  SARFAESI: 365,
  RentControlAct: 365,
  IncomeTax: 365, // tax law: annual budget cycle
  Other: 90,
};

export interface Citation {
  docId: string;
  page: number;
  section: string;
  paragraph: number;
}

export interface KnowledgeChunk {
  chunkId: string;
  text: string;
  authority: SourceAuthority;
  lastVerifiedDate: string; // ISO date
  citation: Citation;
}

const MS_PER_DAY = 86_400_000;

export function ageInDays(chunk: KnowledgeChunk, now: Date = new Date()): number {
  const verified = new Date(chunk.lastVerifiedDate);
  if (Number.isNaN(verified.getTime())) {
    throw new Error(`Chunk ${chunk.chunkId}: invalid lastVerifiedDate "${chunk.lastVerifiedDate}"`);
  }
  return Math.floor((now.getTime() - verified.getTime()) / MS_PER_DAY);
}

export function isStale(chunk: KnowledgeChunk, now: Date = new Date()): boolean {
  return ageInDays(chunk, now) > STALENESS_THRESHOLD_DAYS[chunk.authority];
}

/** Renders "Doc RBI-2025-114 · p.3 · §4.2 · ¶2" — never a vague "per guidelines". */
export function formatCitation(c: Citation): string {
  return `Doc ${c.docId} · p.${c.page} · §${c.section} · ¶${c.paragraph}`;
}

/** Banner text the UI must show when a chunk exceeds its threshold. */
export function stalenessBanner(chunk: KnowledgeChunk, now: Date = new Date()): string | null {
  if (!isStale(chunk, now)) return null;
  const limit = STALENESS_THRESHOLD_DAYS[chunk.authority];
  return `⚠️ May be outdated: ${chunk.authority} source last verified ${ageInDays(chunk, now)} days ago (limit ${limit}d). Re-verify before acting.`;
}
