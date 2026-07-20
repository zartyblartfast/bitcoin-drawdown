/**
 * Bitcoin power-law trend with quantile bands.
 *
 * Model: ln(price) = lnK + beta * ln(t), where t = days since the Bitcoin
 * genesis block (2009-01-03). Fitted by OLS on log-log data; the residual
 * quantiles of the MEDIAN fit are applied to a shared slope (parallel bands),
 * matching how the popular power-law corridor charts are built.
 *
 * Interpretation:
 *   - beta is the power-law exponent (~5.7-5.9 on full history).
 *   - The implied instantaneous annual growth of ANY band is beta / tYears —
 *     it decays with time ("diminishing returns"), unlike a log-linear trend.
 *   - Band q (e.g. 0.05) is the corridor line that price has historically
 *     spent q of its time BELOW. Projecting along the 0.05 band is the
 *     conservative "ride the bottom of the corridor" assumption.
 *
 * Pitfall: starting a projection AT a low band when spot sits above it implies
 * an immediate drop to the corridor floor. Treat the band as a level
 * assumption, not a forecast; label it visibly when shown to users.
 *
 * For modelling/education only.
 */

export const GENESIS_MS = Date.UTC(2009, 0, 3) // 2009-01-03

export interface PowerLawBand {
  quantile: number
  lnK: number
}

export interface PowerLawFit {
  /** Power-law exponent: d ln(price) / d ln(t). */
  beta: number
  /** Bands keyed by quantile, each with its own intercept; shared slope beta. */
  bands: PowerLawBand[]
  /** R^2 of the median (OLS) fit in log-log space. */
  r2: number
  /** Residual standard deviation in log space (relative to the median line). */
  residualStd: number
  n: number
}

export interface PowerLawPoint {
  date: string
  price: number
}

function daysSinceGenesis(date: string): number {
  return (Date.parse(date) - GENESIS_MS) / 86_400_000
}

function quantileOf(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  const pos = q * (sorted.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]!
  const frac = pos - lo
  return sorted[lo]! * (1 - frac) + sorted[hi]! * frac
}

/**
 * Fit the power law with parallel quantile bands.
 *
 * @param points dated prices (daily or month-end — daily preferred for band quality)
 * @param quantiles corridor quantiles to emit (e.g. [0.05, 0.25, 0.5, 0.75, 0.95])
 * @param minTDays exclude the earliest history where t is tiny and ln(t) unstable
 */
export function fitPowerLaw(
  points: PowerLawPoint[],
  quantiles: number[] = [0.05, 0.25, 0.5, 0.75, 0.95],
  minTDays = 365,
): PowerLawFit {
  const usable = points.filter(p => p.price > 0 && daysSinceGenesis(p.date) >= minTDays)
  if (usable.length < 24) throw new Error(`Power-law fit needs >= 24 usable points, got ${usable.length}.`)

  const xs = usable.map(p => Math.log(daysSinceGenesis(p.date)))
  const ys = usable.map(p => Math.log(p.price))
  const n = xs.length
  const xbar = xs.reduce((a, b) => a + b, 0) / n
  const ybar = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0
  for (let i = 0; i < n; i++) { sxy += (xs[i]! - xbar) * (ys[i]! - ybar); sxx += (xs[i]! - xbar) ** 2 }
  const beta = sxy / sxx
  const lnKMedian = ybar - beta * xbar

  const resid = ys.map((y, i) => y - (lnKMedian + beta * xs[i]!))
  const sortedResid = [...resid].sort((a, b) => a - b)
  const residualStd = Math.sqrt(resid.reduce((a, r) => a + r * r, 0) / n)

  let ssr = 0, sst = 0
  for (let i = 0; i < n; i++) { ssr += resid[i]! ** 2; sst += (ys[i]! - ybar) ** 2 }
  const r2 = sst > 0 ? 1 - ssr / sst : 0

  const bands = quantiles
    .map(q => ({ quantile: q, lnK: lnKMedian + quantileOf(sortedResid, q) }))
    .sort((a, b) => a.quantile - b.quantile)

  return { beta, bands, r2, residualStd, n }
}

function lnKFor(fit: PowerLawFit, quantile: number): number {
  const band = fit.bands.find(b => b.quantile === quantile)
  if (band) return band.lnK
  // Interpolate between nearest fitted bands; clamp to the extremes.
  const sorted = [...fit.bands].sort((a, b) => a.quantile - b.quantile)
  const first = sorted[0]!, last = sorted[sorted.length - 1]!
  if (quantile <= first.quantile) return first.lnK
  if (quantile >= last.quantile) return last.lnK
  for (let i = 0; i < sorted.length - 1; i++) {
    const lo = sorted[i]!, hi = sorted[i + 1]!
    if (quantile >= lo.quantile && quantile <= hi.quantile) {
      const frac = (quantile - lo.quantile) / (hi.quantile - lo.quantile)
      return lo.lnK * (1 - frac) + hi.lnK * frac
    }
  }
  return last.lnK
}

/** Trend price on the given band at a date. */
export function trendPriceAt(fit: PowerLawFit, date: string, quantile = 0.5): number {
  const t = daysSinceGenesis(date)
  if (t <= 0) return 0
  return Math.exp(lnKFor(fit, quantile) + fit.beta * Math.log(t))
}

/**
 * Implied instantaneous annual growth rate of any band at a date: beta / tYears.
 * Shared by all bands (parallel slopes). This is the power law's answer to
 * "what CAGR should I assume?" — it declines with time.
 */
export function impliedAnnualGrowth(fit: PowerLawFit, date: string): number {
  const tYears = daysSinceGenesis(date) / 365.25
  return tYears > 0 ? fit.beta / tYears : 0
}

/**
 * Monthly log-growth rate for projecting a band forward from `date`:
 * d ln(price)/dt = beta / tDays, so over one month (1/12 year) the log step is
 * beta * ln(1 + (365.25/12) / tDays). Using the exact log ratio keeps the
 * projection exactly ON the band rather than drifting via linearisation.
 */
export function monthlyLogStep(fit: PowerLawFit, date: string): number {
  const t = daysSinceGenesis(date)
  if (t <= 0) return 0
  return fit.beta * Math.log(1 + (365.25 / 12) / t)
}
