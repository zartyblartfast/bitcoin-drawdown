import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { IncomePriorityComparison, incomePriorityTradeoff } from '../IncomePriorityComparison'
import type { IncomePriorityComparisonResult } from '../../engine'

function priority(id: 'later' | 'even' | 'early', label: string, planningDiscountPct: number, firstYearBtc: number, remainingBtc: number, tailCollapse = false) {
  return {
    id,
    label,
    planningDiscountPct,
    historical: {
      sampleCount: 4,
      firstYearFiatMonthly: { p25: 2_000, median: 3_000, p75: 4_000 },
      lowestRolling12MonthIncome: 1_800,
      tailCollapseIncidence: { affectedWindows: tailCollapse ? 2 : 0, totalWindows: 4 },
    },
    illustration: {
      finalYearFiatMonthly: 5_000,
      remainingBtcAfterFirstYear: remainingBtc,
      metrics: { first12MonthAverageBtc: firstYearBtc, cumulativeBtcWithdrawn: 0.8, finalBtcBalance: 0.2, reducedMonths: 3, fullyDeferredMonths: 1, depletionStatus: 'on_target_amortization' },
      tailCollapse,
    },
  }
}

const comparison = {
  priorities: {
    later: priority('later', 'More income later', 5, 0.01, 0.9),
    even: priority('even', 'Even', 10, 0.02, 0.8),
    early: priority('early', 'More income early', 15, 0.03, 0.7, true),
  },
} as unknown as IncomePriorityComparisonResult

describe('IncomePriorityComparison', () => {
  it('renders the required three visible side-by-side columns and model boundary without advice language', () => {
    const html = renderToStaticMarkup(createElement(IncomePriorityComparison, { comparison, planningAge: 92 }))

    expect(html).toContain("These choices alter when BTC is scheduled, not Bitcoin&#x27;s assumed return. Compare the difficult-month, early-income and later-income trade-offs.")
    expect(html).toContain('More income later')
    expect(html).toContain('Even')
    expect(html).toContain('More income early')
    expect(html).toContain('5%')
    expect(html).toContain('10%')
    expect(html).toContain('15%')
    expect(html).toContain('Historical first-year p25 / median / p75')
    expect(html).toContain('Lowest rolling-12 income')
    expect(html).toContain('Final-year illustrated-path income (modelled)')
    expect(html).toContain('Cumulative BTC withdrawn')
    expect(html).toContain('Final BTC / status')
    expect(html).toContain('Reduced / fully deferred months')
    expect(html).toContain('Full-horizon tail-collapse incidence (modelled tails possible)')
    expect(html).toMatch(/min-w-\[/)
    expect(html).not.toMatch(/recommended|best|optimal|safe/i)
  })

  it('creates concise threshold-based trade-off text without assuming fiat income is monotonic', () => {
    expect(incomePriorityTradeoff(comparison.priorities.early, comparison.priorities.even))
      .toBe('Schedules more BTC in the first year; leaves less BTC for later recalculation; late-income collapse appears in this illustrative path.')
    expect(incomePriorityTradeoff(comparison.priorities.later, comparison.priorities.even))
      .toBe('Schedules less BTC in the first year; keeps more BTC for later recalculation; no late-income collapse appears in this illustrative path.')
  })
})
