import { describe, expect, it } from 'vitest'
import { incomeChangeLabel, plannedHorizonLabel, stressSummaryText, planHeadline } from '../PlanView'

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
})
