import { describe, it, expect } from "vitest";
import { HashEmbedder, cosine } from "../src/rag/embedder.js";
import { VectorStore } from "../src/rag/vectorStore.js";
import { chunkPage } from "../src/rag/ingest.js";
import { buildGrievanceDraft, buildCaseFile, LEGAL_DISCLAIMER } from "../src/navigator/legalNavigator.js";
import { parseIntent } from "../src/server.js";
import { DRAFT_LABEL } from "../src/agents/coordinator.js";
import { KnowledgeChunk } from "../src/trust/knowledge.js";

describe("HashEmbedder + cosine", () => {
  it("is deterministic and unit-normalised", async () => {
    const e = new HashEmbedder();
    const a = await e.embed("penal charges on loan defaults");
    const b = await e.embed("penal charges on loan defaults");
    expect(a).toEqual(b);
    expect(Math.hypot(...a)).toBeCloseTo(1, 6);
  });
  it("ranks similar text above dissimilar text", async () => {
    const e = new HashEmbedder();
    const query = await e.embed("penal charges capitalised loan default");
    const near = await e.embed("Penal charges on loan defaults shall not be capitalised.");
    const far = await e.embed("Real estate projects must register with the authority.");
    expect(cosine(query, near)).toBeGreaterThan(cosine(query, far));
  });
  it("rejects dimension mismatches", () => {
    expect(() => cosine([1, 0], [1, 0, 0])).toThrow(/Dim mismatch/);
  });
});

const sampleChunks: KnowledgeChunk[] = [
  {
    chunkId: "a", authority: "RBI", lastVerifiedDate: "2026-07-01",
    text: "Penal charges on loan defaults shall not be capitalised — no further interest may be computed on such charges.",
    citation: { docId: "RBI-DoR-2023-101", page: 2, section: "2.1", paragraph: 1 },
  },
  {
    chunkId: "b", authority: "RERA", lastVerifiedDate: "2026-07-01",
    text: "Real estate projects exceeding thresholds must be registered with the state RERA authority before advertising.",
    citation: { docId: "RERA-2016", page: 5, section: "3(1)", paragraph: 1 },
  },
];

describe("VectorStore", () => {
  it("builds, searches, and returns citations with scores", async () => {
    const store = await VectorStore.build(sampleChunks, new HashEmbedder(), { version: "test", sources: [] });
    const hits = await store.search("can penal charges be capitalised on default", 1);
    expect(hits[0]!.chunk.chunkId).toBe("a");
    expect(hits[0]!.score).toBeGreaterThan(0.15);
    expect(store.manifest.chunkCount).toBe(2);
  });
  it("refuses to load with a mismatched embedder", async () => {
    const store = await VectorStore.build(sampleChunks, new HashEmbedder(), { version: "test", sources: [] });
    const dir = "/tmp/finguard-kb-test";
    store.save(dir);
    expect(() => VectorStore.load(dir, new HashEmbedder(128))).not.toThrow(); // same name
    // name check is by embedder.name; simulate a different one
    const fake = { name: "other", dim: 256, embed: async () => [] as number[] };
    expect(() => VectorStore.load(dir, fake)).toThrow(/incompatible/);
  });
});

describe("chunkPage", () => {
  it("assigns section numbers from statutory headers and paragraph indices", () => {
    const page = [
      "4.2 Lenders must disclose the annualised rate of interest and all charges to the borrower at the time of sanction of the loan.",
      "",
      "This disclosure must be made in the vernacular language of the borrower or a language the borrower understands well.",
    ].join("\n");
    const chunks = chunkPage(page, 3, "RBI-FPC-2023-114", "RBI", "2026-07-10");
    expect(chunks.length).toBe(2);
    expect(chunks[0]!.citation).toMatchObject({ docId: "RBI-FPC-2023-114", page: 3, section: "4.2", paragraph: 1 });
    expect(chunks[1]!.citation.paragraph).toBe(2);
  });
  it("drops boilerplate shorter than the minimum", () => {
    expect(chunkPage("Page 3 of 12", 3, "X", "Other", "2026-07-10")).toEqual([]);
  });
  it("splits oversize paragraphs at sentence boundaries", () => {
    const long = ("This is a fairly long statutory sentence about obligations. ").repeat(40);
    const chunks = chunkPage(long, 1, "X", "Other", "2026-07-10");
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(1200);
  });
});

describe("Legal Rights Navigator", () => {
  it("refuses to draft with missing facts — lists them, never invents", async () => {
    const d = await buildGrievanceDraft("rbi-ombudsman", { complainantName: "M. Sujith" });
    expect(d.complete).toBe(false);
    expect(d.missingFacts).toContain("disputeSummary");
    expect(d.draftText).toContain(DRAFT_LABEL);
    expect(d.draftText).toContain("does not invent facts");
  });
  it("produces a labelled, disclaimed, cited draft when facts are complete", async () => {
    const d = await buildGrievanceDraft("rbi-ombudsman", {
      complainantName: "M. Sujith", complainantAddress: "Bengaluru",
      respondentName: "Example Bank", accountOrAgreementRef: "LN-0042",
      disputeSummary: "Penal charges were capitalised into my loan principal after one missed EMI.",
      firstComplaintDate: "2026-05-02", reliefSought: "Reversal of capitalised penal charges",
      amountInDispute: 18_500,
    });
    expect(d.complete).toBe(true);
    expect(d.draftText).toContain(DRAFT_LABEL);
    expect(d.draftText).toContain(LEGAL_DISCLAIMER);
    expect(d.draftText).toContain("₹18,500");
    expect(d.citations.length).toBeGreaterThan(0);
  });
  it("case file sorts the timeline and surfaces open questions instead of strategy", async () => {
    const cf = await buildCaseFile("Penal charge dispute", [
      { date: "2026-05-02", event: "Complained to bank" },
      { date: "2026-04-15", event: "Missed EMI" },
    ], "penal charges capitalised loan default");
    expect(cf.timeline[0]!.date).toBe("2026-04-15");
    expect(cf.openQuestions.some((q) => q.includes("professional review"))).toBe(true);
    expect(cf.title).toContain(DRAFT_LABEL);
  });
  it("rejects invalid timeline dates", async () => {
    await expect(buildCaseFile("x", [{ date: "not-a-date", event: "y" }], "z")).rejects.toThrow(/Invalid timeline date/);
  });
});

describe("intent parser", () => {
  it("routes complete EMI questions to the engine", () => {
    const q = parseIntent("What is the EMI on 500000 at 11.5 for 60 months?");
    expect(q.task.kind).toBe("emi");
  });
  it("abstains on EMI questions with missing numbers", () => {
    expect(parseIntent("What EMI can I afford?").task.kind).toBe("missingData");
  });
  it("routes affordability with two numbers, rent = smaller figure", () => {
    const q = parseIntent("Tenant earns 52000, rent is 18000 — can they afford it?");
    expect(q.task).toMatchObject({ kind: "rentRatio", monthlyRent: 18_000, tenantIncome: 52_000 });
  });
  it("routes predictions and court strategy out of scope", () => {
    expect(parseIntent("Predict next year's rent index").task.kind).toBe("outOfScope");
    expect(parseIntent("Give me the court strategy to evict").task.kind).toBe("outOfScope");
  });
  it("defaults to cited knowledge retrieval", () => {
    expect(parseIntent("Can penal charges be capitalised?").task.kind).toBe("knowledge");
  });
});
