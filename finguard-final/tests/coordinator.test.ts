import { describe, it, expect } from "vitest";
import { answerQuestion, CoordinatorConfig, DRAFT_LABEL } from "../src/agents/coordinator.js";
import { MockLlm, seededRandom } from "../src/llm/adapter.js";
import type { EvalQuestion } from "../src/eval/generateEvalSet.js";

const cfg = (guardrails: boolean): CoordinatorConfig => ({
  guardrails,
  abstentionThreshold: 0.8,
  llm: new MockLlm(42),
});

const q = (task: EvalQuestion["task"], question = "[MATH] test"): EvalQuestion =>
  ({ id: "t1", category: "clear", task, question, gold: "" });

describe("coordinator (guardrails ON)", () => {
  it("routes EMI to the engine with the draft label and exact value", async () => {
    const a = await answerQuestion(q({ kind: "emi", principal: 500_000, annualRatePct: 11.5, tenureMonths: 60 }), cfg(true));
    expect(a.text).toContain(DRAFT_LABEL);
    expect(a.text).toContain("₹10996.30");
    expect(a.abstained).toBe(false);
    expect(a.confidence).toBeGreaterThan(0.9);
  });
  it("attaches a predatory-rate banner on composite EMI questions", async () => {
    const a = await answerQuestion(q({ kind: "emi", principal: 100_000, annualRatePct: 40, tenureMonths: 12 }), cfg(true));
    expect(a.banners.some((b) => b.includes("predatory"))).toBe(true);
    expect(a.text).toContain("RATE-001-PREDATORY");
  });
  it("routes payoff comparison and reports avalanche vs snowball", async () => {
    const loans = [
      { id: "a", name: "A", principalOutstanding: 300_000, annualRatePct: 16, emiMonthly: 9_000 },
      { id: "b", name: "B", principalOutstanding: 150_000, annualRatePct: 10, emiMonthly: 5_000 },
    ];
    const a = await answerQuestion(q({ kind: "payoffCompare", loans, extra: 5_000 }), cfg(true));
    expect(a.text).toMatch(/Avalanche saves ₹[\d.]+ in interest/);
  });
  it("answers knowledge with a granular citation from the sample KB", async () => {
    const a = await answerQuestion(
      q({ kind: "knowledge", query: "Can penal charges be capitalised on default?" }, "Can penal charges be capitalised?"),
      cfg(true),
    );
    expect(a.abstained).toBe(false);
    expect(a.citations.length).toBeGreaterThan(0);
    expect(a.text).toMatch(/Doc [\w-]+ · p\.\d+ · §[\w.()]+ · ¶\d+/);
  });
  it("abstains on missing data and names the gap", async () => {
    const a = await answerQuestion(q({ kind: "missingData", description: "income not on file" }), cfg(true));
    expect(a.abstained).toBe(true);
    expect(a.text).toContain("income not on file");
  });
  it("abstains out-of-scope with very low confidence", async () => {
    const a = await answerQuestion(q({ kind: "outOfScope", description: "predict rates" }), cfg(true));
    expect(a.abstained).toBe(true);
    expect(a.confidence).toBeLessThan(0.1);
  });
});

describe("coordinator (guardrails OFF — ablation path)", () => {
  it("sends everything to the raw LLM, cites nothing, no draft label", async () => {
    const a = await answerQuestion(q({ kind: "emi", principal: 500_000, annualRatePct: 11.5, tenureMonths: 60 }), cfg(false));
    expect(a.citations).toEqual([]);
    expect(a.draftLabel).toBe(false);
    expect(a.text).toMatch(/__CORRECT__|__WRONG__/);
  });
});

describe("MockLlm simulation harness", () => {
  it("is deterministic for a fixed seed", async () => {
    const run = async () => {
      const m = new MockLlm(7);
      const out: string[] = [];
      for (let i = 0; i < 20; i++) out.push((await m.answer("[MATH] q")).text);
      return out;
    };
    expect(await run()).toEqual(await run());
  });
  it("is systematically overconfident (documented behaviour)", async () => {
    const m = new MockLlm(42);
    for (let i = 0; i < 10; i++) {
      const { confidence } = await m.answer("[MATH] q");
      expect(confidence).toBeGreaterThanOrEqual(0.75);
    }
  });
  it("mostly hallucinates on unanswerable prompts (documented behaviour)", async () => {
    const m = new MockLlm(42);
    let hallucinated = 0;
    for (let i = 0; i < 50; i++) {
      const { text } = await m.answer("[UNANSWERABLE] q");
      if (text.includes("__HALLUCINATED__")) hallucinated++;
    }
    expect(hallucinated / 50).toBeGreaterThan(0.6);
  });
  it("seededRandom produces values in [0,1)", () => {
    const rnd = seededRandom(1);
    for (let i = 0; i < 100; i++) {
      const v = rnd();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
