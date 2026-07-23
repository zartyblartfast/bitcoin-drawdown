import { describe, expect, it } from 'vitest'
import {
  CURRENT_PROFILE_LIBRARY_VERSION,
  validateProfileLibrary,
  type ProfileLibrary,
} from '../index.js'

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
