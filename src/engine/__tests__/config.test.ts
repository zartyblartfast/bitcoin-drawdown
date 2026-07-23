import { describe, it, expect, beforeEach } from 'vitest'
import {
  validateConfig, validateDrawdownInput, loadConfig, saveConfig, clearConfig,
  exportConfigJson, importConfigJson,
  DEFAULT_PERSISTED_CONFIG, CURRENT_CONFIG_VERSION, type PersistedConfig,
} from '../config.js'

// localStorage is not available in the node test environment — minimal stub.
const store = new Map<string, string>()
const localStorageStub = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => store.clear(),
}
;(globalThis as Record<string, unknown>).localStorage = localStorageStub

function validConfig(): PersistedConfig {
  return JSON.parse(JSON.stringify(DEFAULT_PERSISTED_CONFIG)) as PersistedConfig
}

beforeEach(() => store.clear())

describe('validateConfig', () => {
  it('accepts the default config', () => {
    expect(validateConfig(validConfig()).ok).toBe(true)
  })

  it('validates a drawdown input independently for reuse by other persisted records', () => {
    expect(validateDrawdownInput(validConfig().input)).toEqual([])
    expect(validateDrawdownInput({ ...validConfig().input, btcBalance: -1 })).toEqual([
      'input.btcBalance must be a number 0–21,000,000',
    ])
  })

  it('rejects non-objects', () => {
    expect(validateConfig(null).ok).toBe(false)
    expect(validateConfig('string').ok).toBe(false)
    expect(validateConfig(42).ok).toBe(false)
  })

  it('rejects a newer version with a clear message', () => {
    const c = { ...validConfig(), version: CURRENT_CONFIG_VERSION + 1 }
    const v = validateConfig(c)
    expect(v.ok).toBe(false)
    expect(v.errors[0]).toMatch(/newer than this app understands/)
  })

  it('rejects a missing version', () => {
    const c = validConfig() as unknown as Record<string, unknown>
    delete c.version
    expect(validateConfig(c).ok).toBe(false)
  })

  it('rejects malformed YYYY-MM dates', () => {
    for (const bad of ['2026-13', '2026-00', '26-06', '2026-6', '2026/06', '']) {
      const c = validConfig()
      c.input.preInitiationDate = bad
      const v = validateConfig(c)
      expect(v.ok).toBe(false)
      expect(v.errors.some(e => e.includes('preInitiationDate'))).toBe(true)
    }
  })

  it('rejects out-of-range numerics', () => {
    const cases: Array<[keyof PersistedConfig['input'], number]> = [
      ['ageAtPreInitiation', 5],
      ['ageAtPreInitiation', 150],
      ['planningAge', 10],
      ['planningAge', 200],
      ['btcBalance', -1],
      ['retentionPct', 101],
      ['planningDiscountPct', -0.5],
    ]
    for (const [key, value] of cases) {
      const c = validConfig()
      ;(c.input as unknown as Record<string, unknown>)[key] = value
      expect(validateConfig(c).ok).toBe(false)
    }
  })

  it('rejects NaN and non-finite numbers', () => {
    const c = validConfig()
    c.input.btcBalance = Number.NaN
    expect(validateConfig(c).ok).toBe(false)
    c.input.btcBalance = Number.POSITIVE_INFINITY
    expect(validateConfig(c).ok).toBe(false)
  })

  it('rejects missing input object', () => {
    const c = validConfig() as unknown as Record<string, unknown>
    delete c.input
    const v = validateConfig(c)
    expect(v.ok).toBe(false)
    expect(v.errors.some(e => e.includes('"input"'))).toBe(true)
  })
})

describe('localStorage save/load', () => {
  it('returns null when nothing stored', () => {
    expect(loadConfig()).toBeNull()
  })

  it('round-trips a saved config', () => {
    const c = validConfig()
    c.input.btcBalance = 1.23456789
    c.inflationPct = 3
    expect(saveConfig(c)).toBe(true)
    expect(loadConfig()).toEqual(c)
  })

  it('returns null on corrupt JSON in storage', () => {
    store.set('bitcoin-drawdown:scenario-config', '{not json')
    expect(loadConfig()).toBeNull()
  })

  it('returns null on invalid-but-parseable config in storage', () => {
    const c = validConfig()
    c.input.retentionPct = 999
    store.set('bitcoin-drawdown:scenario-config', JSON.stringify(c))
    expect(loadConfig()).toBeNull()
  })

  it('clear removes the entry', () => {
    saveConfig(validConfig())
    expect(clearConfig()).toBe(true)
    expect(loadConfig()).toBeNull()
  })
})

describe('export/import JSON', () => {
  it('export → import round-trips', () => {
    const c = validConfig()
    c.input.initiationDate = '2028-01'
    c.input.planningDiscountPct = 7.5
    const text = exportConfigJson(c)
    const r = importConfigJson(text)
    expect(r.errors).toEqual([])
    expect(r.config).toEqual(c)
  })

  it('import rejects non-JSON text', () => {
    const r = importConfigJson('hello, not json')
    expect(r.config).toBeNull()
    expect(r.errors[0]).toMatch(/not valid JSON/)
  })

  it('import rejects JSON that fails validation with all errors listed', () => {
    const c = validConfig() as unknown as Record<string, unknown>
    ;(c.input as Record<string, unknown>).planningAge = -5
    ;(c.input as Record<string, unknown>).initiationDate = 'garbage'
    const r = importConfigJson(JSON.stringify(c))
    expect(r.config).toBeNull()
    expect(r.errors.length).toBeGreaterThanOrEqual(2)
  })
})
