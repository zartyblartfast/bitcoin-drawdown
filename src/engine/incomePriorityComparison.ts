import { runDrawdown, type ReviewProjectionContext } from './simulator.js'
import { runForwardPlan } from './forwardPlan.js'
import { computePolicyMetrics, type PolicyMetricSlice } from './policyMetrics.js'
import { detectTailCollapse } from './incomeShape.js'
import type { BacktestResult, CycleConfig, DrawdownInput } from './types.js'
import type { MeanReversionIndex } from '../services/bitcoin-card/types.js'
import { signalForPolicy } from './withdrawalPolicy.js'
import type { WithdrawalPolicy } from './planBundle.js'

export type IncomePriorityId = 'later' | 'even' | 'early'

export interface IncomePriorityHistoricalSummary {
  sampleCount: number
  /** Current-price-equivalent monthly income across the selected historical windows. */
  firstYearFiatMonthly: { p25: number; median: number; p75: number }
  /** Median of each selected window's complete rolling-12 low, when available. */
  lowestRolling12MonthIncome: number | null
  /** Share of selected full-horizon windows that meet the existing tail-collapse detector. */
  tailCollapseIncidence: { affectedWindows: number; totalWindows: number }
}

export interface IncomePriorityIllustration {
  /** One stitched forward path; visibly modelled in the view. */
  finalYearFiatMonthly: number
  /** Remaining BTC after the first twelve scheduled months, before later ARVA recalculation. */
  remainingBtcAfterFirstYear: number
  metrics: PolicyMetricSlice
  tailCollapse: boolean
}

export interface IncomePriorityCase {
  id: IncomePriorityId
  label: string
  planningDiscountPct: number
  historical: IncomePriorityHistoricalSummary
  illustration: IncomePriorityIllustration
}

export interface IncomePriorityComparisonResult {
  priorities: {
    later: IncomePriorityCase
    even: IncomePriorityCase
    early: IncomePriorityCase
  }
}

export interface IncomePriorityComparisonOptions {
  /** Existing selected windows; their retained paths are replayed without reselection. */
  backtest: BacktestResult
  /** Same live data and deterministic construction used by the existing forward illustration. */
  bmriData: MeanReversionIndex
  currentPrice: number
  seed?: number
  config?: CycleConfig
  blockMonths?: number
  reviewContext?: ReviewProjectionContext
  policy?: WithdrawalPolicy
}

const PRIORITIES: readonly Pick<IncomePriorityCase, 'id' | 'label' | 'planningDiscountPct'>[] = [
  { id: 'later', label: 'More income later', planningDiscountPct: 5 },
  { id: 'even', label: 'Even', planningDiscountPct: 10 },
  { id: 'early', label: 'More income early', planningDiscountPct: 15 },
]

/**
 * Runs the existing engines with cloned input for the three existing income-shape
 * budgeting rates. The active input, plan bundle, profile and review context are
 * read-only inputs: only the cloned planningDiscountPct differs per case.
 */
export function runIncomePriorityComparison(
  input: DrawdownInput,
  options: IncomePriorityComparisonOptions,
): IncomePriorityComparisonResult {
  const cases = PRIORITIES.map(priority => runPriority(input, priority, options))
  return {
    priorities: {
      later: cases[0]!,
      even: cases[1]!,
      early: cases[2]!,
    },
  }
}

function runPriority(
  input: DrawdownInput,
  priority: Pick<IncomePriorityCase, 'id' | 'label' | 'planningDiscountPct'>,
  options: IncomePriorityComparisonOptions,
): IncomePriorityCase {
  const priorityInput: DrawdownInput = { ...input, planningDiscountPct: priority.planningDiscountPct }
  const policy = options.policy ?? 'bmri_timed_arva'
  const historicalSlices: PolicyMetricSlice[] = []
  let affectedWindows = 0
  let totalWindows = 0

  for (const window of options.backtest.windows) {
    if (!window.policyPath) continue
    const prices = [...window.policyPath.monthlyPrices]
    const signals = window.policyPath.signals.map(signal => signalForPolicy(policy, signal))
    let offset = 0
    const result = runDrawdown(priorityInput, prices, () => signals[offset++] ?? signals.at(-1)!)
    const metrics = computePolicyMetrics(result.rows, {
      observedMonths: window.observedMonths,
      planningAge: priorityInput.planningAge,
      currentPrice: options.currentPrice,
    })
    historicalSlices.push(metrics.observed)
    totalWindows++
    if (detectTailCollapse(result.rows.map(row => row.actualFiat), result.rows.length)) affectedWindows++
  }

  const forward = runForwardPlan(
    priorityInput,
    options.bmriData,
    options.seed ?? 42,
    options.config,
    options.blockMonths,
    options.reviewContext,
    { policy },
  )
  const rows = forward.stitched.rows
  const forwardMetrics = computePolicyMetrics(rows, {
    observedMonths: 0,
    planningAge: priorityInput.planningAge,
    currentPrice: options.currentPrice,
  }).full

  return {
    ...priority,
    historical: summarizeHistorical(historicalSlices, affectedWindows, totalWindows),
    illustration: {
      finalYearFiatMonthly: mean(rows.slice(-12).map(row => row.actualFiat)),
      remainingBtcAfterFirstYear: rows[Math.min(rows.length, 12) - 1]?.endBtc ?? priorityInput.btcBalance,
      metrics: forwardMetrics,
      tailCollapse: detectTailCollapse(rows.map(row => row.actualFiat), rows.length) !== null,
    },
  }
}

function summarizeHistorical(
  slices: PolicyMetricSlice[],
  affectedWindows: number,
  totalWindows: number,
): IncomePriorityHistoricalSummary {
  const firstYear = slices.flatMap(slice => slice.first12MonthAverageFiat === null ? [] : [slice.first12MonthAverageFiat])
  const lowestRolling = slices.flatMap(slice => slice.lowestRolling12MonthAverageFiat === null ? [] : [slice.lowestRolling12MonthAverageFiat])
  return {
    sampleCount: firstYear.length,
    firstYearFiatMonthly: {
      p25: percentile(firstYear, 0.25),
      median: percentile(firstYear, 0.5),
      p75: percentile(firstYear, 0.75),
    },
    lowestRolling12MonthIncome: lowestRolling.length > 0 ? percentile(lowestRolling, 0.5) : null,
    tailCollapseIncidence: { affectedWindows, totalWindows },
  }
}

function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = (sorted.length - 1) * fraction
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (index - lower)
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length
}
