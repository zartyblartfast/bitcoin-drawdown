import { describe, expect, it } from 'vitest'
import { plannedDrawdownHorizon } from '../timeline.js'
import type { DrawdownInput } from '../types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 65,
  initiationDate: '2026-07',
  planningAge: 92,
  btcBalance: 1,
  retentionPct: 0,
  planningDiscountPct: 5,
}

describe('plannedDrawdownHorizon', () => {
  it('returns calendar-only months from the planned start to the planning age', () => {
    expect(plannedDrawdownHorizon(input)).toEqual({ startMonth: '2026-07', endMonth: '2053-07', months: 324 })
    expect(plannedDrawdownHorizon({ ...input, initiationDate: '2027-07' })).toEqual({ startMonth: '2027-07', endMonth: '2053-07', months: 312 })
  })
})
