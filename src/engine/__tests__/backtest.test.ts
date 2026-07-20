import { describe, expect, it } from 'vitest'
import { rebasePricePath, resampleToMonthEnd, runBacktest, extendWithPowerLaw } from '../backtest.js'
import { fitPowerLaw } from '../powerLaw.ts'
import type { DrawdownInput } from '../types.js'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../../services/bitcoin-card/types.js'

function point(date: string, price: number, liteIndex: number): MeanReversionHistoryPoint {
  return { date, price, fullIndex: liteIndex, liteIndex, difference: 0 }
}

function bmriData(history: MeanReversionHistoryPoint[]): MeanReversionIndex {
  const latest = history[history.length - 1]!
  return {
    source: {
      full: 'test', url: 'test', note: 'test', sourceQuality: 'api',
    },
    methodology: { lite: 'test', liteAnchors: [], fullAnchors: [] },
    latest: { ...latest, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: history.length, recentMeanAbsoluteError: 0, allDays: history.length, allMeanAbsoluteError: 0 },
    history,
    fetchedAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('resampleToMonthEnd', () => {
  it('keeps the final observation from each calendar month in date order', () => {
    const result = resampleToMonthEnd([
      point('2024-02-01', 100, 20),
      point('2024-01-01', 80, 10),
      point('2024-01-31', 90, 15),
      point('2024-02-29', 110, 25),
    ])

    expect(result.map(p => p.date)).toEqual(['2024-01-31', '2024-02-29'])
    expect(result.map(p => p.price)).toEqual([90, 110])
  })
})

describe('rebasePricePath', () => {
  it('preserves historical percentage moves while starting at today\'s price', () => {
    expect(rebasePricePath([100, 50, 150], 200)).toEqual([200, 100, 300])
  })
})

describe('extendWithPowerLaw', () => {
  function syntheticFit() {
    // price = 1e-17 * t^5.8 exactly, weekly points for 12 years
    const pts: { date: string; price: number }[] = []
    const genesis = Date.UTC(2009, 0, 3)
    for (let d = 400; d < 12 * 365; d += 7) {
      pts.push({ date: new Date(genesis + d * 86_400_000).toISOString().slice(0, 10), price: 1e-17 * Math.pow(d, 5.8) })
    }
    return fitPowerLaw(pts, [0.5])
  }

  it('leaves a full-length path untouched', () => {
    const fit = syntheticFit()
    expect(extendWithPowerLaw([1, 2, 3], 3, fit, '2020-12-31')).toEqual([1, 2, 3])
  })

  it('grows the tail at a decaying rate instead of freezing flat', () => {
    const fit = syntheticFit()
    const out = extendWithPowerLaw([100], 25, fit, '2020-12-31')
    expect(out).toHaveLength(25)
    // Monotonic increase
    for (let i = 1; i < out.length; i++) expect(out[i]!).toBeGreaterThan(out[i - 1]!)
    // Decaying growth: first monthly step > last monthly step (beta/t declines)
    const firstStep = out[1]! / out[0]!
    const lastStep = out[24]! / out[23]!
    expect(firstStep).toBeGreaterThan(lastStep)
    // Magnitude ~ beta/t monthly: at t~11y, (1+5.8/11)^(1/12)-1 ~ 3.6%/mo
    expect(firstStep).toBeGreaterThan(1.02)
    expect(firstStep).toBeLessThan(1.06)
  })
})

describe('runBacktest history alignment', () => {
  it('uses one price and signal per historical month, not per daily observation', () => {
    const input: DrawdownInput = {
      currentAge: 65,
      initiationDate: '2026-06',
      planningAge: 66,
      btcBalance: 1,
      retentionPct: 0,
      planningDiscountPct: 0,
    }
    const history = [
      point('2024-01-01', 100, 50),
      point('2024-01-31', 110, 50),
      point('2024-02-01', 200, 0),
      point('2024-02-29', 220, 0),
      point('2024-03-31', 330, 100),
    ]

    const result = runBacktest(input, bmriData(history), { 
      bmriMultiplierMap: { 0: 0, 50: 1, 100: 2 },
      maxMultiplier: 2,
      minMultiplier: 0,
    }, 100)

    expect(result.windows).toHaveLength(1)
    expect(result.windows[0]!.startLabel).toBe('2024-01-31')
    expect(result.windows[0]!.result.rows.slice(0, 3).map(row => row.btcPrice)).toEqual([330, 660, 990])
    expect(result.windows[0]!.result.rows.slice(0, 3).map(row => row.cycleMultiplier)).toEqual([1, 0, 2])
    expect(result.warnings[0]).toContain('Historical data covers 3 months')
  })
})
