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
import { SATS_PER_BTC, MONTHS_PER_YEAR, type DrawdownInput, type ProjectionResult, type ProjectionRow, type ProjectionSummary, type ProjectionReviewInfo, type PhaseInfo, type UserPhase, type CycleSignal } from './types.js'
import type { PlanBundle } from './planBundle.js'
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
export interface ReviewProjectionContext {
  bundle: PlanBundle
  asOfMonth: string
  currentMarket?: {
    price: number
    bmriIndex: number
    cycleSignal: CycleSignal
  }
}

export function runDrawdown(
  input: DrawdownInput,
  monthlyPrices: number[],
  signalFn: (year: number, month: number) => CycleSignal,
  reviewContext?: ReviewProjectionContext,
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

  let startBtc = roundSats(Math.max(0, input.btcBalance + openingBalanceAdjustment(input, reviewContext)))
  let deferredPool = 0
  let year = init.year
  let month = init.month
  let depleted = false
  let depletionAge: number | null = null
  let depletionAgeFraction: number | null = null

  const rows: ProjectionRow[] = []

  for (let i = 0; i < totalMonths; i++) {
    const monthKey = `${year}-${String(month).padStart(2, '0')}`
    const currentMarket = monthKey === reviewContext?.asOfMonth ? reviewContext.currentMarket : undefined
    // If we run out of prices, use the last one.
    const modelPrice = i < monthlyPrices.length ? monthlyPrices[i]! : (monthlyPrices.length > 0 ? monthlyPrices[monthlyPrices.length - 1]! : 0)
    const btcPrice = currentMarket?.price ?? modelPrice

    const ageFrac = ageFraction(birthYear, birthMonth, year, month)
    const remainingMonths = totalMonths - i

    // Cycle signal for this month.
    const signal = currentMarket?.cycleSignal ?? signalFn(year, month)

    const facts = reviewFacts(reviewContext, monthKey)
    const reviewed = facts.reviewed

    let withdrawalBtc: number
    let arvaTargetBtc = 0
    let cycleMultiplier = 1.0
    let deferredThisMonth = 0

    // Always calculate the model recommendation first. A factual review then
    // replaces only this month's withdrawal and restarts future amortisation
    // from the recorded balance, without inventing deferred-pool obligations.
    const result = computeMonthlyWithdrawal({
      startBtc, retentionTargetBtc, btcPrice, remainingMonths,
      monthlyRate, cycleSignal: signal, deferredPool,
    })
    arvaTargetBtc = result.arvaTargetBtc
    cycleMultiplier = facts.snapshot?.cycleMultiplier ?? signal.multiplier
    withdrawalBtc = reviewed && facts.actualWithdrawalBtc !== null
      ? Math.min(facts.actualWithdrawalBtc, Math.max(0, startBtc + facts.actualAddedBtc))
      : result.recommendedBtc
    const actualFiat = reviewed
      ? facts.actualFiatReceived ?? withdrawalBtc * btcPrice
      : withdrawalBtc * btcPrice
    const recommendedBtc = facts.snapshot?.recommendedBtc ?? result.recommendedBtc
    const recommendedFiat = facts.snapshot?.recommendedFiatAtSpot ?? recommendedBtc * btcPrice
    deferredThisMonth = reviewed ? roundSats(arvaTargetBtc - withdrawalBtc) : result.deferredBtc
    deferredPool = reviewed || facts.actualAddedBtc !== 0 || facts.reconciliationBtc !== 0
      ? 0
      : result.newDeferredPool

    const endBtc = roundSats(Math.max(0, startBtc + facts.actualAddedBtc + facts.reconciliationBtc - withdrawalBtc))
    const row: ProjectionRow = {
      year, month,
      ageFraction: Math.round(ageFrac * 100) / 100,
      btcPrice,
      startBtc,
      arvaTargetBtc,
      cycleMultiplier,
      bmriIndex: facts.snapshot?.bmriIndex ?? currentMarket?.bmriIndex ?? 0, // otherwise filled by caller if historical
      recommendedBtc,
      recommendedFiat,
      actualBtc: withdrawalBtc,
      actualFiat,
      deferredBtc: deferredThisMonth,
      endBtc,
      cycleRegime: facts.snapshot?.cycleRegime ?? signal.regime,
      depleted: false,
      ...(facts.info ? { review: facts.info } : {}),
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

interface ReviewFacts {
  reviewed: boolean
  actualWithdrawalBtc: number | null
  actualFiatReceived: number | null
  actualAddedBtc: number
  reconciliationBtc: number
  snapshot?: PlanBundle['recommendations'][number]
  info?: ProjectionReviewInfo
}

/** Apply factual BTC movements recorded after the position as-of month but before drawdown starts. */
function openingBalanceAdjustment(input: DrawdownInput, context: ReviewProjectionContext | undefined): number {
  if (!context || input.initiationDate <= input.preInitiationDate) return 0
  const inAccumulationWindow = (date: string) => {
    const month = date.slice(0, 7)
    // The entered position balance is the as-of month's closing reference;
    // replay only facts from later months to avoid counting that month twice.
    return month > input.preInitiationDate && month < input.initiationDate
  }
  const eventAdjustment = context.bundle.events
    .filter(event => inAccumulationWindow(event.date))
    .reduce((total, event) => total + (event.kind === 'btc_added' ? event.btcAmount : event.kind === 'withdrawal' ? -event.btcAmount : 0), 0)
  const reconciliationAdjustment = context.bundle.reconciliations
    .filter(reconciliation => inAccumulationWindow(reconciliation.date))
    .reduce((total, reconciliation) => total + reconciliation.adjustmentBtc, 0)
  return roundSats(eventAdjustment + reconciliationAdjustment)
}

function reviewFacts(context: ReviewProjectionContext | undefined, month: string): ReviewFacts {
  if (!context) return { reviewed: false, actualWithdrawalBtc: null, actualFiatReceived: null, actualAddedBtc: 0, reconciliationBtc: 0 }
  const events = context.bundle.events.filter(event => event.date.slice(0, 7) === month)
  const withdrawalEvents = events.filter(event => event.kind === 'withdrawal')
  const noWithdrawal = events.some(event => event.kind === 'no_withdrawal')
  const actualWithdrawalBtc = withdrawalEvents.length > 0
    ? roundSats(withdrawalEvents.reduce((total, event) => total + event.btcAmount, 0))
    : noWithdrawal ? 0 : null
  const actualFiatReceived = noWithdrawal ? 0 : withdrawalEvents.length > 0 && withdrawalEvents.every(event => event.fiatReceived !== null)
    ? withdrawalEvents.reduce((total, event) => total + event.fiatReceived!, 0)
    : null
  const actualAddedBtc = roundSats(events
    .filter(event => event.kind === 'btc_added')
    .reduce((total, event) => total + event.btcAmount, 0))
  const reconciliationBtc = roundSats(context.bundle.reconciliations
    .filter(reconciliation => reconciliation.date.slice(0, 7) === month)
    .reduce((total, reconciliation) => total + reconciliation.adjustmentBtc, 0))
  const snapshot = context.bundle.recommendations.find(recommendation => recommendation.month === month)
  const rowKind: ProjectionReviewInfo['rowKind'] = month < context.asOfMonth
    ? 'historical' : month === context.asOfMonth ? 'current_review' : 'projected'
  return {
    reviewed: actualWithdrawalBtc !== null,
    actualWithdrawalBtc,
    actualFiatReceived,
    actualAddedBtc,
    reconciliationBtc,
    ...(snapshot ? { snapshot } : {}),
    info: {
      rowKind,
      actualWithdrawalBtc,
      actualAddedBtc,
      reconciliationBtc,
      snapshot: snapshot ? { ...snapshot } : null,
    },
  }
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
