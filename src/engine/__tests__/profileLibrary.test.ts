import { beforeEach, describe, expect, it } from 'vitest'
import {
  CURRENT_PROFILE_LIBRARY_VERSION,
  createPlanBundle,
  createProfile,
  deleteProfile,
  duplicateProfile,
  exportPlanBundleJson,
  importProfileIntoLibrary,
  loadProfile,
  openProfileSession,
  loadProfileLibrary,
  saveProfile,
  setActiveProfile,
  validateProfileLibrary,
  type ProfileLibrary,
} from '../index.js'
import type { DrawdownInput } from '../types.js'

const store = new Map<string, string>()
const localStorageStub = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value) },
  removeItem: (key: string) => { store.delete(key) },
  clear: () => store.clear(),
}
;(globalThis as Record<string, unknown>).localStorage = localStorageStub

const input: DrawdownInput = {
  preInitiationDate: '2026-07', ageAtPreInitiation: 65, initiationDate: '2028-07',
  planningAge: 92, btcBalance: 1.25, retentionPct: 10, planningDiscountPct: 5,
}

const validLibrary: ProfileLibrary = {
  version: 1,
  activeProfileId: 'plan-1',
  profiles: [{
    id: 'plan-1',
    name: 'Retirement plan',
    createdAt: '2026-07-23T12:00:00.000Z',
    updatedAt: '2026-07-23T12:00:00.000Z',
  }],
}

describe('ProfileLibrary validation', () => {
  it('accepts a valid versioned library with an active indexed profile', () => {
    expect(CURRENT_PROFILE_LIBRARY_VERSION).toBe(1)
    expect(validateProfileLibrary(validLibrary)).toEqual({ ok: true, errors: [] })
  })

  it.each([
    ['an older version', 0],
    ['a newer version', CURRENT_PROFILE_LIBRARY_VERSION + 1],
  ])('rejects %s', (_label, version) => {
    expect(validateProfileLibrary({ ...validLibrary, version })).toMatchObject({ ok: false })
  })

  it('rejects duplicate profile IDs', () => {
    expect(validateProfileLibrary({
      ...validLibrary,
      profiles: [...validLibrary.profiles, { ...validLibrary.profiles[0]!, name: 'Copy' }],
    })).toMatchObject({ ok: false })
  })

  it.each(['', '   '])('rejects a blank profile name', (name) => {
    expect(validateProfileLibrary({
      ...validLibrary,
      profiles: [{ ...validLibrary.profiles[0]!, name }],
    })).toMatchObject({ ok: false })
  })

  it('rejects an active profile ID that is not indexed', () => {
    expect(validateProfileLibrary({ ...validLibrary, activeProfileId: 'missing-plan' })).toMatchObject({ ok: false })
  })

  it('rejects a profile summary without valid creation and update timestamps', () => {
    expect(validateProfileLibrary({
      ...validLibrary,
      profiles: [{ ...validLibrary.profiles[0]!, createdAt: 'not-a-date', updatedAt: null }],
    })).toMatchObject({ ok: false })
  })

  it('rejects a malformed profile summary', () => {
    expect(validateProfileLibrary({ ...validLibrary, profiles: [{ id: 'plan-1' }] })).toMatchObject({ ok: false })
  })

  it('rejects a blank profile ID', () => {
    expect(validateProfileLibrary({
      ...validLibrary,
      activeProfileId: null,
      profiles: [{ ...validLibrary.profiles[0]!, id: ' ' }],
    })).toMatchObject({ ok: false })
  })
})

describe('ProfileLibrary persistence', () => {
  beforeEach(() => store.clear())

  it('creates an independent complete profile and makes it active', () => {
    const bundle = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'plan-a', name: 'Plan A', revisionId: 'revision-a',
    })

    expect(createProfile(bundle)).toBe(true)
    expect(loadProfileLibrary()).toEqual({
      version: 1,
      activeProfileId: 'plan-a',
      profiles: [{
        id: 'plan-a', name: 'Plan A',
        createdAt: '2026-07-23T12:00:00.000Z', updatedAt: '2026-07-23T12:00:00.000Z',
      }],
    })
    expect(loadProfile('plan-a')).toEqual(bundle)
  })

  it('loads an indexed version-2 profile as BMRI-timed ARVA', () => {
    const bundle = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'plan-a', name: 'Plan A', revisionId: 'revision-a',
    })
    expect(createProfile(bundle)).toBe(true)
    const legacy = JSON.parse(JSON.stringify(bundle)) as Record<string, unknown>
    legacy.version = 2
    legacy.revisions = (legacy.revisions as Array<Record<string, unknown>>).map(({ policy: _policy, ...revision }) => revision)
    store.set('bitcoin-drawdown:plan-profile:plan-a', JSON.stringify(legacy))

    expect(loadProfile('plan-a')).toMatchObject({
      version: 3,
      revisions: [{ policy: 'bmri_timed_arva' }],
    })
  })

  it('preserves profile A review history when profile B is saved and activated', () => {
    const planA = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'plan-a', name: 'Plan A', revisionId: 'revision-a',
    })
    planA.events = [{
      id: 'event-a', date: '2028-07-15', kind: 'withdrawal', btcAmount: 0.01,
      fiatReceived: 600, note: null, createdAt: '2026-07-23T12:00:00.000Z', updatedAt: '2026-07-23T12:00:00.000Z',
    }]
    const planB = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'plan-b', name: 'Plan B', revisionId: 'revision-b',
    })
    planB.events = [{
      id: 'event-b', date: '2028-08-15', kind: 'withdrawal', btcAmount: 0.02,
      fiatReceived: 1_200, note: null, createdAt: '2026-07-24T12:00:00.000Z', updatedAt: '2026-07-24T12:00:00.000Z',
    }]

    expect(createProfile(planA)).toBe(true)
    expect(createProfile(planB)).toBe(true)
    expect(setActiveProfile('plan-b')).toBe(true)
    expect(saveProfile(planB, '2026-07-24T12:00:00.000Z')).toBe(true)

    expect(loadProfileLibrary()?.activeProfileId).toBe('plan-b')
    expect(loadProfile('plan-a')?.events).toEqual(planA.events)
    expect(loadProfile('plan-b')?.events).toEqual(planB.events)
  })

  it('will not activate an indexed profile whose complete bundle is unavailable', () => {
    store.set('bitcoin-drawdown:profile-library', JSON.stringify({
      version: 1,
      activeProfileId: null,
      profiles: [{
        id: 'missing-plan', name: 'Unavailable plan',
        createdAt: '2026-07-23T12:00:00.000Z', updatedAt: '2026-07-23T12:00:00.000Z',
      }],
    }))

    expect(setActiveProfile('missing-plan')).toBe(false)
    expect(loadProfileLibrary()?.activeProfileId).toBeNull()
  })

  it('treats a complete bundle absent from the library index as unavailable', () => {
    const unindexedBundle = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'unindexed-plan', name: 'Unindexed plan', revisionId: 'revision-unindexed',
    })
    store.set('bitcoin-drawdown:plan-profile:unindexed-plan', JSON.stringify(unindexedBundle))

    expect(loadProfile('unindexed-plan')).toBeNull()
  })

  it('duplicates the complete profile under a new ID and leaves the source untouched', () => {
    const source = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'plan-a', name: 'Plan A', revisionId: 'revision-a',
    })
    source.metadata.monitoring = { startedAt: '2026-07-23T12:00:00.000Z', note: 'Started tracking' }
    source.events = [{
      id: 'event-a', date: '2028-07-15', kind: 'withdrawal', btcAmount: 0.01,
      fiatReceived: 600, note: 'Source event', createdAt: '2026-07-23T12:00:00.000Z', updatedAt: '2026-07-23T12:00:00.000Z',
    }]
    expect(createProfile(source)).toBe(true)

    const duplicate = duplicateProfile('plan-a', {
      id: 'plan-copy', name: 'Plan A copy', createdAt: '2026-07-24T12:00:00.000Z',
    })

    expect(duplicate).toMatchObject({
      metadata: { id: 'plan-copy', name: 'Plan A copy', createdAt: '2026-07-24T12:00:00.000Z', monitoring: source.metadata.monitoring },
      events: source.events,
    })
    expect(loadProfile('plan-a')).toEqual(source)
    expect(loadProfile('plan-copy')).toEqual(duplicate)
  })

  it('imports a complete profile alongside the active profile instead of replacing it', () => {
    const active = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'active-plan', name: 'Active plan', revisionId: 'revision-active',
    })
    const imported = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'portable-plan', name: 'Portable plan', revisionId: 'revision-portable',
    })
    imported.metadata.monitoring = { startedAt: '2026-07-23T12:00:00.000Z', note: null }
    imported.events = [{
      id: 'imported-event', date: '2028-07-15', kind: 'withdrawal', btcAmount: 0.01,
      fiatReceived: 600, note: 'Portable fact', createdAt: '2026-07-23T12:00:00.000Z', updatedAt: '2026-07-23T12:00:00.000Z',
    }]
    expect(createProfile(active)).toBe(true)

    const result = importProfileIntoLibrary(exportPlanBundleJson(imported), {
      id: 'imported-plan', name: 'Imported plan', createdAt: '2026-07-24T12:00:00.000Z',
    })

    expect(result).toEqual({ bundle: expect.objectContaining({
      metadata: expect.objectContaining({ id: 'imported-plan', name: 'Imported plan', monitoring: imported.metadata.monitoring }),
      events: imported.events,
    }), errors: [] })
    expect(loadProfileLibrary()?.activeProfileId).toBe('active-plan')
    expect(loadProfile('active-plan')).toEqual(active)
    expect(loadProfile('imported-plan')?.events).toEqual(imported.events)
  })

  it('deletes a non-active profile without changing the active complete profile', () => {
    const active = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'active-plan', name: 'Active plan', revisionId: 'revision-active',
    })
    const removable = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'removable-plan', name: 'Removable plan', revisionId: 'revision-removable',
    })
    expect(createProfile(active)).toBe(true)
    expect(createProfile(removable)).toBe(true)

    expect(deleteProfile('removable-plan')).toBe(true)
    expect(loadProfileLibrary()).toMatchObject({
      activeProfileId: 'active-plan',
      profiles: [{ id: 'active-plan' }],
    })
    expect(loadProfile('active-plan')).toEqual(active)
    expect(loadProfile('removable-plan')).toBeNull()
  })

  it('rejects malformed import JSON without changing the active profile', () => {
    const active = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'active-plan', name: 'Active plan', revisionId: 'revision-active',
    })
    expect(createProfile(active)).toBe(true)

    expect(importProfileIntoLibrary('{not JSON', {
      id: 'imported-plan', name: 'Imported plan', createdAt: '2026-07-24T12:00:00.000Z',
    })).toEqual({ bundle: null, errors: ['File is not valid JSON'] })
    expect(loadProfileLibrary()?.activeProfileId).toBe('active-plan')
    expect(loadProfile('active-plan')).toEqual(active)
  })

  it('guards deletion of the active profile', () => {
    const active = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'active-plan', name: 'Active plan', revisionId: 'revision-active',
    })
    expect(createProfile(active)).toBe(true)

    expect(deleteProfile('active-plan')).toBe(false)
    expect(loadProfile('active-plan')).toEqual(active)
  })

  it('opens a fresh complete profile and stores it as active when the library is empty', () => {
    const fresh = createPlanBundle(input, 3, '2026-07-23T12:00:00.000Z', {
      id: 'fresh-plan', name: 'Fresh plan', revisionId: 'revision-fresh',
    })

    expect(openProfileSession(() => fresh)).toEqual(fresh)
    expect(loadProfileLibrary()?.activeProfileId).toBe('fresh-plan')
    expect(loadProfile('fresh-plan')).toEqual(fresh)
  })
})
