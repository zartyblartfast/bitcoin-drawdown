import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BacktestResult } from '../../engine'
import { DEFAULT_CYCLE_CONFIG } from '../../engine'
import { WindowsView } from '../WindowsView'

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
})
