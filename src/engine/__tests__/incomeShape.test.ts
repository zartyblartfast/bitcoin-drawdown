import { describe, it, expect } from 'vitest'
import {
  INCOME_SHAPE_PRESETS,
  presetForDiscount,
  detectTailCollapse,
} from '../incomeShape.ts'
import { runDrawdown } from '../simulator.ts'
import { computeCycleSignal } from '../cycleSignal.ts'
import { DEFAULT_CYCLE_CONFIG } from '../types.ts'
import type { DrawdownInput } from '../types.ts'

describe('income-shape presets', () => {
  it('defines three presets over planningDiscountPct (early 15 / even 10 / later 5)', () => {
    expect(INCOME_SHAPE_PRESETS.map(p => [p.id, p.planningDiscountPct])).toEqual([
      ['early', 15],
      ['even', 10],
      ['later', 5],
    ])
  })

  it('maps an on-preset discount rate back to its preset', () => {
    expect(presetForDiscount(15)?.id).toBe('early')
    expect(presetForDiscount(10)?.id).toBe('even')
    expect(presetForDiscount(5)?.id).toBe('later')
  })

  it('returns null for off-preset values (the UI shows "Custom")', () => {
    expect(presetForDiscount(7)).toBeNull()
    expect(presetForDiscount(0)).toBeNull()
    expect(presetForDiscount(15.5)).toBeNull()
  })
})

describe('detectTailCollapse (synthetic)', () => {
  it('flags a sharp late-horizon collapse with material time remaining', () => {
    // 20y at $1000/mo then final 5y at $100/mo (10% of peak, tail starts ~5y early).
    const rows = [...Array(20 * 12).fill(1000), ...Array(5 * 12).fill(100)]
    const hit = detectTailCollapse(rows, rows.length)
    expect(hit).not.toBeNull()
    expect(hit!.ratio).toBeLessThan(0.25)
    expect(hit!.monthsRemainingAtTail).toBeGreaterThanOrEqual(24)
    expect(hit!.peakMonthly).toBeCloseTo(1000, 0)
  })

  it('does not flag a gentle decline', () => {
    // Linear decline from $1000 to $600 — tail stays well above 25% of peak.
    const n = 25 * 12
    const rows = Array.from({ length: n }, (_, i) => 1000 - (400 * i) / n)
    expect(detectTailCollapse(rows, n)).toBeNull()
  })

  it('does not flag short windows (not enough history to judge a tail)', () => {
    expect(detectTailCollapse([...Array(24).fill(1000), ...Array(12).fill(50)], 36)).toBeNull()
    expect(detectTailCollapse(Array(20).fill(0), 20)).toBeNull()
  })

  it('does not flag an all-zero stream', () => {
    expect(detectTailCollapse(Array(120).fill(0), 120)).toBeNull()
  })

  it('does not flag a designed on-target landing in the final year', () => {
    // Steady $1000/mo that reaches zero only in the last ~9 months — the annuity
    // endgame rounding the final payments away. This is the plan working, and
    // the 24-months-remaining rule must keep it from tripping the guardrail.
    const rows = [...Array(24 * 12 - 9).fill(1000), ...Array(9).fill(0)]
    expect(detectTailCollapse(rows, rows.length)).toBeNull()
  })
})

describe('detectTailCollapse (real engine, harness-grounded)', () => {
  // Locks the guardrail to the 2026-07-21 harness evidence: income must first
  // RISE to a peak and then fall off a cliff while material time remains. A pure
  // monotonic annuity glide-down (flat-price path) is a designed landing and does
  // NOT flag — so this fixture grows ~15%/yr for 7 years (letting the aggressive
  // preset pay out and build a deferred-pool peak) then goes flat for 20 years,
  // so actual CAGR undershoots the discount rate late and the tail collapses.
  const base: Omit<DrawdownInput, 'planningDiscountPct'> = {
    preInitiationDate: '2026-01',
    initiationDate: '2026-01',
    ageAtPreInitiation: 65,
    planningAge: 92, // 27y = 324 months
    btcBalance: 1.0,
    retentionPct: 10,
  }
  const months = (92 - 65) * 12
  const prices = Array.from({ length: months }, (_, i) => {
    const yr = i / 12
    return yr < 7 ? 50_000 * Math.pow(1.15, yr) : 50_000 * Math.pow(1.15, 7)
  })
  const neutral = () => computeCycleSignal(50, 'neutral', DEFAULT_CYCLE_CONFIG)

  const fiatFor = (planningDiscountPct: number): number[] =>
    runDrawdown({ ...base, planningDiscountPct }, prices, neutral).rows.map(r => r.actualFiat)

  it('flags the aggressive 15% preset when growth undershoots the discount rate', () => {
    const rows = fiatFor(15)
    const hit = detectTailCollapse(rows, rows.length)
    expect(hit).not.toBeNull()
    expect(hit!.ratio).toBeLessThan(0.25)
  })

  it('does not flag the conservative 5% preset on the same path', () => {
    const rows = fiatFor(5)
    expect(detectTailCollapse(rows, rows.length)).toBeNull()
  })
})
