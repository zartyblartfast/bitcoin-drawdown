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
    <div className="space-y-8">
      {/* (a) BTC amounts — pure strategy */}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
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

      {/* (b) $ at projected path price — growth assumption labelled */}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-1">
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
      </section>
    </div>
  )
}
