import type { IncomePriorityCase, IncomePriorityComparisonResult } from '../engine'
import { btc, fmt$ } from '../ui'

/** A satoshi-scale threshold prevents floating-point noise from producing trade-off copy. */
export const MATERIAL_FIRST_YEAR_BTC_DELTA = 0.00000001
/** Same transparent threshold for the remaining-BTC comparison after month twelve. */
export const MATERIAL_REMAINING_BTC_DELTA = 0.00000001

/**
 * Plain, non-advisory summary based only on the two engine measures whose
 * direction is tested: scheduled BTC in year one and BTC retained after it.
 * It deliberately makes no claim that modelled fiat income rises or falls.
 */
export function incomePriorityTradeoff(priority: IncomePriorityCase, middle: IncomePriorityCase): string {
  const firstYearDelta = (priority.illustration.metrics.first12MonthAverageBtc ?? 0) - (middle.illustration.metrics.first12MonthAverageBtc ?? 0)
  const remainingDelta = priority.illustration.remainingBtcAfterFirstYear - middle.illustration.remainingBtcAfterFirstYear
  const earlySchedule = firstYearDelta > MATERIAL_FIRST_YEAR_BTC_DELTA
    ? 'Schedules more BTC in the first year'
    : firstYearDelta < -MATERIAL_FIRST_YEAR_BTC_DELTA
      ? 'Schedules less BTC in the first year'
      : 'Schedules a similar amount of BTC in the first year'
  const laterBalance = remainingDelta > MATERIAL_REMAINING_BTC_DELTA
    ? 'keeps more BTC for later recalculation'
    : remainingDelta < -MATERIAL_REMAINING_BTC_DELTA
      ? 'leaves less BTC for later recalculation'
      : 'keeps a similar amount of BTC for later recalculation'
  const collapse = priority.illustration.tailCollapse
    ? 'late-income collapse appears in this illustrative path.'
    : 'no late-income collapse appears in this illustrative path.'
  return `${earlySchedule}; ${laterBalance}; ${collapse}`
}

export function IncomePriorityComparison({ comparison, planningAge }: { comparison: IncomePriorityComparisonResult; planningAge: number }) {
  const priorities = [comparison.priorities.later, comparison.priorities.even, comparison.priorities.early]
  const middle = comparison.priorities.even
  return <section className="rounded-xl border border-border-strong bg-card p-5 sm:p-6 overflow-x-auto">
    <h2 className="text-h2 text-slate-100">Income-priority trade-offs</h2>
    <p className="text-body text-slate-100 mt-2 max-w-prose">These choices alter when BTC is scheduled, not Bitcoin&apos;s assumed return. Compare the difficult-month, early-income and later-income trade-offs.</p>
    <p className="text-small text-muted mt-2">Historical figures replay the same selected market windows at the current-price-equivalent basis. Final-year figures are one modelled stitched illustration, not a forecast.</p>
    <table className="w-full min-w-[1050px] mt-4 text-small tabular-nums">
      <thead className="text-left text-muted border-b border-border">
        <tr>
          <th className="py-2 pr-4">Measure</th>
          {priorities.map(priority => <th key={priority.id} className="py-2 pr-4 align-top"><span className="block text-slate-100 font-medium">{priority.label}</span><span className="block mt-1 font-normal">{priority.planningDiscountPct}% planning rate</span></th>)}
        </tr>
      </thead>
      <tbody>
        <tr className="border-b border-border"><th className="py-2 pr-4 text-left font-medium text-slate-200">Trade-off in this comparison</th>{priorities.map(priority => <td key={priority.id} className="py-2 pr-4 text-slate-200">{incomePriorityTradeoff(priority, middle)}</td>)}</tr>
        <PriorityRow label="Historical first-year p25 / median / p75" priorities={priorities} render={priority => priority.historical.sampleCount === 0 ? '— no complete selected first year' : `${fmt$(priority.historical.firstYearFiatMonthly.p25)} / ${fmt$(priority.historical.firstYearFiatMonthly.median)} / ${fmt$(priority.historical.firstYearFiatMonthly.p75)}`} />
        <PriorityRow label="Lowest rolling-12 income" priorities={priorities} render={priority => priority.historical.lowestRolling12MonthIncome === null ? '— fewer than 12 months' : `${fmt$(priority.historical.lowestRolling12MonthIncome)} historical median`} />
        <PriorityRow label="Final-year illustrated-path income (modelled)" priorities={priorities} render={priority => fmt$(priority.illustration.finalYearFiatMonthly)} />
        <PriorityRow label="Cumulative BTC withdrawn" priorities={priorities} render={priority => btc(priority.illustration.metrics.cumulativeBtcWithdrawn)} />
        <PriorityRow label="Final BTC / status" priorities={priorities} render={priority => `${btc(priority.illustration.metrics.finalBtcBalance)} · ${statusLabel(priority.illustration.metrics.depletionStatus, planningAge)}`} />
        <PriorityRow label="Reduced / fully deferred months" priorities={priorities} render={priority => `${priority.illustration.metrics.reducedMonths} / ${priority.illustration.metrics.fullyDeferredMonths}`} />
        <PriorityRow label="Full-horizon tail-collapse incidence (modelled tails possible)" priorities={priorities} render={priority => tailCollapseLabel(priority)} />
      </tbody>
    </table>
  </section>
}

function PriorityRow({ label, priorities, render }: { label: string; priorities: IncomePriorityCase[]; render: (priority: IncomePriorityCase) => string }) {
  return <tr className="border-b border-border"><th className="py-2 pr-4 text-left font-medium text-slate-200">{label}</th>{priorities.map(priority => <td key={priority.id} className="py-2 pr-4">{render(priority)}</td>)}</tr>
}

function tailCollapseLabel(priority: IncomePriorityCase): string {
  const { affectedWindows, totalWindows } = priority.historical.tailCollapseIncidence
  const historical = totalWindows === 0 ? 'No selected windows' : `${affectedWindows}/${totalWindows} historical windows`
  return `${historical}; ${priority.illustration.tailCollapse ? 'illustrative path flags late-income collapse' : 'no illustrative late-income collapse'}`
}

function statusLabel(status: IncomePriorityCase['illustration']['metrics']['depletionStatus'], planningAge: number): string {
  if (status === 'intact') return 'intact'
  if (status === 'on_target_amortization') return `on-target by age ${planningAge}`
  return 'exhausted materially early'
}
