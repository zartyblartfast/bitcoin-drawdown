import { describe, expect, it } from 'vitest'
import { runStartDateStress } from '../startDateStress.js'
import type { DrawdownInput } from '../types.js'
import type { MeanReversionIndex } from '../../services/bitcoin-card/types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 90,
  initiationDate: '2026-07',
  planningAge: 92,
  btcBalance: 1,
  retentionPct: 0,
  planningDiscountPct: 0,
}

function data(prices: number[]): MeanReversionIndex {
  const history = prices.map((price, index) => ({
    date: `20${String(10 + Math.floor(index / 12)).padStart(2, '0')}-${String(index % 12 + 1).padStart(2, '0')}-28`,
    price,
    fullIndex: 50,
    liteIndex: index === 0 ? 0 : 50,
    difference: 0,
  }))
  const latest = { ...history.at(-1)!, liteComponents: {}, fullAnchors: [] }
  return { source: { full: 'test', url: 'test', note: 'test', sourceQuality: 'api' }, methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] }, latest, stats: { recentDays: 0, recentMeanAbsoluteError: null, allDays: 0, allMeanAbsoluteError: null }, history, fetchedAt: '2026-07-23T00:00:00.000Z' }
}

describe('runStartDateStress', () => {
  it('summarizes every eligible historical start window rather than one residual path', () => {
    const summary = runStartDateStress(input, data([100, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 100, 100, 100]))

    expect(summary.sampleCount).toBe(4)
    expect(summary.firstYearFiatMonthly.p25).toBeLessThanOrEqual(summary.firstYearFiatMonthly.median)
    expect(summary.firstYearFiatMonthly.median).toBeLessThanOrEqual(summary.firstYearFiatMonthly.p75)
    expect(summary.firstYearMonthsReduced.shareWithAnyReduction).toBeGreaterThan(0)
    expect(summary.firstYearMonthsDeferred.shareWithAnyDeferral).toBeGreaterThan(0)
  })

  it('applies the selected policy across every historical start', () => {
    const marketData = data([100, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 100, 100, 100])
    const existing = runStartDateStress(input, marketData)
    const timed = runStartDateStress(input, marketData, undefined, 'bmri_timed_arva')
    const steady = runStartDateStress(input, marketData, undefined, 'steady_arva')

    expect(timed).toEqual(existing)
    expect(steady.sampleCount).toBe(existing.sampleCount)
    expect(steady.firstYearMonthsReduced).toEqual({ median: 0, shareWithAnyReduction: 0 })
    expect(steady.firstYearMonthsDeferred).toEqual({ median: 0, shareWithAnyDeferral: 0 })
  })

  it('changes only calendar horizon when a later planned date is selected, not a single future replay', () => {
    const marketData = data(Array.from({ length: 18 }, (_, index) => 100 + index * 10))
    expect(runStartDateStress(input, marketData).sampleCount).toBe(7)
    expect(runStartDateStress({ ...input, initiationDate: '2027-07' }, marketData).sampleCount).toBe(7)
  })
})
