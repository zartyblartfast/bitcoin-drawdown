/**
 * Bitcoin Drawdown — monthly projection simulator.
 *
 * Steps month-by-month from the drawdown initiation date to the planning age.
 * Uses the ARVA target path modulated by BMRI cycle signals.
 * Supports review log: if actual withdrawals are recorded, they override recommendations.
 *
 * Pure function. Deterministic when given the same inputs + price series + signal series.
 */

import { computeMonthlyWithdrawal, arvaMonthlyRate } from './strategy.js'
import { SATS_PER_BTC, MONTHS_PER_YEAR, type DrawdownInput, type ProjectionResult, type ProjectionRow, type ProjectionSummary, type PhaseInfo, type UserPhase, type CycleSignal, type ReviewLog } from './types.js'
import { findEntry } from './review.js'
import { deriveTimeline, monthsBetweenYm } from './timeline.js'

/** Parse "YYYY-MM" into {year, month}. */
function parseInitiation(date: string): { year: number; month: number } {
  const [y, m] = date.split('-').map(Number)
  return { year: y!, month: m! }
}

/** Age as a fraction: age + months/12. */
function ageFraction(birthYear: number, birthMonth: number, year: number, month: number): number {
  const ageYears = year - birthYear
  const ageMonths = month - birthMonth
  return ageYears + ageMonths / MONTHS_PER_YEAR
}

/** Round BTC to sats. */
function roundSats(btc: number): number {
  return Math.round(btc * SATS_PER_BTC) / SATS_PER_BTC
}

/**
 * Infer the user phase from the wall clock and the scenario timeline.
 *
 * The user is `ageAtPreInitiation` on `preInitiationDate`; their age advances by
 * the elapsed pre-initiation months to `ageAtInitiation`. Phase is classified
 * against the wall clock: before initiation = pre_drawdown, between initiation
 * and planning age = active_drawdown, after = past_planning.
 */
export function inferPhase(input: DrawdownInput): PhaseInfo {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1 // JS months 0-indexed

  const tl = deriveTimeline(input)

  const monthsToInit = monthsBetweenYm(currentYear, currentMonth, tl.initiationYear, tl.initiationMonth)
  let phase: UserPhase
  if (monthsToInit > 0) {
    phase = 'pre_drawdown'
  } else {
    const monthsToEnd = monthsBetweenYm(currentYear, currentMonth, tl.planningYear, tl.planningMonth)
    phase = monthsToEnd <= 0 ? 'past_planning' : 'active_drawdown'
  }

  // Months remaining in the drawdown measured FROM INITIATION — must match
  // runDrawdown's horizon (drawdownMonths) so the phase readout agrees with the
  // simulation the engine actually runs.
  const monthsRemaining = tl.drawdownMonths

  return { phase, monthsToInitiation: monthsToInit, monthsRemaining, currentYear, currentMonth }
}

/**
 * Run a monthly drawdown projection.
 *
 * @param input         scenario inputs
 * @param monthlyPrices array of monthly BTC prices, one per month of the drawdown horizon
 * @param signalFn      function that returns the cycle signal for a given year-month
 * @param reviewLog     optional review log — if an entry has actualBtc set, it overrides the recommendation
 * @returns ProjectionResult with monthly rows and summary
 */
export function runDrawdown(
  input: DrawdownInput,
  monthlyPrices: number[],
  signalFn: (year: number, month: number) => CycleSignal,
  reviewLog?: ReviewLog,
): ProjectionResult {
  const warnings: string[] = []
  const phaseInfo = inferPhase(input)
  const init = parseInitiation(input.initiationDate)

  // Timeline from the two-stage model: birth year from preInitiationDate +
  // ageAtPreInitiation, drawdown horizon = initiation → planningAge.
  const tl = deriveTimeline(input)
  const birthYear = tl.birthYear
  const birthMonth = tl.birthMonth

  const totalMonths = tl.drawdownMonths
  if (totalMonths <= 0) {
    return { rows: [], summary: emptySummary(input), warnings: ['Drawdown horizon is zero or negative months.'], phase: phaseInfo }
  }

  const monthlyRate = arvaMonthlyRate(input)
  const retentionTargetBtc = roundSats(input.btcBalance * (input.retentionPct / 100))

  let startBtc = input.btcBalance
  let deferredPool = 0
  let year = init.year
  let month = init.month
  let depleted = false
  let depletionAge: number | null = null
  let depletionAgeFraction: number | null = null

  const rows: ProjectionRow[] = []

  for (let i = 0; i < totalMonths; i++) {
    // If we run out of prices, use the last one.
    const btcPrice = i < monthlyPrices.length ? monthlyPrices[i]! : (monthlyPrices.length > 0 ? monthlyPrices[monthlyPrices.length - 1]! : 0)

    const ageFrac = ageFraction(birthYear, birthMonth, year, month)
    const remainingMonths = totalMonths - i

    // Cycle signal for this month.
    const signal = signalFn(year, month)

    // Check review log for an actual withdrawal.
    const reviewEntry = reviewLog ? findEntry(reviewLog, year, month) : undefined
    const reviewed = reviewEntry !== undefined

    let withdrawalBtc: number
    let withdrawalFiat: number
    let arvaTargetBtc = 0
    let cycleMultiplier = 1.0
    let deferredThisMonth = 0

    // Drain the last sat(s): if balance rounds to ≤ 1 sat above retention, withdraw everything.
    const startSats = Math.round(startBtc * SATS_PER_BTC)
    const retentionSats = Math.round(retentionTargetBtc * SATS_PER_BTC)
    if (startSats >= 1 && startSats <= retentionSats + 1) {
      withdrawalBtc = Math.max(0, startBtc - retentionTargetBtc)
      withdrawalFiat = withdrawalBtc * btcPrice
      arvaTargetBtc = computeArvaRef(startBtc, retentionTargetBtc, btcPrice, monthlyRate, remainingMonths)
      cycleMultiplier = signal.multiplier
      deferredThisMonth = roundSats(arvaTargetBtc - withdrawalBtc)
    } else if (reviewed && reviewEntry.actualBtc !== null) {
      // User recorded an actual withdrawal — use it.
      withdrawalBtc = Math.min(reviewEntry.actualBtc, Math.max(0, startBtc))
      withdrawalFiat = withdrawalBtc * btcPrice
      arvaTargetBtc = computeArvaRef(startBtc, retentionTargetBtc, btcPrice, monthlyRate, remainingMonths)
      cycleMultiplier = signal.multiplier
      deferredThisMonth = roundSats(arvaTargetBtc - withdrawalBtc)
    } else {
      // Compute the recommendation.
      const result = computeMonthlyWithdrawal({
        startBtc, retentionTargetBtc, btcPrice, remainingMonths,
        monthlyRate, cycleSignal: signal, deferredPool,
      })
      arvaTargetBtc = result.arvaTargetBtc
      cycleMultiplier = signal.multiplier
      withdrawalBtc = result.recommendedBtc
      withdrawalFiat = result.recommendedFiat
      deferredThisMonth = result.deferredBtc
      deferredPool = result.newDeferredPool
    }

    const endBtc = roundSats(Math.max(0, startBtc - withdrawalBtc))
    const row: ProjectionRow = {
      year, month,
      ageFraction: Math.round(ageFrac * 100) / 100,
      btcPrice,
      startBtc,
      arvaTargetBtc,
      cycleMultiplier,
      bmriIndex: 0, // filled by caller if historical
      recommendedBtc: withdrawalBtc,
      recommendedFiat: withdrawalFiat,
      actualBtc: reviewed ? withdrawalBtc : withdrawalBtc, // same as recommended if not reviewed
      actualFiat: withdrawalFiat,
      deferredBtc: deferredThisMonth,
      endBtc,
      cycleRegime: signal.regime,
      depleted: false,
      reviewed,
    }

    if (Math.round(endBtc * SATS_PER_BTC) <= 0) {
      row.depleted = true
      depleted = true
      depletionAge = Math.floor(ageFrac)
      depletionAgeFraction = ageFrac
      rows.push(row)
      warnings.push(`Portfolio depleted at age ${depletionAgeFraction?.toFixed(1)} (${year}-${String(month).padStart(2, '0')}).`)
      break
    }

    rows.push(row)
    startBtc = endBtc

    // Advance one month
    month++
    if (month > 12) { month = 1; year++ }
  }

  const lastRow = rows.length > 0 ? rows[rows.length - 1]! : null
  const survives = !depleted || (depletionAge !== null && depletionAge >= input.planningAge)

  // If ARVA depleted on-target (at or after planning age), treat as success.
  const onTarget = depleted && depletionAge !== null && depletionAge >= input.planningAge
  if (onTarget) {
    // Survives with a note.
    warnings.push(`On-target depletion at age ${depletionAgeFraction?.toFixed(1)} (planning age was ${input.planningAge}).`)
  }

  const summary: ProjectionSummary = {
    survives,
    depletionAge,
    depletionAgeFraction,
    finalBtcBalance: lastRow?.endBtc ?? 0,
    retentionBtc: retentionTargetBtc,
    totalFiatWithdrawn: rows.reduce((s, r) => s + r.actualFiat, 0),
    totalBtcWithdrawn: rows.reduce((s, r) => s + Math.round(r.actualBtc * SATS_PER_BTC), 0) / SATS_PER_BTC,
    avgMonthlyIncome: rows.length > 0 ? rows.reduce((s, r) => s + r.actualFiat, 0) / rows.length : 0,
    minMonthlyIncome: rows.length > 0 ? Math.min(...rows.map(r => r.actualFiat)) : 0,
    maxMonthlyIncome: rows.length > 0 ? Math.max(...rows.map(r => r.actualFiat)) : 0,
    monthsFullyDeferred: rows.filter(r => r.actualBtc === 0).length,
  }

  return { rows, summary, warnings, phase: phaseInfo }
}

/** Compute a reference ARVA target (for review display). Coin-denominated, mirrors strategy.ts. */
function computeArvaRef(
  startBtc: number,
  retentionTargetBtc: number,
  btcPrice: number,
  monthlyRate: number,
  remainingMonths: number,
): number {
  void btcPrice // coin-denominated PMT — price does not enter the coin schedule
  const spendableBtc = Math.max(0, startBtc - retentionTargetBtc)
  if (remainingMonths <= 0 || spendableBtc <= 0) return 0
  const pmt = (pv: number, r: number, n: number) => (pv * r) / (1 - Math.pow(1 + r, -n))
  return roundSats(pmt(spendableBtc, monthlyRate, remainingMonths))
}

/** Empty summary for zero-horizon edge case. */
function emptySummary(input: DrawdownInput): ProjectionSummary {
  return {
    survives: false,
    depletionAge: null,
    depletionAgeFraction: null,
    finalBtcBalance: input.btcBalance,
    retentionBtc: roundSats(input.btcBalance * (input.retentionPct / 100)),
    totalFiatWithdrawn: 0,
    totalBtcWithdrawn: 0,
    avgMonthlyIncome: 0,
    minMonthlyIncome: 0,
    maxMonthlyIncome: 0,
    monthsFullyDeferred: 0,
  }
}

/** Horizon in months for a given input. */
export function horizonMonths(input: DrawdownInput): number {
  const phaseInfo = inferPhase(input)
  return phaseInfo.monthsRemaining
}
