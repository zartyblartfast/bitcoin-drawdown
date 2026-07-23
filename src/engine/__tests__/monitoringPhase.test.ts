import { describe, expect, it } from 'vitest'
import { createPlanBundle, getMonitoringPhase } from '../index.js'
import type { DrawdownInput } from '../types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 65,
  initiationDate: '2027-07',
  planningAge: 92,
  btcBalance: 1.25,
  retentionPct: 10,
  planningDiscountPct: 5,
}

const exploratory = () => createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', { id: 'plan-1', revisionId: 'revision-1' })
const monitored = () => ({ ...exploratory(), metadata: { ...exploratory().metadata, monitoring: { startedAt: '2026-07-23T12:00:00.000Z', note: null } } })

describe('getMonitoringPhase', () => {
  it('keeps an unstarted profile exploratory regardless of its planned date', () => {
    expect(getMonitoringPhase(exploratory(), '2028-07')).toEqual({ kind: 'not_monitoring' })
  })

  it('identifies monitored months before the planned drawdown', () => {
    expect(getMonitoringPhase(monitored(), '2026-07')).toEqual({ kind: 'monitoring_before_drawdown', monthsUntilDrawdown: 12 })
  })

  it('starts the drawdown phase in the planned month and counts later months', () => {
    expect(getMonitoringPhase(monitored(), '2027-07')).toEqual({ kind: 'drawdown', monthsSincePlannedStart: 0 })
    expect(getMonitoringPhase(monitored(), '2028-08')).toEqual({ kind: 'drawdown', monthsSincePlannedStart: 13 })
  })
})
