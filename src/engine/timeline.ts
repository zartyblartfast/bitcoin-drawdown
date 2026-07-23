/**
 * Timeline derivation for the two-stage model:
 *   pre-initiation stage: preInitiationDate → initiationDate (stack rides a price
 *                         projection; no withdrawals; user may add to their position
 *                         by editing btcBalance / preInitiationDate)
 *   drawdown stage:       initiationDate → initiation + drawdownMonths (ARVA runs)
 *
 * Pure functions. No I/O. Deterministic.
 *
 * Age convention: `ageAtPreInitiation` is the user's age on `preInitiationDate`.
 * Age at initiation is that plus the elapsed pre-initiation months. This replaces
 * the old `currentAge` (ambiguous between "age today" and "age at initiation").
 */

import { MONTHS_PER_YEAR, type DrawdownInput } from './types.js'

/** Parse "YYYY-MM" into {year, month}. */
export function parseYearMonth(date: string): { year: number; month: number } {
  const [y, m] = date.split('-').map(Number)
  return { year: y!, month: m! }
}

/** Months between two year-month pairs (b - a). */
export function monthsBetweenYm(
  y1: number, m1: number,
  y2: number, m2: number,
): number {
  return (y2 - y1) * MONTHS_PER_YEAR + (m2 - m1)
}

/** Derived timeline for a scenario. */
export interface PlannedDrawdownHorizon {
  startMonth: string
  endMonth: string
  months: number
}

export interface Timeline {
  /** Pre-initiation months: initiationDate − preInitiationDate (≥ 0). */
  preInitiationMonths: number
  /** User's age (fractional years) at the initiation date. */
  ageAtInitiation: number
  /** Drawdown months: from initiation to the month the user reaches planningAge. */
  drawdownMonths: number
  /** Birth year-month inferred from preInitiationDate + ageAtPreInitiation. */
  birthYear: number
  birthMonth: number
  initiationYear: number
  initiationMonth: number
  /** Year-month the user reaches planningAge (drawdown end). */
  planningYear: number
  planningMonth: number
}

/**
 * Derive the scenario timeline. If initiationDate is before preInitiationDate the
 * pre-initiation stage is empty (0 months) and age at initiation = ageAtPreInitiation.
 */
export function deriveTimeline(input: DrawdownInput): Timeline {
  const pre = parseYearMonth(input.preInitiationDate)
  const init = parseYearMonth(input.initiationDate)

  const preInitiationMonths = Math.max(0, monthsBetweenYm(pre.year, pre.month, init.year, init.month))
  const ageAtInitiation = input.ageAtPreInitiation + preInitiationMonths / MONTHS_PER_YEAR

  // Birth date: user was ageAtPreInitiation on preInitiationDate. Work in whole
  // months; the integer part of the age gives the birth year offset.
  const ageYears = Math.floor(input.ageAtPreInitiation)
  const birthYear = pre.year - ageYears
  const birthMonth = pre.month

  const initiationYear = init.year
  const initiationMonth = init.month

  // Planning end: the month the user reaches planningAge. planningAge is an integer
  // age, so planningYear-month = birth + planningAge years.
  const planningYear = birthYear + input.planningAge
  const planningMonth = birthMonth

  const drawdownMonths = Math.max(0, monthsBetweenYm(initiationYear, initiationMonth, planningYear, planningMonth))

  return {
    preInitiationMonths,
    ageAtInitiation,
    drawdownMonths,
    birthYear,
    birthMonth,
    initiationYear,
    initiationMonth,
    planningYear,
    planningMonth,
  }
}

/** Known calendar arithmetic only: planned drawdown start through planning age. */
export function plannedDrawdownHorizon(input: DrawdownInput): PlannedDrawdownHorizon {
  const timeline = deriveTimeline(input)
  return {
    startMonth: input.initiationDate,
    endMonth: `${timeline.planningYear}-${String(timeline.planningMonth).padStart(2, '0')}`,
    months: timeline.drawdownMonths,
  }
}
