import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MonitoringStatus } from '../MonitoringStatus'

describe('MonitoringStatus', () => {
  it('offers explicit monitoring start for exploratory profiles', () => {
    const html = renderToStaticMarkup(createElement(MonitoringStatus, { phase: { kind: 'not_monitoring' }, initiationDate: '2027-07', onStart: () => {} }))
    expect(html).toContain('Start monitoring this plan')
  })

  it('names the no-withdrawal monitoring phase before drawdown', () => {
    const html = renderToStaticMarkup(createElement(MonitoringStatus, { phase: { kind: 'monitoring_before_drawdown', monthsUntilDrawdown: 12 }, initiationDate: '2027-07', onStart: () => {} }))
    expect(html).toContain('Monitoring now · no withdrawal planned until July 2027')
    expect(html).not.toContain('Waiting for live plan')
  })

  it('directs a live drawdown plan to review this month', () => {
    const html = renderToStaticMarkup(createElement(MonitoringStatus, { phase: { kind: 'drawdown', monthsSincePlannedStart: 0 }, initiationDate: '2027-07', onStart: () => {} }))
    expect(html).toContain('Drawdown phase · review this month’s recommendation')
  })
})
