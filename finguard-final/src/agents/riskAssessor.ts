/**
 * Risk Assessor Agent — deterministic rule-based flags.
 * Reuses the anomaly-detection pattern from the cybersecurity project:
 * every flag carries the rule ID, the measured value, and the threshold,
 * so the LLM can only *explain* a flag, never invent one.
 */
import {
  Loan,
  PREDATORY_RATE_THRESHOLD_ANNUAL_PCT,
  RENT_TO_INCOME_RED_FLAG_RATIO,
  HIGH_DEBT_SERVICE_RATIO,
  rentToIncomeRatio,
  debtServiceRatio,
} from "./financialAnalyst.js";

export interface RiskFlag {
  ruleId: string;
  severity: "info" | "warning" | "critical";
  measured: number;
  threshold: number;
  message: string;
}

export function assessLoanRate(loan: Loan): RiskFlag | null {
  if (loan.annualRatePct > PREDATORY_RATE_THRESHOLD_ANNUAL_PCT) {
    return {
      ruleId: "RATE-001-PREDATORY",
      severity: "critical",
      measured: loan.annualRatePct,
      threshold: PREDATORY_RATE_THRESHOLD_ANNUAL_PCT,
      message: `Loan "${loan.name}" charges ${loan.annualRatePct}% p.a., above the ${PREDATORY_RATE_THRESHOLD_ANNUAL_PCT}% predatory-rate threshold.`,
    };
  }
  return null;
}

export function assessTenantAffordability(monthlyRent: number, tenantIncome: number): RiskFlag | null {
  const ratio = rentToIncomeRatio(monthlyRent, tenantIncome);
  if (ratio > RENT_TO_INCOME_RED_FLAG_RATIO) {
    return {
      ruleId: "TENANT-001-AFFORDABILITY",
      severity: "warning",
      measured: ratio,
      threshold: RENT_TO_INCOME_RED_FLAG_RATIO,
      message: `Rent is ${(ratio * 100).toFixed(1)}% of tenant income — above the ${RENT_TO_INCOME_RED_FLAG_RATIO * 100}% red-flag line. Elevated default risk.`,
    };
  }
  return null;
}

export function assessDebtBurden(loans: readonly Loan[], monthlyIncome: number): RiskFlag | null {
  const ratio = debtServiceRatio(loans, monthlyIncome);
  if (ratio > HIGH_DEBT_SERVICE_RATIO) {
    return {
      ruleId: "DEBT-001-BURDEN",
      severity: "critical",
      measured: ratio,
      threshold: HIGH_DEBT_SERVICE_RATIO,
      message: `EMIs consume ${(ratio * 100).toFixed(1)}% of income — above the ${HIGH_DEBT_SERVICE_RATIO * 100}% high-burden line.`,
    };
  }
  return null;
}
