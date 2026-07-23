import { describe, expect, it } from 'vitest'
import { runDrawdown, type ReviewProjectionContext } from '../simulator.js'
import { createPlanBundle } from '../planBundle.js'
import type { CycleSignal, DrawdownInput } from '../types.js'

const input: DrawdownInput = {
  preInitiationDate: '2028-07',
  ageAtPreInitiation: 65,
  initiationDate: '2028-07',
  planningAge: 66,
  btcBalance: 1,
  retentionPct: 0,
  planningDiscountPct: 0,
}

const neutral = (): CycleSignal => ({ regime: 'neutral', multiplier: 1, source: 'test' })
const prices = Array(12).fill(60_000)
const createdAt = '2028-07-01T00:00:00.000Z'

function reviewContext(): ReviewProjectionContext {
  return {
    asOfMonth: '2028-08',
    bundle: createPlanBundle(input, 3, createdAt, { id: 'plan-1', revisionId: 'revision-1' }),
  }
}

describe('runDrawdown with a review projection context', () => {
  it('uses a recorded actual withdrawal and re-amortises later recommendations from the remaining balance', () => {
    const baseline = runDrawdown(input, prices, neutral)
    const context = reviewContext()
    context.bundle.events = [{
      id: 'withdrawal-1', date: '2028-07-15', kind: 'withdrawal', btcAmount: 0.5,
      fiatReceived: null, note: null, createdAt, updatedAt: createdAt,
    }]

    const reviewed = runDrawdown(input, prices, neutral, context)

    expect(reviewed.rows[0]!.actualBtc).toBe(0.5)
    expect(reviewed.rows[0]!.reviewed).toBe(true)
    expect(reviewed.rows[0]!.review?.rowKind).toBe('historical')
    expect(reviewed.rows[1]!.recommendedBtc).toBeLessThan(baseline.rows[1]!.recommendedBtc)
  })

  it('treats an explicit no-withdrawal as factual zero and preserves its recommendation snapshot', () => {
    const context = reviewContext()
    context.bundle.events = [{
      id: 'no-withdrawal-1', date: '2028-07-31', kind: 'no_withdrawal', btcAmount: 0,
      fiatReceived: null, note: null, createdAt, updatedAt: createdAt,
    }]
    context.bundle.recommendations = [{
      month: '2028-07', capturedAt: createdAt, revisionId: 'revision-1',
      recommendedBtc: 0.08, recommendedFiatAtSpot: 4_800, spotPrice: 60_000,
      bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Recorded at review time.',
    }]

    const reviewed = runDrawdown(input, prices, neutral, context)

    expect(reviewed.rows[0]!.actualBtc).toBe(0)
    expect(reviewed.rows[0]!.reviewed).toBe(true)
    expect(reviewed.rows[0]!.review).toMatchObject({
      rowKind: 'historical',
      actualWithdrawalBtc: 0,
      snapshot: { recommendedBtc: 0.08, spotPrice: 60_000 },
    })
  })

  it('includes BTC additions and reconciliations in the balance used by later recommendations', () => {
    const baseline = runDrawdown(input, prices, neutral)
    const context = reviewContext()
    context.bundle.events = [{
      id: 'add-1', date: '2028-07-01', kind: 'btc_added', btcAmount: 0.2,
      fiatReceived: null, note: null, createdAt, updatedAt: createdAt,
    }]
    context.bundle.reconciliations = [{
      id: 'reconciliation-1', date: '2028-07-31', observedBtcBalance: 1.1,
      replayedBtcBalance: 1.2, adjustmentBtc: -0.1, note: 'Fee correction.', createdAt,
    }]

    const reviewed = runDrawdown(input, prices, neutral, context)

    expect(reviewed.rows[0]!.review).toMatchObject({ actualAddedBtc: 0.2, reconciliationBtc: -0.1 })
    expect(reviewed.rows[1]!.recommendedBtc).toBeGreaterThan(baseline.rows[1]!.recommendedBtc)
  })

  it('keeps a future row projected and unreviewed', () => {
    const reviewed = runDrawdown(input, prices, neutral, reviewContext())

    expect(reviewed.rows[1]!.review).toMatchObject({ rowKind: 'current_review', actualWithdrawalBtc: null })
    expect(reviewed.rows[2]!.review).toMatchObject({ rowKind: 'projected', actualWithdrawalBtc: null })
    expect(reviewed.rows[2]!.reviewed).toBe(false)
  })
})
