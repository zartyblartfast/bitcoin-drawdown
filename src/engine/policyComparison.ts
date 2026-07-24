import { runDrawdown } from './simulator.js'
import { computePolicyMetrics, type PolicyMetrics } from './policyMetrics.js'
import { signalForPolicy } from './withdrawalPolicy.js'
import type { CycleSignal, DrawdownInput, ProjectionResult, BacktestWindowResult } from './types.js'

export type PolicyId = 'bmri' | 'neutral_arva'

export interface PolicyComparisonPath {
  id: string
  label: string
  monthlyPrices: number[]
  signals: CycleSignal[]
  observedMonths: number
  warnings: string[]
}

export interface PolicyComparisonOptions {
  currentPrice: number
}

export interface PolicyRun {
  policy: PolicyId
  label: string
  /** Exact scenario configuration used by this simulator run. */
  input: DrawdownInput
  source: Pick<PolicyComparisonPath, 'id' | 'label' | 'observedMonths'>
  result: ProjectionResult
  metrics: PolicyMetrics
  warnings: string[]
}

export interface PolicyMetricDeltas {
  first12MonthAverageFiat: number | null
  lowestRolling12MonthAverageFiat: number | null
  cumulativeBtcWithdrawn: number
  finalBtcBalance: number
  observed: Omit<PolicyMetricDeltas, 'observed'>
}

export interface PolicyComparisonResult {
  bmri: PolicyRun
  neutralArva: PolicyRun
  /** Signed BMRI minus neutral-ARVA deltas. No winner is inferred. */
  deltas: PolicyMetricDeltas
}

export function runPolicyComparison(
  input: DrawdownInput,
  path: PolicyComparisonPath,
  options: PolicyComparisonOptions,
): PolicyComparisonResult {
  const bmriResult = runWithSignals(input, path.monthlyPrices, path.signals.map(signal => signalForPolicy('bmri_timed_arva', signal)))
  const neutralResult = runWithSignals(input, path.monthlyPrices, path.signals.map(signal => signalForPolicy('steady_arva', signal)))
  const metricOptions = { observedMonths: path.observedMonths, planningAge: input.planningAge, currentPrice: options.currentPrice }
  const bmriMetrics = computePolicyMetrics(bmriResult.rows, metricOptions)
  const neutralMetrics = computePolicyMetrics(neutralResult.rows, metricOptions)
  const source = { id: path.id, label: path.label, observedMonths: Math.min(path.observedMonths, path.monthlyPrices.length) }
  const sharedWarnings = [...path.warnings]

  return {
    bmri: { policy: 'bmri', label: 'BMRI-timed ARVA', input: { ...input }, source, result: bmriResult, metrics: bmriMetrics, warnings: sharedWarnings },
    neutralArva: { policy: 'neutral_arva', label: 'Steady ARVA', input: { ...input }, source, result: neutralResult, metrics: neutralMetrics, warnings: sharedWarnings },
    deltas: deltas(bmriMetrics, neutralMetrics),
  }
}

/** Run the two policies against the exact simulator inputs retained for one selected backtest window. */
export function runPolicyComparisonForBacktestWindow(
  input: DrawdownInput,
  window: BacktestWindowResult,
  currentPrice: number,
): PolicyComparisonResult {
  if (!window.policyPath) throw new Error(`Backtest window ${window.startLabel} has no retained policy path.`)
  return runPolicyComparison(input, {
    id: window.startLabel,
    label: window.startLabel,
    monthlyPrices: window.policyPath.monthlyPrices,
    signals: window.policyPath.signals,
    observedMonths: window.observedMonths,
    warnings: window.result.warnings,
  }, { currentPrice })
}

function runWithSignals(input: DrawdownInput, prices: number[], signals: CycleSignal[]): ProjectionResult {
  let offset = 0
  const fallback = signals.at(-1) ?? signalForPolicy('steady_arva', { regime: 'neutral', multiplier: 1, source: 'No signal rows supplied.' })
  return runDrawdown(input, prices, () => signals[offset++] ?? fallback)
}

function deltas(bmri: PolicyMetrics, neutral: PolicyMetrics): PolicyMetricDeltas {
  const slice = (left: PolicyMetrics['full'], right: PolicyMetrics['full']) => ({
    first12MonthAverageFiat: subtract(left.first12MonthAverageFiat, right.first12MonthAverageFiat),
    lowestRolling12MonthAverageFiat: subtract(left.lowestRolling12MonthAverageFiat, right.lowestRolling12MonthAverageFiat),
    cumulativeBtcWithdrawn: left.cumulativeBtcWithdrawn - right.cumulativeBtcWithdrawn,
    finalBtcBalance: left.finalBtcBalance - right.finalBtcBalance,
  })
  return { ...slice(bmri.full, neutral.full), observed: slice(bmri.observed, neutral.observed) }
}

function subtract(left: number | null, right: number | null): number | null {
  return left === null || right === null ? null : left - right
}
