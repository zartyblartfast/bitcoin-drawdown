import { describe, expect, it } from 'vitest'
import { buildFanSeries } from '../fanChart.ts'
import type { BacktestWindowResult, ProjectionRow, ProjectionResult } from '../types.js'

function row(month: number, endBtc: number, actualBtc: number): ProjectionRow {
  return {
    year: 2026 + Math.floor(month / 12), month: (month % 12) + 1, ageFraction: 65,
    btcPrice: 100, startBtc: endBtc + actualBtc, arvaTargetBtc: actualBtc, cycleMultiplier: 1,
    bmriIndex: 50, recommendedBtc: actualBtc, recommendedFiat: actualBtc * 100,
    actualBtc, actualFiat: actualBtc * 100, deferredBtc: 0, endBtc,
    cycleRegime: 'neutral', depleted: false, reviewed: false,
  }
}

function windowOf(rows: ProjectionRow[]): BacktestWindowResult {
  const result: ProjectionResult = {
    rows,
    summary: {
      survives: true, depletionAge: null, depletionAgeFraction: null,
      finalBtcBalance: rows[rows.length - 1]?.endBtc ?? 0, retentionBtc: 0,
      totalFiatWithdrawn: 0, totalBtcWithdrawn: 0, avgMonthlyIncome: 0,
      minMonthlyIncome: 0, maxMonthlyIncome: 0, monthsFullyDeferred: 0,
    },
    warnings: [],
    phase: { phase: 'active_drawdown', monthsToInitiation: 0, monthsRemaining: rows.length, currentYear: 2026, currentMonth: 6 },
  }
  return { startLabel: '2026-06', startYear: 2026, regime: 'neutral', result }
}

describe('buildFanSeries', () => {
  it('computes percentiles and mean per month across windows', () => {
    const w1 = windowOf([row(0, 1.0, 0.1), row(1, 0.9, 0.1)])
    const w2 = windowOf([row(0, 3.0, 0.3), row(1, 2.7, 0.3)])
    const fan = buildFanSeries([w1, w2], r => r.endBtc)
    expect(fan).toHaveLength(2)
    expect(fan[0]!.p50).toBeCloseTo(2.0, 6)
    expect(fan[0]!.mean).toBeCloseTo(2.0, 6)
    expect(fan[0]!.count).toBe(2)
    expect(fan[1]!.p50).toBeCloseTo(1.8, 6)
  })

  it('handles windows of unequal length (count shrinks past the short one)', () => {
    const w1 = windowOf([row(0, 1.0, 0.1)])
    const w2 = windowOf([row(0, 3.0, 0.3), row(1, 2.7, 0.3), row(2, 2.4, 0.3)])
    const fan = buildFanSeries([w1, w2], r => r.endBtc)
    expect(fan).toHaveLength(3)
    expect(fan[0]!.count).toBe(2)
    expect(fan[1]!.count).toBe(1)
    expect(fan[2]!.count).toBe(1)
    expect(fan[2]!.p50).toBeCloseTo(2.4, 6)
  })

  it('returns empty for no windows', () => {
    expect(buildFanSeries([], r => r.endBtc)).toEqual([])
  })
})
