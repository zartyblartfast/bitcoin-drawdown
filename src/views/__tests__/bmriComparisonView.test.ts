import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BmriComparison, bmriConclusion } from '../BmriComparison'
import type { PolicyComparisonResult } from '../../engine'

const comparison = {
  bmri: {
    policy: 'bmri', label: 'BMRI-timed ARVA', input: {} as never,
    source: { id: '2018-01-31', label: '2018-01-31', observedMonths: 4 },
    result: {} as never,
    warnings: ['Months after observed history are modelled.'],
    metrics: { observedMonths: 4, observed: { lowestRolling12MonthAverageFiat: 900, reducedMonths: 3, fullyDeferredMonths: 1, cumulativeBtcWithdrawn: 0.4, finalBtcBalance: 0.6, depletionStatus: 'intact', recoveredDeferredBtc: 0.02, incomeVariabilityCoefficient: 0.2 }, full: { lowestRolling12MonthAverageFiat: 800, reducedMonths: 4, fullyDeferredMonths: 1, cumulativeBtcWithdrawn: 0.5, finalBtcBalance: 0.5, depletionStatus: 'intact', recoveredDeferredBtc: 0.03, incomeVariabilityCoefficient: 0.25, includesModelledTail: true } },
  },
  neutralArva: {
    policy: 'neutral_arva', label: 'Steady ARVA', input: {} as never,
    source: { id: '2018-01-31', label: '2018-01-31', observedMonths: 4 },
    result: {} as never, warnings: [],
    metrics: { observedMonths: 4, observed: { lowestRolling12MonthAverageFiat: 850, reducedMonths: 0, fullyDeferredMonths: 0, cumulativeBtcWithdrawn: 0.45, finalBtcBalance: 0.55, depletionStatus: 'intact', recoveredDeferredBtc: 0, incomeVariabilityCoefficient: 0.1 }, full: { lowestRolling12MonthAverageFiat: 750, reducedMonths: 0, fullyDeferredMonths: 0, cumulativeBtcWithdrawn: 0.55, finalBtcBalance: 0.45, depletionStatus: 'intact', recoveredDeferredBtc: 0, incomeVariabilityCoefficient: 0.15 } },
  },
  deltas: { lowestRolling12MonthAverageFiat: 50, first12MonthAverageFiat: 0, cumulativeBtcWithdrawn: -0.05, finalBtcBalance: 0.05, observed: { lowestRolling12MonthAverageFiat: 50, first12MonthAverageFiat: 0, cumulativeBtcWithdrawn: -0.05, finalBtcBalance: 0.05 } },
} as unknown as PolicyComparisonResult

describe('BmriComparison', () => {
  it('shows controlled side-by-side evidence and its observed/model-tail boundary without benefit claims', () => {
    const html = renderToStaticMarkup(createElement(BmriComparison, { comparisons: [comparison] }))
    expect(html).toContain('Compare timing choices')
    expect(html).toContain('same market window')
    expect(html).toContain('BMRI-timed ARVA')
    expect(html).toContain('Steady ARVA')
    expect(html).toContain('Difference')
    expect(html).toContain('Observed-only results')
    expect(html).toContain('Full-horizon results')
    expect(html).toContain('modelled tail')
    expect(html).toContain('$900')
    expect(html).toContain('$800')
    expect(html).toContain('+')
    expect(html).not.toMatch(/Plain ARVA|ARVA \+ BMRI|best|better|safe|optimal|guarantee|winner/i)
  })

  it('contains wide timing-comparison columns in a horizontal scroller', () => {
    const html = renderToStaticMarkup(createElement(BmriComparison, { comparisons: [comparison] }))

    expect(html).toMatch(/overflow-x-auto[^>]*>\s*<table[^>]*min-w-\[680px\]/)
  })

  it('uses explicit thresholded conclusion categories', () => {
    expect(bmriConclusion({ lowestRolling12MonthAverageFiat: 50, cumulativeBtcWithdrawn: -0.05, finalBtcBalance: 0.05 })).toContain('trade-off')
    expect(bmriConclusion({ lowestRolling12MonthAverageFiat: 0, cumulativeBtcWithdrawn: 0, finalBtcBalance: 0 })).toContain('negligible change')
    expect(bmriConclusion({ lowestRolling12MonthAverageFiat: -50, cumulativeBtcWithdrawn: 0.05, finalBtcBalance: -0.05 })).toContain('adverse outcome')
  })

  it('does not attach one window status to an averaged final balance', () => {
    const second = structuredClone(comparison) as PolicyComparisonResult
    second.bmri.metrics.full.depletionStatus = 'materially_early_depletion'

    const html = renderToStaticMarkup(createElement(BmriComparison, { comparisons: [comparison, second] }))

    expect(html).toContain('mixed across windows')
  })
})
