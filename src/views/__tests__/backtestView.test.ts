import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BacktestView, historicalTakeaway } from '../BacktestView'

describe('BacktestView historical takeaway', () => {
  it('states the cross-window outcome before the detailed evidence', () => {
    expect(historicalTakeaway({
      matchingWindows: 4,
      windows: [
        { result: { summary: { survives: true, depletionAgeFraction: null } } },
        { result: { summary: { survives: true, depletionAgeFraction: null } } },
        { result: { summary: { survives: false, depletionAgeFraction: 91.5 } } },
        { result: { summary: { survives: false, depletionAgeFraction: 88 } } },
      ],
    }, 92)).toBe('Across 4 comparable historical windows, 2 lasted to age 92, 1 amortized near age 92, and 1 exhausted earlier.')
  })

  it('does not fabricate a result when no comparable windows exist', () => {
    expect(historicalTakeaway({ matchingWindows: 0, windows: [] }, 92))
      .toBe('No comparable historical windows are available for this scenario.')
  })

  it('uses one quiet fact strip instead of a second card grid below the controlled takeaway', () => {
    const html = renderToStaticMarkup(createElement(BacktestView, {
      result: {
        matchingWindows: 0,
        windows: [],
        warnings: [],
        summary: { avgMonthlyIncome: 1200, minMonthlyIncome: 800, maxMonthlyIncome: 1600, avgFinalBtc: 0.4 },
      } as never,
      planningAge: 92,
      initiationDate: '2026-07',
    }))

    expect(html).toContain('aria-label="Historical summary facts"')
    expect(html).not.toContain('grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5')
  })
})
