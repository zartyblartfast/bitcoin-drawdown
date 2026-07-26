import type { PolicyComparisonResult } from '../engine'
import { btc, fmt$ } from '../ui'

const MATERIAL_FIAT = 1
const MATERIAL_BTC = 0.00000001

export function bmriConclusion(deltas: Pick<PolicyComparisonResult['deltas'], 'lowestRolling12MonthAverageFiat' | 'cumulativeBtcWithdrawn' | 'finalBtcBalance'>): string {
  const income = deltas.lowestRolling12MonthAverageFiat ?? 0
  const btcDelta = deltas.cumulativeBtcWithdrawn
  const balanceDelta = deltas.finalBtcBalance
  if (Math.abs(income) < MATERIAL_FIAT && Math.abs(btcDelta) < MATERIAL_BTC && Math.abs(balanceDelta) < MATERIAL_BTC) {
    return 'In this window the selected measures show negligible change between the timing choices.'
  }
  if (income < -MATERIAL_FIAT && balanceDelta < -MATERIAL_BTC) {
    return 'In this window BMRI timing produced an adverse outcome across the selected difficult-month and remaining-BTC measures.'
  }
  return 'In this window the selected measures show a trade-off between the timing choices.'
}

export function BmriComparison({ comparisons }: { comparisons: PolicyComparisonResult[] }) {
  const comparison = aggregateComparisons(comparisons)
  if (!comparison) return null
  const bmri = comparison.bmri.metrics.full
  const neutral = comparison.neutralArva.metrics.full
  const hasTail = bmri.includesModelledTail || neutral.includesModelledTail
  return <section className="rounded-xl border border-border-strong bg-card p-5 sm:p-6 overflow-x-auto">
    <h2 className="text-h2 text-slate-100">Compare timing choices</h2>
    <p className="text-small text-muted mt-1">BMRI-timed ARVA and Steady ARVA use the same market window and ARVA plan; only withdrawal timing changes.</p>
    <p className="text-body text-slate-200 mt-3">{bmriConclusion(comparison.deltas)}</p>
    {hasTail && <p className="text-small text-accent-soft mt-2">Observed-only and full-horizon results are separated below. Full-horizon figures include a modelled tail after the observed boundary.</p>}
    <ComparisonTable heading="Observed-only results" bmri={comparison.bmri.metrics.observed} neutral={comparison.neutralArva.metrics.observed} deltas={comparison.deltas.observed} />
    <details className="mt-5">
      <summary className="cursor-pointer text-body font-semibold text-slate-100">Show full-horizon results{hasTail ? ' (includes modelled tail)' : ''}</summary>
      <ComparisonTable heading="Full-horizon results" bmri={bmri} neutral={neutral} deltas={comparison.deltas} />
    </details>
  </section>
}

function aggregateComparisons(comparisons: PolicyComparisonResult[]): PolicyComparisonResult | null {
  const first = comparisons[0]
  if (!first) return null
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const meanDefined = (get: (comparison: PolicyComparisonResult) => number | null) => {
    const values = comparisons.flatMap(comparison => {
      const value = get(comparison)
      return value === null ? [] : [value]
    })
    return values.length > 0 ? mean(values) : null
  }
  const aggregateSlice = (policy: 'bmri' | 'neutralArva', slice: 'observed' | 'full') => {
    const reference = first[policy].metrics[slice]
    const statuses = new Set(comparisons.map(comparison => comparison[policy].metrics[slice].depletionStatus))
    return {
      ...reference,
      first12MonthAverageFiat: meanDefined(comparison => comparison[policy].metrics[slice].first12MonthAverageFiat),
      lowestRolling12MonthAverageFiat: meanDefined(comparison => comparison[policy].metrics[slice].lowestRolling12MonthAverageFiat),
      reducedMonths: mean(comparisons.map(comparison => comparison[policy].metrics[slice].reducedMonths)),
      fullyDeferredMonths: mean(comparisons.map(comparison => comparison[policy].metrics[slice].fullyDeferredMonths)),
      cumulativeBtcWithdrawn: mean(comparisons.map(comparison => comparison[policy].metrics[slice].cumulativeBtcWithdrawn)),
      finalBtcBalance: mean(comparisons.map(comparison => comparison[policy].metrics[slice].finalBtcBalance)),
      depletionStatus: statuses.size === 1 ? reference.depletionStatus : 'mixed_across_windows' as const,
      recoveredDeferredBtc: mean(comparisons.map(comparison => comparison[policy].metrics[slice].recoveredDeferredBtc)),
      incomeVariabilityCoefficient: meanDefined(comparison => comparison[policy].metrics[slice].incomeVariabilityCoefficient),
      includesModelledTail: slice === 'full' && comparisons.some(comparison => comparison[policy].metrics.full.includesModelledTail),
    }
  }
  const observed = (metric: keyof PolicyComparisonResult['deltas']['observed']) => meanDefined(comparison => comparison.deltas.observed[metric])
  const full = (metric: Exclude<keyof PolicyComparisonResult['deltas'], 'observed'>) => meanDefined(comparison => comparison.deltas[metric])
  return {
    ...first,
    bmri: { ...first.bmri, metrics: { ...first.bmri.metrics, observed: aggregateSlice('bmri', 'observed'), full: aggregateSlice('bmri', 'full') } },
    neutralArva: { ...first.neutralArva, metrics: { ...first.neutralArva.metrics, observed: aggregateSlice('neutralArva', 'observed'), full: aggregateSlice('neutralArva', 'full') } },
    deltas: {
      ...first.deltas,
      first12MonthAverageFiat: full('first12MonthAverageFiat'),
      lowestRolling12MonthAverageFiat: full('lowestRolling12MonthAverageFiat'),
      cumulativeBtcWithdrawn: mean(comparisons.map(comparison => comparison.deltas.cumulativeBtcWithdrawn)),
      finalBtcBalance: mean(comparisons.map(comparison => comparison.deltas.finalBtcBalance)),
      observed: {
        first12MonthAverageFiat: observed('first12MonthAverageFiat'),
        lowestRolling12MonthAverageFiat: observed('lowestRolling12MonthAverageFiat'),
        cumulativeBtcWithdrawn: mean(comparisons.map(comparison => comparison.deltas.observed.cumulativeBtcWithdrawn)),
        finalBtcBalance: mean(comparisons.map(comparison => comparison.deltas.observed.finalBtcBalance)),
      },
    },
  }
}

function ComparisonTable({
  heading,
  bmri,
  neutral,
  deltas,
}: {
  heading: string
  bmri: PolicyComparisonResult['bmri']['metrics']['full']
  neutral: PolicyComparisonResult['neutralArva']['metrics']['full']
  deltas: Omit<PolicyComparisonResult['deltas'], 'observed'>
}) {
  return <div className="mt-5">
    <h3 className="text-body font-semibold text-slate-100">{heading}</h3>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] mt-2 text-small tabular-nums">
      <thead className="text-left text-muted border-b border-border"><tr><th className="py-2 pr-3">Measure</th><th className="py-2 pr-3">BMRI-timed ARVA</th><th className="py-2 pr-3">Steady ARVA</th><th className="py-2">Difference</th></tr></thead>
      <tbody>
        <Metric label="Lowest rolling 12-month income" bmri={formatFiat(bmri.lowestRolling12MonthAverageFiat)} neutral={formatFiat(neutral.lowestRolling12MonthAverageFiat)} delta={fmtDelta(deltas.lowestRolling12MonthAverageFiat, '$')} />
        <Metric label="Reduced / deferred months" bmri={`${bmri.reducedMonths.toFixed(1)} / ${bmri.fullyDeferredMonths.toFixed(1)}`} neutral={`${neutral.reducedMonths.toFixed(1)} / ${neutral.fullyDeferredMonths.toFixed(1)}`} delta="Timing measure" />
        <Metric label="Cumulative BTC withdrawn" bmri={btc(bmri.cumulativeBtcWithdrawn)} neutral={btc(neutral.cumulativeBtcWithdrawn)} delta={fmtDelta(deltas.cumulativeBtcWithdrawn, ' BTC')} />
        <Metric label="Final BTC / status" bmri={`${btc(bmri.finalBtcBalance)} · ${status(bmri.depletionStatus)}`} neutral={`${btc(neutral.finalBtcBalance)} · ${status(neutral.depletionStatus)}`} delta={fmtDelta(deltas.finalBtcBalance, ' BTC')} />
        <Metric label="Later deferred-BTC recovery" bmri={btc(bmri.recoveredDeferredBtc)} neutral={btc(neutral.recoveredDeferredBtc)} delta="Model bookkeeping" />
        <Metric label="Variability excluding pauses" bmri={formatVariability(bmri.incomeVariabilityCoefficient)} neutral={formatVariability(neutral.incomeVariabilityCoefficient)} delta="Non-zero months only" />
      </tbody>
      </table>
    </div>
  </div>
}

function Metric({ label, bmri, neutral, delta }: { label: string; bmri: string; neutral: string; delta: string }) { return <tr className="border-b border-border"><th className="py-2 pr-3 text-left font-medium text-slate-200">{label}</th><td className="py-2 pr-3">{bmri}</td><td className="py-2 pr-3">{neutral}</td><td className="py-2">{delta}</td></tr> }
function formatFiat(value: number | null) { return value === null ? '— (fewer than 12 months)' : fmt$(value) }
function fmtDelta(value: number | null, suffix: string) { if (value === null) return '—'; return `${value > 0 ? '+' : ''}${suffix === '$' ? fmt$(value).replace('$', '$') : value.toFixed(8)}${suffix === '$' ? '' : suffix}` }
function status(value: string) { return value.replaceAll('_', ' ') }
function formatVariability(value: number | null) { return value === null ? '—' : `${(value * 100).toFixed(0)}%` }
