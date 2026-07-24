import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SecularStressView, secularStressConclusion } from '../SecularStressView'
import type { SecularStressResult } from '../../engine'

function rows(price: number, fiat: number, finalBtc: number) {
  return Array.from({ length: 24 }, (_, index) => ({
    year: 2026 + Math.floor(index / 12), month: (index % 12) + 1,
    btcPrice: price, actualFiat: fiat, actualBtc: fiat / price,
    endBtc: index === 23 ? finalBtc : 1 - index / 30,
  }))
}

const stress = {
  cases: {
    medianTrend: { id: 'median_trend', label: 'Median fitted trend (1.0× monthly log growth)', growthScale: 1, plan: { stitched: { rows: rows(300_000, 8_000, 0.2), summary: { finalBtcBalance: 0.2, depletionAgeFraction: null } }, warnings: [] } },
    halfTrendGrowth: { id: 'half_trend_growth', label: 'Half fitted trend growth (0.5× monthly log growth)', growthScale: 0.5, plan: { stitched: { rows: rows(150_000, 4_000, 0.2), summary: { finalBtcBalance: 0.2, depletionAgeFraction: null } }, warnings: [] } },
    flatSecularTrend: { id: 'flat_secular_trend', label: 'Flat secular trend (0.0× monthly log growth)', growthScale: 0, plan: { stitched: { rows: rows(60_000, 1_600, 0.2), summary: { finalBtcBalance: 0.2, depletionAgeFraction: null } }, warnings: [] } },
  },
} as unknown as SecularStressResult

describe('SecularStressView', () => {
  it('renders three side-by-side sensitivity-assumption columns without probability language', () => {
    const html = renderToStaticMarkup(createElement(SecularStressView, { stress, planningAge: 92 }))
    expect(html).toContain('Secular price-assumption stress')
    expect(html).toContain('Median fitted trend')
    expect(html).toContain('Half fitted trend growth')
    expect(html).toContain('Flat secular trend')
    expect(html).toContain('Starting monthly amount')
    expect(html).toContain('Lowest rolling-12 amount')
    expect(html).toContain('Final-year monthly amount')
    expect(html).toContain('Final BTC / status')
    expect(html).toContain('Tail-collapse warning')
    expect(html).toContain('sensitivity assumption')
    expect(html).toContain('Later dollar income is highly dependent on the secular price assumption; the BTC withdrawal rule itself is less sensitive because ARVA is coin-denominated.')
    expect(html).not.toMatch(/confidence interval|expected case|most likely|central case/i)
  })

  it('only draws the dependency conclusion when the computed fiat difference is material and final BTC is stable', () => {
    expect(secularStressConclusion(stress, 92)).toContain('Later dollar income is highly dependent')
    const sameFiat = structuredClone(stress)
    sameFiat.cases.halfTrendGrowth.plan.stitched.rows = rows(300_000, 8_000, 0.2) as never
    sameFiat.cases.flatSecularTrend.plan.stitched.rows = rows(300_000, 8_000, 0.2) as never
    expect(secularStressConclusion(sameFiat, 92)).toBeNull()
  })
})
