import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { incomeChangeLabel, plannedHorizonLabel, stressSummaryText, planHeadline, planChartTickInterval, planChartAxisProps, PlanView } from '../PlanView'

const stress = {
  sampleCount: 8,
  firstYearFiatMonthly: { p25: 2_000, median: 3_000, p75: 4_000 },
  firstYearMonthsReduced: { median: 2, shareWithAnyReduction: 0.75 },
  firstYearMonthsDeferred: { median: 1, shareWithAnyDeferral: 0.5 },
}

describe('incomeChangeLabel', () => {
  it('shows the change from the first to final year in plain language', () => {
    expect(incomeChangeLabel(6_000, 7_500)).toBe('+25%')
    expect(incomeChangeLabel(6_000, 4_500)).toBe('−25%')
  })

  it('does not invent a percentage when the starting income is zero', () => {
    expect(incomeChangeLabel(0, 4_500)).toBe('—')
  })
  it('uses fewer year labels on a narrow chart', () => {
    expect(planChartTickInterval(390)).toBe(107)
    expect(planChartTickInterval(1280)).toBe(23)
  })

  it('applies the narrow axis props to the rendered chart configuration', () => {
    expect(planChartAxisProps(390)).toMatchObject({ interval: 107, angle: -35, textAnchor: 'end', height: 46 })
    expect(planChartAxisProps(1280)).toMatchObject({ interval: 23, angle: 0, textAnchor: 'middle', height: 30 })
  })
})

describe('plan overview evidence', () => {
  it('separates known calendar horizon from historical stress outcomes', () => {
    expect(plannedHorizonLabel({ startMonth: '2027-07', endMonth: '2053-07', months: 312 }, 92)).toBe('Planned drawdowns: July 2027 to age 92 · 312 months')
    expect(stressSummaryText(stress)).toContain('Historical first-year withdrawal stress test')
  })

  it('makes the historical range primary and labels an outside stitched amount as one modelled illustration', () => {
    expect(planHeadline(stress, 5_000)).toEqual({
      primary: 'Historically tested starting range: about $2,000 to $4,000 a month',
      supporting: 'Median across 8 historical starts: $3,000. The stitched forward illustration starts at $5,000; it is one modelled path, not the range.',
    })
  })

  it('falls back to a prominently modelled illustration when no historical samples exist', () => {
    expect(planHeadline(null, 5_000)).toEqual({
      primary: 'Modelled illustration: about $5,000 a month to start',
      supporting: 'No historical first-year stress samples are available for this scenario.',
    })
  })

  it('puts the historical monthly range before optional historical-start detail', () => {
    const rows = Array.from({ length: 12 }, (_, month) => ({ actualFiat: 2_000 + month * 20, endBtc: 4 - month * 0.1 }))
    const html = renderToStaticMarkup(createElement(PlanView, {
      plan: {
        stats: { startingMonthlyIncome: 2_000, finalYearMonthlyIncome: 2_220, pauses: { seeds: 1, shareOfSeedsWithPause: 0, medianMonths: 0 } },
        stitched: { rows, summary: { finalBtcBalance: 2.9, depletionAgeFraction: null } },
        smooth: { rows }, spotPrice: 60_000, anchorMonth: '2026-07', warnings: [],
      } as never,
      input: { btcBalance: 4, retentionPct: 0, planningAge: 92, initiationDate: '2026-07' } as never,
      horizon: { startMonth: '2026-07', endMonth: '2027-06', months: 12 },
      stress,
      monitoringPhase: { kind: 'drawdown', monthsSincePlannedStart: 0 },
    }))

    expect(html.indexOf('Historically tested starting range')).toBeLessThan(html.indexOf('Historical first-year withdrawal stress test'))
    expect(html).toContain('Show historical start-range detail')
    expect(html).toMatch(/<details(?![^>]*\bopen\b)[^>]*>/)
  })

  it('integrates calendar context and supporting facts into the one outcome workspace', () => {
    const rows = Array.from({ length: 12 }, (_, month) => ({ actualFiat: 2_000 + month * 20, endBtc: 4 - month * 0.1 }))
    const html = renderToStaticMarkup(createElement(PlanView, {
      plan: {
        stats: { startingMonthlyIncome: 2_000, finalYearMonthlyIncome: 2_220, pauses: { seeds: 1, shareOfSeedsWithPause: 0, medianMonths: 0 } },
        stitched: { rows, summary: { finalBtcBalance: 2.9, depletionAgeFraction: null } },
        smooth: { rows }, spotPrice: 60_000, anchorMonth: '2026-07', warnings: [],
      } as never,
      input: { btcBalance: 4, retentionPct: 0, planningAge: 92, initiationDate: '2026-07' } as never,
      horizon: { startMonth: '2026-07', endMonth: '2027-06', months: 12 },
      stress,
      monitoringPhase: { kind: 'drawdown', monthsSincePlannedStart: 0 },
    }))

    const outcomeStart = html.indexOf('aria-label="Monthly withdrawal outcome"')
    const horizonStart = html.indexOf('Planned drawdowns: July 2026 to age 92 · 12 months')

    expect(outcomeStart).toBeGreaterThan(-1)
    expect(horizonStart).toBeGreaterThan(outcomeStart)
    expect(html).toContain('aria-label="Plan outcome facts"')
    expect(html).not.toContain('grid gap-3 sm:grid-cols-2 lg:grid-cols-4')
  })

  it('keeps modelled tail income out of the default outcome facts', () => {
    const rows = Array.from({ length: 12 }, (_, month) => ({ actualFiat: 2_000 + month * 20, endBtc: 4 - month * 0.1 }))
    const html = renderToStaticMarkup(createElement(PlanView, {
      plan: { stats: { startingMonthlyIncome: 2_000, finalYearMonthlyIncome: 347_366, pauses: { seeds: 1, shareOfSeedsWithPause: 0, medianMonths: 0 } }, stitched: { rows, summary: { finalBtcBalance: 2.9, depletionAgeFraction: null } }, smooth: { rows }, spotPrice: 60_000, anchorMonth: '2026-07', warnings: [] } as never,
      input: { btcBalance: 4, retentionPct: 0, planningAge: 92, initiationDate: '2026-07' } as never,
      horizon: { startMonth: '2026-07', endMonth: '2027-06', months: 12 }, stress, monitoringPhase: { kind: 'drawdown', monthsSincePlannedStart: 0 },
    }))
    expect(html).not.toContain('Monthly income, final year')
    expect(html).not.toContain('$347,366')
    expect(html).toContain('modelled forward illustration')
  })
})
