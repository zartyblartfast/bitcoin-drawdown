import { runDrawdown } from './simulator.js'
import { computeCycleSignal } from './cycleSignal.js'
import { rebasePricePath, resampleToMonthEnd } from './backtest.js'
import { deriveTimeline } from './timeline.js'
import { DEFAULT_CYCLE_CONFIG, type CycleConfig, type DrawdownInput } from './types.js'
import type { MeanReversionIndex } from '../services/bitcoin-card/types.js'
import { signalForPolicy } from './withdrawalPolicy.js'
import type { WithdrawalPolicy } from './planBundle.js'

export interface StartDateStressSummary {
  /** Count of distinct historical 12-month starts replayed. */
  sampleCount: number
  /** Historical replay outcomes, rebased to current spot; not a price forecast. */
  firstYearFiatMonthly: { p25: number; median: number; p75: number }
  firstYearMonthsReduced: { median: number; shareWithAnyReduction: number }
  firstYearMonthsDeferred: { median: number; shareWithAnyDeferral: number }
}

const emptySummary = (): StartDateStressSummary => ({
  sampleCount: 0,
  firstYearFiatMonthly: { p25: 0, median: 0, p75: 0 },
  firstYearMonthsReduced: { median: 0, shareWithAnyReduction: 0 },
  firstYearMonthsDeferred: { median: 0, shareWithAnyDeferral: 0 },
})

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = (sorted.length - 1) * fraction
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (index - lower)
}

/**
 * Replay the strategy from every historical month with a full observed first
 * year. Results describe historical start-condition stress, never a predicted
 * future BTC price. Later months are held at the final observed window price
 * solely so the existing drawdown primitive can use the selected full horizon.
 */
export function runStartDateStress(
  input: DrawdownInput,
  bmriData: MeanReversionIndex,
  config: CycleConfig = DEFAULT_CYCLE_CONFIG,
  policy: WithdrawalPolicy = 'bmri_timed_arva',
): StartDateStressSummary {
  const history = resampleToMonthEnd(bmriData.history)
  const horizon = deriveTimeline(input).drawdownMonths
  if (horizon <= 0 || history.length < 12 || bmriData.latest.price <= 0) return emptySummary()

  const firstYearMeans: number[] = []
  const reducedMonths: number[] = []
  const deferredMonths: number[] = []

  for (let startIndex = 0; startIndex <= history.length - 12; startIndex++) {
    const observed = history.slice(startIndex, Math.min(history.length, startIndex + horizon))
    const prices = rebasePricePath(observed.map(point => point.price), bmriData.latest.price)
    const lastPrice = prices.at(-1)
    if (!lastPrice || lastPrice <= 0) continue
    while (prices.length < horizon) prices.push(lastPrice)

    let offset = 0
    const result = runDrawdown(input, prices, () => {
      const point = history[startIndex + offset] ?? history.at(-1)!
      offset++
      return signalForPolicy(policy, computeCycleSignal(point.liteIndex, 'neutral', config))
    })
    const firstYear = result.rows.slice(0, 12)
    if (firstYear.length < 12) continue
    firstYearMeans.push(firstYear.reduce((sum, row) => sum + row.actualFiat, 0) / firstYear.length)
    reducedMonths.push(firstYear.filter(row => row.recommendedBtc < row.arvaTargetBtc).length)
    deferredMonths.push(firstYear.filter(row => row.recommendedBtc === 0 && row.arvaTargetBtc > 0).length)
  }

  if (firstYearMeans.length === 0) return emptySummary()
  return {
    sampleCount: firstYearMeans.length,
    firstYearFiatMonthly: {
      p25: percentile(firstYearMeans, 0.25),
      median: percentile(firstYearMeans, 0.5),
      p75: percentile(firstYearMeans, 0.75),
    },
    firstYearMonthsReduced: {
      median: percentile(reducedMonths, 0.5),
      shareWithAnyReduction: reducedMonths.filter(months => months > 0).length / reducedMonths.length,
    },
    firstYearMonthsDeferred: {
      median: percentile(deferredMonths, 0.5),
      shareWithAnyDeferral: deferredMonths.filter(months => months > 0).length / deferredMonths.length,
    },
  }
}
