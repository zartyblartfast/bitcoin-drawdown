import { describe, expect, it } from 'vitest'
import {
  CURRENT_PLAN_BUNDLE_VERSION,
  appendScenarioRevision,
  createPlanBundle,
  migratePlanBundle,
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
        policy: 'bmri_timed_arva',
        note: null,
      }],
      events: [],
      recommendations: [],
      reconciliations: [],
    })
  })
})

describe('appendScenarioRevision', () => {
  it('appends a new revision without mutating the configuration referenced by an earlier recommendation', () => {
    const bundle = validBundle()
    bundle.recommendations = [{
      month: '2028-07', capturedAt: '2028-07-01T12:00:00.000Z', revisionId: 'revision-1',
      policy: 'bmri_timed_arva',
      recommendedBtc: 0.01, recommendedFiatAtSpot: 600, spotPrice: 60_000,
      bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Recorded at review time.',
    }]
    const originalRevision = structuredClone(bundle.revisions[0])

    const revised = appendScenarioRevision(
      bundle,
      { input: { planningDiscountPct: 10 }, policy: 'steady_arva' },
      '2026-08-02T12:00:00.000Z',
      'revision-2',
    )

    expect(revised.revisions).toHaveLength(2)
    expect(revised.revisions[0]).toEqual(originalRevision)
    expect(revised.revisions[1]).toMatchObject({
      id: 'revision-2', effectiveMonth: '2026-08', createdAt: '2026-08-02T12:00:00.000Z',
      input: { planningDiscountPct: 10 }, inflationPct: 3, policy: 'steady_arva',
    })
    expect(revised.recommendations[0]!.revisionId).toBe('revision-1')
    expect(bundle.revisions).toHaveLength(1)
  })

  it('preserves the current note and refuses to append transient invalid input', () => {
    const bundle = validBundle()
    bundle.revisions[0] = { ...bundle.revisions[0]!, note: 'Keep this scenario context.' }

    const revised = appendScenarioRevision(bundle, { inflationPct: 4 }, '2026-08-02T12:00:00.000Z', 'revision-2')
    const invalid = appendScenarioRevision(revised, { input: { ageAtPreInitiation: 0 } }, '2026-08-03T12:00:00.000Z', 'revision-3')

    expect(revised.revisions[1]?.note).toBe('Keep this scenario context.')
    expect(invalid).toBe(revised)
    expect(invalid.revisions).toHaveLength(2)
    expect(validatePlanBundle(invalid)).toEqual({ ok: true, errors: [] })
  })
})

describe('validatePlanBundle', () => {
  it('accepts a bundle created by the factory', () => {
    expect(validatePlanBundle(validBundle())).toEqual({ ok: true, errors: [] })
  })

  it('rejects an unknown withdrawal policy', () => {
    const bundle = validBundle()
    const invalid = {
      ...bundle,
      revisions: [{ ...bundle.revisions[0]!, policy: 'automatic_best_policy' }],
    }

    const result = validatePlanBundle(invalid)
    expect(result.ok).toBe(false)
    expect(result.errors).toContain('revisions[0].policy is not recognised')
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
      policy: 'bmri_timed_arva',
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

  it('rejects an unknown policy in a frozen recommendation snapshot', () => {
    const bundle = validBundle()
    bundle.recommendations = [{
      month: '2028-07', capturedAt: '2028-07-01T12:00:00.000Z', revisionId: 'revision-1',
      policy: 'automatic_best_policy' as 'bmri_timed_arva',
      recommendedBtc: 0.01, recommendedFiatAtSpot: 600, spotPrice: 60_000,
      bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Recorded at review time.',
    }]

    const result = validatePlanBundle(bundle)
    expect(result.ok).toBe(false)
    expect(result.errors).toContain('recommendations[0].policy is not recognised')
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

describe('migratePlanBundle', () => {
  it('migrates a valid version-2 bundle without policy to BMRI-timed ARVA in memory', () => {
    const current = validBundle()
    const legacy = structuredClone(current) as unknown as Record<string, unknown>
    legacy.version = 2
    legacy.revisions = current.revisions.map(({ policy: _policy, ...revision }) => revision)
    legacy.recommendations = [{
      month: '2028-07', capturedAt: '2028-07-01T12:00:00.000Z', revisionId: 'revision-1',
      recommendedBtc: 0.01, recommendedFiatAtSpot: 600, spotPrice: 60_000,
      bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Legacy snapshot.',
    }]

    const result = migratePlanBundle(legacy)

    expect(result).toEqual({
      bundle: {
        ...current,
        version: 3,
        revisions: current.revisions.map((revision) => ({ ...revision, policy: 'bmri_timed_arva' })),
        recommendations: [{
          month: '2028-07', capturedAt: '2028-07-01T12:00:00.000Z', revisionId: 'revision-1',
          policy: 'bmri_timed_arva', recommendedBtc: 0.01, recommendedFiatAtSpot: 600, spotPrice: 60_000,
          bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Legacy snapshot.',
        }],
      },
      errors: [],
    })
    expect(legacy).not.toHaveProperty('revisions.0.policy')
  })

  it('does not turn malformed version-2 data into a valid bundle', () => {
    const result = migratePlanBundle({ version: 2, revisions: [] })

    expect(result.bundle).toBeNull()
    expect(result.errors.length).toBeGreaterThan(0)
  })
})
