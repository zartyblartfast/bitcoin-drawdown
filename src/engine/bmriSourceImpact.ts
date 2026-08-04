import { computeCycleSignal, regimeFromBmri } from './cycleSignal.js'
import { runDrawdown } from './simulator.js'
import type { DrawdownInput, ProjectionResult } from './types.js'

export interface BmriSourceImpactMetrics {
  reducedOrDeferredMonths: number
  zeroWithdrawalMonths: number
  lowestRolling12MonthIncome: number
  cumulativeBtcWithdrawn: number
  finalBtc: number
  difficultMonthIncome: number
}

export interface BmriSourceImpactRun {
  result: ProjectionResult
  liteIndexes: number[]
  metrics: BmriSourceImpactMetrics
}

export interface BmriSourceImpactResult {
  incumbent: BmriSourceImpactRun
  independent: BmriSourceImpactRun
  monthlyRegimeAgreement: number
  monthlyMultiplierAgreement: number
  classification: 'identity_or_negligible' | 'trade_off' | 'material_change'
}

export interface DatedBmriLitePoint {
  date: string
  price: number
  liteIndex: number
}

export interface AlignedBmriLiteMonths {
  dates: string[]
  /** Prices retained from the independent source solely as the fixed neutral path. */
  prices: number[]
  incumbentLiteIndexes: number[]
  independentLiteIndexes: number[]
  excludedIncumbentDays: number
  excludedIndependentDays: number
}

/** Source-level drift over exact shared daily observations. Kept separate from the policy-impact run. */
export interface BmriLiteSourceDrift {
  overlapDays: number
  excludedIndependentDays: number
  excludedIncumbentDays: number
  meanAbsoluteDifference: number
  medianAbsoluteDifference: number
  p95AbsoluteDifference: number
  maxAbsoluteDifference: number
  correlation: number | null
  currentDifference: number
  thresholdAgreement: { agreements: number; comparisons: number; rate: number }
}

export interface CompleteBmriLiteMonths {
  dates: string[]
  prices: number[]
  incumbentLiteIndexes: number[]
  independentLiteIndexes: number[]
  excludedInProgressMonth: string | null
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)]!
}

function correlation(left: number[], right: number[]): number | null {
  if (left.length < 2) return null
  const meanLeft = left.reduce((sum, value) => sum + value, 0) / left.length
  const meanRight = right.reduce((sum, value) => sum + value, 0) / right.length
  const numerator = left.reduce((sum, value, index) => sum + (value - meanLeft) * (right[index]! - meanRight), 0)
  const leftVariance = left.reduce((sum, value) => sum + (value - meanLeft) ** 2, 0)
  const rightVariance = right.reduce((sum, value) => sum + (value - meanRight) ** 2, 0)
  return leftVariance === 0 || rightVariance === 0 ? null : numerator / Math.sqrt(leftVariance * rightVariance)
}

/**
 * Reports source drift without running the withdrawal policy. It only intersects
 * exact shared days; unshared observations are counted rather than padded.
 */
export function compareBmriLiteSourceDrift(
  independent: DatedBmriLitePoint[],
  incumbent: DatedBmriLitePoint[],
  thresholds: number[],
): BmriLiteSourceDrift {
  const incumbentByDate = new Map(incumbent.map(point => [point.date, point.liteIndex]))
  const overlap = independent
    .filter(point => incumbentByDate.has(point.date))
    .map(point => ({ date: point.date, independent: point.liteIndex, incumbent: incumbentByDate.get(point.date)! }))
    .sort((left, right) => left.date.localeCompare(right.date))
  if (!overlap.length) throw new Error('BMRI-lite histories have no exact shared daily observations')

  const differences = overlap.map(point => Math.abs(point.independent - point.incumbent))
  let agreements = 0
  for (const threshold of thresholds) {
    for (const point of overlap) {
      if ((point.independent >= threshold) === (point.incumbent >= threshold)) agreements++
    }
  }
  const comparisons = overlap.length * thresholds.length
  const latest = overlap.at(-1)!
  return {
    overlapDays: overlap.length,
    excludedIndependentDays: independent.length - overlap.length,
    excludedIncumbentDays: incumbent.length - overlap.length,
    meanAbsoluteDifference: differences.reduce((sum, value) => sum + value, 0) / differences.length,
    medianAbsoluteDifference: quantile(differences, 0.5),
    p95AbsoluteDifference: quantile(differences, 0.95),
    maxAbsoluteDifference: Math.max(...differences),
    correlation: correlation(overlap.map(point => point.independent), overlap.map(point => point.incumbent)),
    currentDifference: latest.independent - latest.incumbent,
    thresholdAgreement: { agreements, comparisons, rate: comparisons ? agreements / comparisons : 1 },
  }
}

/**
 * Matches exact shared daily observations first, then takes the last shared day
 * of each calendar month. This prevents two differently dated month-end values
 * from being treated as if they were one aligned observation.
 */
export function alignBmriLiteHistoriesToMonthEnd(
  independent: DatedBmriLitePoint[],
  incumbent: DatedBmriLitePoint[],
): AlignedBmriLiteMonths {
  const incumbentByDate = new Map(incumbent.map(point => [point.date, point]))
  const shared = independent
    .filter(point => incumbentByDate.has(point.date))
    .map(point => ({ independent: point, incumbent: incumbentByDate.get(point.date)! }))
    .sort((left, right) => left.independent.date.localeCompare(right.independent.date))
  if (!shared.length) throw new Error('BMRI-lite histories have no exact shared daily observations')
  const finalSharedDayByMonth = new Map<string, typeof shared[number]>()
  for (const point of shared) finalSharedDayByMonth.set(point.independent.date.slice(0, 7), point)
  const monthly = [...finalSharedDayByMonth.values()]

  return {
    dates: monthly.map(point => point.independent.date),
    prices: monthly.map(point => point.independent.price),
    incumbentLiteIndexes: monthly.map(point => point.incumbent.liteIndex),
    independentLiteIndexes: monthly.map(point => point.independent.liteIndex),
    excludedIncumbentDays: incumbent.length - shared.length,
    excludedIndependentDays: independent.length - shared.length,
  }
}

/** Selects the latest complete calendar months; the capture's calendar month is never treated as complete. */
export function selectLatestCompleteAlignedMonths(
  aligned: AlignedBmriLiteMonths,
  capturedAt: string,
  months: number,
): CompleteBmriLiteMonths {
  if (!/^\d{4}-\d{2}/.test(capturedAt)) throw new Error('BMRI source capture timestamp must begin with YYYY-MM')
  if (!Number.isInteger(months) || months < 1) throw new Error('BMRI source month count must be a positive integer')
  const captureMonth = capturedAt.slice(0, 7)
  const completeCount = aligned.dates.findIndex(date => date.slice(0, 7) >= captureMonth)
  const available = completeCount === -1 ? aligned.dates.length : completeCount
  if (available < months) throw new Error(`Need ${months} complete aligned observed months; found ${available}`)
  const start = available - months
  return {
    dates: aligned.dates.slice(start, available),
    prices: aligned.prices.slice(start, available),
    incumbentLiteIndexes: aligned.incumbentLiteIndexes.slice(start, available),
    independentLiteIndexes: aligned.independentLiteIndexes.slice(start, available),
    excludedInProgressMonth: aligned.dates.some(date => date.slice(0, 7) === captureMonth) ? captureMonth : null,
  }
}

function run(input: DrawdownInput, monthlyPrices: number[], liteIndexes: number[]): BmriSourceImpactRun {
  let offset = 0
  const fallback = liteIndexes.at(-1) ?? 50
  const result = runDrawdown(input, monthlyPrices, () => {
    const liteIndex = liteIndexes[offset++] ?? fallback
    const signal = computeCycleSignal(liteIndex, 'neutral')
    signal.regime = regimeFromBmri(liteIndex)
    return signal
  })
  return { result, liteIndexes, metrics: metricsFor(result) }
}

function metricsFor(result: ProjectionResult): BmriSourceImpactMetrics {
  const incomes = result.rows.map(row => row.actualFiat)
  const rolling = incomes.length < 12 ? incomes : incomes.slice(11).map((_value, index) => incomes.slice(index, index + 12).reduce((sum, value) => sum + value, 0) / 12)
  return {
    reducedOrDeferredMonths: result.rows.filter(row => row.cycleMultiplier < 1).length,
    zeroWithdrawalMonths: result.rows.filter(row => row.actualBtc === 0).length,
    lowestRolling12MonthIncome: rolling.length ? Math.min(...rolling) : 0,
    cumulativeBtcWithdrawn: result.summary.totalBtcWithdrawn,
    finalBtc: result.summary.finalBtcBalance,
    difficultMonthIncome: incomes.length ? Math.min(...incomes) : 0,
  }
}

export function runBmriSourceImpact(
  input: DrawdownInput,
  monthlyPrices: number[],
  incumbentLiteIndexes: number[],
  independentLiteIndexes: number[],
): BmriSourceImpactResult {
  const incumbent = run(input, monthlyPrices, incumbentLiteIndexes)
  const independent = run(input, monthlyPrices, independentLiteIndexes)
  const months = Math.min(incumbent.result.rows.length, independent.result.rows.length)
  const regimeMatches = incumbent.result.rows.slice(0, months).filter((row, index) => row.cycleRegime === independent.result.rows[index]!.cycleRegime).length
  const multiplierMatches = incumbent.result.rows.slice(0, months).filter((row, index) => row.cycleMultiplier === independent.result.rows[index]!.cycleMultiplier).length
  const monthlyMultiplierAgreement = months ? multiplierMatches / months : 1
  const sameOutcomes = incumbent.metrics.cumulativeBtcWithdrawn === independent.metrics.cumulativeBtcWithdrawn
    && incumbent.metrics.finalBtc === independent.metrics.finalBtc
    && incumbent.metrics.lowestRolling12MonthIncome === independent.metrics.lowestRolling12MonthIncome
  const incomeBase = Math.max(1, Math.abs(incumbent.metrics.lowestRolling12MonthIncome))
  const material = Math.abs(independent.metrics.lowestRolling12MonthIncome - incumbent.metrics.lowestRolling12MonthIncome) / incomeBase > 0.05
    && Math.abs(independent.metrics.finalBtc - incumbent.metrics.finalBtc) > 0.0001
  const classification = sameOutcomes
    ? 'identity_or_negligible'
    : material ? 'material_change' : 'trade_off'
  return {
    incumbent,
    independent,
    monthlyRegimeAgreement: months ? regimeMatches / months : 1,
    monthlyMultiplierAgreement,
    classification,
  }
}
