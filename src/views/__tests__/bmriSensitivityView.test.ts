import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BmriSensitivityView } from '../BmriSensitivityView'
import type { BmriSensitivityResult } from '../../engine'

const ids = ['neutral', 'mild', 'current', 'one_month_lag', 'bmri_minus_5', 'bmri_plus_5'] as const
const result = {
  source: { id: '2018-01', label: '2018-01', observedMonths: 12 },
  runs: Object.fromEntries(ids.map(id => [id, { id, label: id, metrics: { full: { lowestRolling12MonthAverageFiat: 1_000, finalBtcBalance: 0.1, includesModelledTail: true } } }])),
} as unknown as BmriSensitivityResult

describe('BmriSensitivityView', () => {
  it('keeps calibration evidence progressive, side-by-side, and non-validating', () => {
    const html = renderToStaticMarkup(createElement(BmriSensitivityView, { results: [result] }))
    expect(html).toContain('BMRI calibration sensitivity')
    expect(html).toContain('The result was stable to modest BMRI changes in these tested windows.')
    expect(html).toContain('Neutral 1.0×')
    expect(html).toContain('One-month lag')
    expect(html).toContain('BMRI −5')
    expect(html).toContain('Lowest rolling 12-month income')
    expect(html).toContain('Final BTC')
    expect(html).toContain('Full-horizon sensitivity figures include a modelled tail')
    expect(html).toContain('5%')
    expect(html).not.toMatch(/validates BMRI|proves BMRI|best|safe|optimal/i)
  })

  it('keeps unavailable rolling-12-month income unavailable instead of fabricating zero', () => {
    const short = structuredClone(result) as BmriSensitivityResult
    for (const id of ids) short.runs[id].metrics.full.lowestRolling12MonthAverageFiat = null

    const html = renderToStaticMarkup(createElement(BmriSensitivityView, { results: [short] }))

    expect(html).toContain('— (fewer than 12 months)')
    expect(html).not.toContain('$0')
  })
})
