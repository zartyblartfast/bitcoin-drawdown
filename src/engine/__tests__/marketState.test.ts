import { describe, expect, it } from 'vitest'
import { marketStateAt, selectHistoricalStarts } from '../marketState.js'
import type { MeanReversionHistoryPoint } from '../../services/bitcoin-card/types.js'

function series(prices: number[], bmri: number[]): MeanReversionHistoryPoint[] {
  return prices.map((price, i) => ({
    date: `2020-${String(i + 1).padStart(2, '0')}-28`,
    price,
    fullIndex: bmri[i]!,
    liteIndex: bmri[i]!,
    difference: 0,
  }))
}

describe('marketStateAt', () => {
  it('derives BMRI trend, price returns, and drawdown from ATH', () => {
    const history = series(
      [100, 110, 120, 90, 80, 85, 70, 75, 60, 65, 55, 50, 40],
      [50, 52, 54, 48, 45, 42, 38, 35, 30, 28, 25, 22, 20],
    )
    const state = marketStateAt(history, 12)

    expect(state.bmri).toBe(20)
    expect(state.bmriChange3m).toBe(-8)
    expect(state.bmriChange12m).toBe(-30)
    expect(state.priceReturn3m).toBeCloseTo(Math.log(40 / 65))
    expect(state.priceReturn12m).toBeCloseTo(Math.log(40 / 100))
    expect(state.drawdownFromAth).toBeCloseTo(-0.6667, 3)
  })
})

describe('selectHistoricalStarts', () => {
  it('keeps BMRI-compatible candidates separated by at least one year', () => {
    const prices = Array.from({ length: 30 }, (_, i) => 100 + i)
    const bmri = Array.from({ length: 30 }, (_, i) => i === 29 ? 50 : i % 12 === 0 ? 50 : 10)
    const starts = selectHistoricalStarts(series(prices, bmri), 2, 20, 12)

    expect(starts).toEqual([12, 0])
  })
})
