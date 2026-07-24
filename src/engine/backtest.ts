/**
 * Bitcoin Drawdown — backtest engine.
 *
 * Runs the drawdown strategy over multiple historical windows that start from similar
 * cycle regimes to the current one. Fetches BMRI history from bitcoin-card, finds windows,
 * and aggregates survival rates and income distributions.
 */

import { runDrawdown } from './simulator.js'
import { computeCycleSignal, regimeFromBmri } from './cycleSignal.js'
import { type DrawdownInput, type BacktestResult, type BacktestWindowResult, type CycleConfig, type CycleSignal } from './types.js'
import { DEFAULT_CYCLE_CONFIG } from './types.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../services/bitcoin-card/types.js'
import { selectHistoricalStarts } from './marketState.js'
import { fitPowerLaw, impliedAnnualGrowth, monthlyLogStep, type PowerLawFit } from './powerLaw.js'
import { deriveTimeline } from './timeline.js'
import { signalForPolicy } from './withdrawalPolicy.js'
import type { WithdrawalPolicy } from './planBundle.js'

/** Resample dated observations to one month-end point per calendar month. */
export function resampleToMonthEnd(history: MeanReversionHistoryPoint[]): MeanReversionHistoryPoint[] {
  const monthEnd = new Map<string, MeanReversionHistoryPoint>()
  for (const point of history) monthEnd.set(point.date.slice(0, 7), point)
  return [...monthEnd.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Rebase a historical price path so its first point equals the current BTC price. */
export function rebasePricePath(historicalPrices: number[], currentPrice: number): number[] {
  const startPrice = historicalPrices[0]
  if (!startPrice || startPrice <= 0 || !Number.isFinite(currentPrice) || currentPrice <= 0) return historicalPrices
  const scale = currentPrice / startPrice
  return historicalPrices.map(price => price * scale)
}

/**
 * Extend a short price path by growing the last price at the fitted power-law
 * band's decaying rate (beta/t), instead of freezing it flat. Continues the
 * log step from the last real date; deterministic, no cycle noise (the signal
 * carry-forward already flattens the tail's modulation).
 */
export function extendWithPowerLaw(
  prices: number[],
  totalMonths: number,
  fit: PowerLawFit,
  lastDate: string,
): number[] {
  if (prices.length === 0 || prices.length >= totalMonths) return prices
  const out = [...prices]
  let cursor = lastDate.slice(0, 10)
  let price = prices[prices.length - 1]!
  while (out.length < totalMonths) {
    // beta * ln(1 + dt/t) — exact on-band step, same as powerLaw.monthlyLogStep.
    const tDays = (Date.parse(cursor) - Date.UTC(2009, 0, 3)) / 86_400_000
    const step = tDays > 0 ? fit.beta * Math.log(1 + (365.25 / 12) / tDays) : 0
    price *= Math.exp(step)
    out.push(price)
    cursor = new Date(Date.parse(cursor) + (365.25 / 12) * 86_400_000).toISOString().slice(0, 10)
  }
  return out
}

/** Fit the power law from whatever history resolution we have. Safe on short/odd data. */
function tryFitPowerLaw(history: MeanReversionHistoryPoint[]): PowerLawFit | null {
  try {
    return fitPowerLaw(history.map(p => ({ date: p.date, price: p.price })), [0.5])
  } catch {
    return null
  }
}

/**
 * Build the PRE-INITIATION price path: live-spot-anchored power-law growth from
 * the data's last observed month to the initiation date.
 *
 * The path is anchored to `spotPrice` (the live price at scenario-build time), so
 * the projected stack value at initiation drifts with today's market until
 * initiation passes. Each month steps along the fitted power-law trend
 * (monthlyLogStep, exact on-band log steps). As real months elapse and the data
 * cache updates, the anchored spot moves and the remaining power-law gap shrinks,
 * so the projection converges to reality as initiation approaches.
 *
 * Returns one price per pre-initiation month (length = preInitiationMonths).
 * Returns an empty array when there is no pre-initiation stage.
 */
export function buildPreInitiationPath(
  input: DrawdownInput,
  fit: PowerLawFit,
  lastObservedDate: string,
  spotPrice: number,
): number[] {
  const tl = deriveTimeline(input)
  const n = tl.preInitiationMonths
  if (n <= 0 || spotPrice <= 0) return []
  const out: number[] = []
  let price = spotPrice
  let cursor = lastObservedDate.slice(0, 10)
  for (let i = 0; i < n; i++) {
    price *= Math.exp(monthlyLogStep(fit, cursor))
    out.push(price)
    cursor = new Date(Date.parse(cursor) + (365.25 / 12) * 86_400_000).toISOString().slice(0, 10)
  }
  return out
}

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
  policy: WithdrawalPolicy = 'bmri_timed_arva',
): BacktestResult {
  const warnings: string[] = []
  const history = resampleToMonthEnd(bmriData.history)
  if (history.length === 0) {
    return { currentRegime: 'neutral', matchingWindows: 0, windows: [], summary: emptyBacktestSummary(), cycleConfig: config, historyMonths: 0, warnings: ['Empty BMRI history.'] }
  }

  // Determine current regime from the latest BMRI point.
  const latest = bmriData.latest
  const currentBmri = latest.liteIndex
  const currentRegime = regimeFromBmri(currentBmri)
  const currentSignal = computeCycleSignal(currentBmri, 'neutral', config) // use BMRI regime, not risk band


  // Find historical windows starting at similar BMRI regimes.
  // A window is defined by a start index in the history, where the liteIndex is within
  // [currentBmri - regimeBand, currentBmri + regimeBand].
  // The window runs from that index to the end of history (or until the planning horizon runs out).
  // The drawdown horizon is initiation → planningAge (the pre-initiation stage is
  // modelled separately: it only changes the user's age at initiation, not the coin
  // amount, and its price projection is forward-looking so it is not part of these
  // historical replays).
  const tl = deriveTimeline(input)
  const totalMonths = tl.drawdownMonths
  if (totalMonths <= 0) {
    warnings.push('Drawdown horizon is zero or negative months.')
    return { currentRegime, matchingWindows: 0, windows: [], summary: emptyBacktestSummary(), cycleConfig: config, historyMonths: history.length, warnings }
  }
  // Tail extension: beyond available history, grow prices at the fitted power-law
  // band's decaying rate (beta/t) instead of freezing flat. A flat tail made every
  // window converge to the same mechanical ARVA endgame, which is why depletion
  // ages clustered. Fall back to flat padding if the fit is unavailable.
  const plFit = history.length < totalMonths ? tryFitPowerLaw(bmriData.history) : null
  if (history.length < totalMonths) {
    if (plFit) {
      warnings.push(
        `Historical data covers ${history.length} months, shorter than the ${totalMonths}-month horizon; ` +
        `beyond the data, prices grow at the fitted power-law rate (~${(impliedAnnualGrowth(plFit, history[history.length - 1]!.date) * 100).toFixed(0)}%/yr now, decaying) ` +
        `and the BMRI signal is carried forward at its last value.`
      )
    } else {
      warnings.push(`Historical data covers ${history.length} months, shorter than the ${totalMonths}-month horizon; prices and signals are carried forward after the available data.`)
    }
  }
  warnings.push(`Historical price paths are rebased to the current BTC price of $${Math.round(latest.price).toLocaleString('en-US')}; historical percentage moves are preserved.`)

  // Pre-initiation stage disclosure: the drawdown replays begin at initiation
  // (age rises by the deferred months), but the windows below do not include the
  // forward-looking pre-initiation price projection — only the shortened horizon.
  if (tl.preInitiationMonths > 0) {
    warnings.push(
      `Drawdown initiation is deferred ${tl.preInitiationMonths} months (age ${tl.ageAtInitiation.toFixed(1)} at initiation, planning age ${input.planningAge}): ` +
      `the drawdown horizon is shortened to ${tl.drawdownMonths} months. The pre-initiation price projection is shown separately (forward-looking, anchored to live spot).`
    )
  }

  const matchedStarts = selectHistoricalStarts(history, regimeBand)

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
    const historicalPrices: number[] = []
    for (let j = startIdx; j < history.length && historicalPrices.length < totalMonths; j++) {
      historicalPrices.push(history[j]!.price)
    }
    const observedMonths = historicalPrices.length
    const monthlyPrices = rebasePricePath(historicalPrices, latest.price)
    // Extend short paths with the power-law tail (or flat pad as fallback).
    if (monthlyPrices.length < totalMonths && monthlyPrices.length > 0) {
      const lastRealDate = history[Math.min(startIdx + monthlyPrices.length, history.length) - 1]!.date
      if (plFit) {
        const extended = extendWithPowerLaw(monthlyPrices, totalMonths, plFit, lastRealDate)
        monthlyPrices.length = 0
        monthlyPrices.push(...extended)
      } else {
        const lastPrice = monthlyPrices[monthlyPrices.length - 1]!
        while (monthlyPrices.length < totalMonths) monthlyPrices.push(lastPrice)
      }
    }

    // Follow this historical window by relative month offset. Looking up by
    // the simulated calendar date would incorrectly use the latest signal for
    // every historical window.
    const windowSignals = monthlyPrices.map((_, offset) => {
      const point = history[startIdx + offset] ?? history[history.length - 1]!
      return computeCycleSignal(point.liteIndex, 'neutral', config)
    })
    let signalOffset = 0
    const fallbackSignal = windowSignals[windowSignals.length - 1] ?? currentSignal

    const startDate = startPoint.date // "YYYY-MM-DD"
    const startYear = Number(startDate.slice(0, 4))
    const signalFn = (_year: number, _month: number): CycleSignal => {
      const signal = windowSignals[signalOffset] ?? fallbackSignal
      signalOffset++
      return signalForPolicy(policy, signal)
    }

    const result = runDrawdown(input, monthlyPrices, signalFn)

    results.push({
      startLabel: startDate,
      startYear,
      regime: regimeFromBmri(startPoint.liteIndex),
      observedMonths,
      policyPath: { monthlyPrices: [...monthlyPrices], signals: windowSignals.map(signal => ({ ...signal })) },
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
    historyMonths: history.length,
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
