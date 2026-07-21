import { describe, it, expect } from 'vitest'
import { runDrawdown, inferPhase, horizonMonths } from '../simulator.js'
import { deriveTimeline } from '../timeline.js'
import type { DrawdownInput, CycleSignal } from '../types.js'

// Age 65 at pre-initiation (2026-01), initiation the same month, planning age 92.
// No pre-initiation stage → drawdown horizon = (92 − 65) × 12 = 324.
const baseInput: DrawdownInput = {
  preInitiationDate: '2026-01',
  ageAtPreInitiation: 65,
  initiationDate: '2026-01',
  planningAge: 92,
  btcBalance: 5,
  retentionPct: 0,
  planningDiscountPct: 0,
}

function neutralSignal(): CycleSignal {
  return { regime: 'neutral', multiplier: 1.0, source: 'test' }
}

describe('deriveTimeline', () => {
  it('no pre-initiation stage: age at initiation = age at pre-initiation', () => {
    const tl = deriveTimeline(baseInput)
    expect(tl.preInitiationMonths).toBe(0)
    expect(tl.ageAtInitiation).toBe(65)
    expect(tl.drawdownMonths).toBe((92 - 65) * 12)
  })

  it('deferred initiation: horizon shortens, age at initiation rises', () => {
    // Age 65 at 2026-01, defer initiation 2 years to 2028-01.
    const tl = deriveTimeline({ ...baseInput, initiationDate: '2028-01' })
    expect(tl.preInitiationMonths).toBe(24)
    expect(tl.ageAtInitiation).toBe(67)
    expect(tl.drawdownMonths).toBe((92 - 67) * 12) // 300
  })

  it('initiation before pre-initiation clamps the pre-stage to zero', () => {
    const tl = deriveTimeline({ ...baseInput, initiationDate: '2025-01' })
    expect(tl.preInitiationMonths).toBe(0)
    expect(tl.ageAtInitiation).toBe(65)
  })
})

describe('inferPhase', () => {
  it('infers pre_drawdown when initiation is in the future', () => {
    const now = new Date()
    const futureYear = now.getFullYear() + 5
    const info = inferPhase({
      ...baseInput,
      initiationDate: `${futureYear}-06`,
    })
    expect(info.phase).toBe('pre_drawdown')
    expect(info.monthsToInitiation).toBeGreaterThan(0)
  })

  it('infers active_drawdown when initiation is in the past', () => {
    const info = inferPhase({
      ...baseInput,
      initiationDate: '2020-01',
    })
    expect(info.phase).toBe('active_drawdown')
  })

  it('monthsRemaining matches the drawdown horizon (initiation → planningAge)', () => {
    // Deferring initiation shortens the drawdown horizon, and monthsRemaining must
    // agree with runDrawdown or the phase readout contradicts the simulation.
    const sameMonth = inferPhase(baseInput)
    expect(sameMonth.monthsRemaining).toBe((92 - 65) * 12)
    const deferred = inferPhase({ ...baseInput, initiationDate: '2028-01' })
    expect(deferred.monthsRemaining).toBe((92 - 67) * 12)
  })

  it('horizonMonths equals the drawdown horizon', () => {
    expect(horizonMonths(baseInput)).toBe((92 - 65) * 12)
    expect(horizonMonths({ ...baseInput, initiationDate: '2028-01' })).toBe((92 - 67) * 12)
  })
})

describe('runDrawdown (neutral, 0% return)', () => {
  it('evenly depletes BTC over the horizon at neutral signal', () => {
    const prices = Array(324).fill(60000) // 27 years × 12 months
    const result = runDrawdown(baseInput, prices, neutralSignal)

    expect(result.rows.length).toBeGreaterThan(0)
    // Sats rounding may cause early depletion by 1 month — check depletion age instead.
    expect(result.summary.finalBtcBalance).toBeLessThan(0.01)
    if (result.summary.depletionAge !== null) {
      expect(result.summary.depletionAge).toBeGreaterThanOrEqual(91)
    }
    expect(result.summary.totalBtcWithdrawn).toBeCloseTo(5, 1)
  })

  it('deferred initiation shortens the simulated rows', () => {
    // Same 400-month price array; deferring initiation 2y means only the 300-month
    // drawdown (67 → 92) is simulated.
    const result = runDrawdown({ ...baseInput, initiationDate: '2028-01' }, Array(400).fill(60000), neutralSignal)
    expect(result.rows.length).toBe((92 - 67) * 12)
    expect(result.rows[0]!.year).toBe(2028)
    expect(result.rows[0]!.month).toBe(1)
  })

  it('creates correct monthly rows', () => {
    const result = runDrawdown(baseInput, Array(400).fill(60000), neutralSignal)
    expect(result.rows.length).toBe(324) // 27 years × 12
    expect(result.rows[0]!.year).toBe(2026)
    expect(result.rows[0]!.month).toBe(1)
    expect(result.rows[1]!.month).toBe(2)
    expect(result.rows[2]!.month).toBe(3)
  })

  it('marks depletion when BTC runs out', () => {
    // Very small balance, one year horizon. Under the coin-denominated ARVA the
    // last-month PMT is the entire remaining spendable balance (n=1), so the stack
    // drains to zero regardless of price.
    const shortInput: DrawdownInput = {
      ...baseInput,
      btcBalance: 0.001,
      planningAge: 66, // 1 year of drawdown from age 65
    }
    const prices = Array(12).fill(10_000_000)
    const result = runDrawdown(shortInput, prices, neutralSignal)
    expect(result.summary.depletionAge).not.toBeNull()
  })

  it('does not go negative on final BTC balance', () => {
    const result = runDrawdown(baseInput, Array(400).fill(60000), neutralSignal)
    expect(result.summary.finalBtcBalance).toBeGreaterThanOrEqual(0)
  })

  it('respects retention percentage', () => {
    const result = runDrawdown(
      { ...baseInput, retentionPct: 50 },
      Array(400).fill(60000),
      neutralSignal,
    )
    expect(result.summary.finalBtcBalance).toBeCloseTo(2.5, 1)
  })
})

describe('runDrawdown with cycle signals', () => {
  it('defers withdrawals at bear bottom', () => {
    const bearSignal = (): CycleSignal => ({
      regime: 'bear_bottom', multiplier: 0.0, source: 'test',
    })
    const result = runDrawdown(baseInput, Array(400).fill(60000), bearSignal)
    // Every month is a bear — no withdrawals should be taken
    expect(result.summary.totalBtcWithdrawn).toBe(0)
    expect(result.summary.monthsFullyDeferred).toBeGreaterThan(0)
  })

  it('accelerates withdrawals at peak', () => {
    const peakSignal = (): CycleSignal => ({
      regime: 'peak', multiplier: 3.0, source: 'test',
    })
    // Use higher balance to avoid sats-rounding edge when near zero.
    const peakInput = { ...baseInput, btcBalance: 10 }
    const result = runDrawdown(peakInput, Array(400).fill(60000), peakSignal)
    // At 3x, depletion happens well before the planning age.
    expect(result.summary.totalBtcWithdrawn).toBeGreaterThan(7)
    if (result.summary.depletionAge !== null) {
      expect(result.summary.depletionAge).toBeLessThan(92)
    }
  })
})

describe('horizonMonths', () => {
  it('returns positive months for active drawdown', () => {
    const months = horizonMonths({ ...baseInput, initiationDate: '2024-01' })
    expect(months).toBeGreaterThan(100)
  })
})
