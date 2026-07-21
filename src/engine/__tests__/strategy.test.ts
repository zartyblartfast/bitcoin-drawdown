import { describe, it, expect } from 'vitest'
import { computeMonthlyWithdrawal, computeArvaTarget, arvaMonthlyRate } from '../strategy.js'
import type { DrawdownInput, CycleSignal } from '../types.js'
import { DEFAULT_CYCLE_CONFIG } from '../types.js'
import { computeCycleSignal } from '../cycleSignal.js'

const neutralSignal: CycleSignal = {
  regime: 'neutral',
  multiplier: 1.0,
  source: 'test',
}

const bearSignal: CycleSignal = {
  regime: 'bear_bottom',
  multiplier: 0.0,
  source: 'test',
}

const peakSignal: CycleSignal = {
  regime: 'peak',
  multiplier: 3.0,
  source: 'test',
}

describe('arvaMonthlyRate', () => {
  it('converts 30% annual to monthly', () => {
    const input: DrawdownInput = {
      preInitiationDate: '2026-06', ageAtPreInitiation: 65, initiationDate: '2026-06', planningAge: 92,
      btcBalance: 5, retentionPct: 0, planningDiscountPct: 30,
    }
    const r = arvaMonthlyRate(input)
    // (1 + 0.30)^(1/12) - 1 ≈ 0.0221 (2.21%)
    expect(r).toBeCloseTo(0.0221, 3)
  })

  it('converts 0% annual to 0 monthly', () => {
    const input: DrawdownInput = {
      preInitiationDate: '2026-06', ageAtPreInitiation: 65, initiationDate: '2026-06', planningAge: 92,
      btcBalance: 5, retentionPct: 0, planningDiscountPct: 0,
    }
    expect(arvaMonthlyRate(input)).toBe(0)
  })
})

describe('computeArvaTarget', () => {
  it('evenly splits remaining spendable BTC across months at 0% discount', () => {
    // 5 BTC, 0% retention, 300 months remaining → 5/300 = 0.01666667 BTC/month.
    // Coin-denominated: the result is independent of the price passed in.
    const target = computeArvaTarget(5, 0, 60000, 0, 300)
    expect(target).toBeCloseTo(0.01666667, 5)
  })

  it('is independent of BTC price (coin-denominated PMT)', () => {
    // Same balance/rate/months at wildly different prices must give the SAME
    // coin schedule — price moves fiat income, not the coin amortization.
    const r = Math.pow(1.05, 1 / 12) - 1 // 5% annual → monthly
    const a = computeArvaTarget(5, 0, 20_000, r, 300)
    const b = computeArvaTarget(5, 0, 250_000, r, 300)
    expect(a).toBe(b)
    expect(a).toBeGreaterThan(0)
  })

  it('matches the coin PMT formula at a non-zero discount rate', () => {
    const r = Math.pow(1.05, 1 / 12) - 1
    const target = computeArvaTarget(5, 0, 60000, r, 300)
    const expected = (5 * r) / (1 - Math.pow(1 + r, -300)) // PMT(btc, r, N)
    expect(target).toBeCloseTo(expected, 6)
  })

  it('respects retention target', () => {
    // 10 BTC, 80% retention, so spendable = 2 BTC → 2/240 = 0.00833333 BTC/month.
    const target = computeArvaTarget(10, 8, 60000, 0, 240)
    expect(target).toBeCloseTo(0.00833333, 5)
  })

  it('returns 0 when no months remain', () => {
    expect(computeArvaTarget(5, 0, 60000, 0, 0)).toBe(0)
  })

  it('returns 0 when balance equals retention', () => {
    expect(computeArvaTarget(5, 5, 60000, 0, 240)).toBe(0)
  })
})

describe('computeMonthlyWithdrawal', () => {
  it('at neutral signal, withdraws ARVA target', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 5, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 300, monthlyRate: 0, cycleSignal: neutralSignal,
      deferredPool: 0,
    })
    // ARVA = 5/300 = 0.01666667 BTC, neutral = 1x
    expect(result.recommendedBtc).toBeCloseTo(0.01666667, 5)
    expect(result.recommendedFiat).toBeCloseTo(1000, 0)
  })

  it('at bear signal (0x), withdraws zero', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 5, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 300, monthlyRate: 0, cycleSignal: bearSignal,
      deferredPool: 0,
    })
    expect(result.recommendedBtc).toBe(0)
    expect(result.recommendedFiat).toBe(0)
    // deferred amount should equal ARVA target
    expect(result.deferredBtc).toBeCloseTo(0.01666667, 5)
  })

  it('at peak signal (3x), withdraws 3x ARVA', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 5, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 300, monthlyRate: 0, cycleSignal: peakSignal,
      deferredPool: 0,
    })
    // 3x ARVA = 0.05 BTC
    expect(result.recommendedBtc).toBeCloseTo(0.05, 5)
    expect(result.recommendedFiat).toBeCloseTo(3000, 0)
  })

  it('never withdraws more BTC than available', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 0.001, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 1, monthlyRate: 0,
      cycleSignal: { ...peakSignal, multiplier: 100 },
      deferredPool: 0,
    })
    expect(result.recommendedBtc).toBeLessThanOrEqual(0.001)
  })

  it('respects retention target — never touches reserved BTC', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 1, retentionTargetBtc: 0.5, btcPrice: 60000,
      remainingMonths: 100, monthlyRate: 0, cycleSignal: peakSignal,
      deferredPool: 0,
    })
    // max spendable = 0.5 BTC even at 3x
    expect(result.recommendedBtc).toBeLessThanOrEqual(0.5)
    expect(result.endBtc).toBeGreaterThanOrEqual(0.5)
  })

  it('positive deferred pool is consumed (amortized) over remaining months', () => {
    // 10 BTC, 300 months, neutral. ARVA = 0.03333 BTC/mo.
    // If we have 3 BTC deferred from prior months (we skipped withdrawals),
    // we add 3/300 = 0.01 BTC/month to the ARVA target.
    // So recommended = 0.04333 BTC.
    const result = computeMonthlyWithdrawal({
      startBtc: 10, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 300, monthlyRate: 0, cycleSignal: neutralSignal,
      deferredPool: 3,
    })
    expect(result.recommendedBtc).toBeCloseTo(0.04333333, 5) // 0.03333 + 0.01
    // deferred should shrink this month
    expect(result.newDeferredPool).toBeLessThan(3)
  })

  it('deferred pool shrinks toward zero when multiplier is neutral', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 10, retentionTargetBtc: 0, btcPrice: 60000,
      remainingMonths: 300, monthlyRate: 0, cycleSignal: neutralSignal,
      deferredPool: 3,
    })
    // We added 3/300 = 0.01 to the ARVA target, so the pool shrinks from 3 to ~2.99
    // Sats rounding causes small drift — check approximate shrinkage.
    expect(result.newDeferredPool).toBeCloseTo(2.99, 2)
  })

  it('sats rounding prevents sub-satoshi precision', () => {
    const result = computeMonthlyWithdrawal({
      startBtc: 1, retentionTargetBtc: 0, btcPrice: 1,
      remainingMonths: 100_000_000, monthlyRate: 0, cycleSignal: neutralSignal,
      deferredPool: 0,
    })
    // 1 BTC / 100M months = 1 sat, but 1 sat * $1 = $0.00000001 rounded to cents ≈ $0
    expect(result.recommendedBtc).toBe(0.00000001)
    expect(result.recommendedFiat).toBeCloseTo(0, 6)
  })
})
