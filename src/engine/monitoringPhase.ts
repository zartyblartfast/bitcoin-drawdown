import type { PlanBundle } from './planBundle.js'
import { monthsBetweenYm, parseYearMonth } from './timeline.js'

export type MonitoringPhase =
  | { kind: 'not_monitoring' }
  | { kind: 'monitoring_before_drawdown'; monthsUntilDrawdown: number }
  | { kind: 'drawdown'; monthsSincePlannedStart: number }

/**
 * Classify a deliberate monitoring plan without consulting browser time or a
 * projection row. The caller supplies the calendar month for deterministic UI
 * and test behaviour.
 */
export function getMonitoringPhase(bundle: PlanBundle, month: string): MonitoringPhase {
  if (bundle.metadata.monitoring === null) return { kind: 'not_monitoring' }

  const current = parseYearMonth(month)
  const initiation = parseYearMonth(bundle.revisions.at(-1)!.input.initiationDate)
  const difference = monthsBetweenYm(current.year, current.month, initiation.year, initiation.month)
  return difference > 0
    ? { kind: 'monitoring_before_drawdown', monthsUntilDrawdown: difference }
    : { kind: 'drawdown', monthsSincePlannedStart: Math.abs(difference) }
}
