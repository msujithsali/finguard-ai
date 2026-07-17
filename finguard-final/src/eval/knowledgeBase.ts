/**
 * Sample knowledge base — a small, honest slice of the real corpus.
 * In Phase 2 the full RBI/RERA/SARFAESI/Rent Control Act text is chunked
 * into Chroma/FAISS; this in-memory set drives the eval + UI so the whole
 * pipeline runs with zero infrastructure. Every chunk obeys the Tier 1
 * contract: authority + lastVerifiedDate + granular citation.
 */
import { KnowledgeChunk } from "../trust/knowledge.js";

export const KNOWLEDGE_BASE: readonly KnowledgeChunk[] = [
  {
    chunkId: "rbi-fair-practices-001",
    text: "Lenders must disclose the annualised rate of interest and all charges to the borrower at sanction; penal charges must be reasonable and disclosed upfront.",
    authority: "RBI",
    lastVerifiedDate: "2026-06-28",
    citation: { docId: "RBI-FPC-2023-114", page: 3, section: "4.2", paragraph: 2 },
  },
  {
    chunkId: "rbi-penal-charges-002",
    text: "Penal charges on loan defaults shall not be capitalised — no further interest may be computed on such charges.",
    authority: "RBI",
    lastVerifiedDate: "2026-04-02", // deliberately stale (>30d) to exercise the banner
    citation: { docId: "RBI-DoR-2023-101", page: 2, section: "2.1", paragraph: 1 },
  },
  {
    chunkId: "sarfaesi-scope-001",
    text: "SARFAESI enforcement applies to secured debts of ₹1 lakh and above; agricultural land is exempt from enforcement under the Act.",
    authority: "SARFAESI",
    lastVerifiedDate: "2026-01-15",
    citation: { docId: "SARFAESI-2002", page: 12, section: "31", paragraph: 4 },
  },
  {
    chunkId: "krca-deposit-001",
    text: "Under the Karnataka Rent Act framework, security deposits for residential premises are conventionally capped in the range of a few months' rent; commercial tenancies are governed primarily by contract.",
    authority: "RentControlAct",
    lastVerifiedDate: "2025-11-20",
    citation: { docId: "KRA-1999", page: 8, section: "7", paragraph: 3 },
  },
  {
    chunkId: "rera-registration-001",
    text: "Real estate projects exceeding the prescribed area/unit thresholds must be registered with the state RERA authority before advertising or selling.",
    authority: "RERA",
    lastVerifiedDate: "2026-03-10",
    citation: { docId: "RERA-2016", page: 5, section: "3(1)", paragraph: 1 },
  },
];

/** Toy retrieval: keyword overlap. Phase 2 replaces this with vector search. */
export function retrieve(query: string, topK = 2): KnowledgeChunk[] {
  const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const scored = KNOWLEDGE_BASE.map((c) => ({
    c,
    score: words.filter((w) => c.text.toLowerCase().includes(w) || c.chunkId.includes(w)).length,
  }));
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((s) => s.c);
}
