import { describe, expect, it } from 'vitest'
import {
  createPlanBundle,
  createReconciliation,
  deriveMonthStatus,
  replayLedger,
  type PlanBundle,
  type ReviewEvent,
} from '../index.js'

const createdAt = '2026-07-23T12:00:00.000Z'

function baseBundle(): PlanBundle {
  return createPlanBundle({
    preInitiationDate: '2026-07',
    ageAtPreInitiation: 65,
    initiationDate: '2028-07',
    planningAge: 92,
    btcBalance: 1,
    retentionPct: 0,
    planningDiscountPct: 5,
  }, 3, createdAt, { id: 'plan-1', revisionId: 'revision-1' })
}

function event(overrides: Partial<ReviewEvent> & Pick<ReviewEvent, 'id' | 'date' | 'kind' | 'btcAmount'>): ReviewEvent {
  return {
    fiatReceived: null,
    note: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  }
}

describe('deriveMonthStatus', () => {
  it('aggregates multiple withdrawals within a month', () => {
    const bundle = baseBundle()
    bundle.events = [
      event({ id: 'withdrawal-1', date: '2028-07-03', kind: 'withdrawal', btcAmount: 0.01 }),
      event({ id: 'withdrawal-2', date: '2028-07-19', kind: 'withdrawal', btcAmount: 0.004 }),
    ]

    expect(deriveMonthStatus(bundle, '2028-07')).toEqual({
      status: 'reviewed_withdrawal',
      withdrawnBtc: 0.014,
      addedBtc: 0,
      eventIds: ['withdrawal-1', 'withdrawal-2'],
    })
  })

  it('distinguishes an explicit no-withdrawal review from an unreviewed month', () => {
    const bundle = baseBundle()
    bundle.events = [event({ id: 'no-withdrawal', date: '2028-07-31', kind: 'no_withdrawal', btcAmount: 0 })]

    expect(deriveMonthStatus(bundle, '2028-07').status).toBe('reviewed_no_withdrawal')
    expect(deriveMonthStatus(bundle, '2028-08')).toEqual({
      status: 'unreviewed',
      withdrawnBtc: 0,
      addedBtc: 0,
      eventIds: [],
    })
  })
})

describe('replayLedger', () => {
  it('applies dated additions and withdrawals to the replayed balance', () => {
    const bundle = baseBundle()
    bundle.events = [
      event({ id: 'add-1', date: '2028-07-01', kind: 'btc_added', btcAmount: 0.2 }),
      event({ id: 'withdraw-1', date: '2028-07-03', kind: 'withdrawal', btcAmount: 0.05 }),
    ]

    const replay = replayLedger(bundle, '2028-07-31')
    expect(replay.openingBtc).toBe(1)
    expect(replay.closingBtc).toBeCloseTo(1.15, 12)
    expect(replay.errors).toEqual([])
  })

  it('returns an error instead of allowing a withdrawal to make the balance negative', () => {
    const bundle = baseBundle()
    bundle.events = [event({ id: 'withdraw-all', date: '2028-07-03', kind: 'withdrawal', btcAmount: 1.1 })]

    const replay = replayLedger(bundle, '2028-07-31')
    expect(replay.closingBtc).toBe(1)
    expect(replay.errors).toEqual([
      'Withdrawal event withdraw-all on 2028-07-03 exceeds the available BTC balance.',
    ])
  })

  it('applies a reconciliation adjustment from its date forward', () => {
    const bundle = baseBundle()
    bundle.events = [event({ id: 'withdraw-1', date: '2028-07-03', kind: 'withdrawal', btcAmount: 0.1 })]
    bundle.reconciliations = [{
      id: 'reconciliation-1',
      date: '2028-07-15',
      observedBtcBalance: 0.95,
      replayedBtcBalance: 0.9,
      adjustmentBtc: 0.05,
      note: 'Found coins in another wallet.',
      createdAt,
    }]

    expect(replayLedger(bundle, '2028-07-14').closingBtc).toBeCloseTo(0.9, 12)
    expect(replayLedger(bundle, '2028-07-31').closingBtc).toBeCloseTo(0.95, 12)
  })
})

describe('createReconciliation', () => {
  it('creates an explicit adjustment without mutating the plan bundle', () => {
    const bundle = baseBundle()
    bundle.events = [event({ id: 'withdraw-1', date: '2028-07-03', kind: 'withdrawal', btcAmount: 0.1 })]

    const reconciliation = createReconciliation(bundle, '2028-07-31', 0.85, 'Fee correction.', {
      id: 'reconciliation-1',
      createdAt,
    })

    expect(reconciliation).toMatchObject({
      id: 'reconciliation-1',
      date: '2028-07-31',
      observedBtcBalance: 0.85,
      replayedBtcBalance: 0.9,
      adjustmentBtc: -0.05,
      note: 'Fee correction.',
      createdAt,
    })
    expect(bundle.reconciliations).toEqual([])
  })
})
