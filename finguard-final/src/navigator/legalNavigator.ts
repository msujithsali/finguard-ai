/**
 * Legal Rights Navigator (Phase 3) — INFORMATIONAL ONLY.
 *
 * Fills grievance templates from structured facts and assembles a dispute
 * case file with cited sources. Tier 1 guardrail #6 applies fully: every
 * output carries the draft label and the hard disclaimer; nothing is ever
 * filed or sent by the system. Missing facts are listed, never invented.
 *
 * NEVER built, by design: court-case strategy, outcome predictions, or
 * simulated legal representation.
 */
import { DRAFT_LABEL, Retriever, keywordRetriever } from "../agents/coordinator.js";
import { formatCitation, stalenessBanner } from "../trust/knowledge.js";

export const LEGAL_DISCLAIMER =
  "⚖️ HARD DISCLAIMER: This is an informational draft generated from the facts you entered. " +
  "It is NOT legal advice, FinGuard is NOT a licensed advocate, and no outcome is predicted or guaranteed. " +
  "Have a qualified professional review before filing anything.";

export type GrievanceKind = "rbi-ombudsman" | "rera-complaint" | "rent-dispute-notice";

export interface GrievanceFacts {
  complainantName?: string;
  complainantAddress?: string;
  respondentName?: string; // bank/NBFC, builder, or tenant/landlord
  respondentAddress?: string;
  accountOrAgreementRef?: string; // loan a/c, RERA reg no., or rent agreement date
  disputeSummary?: string; // plain-language, user's own words
  amountInDispute?: number; // ₹, optional
  firstComplaintDate?: string; // ISO — RBI Ombudsman requires prior complaint to the entity
  reliefSought?: string;
}

/** Required facts per template — anything missing is reported, not guessed. */
const REQUIRED: Record<GrievanceKind, Array<keyof GrievanceFacts>> = {
  "rbi-ombudsman": [
    "complainantName", "complainantAddress", "respondentName",
    "accountOrAgreementRef", "disputeSummary", "firstComplaintDate", "reliefSought",
  ],
  "rera-complaint": [
    "complainantName", "complainantAddress", "respondentName",
    "accountOrAgreementRef", "disputeSummary", "reliefSought",
  ],
  "rent-dispute-notice": [
    "complainantName", "respondentName", "accountOrAgreementRef", "disputeSummary", "reliefSought",
  ],
};

export interface GrievanceDraft {
  kind: GrievanceKind;
  complete: boolean;
  missingFacts: string[];
  draftText: string; // labelled draft, or an explanation of what's missing
  citations: string[];
  banners: string[];
}

const inr = (x: number) => `₹${x.toLocaleString("en-IN")}`;

export async function buildGrievanceDraft(
  kind: GrievanceKind,
  facts: GrievanceFacts,
  retriever: Retriever = keywordRetriever,
): Promise<GrievanceDraft> {
  const missing = REQUIRED[kind].filter((k) => {
    const v = facts[k];
    return v === undefined || v === null || (typeof v === "string" && v.trim() === "");
  });
  if (missing.length > 0) {
    return {
      kind,
      complete: false,
      missingFacts: missing,
      draftText:
        `${DRAFT_LABEL}\n${LEGAL_DISCLAIMER}\n\nCannot draft yet — FinGuard does not invent facts. ` +
        `Missing: ${missing.join(", ")}.`,
      citations: [],
      banners: [],
    };
  }

  // Retrieve the regulatory context relevant to this template kind.
  const retrievalQuery: Record<GrievanceKind, string> = {
    "rbi-ombudsman": "lender disclose interest penal charges borrower",
    "rera-complaint": "real estate project registered RERA authority",
    "rent-dispute-notice": "security deposits residential premises rent",
  };
  const chunks = await retriever(retrievalQuery[kind], 2);
  const citations = chunks.map((c) => formatCitation(c.citation));
  const banners = chunks.map((c) => stalenessBanner(c)).filter((b): b is string => b !== null);
  const contextBlock = chunks.length
    ? "\nRELEVANT PROVISIONS (informational):\n" +
      chunks.map((c) => `  • ${c.text} [${formatCitation(c.citation)}]`).join("\n")
    : "\nRELEVANT PROVISIONS: none retrieved — cite sources manually before filing.";

  const headers: Record<GrievanceKind, string> = {
    "rbi-ombudsman": "COMPLAINT UNDER THE RESERVE BANK - INTEGRATED OMBUDSMAN SCHEME (DRAFT)",
    "rera-complaint": "COMPLAINT BEFORE THE KARNATAKA REAL ESTATE REGULATORY AUTHORITY (DRAFT)",
    "rent-dispute-notice": "NOTICE OF RENT/TENANCY DISPUTE (DRAFT)",
  };

  const lines = [
    DRAFT_LABEL,
    LEGAL_DISCLAIMER,
    "",
    headers[kind],
    "",
    `Complainant: ${facts.complainantName}${facts.complainantAddress ? `, ${facts.complainantAddress}` : ""}`,
    `Respondent:  ${facts.respondentName}${facts.respondentAddress ? `, ${facts.respondentAddress}` : ""}`,
    `Reference:   ${facts.accountOrAgreementRef}`,
    ...(kind === "rbi-ombudsman"
      ? [`Prior complaint to respondent entity dated: ${facts.firstComplaintDate}`]
      : []),
    ...(facts.amountInDispute !== undefined ? [`Amount in dispute: ${inr(facts.amountInDispute)}`] : []),
    "",
    "FACTS OF THE DISPUTE (as stated by the complainant):",
    `  ${facts.disputeSummary}`,
    contextBlock,
    "",
    `RELIEF SOUGHT: ${facts.reliefSought}`,
    "",
    "Declaration: The facts above were entered by the complainant; FinGuard has not verified them.",
  ];

  return { kind, complete: true, missingFacts: [], draftText: lines.join("\n"), citations, banners };
}

// ── Dispute Case Builder ──────────────────────────────────────────────────
export interface TimelineEvent { date: string; event: string }

export interface CaseFile {
  title: string;
  timeline: TimelineEvent[]; // sorted, as-entered facts only
  provisions: Array<{ text: string; citation: string; banner: string | null }>;
  openQuestions: string[]; // what a professional must resolve — never answered by FinGuard
  disclaimer: string;
}

export async function buildCaseFile(
  title: string,
  timeline: TimelineEvent[],
  issueDescription: string,
  retriever: Retriever = keywordRetriever,
): Promise<CaseFile> {
  const sorted = [...timeline].sort((a, b) => a.date.localeCompare(b.date));
  for (const t of sorted) {
    if (Number.isNaN(new Date(t.date).getTime())) throw new Error(`Invalid timeline date: "${t.date}"`);
  }
  const chunks = await retriever(issueDescription, 3);
  return {
    title: `${DRAFT_LABEL} ${title}`,
    timeline: sorted,
    provisions: chunks.map((c) => ({
      text: c.text,
      citation: formatCitation(c.citation),
      banner: stalenessBanner(c),
    })),
    openQuestions: [
      "Do the cited provisions actually apply to these specific facts? (professional review required)",
      "Are any limitation periods running or expired?",
      "Is pre-litigation mediation or a prior written complaint mandatory here?",
      "What evidence exists for each timeline event?",
    ],
    disclaimer: LEGAL_DISCLAIMER,
  };
}
