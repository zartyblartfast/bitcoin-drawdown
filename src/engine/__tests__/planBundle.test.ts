import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLAN_BUNDLE_VERSION,
  createPlanBundle,
  validatePlanBundle,
  type PlanBundle,
} from '../index.js'
import type { DrawdownInput } from '../types.js'

const input: DrawdownInput = {
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 65,
  initiationDate: '2028-07',
  planningAge: 92,
  btcBalance: 1.25,
  retentionPct: 10,
  planningDiscountPct: 5,
}

function validBundle(): PlanBundle {
  return createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
    id: 'plan-1',
    name: 'My drawdown plan',
    revisionId: 'revision-1',
  })
}

describe('createPlanBundle', () => {
  it('creates a new bundle with one initial scenario revision and empty review data', () => {
    const bundle = validBundle()

    expect(bundle).toEqual({
      version: CURRENT_PLAN_BUNDLE_VERSION,
      metadata: {
        id: 'plan-1',
        name: 'My drawdown plan',
        createdAt: '2026-07-23T12:00:00.000Z',
        monitoring: null,
      },
      revisions: [{
        id: 'revision-1',
        effectiveMonth: '2026-07',
        createdAt: '2026-07-23T12:00:00.000Z',
        input,
        inflationPct: 3,
        note: null,
      }],
      events: [],
      recommendations: [],
      reconciliations: [],
    })
  })
})

describe('validatePlanBundle', () => {
  it('accepts a bundle created by the factory', () => {
    expect(validatePlanBundle(validBundle())).toEqual({ ok: true, errors: [] })
  })

  it('rejects an invalid event date, negative BTC amount, and unknown event kind', () => {
    const bundle = validBundle()
    const invalid = {
      ...bundle,
      events: [{
        id: 'event-1',
        date: '2026-14-99',
        kind: 'not-a-kind',
        btcAmount: -0.1,
        fiatReceived: null,
        note: null,
        createdAt: '2026-07-23T12:00:00.000Z',
        updatedAt: '2026-07-23T12:00:00.000Z',
      }],
    }

    const result = validatePlanBundle(invalid)
    expect(result.ok).toBe(false)
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('events[0].date'),
      expect.stringContaining('events[0].kind'),
      expect.stringContaining('events[0].btcAmount'),
    ]))
  })

  it('requires an explicit zero amount for a no-withdrawal event', () => {
    const bundle = validBundle()
    const invalid = {
      ...bundle,
      events: [{
        id: 'event-1',
        date: '2028-07-31',
        kind: 'no_withdrawal',
        btcAmount: 0.0001,
        fiatReceived: null,
        note: null,
        createdAt: '2028-07-31T12:00:00.000Z',
        updatedAt: '2028-07-31T12:00:00.000Z',
      }],
    }

    expect(validatePlanBundle(invalid).ok).toBe(false)
  })

  it('rejects duplicate recommendation months and unknown recommendation revisions', () => {
    const bundle = validBundle()
    const recommendation = {
      month: '2028-07',
      capturedAt: '2028-07-01T12:00:00.000Z',
      revisionId: 'missing-revision',
      recommendedBtc: 0.01,
      recommendedFiatAtSpot: 600,
      spotPrice: 60_000,
      bmriIndex: 50,
      cycleMultiplier: 1,
      cycleRegime: 'neutral',
      reason: 'Neutral market condition.',
    }

    const result = validatePlanBundle({
      ...bundle,
      recommendations: [recommendation, { ...recommendation, revisionId: 'revision-1' }],
    })

    expect(result.ok).toBe(false)
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('duplicate month'),
      expect.stringContaining('unknown revision'),
    ]))
  })

  it('rejects revisions that are not ordered by effective month', () => {
    const bundle = validBundle()
    const result = validatePlanBundle({
      ...bundle,
      revisions: [
        ...bundle.revisions,
        {
          ...bundle.revisions[0]!,
          id: 'revision-2',
          effectiveMonth: '2026-06',
        },
      ],
    })

    expect(result.ok).toBe(false)
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('ordered by effectiveMonth'),
    ]))
  })

  it('validates monitoring state strictly', () => {
    const bundle = validBundle()
    const monitored = {
      ...bundle,
      metadata: {
        ...bundle.metadata,
        monitoring: { startedAt: '2026-07-23T12:00:00.000Z', note: null },
      },
    }
    expect(validatePlanBundle(monitored)).toEqual({ ok: true, errors: [] })

    for (const monitoring of [
      { startedAt: '', note: null },
      { startedAt: 'not-an-iso-timestamp', note: null },
      { startedAt: '2026-07-23T12:00:00.000Z', note: 1 },
      {},
    ]) {
      expect(validatePlanBundle({ ...bundle, metadata: { ...bundle.metadata, monitoring } }).ok).toBe(false)
    }
  })

  it('rejects a newer bundle version with a clear error', () => {
    const result = validatePlanBundle({ ...validBundle(), version: CURRENT_PLAN_BUNDLE_VERSION + 1 })
    expect(result.ok).toBe(false)
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining('newer than this app understands'),
    ]))
  })
})
