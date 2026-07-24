import { summarizeBmriStability, type BmriSensitivityId, type BmriSensitivityResult } from '../engine'
import { btc, fmt$ } from '../ui'

const IDS: BmriSensitivityId[] = ['neutral', 'mild', 'current', 'one_month_lag', 'bmri_minus_5', 'bmri_plus_5']
const LABELS: Record<BmriSensitivityId, string> = { neutral: 'Neutral 1.0×', mild: 'Mild BMRI', current: 'Current BMRI', one_month_lag: 'One-month lag', bmri_minus_5: 'BMRI −5', bmri_plus_5: 'BMRI +5' }

export function BmriSensitivityView({ results }: { results: BmriSensitivityResult[] }) {
  if (results.length === 0) return null
  const status = combinedStatus(results)
  const includesModelledTail = results.some(result => Object.values(result.runs).some(run => run.metrics.full.includesModelledTail))
  const average = (value: (result: BmriSensitivityResult) => number) => results.reduce((sum, result) => sum + value(result), 0) / results.length
  const averageDefined = (value: (result: BmriSensitivityResult) => number | null) => {
    const values = results.flatMap(result => {
      const measured = value(result)
      return measured === null ? [] : [measured]
    })
    return values.length === 0 ? null : values.reduce((sum, measured) => sum + measured, 0) / values.length
  }
  return <details className="rounded-xl border border-border bg-card p-5 sm:p-6">
    <summary className="cursor-pointer text-h2 text-slate-100">BMRI calibration sensitivity</summary>
    <p className="text-small text-muted mt-3">{conclusion(status)} This deterministic check changes BMRI strength, timing, or reading by a small fixed amount while keeping the same retained paths. It does not validate BMRI.</p>
    {includesModelledTail && <p className="text-small text-accent-soft mt-2">Full-horizon sensitivity figures include a modelled tail after each window&apos;s observed boundary.</p>}
    <div className="overflow-x-auto mt-4">
      <table className="w-full min-w-[980px] text-small tabular-nums">
        <thead className="text-left text-muted border-b border-border"><tr><th className="py-2 pr-3">Measure</th>{IDS.map(id => <th key={id} className="py-2 pr-3">{LABELS[id]}</th>)}</tr></thead>
        <tbody>
          <tr className="border-b border-border"><th className="py-2 pr-3 text-left font-medium text-slate-200">Lowest rolling 12-month income @ current price</th>{IDS.map(id => {
            const value = averageDefined(result => result.runs[id].metrics.full.lowestRolling12MonthAverageFiat)
            return <td key={id} className="py-2 pr-3">{value === null ? '— (fewer than 12 months)' : fmt$(value)}</td>
          })}</tr>
          <tr className="border-b border-border"><th className="py-2 pr-3 text-left font-medium text-slate-200">Final BTC</th>{IDS.map(id => <td key={id} className="py-2 pr-3">{btc(average(result => result.runs[id].metrics.full.finalBtcBalance))}</td>)}</tr>
        </tbody>
      </table>
    </div>
    <p className="text-small text-muted mt-3">Thresholds: 5% change in lowest rolling 12-month income or 0.00010000 BTC final balance. They flag sensitivity for inspection; they are not a robustness score.</p>
  </details>
}

function combinedStatus(results: BmriSensitivityResult[]): 'stable' | 'sensitive' | 'mixed' {
  const statuses = results.map(summarizeBmriStability).map(summary => summary.status)
  return statuses.includes('mixed') ? 'mixed' : statuses.includes('sensitive') ? 'sensitive' : 'stable'
}

function conclusion(status: 'stable' | 'sensitive' | 'mixed'): string {
  if (status === 'stable') return 'The result was stable to modest BMRI changes in these tested windows.'
  if (status === 'mixed') return 'The result showed mixed income and BTC-retention movements under modest BMRI changes in these tested windows.'
  return 'The result was sensitive to modest BMRI changes in these tested windows.'
}
