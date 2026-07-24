import { describe, expect, it } from 'vitest'
import { runPolicyComparison, runPolicyComparisonForBacktestWindow, type CycleSignal, type DrawdownInput } from '../index.js'
import { runBacktest } from '../backtest.js'
import type { MeanReversionIndex } from '../../services/bitcoin-card/types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-01',
  ageAtPreInitiation: 65,
  initiationDate: '2026-01',
  planningAge: 66,
  btcBalance: 1,
  retentionPct: 0,
  planningDiscountPct: 0,
}

const neutral: CycleSignal = { regime: 'neutral', multiplier: 1, source: 'BMRI neutral' }

describe('runPolicyComparison', () => {
  it('is byte-for-byte identical when every BMRI signal is neutral', () => {
    const comparison = runPolicyComparison(input, {
      id: 'neutral-observed-window',
      label: 'Neutral historical window',
      monthlyPrices: Array(12).fill(65_000),
      signals: Array(12).fill(neutral),
      observedMonths: 12,
      warnings: [],
    }, { currentPrice: 65_000 })

    expect(comparison.bmri.result.rows).toEqual(comparison.neutralArva.result.rows)
    expect(comparison.bmri.metrics).toEqual(comparison.neutralArva.metrics)
    expect(comparison.bmri.source).toEqual(comparison.neutralArva.source)
    expect(comparison.deltas.cumulativeBtcWithdrawn).toBe(0)
    expect(comparison.deltas.first12MonthAverageFiat).toBe(0)
  })

  it('changes only withdrawal timing in weak months and later carries deferred BTC through the real engine', () => {
    const comparison = runPolicyComparison(input, {
      id: 'weak-then-strong',
      label: 'Weak then strong fixture',
      monthlyPrices: Array(12).fill(65_000),
      signals: [
        { regime: 'bear_bottom', multiplier: 0, source: 'weak month' },
        { regime: 'value', multiplier: 0.5, source: 'weak month' },
        ...Array.from({ length: 10 }, () => ({ regime: 'peak' as const, multiplier: 2, source: 'strong month' })),
      ],
      observedMonths: 12,
      warnings: [],
    }, { currentPrice: 65_000 })

    expect(comparison.bmri.result.rows[0]!.recommendedBtc).toBe(0)
    expect(comparison.neutralArva.result.rows[0]!.recommendedBtc).toBeGreaterThan(0)
    expect(comparison.bmri.result.rows[0]!.deferredBtc).toBeGreaterThan(0)
    expect(comparison.bmri.result.rows[2]!.recommendedBtc).toBeGreaterThan(comparison.neutralArva.result.rows[2]!.recommendedBtc)
    expect(comparison.bmri.metrics.full.recoveredDeferredBtc).toBeGreaterThan(0)
    expect(comparison.bmri.result.rows.map(row => row.btcPrice)).toEqual(comparison.neutralArva.result.rows.map(row => row.btcPrice))
    expect(comparison.deltas.cumulativeBtcWithdrawn).toBeLessThan(0)
  })

  it('permits BMRI acceleration to borrow from later ARVA months without exceeding available BTC', () => {
    const comparison = runPolicyComparison(input, {
      id: 'strong-first',
      label: 'Strong first month fixture',
      monthlyPrices: Array(12).fill(65_000),
      signals: [{ regime: 'peak', multiplier: 3, source: 'strong month' }, ...Array(11).fill(neutral)],
      observedMonths: 12,
      warnings: [],
    }, { currentPrice: 65_000 })

    expect(comparison.bmri.result.rows[0]!.recommendedBtc).toBeGreaterThan(comparison.neutralArva.result.rows[0]!.recommendedBtc)
    expect(comparison.bmri.result.rows[0]!.deferredBtc).toBeLessThan(0)
    expect(comparison.bmri.result.rows.every(row => row.endBtc >= 0)).toBe(true)
  })

  it('keeps the observed boundary and model-tail qualification identical across both policies', () => {
    const comparison = runPolicyComparison(input, {
      id: 'observed-plus-tail',
      label: 'Observed plus modelled tail fixture',
      monthlyPrices: Array(12).fill(65_000),
      signals: Array(12).fill(neutral),
      observedMonths: 4,
      warnings: ['Months after the observed boundary are modelled.'],
    }, { currentPrice: 65_000 })

    expect(comparison.bmri.source.observedMonths).toBe(4)
    expect(comparison.neutralArva.source).toEqual(comparison.bmri.source)
    expect(comparison.bmri.metrics.observedMonths).toBe(4)
    expect(comparison.neutralArva.metrics.observedMonths).toBe(4)
    expect(comparison.bmri.metrics.full.includesModelledTail).toBe(true)
    expect(comparison.neutralArva.metrics.full.includesModelledTail).toBe(true)
    expect(comparison.bmri.warnings).toEqual(comparison.neutralArva.warnings)
  })

  it('runs a selected historical window from its stored simulator path without reselection', () => {
    const history = Array.from({ length: 13 }, (_, index) => ({
      date: `202${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}-28`,
      price: 60_000 + index * 1_000,
      fullIndex: index === 0 ? 0 : 50,
      liteIndex: index === 0 ? 0 : 50,
      difference: 0,
    }))
    const latest = { ...history.at(-1)!, liteComponents: {}, fullAnchors: [] }
    const data: MeanReversionIndex = { source: { full: 'test', url: 'test', note: 'test', sourceQuality: 'api' }, methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] }, latest, stats: { recentDays: 0, recentMeanAbsoluteError: null, allDays: 0, allMeanAbsoluteError: null }, history, fetchedAt: '2026-01-01T00:00:00.000Z' }
    const backtest = runBacktest(input, data, undefined, 100)
    const window = backtest.windows[0]!

    const comparison = runPolicyComparisonForBacktestWindow(input, window, 72_000)

    expect(comparison.bmri.source.id).toBe(window.startLabel)
    expect(comparison.bmri.result.rows.map(row => row.btcPrice)).toEqual(window.policyPath!.monthlyPrices.slice(0, comparison.bmri.result.rows.length))
    expect(comparison.bmri.metrics.observedMonths).toBe(window.observedMonths)
  })
})
