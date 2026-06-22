/**
 * Pure risk-band classifiers.
 *
 * These are deterministic mappings (no I/O, no network) used to interpret an
 * MVRV-Z score into a risk band/score. The actual MVRV-Z values come from the
 * bitcoin-card API (see apiClient.getBitcoinRisk); these helpers only classify.
 */

import type { BitcoinRiskBand } from './types.js'

/** Map MVRV-Z score to a 0-100 risk score. */
export function riskScoreFromMvrvZScore(z: number): number {
  const m = Math.max(0, Math.min(1, (z + 1.5) / 4.5))
  return Math.round(m * 100)
}

/** Map MVRV-Z score to a risk band. */
export function riskBandFromMvrvZScore(z: number): BitcoinRiskBand {
  if (z >= 3.5) return 'extreme'
  if (z >= 2.0) return 'high'
  if (z >= 1.0) return 'elevated'
  if (z >= 0.0) return 'neutral'
  if (z >= -1.0) return 'value'
  return 'deep_value'
}
