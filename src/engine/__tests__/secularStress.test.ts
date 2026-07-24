import { describe, expect, it } from 'vitest'
import { runSecularStress } from '../secularStress.js'
import { runForwardPlan } from '../forwardPlan.js'
import type { DrawdownInput } from '../types.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../../services/bitcoin-card/types.js'

const input: DrawdownInput = { preInitiationDate: '2026-06', ageAtPreInitiation: 50, initiationDate: '2026-06', planningAge: 55, btcBalance: 1, retentionPct: 0, planningDiscountPct: 5 }
function point(date: string, price: number, liteIndex: number): MeanReversionHistoryPoint { return { date, price, fullIndex: liteIndex, liteIndex, difference: 0 } }
function data(): MeanReversionIndex {
  const history = Array.from({ length: 48 }, (_, i) => point(new Date(Date.UTC(2018, i, 28)).toISOString().slice(0, 10), 10_000 * Math.pow(1.01, i), i % 2 ? 20 : 80))
  return { source: { full: 'test', url: 'test', note: 'test', sourceQuality: 'api' }, methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] }, latest: { ...history.at(-1)!, liteComponents: {}, fullAnchors: [] }, stats: { recentDays: 0, recentMeanAbsoluteError: 0, allDays: 0, allMeanAbsoluteError: 0 }, history, fetchedAt: '2026-01-01T00:00:00.000Z' }
}

function cases(stress: ReturnType<typeof runSecularStress>) {
  return [stress.cases.medianTrend, stress.cases.halfTrendGrowth, stress.cases.flatSecularTrend]
}

describe('runSecularStress', () => {
  it('reproduces the production forward path exactly at median trend growth scale 1', () => {
    const market = data()
    const baseline = runForwardPlan(input, market, 42)
    const stress = runSecularStress(input, market, 42)
    expect(stress.cases.medianTrend.plan.stitched.rows).toEqual(baseline.stitched.rows)
  })

  it('keeps the same spot anchor and paired BMRI sequence in every secular sensitivity case', () => {
    const stress = runSecularStress(input, data(), 42)
    const allCases = cases(stress)
    expect(new Set(allCases.map(caseResult => caseResult.plan.spotPrice))).toEqual(new Set([data().latest.price]))
    expect(allCases.map(caseResult => caseResult.plan.anchorMonth)).toEqual([stress.cases.medianTrend.plan.anchorMonth, stress.cases.medianTrend.plan.anchorMonth, stress.cases.medianTrend.plan.anchorMonth])
    expect(allCases.map(caseResult => caseResult.plan.stitched.rows.map(row => row.bmriIndex))).toEqual([
      stress.cases.medianTrend.plan.stitched.rows.map(row => row.bmriIndex),
      stress.cases.medianTrend.plan.stitched.rows.map(row => row.bmriIndex),
      stress.cases.medianTrend.plan.stitched.rows.map(row => row.bmriIndex),
    ])
  })

  it('uses the same selected withdrawal policy in every secular case', () => {
    const market = data()
    const existing = runSecularStress(input, market, 42)
    const timed = runSecularStress(input, market, 42, undefined, undefined, undefined, 'bmri_timed_arva')
    const steady = runSecularStress(input, market, 42, undefined, undefined, undefined, 'steady_arva')

    expect(timed).toEqual(existing)
    for (const [index, steadyCase] of cases(steady).entries()) {
      expect(steadyCase.plan.stitched.rows.every(row => row.cycleMultiplier === 1)).toBe(true)
      expect(steadyCase.plan.stitched.rows.map(row => row.btcPrice))
        .toEqual(cases(existing)[index]!.plan.stitched.rows.map(row => row.btcPrice))
    }
  })

  it('orders long-horizon prices by median, half-growth, then flat secular trend', () => {
    const stress = runSecularStress(input, data(), 42)
    const finalPrice = (caseResult: ReturnType<typeof runSecularStress>['cases']['medianTrend']) => caseResult.plan.stitched.rows.at(-1)!.btcPrice
    expect(finalPrice(stress.cases.medianTrend)).toBeGreaterThan(finalPrice(stress.cases.halfTrendGrowth))
    expect(finalPrice(stress.cases.halfTrendGrowth)).toBeGreaterThan(finalPrice(stress.cases.flatSecularTrend))
  })

  it('keeps coin ARVA recommendations identical while translating them into stressed fiat values', () => {
    const stress = runSecularStress(input, data(), 42)
    const medianRows = stress.cases.medianTrend.plan.stitched.rows
    const flatRows = stress.cases.flatSecularTrend.plan.stitched.rows
    expect(flatRows.map(row => ({ arvaTargetBtc: row.arvaTargetBtc, actualBtc: row.actualBtc, recommendedBtc: row.recommendedBtc }))).toEqual(
      medianRows.map(row => ({ arvaTargetBtc: row.arvaTargetBtc, actualBtc: row.actualBtc, recommendedBtc: row.recommendedBtc })),
    )
    const nonZeroMonth = medianRows.findIndex(row => row.actualBtc > 0)
    expect(nonZeroMonth).toBeGreaterThanOrEqual(0)
    expect(flatRows[nonZeroMonth]!.actualFiat).toBeLessThan(medianRows[nonZeroMonth]!.actualFiat)
  })

  it('keeps all generated numeric rows finite and non-negative and names the sensitivity assumption', () => {
    const stress = runSecularStress(input, data(), 42)
    for (const caseResult of cases(stress)) {
      for (const row of caseResult.plan.stitched.rows) {
        for (const value of [row.btcPrice, row.arvaTargetBtc, row.recommendedBtc, row.actualBtc, row.actualFiat, row.endBtc]) {
          expect(Number.isFinite(value)).toBe(true)
          expect(value).toBeGreaterThanOrEqual(0)
        }
      }
      expect(caseResult.plan.warnings.join(' ')).toMatch(/sensitivity assumption/i)
      expect(caseResult.plan.warnings.join(' ')).toMatch(/not a forecast or probability/i)
    }
  })
})
