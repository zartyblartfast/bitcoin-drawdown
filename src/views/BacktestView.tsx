import {
  ResponsiveContainer, ComposedChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts'
import {
  detectTailCollapse, buildWindowSeries,
  type BacktestResult, type BacktestWindowResult,
} from '../engine'
import { Info, fmt$, btc } from '../ui'
import { chartTickInterval } from './FanChart'
import { WINDOW_COLORS, AXIS_TICK, AXIS_STROKE, GRID_PROPS, TOOLTIP_STYLE } from '../tokens'

export function historicalTakeaway(result: {
  matchingWindows: number
  windows: Array<{ result: { summary: Pick<BacktestWindowResult['result']['summary'], 'survives' | 'depletionAgeFraction'> } }>
}, planningAge: number): string {
  if (result.matchingWindows === 0 || result.windows.length === 0) return 'No comparable historical windows are available for this scenario.'
  const outcomes = result.windows.map(window => {
    const summary = window.result.summary
    if (summary.survives || summary.depletionAgeFraction === null) return 'lasted'
    return summary.depletionAgeFraction >= planningAge - ON_TARGET_MARGIN_MONTHS / 12 ? 'on_target' : 'early'
  })
  const count = (outcome: string) => outcomes.filter(value => value === outcome).length
  return `Across ${result.matchingWindows} comparable historical windows, ${count('lasted')} lasted to age ${planningAge}, ${count('on_target')} amortized near age ${planningAge}, and ${count('early')} exhausted earlier.`
}

export function BacktestView({ result, planningAge, initiationDate }: { result: BacktestResult; planningAge: number; initiationDate: string }) {
  const s = result.summary
  const comparison = currentPriceComparison(result)
  const collapse = tailCollapseSummary(result)
  const includesModelledTail = result.windows.some(window => window.result.rows.length > window.observedMonths)
  return (
    <div className="space-y-10">
      <section className="rounded-2xl border border-border-strong bg-card p-6 shadow-lg shadow-black/10 sm:p-8" aria-label="Historical backtest outcome">
        <p className="text-small font-semibold uppercase tracking-wide text-accent-soft">Historical checks</p>
        <h2 className="mt-2 text-h1 text-slate-100">What happened across comparable starts?</h2>
        <p className="mt-3 max-w-prose text-body text-slate-100">{historicalTakeaway(result, planningAge)}</p>
        <p className="mt-2 max-w-prose text-body text-muted">Each window replays its own historical start under this exact scenario. {includesModelledTail ? 'Plan-age classifications and full-plan summaries include the disclosed modelled tail after observed history ends.' : 'This scenario remains within observed history for the retained windows.'}</p>
      </section>

      {result.windows.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <WindowTrajectoriesChart windows={result.windows} initiationDate={initiationDate} />
        </section>
      )}

      <dl className="grid gap-x-6 gap-y-5 border-y border-border py-6 sm:grid-cols-2 lg:grid-cols-5" aria-label="Historical summary facts">
        <div>
          <dt className="text-small text-muted">Average monthly at current price</dt>
          <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{fmt$(comparison.avg)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Lowest monthly at current price</dt>
          <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{fmt$(comparison.min)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Highest monthly at current price</dt>
          <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{fmt$(comparison.max)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Average final BTC</dt>
          <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{btc(s.avgFinalBtc)}</dd>
        </div>
        <div>
          <dt className="text-small text-muted">Comparable windows</dt>
          <dd className="mt-1 text-h2 font-semibold tabular-nums text-slate-100">{result.matchingWindows}</dd>
        </div>
      </dl>

      {collapse && (
        <div className="text-small bg-danger/10 border border-danger/40 rounded p-3 text-slate-200">
          <div className="font-semibold text-danger mb-1">⚠ Late-retirement income collapse in {collapse.count} of {collapse.total} historical windows</div>
          <p className="text-muted">
            Front-loading your income (a high planning discount rate) means the monthly amount can fall off a cliff in the
            final years if Bitcoin's growth doesn't keep up. In the affected windows income dropped to under a quarter of its
            peak with years of the plan still left — e.g. one window fell from {fmt$(collapse.worstPeak)}/mo at its peak to
            about {fmt$(collapse.worstTail)}/mo late in retirement.
            {' '}Choosing <span className="text-slate-200">"More income later"</span> (a lower discount rate) makes the tail
            grow instead, at the cost of smaller withdrawals early on.
          </p>
        </div>
      )}

      <details className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <summary className="cursor-pointer text-h2 text-slate-100">Show per-window outcomes ({result.windows.length})</summary>
        <p className="mt-2 text-small text-muted">Full-plan rows use the disclosed modelled tail where a historical window ends; the trajectory chart above stops at observed history.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-small tabular-nums">
          <thead className="text-left text-muted border-b border-border">
            <tr>
              <th className="py-1 pr-2">Start</th>
              <th className="py-1 pr-2">Outcome</th>
              <th className="py-1 pr-2">Stack exhausted</th>
              <th className="py-1 pr-2">Avg/mo @ current</th>
              <th className="py-1 pr-2">Min @ current</th>
              <th className="py-1 pr-2">Max @ current</th>
              <th className="py-1 pr-2">Final</th>
            </tr>
          </thead>
          <tbody>
            {result.windows.map((w, i) => (
              <tr key={i} className="border-b border-border">
                <td className="py-1 pr-2">{w.startLabel}</td>
                <td className={outcomeTone(w, planningAge)}>
                  {outcomeLabel(w, planningAge)}
                </td>
                <td className="py-1 pr-2">{w.result.summary.depletionAgeFraction?.toFixed(1) ?? '—'}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).avg)}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).min)}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).max)}</td>
                <td className="py-1 pr-2">{btc(w.result.summary.finalBtcBalance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </details>

        {result.warnings.length > 0 && (
        <details className="text-small text-muted">
        <summary className="cursor-pointer hover:text-slate-200">Method notes ({result.warnings.length})</summary>
        <div className="mt-2 space-y-1 rounded border border-border bg-card p-3">
          {result.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
        </div>
        </details>
        )}
        </div>
  )
}

/** Outcome classification: intact (stack > 0 at plan age), on-target (hit 0 within 12mo of plan age), early. */
type WindowOutcome = 'intact' | 'on_target' | 'early'

/**
 * On-target margin, in months. With retention 0% the coin-denominated ARVA is
 * DESIGNED to reach zero at the plan age. It lands a little ahead for two reasons:
 * the annuity endgame rounds the final payments to zero sats a few months early,
 * and the deferred pool pays paused-month coin back on top of later ARVA payments
 * (heavy-pause paths land up to ~1-2y early). 12 months covers the designed landing
 * without masking real shortfalls; the old 2-year margin treated genuinely early
 * exhaustion as "on-target". The engine's own survives/onTarget semantics
 * (simulator.ts, >= planningAge) are unchanged — this is purely the UI bucket label.
 */
const ON_TARGET_MARGIN_MONTHS = 12

function classifyWindow(w: BacktestWindowResult, planningAge: number): WindowOutcome {
  const s = w.result.summary
  if (s.survives || s.depletionAgeFraction === null) return 'intact'
  return s.depletionAgeFraction >= planningAge - ON_TARGET_MARGIN_MONTHS / 12 ? 'on_target' : 'early'
}

function outcomeLabel(w: BacktestWindowResult, planningAge: number): string {
  switch (classifyWindow(w, planningAge)) {
    case 'intact': return 'Lasts to plan age'
    case 'on_target': return 'On-target amortization'
    case 'early': return 'Exhausted early'
  }
}

function outcomeTone(w: BacktestWindowResult, planningAge: number): string {
  switch (classifyWindow(w, planningAge)) {
    case 'intact': return 'text-success'
    case 'on_target': return 'text-accent-soft'
    case 'early': return 'text-danger'
  }
}

function currentPriceComparison(result: BacktestResult | BacktestWindowResult) {
  const windows = 'windows' in result ? result.windows : [result]
  const values = windows.flatMap(w => {
    const currentPrice = w.result.rows[0]?.btcPrice ?? 0
    return w.result.rows.map(row => row.actualBtc * currentPrice)
  })
  return {
    avg: values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    min: values.length > 0 ? Math.min(...values) : 0,
    max: values.length > 0 ? Math.max(...values) : 0,
  }
}

/**
 * Tail-collapse guardrail summary across backtest windows. Flags windows where
 * monthly income falls off a cliff in the final years while material time remains
 * — the signature risk of front-loading via a high planning discount rate.
 * Returns null when no window collapses (or too few windows to judge).
 */
function tailCollapseSummary(result: BacktestResult): {
  count: number
  total: number
  worstPeak: number
  worstTail: number
} | null {
  let count = 0
  let worstPeak = 0
  let worstTail = 0
  for (const w of result.windows) {
    const fiat = w.result.rows.map(r => r.actualFiat)
    const hit = detectTailCollapse(fiat, fiat.length)
    if (hit) {
      count++
      if (hit.peakMonthly > worstPeak) {
        worstPeak = hit.peakMonthly
        worstTail = hit.tailMonthly
      }
    }
  }
  return count > 0 ? { count, total: result.windows.length, worstPeak, worstTail } : null
}

/**
 * Per-window income trajectories: one line per historical window, monthly income
 * valued at today's spot (same basis as the "Avg/mo @ current price" cards).
 * CUT AT THE END OF REAL HISTORY: months beyond the observed data are a
 * model-assumption tail (power-law extension + carried-forward signal), not
 * evidence — drawing them as if they were data is misleading, so every line
 * stops at the last real month. The x-axis ends there too.
 */
function WindowTrajectoriesChart({ windows, initiationDate }: {
  windows: BacktestWindowResult[]
  initiationDate: string
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  // Cut every window at its own last observed row. Later-start windows have a
  // smaller observed range even though every window shares the source dataset.
  const cutWindows = windows.map(w => ({
    ...w,
    result: { ...w.result, rows: w.result.rows.slice(0, Math.max(1, w.observedMonths)) },
  }))
  // Income valued at today's spot — same basis as the "Avg/mo @ current price"
  // cards (current price = row[0].btcPrice of the rebased path, shared by all windows).
  const currentPrice = windows[0]?.result.rows[0]?.btcPrice ?? 0
  const chartData = buildWindowSeries(cutWindows, row => row.actualBtc * currentPrice)
  return (
    <div>
      <h3 className="text-h2 text-slate-200">Income trajectory per window</h3>
      <p className="text-small text-muted mb-2 inline-flex items-center gap-1.5">
        One line per historical window — monthly income valued at today's spot, over real observed history only.
        Lines stop where the data stops.
        <Info caption="Why the lines stop">
          <p>
            Each window replays what actually happened from its start month. Beyond the observed data the engine
            extends prices at the fitted power-law rate — a growth assumption, not evidence — so those months are
            not drawn here. Legend labels show each window's historical start; paths are rebased to today's price.
          </p>
        </Info>
      </p>
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 12 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={AXIS_TICK}
              interval={chartTickInterval(chartData.length)} minTickGap={24} stroke={AXIS_STROKE} />
            <YAxis tickFormatter={v => fmt$(v as number)} tick={AXIS_TICK}
              width={84} stroke={AXIS_STROKE} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={m => `Month ${m} (${tickYear(m as number)})`}
              formatter={(value: number, name: string) => {
                const idx = Number(String(name).slice(1))
                return [fmt$(value), windows[idx]?.startLabel.slice(0, 7) ?? name]
              }}
            />
            {cutWindows.map((_, i) => (
              <Line key={i} dataKey={`w${i}`} stroke={WINDOW_COLORS[i % WINDOW_COLORS.length]}
                dot={false} strokeWidth={1.5} connectNulls={false} name={`w${i}`} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
