import { describe, expect, it } from 'vitest'
import { alignBmriLiteHistoriesToMonthEnd, runBmriSourceImpact } from '../bmriSourceImpact.js'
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
})
