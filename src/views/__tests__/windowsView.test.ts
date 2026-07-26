import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BacktestResult } from '../../engine'
import { DEFAULT_CYCLE_CONFIG } from '../../engine'
import { WindowsView, rangeSummary } from '../WindowsView'
import { chartTickInterval } from '../FanChart'

const backtest: BacktestResult = {
  currentRegime: 'neutral', matchingWindows: 0, windows: [],
  summary: {
    survivalRate: 0, avgMonthlyIncome: 0, minMonthlyIncome: 0, maxMonthlyIncome: 0,
    avgFinalBtc: 0, depletionAges: [], monthsFullyDeferredAvg: 0,
  },
  cycleConfig: DEFAULT_CYCLE_CONFIG,
  historyMonths: 0,
  warnings: [],
}

describe('WindowsView methodology labels', () => {
  it('describes BTC ranges as coin-denominated without calling modelled tails assumption-free', () => {
    const html = renderToStaticMarkup(createElement(WindowsView, {
      backtest, planningAge: 92, initiationDate: '2028-07', inflationPct: 3,
    }))

    expect(html).toContain('coin-denominated view')
    expect(html).toContain('modelled tails')
    expect(html).not.toContain('assumption-free')
    expect(html).toContain('initiation-month buying power')
    expect(html).not.toContain('today’s buying power')
  })

  it('stacks the dollar-display heading and control on narrow screens', () => {
    const html = renderToStaticMarkup(createElement(WindowsView, {
      backtest, planningAge: 92, initiationDate: '2028-07', inflationPct: 3,
    }))

    expect(html).toMatch(/flex-col[^>]*sm:flex-row/)
  })

  it('uses fewer x-axis labels for multi-decade income charts', () => {
    expect(chartTickInterval(324)).toBe(47)
    expect(chartTickInterval(120)).toBe(23)
  })

  it('summarises the initial middle range before detailed charts', () => {
    expect(rangeSummary([{ month: 0, p10: 0.01, p25: 0.02, p50: 0.03, p75: 0.04, p90: 0.05, mean: 0.03, count: 6 }]))
      .toBe('Across 6 selected historical windows, the middle half of first-month income ranges from 0.02000 to 0.04000 BTC.')
  })

  it('keeps the price-assumption dollar chart available but closed outside the BTC-first workspace', () => {
    const html = renderToStaticMarkup(createElement(WindowsView, {
      backtest, planningAge: 92, initiationDate: '2028-07', inflationPct: 3,
    }))

    expect(html).toContain('aria-label="Dollar display"')
    expect(html).toContain('Show dollar display — price and inflation assumptions')
    expect(html).toMatch(/<details[^>]*aria-label="Dollar display"(?![^>]*\bopen\b)[^>]*>/)
    expect(html.indexOf('Monthly income in Bitcoin')).toBeLessThan(html.indexOf('Show dollar display — price and inflation assumptions'))
  })
})
