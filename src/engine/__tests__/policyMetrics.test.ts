import { describe, expect, it } from 'vitest'
import { computePolicyMetrics, type ProjectionRow } from '../index.js'

function row(overrides: Partial<ProjectionRow> = {}): ProjectionRow {
  return {
    year: 2026,
    month: 1,
    ageFraction: 80,
    btcPrice: 65_000,
    startBtc: 1,
    arvaTargetBtc: 0.01,
    cycleMultiplier: 1,
    bmriIndex: 50,
    recommendedBtc: 0.01,
    recommendedFiat: 650,
    actualBtc: 0.01,
    actualFiat: 650,
    deferredBtc: 0,
    endBtc: 0.99,
    cycleRegime: 'neutral',
    depleted: false,
    reviewed: false,
    ...overrides,
  }
}

describe('computePolicyMetrics', () => {
  it('measures observed and full horizons separately without declaring a policy winner', () => {
    const rows = [
      row({ month: 1 }),
      row({ month: 2, startBtc: 0.99, endBtc: 0.985, cycleMultiplier: 0.5, recommendedBtc: 0.005, recommendedFiat: 325, actualBtc: 0.005, actualFiat: 325, deferredBtc: 0.005 }),
      row({ month: 3, startBtc: 0.985, endBtc: 0.985, cycleMultiplier: 0, recommendedBtc: 0, recommendedFiat: 0, actualBtc: 0, actualFiat: 0, deferredBtc: 0.01 }),
      row({ month: 4, startBtc: 0.985, endBtc: 0.98, cycleMultiplier: 0.5, recommendedBtc: 0.005, recommendedFiat: 325, actualBtc: 0.005, actualFiat: 325, deferredBtc: 0.005 }),
      row({ month: 5, startBtc: 0.98, endBtc: 0.965, cycleMultiplier: 1.5, recommendedBtc: 0.015, recommendedFiat: 975, actualBtc: 0.015, actualFiat: 975, deferredBtc: -0.005 }),
      ...Array.from({ length: 7 }, (_, index) => row({ month: index + 6, startBtc: 0.965 - index * 0.01, endBtc: 0.955 - index * 0.01 })),
      row({ year: 2027, month: 1, ageFraction: 81, btcPrice: 130_000, startBtc: 0.895, endBtc: 0, recommendedFiat: 1_300, actualFiat: 1_300, depleted: true }),
    ]

    const metrics = computePolicyMetrics(rows, {
      observedMonths: 12,
      planningAge: 82,
      currentPrice: 65_000,
    })

    expect(metrics.observed).toMatchObject({
      first12MonthAverageFiat: 568.75,
      lowestRolling12MonthAverageFiat: 568.75,
      medianMonthlyBtc: 0.01,
      medianMonthlyFiatAtCurrentPrice: 650,
      reducedMonths: 3,
      fullyDeferredMonths: 1,
      longestReducedOrDeferredRun: 3,
      recoveredDeferredBtc: 0.005,
      cumulativeBtcWithdrawn: 0.105,
      finalBtcBalance: 0.895,
      depletionAgeFraction: null,
      depletionStatus: 'intact',
      includesModelledTail: false,
    })
    expect(metrics.observed.first12MonthAverageBtc).toBeCloseTo(0.00875, 12)
    expect(metrics.observedMonths).toBe(12)
    expect(metrics.full).toMatchObject({
      cumulativeBtcWithdrawn: 0.115,
      finalBtcBalance: 0,
      depletionAgeFraction: 81,
      depletionStatus: 'on_target_amortization',
      includesModelledTail: true,
    })
    expect(metrics.full.incomeVariabilityCoefficient).toBeCloseTo(0.25722086, 5)
  })

  it('does not substitute partial periods or zero-income pauses for complete rolling-year and variability measures', () => {
    const shortRows = [row(), row({ month: 2, recommendedBtc: 0, recommendedFiat: 0, actualBtc: 0, actualFiat: 0, cycleMultiplier: 0 })]
    const metrics = computePolicyMetrics(shortRows, { observedMonths: 1, planningAge: 92, currentPrice: 65_000 })

    expect(metrics.observed.first12MonthAverageBtc).toBeNull()
    expect(metrics.observed.lowestRolling12MonthAverageFiat).toBeNull()
    expect(metrics.full.first12MonthAverageFiat).toBeNull()
    expect(metrics.full.lowestRolling12MonthAverageFiat).toBeNull()
    expect(metrics.full.incomeVariabilityCoefficient).toBe(0)
    expect(metrics.full.fullyDeferredMonths).toBe(1)
    expect(metrics.full.includesModelledTail).toBe(true)
  })

  it('handles empty and all-zero sequences without inventing variability or depletion', () => {
    const empty = computePolicyMetrics([], { observedMonths: 0, planningAge: 92, currentPrice: 65_000 })
    expect(empty).toMatchObject({ observedMonths: 0, observed: { monthsMeasured: 0, first12MonthAverageBtc: null, incomeVariabilityCoefficient: null, depletionStatus: 'intact' } })

    const zeros = computePolicyMetrics(Array.from({ length: 12 }, (_, index) => row({
      month: index + 1,
      recommendedBtc: 0,
      recommendedFiat: 0,
      actualBtc: 0,
      actualFiat: 0,
      cycleMultiplier: 0,
      endBtc: 1,
    })), { observedMonths: 12, planningAge: 92, currentPrice: 65_000 })
    expect(zeros.observed).toMatchObject({ incomeVariabilityCoefficient: null, fullyDeferredMonths: 12, recoveredDeferredBtc: 0, depletionStatus: 'intact' })
  })

  it('classifies retained stacks, on-target depletion, and materially early depletion with the product margin', () => {
    const retained = computePolicyMetrics([row({ endBtc: 0.2 })], { observedMonths: 1, planningAge: 92, currentPrice: 65_000 })
    expect(retained.full.depletionStatus).toBe('intact')

    const onTarget = computePolicyMetrics([row({ ageFraction: 91, endBtc: 0, depleted: true })], { observedMonths: 1, planningAge: 92, currentPrice: 65_000 })
    expect(onTarget.full.depletionStatus).toBe('on_target_amortization')

    const early = computePolicyMetrics([row({ ageFraction: 90.99, endBtc: 0, depleted: true })], { observedMonths: 1, planningAge: 92, currentPrice: 65_000 })
    expect(early.full.depletionStatus).toBe('materially_early_depletion')
  })
})
