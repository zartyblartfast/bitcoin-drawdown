/**
 * Policy-comparison measurements for ARVA simulations.
 *
 * Dollar results use a supplied current price when comparing paths, so rebased
 * historical price levels and modelled price tails cannot dominate the verdict.
 * Full-horizon and observed-only measurements remain separate by construction.
 */

import { SATS_PER_BTC, type ProjectionRow } from './types.js'

export type DepletionStatus = 'intact' | 'on_target_amortization' | 'materially_early_depletion' | 'mixed_across_windows'

export interface PolicyMetricSlice {
  /** Mean recommendation over the first complete 12 simulated months, or null when unavailable. */
  first12MonthAverageBtc: number | null
  first12MonthAverageFiat: number | null
  /** Lowest mean across complete, consecutive 12-month periods; never a partial-year proxy. */
  lowestRolling12MonthAverageFiat: number | null
  medianMonthlyBtc: number | null
  medianMonthlyFiatAtCurrentPrice: number | null
  reducedMonths: number
  fullyDeferredMonths: number
  longestReducedOrDeferredRun: number
  /** BTC subsequently scheduled above ARVA after a prior positive deferral. */
  recoveredDeferredBtc: number
  cumulativeBtcWithdrawn: number
  finalBtcBalance: number
  depletionAgeFraction: number | null
  depletionStatus: DepletionStatus
  /** Coefficient of variation (population standard deviation / mean) of non-zero current-price income only. */
  incomeVariabilityCoefficient: number | null
  /** True when this slice contains rows beyond the declared observed boundary. */
  includesModelledTail: boolean
  monthsMeasured: number
}

export interface PolicyMetrics {
  /** Number of leading result rows sourced from observed market history. */
  observedMonths: number
  observed: PolicyMetricSlice
  full: PolicyMetricSlice
}

export interface PolicyMetricsOptions {
  observedMonths: number
  planningAge: number
  currentPrice: number
  /** Product's established on-target margin. Defaults to 12 months. */
  onTargetMarginMonths?: number
}

export function computePolicyMetrics(rows: ProjectionRow[], options: PolicyMetricsOptions): PolicyMetrics {
  const observedCount = Math.max(0, Math.min(rows.length, Math.floor(options.observedMonths)))
  return {
    observedMonths: observedCount,
    observed: measure(rows.slice(0, observedCount), false, options),
    full: measure(rows, rows.length > observedCount, options),
  }
}

function measure(rows: ProjectionRow[], includesModelledTail: boolean, options: PolicyMetricsOptions): PolicyMetricSlice {
  const btcWithdrawnSats = rows.reduce((sum, row) => sum + toSats(row.recommendedBtc), 0)
  const currentPriceIncome = rows.map(row => row.recommendedBtc * options.currentPrice)
  const firstTwelve = rows.slice(0, 12)
  const first12Complete = firstTwelve.length === 12
  const rollingTwelve = completeRollingAverages(currentPriceIncome)
  const nonZeroIncome = currentPriceIncome.filter(value => value > 0)
  const finalRow = rows.at(-1)
  const depletionAgeFraction = rows.find(row => row.depleted)?.ageFraction ?? null

  return {
    first12MonthAverageBtc: first12Complete ? fromSats(firstTwelve.reduce((sum, row) => sum + toSats(row.recommendedBtc), 0)) / 12 : null,
    first12MonthAverageFiat: first12Complete ? average(currentPriceIncome.slice(0, 12)) : null,
    lowestRolling12MonthAverageFiat: rollingTwelve.length > 0 ? Math.min(...rollingTwelve) : null,
    medianMonthlyBtc: rows.length > 0 ? median(rows.map(row => row.recommendedBtc)) : null,
    medianMonthlyFiatAtCurrentPrice: rows.length > 0 ? median(currentPriceIncome) : null,
    reducedMonths: rows.filter(row => row.cycleMultiplier < 1).length,
    fullyDeferredMonths: rows.filter(row => row.recommendedBtc === 0 && row.startBtc > 0).length,
    longestReducedOrDeferredRun: longestReducedRun(rows),
    recoveredDeferredBtc: recoveredDeferredBtc(rows),
    cumulativeBtcWithdrawn: fromSats(btcWithdrawnSats),
    finalBtcBalance: finalRow?.endBtc ?? 0,
    depletionAgeFraction,
    depletionStatus: classifyDepletion(depletionAgeFraction, finalRow?.endBtc ?? 0, options),
    incomeVariabilityCoefficient: coefficientOfVariation(nonZeroIncome),
    includesModelledTail,
    monthsMeasured: rows.length,
  }
}

function completeRollingAverages(values: number[]): number[] {
  if (values.length < 12) return []
  const averages: number[] = []
  for (let start = 0; start <= values.length - 12; start++) averages.push(average(values.slice(start, start + 12)))
  return averages
}

function longestReducedRun(rows: ProjectionRow[]): number {
  let longest = 0
  let run = 0
  for (const row of rows) {
    if (row.cycleMultiplier < 1 || (row.recommendedBtc === 0 && row.startBtc > 0)) {
      run++
      longest = Math.max(longest, run)
    } else {
      run = 0
    }
  }
  return longest
}

function recoveredDeferredBtc(rows: ProjectionRow[]): number {
  let outstandingSats = 0
  let recoveredSats = 0
  for (const row of rows) {
    const deferredSats = toSats(row.deferredBtc)
    if (deferredSats > 0) {
      outstandingSats += deferredSats
      continue
    }
    const aboveArvaSats = Math.max(0, toSats(row.recommendedBtc) - toSats(row.arvaTargetBtc))
    const recovery = Math.min(outstandingSats, aboveArvaSats)
    recoveredSats += recovery
    outstandingSats -= recovery
  }
  return fromSats(recoveredSats)
}

function classifyDepletion(depletionAgeFraction: number | null, finalBtcBalance: number, options: PolicyMetricsOptions): DepletionStatus {
  if (depletionAgeFraction === null || finalBtcBalance > 0) return 'intact'
  const marginMonths = options.onTargetMarginMonths ?? 12
  return depletionAgeFraction >= options.planningAge - marginMonths / 12
    ? 'on_target_amortization'
    : 'materially_early_depletion'
}

function coefficientOfVariation(values: number[]): number | null {
  if (values.length === 0) return null
  const mean = average(values)
  if (mean === 0) return null
  const variance = average(values.map(value => (value - mean) ** 2))
  return Math.sqrt(variance) / mean
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function toSats(btc: number): number {
  return Math.round(btc * SATS_PER_BTC)
}

function fromSats(sats: number): number {
  return sats / SATS_PER_BTC
}
