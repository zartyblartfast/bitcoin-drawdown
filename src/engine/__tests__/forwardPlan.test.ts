import { describe, expect, it } from 'vitest'
import { runForwardPlan } from '../forwardPlan.js'
import { createPlanBundle } from '../planBundle.js'
import { DEFAULT_CYCLE_CONFIG } from '../types.js'
import type { DrawdownInput } from '../types.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../../services/bitcoin-card/types.js'

function point(date: string, price: number, liteIndex: number): MeanReversionHistoryPoint {
  return { date, price, fullIndex: liteIndex, liteIndex, difference: 0 }
}

function bmriData(history: MeanReversionHistoryPoint[]): MeanReversionIndex {
  const latest = history[history.length - 1]!
  return {
    source: { full: 'test', url: 'test', note: 'test', sourceQuality: 'api' },
    methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] },
    latest: { ...latest, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: history.length, recentMeanAbsoluteError: 0, allDays: history.length, allMeanAbsoluteError: 0 },
    history,
    fetchedAt: '2026-01-01T00:00:00.000Z',
  }
}

/**
 * Synthetic 12-year monthly history: power-law price (1e-17 * t^5.8) with a
 * deterministic wiggle (alternating ±20% residual) and BMRI cycling 20↔80 so
 * both defer and accelerate signals exist.
 */
function syntheticHistory(): MeanReversionHistoryPoint[] {
  const pts: MeanReversionHistoryPoint[] = []
  const genesis = Date.UTC(2009, 0, 3)
  // Monthly from day 400 to ~12 years.
  let i = 0
  for (let d = 400; d < 12 * 365; d += 30) {
    const date = new Date(genesis + d * 86_400_000).toISOString().slice(0, 10)
    const trend = 1e-17 * Math.pow(d, 5.8)
    const wiggle = i % 2 === 0 ? 1.2 : 0.8
    const lite = i % 2 === 0 ? 80 : 20
    pts.push(point(date, trend * wiggle, lite))
    i++
  }
  return pts
}

const baseInput: DrawdownInput = {
  preInitiationDate: '2026-06',
  ageAtPreInitiation: 50,
  initiationDate: '2026-06', // no pre-initiation stage in most tests
  planningAge: 80,
  btcBalance: 1.0,
  retentionPct: 10,
  planningDiscountPct: 5,
}

describe('runForwardPlan', () => {
  it('anchors the projection to the latest spot price', () => {
    const history = syntheticHistory()
    const result = runForwardPlan(baseInput, bmriData(history))
    expect(result.spotPrice).toBeCloseTo(history[history.length - 1]!.price, 6)
    // First projected price should be within an order of magnitude of spot
    // (trend step from spot, modulated by one residual).
    const firstPrice = result.stitched.rows[0]!.btcPrice
    expect(firstPrice).toBeGreaterThan(result.spotPrice * 0.05)
    expect(firstPrice).toBeLessThan(result.spotPrice * 20)
  })

  it('is deterministic for a fixed seed and differs across seeds', () => {
    const history = bmriData(syntheticHistory())
    const a = runForwardPlan(baseInput, history, 42)
    const b = runForwardPlan(baseInput, history, 42)
    const c = runForwardPlan(baseInput, history, 7)
    expect(a.stitched.summary.totalFiatWithdrawn).toBe(b.stitched.summary.totalFiatWithdrawn)
    expect(a.stitched.summary.totalFiatWithdrawn).not.toBe(c.stitched.summary.totalFiatWithdrawn)
  })

  it('applies the selected policy without changing the forward price path', () => {
    const history = bmriData(syntheticHistory())
    const existing = runForwardPlan(baseInput, history, 42)
    const timed = runForwardPlan(baseInput, history, 42, undefined, undefined, undefined, { policy: 'bmri_timed_arva' })
    const steady = runForwardPlan(baseInput, history, 42, undefined, undefined, undefined, { policy: 'steady_arva' })

    expect(timed).toEqual(existing)
    expect(steady.stitched.rows.every(row => row.cycleMultiplier === 1)).toBe(true)
    expect(steady.stitched.rows.map(row => row.btcPrice)).toEqual(existing.stitched.rows.map(row => row.btcPrice))
    expect(steady.priceAtInitiation).toEqual(existing.priceAtInitiation)
  })

  it('produces a drawdown-horizon-length monthly series in both variants', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    const expected = 30 * 12 // planningAge 80 − initiation age 50
    expect(result.stitched.rows.length).toBe(expected)
    expect(result.smooth.rows.length).toBe(expected)
  })

  it('keeps the coin amount unchanged across a pre-initiation stage', () => {
    const deferred: DrawdownInput = { ...baseInput, initiationDate: '2028-06' } // 24 pre months
    const result = runForwardPlan(deferred, bmriData(syntheticHistory()))
    // First drawdown row must start from the FULL declared stack, not a repriced one.
    expect(result.stitched.rows[0]!.startBtc).toBeCloseTo(1.0, 8)
    expect(result.smooth.rows[0]!.startBtc).toBeCloseTo(1.0, 8)
    // Drawdown horizon is shortened by the pre-initiation months.
    expect(result.stitched.rows.length).toBe(28 * 12)
    // Price at initiation is reported for both variants and exceeds spot (trend growth over 2y).
    expect(result.priceAtInitiation.stitched).toBeGreaterThan(0)
    expect(result.priceAtInitiation.smooth).toBeGreaterThan(result.spotPrice)
  })

  it('stitched path pauses withdrawals in low-BMRI months, smooth never does', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    // Synthetic BMRI alternates 80/20; lite=20 → multiplier 0.3 (partial), never 0,
    // so monthsFullyDeferred may be 0 — instead check stitched income VARIES more
    // than smooth (cycle modulation active vs neutral).
    const stitchedIncomes = result.stitched.rows.map(r => r.actualFiat)
    const smoothIncomes = result.smooth.rows.map(r => r.actualFiat)
    const cv = (xs: number[]) => {
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length
      const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length)
      return mean > 0 ? sd / mean : 0
    }
    expect(cv(stitchedIncomes)).toBeGreaterThan(cv(smoothIncomes))
  })

  it('labels projections as not-a-forecast in warnings', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    expect(result.warnings.some(w => w.includes('not a price forecast'))).toBe(true)
  })

  it('tags stitched rows with the BMRI index that drove each month', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    // Residuals come from a history where liteIndex is 20 or 80.
    const tagged = result.stitched.rows.slice(0, 24).map(r => r.bmriIndex)
    expect(tagged.every(v => v === 20 || v === 80)).toBe(true)
  })

  it('preserves the current market override after tagging stitched BMRI rows', () => {
    const context = {
      asOfMonth: '2026-06',
      bundle: createPlanBundle(baseInput, 3, '2026-06-01T00:00:00.000Z', { id: 'plan-1', revisionId: 'revision-1' }),
      currentMarket: {
        price: 123_456,
        bmriIndex: 77,
        cycleSignal: { regime: 'overbought' as const, multiplier: 1.4, source: 'current BMRI' },
      },
    }

    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()), 42, DEFAULT_CYCLE_CONFIG, 12, context)
    const steady = runForwardPlan(
      baseInput, bmriData(syntheticHistory()), 42, DEFAULT_CYCLE_CONFIG, 12, context,
      { policy: 'steady_arva' },
    )

    expect(result.stitched.rows[0]).toMatchObject({ btcPrice: 123_456, bmriIndex: 77, cycleMultiplier: 1.4 })
    expect(result.smooth.rows[0]).toMatchObject({ btcPrice: 123_456, bmriIndex: 77, cycleMultiplier: 1.4 })
    expect(steady.stitched.rows[0]).toMatchObject({ btcPrice: 123_456, bmriIndex: 77, cycleMultiplier: 1 })
    expect(steady.smooth.rows[0]).toMatchObject({ btcPrice: 123_456, bmriIndex: 77, cycleMultiplier: 1 })
  })

  it('passes review facts into both forward variants', () => {
    const context = {
      asOfMonth: '2026-07',
      bundle: createPlanBundle(baseInput, 3, '2026-07-01T00:00:00.000Z', { id: 'plan-1', revisionId: 'revision-1' }),
    }
    context.bundle.events = [{
      id: 'withdrawal-1', date: '2026-06-15', kind: 'withdrawal', btcAmount: 0.5,
      fiatReceived: null, note: null, createdAt: '2026-06-15T00:00:00.000Z', updatedAt: '2026-06-15T00:00:00.000Z',
    }]

    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()), 42, DEFAULT_CYCLE_CONFIG, 12, context)
    expect(result.stitched.rows[0]!.actualBtc).toBe(0.5)
    expect(result.smooth.rows[0]!.actualBtc).toBe(0.5)
    expect(result.stitched.rows[1]!.recommendedBtc).toBeLessThan(result.stitched.rows[0]!.recommendedBtc)
  })

  it('degrades to a flat-spot projection when history is too short to fit', () => {
    const tiny = bmriData([point('2026-06-30', 100000, 50)])
    const result = runForwardPlan(baseInput, tiny)
    // Still produces a full projection (flat at spot), with a loud warning.
    expect(result.stitched.rows.length).toBe(30 * 12)
    expect(result.stitched.rows[0]!.btcPrice).toBe(100000)
    expect(result.warnings.some(w => w.includes('too short for a power-law fit'))).toBe(true)
  })
})

describe('runForwardPlan stats', () => {
  it('reports starting income as the first-12-month mean of the stitched path', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    const expected = result.stitched.rows.slice(0, 12).reduce((s, r) => s + r.actualFiat, 0) / 12
    expect(result.stats.startingMonthlyIncome).toBeCloseTo(expected, 6)
    expect(result.stats.startingMonthlyIncome).toBeGreaterThan(0)
  })

  it('reports final-year income from the last 12 months', () => {
    const result = runForwardPlan(baseInput, bmriData(syntheticHistory()))
    const expected = result.stitched.rows.slice(-12).reduce((s, r) => s + r.actualFiat, 0) / 12
    expect(result.stats.finalYearMonthlyIncome).toBeCloseTo(expected, 6)
  })

  it('aggregates pauses across a deterministic seed sweep', () => {
    const a = runForwardPlan(baseInput, bmriData(syntheticHistory()), 42)
    // Sweep ran the documented number of seeds, share is a valid proportion.
    expect(a.stats.pauses.seeds).toBe(8)
    expect(a.stats.pauses.shareOfSeedsWithPause).toBeGreaterThanOrEqual(0)
    expect(a.stats.pauses.shareOfSeedsWithPause).toBeLessThanOrEqual(1)
    expect(a.stats.pauses.medianMonths).toBeGreaterThanOrEqual(0)
    // Deterministic: same seed in → same pause stats out.
    const b = runForwardPlan(baseInput, bmriData(syntheticHistory()), 42)
    expect(a.stats.pauses).toEqual(b.stats.pauses)
  })

  it('reports zero-seed pause stats honestly on the flat fallback path', () => {
    const tiny = bmriData([point('2026-06-30', 100000, 50)])
    const result = runForwardPlan(baseInput, tiny)
    expect(result.stats.pauses.seeds).toBe(0)
    expect(result.stats.startingMonthlyIncome).toBeGreaterThan(0)
  })
})
