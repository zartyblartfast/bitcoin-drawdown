import { describe, expect, it } from 'vitest'
import { buildFanSeries, buildFanTooltipRows, buildWindowSeries } from '../fanChart.ts'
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
  return { startLabel: '2026-06', startYear: 2026, regime: 'neutral', observedMonths: rows.length, result }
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

describe('buildFanTooltipRows', () => {
  it('returns raw percentile edges, not stack spans or log values', () => {
    const point = { month: 3, p10: 10, p25: 40, p50: 100, p75: 160, p90: 300, mean: 122, count: 5 }
    const rows = buildFanTooltipRows(point)
    const byLabel = Object.fromEntries(rows.map(r => [r.label, r.value]))
    // The recharts stacked areas carry p90-p10 (=290) and p75-p25 (=120) as
    // their values; the tooltip must show the real edges instead.
    expect(byLabel['p90']).toBe(300)
    expect(byLabel['p10']).toBe(10)
    expect(byLabel['p75']).toBe(160)
    expect(byLabel['p25']).toBe(40)
    expect(byLabel['median']).toBe(100)
    expect(byLabel['mean']).toBe(122)
    expect(rows).toHaveLength(6)
  })
})

describe('buildWindowSeries', () => {
  it('keeps each window on its own row length (exhausted lines stop, not zero-padded)', () => {
    const w1 = windowOf([row(0, 1.0, 0.1)])
    const w2 = windowOf([row(0, 3.0, 0.3), row(1, 2.7, 0.3), row(2, 2.4, 0.3)])
    const series = buildWindowSeries([w1, w2], r => r.endBtc)
    expect(series).toHaveLength(3)
    expect(series[0]).toEqual({ month: 0, w0: 1.0, w1: 3.0 })
    // w0 has no row at month 1+, so its key is omitted entirely (line stops).
    expect(series[1]).toEqual({ month: 1, w1: 2.7 })
    expect(series[2]).toEqual({ month: 2, w1: 2.4 })
    expect('w0' in series[1]!).toBe(false)
  })

  it('returns empty for no windows', () => {
    expect(buildWindowSeries([], r => r.endBtc)).toEqual([])
  })
})
