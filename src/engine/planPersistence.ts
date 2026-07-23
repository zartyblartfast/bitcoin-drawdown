import {
  createPlanBundle,
  validatePlanBundle,
  type PlanBundle,
  type RecommendationSnapshot,
} from './planBundle.js'
import { validateConfig } from './config.js'
import type { CycleRegime, ReviewEntry, ReviewLog } from './types.js'

const PLAN_BUNDLE_KEY = 'bitcoin-drawdown:plan-bundle'
const PROFILE_LIBRARY_KEY = 'bitcoin-drawdown:profile-library'
const PROFILE_BUNDLE_KEY_PREFIX = 'bitcoin-drawdown:plan-profile:'
const LEGACY_CONFIG_KEY = 'bitcoin-drawdown:scenario-config'
const LEGACY_REVIEW_KEY = 'bitcoin-drawdown:review-log'

/** Current schema version for the browser-local complete-profile index. */
export const CURRENT_PROFILE_LIBRARY_VERSION = 1

export interface ProfileSummary {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export interface ProfileLibrary {
  version: typeof CURRENT_PROFILE_LIBRARY_VERSION
  activeProfileId: string | null
  profiles: ProfileSummary[]
}

export interface ProfileLibraryValidation {
  ok: boolean
  errors: string[]
}

/** Validates only the profile-library index; each complete plan is validated separately. */
export function validateProfileLibrary(raw: unknown): ProfileLibraryValidation {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['Profile library must be an object'] }
  }
  const library = raw as Record<string, unknown>
  if (library.version !== CURRENT_PROFILE_LIBRARY_VERSION) {
    return { ok: false, errors: [`Unsupported profile library version: ${String(library.version)}`] }
  }
  if (!Array.isArray(library.profiles)) return { ok: false, errors: ['profiles must be an array'] }
  const ids = new Set<string>()
  for (const profile of library.profiles) {
    if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) {
      return { ok: false, errors: ['each profile must be an object'] }
    }
    const summary = profile as Record<string, unknown>
    if (!isNonBlankString(summary.id)) return { ok: false, errors: ['profile ID must be non-blank'] }
    if (ids.has(summary.id)) return { ok: false, errors: ['profiles IDs must be unique'] }
    ids.add(summary.id)
    if (!isNonBlankString(summary.name)) return { ok: false, errors: ['profile name must be non-blank'] }
    if (!isIsoTimestamp(summary.createdAt) || !isIsoTimestamp(summary.updatedAt)) {
      return { ok: false, errors: ['profile timestamps must be ISO timestamps'] }
    }
  }
  if (library.activeProfileId !== null && (!isNonBlankString(library.activeProfileId) || !ids.has(library.activeProfileId))) {
    return { ok: false, errors: ['activeProfileId must be null or identify an indexed profile'] }
  }
  return { ok: true, errors: [] }
}

/** Returns the valid profile index, or null when this browser has none or it is corrupt. */
export function loadProfileLibrary(): ProfileLibrary | null {
  try {
    const raw = localStorage.getItem(PROFILE_LIBRARY_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return validateProfileLibrary(parsed).ok ? parsed as ProfileLibrary : null
  } catch {
    return null
  }
}

/** Loads one complete profile only when its bundle is valid and belongs to that profile ID. */
export function loadProfile(id: string): PlanBundle | null {
  if (!isNonBlankString(id)) return null
  const library = loadProfileLibrary()
  if (!library?.profiles.some((profile) => profile.id === id)) return null
  try {
    const raw = localStorage.getItem(profileBundleKey(id))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return validatePlanBundle(parsed).ok && (parsed as PlanBundle).metadata.id === id
      ? parsed as PlanBundle
      : null
  } catch {
    return null
  }
}

/** Stores a valid complete profile before indexing it, so the index never points to a missing bundle. */
export function createProfile(bundle: PlanBundle): boolean {
  if (!validatePlanBundle(bundle).ok) return false
  const existing = loadProfileLibrary()
  if (existing?.profiles.some((profile) => profile.id === bundle.metadata.id)) return false
  const library: ProfileLibrary = existing ?? {
    version: CURRENT_PROFILE_LIBRARY_VERSION,
    activeProfileId: null,
    profiles: [],
  }
  const next: ProfileLibrary = {
    ...library,
    activeProfileId: library.activeProfileId ?? bundle.metadata.id,
    profiles: [...library.profiles, {
      id: bundle.metadata.id,
      name: bundle.metadata.name,
      createdAt: bundle.metadata.createdAt,
      updatedAt: bundle.metadata.createdAt,
    }],
  }
  try {
    localStorage.setItem(profileBundleKey(bundle.metadata.id), JSON.stringify(bundle))
    if (!writeProfileLibrary(next)) return false
    return true
  } catch {
    return false
  }
}

/** Saves an existing complete profile and refreshes only its library summary. */
export function saveProfile(bundle: PlanBundle, updatedAt = new Date().toISOString()): boolean {
  if (!validatePlanBundle(bundle).ok || !isIsoTimestamp(updatedAt)) return false
  const library = loadProfileLibrary()
  if (!library) return false
  const profileIndex = library.profiles.findIndex((profile) => profile.id === bundle.metadata.id)
  if (profileIndex === -1) return false
  const next: ProfileLibrary = {
    ...library,
    profiles: library.profiles.map((profile, index) => index === profileIndex
      ? { ...profile, name: bundle.metadata.name, updatedAt }
      : profile),
  }
  try {
    localStorage.setItem(profileBundleKey(bundle.metadata.id), JSON.stringify(bundle))
    return writeProfileLibrary(next)
  } catch {
    return false
  }
}

/** Selects an existing profile without altering any complete profile bundle. */
export function setActiveProfile(id: string): boolean {
  const library = loadProfileLibrary()
  if (!library || !library.profiles.some((profile) => profile.id === id) || !loadProfile(id)) return false
  return writeProfileLibrary({ ...library, activeProfileId: id })
}

export interface DuplicateProfileOptions {
  id: string
  name: string
  createdAt: string
}

/** Copies every plan and Review fact into a separately addressable new profile. */
export function duplicateProfile(sourceId: string, options: DuplicateProfileOptions): PlanBundle | null {
  if (!isNonBlankString(options.id) || !isNonBlankString(options.name) || !isIsoTimestamp(options.createdAt)) return null
  const source = loadProfile(sourceId)
  const library = loadProfileLibrary()
  if (!source || !library || library.profiles.some((profile) => profile.id === options.id)) return null
  const duplicate = JSON.parse(JSON.stringify(source)) as PlanBundle
  duplicate.metadata = { id: options.id, name: options.name, createdAt: options.createdAt, monitoring: source.metadata.monitoring }
  return createProfile(duplicate) ? duplicate : null
}

/** Validates portable JSON first, then adds it as a separate complete profile. */
export function importProfileIntoLibrary(text: string, options: DuplicateProfileOptions): PlanBundleImportResult {
  const result = importPlanBundleJson(text)
  if (!result.bundle) return result
  if (!isNonBlankString(options.id) || !isNonBlankString(options.name) || !isIsoTimestamp(options.createdAt)) {
    return { bundle: null, errors: ['Imported profile needs a new ID, name, and ISO creation timestamp'] }
  }
  const imported = JSON.parse(JSON.stringify(result.bundle)) as PlanBundle
  imported.metadata = { id: options.id, name: options.name, createdAt: options.createdAt, monitoring: result.bundle.metadata.monitoring }
  return createProfile(imported)
    ? { bundle: imported, errors: [] }
    : { bundle: null, errors: ['Could not add imported profile to this browser library'] }
}

/** Deletes only a non-active profile; selecting a replacement is required first. */
export function deleteProfile(id: string): boolean {
  const library = loadProfileLibrary()
  if (!library || library.activeProfileId === id || !library.profiles.some((profile) => profile.id === id)) return false
  const next: ProfileLibrary = { ...library, profiles: library.profiles.filter((profile) => profile.id !== id) }
  if (!writeProfileLibrary(next)) return false
  try {
    localStorage.removeItem(profileBundleKey(id))
    return true
  } catch {
    return false
  }
}

function writeProfileLibrary(library: ProfileLibrary): boolean {
  if (!validateProfileLibrary(library).ok) return false
  try {
    localStorage.setItem(PROFILE_LIBRARY_KEY, JSON.stringify(library))
    return true
  } catch {
    return false
  }
}

function profileBundleKey(id: string): string {
  return `${PROFILE_BUNDLE_KEY_PREFIX}${id}`
}

/** Filename suggested to callers when exporting the complete portable plan. */
export const PLAN_BUNDLE_EXPORT_FILENAME = 'bitcoin-drawdown-plan.json'

export interface PlanBundleImportResult {
  bundle: PlanBundle | null
  errors: string[]
}

/**
 * Loads the complete saved plan. When no bundle is present, a valid legacy
 * scenario config is migrated once. Legacy keys are removed only after the new
 * bundle has been written successfully.
 */
export function loadPlanBundle(): PlanBundle | null {
  try {
    const raw = localStorage.getItem(PLAN_BUNDLE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      return validatePlanBundle(parsed).ok ? parsed as PlanBundle : null
    }
  } catch {
    return null
  }

  return migrateLegacyPersistence()
}

/** Saves only valid bundles, leaving an existing saved value untouched on failure. */
export function savePlanBundle(bundle: PlanBundle): boolean {
  if (!validatePlanBundle(bundle).ok) return false
  try {
    localStorage.setItem(PLAN_BUNDLE_KEY, JSON.stringify(bundle))
    return true
  } catch {
    return false
  }
}

/** Removes the complete saved plan bundle. */
export function clearPlanBundle(): boolean {
  try {
    localStorage.removeItem(PLAN_BUNDLE_KEY)
    return true
  } catch {
    return false
  }
}

/** Serializes the complete plan and all review facts as inspectable JSON. */
export function exportPlanBundleJson(bundle: PlanBundle): string {
  return JSON.stringify(bundle, null, 2) + '\n'
}

/** Parses and validates a portable bundle without changing localStorage. */
export function importPlanBundleJson(text: string): PlanBundleImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { bundle: null, errors: ['File is not valid JSON'] }
  }

  const validation = validatePlanBundle(parsed)
  return validation.ok
    ? { bundle: parsed as PlanBundle, errors: [] }
    : { bundle: null, errors: validation.errors }
}

function migrateLegacyPersistence(): PlanBundle | null {
  let rawConfig: unknown
  try {
    const configText = localStorage.getItem(LEGACY_CONFIG_KEY)
    if (!configText) return null
    rawConfig = JSON.parse(configText)
  } catch {
    return null
  }

  if (!validateConfig(rawConfig).ok) return null
  const config = rawConfig as { input: PlanBundle['revisions'][number]['input']; inflationPct: number }
  const createdAt = new Date().toISOString()
  const bundle = createPlanBundle(config.input, config.inflationPct, createdAt)
  bundle.recommendations = readLegacyRecommendations(bundle.revisions[0]!.id, createdAt)

  if (!savePlanBundle(bundle)) return null

  // A legacy entry records only a month, never a transaction date. We migrate
  // its recommendation snapshot but intentionally do not invent dated events
  // for actual BTC/fiat amounts. The old keys disappear only after the bundle
  // write above has succeeded, making this a one-time best-effort migration.
  try {
    localStorage.removeItem(LEGACY_CONFIG_KEY)
    localStorage.removeItem(LEGACY_REVIEW_KEY)
  } catch {
    // The complete bundle is already durable; retained legacy keys are harmless.
  }
  return bundle
}

function readLegacyRecommendations(revisionId: string, capturedAt: string): RecommendationSnapshot[] {
  let raw: unknown
  try {
    const text = localStorage.getItem(LEGACY_REVIEW_KEY)
    if (!text) return []
    raw = JSON.parse(text)
  } catch {
    return []
  }

  if (!isLegacyReviewLog(raw)) return []
  const months = new Set<string>()
  const recommendations: RecommendationSnapshot[] = []
  for (const entry of raw.entries) {
    if (!isMigratableReviewEntry(entry)) continue
    const month = `${entry.year}-${String(entry.month).padStart(2, '0')}`
    if (months.has(month)) continue
    months.add(month)
    recommendations.push({
      month,
      capturedAt,
      revisionId,
      recommendedBtc: entry.recommendedBtc,
      recommendedFiatAtSpot: entry.recommendedFiat,
      spotPrice: entry.btcPrice,
      bmriIndex: null,
      cycleMultiplier: entry.cycleMultiplier,
      cycleRegime: entry.cycleRegime,
      reason: 'Migrated from legacy monthly review log.',
    })
  }
  return recommendations
}

function isLegacyReviewLog(value: unknown): value is ReviewLog {
  return typeof value === 'object' && value !== null && Array.isArray((value as Record<string, unknown>).entries)
}

function isMigratableReviewEntry(entry: unknown): entry is ReviewEntry {
  if (typeof entry !== 'object' || entry === null) return false
  const value = entry as Record<string, unknown>
  return Number.isInteger(value.year)
    && (value.year as number) >= 1000
    && Number.isInteger(value.month)
    && (value.month as number) >= 1
    && (value.month as number) <= 12
    && finiteNonNegative(value.recommendedBtc)
    && finiteNonNegative(value.recommendedFiat)
    && typeof value.btcPrice === 'number'
    && Number.isFinite(value.btcPrice)
    && value.btcPrice > 0
    && finiteNonNegative(value.cycleMultiplier)
    && isCycleRegime(value.cycleRegime)
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function isCycleRegime(value: unknown): value is CycleRegime {
  return value === 'peak' || value === 'overbought' || value === 'warm' || value === 'neutral'
    || value === 'value' || value === 'deep_value' || value === 'bear_bottom'
}
