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
      policy: 'bmri_timed_arva',
      recommendedBtc: 0.08, recommendedFiatAtSpot: 4_800, spotPrice: 60_000,
      bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Recorded at review time.',
    }]

    const reviewed = runDrawdown(input, prices, neutral, context)

    expect(reviewed.rows[0]!.recommendedBtc).toBe(0.08)
    expect(reviewed.rows[0]!.recommendedFiat).toBe(4_800)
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

  it('applies recorded accumulation facts to the opening drawdown balance', () => {
    const deferredInput: DrawdownInput = {
      ...input,
      preInitiationDate: '2028-05',
      initiationDate: '2028-07',
    }
    const bundle = createPlanBundle(deferredInput, 3, createdAt, { id: 'plan-1', revisionId: 'revision-1' })
    bundle.events = [
      {
        id: 'already-in-position-balance', date: '2028-05-20', kind: 'btc_added', btcAmount: 0.4,
        fiatReceived: null, note: null, createdAt, updatedAt: createdAt,
      },
      {
        id: 'add-before-start', date: '2028-06-10', kind: 'btc_added', btcAmount: 0.2,
        fiatReceived: null, note: null, createdAt, updatedAt: createdAt,
      },
    ]
    bundle.reconciliations = [{
      id: 'reconcile-before-start', date: '2028-06-30', observedBtcBalance: 1.15,
      replayedBtcBalance: 1.2, adjustmentBtc: -0.05, note: null, createdAt,
    }]

    const result = runDrawdown(deferredInput, prices, neutral, { bundle, asOfMonth: '2028-07' })

    expect(result.rows[0]!.startBtc).toBe(1.15)
    expect(result.rows[0]!.recommendedBtc).toBeGreaterThan(1 / 12)
  })

  it('uses current market price and BMRI signal for the current review month', () => {
    const context = reviewContext()
    context.currentMarket = {
      price: 90_000,
      bmriIndex: 80,
      cycleSignal: { regime: 'overbought', multiplier: 1.5, source: 'current BMRI' },
    }

    const reviewed = runDrawdown(input, prices, neutral, context)
    const current = reviewed.rows[1]!

    expect(current.btcPrice).toBe(90_000)
    expect(current.bmriIndex).toBe(80)
    expect(current.cycleMultiplier).toBe(1.5)
    expect(current.recommendedFiat).toBeCloseTo(current.recommendedBtc * 90_000, 8)
  })

  it('keeps a future row projected and unreviewed', () => {
    const reviewed = runDrawdown(input, prices, neutral, reviewContext())

    expect(reviewed.rows[1]!.review).toMatchObject({ rowKind: 'current_review', actualWithdrawalBtc: null })
    expect(reviewed.rows[2]!.review).toMatchObject({ rowKind: 'projected', actualWithdrawalBtc: null })
    expect(reviewed.rows[2]!.reviewed).toBe(false)
  })
})
