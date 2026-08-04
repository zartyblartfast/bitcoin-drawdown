import { useEffect, useState } from 'react'
import {
  ResponsiveContainer, ComposedChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts'
import { detectTailCollapse, type ForwardPlanResult, type DrawdownInput, type MonitoringPhase, type PlannedDrawdownHorizon, type StartDateStressSummary } from '../engine'
import { Card, Info, fmt$, btc } from '../ui'
import { SERIES, AXIS_TICK, AXIS_STROKE, GRID_PROPS, TOOLTIP_STYLE } from '../tokens'

export function incomeChangeLabel(start: number, end: number): string {
  if (start <= 0) return '—'
  const change = Math.round(((end / start) - 1) * 100)
  return `${change >= 0 ? '+' : '−'}${Math.abs(change)}%`
}

export function plannedHorizonLabel(horizon: PlannedDrawdownHorizon, planningAge: number): string {
  const [year, month] = horizon.startMonth.split('-').map(Number)
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year!, month! - 1, 1)))
  return `Planned drawdowns: ${monthName} ${year} to age ${planningAge} · ${horizon.months} months`
}

export function stressSummaryText(stress: StartDateStressSummary): string {
  return `Historical first-year withdrawal stress test: ${stress.sampleCount} historical start conditions; typical / lower / higher historical outcomes.`
}

export function planHeadline(stress: StartDateStressSummary | null, stitchedStartingIncome: number): { primary: string; supporting: string } {
  if (!stress || stress.sampleCount === 0) return {
    primary: `Modelled illustration: about ${fmt$(stitchedStartingIncome)} a month to start`,
    supporting: 'No historical first-year stress samples are available for this scenario.',
  }
  return {
    primary: `Historically tested starting range: about ${fmt$(stress.firstYearFiatMonthly.p25)} to ${fmt$(stress.firstYearFiatMonthly.p75)} a month`,
    supporting: `Median across ${stress.sampleCount} historical starts: ${fmt$(stress.firstYearFiatMonthly.median)}. The stitched forward illustration starts at ${fmt$(stitchedStartingIncome)}; it is one modelled path, not the range.`,
  }
}

export function planChartTickInterval(viewportWidth: number): number {
  return viewportWidth <= 480 ? 107 : 23
}

export function planChartAxisProps(viewportWidth: number) {
  const narrow = viewportWidth <= 480
  return {
    interval: planChartTickInterval(viewportWidth),
    angle: narrow ? -35 : 0,
    textAnchor: narrow ? 'end' as const : 'middle' as const,
    height: narrow ? 46 : 30,
  }
}

function useViewportWidth(): number {
  const [width, setWidth] = useState(() => typeof window === 'undefined' ? 1024 : window.innerWidth)
  useEffect(() => {
    const update = () => setWidth(window.innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return width
}

/**
 *   1. HERO — the headline answer (start income) + supporting shape sentence
 *      and the two decision cards (income ends, stack lasts).
 *   2. THE CHART — dominant visual, ~1.5x taller than supporting charts,
 *      with the secondary facts (final-year income, BTC left) riding in a
 *      side rail on wide screens so the eye reads the curve, not a card row.
 *   3. CAVEATS — pause note behind an (i), tail-collapse warning if flagged.
 * Deliberately NOT a uniform stack of equal-weight blocks — the hierarchy is
 * the design.
 */
export function PlanView({ plan, input, horizon, stress, monitoringPhase }: { plan: ForwardPlanResult; input: DrawdownInput; horizon: PlannedDrawdownHorizon; stress: StartDateStressSummary | null; monitoringPhase: MonitoringPhase }) {
  const { stats, stitched, smooth } = plan
  const rows = stitched.rows

  // Shape-in-words: compare the two ends of the plan. The thresholds are
  // deliberately coarse — this sentence is orientation, not measurement.
  const start = stats.startingMonthlyIncome
  const headline = planHeadline(stress, start)
  const primaryOutcome = stress && stress.sampleCount > 0
    ? headline.primary.replace('Historically tested starting range: about ', '').replace(' a month', '')
    : headline.primary
  const finalBtc = stitched.summary.finalBtcBalance
  const retentionBtc = input.btcBalance * (input.retentionPct / 100)
  const endPhrase = input.retentionPct > 0 && finalBtc <= retentionBtc * 1.001
    ? `${input.retentionPct}% kept aside as agreed`
    : finalBtc > 0.00000001
      ? `${btc(finalBtc)} left at age ${input.planningAge}`
      : `stack fully used by age ${input.planningAge} — as designed`

  // Pause note, aggregated across the engine's 8-seed sweep so one lucky seed
  // can't claim "never pauses". A full pause only triggers in an extreme crash
  // (BMRI in the teens); replayed history rarely produces it — say so honestly.
  const pauses = stats.pauses
  const pauseNote = pauses.seeds === 0
    ? 'This projection ran on a simplified flat-price path, so the pause behaviour of the real strategy is not shown here.'
    : pauses.shareOfSeedsWithPause === 0
      ? 'Full pauses are rare — they only trigger in an extreme crash, and none occurred in the replayed cycles. ' +
        'Withdrawals still shrink automatically whenever Bitcoin is weak, and any skipped amount is paid out on top of later withdrawals when conditions improve.'
      : `In the replayed historical cycles, withdrawals were fully paused in about ${Math.round(pauses.medianMonths)} month${Math.round(pauses.medianMonths) === 1 ? '' : 's'} ` +
        `(median across ${pauses.seeds} replays; ${Math.round(pauses.shareOfSeedsWithPause * 100)}% of replays paused at least once). ` +
        'Paused months are not lost — the skipped Bitcoin is paid out on top of later withdrawals when conditions improve.'

  // Method notes for the (i) popover: engine warnings minus the price-anchor
  // line, which the "How to read this chart" popover already states.
  const methodNotes = plan.warnings.filter(w => !w.startsWith('Forward projection: anchored'))

  // Tail collapse on the forward stitched path — same detector as the backtest.
  const collapse = detectTailCollapse(rows.map(r => r.actualFiat), rows.length)

  const depletionAge = stitched.summary.depletionAgeFraction
  const stackTone = depletionAge !== null && depletionAge < input.planningAge - 1 ? 'danger' as const : 'success' as const

  return (
    <div className="space-y-10">
      {/* The one primary answer: historical evidence precedes the modelled path. */}
      <section className="rounded-2xl border border-border-strong bg-card p-6 shadow-lg shadow-black/10 sm:p-8" aria-label="Monthly withdrawal outcome">
        <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
          <p className="text-small font-semibold uppercase tracking-wide text-accent-soft">Historically tested starting range</p>
          <p className="text-small text-muted">{plannedHorizonLabel(horizon, input.planningAge)}</p>
        </div>
        <p className="mt-1 text-small text-muted">Calendar arithmetic from your chosen start month to planning age — not a Bitcoin price forecast.</p>
        {monitoringPhase.kind === 'monitoring_before_drawdown' && <p className="mt-2 text-small text-accent-soft">Monitoring now. No withdrawal is planned yet; your Review tab records BTC facts.</p>}
        <p className="mt-2 text-display text-slate-100 tabular-nums leading-[1.05]">{primaryOutcome}{stress && stress.sampleCount > 0 && <span className="ml-3 text-h1 text-slate-200">a month</span>}</p>
        <p className="mt-4 max-w-prose text-body text-slate-100">{headline.supporting}</p>
        <p className="mt-2 max-w-prose text-body text-muted">
          The chart below is a modelled forward illustration using projected path prices, not historical evidence. It shows one possible path alongside the historical starting range above.
        </p>
        <dl aria-label="Plan outcome facts" className="mt-7 grid gap-x-6 gap-y-5 border-t border-border pt-6 sm:grid-cols-2">
          <div>
            <dt className="text-small text-muted">Plan-end BTC position</dt>
            <dd className="mt-1 text-body font-semibold text-slate-100">{endPhrase}</dd>
          </div>
          <div title={input.retentionPct > 0 ? 'The retention floor: this much is never spent' : 'Designed to amortize to zero at the planning age'}>
            <dt className="text-small text-muted">BTC left at age {input.planningAge}</dt>
            <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{finalBtc > 0.00000001 ? btc(finalBtc) : '—'}</dd>
          </div>
          <div>
            <dt className="text-small text-muted">Stack lasts until</dt>
            <dd className={`mt-1 text-h2 font-semibold tabular-nums ${stackTone === 'success' ? 'text-success' : 'text-danger'}`}>{depletionAge !== null ? `age ${depletionAge.toFixed(1)}` : `age ${input.planningAge}+`}</dd>
          </div>
        </dl>
      </section>

      {/* ── The chart: broad visual evidence after the outcome summary. ── */}
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <PlanChart stitched={stitched} smooth={smooth} initiationDate={input.initiationDate} spotPrice={plan.spotPrice} anchorMonth={plan.anchorMonth} pauseNote={pauseNote} methodNotes={methodNotes} />
      </div>

      {stress && stress.sampleCount > 0 && (
        <details className="rounded-xl border border-border bg-card-soft/50 p-5">
          <summary className="cursor-pointer text-body font-semibold text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Show historical start-range detail
          </summary>
          <div className="mt-4 border-t border-border pt-4">
            <p className="text-body font-semibold text-slate-100">Historical first-year withdrawal stress test</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Card label="Lower historical start" value={fmt$(stress.firstYearFiatMonthly.p25)} surface="quiet" />
              <Card label="Typical historical start" value={fmt$(stress.firstYearFiatMonthly.median)} surface="quiet" />
              <Card label="Higher historical start" value={fmt$(stress.firstYearFiatMonthly.p75)} surface="quiet" />
            </div>
            <p className="mt-3 text-small text-muted">Monthly average across {stress.sampleCount} comparable historical starts. This is a stress comparison, not a forecast of your future start price.</p>
          </div>
        </details>
      )}

      {/* ── Tail collapse warning (conditional) ── */}
      {collapse && (
        <div className="text-small bg-danger/10 border border-danger/40 rounded p-3 text-slate-200">
          <div className="font-semibold text-danger mb-1">⚠ Income falls off a cliff late in this plan</div>
          <p className="text-muted">
            On this projection your monthly income peaks around {fmt$(collapse.peakMonthly)} but falls to about{' '}
            {fmt$(collapse.tailMonthly)} with years of the plan still left — the signature of front-loading
            (a high planning discount rate). Choosing <span className="text-slate-200">"More income later"</span>{' '}
            in the scenario above makes the tail grow instead, at the cost of smaller withdrawals early on.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * The single Plan chart: monthly income at that month's projected price (left
 * axis, $) and BTC balance (right axis), stitched solid vs smooth dashed.
 * Linear scales: unlike the backtest fan there is no model-assumption tail
 * here — both lines are real simulated months to the planning age, so the
 * chart stops where the plan stops.
 */
function PlanChart({ stitched, smooth, initiationDate, spotPrice, anchorMonth, pauseNote, methodNotes }: {
  stitched: ForwardPlanResult['stitched']
  smooth: ForwardPlanResult['smooth']
  initiationDate: string
  spotPrice: number
  anchorMonth: string
  pauseNote: string
  methodNotes: string[]
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const viewportWidth = useViewportWidth()
  const chartAxis = planChartAxisProps(viewportWidth)
  const chartData = stitched.rows.map((r, i) => ({
    month: i,
    incomeStitched: Math.max(r.actualFiat, 0),
    incomeSmooth: smooth.rows[i] ? Math.max(smooth.rows[i]!.actualFiat, 0) : undefined,
    balanceStitched: r.endBtc,
    balanceSmooth: smooth.rows[i]?.endBtc,
  }))
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
        <h3 className="text-h2 text-slate-200">Your income and Bitcoin balance over the plan</h3>
        <span className="text-small text-muted">Modelled forward illustration — income at projected path price (left, $) · balance (right, BTC)</span>
      </div>
      {/* Dominant chart: ~1.4x the supporting charts' height. */}
      <div className="h-[28rem] w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 12 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={AXIS_TICK}
              interval={chartAxis.interval} minTickGap={24} stroke={AXIS_STROKE}
              angle={chartAxis.angle} textAnchor={chartAxis.textAnchor} height={chartAxis.height} />
            <YAxis yAxisId="income" tickFormatter={v => fmt$(v as number)} tick={AXIS_TICK}
              width={84} stroke={AXIS_STROKE} />
            <YAxis yAxisId="balance" orientation="right" tickFormatter={v => (v as number).toFixed(2)}
              tick={AXIS_TICK} width={64} stroke={AXIS_STROKE} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={m => `Month ${m} (${tickYear(m as number)})`}
              formatter={(value: number, name: string) => {
                switch (name) {
                  case 'incomeStitched': return [fmt$(value), 'income (cycles replayed)']
                  case 'incomeSmooth': return [fmt$(value), 'income (trend only)']
                  case 'balanceStitched': return [`${value.toFixed(4)} BTC`, 'balance (cycles replayed)']
                  case 'balanceSmooth': return [`${value.toFixed(4)} BTC`, 'balance (trend only)']
                  default: return [value, name]
                }
              }}
            />
            <Line yAxisId="income" dataKey="incomeStitched" stroke={SERIES.income} dot={false} strokeWidth={2} name="incomeStitched" />
            <Line yAxisId="income" dataKey="incomeSmooth" stroke={SERIES.income} strokeOpacity={0.55} strokeDasharray="5 4" dot={false} strokeWidth={1.25} name="incomeSmooth" />
            <Line yAxisId="balance" dataKey="balanceStitched" stroke={SERIES.balance} dot={false} strokeWidth={1.5} name="balanceStitched" />
            <Line yAxisId="balance" dataKey="balanceSmooth" stroke={SERIES.balance} strokeOpacity={0.55} strokeDasharray="5 4" dot={false} strokeWidth={1} name="balanceSmooth" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-small text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: SERIES.income }} /> monthly income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: SERIES.balance }} /> BTC balance
        </span>
        <span>solid = cycles replayed · dashed = trend only</span>
        <Info caption="How to read this chart">
          <p>
            Solid lines: one plausible future — Bitcoin's long-term growth trend with real historical cycle ups
            and downs replayed along it. Dashed lines: the growth trend alone, no cycles — the comparison floor.
          </p>
          <p>
            This is a planning projection, not a price forecast. It is anchored to today's price
            ({fmt$(spotPrice)}, {anchorMonth}).
          </p>
        </Info>
        <Info caption="When Bitcoin is weak">
          <p>{pauseNote}</p>
        </Info>
        {methodNotes.length > 0 && (
          <Info caption="How this projection is built">
            {methodNotes.map((w, i) => <p key={i}>{w}</p>)}
          </Info>
        )}
      </div>
    </div>
  )
}
