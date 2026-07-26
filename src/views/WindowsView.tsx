import { useState } from 'react'
import { buildFanSeries, type BacktestResult } from '../engine'
import { Info, fmt$ } from '../ui'
import { FanChart, YearlyPercentileTable } from './FanChart'

/**
 * WindowsView — the "Income ranges" tab. Two views of the same backtest
 * windows: (a) the strategy's coin-denominated output in BTC, and
 * (b) that income valued at each month's projected path price (the growth
 * assumption, labelled as such, optional inflation deflation).
 */
/** A plain-language first-month range that stays in BTC, the strategy's native unit. */
export function rangeSummary(fan: ReturnType<typeof buildFanSeries>): string {
  const first = fan[0]
  if (!first || first.count === 0) return 'No comparable historical windows are available for this scenario.'
  return `Across ${first.count} selected historical windows, the middle half of first-month income ranges from ${first.p25.toFixed(5)} to ${first.p75.toFixed(5)} BTC.`
}

export function WindowsView({ backtest, initiationDate, inflationPct }: {
  backtest: BacktestResult
  planningAge: number
  initiationDate: string
  inflationPct: number
}) {
  const [inflationAdjusted, setInflationAdjusted] = useState(true)

  // (a) BTC income per month. This does not translate coin through a price,
  // though modelled tails still carry the last observed BMRI signal forward.
  const incomeBtcFan = buildFanSeries(backtest.windows, row => row.actualBtc)
  // (b) $ income at each month's projected path price — includes BTC growth
  // AND fiat inflation; the growth-assumption view. Log scale (grows into the
  // tail). Optionally deflated to initiation-year purchasing power.
  const monthlyInflation = Math.pow(1 + Math.max(inflationPct, 0) / 100, 1 / 12)
  const incomePathFan = buildFanSeries(backtest.windows, row => Math.max(row.actualFiat, 1))
  const incomePathDisplay = inflationAdjusted
    ? incomePathFan.map(p => {
        const deflator = Math.pow(monthlyInflation, p.month)
        return { ...p, p10: p.p10 / deflator, p25: p.p25 / deflator, p50: p.p50 / deflator, p75: p.p75 / deflator, p90: p.p90 / deflator, mean: p.mean / deflator }
      })
    : incomePathFan

  return (
    <div className="space-y-10">
      <section className="rounded-2xl border border-border-strong bg-card p-6 shadow-lg shadow-black/10 sm:p-8" aria-label="Income range summary">
        <p className="text-small font-semibold uppercase tracking-wide text-accent-soft">Income ranges</p>
        <h2 className="mt-2 text-h1 text-slate-100">How much can monthly income vary?</h2>
        <p className="mt-3 max-w-prose text-body text-slate-100">{rangeSummary(incomeBtcFan)}</p>
        <p className="mt-2 max-w-prose text-body text-muted">Bitcoin is the strategy’s native unit. The dollar chart below is an assumption-labelled display of those BTC amounts; modelled tails are identified where observed history ends.</p>
      </section>

      {/* BTC amounts — primary evidence in the strategy's native unit. */}
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <FanChart
          title="Monthly income in Bitcoin"
          subtitle="BTC outcomes across the selected historical windows; modelled tails are included where observations end."
          data={incomeBtcFan}
          format={v => v.toFixed(5)}
          unit="BTC"
          initiationDate={initiationDate}
          info={
            <Info caption="The coin-denominated view">
              <p>
                This chart shows the strategy's output in coins without translating it through a dollar price.
                Where a window extends beyond observed history, its modelled tail carries the last observed BMRI forward.
                Pauses in weak markets read as dips toward zero; the payback of skipped coins reads as bumps.
                Percentile bands (p10–p90 outer, p25–p75 inner) plus mean line, across the historical windows.
              </p>
            </Info>
          }
        />
        <YearlyPercentileTable
          fan={incomeBtcFan}
          initiationDate={initiationDate}
          format={v => v.toFixed(5)}
          unit="BTC/mo"
        />
      </section>

      {/* Dollar display — explicitly a price/inflation assumption, on demand. */}
      <details aria-label="Dollar display" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <summary className="cursor-pointer text-body font-semibold text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          Show dollar display — price and inflation assumptions
        </summary>
        <p className="mt-2 text-small text-muted">BTC remains the primary evidence above. This optional display values it through a modelled price path and optional inflation adjustment.</p>
        <div className="mt-5">
          <div className="mb-3 flex flex-col items-start gap-2 sm:flex-row sm:items-center">
            <h3 className="text-h2 text-slate-200">
              What that could be worth in dollars {inflationAdjusted ? `(initiation-month buying power, using ${inflationPct}% inflation)` : '(future dollars)'}
            </h3>
            <Info caption="A growth assumption, not a forecast">
              <p>
                Each month's BTC income is valued at that window's rebased historical path price. Where observations
                end before the plan does, the price continues using the fitted median power-law trend. That is a model
                assumption, not a forecast; the BTC chart above avoids the dollar conversion. Log scale.
              </p>
              <p>When “initiation-month buying power” is on, later dollars are reduced by the assumed inflation rate from the drawdown start. This changes the display only, never the withdrawal calculation.</p>
            </Info>
            <label className="flex items-center gap-1 text-small text-muted cursor-pointer select-none">
              <input type="checkbox" checked={inflationAdjusted} onChange={e => setInflationAdjusted(e.target.checked)}
                className="accent-amber-500" />
              Show in initiation-month buying power
            </label>
          </div>
        <FanChart
          title=""
          subtitle=""
          data={incomePathDisplay}
          format={v => fmt$(v)}
          unit="$"
          initiationDate={initiationDate}
          logScale
        />
        <YearlyPercentileTable
          fan={incomePathDisplay}
          initiationDate={initiationDate}
          format={v => fmt$(v)}
          unit="$/mo"
        />
        </div>
      </details>
    </div>
  )
}
