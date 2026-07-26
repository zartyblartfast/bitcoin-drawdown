import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createPlanBundle, type MonitoringPhase } from '../../engine'
import { ReviewView, reviewAction } from '../ReviewView'
import type { DrawdownInput } from '../../engine'

const input: DrawdownInput = { preInitiationDate: '2026-07', ageAtPreInitiation: 65, initiationDate: '2027-07', planningAge: 92, btcBalance: 1, retentionPct: 0, planningDiscountPct: 5 }
const bundle = () => createPlanBundle(input, 3, '2026-07-23T00:00:00.000Z', { id: 'plan', revisionId: 'revision' })
const render = (phase: MonitoringPhase, currentRow = null, dataStatus: 'ready' | 'unavailable' = 'ready') => renderToStaticMarkup(createElement(ReviewView, { bundle: bundle(), phase, currentRow, dataStatus, onChange: () => {} }))

describe('ReviewView monitoring states', () => {
  it('puts the phase-appropriate next action first', () => {
    expect(reviewAction({ kind: 'not_monitoring' }, 'ready')).toEqual({
      title: 'This profile is exploratory',
      detail: 'Start monitoring this plan before recording real-world BTC facts.',
    })
    expect(reviewAction({ kind: 'monitoring_before_drawdown', monthsUntilDrawdown: 12 }, 'ready').title)
      .toBe('No withdrawal is planned this month')
    expect(reviewAction({ kind: 'drawdown', monthsSincePlannedStart: 0 }, 'unavailable').title)
      .toBe('Live recommendation unavailable')
  })

  it('makes lifecycle and its next action explicit for an exploratory profile', () => {
    const html = render({ kind: 'not_monitoring' })
    for (const text of ['Plan lifecycle', 'Explore', 'Monitor', 'Draw down', 'Start monitoring this plan']) expect(html).toContain(text)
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

  it('renders frozen recommendation snapshots and balance reconciliations', () => {
    const history = bundle()
    history.recommendations = [{
      month: '2026-07', capturedAt: '2026-07-02T00:00:00.000Z', revisionId: 'revision',
      policy: 'bmri_timed_arva',
      recommendedBtc: 0.01234567, recommendedFiatAtSpot: 1_111, spotPrice: 90_000,
      bmriIndex: 72, cycleMultiplier: 1.3, cycleRegime: 'warm', reason: 'Monthly recommendation captured at review.',
    }]
    history.reconciliations = [{
      id: 'reconciliation-1', date: '2026-07-31', observedBtcBalance: 0.98,
      replayedBtcBalance: 0.99, adjustmentBtc: -0.01, note: null,
      createdAt: '2026-07-31T00:00:00.000Z',
    }]
    const html = renderToStaticMarkup(createElement(ReviewView, {
      bundle: history,
      phase: { kind: 'drawdown', monthsSincePlannedStart: 0 },
      currentRow: null,
      dataStatus: 'unavailable',
      onChange: () => {},
    }))

    for (const text of ['Recommendation snapshots', 'BMRI-timed ARVA', 'revision', '0.01234567', '$1,111', 'Balance reconciliations', '-0.01000000']) {
      expect(html).toContain(text)
    }
  })
})
