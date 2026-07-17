/**
 * Data Scientist Agent — calibration + selective prediction (Tier 1 #7).
 *
 * Literature grounding (see README references):
 *  - Guo et al. 2017, "On Calibration of Modern Neural Networks" (ECE, reliability diagrams)
 *  - Geifman & El-Yaniv 2017, "Selective Prediction" (risk-coverage curves)
 *  - Kadavath et al. 2022, "Language Models (Mostly) Know What They Know" (verbalized confidence)
 */

export interface EvalOutcome {
  questionId: string;
  confidence: number; // model's stated confidence in [0,1]
  correct: boolean; // graded against gold answer
  abstained: boolean;
  hasCitation: boolean;
}

export interface ReliabilityBin {
  lo: number;
  hi: number;
  count: number;
  meanConfidence: number;
  accuracy: number;
}

export interface RiskCoveragePoint {
  threshold: number;
  coverage: number; // fraction of questions answered
  risk: number; // error rate among answered
  accuracy: number; // 1 - risk
}

/** Brier score: mean (confidence − correctness)². Lower is better. */
export function brierScore(outcomes: readonly EvalOutcome[]): number {
  const answered = outcomes.filter((o) => !o.abstained);
  if (answered.length === 0) return NaN;
  const sum = answered.reduce((s, o) => s + (o.confidence - (o.correct ? 1 : 0)) ** 2, 0);
  return round4(sum / answered.length);
}

/** Expected Calibration Error over `bins` equal-width confidence bins. */
export function expectedCalibrationError(outcomes: readonly EvalOutcome[], bins = 10): number {
  const rel = reliabilityBins(outcomes, bins);
  const n = rel.reduce((s, b) => s + b.count, 0);
  if (n === 0) return NaN;
  const ece = rel.reduce((s, b) => s + (b.count / n) * Math.abs(b.accuracy - b.meanConfidence), 0);
  return round4(ece);
}

export function reliabilityBins(outcomes: readonly EvalOutcome[], bins = 10): ReliabilityBin[] {
  const answered = outcomes.filter((o) => !o.abstained);
  const result: ReliabilityBin[] = [];
  for (let i = 0; i < bins; i++) {
    const lo = i / bins;
    const hi = (i + 1) / bins;
    const inBin = answered.filter((o) => o.confidence > lo - 1e-12 && o.confidence <= hi || (i === 0 && o.confidence === 0));
    const count = inBin.length;
    result.push({
      lo: round4(lo),
      hi: round4(hi),
      count,
      meanConfidence: count ? round4(inBin.reduce((s, o) => s + o.confidence, 0) / count) : 0,
      accuracy: count ? round4(inBin.filter((o) => o.correct).length / count) : 0,
    });
  }
  return result;
}

/**
 * Risk-coverage curve: sweep abstention thresholds; at each, report what
 * fraction of questions the system still answers and how accurate it is.
 */
export function riskCoverageCurve(
  outcomes: readonly EvalOutcome[],
  thresholds: readonly number[] = Array.from({ length: 21 }, (_, i) => i / 20),
): RiskCoveragePoint[] {
  if (outcomes.length === 0) return [];
  return thresholds.map((t) => {
    const answered = outcomes.filter((o) => o.confidence >= t);
    const coverage = round4(answered.length / outcomes.length);
    const correct = answered.filter((o) => o.correct).length;
    const accuracy = answered.length ? round4(correct / answered.length) : 1;
    return { threshold: round4(t), coverage, risk: round4(1 - accuracy), accuracy };
  });
}

/**
 * Choose the operating threshold: the lowest threshold whose answered-set
 * accuracy meets `targetAccuracy` (maximizes coverage subject to accuracy).
 */
export function chooseThreshold(curve: readonly RiskCoveragePoint[], targetAccuracy: number): RiskCoveragePoint | null {
  const eligible = curve.filter((p) => p.accuracy >= targetAccuracy && p.coverage > 0);
  if (eligible.length === 0) return null;
  return eligible.reduce((best, p) => (p.coverage > best.coverage ? p : best));
}

export const ABSTENTION_MESSAGE =
  "I don't have enough confidence to answer this reliably. Rather than guess, FinGuard abstains — please consult the cited source or a qualified professional.";

function round4(x: number): number { return Math.round(x * 10000) / 10000; }
