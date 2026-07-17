/**
 * Financial Analyst Agent — the deterministic math layer (Tier 1, Guardrail #1).
 *
 * DISCIPLINE: The LLM NEVER calculates. Every number in FinGuard comes from
 * this module. Every function is pure, unit-tested, and returns a typed
 * result. If required data is missing, functions throw MissingDataError —
 * the system says "I don't have that" instead of estimating.
 */

// ── Constants (no magic numbers) ──────────────────────────────────────────
export const MONTHS_PER_YEAR = 12;
export const PERCENT = 100;
/** RBI fair-practice heuristic: rates above this vs. market flag as predatory. */
export const PREDATORY_RATE_THRESHOLD_ANNUAL_PCT = 30;
/** Common affordability heuristic: rent above this share of income is a red flag. */
export const RENT_TO_INCOME_RED_FLAG_RATIO = 0.4;
/** Debt-service ratio above which household debt burden is considered high. */
export const HIGH_DEBT_SERVICE_RATIO = 0.5;

// ── Errors ────────────────────────────────────────────────────────────────
export class MissingDataError extends Error {
  constructor(public readonly field: string) {
    super(`Missing required data: ${field}. FinGuard does not estimate.`);
    this.name = "MissingDataError";
  }
}

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}

// ── Types ─────────────────────────────────────────────────────────────────
export interface Loan {
  id: string;
  name: string;
  principalOutstanding: number; // ₹
  annualRatePct: number; // e.g. 11.5 means 11.5% p.a.
  emiMonthly: number; // ₹
}

export interface Asset {
  id: string;
  name: string;
  value: number; // ₹, last appraised
}

export interface PayoffStep {
  loanId: string;
  month: number; // 1-indexed month at which this loan is cleared
  interestPaid: number;
}

export interface PayoffPlan {
  strategy: "avalanche" | "snowball";
  totalMonths: number;
  totalInterestPaid: number;
  order: PayoffStep[];
}

// ── Guards ────────────────────────────────────────────────────────────────
function requireFinite(value: number | undefined | null, field: string): number {
  if (value === undefined || value === null || Number.isNaN(value)) {
    throw new MissingDataError(field);
  }
  if (!Number.isFinite(value)) throw new InvalidInputError(`${field} must be finite`);
  return value;
}

function requireNonNegative(value: number, field: string): number {
  if (value < 0) throw new InvalidInputError(`${field} must be >= 0, got ${value}`);
  return value;
}

// ── Core calculations ─────────────────────────────────────────────────────

/** Standard EMI formula: P·r·(1+r)^n / ((1+r)^n − 1), r = monthly rate. */
export function emi(principal: number, annualRatePct: number, tenureMonths: number): number {
  const p = requireNonNegative(requireFinite(principal, "principal"), "principal");
  const rate = requireNonNegative(requireFinite(annualRatePct, "annualRatePct"), "annualRatePct");
  const n = requireFinite(tenureMonths, "tenureMonths");
  if (!Number.isInteger(n) || n <= 0) throw new InvalidInputError("tenureMonths must be a positive integer");
  const r = rate / PERCENT / MONTHS_PER_YEAR;
  if (r === 0) return round2(p / n);
  const factor = Math.pow(1 + r, n);
  return round2((p * r * factor) / (factor - 1));
}

/** Debt-service ratio: total monthly EMIs / monthly income. */
export function debtServiceRatio(loans: readonly Loan[], monthlyIncome: number): number {
  const income = requireFinite(monthlyIncome, "monthlyIncome");
  if (income <= 0) throw new InvalidInputError("monthlyIncome must be > 0");
  const totalEmi = loans.reduce((s, l) => s + requireNonNegative(requireFinite(l.emiMonthly, `loan ${l.id} emiMonthly`), "emiMonthly"), 0);
  return round4(totalEmi / income);
}

/** Net worth = assets − liabilities (outstanding principals). */
export function netWorth(assets: readonly Asset[], loans: readonly Loan[]): number {
  const a = assets.reduce((s, x) => s + requireNonNegative(requireFinite(x.value, `asset ${x.id} value`), "value"), 0);
  const l = loans.reduce((s, x) => s + requireNonNegative(requireFinite(x.principalOutstanding, `loan ${x.id} principal`), "principal"), 0);
  return round2(a - l);
}

/** Rent-to-income ratio for tenant-affordability screening. */
export function rentToIncomeRatio(monthlyRent: number, tenantMonthlyIncome: number): number {
  const rent = requireNonNegative(requireFinite(monthlyRent, "monthlyRent"), "monthlyRent");
  const income = requireFinite(tenantMonthlyIncome, "tenantMonthlyIncome");
  if (income <= 0) throw new InvalidInputError("tenantMonthlyIncome must be > 0");
  return round4(rent / income);
}

/**
 * Debt payoff simulator. Simulates month-by-month amortization with a fixed
 * extra budget applied to one focus loan at a time.
 * - avalanche: highest interest rate first (minimizes total interest)
 * - snowball: smallest balance first (fastest psychological wins)
 */
export function simulatePayoff(
  loans: readonly Loan[],
  extraMonthlyBudget: number,
  strategy: "avalanche" | "snowball",
  maxMonths = 600,
): PayoffPlan {
  if (loans.length === 0) throw new MissingDataError("loans");
  const extra = requireNonNegative(requireFinite(extraMonthlyBudget, "extraMonthlyBudget"), "extraMonthlyBudget");

  interface Live { id: string; balance: number; monthlyRate: number; emi: number; interestPaid: number }
  const live: Live[] = loans.map((l) => ({
    id: l.id,
    balance: requireNonNegative(requireFinite(l.principalOutstanding, `loan ${l.id} principal`), "principal"),
    monthlyRate: requireNonNegative(requireFinite(l.annualRatePct, `loan ${l.id} rate`), "rate") / PERCENT / MONTHS_PER_YEAR,
    emi: requireNonNegative(requireFinite(l.emiMonthly, `loan ${l.id} emi`), "emi"),
    interestPaid: 0,
  }));

  // Feasibility: EMI must exceed first-month interest for every loan.
  for (const l of live) {
    if (l.balance > 0 && l.emi <= l.balance * l.monthlyRate && extra === 0) {
      throw new InvalidInputError(`Loan ${l.id}: EMI does not cover interest; balance would grow forever`);
    }
  }

  const rank = (a: Live, b: Live) =>
    strategy === "avalanche" ? b.monthlyRate - a.monthlyRate : a.balance - b.balance;

  const order: PayoffStep[] = [];
  let month = 0;
  while (live.some((l) => l.balance > 0)) {
    month++;
    if (month > maxMonths) throw new InvalidInputError(`Payoff exceeds ${maxMonths} months; plan infeasible`);
    const open = live.filter((l) => l.balance > 0).sort(rank);
    const focus = open[0];
    for (const l of open) {
      const interest = l.balance * l.monthlyRate;
      l.interestPaid += interest;
      let payment = l.emi + (l === focus ? extra : 0);
      payment = Math.min(payment, l.balance + interest);
      l.balance = l.balance + interest - payment;
      if (l.balance < 0.005) {
        l.balance = 0;
        order.push({ loanId: l.id, month, interestPaid: round2(l.interestPaid) });
      }
    }
  }
  return {
    strategy,
    totalMonths: month,
    totalInterestPaid: round2(live.reduce((s, l) => s + l.interestPaid, 0)),
    order,
  };
}

/** Stress test: what happens to debt-service ratio if income drops by pct. */
export function stressTestIncomeDrop(
  loans: readonly Loan[],
  monthlyIncome: number,
  dropPct: number,
): { newIncome: number; newRatio: number; breachesHighBurden: boolean } {
  const drop = requireFinite(dropPct, "dropPct");
  if (drop < 0 || drop > PERCENT) throw new InvalidInputError("dropPct must be within 0–100");
  const newIncome = round2(monthlyIncome * (1 - drop / PERCENT));
  if (newIncome <= 0) {
    return { newIncome, newRatio: Number.POSITIVE_INFINITY, breachesHighBurden: true };
  }
  const newRatio = debtServiceRatio(loans, newIncome);
  return { newIncome, newRatio, breachesHighBurden: newRatio > HIGH_DEBT_SERVICE_RATIO };
}

// ── Rounding helpers (money to paise, ratios to 4 dp) ────────────────────
export function round2(x: number): number { return Math.round(x * 100) / 100; }
export function round4(x: number): number { return Math.round(x * 10000) / 10000; }
