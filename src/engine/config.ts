/**
 * Scenario config persistence — save/load the user's drawdown scenario.
 *
 * Two surfaces:
 *   1. localStorage (same-browser, automatic, pattern follows review.ts)
 *   2. JSON file export/import (cross-device — VPS and laptop have separate
 *      localStorage, so the file is the portable form)
 *
 * Versioned from day one: `CURRENT_CONFIG_VERSION`. Unknown/newer versions
 * are rejected on load with a clear error rather than silently misparsed;
 * older known versions go through `migrateConfig`.
 *
 * No server, no PII. The exported JSON is plain text the user can inspect.
 */

import type { DrawdownInput } from './types.js'

const KEY = 'bitcoin-drawdown:scenario-config'

/** Bump when PersistedConfig shape changes; add a migrate branch per step. */
export const CURRENT_CONFIG_VERSION = 1

/** The persisted scenario: engine input + display-only settings. */
export interface PersistedConfig {
  version: number
  input: DrawdownInput
  /** Assumed fiat inflation %/yr (display-only chart deflator, not engine math). */
  inflationPct: number
}

export interface ConfigValidation {
  ok: boolean
  errors: string[]
}

// ── Defaults ──

export const DEFAULT_PERSISTED_CONFIG: PersistedConfig = {
  version: CURRENT_CONFIG_VERSION,
  input: {
    preInitiationDate: '2026-06',
    ageAtPreInitiation: 65,
    initiationDate: '2026-06',
    planningAge: 92,
    btcBalance: 4.2,
    retentionPct: 0,
    planningDiscountPct: 5,
  },
  inflationPct: 5,
}

// ── Validation ──

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Validate a DrawdownInput-shaped value for every persistence surface. */
export function validateDrawdownInput(input: unknown): string[] {
  const errors: string[] = []
  if (typeof input !== 'object' || input === null) return ['Missing "input" object']
  const value = input as Record<string, unknown>
  if (typeof value.preInitiationDate !== 'string' || !YEAR_MONTH_RE.test(value.preInitiationDate)) {
    errors.push('input.preInitiationDate must be "YYYY-MM"')
  }
  if (!isFiniteNumber(value.ageAtPreInitiation) || value.ageAtPreInitiation < 18 || value.ageAtPreInitiation > 110) {
    errors.push('input.ageAtPreInitiation must be a number 18–110')
  }
  if (typeof value.initiationDate !== 'string' || !YEAR_MONTH_RE.test(value.initiationDate)) {
    errors.push('input.initiationDate must be "YYYY-MM"')
  }
  if (!isFiniteNumber(value.planningAge) || value.planningAge < 40 || value.planningAge > 120) {
    errors.push('input.planningAge must be a number 40–120')
  }
  if (!isFiniteNumber(value.btcBalance) || value.btcBalance < 0 || value.btcBalance > 21_000_000) {
    errors.push('input.btcBalance must be a number 0–21,000,000')
  }
  if (!isFiniteNumber(value.retentionPct) || value.retentionPct < 0 || value.retentionPct > 100) {
    errors.push('input.retentionPct must be a number 0–100')
  }
  if (!isFiniteNumber(value.planningDiscountPct) || value.planningDiscountPct < 0 || value.planningDiscountPct > 50) {
    errors.push('input.planningDiscountPct must be a number 0–50')
  }
  return errors
}

/**
 * Structural + range validation. Returns a list of human-readable problems;
 * empty list means the config is safe to apply. This is deliberately strict —
 * a corrupt or hand-edited file should fail loudly rather than feed NaN into
 * the engine and produce a silently wrong projection.
 */
export function validateConfig(raw: unknown): ConfigValidation {
  const errors: string[] = []
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, errors: ['Config is not an object'] }
  }
  const c = raw as Record<string, unknown>

  if (c.version !== CURRENT_CONFIG_VERSION) {
    errors.push(
      typeof c.version === 'number' && c.version > CURRENT_CONFIG_VERSION
        ? `Config version ${c.version} is newer than this app understands (${CURRENT_CONFIG_VERSION}) — export from a newer app, or update this one`
        : `Unsupported config version ${String(c.version)} (expected ${CURRENT_CONFIG_VERSION})`,
    )
  }

  const input = c.input as Record<string, unknown> | undefined
  if (typeof input !== 'object' || input === null) {
    errors.push('Missing "input" object')
  } else {
    errors.push(...validateDrawdownInput(input))
  }

  if (!isFiniteNumber(c.inflationPct) || c.inflationPct < 0 || c.inflationPct > 30) {
    errors.push('inflationPct must be a number 0–30')
  }

  return { ok: errors.length === 0, errors }
}

// ── localStorage ──

/**
 * Load the persisted config, or null if none/corrupt. Corrupt entries are
 * left in place (the user may want to inspect them) but not applied.
 */
export function loadConfig(): PersistedConfig | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    const v = validateConfig(parsed)
    if (!v.ok) return null
    return parsed as PersistedConfig
  } catch {
    return null
  }
}

/** Save the config to localStorage. Returns false on quota/serialization failure. */
export function saveConfig(config: PersistedConfig): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(config))
    return true
  } catch {
    return false
  }
}

/** Remove the persisted config (reset to defaults). */
export function clearConfig(): boolean {
  try {
    localStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}

// ── JSON file export/import ──

/** Serialize for file export. Pretty-printed — the file is user-inspectable. */
export function exportConfigJson(config: PersistedConfig): string {
  return JSON.stringify(config, null, 2) + '\n'
}

export interface ImportResult {
  config: PersistedConfig | null
  errors: string[]
}

/**
 * Parse an imported JSON file's text. Never throws — all failure modes return
 * a human-readable error list so the UI can show them inline.
 */
export function importConfigJson(text: string): ImportResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { config: null, errors: ['File is not valid JSON'] }
  }
  const v = validateConfig(parsed)
  if (!v.ok) return { config: null, errors: v.errors }
  return { config: parsed as PersistedConfig, errors: [] }
}
