import { describe, it, expect } from "vitest";
import {
  emi, debtServiceRatio, netWorth, rentToIncomeRatio, simulatePayoff,
  stressTestIncomeDrop, MissingDataError, InvalidInputError, Loan, Asset,
} from "../src/agents/financialAnalyst.js";

const loans: Loan[] = [
  { id: "a", name: "A", principalOutstanding: 500_000, annualRatePct: 12, emiMonthly: 11_122 },
  { id: "b", name: "B", principalOutstanding: 200_000, annualRatePct: 18, emiMonthly: 7_236 },
];
const assets: Asset[] = [
  { id: "x", name: "X", value: 1_000_000 },
  { id: "y", name: "Y", value: 250_000 },
];

describe("emi", () => {
  it("matches the standard amortization formula", () => {
    // ₹5,00,000 @ 12% p.a. for 60 months → known value ₹11,122.22
    expect(emi(500_000, 12, 60)).toBeCloseTo(11_122.22, 2);
  });
  it("handles zero interest as simple division", () => {
    expect(emi(120_000, 0, 12)).toBe(10_000);
  });
  it("rejects non-integer or non-positive tenure", () => {
    expect(() => emi(100_000, 10, 0)).toThrow(InvalidInputError);
    expect(() => emi(100_000, 10, 12.5)).toThrow(InvalidInputError);
  });
  it("refuses missing data instead of estimating", () => {
    expect(() => emi(Number.NaN, 10, 12)).toThrow(MissingDataError);
  });
  it("rejects negative principal", () => {
    expect(() => emi(-1, 10, 12)).toThrow(InvalidInputError);
  });
});

describe("debtServiceRatio", () => {
  it("sums EMIs over income", () => {
    expect(debtServiceRatio(loans, 61_193)).toBeCloseTo((11_122 + 7_236) / 61_193, 4);
  });
  it("rejects zero income", () => {
    expect(() => debtServiceRatio(loans, 0)).toThrow(InvalidInputError);
  });
});

describe("netWorth", () => {
  it("is assets minus outstanding principal", () => {
    expect(netWorth(assets, loans)).toBe(1_250_000 - 700_000);
  });
  it("handles empty portfolios", () => {
    expect(netWorth([], [])).toBe(0);
  });
});

describe("rentToIncomeRatio", () => {
  it("computes rent / income", () => {
    expect(rentToIncomeRatio(20_000, 50_000)).toBe(0.4);
  });
  it("rejects non-positive income", () => {
    expect(() => rentToIncomeRatio(20_000, -5)).toThrow(InvalidInputError);
  });
});

describe("simulatePayoff", () => {
  it("avalanche never pays more total interest than snowball", () => {
    const av = simulatePayoff(loans, 10_000, "avalanche");
    const sn = simulatePayoff(loans, 10_000, "snowball");
    expect(av.totalInterestPaid).toBeLessThanOrEqual(sn.totalInterestPaid);
  });
  it("clears every loan exactly once", () => {
    const plan = simulatePayoff(loans, 5_000, "avalanche");
    expect(plan.order.map((s) => s.loanId).sort()).toEqual(["a", "b"]);
    expect(plan.totalMonths).toBeGreaterThan(0);
  });
  it("rejects an empty loan list as missing data", () => {
    expect(() => simulatePayoff([], 1_000, "avalanche")).toThrow(MissingDataError);
  });
  it("detects EMIs that never cover interest", () => {
    const bad: Loan[] = [{ id: "z", name: "Z", principalOutstanding: 1_000_000, annualRatePct: 24, emiMonthly: 100 }];
    expect(() => simulatePayoff(bad, 0, "snowball")).toThrow(InvalidInputError);
  });
  it("enforces the maxMonths safety valve", () => {
    const slow: Loan[] = [{ id: "s", name: "S", principalOutstanding: 1_000_000, annualRatePct: 12, emiMonthly: 10_100 }];
    expect(() => simulatePayoff(slow, 0, "avalanche", 24)).toThrow(/exceeds 24 months/);
  });
});

describe("stressTestIncomeDrop", () => {
  it("flags a breach when reduced income pushes DSR over 50%", () => {
    const res = stressTestIncomeDrop(loans, 60_000, 50);
    expect(res.newIncome).toBe(30_000);
    expect(res.breachesHighBurden).toBe(true);
  });
  it("handles a 100% income drop without dividing by zero", () => {
    const res = stressTestIncomeDrop(loans, 60_000, 100);
    expect(res.newRatio).toBe(Number.POSITIVE_INFINITY);
    expect(res.breachesHighBurden).toBe(true);
  });
  it("rejects drops outside 0–100", () => {
    expect(() => stressTestIncomeDrop(loans, 60_000, 120)).toThrow(InvalidInputError);
  });
});
