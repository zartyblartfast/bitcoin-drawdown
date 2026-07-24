/**
 * Cycle signal mapper — BMRI liteIndex + risk band → withdrawal multiplier.
 *
 * Pure function. Tunable via CycleConfig. The only file you edit to change the BMRI curve.
 */

import type { BitcoinRiskBand, MeanReversionHistoryPoint } from '../services/bitcoin-card/types.js'
import { riskBandFromMvrvZScore } from '../services/bitcoin-card/riskBands.js'
import type { CycleConfig, CycleRegime, CycleSignal } from './types.js'
import { DEFAULT_CYCLE_CONFIG } from './types.js'

/** Linearly interpolate a value from a sparse key→value map. */
function lerpMap(value: number, map: Record<number, number>): number {
  const keys = Object.keys(map).map(Number).sort((a, b) => a - b)
  if (keys.length === 0) return 1.0
  if (value <= keys[0]!) return map[keys[0]!]!
  if (value >= keys[keys.length - 1]!) return map[keys[keys.length - 1]!]!
  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i]!
    const k1 = keys[i + 1]!
    if (value >= k0 && value <= k1) {
      const t = (value - k0) / (k1 - k0)
      return map[k0]! + t * (map[k1]! - map[k0]!)
    }
  }
  return 1.0
}

/** Map BMRI liteIndex (0-100) to a cycle regime name. */
export function regimeFromBmri(bmri: number): CycleRegime {
  if (bmri >= 90) return 'peak'
  if (bmri >= 75) return 'overbought'
  if (bmri >= 55) return 'warm'
  if (bmri >= 35) return 'neutral'
  if (bmri >= 15) return 'value'
  if (bmri >= 5) return 'deep_value'
  return 'bear_bottom'
}

/** Map risk band to cycle regime. */
export function regimeFromRiskBand(band: BitcoinRiskBand): CycleRegime {
  switch (band) {
    case 'extreme': return 'peak'
    case 'high': return 'overbought'
    case 'elevated': return 'warm'
    case 'neutral': return 'neutral'
    case 'value': return 'value'
    case 'deep_value': return 'deep_value'
  }
}

/**
 * Compute the cycle signal for a given BMRI liteIndex and risk band.
 * Returns the withdrawal multiplier and a human-readable source string.
 */
export function computeCycleSignal(
  bmriIndex: number,
  riskBand: BitcoinRiskBand,
  config: CycleConfig = DEFAULT_CYCLE_CONFIG,
): CycleSignal {
  // 1. Interpolate from BMRI map
  let multiplier = lerpMap(bmriIndex, config.bmriMultiplierMap)

  // 2. Risk band override (if configured) takes precedence
  if (config.riskBandOverrides && riskBand in config.riskBandOverrides) {
    multiplier = config.riskBandOverrides[riskBand] ?? multiplier
  }

  // 3. Clamp to absolute bounds
  multiplier = Math.max(config.minMultiplier, Math.min(config.maxMultiplier, multiplier))

  const regime = riskBand ? regimeFromRiskBand(riskBand) : regimeFromBmri(bmriIndex)

  return {
    regime,
    multiplier,
    bmriIndex,
    source: `BMRI lite=${Math.round(bmriIndex)}, risk=${riskBand} → ${multiplier.toFixed(2)}x`,
  }
}

/**
 * Build a cycle signal lookup table from BMRI history.
 * Maps each historical date → CycleSignal. For backtests: the simulator looks up
 * the signal for a given year-month from this table.
 */
export function buildCycleSignalsFromHistory(
  history: MeanReversionHistoryPoint[],
  config: CycleConfig = DEFAULT_CYCLE_CONFIG,
): Map<string, CycleSignal> {
  const map = new Map<string, CycleSignal>()
  for (const point of history) {
    const dateKey = point.date // "YYYY-MM-DD"
    const riskBand = riskBandFromMvrvZScore(0) // fallback — risk band needs MVRV-Z, not in BMRI history
    // BMRI history has liteIndex but not risk band. Use liteIndex for both.
    const signal = computeCycleSignal(point.liteIndex, riskBand, config)
    // Override regime from BMRI since we don't have risk band in this series
    signal.regime = regimeFromBmri(point.liteIndex)
    map.set(dateKey, signal)
  }
  return map
}

/**
 * Find the cycle signal for a given year-month. Uses the closest available date
 * in the lookup map (carry-forward from the most recent date ≤ target).
 */
export function getSignalForMonth(
  year: number,
  month: number,
  signalMap: Map<string, CycleSignal>,
  fallback: CycleSignal,
): CycleSignal {
  // Search backward from target date to find the most recent signal.
  const target = `${year}-${String(month).padStart(2, '0')}`
  // Try the first day of the month.
  const key1 = `${target}-01`
  if (signalMap.has(key1)) return signalMap.get(key1)!

  // If not found, find the most recent date ≤ key1.
  let best: string | null = null
  for (const k of signalMap.keys()) {
    if (k <= key1 && (best === null || k > best)) best = k
  }
  return best ? signalMap.get(best)! : fallback
}
