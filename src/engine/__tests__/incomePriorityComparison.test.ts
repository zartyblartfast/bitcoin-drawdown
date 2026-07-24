import { describe, expect, it } from 'vitest'
import { runBacktest } from '../backtest.js'
import { runIncomePriorityComparison } from '../incomePriorityComparison.js'
import type { CycleConfig, DrawdownInput } from '../types.js'
import type { PlanBundle } from '../planBundle.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../../services/bitcoin-card/types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-01',
  ageAtPreInitiation: 60,
  initiationDate: '2026-01',
  planningAge: 65,
  btcBalance: 1,
  retentionPct: 0,
  planningDiscountPct: 10,
}

function point(index: number): MeanReversionHistoryPoint {
  return {
    date: new Date(Date.UTC(2018 + Math.floor(index / 12), index % 12, 28)).toISOString().slice(0, 10),
    price: 10_000 * Math.pow(1.02, index),
    fullIndex: index % 3 === 0 ? 20 : 70,
    liteIndex: index % 3 === 0 ? 20 : 70,
    difference: 0,
  }
}

function market(): MeanReversionIndex {
  const history = Array.from({ length: 60 }, (_, index) => point(index))
  return {
    source: { full: 'test', url: 'test', note: 'test', sourceQuality: 'api' },
    methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] },
    latest: { ...history.at(-1)!, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: 0, recentMeanAbsoluteError: 0, allDays: 0, allMeanAbsoluteError: 0 },
    history,
    fetchedAt: '2026-01-01T00:00:00.000Z',
  }
}

const profile = {
  version: 3,
  metadata: { id: 'profile-1', name: 'Untouched profile', createdAt: '2026-01-01T00:00:00.000Z', monitoring: null },
  revisions: [{ id: 'revision-1', effectiveMonth: '2026-01', createdAt: '2026-01-01T00:00:00.000Z', input: { ...input }, inflationPct: 2, policy: 'bmri_timed_arva', note: null }],
  events: [],
  recommendations: [],
  reconciliations: [],
} as PlanBundle

describe('runIncomePriorityComparison', () => {
  it('does not mutate the active drawdown input, plan bundle, profile, or active budgeting rate', () => {
    const bmriData = market()
    const selectedWindows = runBacktest(input, bmriData, undefined, 100)
    const originalInput = structuredClone(input)
    const originalBundle = structuredClone(profile)
    const activeBudgetingRate = input.planningDiscountPct

    runIncomePriorityComparison(input, {
      backtest: selectedWindows,
      bmriData,
      currentPrice: bmriData.latest.price,
      reviewContext: { bundle: profile, asOfMonth: '2026-01' },
    })

    expect(input).toEqual(originalInput)
    expect(profile).toEqual(originalBundle)
    expect(input.planningDiscountPct).toBe(activeBudgetingRate)
  })

  it('applies one selected policy across every income-priority column', () => {
    const bmriData = market()
    const selectedWindows = runBacktest(input, bmriData, undefined, 100)
    const baseOptions = {
      backtest: selectedWindows,
      bmriData,
      currentPrice: bmriData.latest.price,
    }

    const existing = runIncomePriorityComparison(input, baseOptions)
    const timed = runIncomePriorityComparison(input, { ...baseOptions, policy: 'bmri_timed_arva' })
    const steady = runIncomePriorityComparison(input, { ...baseOptions, policy: 'steady_arva' })

    expect(timed).toEqual(existing)
    expect(Object.values(steady.priorities).every(priority => priority.illustration.metrics.reducedMonths === 0)).toBe(true)
  })

  it('does not let a modelled extension create a historical first-year sample', () => {
    const bmriData = market()
    const selectedWindows = runBacktest(input, bmriData, undefined, 100)
    const shortObserved = structuredClone(selectedWindows)
    shortObserved.windows = [{ ...shortObserved.windows[0]!, observedMonths: 6 }]

    const comparison = runIncomePriorityComparison(input, {
      backtest: shortObserved,
      bmriData,
      currentPrice: bmriData.latest.price,
    })

    expect(comparison.priorities.even.historical.sampleCount).toBe(0)
    expect(comparison.priorities.even.historical.firstYearFiatMonthly).toEqual({ p25: 0, median: 0, p75: 0 })
  })

  it('shows the tested early-versus-later BTC scheduling trade-off without assigning a winner', () => {
    const bmriData = market()
    const neutralConfig: CycleConfig = {
      bmriMultiplierMap: { 0: 1, 100: 1 },
      minMultiplier: 1,
      maxMultiplier: 1,
    }
    const selectedWindows = runBacktest(input, bmriData, neutralConfig, 100)

    const comparison = runIncomePriorityComparison(input, {
      backtest: selectedWindows,
      bmriData,
      currentPrice: bmriData.latest.price,
      config: neutralConfig,
    })

    expect(comparison.priorities.early.illustration.metrics.first12MonthAverageBtc)
      .toBeGreaterThan(comparison.priorities.later.illustration.metrics.first12MonthAverageBtc!)
    expect(comparison.priorities.later.illustration.remainingBtcAfterFirstYear)
      .toBeGreaterThan(comparison.priorities.early.illustration.remainingBtcAfterFirstYear)
    expect(comparison.priorities.early.label).toBe('More income early')
    expect(comparison.priorities.even.label).toBe('Even')
    expect(comparison.priorities.later.label).toBe('More income later')
    expect(comparison.priorities.early.planningDiscountPct).toBe(15)
    expect(comparison.priorities.even.planningDiscountPct).toBe(10)
    expect(comparison.priorities.later.planningDiscountPct).toBe(5)
    expect(comparison).not.toHaveProperty('winner')
  })
})
