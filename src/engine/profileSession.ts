import type { PlanBundle } from './planBundle.js'
import { createProfile, loadProfile, loadProfileLibrary, setActiveProfile } from './planPersistence.js'

/** Opens the active complete profile, or creates the browser's first profile. */
export function openProfileSession(createFresh: () => PlanBundle): PlanBundle {
  const library = loadProfileLibrary()
  if (library?.activeProfileId) {
    const active = loadProfile(library.activeProfileId)
    if (active) return active
  }

  const available = library?.profiles.find((profile) => loadProfile(profile.id))
  if (available && setActiveProfile(available.id)) {
    return loadProfile(available.id)!
  }

  const fresh = createFresh()
  createProfile(fresh)
  return fresh
}
