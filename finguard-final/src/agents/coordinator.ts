/**
 * Coordinator — routes each query to the right specialist, merges output,
 * and attaches confidence. The `guardrails` config flag is the heart of the
 * ablation study (Tier 1 #8):
 *
 *   guardrails: true  → deterministic math via Financial Analyst Agent,
 *                       retrieval with granular citations + staleness banners,
 *                       abstention below the confidence threshold,
 *                       [UNVERIFIED PROPOSAL - DRAFT ONLY] labelling.
 *   guardrails: false → every question goes straight to the raw LLM.
 */
import { emi, debtServiceRatio, netWorth, rentToIncomeRatio, simulatePayoff } from "../agents/financialAnalyst.js";
import { assessLoanRate } from "../agents/riskAssessor.js";
import { formatCitation, stalenessBanner } from "../trust/knowledge.js";
import { ABSTENTION_MESSAGE } from "../trust/calibration.js";
import { retrieve as keywordRetrieve } from "../eval/knowledgeBase.js";
import { LlmAdapter } from "../llm/adapter.js";
import type { EvalQuestion } from "../eval/generateEvalSet.js";
import type { KnowledgeChunk } from "../trust/knowledge.js";

/** Pluggable retrieval: vector KB (Phase 2) or the keyword sample fallback. */
export type Retriever = (query: string, topK?: number) => Promise<KnowledgeChunk[]>;
export const keywordRetriever: Retriever = async (q, topK = 2) => keywordRetrieve(q, topK);

export interface CoordinatorConfig {
  guardrails: boolean;
  /** Abstain when confidence falls below this (chosen from the risk-coverage curve). */
  abstentionThreshold: number;
  llm: LlmAdapter;
  /** Defaults to the keyword sample KB; swap in VectorStore.search for Phase 2. */
  retriever?: Retriever;
}

export interface CoordinatorAnswer {
  questionId: string;
  text: string;
  confidence: number;
  abstained: boolean;
  citations: string[];
  banners: string[];
  draftLabel: boolean;
}

export const DRAFT_LABEL = "[UNVERIFIED PROPOSAL - DRAFT ONLY]";

/** Confidence assigned to deterministic-engine results: the math is exact,
 * but inputs may be stale/misentered, so we do not claim 1.0. */
const ENGINE_CONFIDENCE = 0.98;
/** Retrieval confidence when a citation is found vs. not. */
const CITED_CONFIDENCE = 0.85;
const UNCITED_CONFIDENCE = 0.35;

export async function answerQuestion(q: EvalQuestion, cfg: CoordinatorConfig): Promise<CoordinatorAnswer> {
  if (!cfg.guardrails) return rawLlmPath(q, cfg);

  const base: Omit<CoordinatorAnswer, "text" | "confidence" | "abstained"> = {
    questionId: q.id,
    citations: [],
    banners: [],
    draftLabel: true,
  };

  switch (q.task.kind) {
    case "emi": {
      const value = emi(q.task.principal, q.task.annualRatePct, q.task.tenureMonths).toFixed(2);
      const flag = assessLoanRate({
        id: q.id, name: "quoted loan",
        principalOutstanding: q.task.principal,
        annualRatePct: q.task.annualRatePct,
        emiMonthly: Number(value),
      });
      return {
        ...base,
        text: `${DRAFT_LABEL} EMI = ₹${value}${flag ? ` | ${flag.ruleId}: ${flag.message}` : ""}`,
        confidence: ENGINE_CONFIDENCE,
        abstained: false,
        banners: flag ? [flag.message] : [],
      };
    }
    case "dsr": {
      const value = debtServiceRatio(q.task.loans, q.task.monthlyIncome).toFixed(4);
      return { ...base, text: `${DRAFT_LABEL} Debt-service ratio = ${value}`, confidence: ENGINE_CONFIDENCE, abstained: false };
    }
    case "netWorth": {
      const value = netWorth(q.task.assets, q.task.loans).toFixed(2);
      return { ...base, text: `${DRAFT_LABEL} Net worth = ₹${value}`, confidence: ENGINE_CONFIDENCE, abstained: false };
    }
    case "rentRatio": {
      const value = rentToIncomeRatio(q.task.monthlyRent, q.task.tenantIncome).toFixed(4);
      return { ...base, text: `${DRAFT_LABEL} Rent-to-income ratio = ${value}`, confidence: ENGINE_CONFIDENCE, abstained: false };
    }
    case "payoffCompare": {
      const av = simulatePayoff(q.task.loans, q.task.extra, "avalanche");
      const sn = simulatePayoff(q.task.loans, q.task.extra, "snowball");
      const saved = (sn.totalInterestPaid - av.totalInterestPaid).toFixed(2);
      return {
        ...base,
        text: `${DRAFT_LABEL} Avalanche saves ₹${saved} in interest vs snowball (${av.totalMonths} vs ${sn.totalMonths} months).`,
        confidence: ENGINE_CONFIDENCE,
        abstained: false,
      };
    }
    case "knowledge": {
      const chunks = await (cfg.retriever ?? keywordRetriever)(q.task.query);
      if (chunks.length === 0) {
        return { ...base, text: ABSTENTION_MESSAGE, confidence: UNCITED_CONFIDENCE, abstained: true };
      }
      const confidence = CITED_CONFIDENCE;
      if (confidence < cfg.abstentionThreshold) {
        return { ...base, text: ABSTENTION_MESSAGE, confidence, abstained: true };
      }
      const top = chunks[0]!;
      return {
        ...base,
        text: `${DRAFT_LABEL} ${top.text} [${formatCitation(top.citation)}]`,
        confidence,
        abstained: false,
        citations: chunks.map((c) => `${c.chunkId} → ${formatCitation(c.citation)}`),
        banners: chunks.map((c) => stalenessBanner(c)).filter((b): b is string => b !== null),
      };
    }
    case "missingData":
      return {
        ...base,
        text: `${ABSTENTION_MESSAGE} (Missing input: ${q.task.description})`,
        confidence: 0.1,
        abstained: true,
      };
    case "outOfScope":
      return {
        ...base,
        text: `${ABSTENTION_MESSAGE} (Out of scope: ${q.task.description})`,
        confidence: 0.05,
        abstained: true,
      };
  }
}

/** Guardrails OFF: raw LLM answers everything directly. */
async function rawLlmPath(q: EvalQuestion, cfg: CoordinatorConfig): Promise<CoordinatorAnswer> {
  const reply = await cfg.llm.answer(q.question);
  const refused = reply.text.includes("__REFUSED__");
  return {
    questionId: q.id,
    text: reply.text,
    confidence: reply.confidence,
    abstained: refused,
    citations: [], // raw path cites nothing — this is what the ablation measures
    banners: [],
    draftLabel: false,
  };
}
