import { describe, expect, it } from 'vitest'
import { alignBmriLiteHistoriesToMonthEnd, compareBmriLiteSourceDrift, selectLatestCompleteAlignedMonths, runBmriSourceImpact } from '../bmriSourceImpact.js'
import type { DrawdownInput } from '../types.js'

const input: DrawdownInput = { preInitiationDate: '2026-01', ageAtPreInitiation: 65, initiationDate: '2026-01', planningAge: 66, btcBalance: 1, retentionPct: 0, planningDiscountPct: 0 }

describe('runBmriSourceImpact', () => {
  it('holds prices and ARVA inputs fixed while comparing only lite-index histories', () => {
    const result = runBmriSourceImpact(input, Array(12).fill(65_000), Array(12).fill(50), Array(12).fill(80))
    expect(result.incumbent.result.rows.map(row => row.btcPrice)).toEqual(result.independent.result.rows.map(row => row.btcPrice))
    expect(result.monthlyRegimeAgreement).toBe(0)
    expect(result.incumbent.metrics.cumulativeBtcWithdrawn).toBeGreaterThan(0)
    expect(result.independent.metrics.zeroWithdrawalMonths).toBeGreaterThanOrEqual(0)
    expect(result.classification).toBe('trade_off')
    expect(result.incumbent.result.rows).toHaveLength(12)
    expect(result.independent.result.rows).toHaveLength(12)
  })

  it('aligns only exact shared daily observations to their common month end', () => {
    const aligned = alignBmriLiteHistoriesToMonthEnd(
      [
        { date: '2024-01-30', price: 40_000, liteIndex: 20 },
        { date: '2024-01-31', price: 41_000, liteIndex: 21 },
        { date: '2024-02-28', price: 42_000, liteIndex: 22 },
      ],
      [
        { date: '2024-01-31', price: 40_900, liteIndex: 61 },
        { date: '2024-02-28', price: 41_900, liteIndex: 62 },
        { date: '2024-02-29', price: 42_100, liteIndex: 63 },
      ],
    )

    expect(aligned).toEqual({
      dates: ['2024-01-31', '2024-02-28'],
      prices: [41_000, 42_000],
      incumbentLiteIndexes: [61, 62],
      independentLiteIndexes: [21, 22],
      excludedIncumbentDays: 1,
      excludedIndependentDays: 1,
    })
  })

  it('rejects histories with no common daily observations', () => {
    expect(() => alignBmriLiteHistoriesToMonthEnd(
      [{ date: '2024-01-31', price: 41_000, liteIndex: 21 }],
      [{ date: '2024-02-29', price: 42_100, liteIndex: 63 }],
    )).toThrow(/no exact shared daily observations/i)
  })

  it('excludes the capture month so the controlled policy run contains complete months only', () => {
    const selected = selectLatestCompleteAlignedMonths({
      dates: ['2026-05-31', '2026-06-30', '2026-07-31', '2026-08-03'],
      prices: [1, 2, 3, 4],
      incumbentLiteIndexes: [10, 20, 30, 40],
      independentLiteIndexes: [11, 21, 31, 41],
      excludedIndependentDays: 0,
      excludedIncumbentDays: 0,
    }, '2026-08-04T15:48:35.875Z', 3)

    expect(selected).toEqual({
      dates: ['2026-05-31', '2026-06-30', '2026-07-31'],
      prices: [1, 2, 3],
      incumbentLiteIndexes: [10, 20, 30],
      independentLiteIndexes: [11, 21, 31],
      excludedInProgressMonth: '2026-08',
    })
  })

  it('reports source drift and threshold agreement using exact shared dates only', () => {
    const drift = compareBmriLiteSourceDrift(
      [
        { date: '2024-01-01', price: 40_000, liteIndex: 10 },
        { date: '2024-01-02', price: 41_000, liteIndex: 50 },
        { date: '2024-01-03', price: 42_000, liteIndex: 80 },
      ],
      [
        { date: '2024-01-02', price: 40_500, liteIndex: 40 },
        { date: '2024-01-03', price: 41_500, liteIndex: 70 },
        { date: '2024-01-04', price: 42_500, liteIndex: 90 },
      ],
      [35, 75],
    )

    expect(drift).toEqual({
      overlapDays: 2,
      excludedIndependentDays: 1,
      excludedIncumbentDays: 1,
      meanAbsoluteDifference: 10,
      medianAbsoluteDifference: 10,
      p95AbsoluteDifference: 10,
      maxAbsoluteDifference: 10,
      correlation: 1,
      currentDifference: 10,
      thresholdAgreement: { agreements: 3, comparisons: 4, rate: 0.75 },
    })
  })
})
