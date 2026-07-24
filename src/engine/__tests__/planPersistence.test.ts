import { beforeEach, describe, expect, it } from 'vitest'
import {
  CURRENT_PLAN_BUNDLE_VERSION,
  PLAN_BUNDLE_EXPORT_FILENAME,
  clearPlanBundle,
  createPlanBundle,
  exportPlanBundleJson,
  importPlanBundleJson,
  loadPlanBundle,
  savePlanBundle,
  type PlanBundle,
} from '../index.js'
import type { DrawdownInput, ReviewLog } from '../types.js'

const BUNDLE_KEY = 'bitcoin-drawdown:plan-bundle'
const LEGACY_CONFIG_KEY = 'bitcoin-drawdown:scenario-config'
const LEGACY_REVIEW_KEY = 'bitcoin-drawdown:review-log'
const createdAt = '2026-07-23T12:00:00.000Z'
const input: DrawdownInput = {
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 65,
  initiationDate: '2028-07',
  planningAge: 92,
  btcBalance: 1.25,
  retentionPct: 10,
  planningDiscountPct: 5,
}

const store = new Map<string, string>()
const localStorageStub = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value) },
  removeItem: (key: string) => { store.delete(key) },
  clear: () => store.clear(),
}

;(globalThis as Record<string, unknown>).localStorage = localStorageStub

function validBundle(): PlanBundle {
  const bundle = createPlanBundle(input, 3, createdAt, {
    id: 'plan-1', name: 'Portable plan', revisionId: 'revision-1',
  })
  bundle.events = [{
    id: 'withdrawal-1', date: '2028-07-15', kind: 'withdrawal', btcAmount: 0.01,
    fiatReceived: 600, note: 'July spending.', createdAt, updatedAt: createdAt,
  }]
  bundle.recommendations = [{
    month: '2028-07', capturedAt: createdAt, revisionId: 'revision-1',
    policy: 'bmri_timed_arva',
    recommendedBtc: 0.01, recommendedFiatAtSpot: 600, spotPrice: 60_000,
    bmriIndex: 50, cycleMultiplier: 1, cycleRegime: 'neutral', reason: 'Neutral market.',
  }]
  bundle.reconciliations = [{
    id: 'reconciliation-1', date: '2028-07-31', observedBtcBalance: 1.24,
    replayedBtcBalance: 1.24, adjustmentBtc: 0, note: null, createdAt,
  }]
  return bundle
}

beforeEach(() => store.clear())

describe('PlanBundle local persistence', () => {
  it('round-trips the complete bundle through localStorage and clear removes it', () => {
    const bundle = validBundle()

    expect(savePlanBundle(bundle)).toBe(true)
    expect(loadPlanBundle()).toEqual(bundle)
    expect(clearPlanBundle()).toBe(true)
    expect(loadPlanBundle()).toBeNull()
  })

  it('loads a stored version-2 bundle as BMRI-timed ARVA', () => {
    const legacy = JSON.parse(JSON.stringify(validBundle())) as Record<string, unknown>
    legacy.version = 2
    legacy.revisions = (legacy.revisions as Array<Record<string, unknown>>).map(({ policy: _policy, ...revision }) => revision)
    store.set(BUNDLE_KEY, JSON.stringify(legacy))

    expect(loadPlanBundle()).toMatchObject({
      version: CURRENT_PLAN_BUNDLE_VERSION,
      revisions: [{ policy: 'bmri_timed_arva' }],
    })
  })

  it('returns false without overwriting the saved bundle when a write fails', () => {
    const bundle = validBundle()
    expect(savePlanBundle(bundle)).toBe(true)
    const original = store.get(BUNDLE_KEY)
    ;(globalThis as Record<string, unknown>).localStorage = {
      ...localStorageStub,
      setItem: () => { throw new Error('quota exceeded') },
    }

    expect(savePlanBundle({ ...bundle, metadata: { ...bundle.metadata, name: 'Changed' } })).toBe(false)
    expect(store.get(BUNDLE_KEY)).toBe(original)
    ;(globalThis as Record<string, unknown>).localStorage = localStorageStub
  })
})

describe('PlanBundle JSON transfer', () => {
  it('exports all plan and review data as pretty JSON that imports unchanged', () => {
    const bundle = validBundle()
    bundle.revisions.push({
      ...bundle.revisions[0]!,
      id: 'revision-2',
      effectiveMonth: '2026-08',
      createdAt: '2026-08-01T00:00:00.000Z',
      policy: 'steady_arva',
    })
    const text = exportPlanBundleJson(bundle)
    const imported = importPlanBundleJson(text)

    expect(PLAN_BUNDLE_EXPORT_FILENAME).toBe('bitcoin-drawdown-plan.json')
    expect(text).toBe(`${JSON.stringify(bundle, null, 2)}\n`)
    expect(imported).toEqual({ bundle, errors: [] })
    expect(imported.bundle?.revisions.map((revision) => revision.policy))
      .toEqual(['bmri_timed_arva', 'steady_arva'])
  })

  it('imports a valid version-2 bundle as BMRI-timed ARVA without mutating the parsed payload', () => {
    const legacy = JSON.parse(JSON.stringify(validBundle())) as Record<string, unknown>
    legacy.version = 2
    legacy.revisions = (legacy.revisions as Array<Record<string, unknown>>).map(({ policy: _policy, ...revision }) => revision)

    const imported = importPlanBundleJson(JSON.stringify(legacy))

    expect(imported.bundle).toMatchObject({
      version: CURRENT_PLAN_BUNDLE_VERSION,
      revisions: [{ policy: 'bmri_timed_arva' }],
    })
    expect(imported.errors).toEqual([])
    expect(legacy).not.toHaveProperty('revisions.0.policy')
  })

  it.each([
    ['malformed JSON', '{not JSON'],
    ['newer version', JSON.stringify({ ...validBundle(), version: CURRENT_PLAN_BUNDLE_VERSION + 1 })],
    ['invalid nested event', JSON.stringify({ ...validBundle(), events: [{ ...validBundle().events[0]!, kind: 'bad-kind' }] })],
    ['bad balance', JSON.stringify({ ...validBundle(), reconciliations: [{ ...validBundle().reconciliations[0]!, observedBtcBalance: -1 }] })],
    ['duplicate recommendation month', JSON.stringify({ ...validBundle(), recommendations: [validBundle().recommendations[0]!, validBundle().recommendations[0]!] })],
    ['invalid revision order', JSON.stringify({ ...validBundle(), revisions: [validBundle().revisions[0]!, { ...validBundle().revisions[0]!, id: 'revision-2', effectiveMonth: '2026-06' }] })],
  ])('rejects %s without mutating the currently saved bundle', (_caseName, text) => {
    const current = validBundle()
    expect(savePlanBundle(current)).toBe(true)

    const result = importPlanBundleJson(text)

    expect(result.bundle).toBeNull()
    expect(result.errors.length).toBeGreaterThan(0)
    expect(loadPlanBundle()).toEqual(current)
  })
})

describe('legacy persistence migration', () => {
  it('migrates a legacy config into a single-revision bundle only after writing it successfully', () => {
    store.set(LEGACY_CONFIG_KEY, JSON.stringify({ version: 1, input, inflationPct: 3 }))

    const bundle = loadPlanBundle()

    expect(bundle).toMatchObject({
      version: CURRENT_PLAN_BUNDLE_VERSION,
      revisions: [{ input, inflationPct: 3 }],
      events: [], recommendations: [], reconciliations: [],
    })
    expect(store.get(BUNDLE_KEY)).toBe(JSON.stringify(bundle))
    expect(store.has(LEGACY_CONFIG_KEY)).toBe(false)
  })

  it('best-effort migrates legacy review recommendations once without inventing transaction dates', () => {
    const legacyLog: ReviewLog = {
      entries: [{
        year: 2028, month: 7, recommendedBtc: 0.01, recommendedFiat: 600,
        actualBtc: 0.008, actualFiat: 480, btcPrice: 60_000,
        cycleMultiplier: 1, cycleRegime: 'neutral',
      }],
      lastReviewedYear: 2028,
      lastReviewedMonth: 7,
    }
    store.set(LEGACY_CONFIG_KEY, JSON.stringify({ version: 1, input, inflationPct: 3 }))
    store.set(LEGACY_REVIEW_KEY, JSON.stringify(legacyLog))

    const bundle = loadPlanBundle()

    expect(bundle?.recommendations).toEqual([expect.objectContaining({
      month: '2028-07', recommendedBtc: 0.01, recommendedFiatAtSpot: 600,
      spotPrice: 60_000, cycleMultiplier: 1, cycleRegime: 'neutral',
    })])
    expect(bundle?.events).toEqual([])
    expect(store.has(LEGACY_REVIEW_KEY)).toBe(false)
    expect(loadPlanBundle()).toEqual(bundle)
  })

  it('ignores malformed legacy review entries while preserving the valid legacy scenario', () => {
    store.set(LEGACY_CONFIG_KEY, JSON.stringify({ version: 1, input, inflationPct: 3 }))
    store.set(LEGACY_REVIEW_KEY, JSON.stringify({ entries: [null], lastReviewedYear: 0, lastReviewedMonth: 0 }))

    expect(loadPlanBundle()).toMatchObject({
      revisions: [{ input, inflationPct: 3 }],
      recommendations: [],
      events: [],
    })
  })

  it('keeps both legacy keys when the initial bundle write fails', () => {
    store.set(LEGACY_CONFIG_KEY, JSON.stringify({ version: 1, input, inflationPct: 3 }))
    store.set(LEGACY_REVIEW_KEY, JSON.stringify({ entries: [], lastReviewedYear: 0, lastReviewedMonth: 0 }))
    ;(globalThis as Record<string, unknown>).localStorage = {
      ...localStorageStub,
      setItem: () => { throw new Error('quota exceeded') },
    }

    expect(loadPlanBundle()).toBeNull()
    expect(store.has(LEGACY_CONFIG_KEY)).toBe(true)
    expect(store.has(LEGACY_REVIEW_KEY)).toBe(true)
    ;(globalThis as Record<string, unknown>).localStorage = localStorageStub
  })
})
