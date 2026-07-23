import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createPlanBundle, type MonitoringPhase } from '../../engine'
import { ReviewView } from '../ReviewView'
import type { DrawdownInput } from '../../engine'

const input: DrawdownInput = { preInitiationDate: '2026-07', ageAtPreInitiation: 65, initiationDate: '2027-07', planningAge: 92, btcBalance: 1, retentionPct: 0, planningDiscountPct: 5 }
const bundle = () => createPlanBundle(input, 3, '2026-07-23T00:00:00.000Z', { id: 'plan', revisionId: 'revision' })
const render = (phase: MonitoringPhase, currentRow = null, dataStatus: 'ready' | 'unavailable' = 'ready') => renderToStaticMarkup(createElement(ReviewView, { bundle: bundle(), phase, currentRow, dataStatus, onChange: () => {} }))

describe('ReviewView monitoring states', () => {
  it('keeps an unstarted profile exploratory', () => {
    const html = render({ kind: 'not_monitoring' })
    expect(html).toContain('This profile is exploratory')
    expect(html).not.toContain('Record withdrawal')
  })

  it('allows BTC facts before drawdown but no withdrawal records', () => {
    const html = render({ kind: 'monitoring_before_drawdown', monthsUntilDrawdown: 12 })
    for (const text of ['Monitoring now', 'No withdrawal planned this month', 'Record BTC added', 'Reconcile balance']) expect(html).toContain(text)
    expect(html).not.toContain('Waiting for live plan')
    expect(html).not.toContain('Record withdrawal')
  })

  it('shows an actionable data error in drawdown when live data is unavailable', () => {
    const html = render({ kind: 'drawdown', monthsSincePlannedStart: 0 }, null, 'unavailable')
    expect(html).toContain('Live recommendation unavailable')
    expect(html).not.toContain('Waiting for live plan')
  })
})
