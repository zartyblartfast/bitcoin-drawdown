/**
 * Backtest harness — standalone CLI driver for the ARVA + BMRI drawdown engine.
 *
 * Reads the cached daily BMRI history (data/bmri_history.csv), resamples to
 * month-end, then runs the real engine (runDrawdown) over historical price/BMRI
 * paths starting at chosen cycle points. Supports sweeping the BMRI knob set.
 *
 * Run with Node's native TS stripping (no extra deps):
 *   node --experimental-strip-types src/engine/harness.ts
 *
 * For modelling/education only. Pure read of the cached CSV — no network.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { runDrawdown } from './simulator.ts'
import { computeCycleSignal, regimeFromBmri } from './cycleSignal.ts'
import { DEFAULT_CYCLE_CONFIG } from './types.ts'
import type { CycleConfig, DrawdownInput, CycleSignal } from './types.ts'
import { fitPowerLaw, trendPriceAt, monthlyLogStep, impliedAnnualGrowth, type PowerLawFit } from './powerLaw.ts'
import { deriveTimeline } from './timeline.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CSV_PATH = resolve(__dirname, '../../data/bmri_history.csv')

interface DailyPoint { date: string; price: number; bmri: number }
interface MonthPoint { ym: string; year: number; month: number; price: number; bmri: number }

/** Load the daily cache. */
function loadDaily(): DailyPoint[] {
  const text = readFileSync(CSV_PATH, 'utf8')
  const lines = text.trim().split('\n').slice(1) // drop header
  const out: DailyPoint[] = []
  for (const line of lines) {
    const [date, price, bmri] = line.split(',')
    if (!date || !price || !bmri) continue
    out.push({ date, price: Number(price), bmri: Number(bmri) })
  }
  return out
}

/** Resample daily → month-end (last observation in each calendar month). */
function toMonthly(daily: DailyPoint[]): MonthPoint[] {
  const byMonth = new Map<string, DailyPoint>()
  for (const d of daily) {
    const ym = d.date.slice(0, 7) // YYYY-MM
    byMonth.set(ym, d) // last one wins = month-end
  }
  const out: MonthPoint[] = []
  for (const [ym, d] of byMonth) {
    out.push({ ym, year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)), price: d.price, bmri: d.bmri })
  }
  out.sort((a, b) => a.ym.localeCompare(b.ym))
  return out
}

/** Run one historical scenario starting at a given month index, return summary metrics. */
function runScenario(
  monthly: MonthPoint[],
  startIdx: number,
  baseInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'>,
  config: CycleConfig,
) {
  const start = monthly[startIdx]
  if (!start) return null
  const init = start.ym // "YYYY-MM"
  // Historical replay with NO pre-initiation stage: preInitiationDate = initiation.
  const input: DrawdownInput = { ...baseInput, preInitiationDate: init, initiationDate: init }

  // Drawdown horizon from the two-stage timeline (initiation → planningAge).
  const horizon = deriveTimeline(input).drawdownMonths
  const slice = monthly.slice(startIdx, startIdx + horizon)
  if (slice.length < horizon) return null // not enough forward data

  const prices = slice.map(m => m.price)

  // BMRI lookup keyed by year-month, mapped to a cycle signal.
  const sigByYm = new Map<string, CycleSignal>()
  for (const m of slice) {
    sigByYm.set(m.ym, computeCycleSignal(m.bmri, 'neutral', config))
  }
  const signalFn = (year: number, month: number): CycleSignal => {
    const ym = `${year}-${String(month).padStart(2, '0')}`
    return sigByYm.get(ym) ?? computeCycleSignal(50, 'neutral', config)
  }

  const result = runDrawdown(input, prices, signalFn)
  const s = result.summary

  // Pause / income-gap metrics
  const rows = result.rows
  const pausedMonths = rows.filter(r => r.actualBtc === 0).length
  // Longest consecutive run of paused months
  let longestPause = 0, cur = 0
  for (const r of rows) {
    if (r.actualBtc === 0) { cur++; longestPause = Math.max(longestPause, cur) } else cur = 0
  }
  const cvOf = (arr: number[]): number => {
    if (!arr.length) return 0
    const m = arr.reduce((a, b) => a + b, 0) / arr.length
    if (m <= 0) return 0
    const v = arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length
    return Math.sqrt(v) / m
  }

  // USD income CV — conflates algorithm swings with the BTC price trend (kept for reference).
  const usdIncomes = rows.filter(r => r.actualFiat > 0).map(r => r.actualFiat)
  const cvUsd = cvOf(usdIncomes)

  // BTC-denominated income CV — strips out the USD price trend entirely. This is the
  // TRUE measure of how steady the *algorithm* makes withdrawals in coin terms.
  const btcIncomes = rows.filter(r => r.actualBtc > 0).map(r => r.actualBtc)
  const cvBtc = cvOf(btcIncomes)

  // Month-over-month % change in USD income (volatility a retiree actually feels).
  // Exclude any transition that touches a pause month (actualFiat == 0) — a $1->$200
  // jump out of a pause reads as +20000% and swamps the metric. We measure the felt
  // volatility of NON-paused income only; pauses are captured separately by pausedMonths.
  const momChanges: number[] = []
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1]!.actualFiat, cur = rows[i]!.actualFiat
    if (prev > 0 && cur > 0) momChanges.push(Math.abs(cur - prev) / prev)
  }
  const avgMomPct = momChanges.length ? momChanges.reduce((a, b) => a + b, 0) / momChanges.length : 0

  return {
    startYm: init,
    startRegime: regimeFromBmri(start.bmri),
    survives: s.survives,
    monthsRun: rows.length,
    horizon,
    finalBtc: s.finalBtcBalance,
    retentionBtc: s.retentionBtc,
    totalFiat: s.totalFiatWithdrawn,
    avgMonthly: s.avgMonthlyIncome,
    minMonthly: s.minMonthlyIncome,
    maxMonthly: s.maxMonthlyIncome,
    pausedMonths,
    longestPause,
    cvUsd,
    cvBtc,
    avgMomPct,
  }
}

/** Format a number with thousands separators, fixed dp. */
function fmt(n: number, dp = 0): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
}

function reportConfig(label: string, config: CycleConfig, monthly: MonthPoint[], baseInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'>, startYms: string[]) {
  console.log(`\n=== ${label} ===`)
  console.log('start    regime       surv  months  pause/long  avgInc/mo  minInc  maxInc   cvUSD  cvBTC  mom%  finalBTC')
  const summaries: ReturnType<typeof runScenario>[] = []
  for (const ym of startYms) {
    const idx = monthly.findIndex(m => m.ym === ym)
    if (idx < 0) { console.log(`${ym}  (not in data)`); continue }
    const r = runScenario(monthly, idx, baseInput, config)
    if (!r) { console.log(`${ym}  (insufficient forward data for full ${(baseInput.planningAge - baseInput.ageAtPreInitiation)}y horizon)`); continue }
    summaries.push(r)
    console.log(
      `${r.startYm}  ${r.startRegime.padEnd(11)}  ${r.survives ? 'YES ' : 'NO  '}  ` +
      `${String(r.monthsRun).padStart(3)}/${r.horizon}  ${String(r.pausedMonths).padStart(3)}/${String(r.longestPause).padStart(2)}     ` +
      `$${fmt(r.avgMonthly).padStart(8)}  $${fmt(r.minMonthly).padStart(6)}  $${fmt(r.maxMonthly).padStart(7)}  ` +
      `${(r.cvUsd * 100).toFixed(0).padStart(4)}%  ${(r.cvBtc * 100).toFixed(0).padStart(4)}%  ${(r.avgMomPct * 100).toFixed(0).padStart(3)}%  ${r.finalBtc.toFixed(4)}`
    )
  }
  const ok = summaries.filter(Boolean)
  if (ok.length) {
    const survRate = ok.filter(r => r!.survives).length / ok.length
    const avgPause = ok.reduce((a, r) => a + r!.longestPause, 0) / ok.length
    const avgCvUsd = ok.reduce((a, r) => a + r!.cvUsd, 0) / ok.length
    const avgCvBtc = ok.reduce((a, r) => a + r!.cvBtc, 0) / ok.length
    console.log(`-- survival ${(survRate * 100).toFixed(0)}% | avg longest pause ${avgPause.toFixed(1)}mo | avg cvUSD ${(avgCvUsd * 100).toFixed(0)}% | avg cvBTC ${(avgCvBtc * 100).toFixed(0)}% (algorithm-only)`)
  }
}

/**
 * Build a synthetic long-horizon monthly path by CYCLE-STITCHING real history onto an
 * explicit forward log-trend. Honest method:
 *   1. Fit the long-run log-price trend (CAGR) from the real data.
 *   2. Express each real month as its deviation from that fitted trend (the cycle shape).
 *   3. Re-lay those deviations on a NEW forward trend at `fwdCagr` (user-tunable, usually
 *      lower than history) to project `months` ahead. BMRI is carried from the real months.
 * The result preserves real cycle dynamics + real BMRI, but the secular slope is an
 * explicit, conservative assumption — not the unrepeatable historical moonshot.
 */
function buildStitchedPath(monthly: MonthPoint[], months: number, fwdCagr: number): MonthPoint[] {
  const n = monthly.length
  // Fit log-linear trend: ln(price) = a + b*t  (t in months)
  const xs = monthly.map((_, i) => i)
  const ys = monthly.map(m => Math.log(m.price))
  const xbar = xs.reduce((a, b) => a + b, 0) / n
  const ybar = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0
  for (let i = 0; i < n; i++) { sxy += (xs[i]! - xbar) * (ys[i]! - ybar); sxx += (xs[i]! - xbar) ** 2 }
  const b = sxy / sxx
  const a = ybar - b * xbar
  // Residual (cycle deviation) for each real month.
  const resid = monthly.map((m, i) => Math.log(m.price) - (a + b * i))

  // Forward trend: monthly log-growth from the chosen forward CAGR.
  const fwdMonthly = Math.log(1 + fwdCagr) / 12
  // Start the forward trend at the last real fitted-trend price so it joins smoothly.
  const startLogTrend = a + b * (n - 1)

  const out: MonthPoint[] = []
  let y = 2027, mo = 1
  // Phase-shift each wrap so we don't replay the SAME residual sequence (which parks the
  // synthetic path at one cycle's multi-year bottom repeatedly -> fake 4-year pauses).
  // Each time we wrap past the data length, advance the read offset by a prime-ish stride
  // so bottoms/tops land in different calendar positions on each pass.
  const stride = 17 // months; coprime-ish with 12 and with n to decorrelate wraps
  for (let i = 0; i < months; i++) {
    const lap = Math.floor(i / n)
    const idx = (i + lap * stride) % n
    const dev = resid[idx]!
    const bmri = monthly[idx]!.bmri
    const logPrice = startLogTrend + fwdMonthly * (i + 1) + dev
    out.push({ ym: `${y}-${String(mo).padStart(2, '0')}`, year: y, month: mo, price: Math.exp(logPrice), bmri })
    mo++; if (mo > 12) { mo = 1; y++ }
  }
  return out
}

/**
 * Build a synthetic long-horizon monthly path by CYCLE-STITCHING real history
 * onto a POWER-LAW corridor band. Same decomposition as buildStitchedPath
 * (real residuals = cycle shape, re-laid with phase-shifted wraps) but the
 * forward trend is the fitted power law:
 *   - Growth decays with time (beta/t) — no constant-CAGR assumption.
 *   - `band` picks the corridor level: 0.05 = the conservative floor the
 *     YouTube strategies use, 0.5 = median, 0.25 = "below median but not floor".
 *   - The stitched path starts at TODAY's band price; if spot sits above the
 *     chosen band this implies an immediate drop to the corridor level (a
 *     level assumption, surfaced in the report header).
 *   - Deviations are measured around the MEDIAN band then re-laid on the
 *     chosen band, preserving the real cycle amplitude in log space.
 */
function buildPowerLawPath(monthly: MonthPoint[], months: number, fit: PowerLawFit, band: number): MonthPoint[] {
  const n = monthly.length
  const resid = monthly.map(m => Math.log(m.price / trendPriceAt(fit, m.ym + '-15', 0.5)))
  const lastYm = monthly[n - 1]!.ym
  let logBand = Math.log(trendPriceAt(fit, lastYm + '-15', band))

  const out: MonthPoint[] = []
  let y = Number(lastYm.slice(0, 4)), mo = Number(lastYm.slice(5, 7))
  const stride = 17
  let cursor = `${lastYm}-15`
  for (let i = 0; i < months; i++) {
    const lap = Math.floor(i / n)
    const idx = (i + lap * stride) % n
    logBand += monthlyLogStep(fit, cursor)
    cursor = new Date(Date.parse(cursor) + (365.25 / 12) * 86_400_000).toISOString().slice(0, 10)
    mo++; if (mo > 12) { mo = 1; y++ }
    out.push({
      ym: `${y}-${String(mo).padStart(2, '0')}`,
      year: y, month: mo,
      price: Math.exp(logBand + resid[idx]!),
      bmri: monthly[idx]!.bmri,
    })
  }
  return out
}

/** Report a single long-horizon power-law run for one config + band. */
function reportPowerLaw(label: string, config: CycleConfig, path: MonthPoint[], baseInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'>, band: number) {
  const r = runScenario(path, 0, baseInput, config)
  if (!r) { console.log(`${label} @ p${(band * 100).toFixed(0)}: insufficient path length`); return }
  console.log(
    `${label.padEnd(14)} band p${String((band * 100).toFixed(0)).padStart(2)}   surv ${r.survives ? 'YES' : 'NO '}  ` +
    `${r.monthsRun}/${r.horizon}mo  pause ${r.pausedMonths}/${r.longestPause}  ` +
    `avg $${fmt(r.avgMonthly).padStart(7)}  min $${fmt(r.minMonthly).padStart(6)}  max $${fmt(r.maxMonthly).padStart(8)}  ` +
    `cvBTC ${(r.cvBtc * 100).toFixed(0)}%  finalBTC ${r.finalBtc.toFixed(4)}`
  )
}

/** Report a single long-horizon synthetic run for one config + forward CAGR. */
function reportStitched(label: string, config: CycleConfig, path: MonthPoint[], baseInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'>, fwdCagr: number) {
  const r = runScenario(path, 0, baseInput, config)
  if (!r) { console.log(`${label} @ ${(fwdCagr * 100).toFixed(0)}% CAGR: insufficient path length`); return }
  console.log(
    `${label.padEnd(14)} fwdCAGR ${String((fwdCagr * 100).toFixed(0)).padStart(3)}%  surv ${r.survives ? 'YES' : 'NO '}  ` +
    `${r.monthsRun}/${r.horizon}mo  pause ${r.pausedMonths}/${r.longestPause}  ` +
    `avg $${fmt(r.avgMonthly).padStart(7)}  min $${fmt(r.minMonthly).padStart(6)}  max $${fmt(r.maxMonthly).padStart(8)}  ` +
    `cvBTC ${(r.cvBtc * 100).toFixed(0)}%  finalBTC ${r.finalBtc.toFixed(4)}`
  )
}

// ── Main ──

const daily = loadDaily()
const monthly = toMonthly(daily)
console.log(`Loaded ${daily.length} daily rows -> ${monthly.length} monthly points (${monthly[0]?.ym} .. ${monthly[monthly.length - 1]?.ym})`)

// NOTE on horizon vs data: we have ~12 years of daily history (2014-06 .. 2026-06).
// A full 65->92 plan needs 27 years of forward data, which no window can supply.
// So for honest backtesting on REAL price/BMRI paths we use a horizon that fits the
// data: an 8-year plan (e.g. age 84 -> 92). This still spans a full bull/bear cycle
// from most start points and lets us see the ARVA + BMRI modulation under real cycles.
// (Longer 27y horizons require synthetic cycle-stitching or bootstrap — a later step.)
const baseInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'> = {
  ageAtPreInitiation: 84,
  planningAge: 92,         // 8-year horizon = 96 months, fits the data
  btcBalance: 1.0,
  retentionPct: 10,
  planningDiscountPct: 15,
}

// Historical cycle-start months (tops, bottoms, mid-cycle). With an 8y horizon,
// starts up to ~2018 get a full window; later starts run partial (surfaced as such).
const starts = [
  '2014-06', '2015-01', '2016-01', '2017-01', '2017-12',
  '2018-01', '2018-12',
]

// Knob sweep: vary the BMRI multiplier curve aggressiveness.
const conservative: CycleConfig = {
  ...DEFAULT_CYCLE_CONFIG,
  bmriMultiplierMap: { 0: 0.0, 15: 0.2, 30: 0.5, 50: 0.9, 70: 1.1, 85: 1.5, 95: 2.0 },
  maxMultiplier: 2.5,
}
const aggressive: CycleConfig = {
  ...DEFAULT_CYCLE_CONFIG,
  bmriMultiplierMap: { 0: 0.0, 15: 0.4, 30: 0.8, 50: 1.0, 70: 1.4, 85: 2.5, 95: 4.0 },
  maxMultiplier: 5.0,
}

// ASYMMETRIC "play-safe-at-the-bottom" config — the user's stated preference:
//   - Hard cut-off at low BMRI: pause entirely below ~20 (preserve coins through bears
//     for future growth; rely on other income streams during pauses).
//   - Gentle, not explosive, slope at the top (don't over-harvest spikes — ARVA already
//     spreads gains across the remaining horizon).
const asymmetric: CycleConfig = {
  ...DEFAULT_CYCLE_CONFIG,
  bmriMultiplierMap: {
    0: 0.0, 10: 0.0,   // very low BMRI → full pause (aggressive bear cut-off)
    20: 0.4,           // emerging from value → partial
    35: 0.8,
    50: 1.0,           // neutral → ARVA baseline
    70: 1.2,
    85: 1.5,           // top → modestly elevated, NOT explosive
    95: 1.8,
  },
  minMultiplier: 0.0,
  maxMultiplier: 2.0,
}

reportConfig('DEFAULT config', DEFAULT_CYCLE_CONFIG, monthly, baseInput, starts)
reportConfig('CONSERVATIVE config', conservative, monthly, baseInput, starts)
reportConfig('AGGRESSIVE config', aggressive, monthly, baseInput, starts)
reportConfig('ASYMMETRIC (play-safe-bottom)', asymmetric, monthly, baseInput, starts)

// ── Long-horizon synthetic test (cycle-stitched onto an explicit forward CAGR) ──
// Full 65->92 plan = 27y = 324 months. We test survival across a BAND of forward CAGR
// assumptions (pessimistic -> optimistic) so the result isn't hostage to one rosy trend.
console.log('\n=== LONG-HORIZON (synthetic cycle-stitched, full 65->92 = 27y) ===')
console.log('Method: real cycle shapes + real BMRI re-laid on an explicit forward CAGR.')
const longInput: Omit<DrawdownInput, 'initiationDate' | 'preInitiationDate'> = {
  ageAtPreInitiation: 65, planningAge: 92, btcBalance: 1.0, retentionPct: 10, planningDiscountPct: 15,
}
// Historical replay with no pre-initiation stage: horizon = planningAge − ageAtPreInitiation.
const horizonMonths = (longInput.planningAge - longInput.ageAtPreInitiation) * 12
const histCagr = (() => {
  const first = monthly[0]!.price, last = monthly[monthly.length - 1]!.price
  const years = monthly.length / 12
  return Math.pow(last / first, 1 / years) - 1
})()
console.log(`(historical fitted CAGR over data window ~ ${(histCagr * 100).toFixed(0)}%/yr — clearly not sustainable for 27y; we test lower.)`)
for (const fwdCagr of [0.0, 0.05, 0.10, 0.20, 0.30]) {
  const path = buildStitchedPath(monthly, horizonMonths, fwdCagr)
  reportStitched('ASYMMETRIC', asymmetric, path, longInput, fwdCagr)
}

// ── Long-horizon POWER-LAW corridor test ──
// Same engine + cycle stitching, but the forward trend is the fitted power law.
// Growth decays with time (beta/t); the band selects corridor level, not slope.
// p5 = the conservative "ride the corridor floor" assumption (spot currently
// sits ~at the p5 band, so it starts near current price); p50 = median trend.
console.log('\n=== LONG-HORIZON POWER-LAW (cycle-stitched onto corridor bands, 65->92 = 27y) ===')
const plFit = fitPowerLaw(daily.map(d => ({ date: d.date, price: d.price })), [0.05, 0.25, 0.5, 0.75, 0.95])
const lastDaily = daily[daily.length - 1]!
console.log(`Power-law fit: beta=${plFit.beta.toFixed(2)}  R2=${plFit.r2.toFixed(3)}  n=${plFit.n} (daily)`)
console.log(`Implied band growth (beta/t): now ${(impliedAnnualGrowth(plFit, lastDaily.date) * 100).toFixed(1)}%/yr, ` +
  `+10y ${(impliedAnnualGrowth(plFit, '2036-06-15') * 100).toFixed(1)}%/yr, +25y ${(impliedAnnualGrowth(plFit, '2051-06-15') * 100).toFixed(1)}%/yr`)
const p5now = trendPriceAt(plFit, lastDaily.date, 0.05)
const p50now = trendPriceAt(plFit, lastDaily.date, 0.5)
console.log(`Corridor now: p5 $${Math.round(p5now).toLocaleString('en-US')} | p50 $${Math.round(p50now).toLocaleString('en-US')} | spot $${Math.round(lastDaily.price).toLocaleString('en-US')} (${(100 * lastDaily.price / p50now).toFixed(0)}% of median)`)
console.log('NOTE: paths start at the band level TODAY; if spot is above the band this implies an immediate move to the corridor level.')
for (const band of [0.05, 0.25, 0.5]) {
  const path = buildPowerLawPath(monthly, horizonMonths, plFit, band)
  reportPowerLaw('ASYMMETRIC', asymmetric, path, longInput, band)
}
