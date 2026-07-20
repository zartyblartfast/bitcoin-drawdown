/**
 * Fan-chart aggregation: collapse per-window monthly projection rows into
 * percentile bands (p10/p25/p50/p75/p90) plus a mean line, per month offset.
 *
 * Windows may have different row counts (early exhaustion truncates a window);
 * percentiles for a given month are computed over the windows that have a row
 * at that offset, and `count` exposes how many — bands past the shortest
 * window's end rest on shrinking samples, so the UI should disclose that.
 */

import type { BacktestWindowResult, ProjectionRow } from './types.js'

export interface FanPoint {
  /** Months since drawdown initiation (0-based). */
  month: number
  p10: number
  p25: number
  p50: number
  p75: number
  p90: number
  mean: number
  /** Number of windows contributing to this month. */
  count: number
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  const pos = q * (sorted.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]!
  return sorted[lo]! * (1 - (pos - lo)) + sorted[hi]! * (pos - lo)
}

/**
 * Build a fan series from window results.
 *
 * @param windows backtest windows
 * @param pick    value extractor, e.g. row => row.endBtc or row => row.actualBtc * currentPrice
 */
export function buildFanSeries(
  windows: BacktestWindowResult[],
  pick: (row: ProjectionRow) => number,
): FanPoint[] {
  const maxRows = Math.max(0, ...windows.map(w => w.result.rows.length))
  const out: FanPoint[] = []
  for (let m = 0; m < maxRows; m++) {
    const values: number[] = []
    for (const w of windows) {
      const row = w.result.rows[m]
      if (row) values.push(pick(row))
    }
    if (values.length === 0) continue
    values.sort((a, b) => a - b)
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    out.push({
      month: m,
      p10: percentile(values, 0.10),
      p25: percentile(values, 0.25),
      p50: percentile(values, 0.50),
      p75: percentile(values, 0.75),
      p90: percentile(values, 0.90),
      mean,
      count: values.length,
    })
  }
  return out
}
