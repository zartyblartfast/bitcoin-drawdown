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
