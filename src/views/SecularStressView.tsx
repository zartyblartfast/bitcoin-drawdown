import { detectTailCollapse, type SecularStressCase, type SecularStressResult } from '../engine'
import { btc, fmt$ } from '../ui'

const MATERIAL_FIAT_RATIO = 0.2
const STABLE_BTC_EPSILON = 0.00000001

interface StressMeasures {
  startingMonthly: number
  lowestRolling12: number | null
  finalYearMonthly: number
  finalBtc: number
  status: string
  tailCollapse: boolean
}

function mean(rows: readonly { actualFiat: number }[]): number {
  return rows.length === 0 ? 0 : rows.reduce((sum, row) => sum + row.actualFiat, 0) / rows.length
}

export function secularStressMeasures(caseResult: SecularStressCase, planningAge: number): StressMeasures {
  const rows = caseResult.plan.stitched.rows
  const rolling = rows.length < 12 ? null : Array.from({ length: rows.length - 11 }, (_, end) =>
    mean(rows.slice(end, end + 12)),
  )
  const depletionAge = caseResult.plan.stitched.summary.depletionAgeFraction
  const finalBtc = caseResult.plan.stitched.summary.finalBtcBalance
  const status = depletionAge === null
    ? finalBtc > STABLE_BTC_EPSILON ? 'intact' : 'on-target amortization'
    : depletionAge >= planningAge - 1 ? 'on-target amortization' : 'exhausted materially early'
  return {
    startingMonthly: mean(rows.slice(0, 12)),
    lowestRolling12: rolling === null ? null : Math.min(...rolling),
    finalYearMonthly: mean(rows.slice(-12)),
    finalBtc,
    status,
    tailCollapse: detectTailCollapse(rows.map(row => row.actualFiat), rows.length) !== null,
  }
}

/** Returns the conclusion only when fiat outcomes diverge materially while the BTC end state remains stable. */
export function secularStressConclusion(stress: SecularStressResult, planningAge: number): string | null {
  const median = secularStressMeasures(stress.cases.medianTrend, planningAge)
  const flat = secularStressMeasures(stress.cases.flatSecularTrend, planningAge)
  const fiatDifference = median.finalYearMonthly - flat.finalYearMonthly
  const fiatMaterial = flat.finalYearMonthly > 0
    ? fiatDifference / flat.finalYearMonthly >= MATERIAL_FIAT_RATIO
    : median.finalYearMonthly > 0
  const btcStable = Math.abs(median.finalBtc - flat.finalBtc) <= STABLE_BTC_EPSILON
  return fiatMaterial && btcStable
    ? 'Later dollar income is highly dependent on the secular price assumption; the BTC withdrawal rule itself is less sensitive because ARVA is coin-denominated.'
    : null
}

export function SecularStressView({ stress, planningAge }: { stress: SecularStressResult; planningAge: number }) {
  const cases = [stress.cases.medianTrend, stress.cases.halfTrendGrowth, stress.cases.flatSecularTrend]
  const conclusion = secularStressConclusion(stress, planningAge)
  return <section className="rounded-xl border border-border-strong bg-card p-5 sm:p-6 overflow-x-auto">
    <h2 className="text-h2 text-slate-100">Secular price-assumption stress</h2>
    <p className="text-small text-muted mt-1">These three projection scenarios keep the same starting spot, stitched residual blocks and BMRI sequence. Only the fitted monthly log-trend growth scale changes; they are sensitivity assumptions, not forecasts or probabilities.</p>
    {conclusion && <p className="text-body text-slate-200 mt-3">{conclusion}</p>}
    <table className="w-full min-w-[900px] mt-4 text-small tabular-nums">
      <thead className="text-left text-muted border-b border-border"><tr>
        <th className="py-2 pr-3">Measure</th>
        {cases.map(caseResult => <th key={caseResult.id} className="py-2 pr-3 align-top"><span className="block text-slate-100 font-medium">{caseResult.label}</span><span className="block mt-1 font-normal">Sensitivity assumption</span></th>)}
      </tr></thead>
      <tbody>
        <StressRow label="Starting monthly amount" cases={cases} planningAge={planningAge} format={value => fmt$(value.startingMonthly)} />
        <StressRow label="Lowest rolling-12 amount" cases={cases} planningAge={planningAge} format={value => value.lowestRolling12 === null ? '— (fewer than 12 months)' : fmt$(value.lowestRolling12)} />
        <StressRow label="Final-year monthly amount" cases={cases} planningAge={planningAge} format={value => fmt$(value.finalYearMonthly)} />
        <StressRow label="Final BTC / status" cases={cases} planningAge={planningAge} format={value => `${btc(value.finalBtc)} · ${value.status}`} />
        <StressRow label="Tail-collapse warning" cases={cases} planningAge={planningAge} format={value => value.tailCollapse ? 'Warning: late income collapse detected' : 'No tail collapse detected'} />
        <tr className="border-b border-border"><th className="py-2 pr-3 text-left font-medium text-slate-200">Explicit assumption label</th>{cases.map(caseResult => <td key={caseResult.id} className="py-2 pr-3">{caseResult.label}; sensitivity assumption</td>)}</tr>
      </tbody>
    </table>
  </section>
}

function StressRow({ label, cases, planningAge, format }: { label: string; cases: SecularStressCase[]; planningAge: number; format: (value: StressMeasures) => string }) {
  return <tr className="border-b border-border"><th className="py-2 pr-3 text-left font-medium text-slate-200">{label}</th>{cases.map(caseResult => <td key={caseResult.id} className="py-2 pr-3">{format(secularStressMeasures(caseResult, planningAge))}</td>)}</tr>
}
