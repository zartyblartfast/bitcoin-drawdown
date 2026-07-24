/**
 * Bitcoin Drawdown — forward plan projection.
 *
 * Answers the question the backtest cannot: "starting from TODAY's price and my
 * CURRENT stack, what would the plan look like month by month?"
 *
 * Price path construction (agreed design, see docs/STRATEGY.md):
 *   1. Baseline: the fitted power-law MEDIAN trend, anchored to live spot at the
 *      last observed month (so the projection starts from reality, not the line).
 *   2. Wiggles: historical residuals (actual / median-trend) stitched on in
 *      calendar blocks. Each block keeps its own BMRI sequence, so price and
 *      cycle signal stay coherent (a real bear-market residual block comes with
 *      real bear-market BMRI values — pauses behave realistically).
 *   3. Deterministic per `seed`: same seed → same block order → same path.
 *
 * Two variants are always run:
 *   - `stitched`: trend + residual blocks (the headline "one plausible future")
 *   - `smooth`:   trend only (no wiggles) — a floor/comparison, and a sanity
 *                 bound on how much the stitched path's pauses cost
 *
 * This is a PROJECTION TO PLAN AGAINST, not a price forecast. The trend is the
 * historically fitted growth curve; the residuals replay past cycle behaviour.
 * Neither predicts the future. Label it visibly when shown to users.
 *
 * Pure function. No I/O. Deterministic given the same inputs + seed.
 */

import { runDrawdown, type ReviewProjectionContext } from './simulator.js'
import { computeCycleSignal } from './cycleSignal.js'
import {
  type DrawdownInput,
  type ProjectionResult,
  type CycleConfig,
  type CycleSignal,
  DEFAULT_CYCLE_CONFIG,
} from './types.js'
import { fitPowerLaw, trendPriceAt, monthlyLogStep, type PowerLawFit } from './powerLaw.js'
import { deriveTimeline, monthsBetweenYm } from './timeline.js'
import { resampleToMonthEnd } from './backtest.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../services/bitcoin-card/types.js'
import { signalForPolicy } from './withdrawalPolicy.js'
import type { WithdrawalPolicy } from './planBundle.js'

// ── Public types ──

/**
 * Decision-relevant stats for the Plan tab, extracted from the stitched path.
 * All fiat figures are nominal dollars of their own month — the headline is the
 * START of the plan (first year), not a long-horizon average that hides the
 * compounding tail.
 */
export interface ForwardPlanStats {
  /** Headline: mean monthly income over the first 12 months of drawdown ("about $X/month to start"). */
  startingMonthlyIncome: number
  /** Mean monthly income over the final 12 months (shows the shape's other end). */
  finalYearMonthlyIncome: number
  /**
   * Pause behaviour, aggregated across `statSeeds` stitched runs so one lucky
   * seed can't report "never pauses": median months with a fully-paused
   * withdrawal (multiplier-driven zero), and the share of seeds that paused at
   * least once.
   */
  pauses: { medianMonths: number; shareOfSeedsWithPause: number; seeds: number }
}

export interface ForwardPlanOptions {
  /** Scales each monthly log-trend increment; 1 preserves production behaviour exactly. */
  trendGrowthScale?: number
  /** Withdrawal timing policy; defaults to the pre-optionality BMRI-timed behaviour. */
  policy?: WithdrawalPolicy
}

export interface ForwardPlanResult {
  /** The headline projection: trend + stitched historical residuals. */
  stitched: ProjectionResult
  /** Trend-only projection (no cycle wiggles) — comparison floor. */
  smooth: ProjectionResult
  /** Price at initiation, per variant (pre-initiation stage reprices fiat value only, never coin amount). */
  priceAtInitiation: { stitched: number; smooth: number }
  /** Spot price the projection is anchored to (latest observed). */
  spotPrice: number
  /** Last observed data month the anchor is taken from, "YYYY-MM". */
  anchorMonth: string
  /** The power-law fit used (for display: implied growth now, decaying). */
  fit: PowerLawFit
  /** Residual block length in months (how the wiggles were stitched). */
  blockMonths: number
  /** Decision-relevant stats extracted from the stitched path (+ seed sweep for pauses). */
  stats: ForwardPlanStats
  /** Aggregated warnings from both runs plus construction notes. */
  warnings: string[]
}

// ── Stats extraction ──

function meanYearIncome(rows: ProjectionResult['rows'], slice: 'first' | 'last'): number {
  if (rows.length === 0) return 0
  const year = slice === 'first' ? rows.slice(0, 12) : rows.slice(-12)
  return year.reduce((s, r) => s + r.actualFiat, 0) / year.length
}

function medianOf(xs: number[]): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!
}

// ── Deterministic PRNG (mulberry32) ──

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── Residual extraction ──

interface ResidualMonth {
  /** ln(actual / median-trend) for this historical month. */
  logResidual: number
  /** BMRI liteIndex observed this month (kept paired with the residual). */
  liteIndex: number
}

/**
 * Compute per-month log residuals of observed price vs the fitted median trend.
 * Months too close to genesis (unstable ln(t)) are dropped, matching the fit's
 * own exclusion.
 */
function extractResiduals(
  history: MeanReversionHistoryPoint[],
  fit: PowerLawFit,
): ResidualMonth[] {
  const out: ResidualMonth[] = []
  for (const p of history) {
    const trend = trendPriceAt(fit, p.date, 0.5)
    if (trend <= 0 || p.price <= 0) continue
    out.push({ logResidual: Math.log(p.price / trend), liteIndex: p.liteIndex })
  }
  return out
}

/**
 * Stitch a forward residual sequence by sampling contiguous blocks of historical
 * residuals and laying them end to end. Block boundaries preserve intra-block
 * autocorrelation (a bear market lasts months, not one independent coin flip).
 *
 * Returns one residual per forward month, cycling/repeating the tail if the
 * horizon is longer than the available history.
 */
function stitchResiduals(
  residuals: ResidualMonth[],
  totalMonths: number,
  blockMonths: number,
  seed: number,
): ResidualMonth[] {
  const out: ResidualMonth[] = []
  if (residuals.length === 0 || totalMonths <= 0) {
    while (out.length < totalMonths) out.push({ logResidual: 0, liteIndex: 50 })
    return out
  }
  const rand = mulberry32(seed)
  const maxStart = Math.max(0, residuals.length - blockMonths)
  while (out.length < totalMonths) {
    const start = Math.floor(rand() * (maxStart + 1))
    for (let i = 0; i < blockMonths && out.length < totalMonths; i++) {
      const r = residuals[Math.min(start + i, residuals.length - 1)]!
      out.push(r)
    }
  }
  return out
}

// ── Path construction ──

const MONTH_MS = (365.25 / 12) * 86_400_000

function addOneMonth(date: string): string {
  return new Date(Date.parse(date) + MONTH_MS).toISOString().slice(0, 10)
}

/**
 * Build the forward price path: spot-anchored power-law trend, optionally with
 * stitched residuals. Starts at `spotPrice` on the month AFTER `anchorMonth`
 * and projects `totalMonths` forward.
 *
 * With residuals, each month's price = trend-chain so far × exp(logResidual),
 * i.e. the trend compounds from the anchored spot and the residual is the
 * multiplier that puts it above/below trend. The residual's own mean is NOT
 * re-centered: historical mean residual is ≈0 by OLS construction, so the
 * stitched path drifts back toward the trend on average (no systematic bias).
 */
function buildForwardPath(
  anchorMonth: string,
  spotPrice: number,
  fit: PowerLawFit,
  residuals: ResidualMonth[] | null,
  totalMonths: number,
  trendGrowthScale = 1,
): { prices: number[]; liteIndexSeries: number[] } {
  const prices: number[] = []
  const liteIndexSeries: number[] = []
  let trendLevel = spotPrice
  let cursor = anchorMonth.slice(0, 10)
  for (let i = 0; i < totalMonths; i++) {
    trendLevel *= Math.exp(monthlyLogStep(fit, cursor) * trendGrowthScale)
    const r = residuals ? residuals[i]! : null
    prices.push(r ? trendLevel * Math.exp(r.logResidual) : trendLevel)
    liteIndexSeries.push(r ? r.liteIndex : 50)
    cursor = addOneMonth(cursor)
  }
  return { prices, liteIndexSeries }
}

// ── Main entry ──

/**
 * Run the forward plan projection.
 *
 * @param input    scenario inputs (unchanged — the two-stage timeline drives it)
 * @param bmriData BMRI + price history from bitcoin-card
 * @param seed     deterministic seed for residual block order (default 42)
 * @param config   cycle config (defaults to DEFAULT_CYCLE_CONFIG)
 * @param blockMonths residual stitch block length (default 12 — one calendar year)
 */
export function runForwardPlan(
  input: DrawdownInput,
  bmriData: MeanReversionIndex,
  seed = 42,
  config: CycleConfig = DEFAULT_CYCLE_CONFIG,
  blockMonths = 12,
  reviewContext?: ReviewProjectionContext,
  options: ForwardPlanOptions = {},
): ForwardPlanResult {
  const trendGrowthScale = Number.isFinite(options.trendGrowthScale) && (options.trendGrowthScale ?? 1) >= 0 ? options.trendGrowthScale ?? 1 : 1
  const policy = options.policy ?? 'bmri_timed_arva'
  const policyReviewContext = reviewContext?.currentMarket
    ? {
        ...reviewContext,
        currentMarket: {
          ...reviewContext.currentMarket,
          cycleSignal: signalForPolicy(policy, reviewContext.currentMarket.cycleSignal),
        },
      }
    : reviewContext
  const warnings: string[] = []
  const history = resampleToMonthEnd(bmriData.history)
  const spotPrice = bmriData.latest.price
  const anchorMonth = (history.length > 0 ? history[history.length - 1]!.date : bmriData.latest.date).slice(0, 7)

  if (history.length === 0) {
    const empty: ProjectionResult = { rows: [], summary: emptySummary(input), warnings: ['Empty BMRI history.'], phase: inferPhaseSafe(input) }
    return {
      stitched: empty, smooth: empty,
      priceAtInitiation: { stitched: spotPrice, smooth: spotPrice },
      spotPrice, anchorMonth, fit: { beta: 0, bands: [], r2: 0, residualStd: 0, n: 0 },
      blockMonths,
      stats: { startingMonthlyIncome: 0, finalYearMonthlyIncome: 0, pauses: { medianMonths: 0, shareOfSeedsWithPause: 0, seeds: 0 } },
      warnings: ['Empty BMRI history.'],
    }
  }

  // Fit the power law. If history is too short for a stable fit, degrade to a
  // flat-spot path (no trend growth, no residuals) rather than crashing — the
  // user still gets a projection, with a loud warning that it's price-flat.
  let fit: PowerLawFit
  try {
    fit = fitPowerLaw(history.map(p => ({ date: p.date, price: p.price })), [0.5])
  } catch {
    warnings.push(
      `History too short for a power-law fit (${history.length} months < 24). ` +
      `Projection holds prices flat at spot $${Math.round(spotPrice).toLocaleString('en-US')} — treat as a floor, not a plan.`,
    )
    const flatRows = runDrawdown(
      input,
      Array.from({ length: deriveTimeline(input).drawdownMonths }, () => spotPrice),
      () => signalForPolicy(policy, computeCycleSignal(50, 'neutral', config)),
      policyReviewContext,
    )
    const emptyFit: PowerLawFit = { beta: 0, bands: [], r2: 0, residualStd: 0, n: history.length }
    return {
      stitched: flatRows, smooth: flatRows,
      priceAtInitiation: { stitched: spotPrice, smooth: spotPrice },
      spotPrice, anchorMonth, fit: emptyFit, blockMonths,
      stats: {
        startingMonthlyIncome: meanYearIncome(flatRows.rows, 'first'),
        finalYearMonthlyIncome: meanYearIncome(flatRows.rows, 'last'),
        // Flat path uses a neutral signal — it never pauses; say so honestly (0 seeds swept).
        pauses: { medianMonths: 0, shareOfSeedsWithPause: 0, seeds: 0 },
      },
      warnings: [...warnings, ...flatRows.warnings],
    }
  }
  const tl = deriveTimeline(input)
  const totalMonths = tl.preInitiationMonths + tl.drawdownMonths

  warnings.push(
    `Secular trend assumption: monthly fitted power-law log-growth increments are scaled to ${trendGrowthScale.toFixed(1)}×. This is a sensitivity assumption, not a forecast or probability.`,
  )
  // Sanity: the power law extrapolates the PAST fitted growth; it is not a forecast.
  warnings.push(
    `Forward projection: anchored to spot $${Math.round(spotPrice).toLocaleString('en-US')} at ${anchorMonth}, ` +
    `growing along the fitted power-law trend (~${(fit.beta / ((Date.parse(anchorMonth) - Date.UTC(2009, 0, 3)) / 86_400_000 / 365.25) * 100).toFixed(0)}%/yr now, decaying). ` +
    `This is a planning projection, not a price forecast.`,
  )

  // 1) Stitched variant: trend + residual blocks (residuals extracted once; the
  // per-seed stitching happens inside runStitched below).
  const allResiduals = extractResiduals(history, fit)

  // 2) Smooth variant: trend only.
  const smoothPath = buildForwardPath(anchorMonth, spotPrice, fit, null, totalMonths, trendGrowthScale)

  // Split into pre-initiation (fiat repricing only — coin amount is unchanged,
  // matching the two-stage model) and drawdown (runDrawdown) slices.
  const pre = tl.preInitiationMonths
  const smoothDrawdown = smoothPath.prices.slice(pre)

  // Signal functions: stitched uses the residual-paired BMRI; smooth uses neutral.
  const makeSignalFn = (liteIndexSeries: number[] | null) => {
    let offset = 0
    return (_year: number, _month: number): CycleSignal => {
      const lite = liteIndexSeries ? (liteIndexSeries[pre + offset] ?? 50) : 50
      offset++
      return signalForPolicy(policy, computeCycleSignal(lite, 'neutral', config))
    }
  }

  /** Run one stitched projection at a given seed (factored out for the seed sweep).
   *  Returns the result plus the full forward price series (pre + drawdown). */
  const runStitched = (s: number): { result: ProjectionResult; liteIndexSeries: number[]; prices: number[] } => {
    const residuals = stitchResiduals(allResiduals, totalMonths, blockMonths, s)
    const path = buildForwardPath(anchorMonth, spotPrice, fit, residuals, totalMonths, trendGrowthScale)
    // btcBalance is a coin amount as of preInitiationDate — it does NOT change
    // over the pre-initiation stage; input passes through unchanged.
    const result = runDrawdown(input, path.prices.slice(pre), makeSignalFn(path.liteIndexSeries), policyReviewContext)
    return { result, liteIndexSeries: path.liteIndexSeries, prices: path.prices }
  }

  const stitchedRun = runStitched(seed)
  const stitched = stitchedRun.result

  const priceAtInitiation = {
    stitched: pre > 0 && stitchedRun.prices.length >= pre ? stitchedRun.prices[pre - 1]! : spotPrice,
    smooth: pre > 0 && smoothPath.prices.length >= pre ? smoothPath.prices[pre - 1]! : spotPrice,
  }
  const smooth = runDrawdown(input, smoothDrawdown, makeSignalFn(null), policyReviewContext)

  // Tag stitched rows with the BMRI index that drove each month (backtest does this via caller too).
  // Preserve the explicit current-market tag applied by runDrawdown for the review month.
  for (let i = 0; i < stitched.rows.length; i++) {
    const row = stitched.rows[i]!
    const monthKey = `${row.year}-${String(row.month).padStart(2, '0')}`
    if (!reviewContext?.currentMarket || monthKey !== reviewContext.asOfMonth) {
      row.bmriIndex = stitchedRun.liteIndexSeries[pre + i] ?? 0
    }
  }

  // ── Decision-relevant stats ──
  // Income: first/last-year means of the headline stitched path.
  // Pauses: median months-paused across a small deterministic seed sweep, so a
  // single lucky seed can't claim "never pauses". Seeds are derived from the
  // display seed to stay deterministic. Cheap: each run is a few hundred months.
  const STAT_SEEDS = 8
  const pauseCounts: number[] = []
  for (let k = 0; k < STAT_SEEDS; k++) {
    const s = (seed * 31 + k * 101) >>> 0
    const { result } = runStitched(s)
    pauseCounts.push(result.summary.monthsFullyDeferred)
  }
  const seedsWithPause = pauseCounts.filter(c => c > 0).length
  const stats: ForwardPlanStats = {
    startingMonthlyIncome: meanYearIncome(stitched.rows, 'first'),
    finalYearMonthlyIncome: meanYearIncome(stitched.rows, 'last'),
    pauses: {
      medianMonths: medianOf(pauseCounts),
      shareOfSeedsWithPause: pauseCounts.length > 0 ? seedsWithPause / pauseCounts.length : 0,
      seeds: pauseCounts.length,
    },
  }

  if (pre > 0) {
    warnings.push(
      `Pre-initiation stage: ${input.btcBalance.toFixed(4)} BTC rides the projection for ${pre} months; ` +
      `price at initiation $${Math.round(priceAtInitiation.stitched).toLocaleString('en-US')} (stitched) / ` +
      `$${Math.round(priceAtInitiation.smooth).toLocaleString('en-US')} (smooth).`,
    )
  }
  warnings.push(...stitched.warnings.map(w => `[stitched] ${w}`))
  warnings.push(...smooth.warnings.map(w => `[smooth] ${w}`))

  return {
    stitched,
    smooth,
    priceAtInitiation,
    spotPrice,
    anchorMonth,
    fit,
    blockMonths,
    stats,
    warnings,
  }
}

// ── Local helpers (avoid importing private simulator fns) ──

function inferPhaseSafe(input: DrawdownInput) {
  // Mirror inferPhase's shape without importing the private helper on the empty path.
  const tl = deriveTimeline(input)
  const now = new Date()
  const monthsToInit = monthsBetweenYm(now.getFullYear(), now.getMonth() + 1, tl.initiationYear, tl.initiationMonth)
  const phase = monthsToInit > 0 ? 'pre_drawdown' as const
    : monthsBetweenYm(now.getFullYear(), now.getMonth() + 1, tl.planningYear, tl.planningMonth) <= 0 ? 'past_planning' as const
    : 'active_drawdown' as const
  return { phase, monthsToInitiation: monthsToInit, monthsRemaining: tl.drawdownMonths, currentYear: now.getFullYear(), currentMonth: now.getMonth() + 1 }
}

function emptySummary(input: DrawdownInput) {
  return {
    survives: false, depletionAge: null, depletionAgeFraction: null,
    finalBtcBalance: input.btcBalance, retentionBtc: input.btcBalance * (input.retentionPct / 100),
    totalFiatWithdrawn: 0, totalBtcWithdrawn: 0, avgMonthlyIncome: 0,
    minMonthlyIncome: 0, maxMonthlyIncome: 0, monthsFullyDeferred: 0,
  }
}
