import { computeCycleSignal, regimeFromBmri } from './cycleSignal.js'
import { computePolicyMetrics, type PolicyMetrics } from './policyMetrics.js'
import { runDrawdown } from './simulator.js'
import type { BacktestWindowResult, CycleConfig, CycleSignal, DrawdownInput, ProjectionResult } from './types.js'

export type BmriSensitivityId = 'neutral' | 'mild' | 'current' | 'one_month_lag' | 'bmri_minus_5' | 'bmri_plus_5'

export interface BmriSensitivityPath {
  id: string
  label: string
  monthlyPrices: number[]
  signals: CycleSignal[]
  observedMonths: number
  warnings: string[]
}

export interface BmriSensitivityOptions {
  currentPrice: number
  config?: CycleConfig | undefined
}

export interface BmriSensitivityRun {
  id: BmriSensitivityId
  label: string
  result: ProjectionResult
  metrics: PolicyMetrics
}

export interface BmriSensitivityResult {
  source: Pick<BmriSensitivityPath, 'id' | 'label' | 'observedMonths'>
  runs: Record<BmriSensitivityId, BmriSensitivityRun>
}

/** Five percent makes the label responsive to a meaningful difficult-month income shift without mistaking normal rounding for a calibration finding. */
export const STABILITY_FIAT_RELATIVE_TOLERANCE = 0.05
/** Ten thousand sats is the smallest material final-BTC difference shown by this compact evidence view. */
export const STABILITY_FINAL_BTC_ABSOLUTE_TOLERANCE = 0.0001

export interface BmriStabilitySummary {
  status: 'stable' | 'sensitive' | 'mixed'
  incomeTolerance: number
  finalBtcTolerance: number
  changedCases: BmriSensitivityId[]
}

export function summarizeBmriStability(result: Pick<BmriSensitivityResult, 'runs'>): BmriStabilitySummary {
  const current = result.runs.current.metrics.full
  const incomeBaseline = current.lowestRolling12MonthAverageFiat
  const changedCases: BmriSensitivityId[] = []
  let mixed = false
  for (const id of SENSITIVITY_IDS) {
    if (id === 'current' || id === 'neutral') continue
    const candidate = result.runs[id].metrics.full
    const incomeDelta = incomeBaseline === null || incomeBaseline === 0 || candidate.lowestRolling12MonthAverageFiat === null
      ? 0
      : (candidate.lowestRolling12MonthAverageFiat - incomeBaseline) / Math.abs(incomeBaseline)
    const btcDelta = candidate.finalBtcBalance - current.finalBtcBalance
    const incomeMaterial = Math.abs(incomeDelta) > STABILITY_FIAT_RELATIVE_TOLERANCE
    const btcMaterial = Math.abs(btcDelta) > STABILITY_FINAL_BTC_ABSOLUTE_TOLERANCE
    if (incomeMaterial || btcMaterial) changedCases.push(id)
    if (incomeMaterial && btcMaterial && Math.sign(incomeDelta) !== Math.sign(btcDelta)) mixed = true
  }
  return {
    status: mixed ? 'mixed' : changedCases.length > 0 ? 'sensitive' : 'stable',
    incomeTolerance: STABILITY_FIAT_RELATIVE_TOLERANCE,
    finalBtcTolerance: STABILITY_FINAL_BTC_ABSOLUTE_TOLERANCE,
    changedCases,
  }
}

const LABELS: Record<BmriSensitivityId, string> = {
  neutral: 'Neutral 1.0×',
  mild: 'Mild BMRI',
  current: 'Current BMRI',
  one_month_lag: 'One-month lag',
  bmri_minus_5: 'BMRI −5',
  bmri_plus_5: 'BMRI +5',
}

const SENSITIVITY_IDS: BmriSensitivityId[] = ['neutral', 'mild', 'current', 'one_month_lag', 'bmri_minus_5', 'bmri_plus_5']

export function runBmriSensitivity(input: DrawdownInput, path: BmriSensitivityPath, options: BmriSensitivityOptions): BmriSensitivityResult {
  const metricOptions = { observedMonths: path.observedMonths, planningAge: input.planningAge, currentPrice: options.currentPrice }
  const runs = Object.fromEntries(SENSITIVITY_IDS.map(id => {
    const signals = transformBmriSignals(path.signals, id, options.config)
    let offset = 0
    const fallback = signals.at(-1) ?? { regime: 'neutral' as const, multiplier: 1, source: 'No BMRI sensitivity signal rows supplied.' }
    const result = runDrawdown(input, path.monthlyPrices, () => signals[offset++] ?? fallback)
    const run: BmriSensitivityRun = { id, label: LABELS[id], result, metrics: computePolicyMetrics(result.rows, metricOptions) }
    return [id, run]
  })) as Record<BmriSensitivityId, BmriSensitivityRun>
  return { source: { id: path.id, label: path.label, observedMonths: Math.min(path.observedMonths, path.monthlyPrices.length) }, runs }
}

/** Runs calibration variants from the exact retained simulator inputs of one historical window. */
export function runBmriSensitivityForBacktestWindow(
  input: DrawdownInput,
  window: BacktestWindowResult,
  currentPrice: number,
  config?: CycleConfig,
): BmriSensitivityResult {
  if (!window.policyPath) throw new Error(`Backtest window ${window.startLabel} has no retained policy path.`)
  return runBmriSensitivity(input, {
    id: window.startLabel,
    label: window.startLabel,
    monthlyPrices: window.policyPath.monthlyPrices,
    signals: window.policyPath.signals,
    observedMonths: window.observedMonths,
    warnings: window.result.warnings,
  }, { currentPrice, config })
}

/**
 * Deterministically transform the existing production signal sequence. Price rows,
 * dates and ARVA/deferred-pool engine behaviour are deliberately untouched.
 */
export function transformBmriSignals(
  signals: readonly CycleSignal[],
  sensitivity: BmriSensitivityId,
  config?: CycleConfig,
): CycleSignal[] {
  switch (sensitivity) {
    case 'neutral':
      return signals.map(signal => ({ ...signal, regime: 'neutral', multiplier: 1, source: `Neutral sensitivity (${signal.source})` }))
    case 'mild':
      return signals.map(signal => ({ ...signal, multiplier: 1 + 0.5 * (signal.multiplier - 1), source: `Mild sensitivity (${signal.source})` }))
    case 'current':
      return signals.map(signal => ({ ...signal }))
    case 'one_month_lag':
      return signals.map((_signal, index) => index === 0
        ? { regime: 'neutral', multiplier: 1, source: 'One-month lag: neutral first month.' }
        : { ...signals[index - 1]!, source: `One-month lag (${signals[index - 1]!.source})` })
    case 'bmri_minus_5':
      return signals.map(signal => shiftedSignal(signal, -5, config))
    case 'bmri_plus_5':
      return signals.map(signal => shiftedSignal(signal, 5, config))
  }
}

function shiftedSignal(signal: CycleSignal, change: number, config?: CycleConfig): CycleSignal {
  if (signal.bmriIndex === undefined) throw new Error('BMRI ±5 sensitivity requires a retained BMRI index for every signal month.')
  const bmriIndex = Math.max(0, Math.min(100, signal.bmriIndex + change))
  const mapped = computeCycleSignal(bmriIndex, 'neutral', config)
  return {
    ...mapped,
    multiplier: Number(mapped.multiplier.toFixed(12)),
    regime: regimeFromBmri(bmriIndex),
    source: `BMRI ${change > 0 ? '+' : ''}${change} sensitivity (${signal.source})`,
  }
}
