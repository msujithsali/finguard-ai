import { describe, it, expect } from "vitest";
import { isStale, stalenessBanner, formatCitation, KnowledgeChunk } from "../src/trust/knowledge.js";
import {
  brierScore, expectedCalibrationError, riskCoverageCurve, chooseThreshold, EvalOutcome,
} from "../src/trust/calibration.js";
import { assessLoanRate, assessTenantAffordability, assessDebtBurden } from "../src/agents/riskAssessor.js";

const freshChunk: KnowledgeChunk = {
  chunkId: "t1", text: "x", authority: "RBI",
  lastVerifiedDate: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10),
  citation: { docId: "RBI-1", page: 1, section: "1", paragraph: 1 },
};
const staleChunk: KnowledgeChunk = { ...freshChunk, chunkId: "t2", lastVerifiedDate: "2025-01-01" };

describe("staleness awareness", () => {
  it("fresh RBI chunk (5 days) is not stale (limit 30d)", () => {
    expect(isStale(freshChunk)).toBe(false);
    expect(stalenessBanner(freshChunk)).toBeNull();
  });
  it("old RBI chunk raises the ⚠️ banner", () => {
    expect(isStale(staleChunk)).toBe(true);
    expect(stalenessBanner(staleChunk)).toContain("⚠️ May be outdated");
  });
  it("throws on unparseable dates instead of silently passing", () => {
    expect(() => isStale({ ...freshChunk, lastVerifiedDate: "not-a-date" })).toThrow(/invalid lastVerifiedDate/);
  });
});

describe("granular citations", () => {
  it("renders Doc/page/section/paragraph — never vague", () => {
    expect(formatCitation({ docId: "RBI-2025-114", page: 3, section: "4.2", paragraph: 2 }))
      .toBe("Doc RBI-2025-114 · p.3 · §4.2 · ¶2");
  });
});

const mk = (confidence: number, correct: boolean, abstained = false): EvalOutcome => ({
  questionId: "q", confidence, correct, abstained, hasCitation: true,
});

describe("calibration metrics", () => {
  it("perfect calibration → Brier reflects confidence spread", () => {
    expect(brierScore([mk(1, true), mk(0, false)])).toBe(0);
  });
  it("confident-and-wrong is punished", () => {
    expect(brierScore([mk(0.9, false)])).toBeCloseTo(0.81, 4);
  });
  it("ECE is 0 when bin accuracy equals bin confidence", () => {
    const outcomes = [mk(0.75, true), mk(0.75, true), mk(0.75, true), mk(0.75, false)];
    expect(expectedCalibrationError(outcomes, 10)).toBeCloseTo(0, 4);
  });
  it("abstained items are excluded from Brier", () => {
    expect(brierScore([mk(0.9, false, true)])).toBeNaN();
  });
});

describe("risk-coverage / abstention", () => {
  const outcomes: EvalOutcome[] = [
    mk(0.95, true), mk(0.9, true), mk(0.85, true), mk(0.8, false),
    mk(0.6, true), mk(0.5, false), mk(0.3, false), mk(0.2, false),
  ];
  it("coverage falls and accuracy rises as threshold increases", () => {
    const curve = riskCoverageCurve(outcomes, [0, 0.5, 0.85]);
    expect(curve[0]!.coverage).toBe(1);
    expect(curve[2]!.coverage).toBeLessThan(curve[1]!.coverage);
    expect(curve[2]!.accuracy).toBeGreaterThanOrEqual(curve[0]!.accuracy);
  });
  it("chooseThreshold maximizes coverage subject to accuracy target", () => {
    const curve = riskCoverageCurve(outcomes);
    const op = chooseThreshold(curve, 1.0);
    expect(op).not.toBeNull();
    expect(op!.accuracy).toBe(1);
  });
  it("returns null when no threshold can hit the target", () => {
    const curve = riskCoverageCurve([mk(0.9, false)]);
    expect(chooseThreshold(curve, 0.99)).toBeNull();
  });
});

describe("risk assessor rules", () => {
  it("flags predatory rates with rule ID + measured + threshold", () => {
    const flag = assessLoanRate({ id: "l", name: "L", principalOutstanding: 1, annualRatePct: 36, emiMonthly: 1 });
    expect(flag?.ruleId).toBe("RATE-001-PREDATORY");
    expect(flag?.measured).toBe(36);
  });
  it("passes fair rates silently", () => {
    expect(assessLoanRate({ id: "l", name: "L", principalOutstanding: 1, annualRatePct: 11, emiMonthly: 1 })).toBeNull();
  });
  it("flags rent above 40% of income", () => {
    expect(assessTenantAffordability(25_000, 50_000)?.ruleId).toBe("TENANT-001-AFFORDABILITY");
    expect(assessTenantAffordability(15_000, 50_000)).toBeNull();
  });
  it("flags EMIs above 50% of income", () => {
    const loans = [{ id: "a", name: "A", principalOutstanding: 1, annualRatePct: 10, emiMonthly: 40_000 }];
    expect(assessDebtBurden(loans, 60_000)?.ruleId).toBe("DEBT-001-BURDEN");
    expect(assessDebtBurden(loans, 120_000)).toBeNull();
  });
});
