import { describe, expect, it } from 'vitest'
import { runBmriSensitivity, summarizeBmriStability, transformBmriSignals, type BmriSensitivityId } from '../bmriSensitivity.js'
import type { CycleSignal, DrawdownInput } from '../types.js'

const signals: CycleSignal[] = [
  { regime: 'bear_bottom', multiplier: 0, source: 'BMRI lite=0, risk=neutral → 0.00x', bmriIndex: 0 },
  { regime: 'neutral', multiplier: 1, source: 'BMRI lite=50, risk=neutral → 1.00x', bmriIndex: 50 },
  { regime: 'peak', multiplier: 3, source: 'BMRI lite=100, risk=neutral → 3.00x', bmriIndex: 100 },
]

const input: DrawdownInput = { preInitiationDate: '2026-01', ageAtPreInitiation: 65, initiationDate: '2026-01', planningAge: 66, btcBalance: 1, retentionPct: 0, planningDiscountPct: 0 }

const ids: BmriSensitivityId[] = ['neutral', 'mild', 'current', 'one_month_lag', 'bmri_minus_5', 'bmri_plus_5']

describe('transformBmriSignals', () => {
  it('maps the neutral policy to a 1.0× multiplier without changing the number of months', () => {
    const transformed = transformBmriSignals(signals, 'neutral')
    expect(transformed).toHaveLength(signals.length)
    expect(transformed.map(signal => signal.multiplier)).toEqual([1, 1, 1])
  })

  it('moves every current multiplier halfway toward neutral', () => {
    expect(transformBmriSignals(signals, 'mild').map(signal => signal.multiplier)).toEqual([0.5, 1, 2])
  })

  it('keeps the current policy byte-for-byte identical', () => {
    expect(transformBmriSignals(signals, 'current')).toEqual(signals)
  })

  it('uses neutral for the first lagged month and the prior month thereafter', () => {
    const transformed = transformBmriSignals(signals, 'one_month_lag')
    expect(transformed.map(signal => signal.multiplier)).toEqual([1, 0, 1])
    expect(transformed.map(signal => signal.bmriIndex)).toEqual([undefined, 0, 50])
  })

  it('shifts BMRI readings by five points with 0–100 clamping before applying the production mapping', () => {
    expect(transformBmriSignals(signals, 'bmri_minus_5').map(signal => signal.bmriIndex)).toEqual([0, 45, 95])
    expect(transformBmriSignals(signals, 'bmri_plus_5').map(signal => signal.bmriIndex)).toEqual([5, 55, 100])
    expect(transformBmriSignals(signals, 'bmri_minus_5').map(signal => signal.multiplier)).toEqual([0, 0.925, 3])
    expect(transformBmriSignals(signals, 'bmri_plus_5').map(signal => signal.multiplier)).toEqual([0.1, 1.05, 3])
  })

  it('supports every documented deterministic sensitivity policy', () => {
    expect(ids.map(id => transformBmriSignals(signals, id))).toHaveLength(6)
  })

  it('classifies transparent income and BTC-retention tolerances as stable, sensitive, or mixed', () => {
    const result = (candidateIncome: number, candidateBtc: number) => ({
      runs: Object.fromEntries(ids.map(id => [id, { id, metrics: { full: { lowestRolling12MonthAverageFiat: id === 'current' ? 1_000 : candidateIncome, finalBtcBalance: id === 'current' ? 0.1 : candidateBtc } } }])),
    }) as never
    expect(summarizeBmriStability(result(1_020, 0.10005)).status).toBe('stable')
    expect(summarizeBmriStability(result(1_200, 0.10005)).status).toBe('sensitive')
    expect(summarizeBmriStability(result(1_200, 0.05)).status).toBe('mixed')
  })

  it('reuses the exact price path and real withdrawal engine for every sensitivity run', () => {
    const path = { id: 'fixture', label: 'fixture', monthlyPrices: Array(12).fill(65_000), signals: Array.from({ length: 12 }, (_, index) => signals[index % signals.length]!), observedMonths: 12, warnings: [] }
    const result = runBmriSensitivity(input, path, { currentPrice: 65_000 })
    expect(result.runs.current.result.rows.map(row => row.btcPrice)).toEqual(path.monthlyPrices)
    expect(result.runs.current.result.rows).toEqual(result.runs.current.result.rows)
    expect(result.runs.neutral.result.rows[0]!.cycleMultiplier).toBe(1)
    expect(result.runs.mild.result.rows[0]!.cycleMultiplier).toBe(0.5)
    expect(runBmriSensitivity(input, path, { currentPrice: 65_000 })).toEqual(result)
  })
})
