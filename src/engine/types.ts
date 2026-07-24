/**
 * Bitcoin Drawdown v2 — engine types (USD-only).
 *
 * One strategy: ARVA smooth amortization path, with BMRI cycle timing modulation.
 * Review function: monthly log of recommended vs actual withdrawals, user-correctable.
 *
 * Vendored bitcoin-card API at ../services/bitcoin-card/ (MIT, (c) 2026 zartyblartfast).
 */

import type { BitcoinRiskBand } from '../services/bitcoin-card/types.js'

// ── Strategy configuration (tunable) ──

/** Tunable BMRI → withdrawal multiplier mapping. */
export interface CycleConfig {
  /** BMRI liteIndex thresholds → multiplier. Values between points are linearly interpolated.
   *  e.g. { 0: 0.0, 20: 0.3, 35: 0.7, 50: 1.0, 65: 1.0, 80: 2.0, 90: 3.0 }
   *  Lower BMRI (oversold) → lower multiplier (defer). Higher BMRI (overbought) → higher multiplier (accelerate). */
  bmriMultiplierMap: Record<number, number>
  /** Optional per-band overrides that replace the interpolated BMRI value. */
  riskBandOverrides?: Partial<Record<BitcoinRiskBand, number>>
  /** Absolute ceiling: withdrawal multiplier never exceeds this (prevents borrowing too far ahead). */
  maxMultiplier: number
  /** Absolute floor: multiplier never goes below this (prevents infinite deferral). */
  minMultiplier: number
}

/** Default cycle config — conservative starting point, designed to be tuned. */
export const DEFAULT_CYCLE_CONFIG: CycleConfig = {
  bmriMultiplierMap: {
    0: 0.0,    // extreme oversold → defer everything
    15: 0.3,   // deep value → take 30%
    30: 0.7,   // value → take 70%
    50: 1.0,   // neutral → take baseline (ARVA target)
    70: 1.2,   // warm → take 120%
    85: 2.0,   // expensive → take 200%
    95: 3.0,   // overheated → take 300%
  },
  riskBandOverrides: {
    extreme: 4.0,    // extreme risk → aggressive selling
    deep_value: 0.0, // deepest value → defer all
  },
  maxMultiplier: 4.0,
  minMultiplier: 0.0,
}

// ── Cycle signal ──

export type CycleRegime = 'peak' | 'overbought' | 'warm' | 'neutral' | 'value' | 'deep_value' | 'bear_bottom'

export interface CycleSignal {
  regime: CycleRegime
  multiplier: number
  /** BMRI reading used to derive this signal when available (0–100). */
  bmriIndex?: number
  source: string // human-readable, e.g. "BMRI lite=67, risk=elevated → 1.2x"
}

// ── User input ──

export interface DrawdownInput {
  /**
   * Month and year the user's declared age + BTC balance are "as of", "YYYY-MM"
   * (e.g., "2026-06"). This anchors the PRE-INITIATION stage: the stack rides a
   * price projection from here to initiationDate, and the user's age advances by
   * the elapsed months. When the user's real position changes, they update
   * btcBalance and/or this date.
   */
  preInitiationDate: string
  /** User's age (years) on preInitiationDate (e.g., 65). */
  ageAtPreInitiation: number
  /** Month and year when drawdowns begin, "YYYY-MM" (e.g., "2028-06"). */
  initiationDate: string
  /** Planning horizon end age. Withdrawals aim to finish by this age inclusive. */
  planningAge: number
  /** Bitcoin holding in BTC as of preInitiationDate (user keeps updated). */
  btcBalance: number
  /** Percentage of initial BTC to retain by planning age (0-100). 0 = full depletion. */
  retentionPct: number
  /**
   * Planning discount rate, percent per year (e.g., 5).
   *
   * NOT a Bitcoin price forecast. This is the assumed return on the UNSPENT
   * remainder used by the ARVA amortization (the discount rate `r` in the PMT
   * annuity formula). It controls budgeting conservatism — how much of the
   * stack you may spend early vs. hold back — and therefore the SHAPE of the
   * income curve. The actual price path enters the model independently, every
   * month, via the live BTC price. Set LOW (~5%) for a safe thin-start/fat-end
   * income shape. See docs/STRATEGY.md §5.
   */
  planningDiscountPct: number
}

// ── Phase ──

export type UserPhase = 'pre_drawdown' | 'active_drawdown' | 'past_planning'

export interface PhaseInfo {
  phase: UserPhase
  /** Months until drawdown begins (negative if already started). */
  monthsToInitiation: number
  /** Months remaining in the drawdown, measured from initiation (matches runDrawdown's horizon). */
  monthsRemaining: number
  /** Calendar year-month pair, e.g. {year: 2026, month: 6}. */
  currentYear: number
  currentMonth: number
}

// ── Projection row (monthly) ──

export interface ProjectionReviewInfo {
  rowKind: 'historical' | 'current_review' | 'projected'
  actualWithdrawalBtc: number | null
  actualAddedBtc: number
  reconciliationBtc: number
  snapshot: {
    revisionId: string
    capturedAt: string
    policy: import('./planBundle.js').WithdrawalPolicy
    recommendedBtc: number
    recommendedFiatAtSpot: number
    spotPrice: number
    bmriIndex: number | null
    cycleMultiplier: number
    cycleRegime: CycleRegime
    reason: string
  } | null
}

export interface ProjectionRow {
  year: number
  month: number // 1-12
  ageFraction: number // e.g., 65.5
  btcPrice: number
  startBtc: number
  /** ARVA target monthly withdrawal in BTC (the smooth amortization baseline). */
  arvaTargetBtc: number
  /** BMRI cycle multiplier this month. */
  cycleMultiplier: number
  /** BMRI liteIndex value for this month (if from historical data). */
  bmriIndex: number
  /** Recommended BTC withdrawal = arvaTargetBtc * cycleMultiplier, capped at available. */
  recommendedBtc: number
  /** Recommended fiat = recommendedBtc * btcPrice. */
  recommendedFiat: number
  /** Actual BTC withdrawn (from review log; defaults to recommended if not recorded). */
  actualBtc: number
  /** Actual fiat = actualBtc * btcPrice. */
  actualFiat: number
  /** BTC deferred this month (positive = lent to future, negative = borrowed from future). */
  deferredBtc: number
  endBtc: number
  cycleRegime: CycleRegime
  depleted: boolean
  /** Review facts/snapshot when projection is replayed against a living plan. */
  review?: ProjectionReviewInfo
  /** Has this month been reviewed by the user? false = recommendation assumed. */
  reviewed: boolean
}

// ── Summary ──

export interface ProjectionSummary {
  survives: boolean
  /** Age at depletion, null if survived or on-target (depletion at planningAge is success). */
  depletionAge: number | null
  depletionAgeFraction: number | null
  finalBtcBalance: number
  retentionBtc: number
  totalFiatWithdrawn: number
  totalBtcWithdrawn: number
  avgMonthlyIncome: number
  minMonthlyIncome: number
  maxMonthlyIncome: number
  monthsFullyDeferred: number
}

// ── Full result ──

export interface ProjectionResult {
  rows: ProjectionRow[]
  summary: ProjectionSummary
  warnings: string[]
  phase: PhaseInfo
}

// ── Review log (persisted) ──

export interface ReviewEntry {
  year: number
  month: number
  recommendedBtc: number
  recommendedFiat: number
  actualBtc: number | null // null = recommendation assumed
  actualFiat: number | null
  btcPrice: number
  cycleMultiplier: number
  cycleRegime: CycleRegime
}

/** Review log: historical record of recommendations vs actuals. */
export interface ReviewLog {
  entries: ReviewEntry[]
  lastReviewedYear: number
  lastReviewedMonth: number
}

// ── Backtest ──

export interface BacktestWindowPath {
  /** Exact rebased observed/modelled price rows passed to the simulator. */
  monthlyPrices: number[]
  /** Exact BMRI-derived signal rows passed to the simulator. */
  signals: CycleSignal[]
}

export interface BacktestWindowResult {
  /** Label for this historical window, e.g., "2015-03" (year start). */
  startLabel: string
  /** Start year of the window. */
  startYear: number
  /** The BMRI regime label for this window. */
  regime: CycleRegime
  /** The projection result over this price path. */
  result: ProjectionResult
  /** Observed month-end rows available from this window's own start before any modelled tail. */
  observedMonths: number
  /** Exact simulator inputs for controlled policy comparisons; absent in lightweight test fixtures. */
  policyPath?: BacktestWindowPath
}

export interface BacktestResult {
  /** Current BMRI-derived regime. */
  currentRegime: CycleRegime
  /** Number of historical windows found matching the regime. */
  matchingWindows: number
  /** All windows run. */
  windows: BacktestWindowResult[]
  /** Aggregates. */
  summary: {
    survivalRate: number
    avgMonthlyIncome: number
    minMonthlyIncome: number
    maxMonthlyIncome: number
    avgFinalBtc: number
    depletionAges: number[]
    monthsFullyDeferredAvg: number
  }
  /** The cycle config used for this backtest. */
  cycleConfig: CycleConfig
  /**
   * Total month-end observations in the source history. Each window has its own
   * smaller `observedMonths` boundary because windows begin at different offsets.
   */
  historyMonths: number
  warnings: string[]
}

// ── Constants ──

export const SATS_PER_BTC = 100_000_000

/** Months per year for calendar math. */
export const MONTHS_PER_YEAR = 12
