/**
 * Income-shape presets — a plain-language layer over planningDiscountPct.
 *
 * The engine's coin-denominated ARVA already produces every income shape via the
 * planningDiscountPct dial: income shape = actual CAGR − planningDiscountPct
 * (see docs/STRATEGY.md §5). These presets let the user steer that shape without
 * understanding "discount rate on unspent coins". A preset simply SETS
 * planningDiscountPct; the numeric field remains as fine-tuning, and the
 * selector reads "Custom" whenever the value is off-preset.
 *
 * Values grounded in harness evidence (2026-07-21, 65→92 27y power-law stitched
 * paths, ASYMMETRIC): 5% rises monotonically, 10% is borderline even/rising,
 * 15% front-loads then collapses in the tail. See detectTailCollapse.
 */

export type IncomeShapeId = 'early' | 'even' | 'later'

export interface IncomeShapePreset {
  id: IncomeShapeId
  /** Plain-language button label. */
  label: string
  /** The planningDiscountPct this preset sets (percent per year). */
  planningDiscountPct: number
  /** One-line description of the income shape this produces. */
  blurb: string
}

export const INCOME_SHAPE_PRESETS: readonly IncomeShapePreset[] = [
  {
    id: 'early',
    label: 'More income early',
    planningDiscountPct: 15,
    blurb: 'Bigger withdrawals in the first years, tapering later. Higher risk the final years run thin if Bitcoin underdelivers.',
  },
  {
    id: 'even',
    label: 'Even',
    planningDiscountPct: 10,
    blurb: 'Roughly level income that still drifts up over time. Middle ground.',
  },
  {
    id: 'later',
    label: 'More income later',
    planningDiscountPct: 5,
    blurb: 'Smaller withdrawals early, growing substantially later. The most conservative shape.',
  },
] as const

/**
 * The preset matching a planningDiscountPct, or null when the value is
 * off-preset (the UI then shows "Custom" and leaves the numeric field alone).
 */
export function presetForDiscount(planningDiscountPct: number): IncomeShapePreset | null {
  return INCOME_SHAPE_PRESETS.find(p => p.planningDiscountPct === planningDiscountPct) ?? null
}

// ── Tail-collapse guardrail ──

/**
 * Tail-collapse detection: does the income stream fall off a cliff in the final
 * years while material time remains in the plan?
 *
 * This is the risk that "More income early" (high planningDiscountPct) carries:
 * front-loading works only if actual CAGR keeps up with the discount rate. When
 * it doesn't, income peaks mid-plan and grinds down — the harness evidence
 * (65→92, d15) showed a peak at ~year 7 followed by ~18 declining years and a
 * final ~2 years paying ~$0–$400/mo against a $5k/mo mid-life norm.
 *
 * What counts as a collapse (both must hold, over a window that has materially
 * more than a year of history):
 *   1. The best 12-month average in the FINAL QUARTER of the horizon is below
 *      25% of the peak 12-month average over the whole horizon (a >75% drop).
 *   2. That late-quarter low begins with at least 24 months of the plan still
 *      remaining — so a designed on-target landing in the last ~year is NOT
 *      flagged (the annuity endgame legitimately rounds the final payments to
 *      zero; that is the plan working, not collapsing).
 *
 * 12-month averaging smooths BMRI pause/resume whipsaw so a single paused month
 * near the end cannot trip the guardrail on its own.
 */

/** A tail 12-month average below this fraction of the peak is a collapse. */
const COLLAPSE_RATIO = 0.25
/** The tail low must start this many months before the end to count. */
const MIN_MONTHS_REMAINING_AT_COLLAPSE = 24
/** Don't evaluate windows with too little history to judge a tail. */
const MIN_MONTHS_FOR_DETECTION = 37 // one trailing year + 24-month tail minimum

export interface TailCollapse {
  /** Peak trailing-12-month average monthly fiat income over the horizon. */
  peakMonthly: number
  /** Best trailing-12-month average within the final quarter (the tail level). */
  tailMonthly: number
  /** tailMonthly / peakMonthly (0..1). */
  ratio: number
  /** Months of plan remaining when the tail low window begins. */
  monthsRemainingAtTail: number
}

/**
 * Inspect a projection's monthly fiat income for a late-horizon collapse.
 * `monthsFromInitiation` aligns the rows to the plan horizon (rows[0] is the
 * initiation month in both the UI backtest windows and harness replays, so
 * rows.length IS months elapsed from initiation).
 * Returns null when there is no collapse (or not enough data to judge).
 */
export function detectTailCollapse(
  monthlyFiat: readonly number[],
  monthsFromInitiation: number,
): TailCollapse | null {
  const n = Math.min(monthlyFiat.length, monthsFromInitiation)
  if (n < MIN_MONTHS_FOR_DETECTION) return null

  // Trailing-12-month average at each month index (window ending at i, inclusive).
  const trailing = (end: number): number => {
    const from = Math.max(0, end - 11)
    let sum = 0
    for (let i = from; i <= end; i++) sum += monthlyFiat[i]!
    return sum / (end - from + 1)
  }

  // Peak trailing-12mo average across the whole evaluated horizon, AND where it
  // occurs. A collapse requires income to have REACHED a peak and then fallen
  // from it; a monotonically RISING path (early years far below a late peak) is
  // the opposite of a collapse and must not flag.
  let peakMonthly = 0
  let peakIdx = -1
  for (let i = 0; i < n; i++) {
    const t = trailing(i)
    if (t > peakMonthly) { peakMonthly = t; peakIdx = i }
  }
  if (peakMonthly <= 0 || peakIdx < 0) return null

  // Best (lowest) trailing-12mo average AFTER the peak — the tail level.
  let tailMonthly = Infinity
  for (let i = peakIdx; i < n; i++) tailMonthly = Math.min(tailMonthly, trailing(i))
  if (!Number.isFinite(tailMonthly)) return null

  const ratio = tailMonthly / peakMonthly
  if (ratio >= COLLAPSE_RATIO) return null

  // Anchor "when the collapse began" to the first month AFTER the peak that raw
  // monthly income dropped below the collapse level and stayed there (allowing
  // brief pauses/whipsaw of up to a year). Anchoring after the peak is what
  // separates a genuine fall-from-peak (collapse) from a low early income that
  // later rose (rising tail — never flags).
  const collapseLevel = peakMonthly * COLLAPSE_RATIO
  let firstBelow = -1
  for (let i = peakIdx; i < n; i++) {
    if (monthlyFiat[i]! < collapseLevel) {
      // Confirm it stays below (no recovery to >= level within the next 12 months).
      let recovered = false
      for (let j = i + 1; j < Math.min(n, i + 13); j++) {
        if (monthlyFiat[j]! >= collapseLevel) { recovered = true; break }
      }
      if (!recovered) { firstBelow = i; break }
    }
  }
  if (firstBelow < 0) return null
  const monthsRemainingAtTail = n - firstBelow

  if (monthsRemainingAtTail >= MIN_MONTHS_REMAINING_AT_COLLAPSE) {
    return { peakMonthly, tailMonthly, ratio, monthsRemainingAtTail }
  }
  return null
}
