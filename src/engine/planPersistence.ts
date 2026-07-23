import {
  createPlanBundle,
  validatePlanBundle,
  type PlanBundle,
  type RecommendationSnapshot,
} from './planBundle.js'
import { validateConfig } from './config.js'
import type { CycleRegime, ReviewEntry, ReviewLog } from './types.js'

const PLAN_BUNDLE_KEY = 'bitcoin-drawdown:plan-bundle'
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
