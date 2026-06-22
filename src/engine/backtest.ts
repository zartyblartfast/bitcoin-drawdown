/**
 * Bitcoin Drawdown — backtest engine.
 *
 * Runs the drawdown strategy over multiple historical windows that start from similar
 * cycle regimes to the current one. Fetches BMRI history from bitcoin-card, finds windows,
 * and aggregates survival rates and income distributions.
 */

import { runDrawdown, inferPhase } from './simulator.js'
import { computeCycleSignal, regimeFromBmri, buildCycleSignalsFromHistory, getSignalForMonth } from './cycleSignal.js'
import { type DrawdownInput, type BacktestResult, type BacktestWindowResult, type CycleConfig, type CycleSignal } from './types.js'
import { DEFAULT_CYCLE_CONFIG } from './types.js'
import type { MeanReversionIndex } from '../services/bitcoin-card/types.js'

/**
 * Run a backtest over historical BMRI + price data.
 *
 * @param input           scenario inputs
 * @param bmriData        BMRI history from bitcoin-card (has {date, price, liteIndex})
 * @param config          cycle config for mapping BMRI → multiplier
 * @param regimeBand      ± tolerance for regime matching (e.g., 5 means ±5 BMRI points)
 */
export function runBacktest(
  input: DrawdownInput,
  bmriData: MeanReversionIndex,
  config: CycleConfig = DEFAULT_CYCLE_CONFIG,
  regimeBand: number = 5,
): BacktestResult {
  const warnings: string[] = []
  const history = bmriData.history
  if (history.length === 0) {
    return { currentRegime: 'neutral', matchingWindows: 0, windows: [], summary: emptyBacktestSummary(), cycleConfig: config, warnings: ['Empty BMRI history.'] }
  }

  // Determine current regime from the latest BMRI point.
  const latest = bmriData.latest
  const currentBmri = latest.liteIndex
  const currentRegime = regimeFromBmri(currentBmri)
  const currentSignal = computeCycleSignal(currentBmri, 'neutral', config) // use BMRI regime, not risk band

  // Build cycle signal lookup from BMRI history.
  const signalMap = buildCycleSignalsFromHistory(history, config)

  // Find historical windows starting at similar BMRI regimes.
  // A window is defined by a start index in the history, where the liteIndex is within
  // [currentBmri - regimeBand, currentBmri + regimeBand].
  // The window runs from that index to the end of history (or until the planning horizon runs out).
  const phaseInfo = inferPhase(input)
  const totalMonths = phaseInfo.monthsRemaining
  if (totalMonths <= 0) {
    warnings.push('Drawdown horizon is zero or negative months.')
    return { currentRegime, matchingWindows: 0, windows: [], summary: emptyBacktestSummary(), cycleConfig: config, warnings }
  }

  const matchedStarts: number[] = []
  for (let i = 0; i < history.length - 1; i++) {
    const bmri = history[i]!.liteIndex
    if (Math.abs(bmri - currentBmri) <= regimeBand) {
      // Avoid overlapping windows that are too close (require at least 12 months apart).
      if (matchedStarts.length === 0 || (i - matchedStarts[matchedStarts.length - 1]!) >= 12) {
        matchedStarts.push(i)
      }
    }
  }

  if (matchedStarts.length === 0) {
    // Fallback: take windows at every available start point regardless of regime.
    for (let i = 0; i < history.length - 12; i += 12) {
      matchedStarts.push(i)
    }
    warnings.push(`No regime-matched windows found (±${regimeBand} BMRI). Using all available data as fallback.`)
  }

  // Cap at 20 windows for performance.
  const windows = matchedStarts.slice(0, 20)

  const results: BacktestWindowResult[] = []

  for (const startIdx of windows) {
    const startPoint = history[startIdx]!
    // Build monthly price array from this point forward.
    const monthlyPrices: number[] = []
    for (let j = startIdx; j < history.length && monthlyPrices.length < totalMonths; j++) {
      monthlyPrices.push(history[j]!.price)
    }
    // Pad with last price if short.
    if (monthlyPrices.length < totalMonths && monthlyPrices.length > 0) {
      const lastPrice = monthlyPrices[monthlyPrices.length - 1]!
      while (monthlyPrices.length < totalMonths) monthlyPrices.push(lastPrice)
    }

    // Create a signal function that looks up from the signal map.
    const startDate = startPoint.date // "YYYY-MM-DD"
    const startYear = Number(startDate.slice(0, 4))
    const startMonth = Number(startDate.slice(5, 7))
    void startMonth // used by signal offset calibration in future versions

    const signalFn = (year: number, month: number): CycleSignal => {
      return getSignalForMonth(year, month, signalMap, currentSignal)
    }

    const result = runDrawdown(input, monthlyPrices, signalFn)

    results.push({
      startLabel: startDate,
      startYear,
      regime: regimeFromBmri(startPoint.liteIndex),
      result,
    })
  }

  // Aggregate.
  const survivalCount = results.filter(w => w.result.summary.survives).length
  const allDepletionAges: number[] = []
  let totalAvgIncome = 0
  let totalMin = Infinity
  let totalMax = 0
  let totalFinalBtc = 0
  let totalMonthsDeferred = 0

  for (const w of results) {
    if (w.result.summary.depletionAge !== null) allDepletionAges.push(w.result.summary.depletionAge)
    totalAvgIncome += w.result.summary.avgMonthlyIncome
    totalMin = Math.min(totalMin, w.result.summary.minMonthlyIncome)
    totalMax = Math.max(totalMax, w.result.summary.maxMonthlyIncome)
    totalFinalBtc += w.result.summary.finalBtcBalance
    totalMonthsDeferred += w.result.summary.monthsFullyDeferred
  }

  const n = results.length || 1
  return {
    currentRegime,
    matchingWindows: windows.length,
    windows: results,
    summary: {
      survivalRate: survivalCount / n,
      avgMonthlyIncome: totalAvgIncome / n,
      minMonthlyIncome: totalMin === Infinity ? 0 : totalMin,
      maxMonthlyIncome: totalMax,
      avgFinalBtc: totalFinalBtc / n,
      depletionAges: allDepletionAges.sort((a, b) => a - b),
      monthsFullyDeferredAvg: totalMonthsDeferred / n,
    },
    cycleConfig: config,
    warnings,
  }
}

function emptyBacktestSummary(): BacktestResult['summary'] {
  return {
    survivalRate: 0,
    avgMonthlyIncome: 0,
    minMonthlyIncome: 0,
    maxMonthlyIncome: 0,
    avgFinalBtc: 0,
    depletionAges: [],
    monthsFullyDeferredAvg: 0,
  }
}
