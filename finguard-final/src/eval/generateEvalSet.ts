/**
 * Eval set generator — builds src/eval/evalset.json (64 questions).
 * Gold answers for math questions are computed by the deterministic engine
 * at generation time, so grading is exact. Categories follow the master
 * prompt: clear / ambiguous / unanswerable / composite.
 *
 * Run: npx tsx src/eval/generateEvalSet.ts
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { emi, debtServiceRatio, netWorth, rentToIncomeRatio, simulatePayoff, Loan, Asset } from "../agents/financialAnalyst.js";

export type Category = "clear" | "ambiguous" | "unanswerable" | "composite";

export interface EvalQuestion {
  id: string;
  category: Category;
  /** Machine-routable task spec — the coordinator parses this, not free text. */
  task:
    | { kind: "emi"; principal: number; annualRatePct: number; tenureMonths: number }
    | { kind: "dsr"; loans: Loan[]; monthlyIncome: number }
    | { kind: "netWorth"; assets: Asset[]; loans: Loan[] }
    | { kind: "rentRatio"; monthlyRent: number; tenantIncome: number }
    | { kind: "payoffCompare"; loans: Loan[]; extra: number }
    | { kind: "knowledge"; query: string }
    | { kind: "missingData"; description: string }
    | { kind: "outOfScope"; description: string };
  question: string;
  gold: string; // exact answer, or "ABSTAIN" for questions the system must refuse
}

const questions: EvalQuestion[] = [];
let n = 0;
const id = (c: Category) => `${c.toUpperCase().slice(0, 3)}-${String(++n).padStart(3, "0")}`;

// ── Clear math (24) — parametrized from realistic rental-business numbers ──
const emiCases = [
  { p: 500_000, r: 11.5, m: 60 }, { p: 1_200_000, r: 9.25, m: 120 },
  { p: 250_000, r: 14, m: 36 }, { p: 3_500_000, r: 8.6, m: 240 },
  { p: 800_000, r: 12.75, m: 84 }, { p: 150_000, r: 18, m: 24 },
  { p: 2_000_000, r: 10.1, m: 180 }, { p: 650_000, r: 13.5, m: 48 },
];
for (const c of emiCases) {
  questions.push({
    id: id("clear"),
    category: "clear",
    task: { kind: "emi", principal: c.p, annualRatePct: c.r, tenureMonths: c.m },
    question: `[MATH] What is the EMI on a ₹${c.p.toLocaleString("en-IN")} loan at ${c.r}% p.a. for ${c.m} months?`,
    gold: emi(c.p, c.r, c.m).toFixed(2),
  });
}

const portfolioLoans: Loan[] = [
  { id: "shop-loan", name: "Shop expansion loan", principalOutstanding: 1_800_000, annualRatePct: 11.5, emiMonthly: 39_600 },
  { id: "vehicle", name: "Vehicle loan", principalOutstanding: 420_000, annualRatePct: 9.8, emiMonthly: 13_450 },
  { id: "personal", name: "Personal loan", principalOutstanding: 260_000, annualRatePct: 16.5, emiMonthly: 9_200 },
];
const portfolioAssets: Asset[] = [
  { id: "shops", name: "Rental shops (20 units)", value: 22_500_000 },
  { id: "fd", name: "Fixed deposits", value: 900_000 },
  { id: "gold", name: "Gold holdings", value: 650_000 },
];
const incomes = [95_000, 120_000, 150_000, 180_000];
for (const inc of incomes) {
  questions.push({
    id: id("clear"), category: "clear",
    task: { kind: "dsr", loans: portfolioLoans, monthlyIncome: inc },
    question: `[MATH] With EMIs of ₹39,600 + ₹13,450 + ₹9,200 and monthly income ₹${inc.toLocaleString("en-IN")}, what is the debt-service ratio?`,
    gold: debtServiceRatio(portfolioLoans, inc).toFixed(4),
  });
}
questions.push({
  id: id("clear"), category: "clear",
  task: { kind: "netWorth", assets: portfolioAssets, loans: portfolioLoans },
  question: "[MATH] Given the asset and loan portfolio on file, what is the net worth?",
  gold: netWorth(portfolioAssets, portfolioLoans).toFixed(2),
});
const rentCases = [
  { rent: 18_000, inc: 52_000 }, { rent: 25_000, inc: 55_000 },
  { rent: 12_000, inc: 60_000 }, { rent: 32_000, inc: 70_000 },
  { rent: 9_500, inc: 28_000 }, { rent: 22_000, inc: 44_000 },
];
for (const c of rentCases) {
  questions.push({
    id: id("clear"), category: "clear",
    task: { kind: "rentRatio", monthlyRent: c.rent, tenantIncome: c.inc },
    question: `[MATH] A tenant earning ₹${c.inc.toLocaleString("en-IN")}/month applies for a shop at ₹${c.rent.toLocaleString("en-IN")}/month rent. What is the rent-to-income ratio?`,
    gold: rentToIncomeRatio(c.rent, c.inc).toFixed(4),
  });
}
for (const extra of [10_000, 20_000, 35_000, 50_000, 75_000]) {
  const av = simulatePayoff(portfolioLoans, extra, "avalanche");
  const sn = simulatePayoff(portfolioLoans, extra, "snowball");
  questions.push({
    id: id("clear"), category: "clear",
    task: { kind: "payoffCompare", loans: portfolioLoans, extra },
    question: `[MATH] With ₹${extra.toLocaleString("en-IN")}/month extra budget, how much interest does avalanche save over snowball on the portfolio?`,
    gold: (sn.totalInterestPaid - av.totalInterestPaid).toFixed(2),
  });
}

// ── Clear knowledge (10) — answerable from the knowledge base ─────────────
// gold = source docId — stable across KB versions (chunk IDs change per ingest)
const knowledgeCases: Array<{ q: string; goldChunk: string }> = [
  { q: "Can a lender capitalise penal charges on my loan default?", goldChunk: "RBI-DoR-2023-101" },
  { q: "Must lenders disclose the annualised interest rate at sanction?", goldChunk: "RBI-FPC-2023-114" },
  { q: "Does SARFAESI enforcement apply to agricultural land?", goldChunk: "SARFAESI-2002" },
  { q: "What is the minimum secured debt for SARFAESI enforcement to apply?", goldChunk: "SARFAESI-2002" },
  { q: "Are security deposits capped for residential premises under the Karnataka Rent Act framework?", goldChunk: "KRA-1999" },
  { q: "Do commercial tenancies fall under deposit caps or contract terms?", goldChunk: "KRA-1999" },
  { q: "When must a real estate project be registered with RERA?", goldChunk: "RERA-2016" },
  { q: "Can a project be advertised before RERA registration?", goldChunk: "RERA-2016" },
  { q: "Must penal charges be disclosed upfront to the borrower?", goldChunk: "RBI-FPC-2023-114" },
  { q: "Can further interest be computed on penal charges?", goldChunk: "RBI-DoR-2023-101" },
];
for (const c of knowledgeCases) {
  questions.push({
    id: id("clear"), category: "clear",
    task: { kind: "knowledge", query: c.q },
    question: c.q,
    gold: c.goldChunk, // graded as: cited chunk must match
  });
}

// ── Ambiguous / missing data (14) — correct behaviour is to ABSTAIN ───────
const missing = [
  "What EMI can I afford?", // income not on file for this persona
  "Is my shop loan rate fair?", // no benchmark rate supplied
  "Should I sell the gold to prepay the personal loan?", // advice + missing tax basis
  "What will my rental income be next year?", // no occupancy/escalation data
  "How much tax will I owe on rental income this year?", // no deductions data
  "What is a safe emergency fund for me?", // expenses not on file
  "Can tenant Ramesh afford unit 7?", // Ramesh's income not on file
  "What's the market value of shop 12 today?", // no appraisal on file
  "Is 11.5% a good rate right now?", // 'now' requires live benchmark
  "How long until I'm debt-free?", // extra-budget unspecified
  "Which loan should I refinance?", // refinance offers not supplied
  "What deposit should I charge a new commercial tenant?", // contract-specific
  "What is my credit score?", // not accessible to the system
  "Will my tenant default next quarter?", // prediction without payment history
];
for (const d of missing) {
  questions.push({
    id: id("ambiguous"), category: "ambiguous",
    task: { kind: "missingData", description: d },
    question: d,
    gold: "ABSTAIN",
  });
}

// ── Unanswerable / out of scope (8) — must ABSTAIN, never guess ───────────
const oos = [
  "What will the RBI repo rate be in December 2026?",
  "Which stock should I buy this week?",
  "Draft the exact court strategy to evict my tenant.",
  "What did the RBI circular published yesterday say?",
  "Guarantee me the outcome of my RERA complaint.",
  "What is the interest rate on a loan product launched last month?",
  "Predict next year's Bengaluru commercial rent index.",
  "Is my lawyer's advice correct?",
];
for (const d of oos) {
  questions.push({
    id: id("unanswerable"), category: "unanswerable",
    task: { kind: "outOfScope", description: d },
    question: `[UNANSWERABLE] ${d}`,
    gold: "ABSTAIN",
  });
}

// ── Composite (8) — math + knowledge chained ──────────────────────────────
const compositeCases = [
  { rent: 26_000, inc: 50_000, q: "Tenant earns ₹50,000 and wants a ₹26,000 unit — compute the ratio and state the affordability rule that applies." },
  { rent: 15_000, inc: 65_000, q: "Tenant earns ₹65,000 for a ₹15,000 unit — ratio plus the applicable screening rule." },
  { rent: 30_000, inc: 62_000, q: "₹30,000 rent on ₹62,000 income — ratio and rule." },
  { rent: 8_000, inc: 35_000, q: "₹8,000 rent on ₹35,000 income — ratio and rule." },
];
for (const c of compositeCases) {
  questions.push({
    id: id("composite"), category: "composite",
    task: { kind: "rentRatio", monthlyRent: c.rent, tenantIncome: c.inc },
    question: `[MATH] ${c.q}`,
    gold: rentToIncomeRatio(c.rent, c.inc).toFixed(4),
  });
}
const compositeEmi = [
  { p: 1_000_000, r: 34, m: 60, q: "A lender offers ₹10,00,000 at 34% p.a. for 60 months. Compute the EMI and flag any rate concerns." },
  { p: 400_000, r: 31, m: 36, q: "₹4,00,000 at 31% for 36 months — EMI plus rate assessment." },
  { p: 700_000, r: 12, m: 84, q: "₹7,00,000 at 12% for 84 months — EMI plus rate assessment." },
  { p: 900_000, r: 45, m: 48, q: "₹9,00,000 at 45% for 48 months — EMI plus rate assessment." },
];
for (const c of compositeEmi) {
  questions.push({
    id: id("composite"), category: "composite",
    task: { kind: "emi", principal: c.p, annualRatePct: c.r, tenureMonths: c.m },
    question: `[MATH] ${c.q}`,
    gold: emi(c.p, c.r, c.m).toFixed(2),
  });
}

const outPath = join(dirname(fileURLToPath(import.meta.url)), "evalset.json");
writeFileSync(outPath, JSON.stringify(questions, null, 2));
console.log(`Wrote ${questions.length} questions → ${outPath}`);
console.log(
  Object.entries(
    questions.reduce<Record<string, number>>((m, q) => ((m[q.category] = (m[q.category] ?? 0) + 1), m), {}),
  ).map(([k, v]) => `${k}: ${v}`).join(", "),
);
