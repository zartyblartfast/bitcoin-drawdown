import { describe, it, expect } from 'vitest'
import { fitPowerLaw, trendPriceAt, impliedAnnualGrowth, monthlyLogStep, type PowerLawPoint } from '../powerLaw.ts'

/** Generate synthetic data exactly on price = k * t^beta (t in days since genesis). */
function synthetic(beta: number, k: number, years: number, noise = 0): PowerLawPoint[] {
  const points: PowerLawPoint[] = []
  const genesis = Date.UTC(2009, 0, 3)
  const days = Math.floor(years * 365.25)
  let seed = 42
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let d = 30; d < days; d += 7) {
    const t = d
    const jitter = noise > 0 ? Math.exp((rand() - 0.5) * 2 * noise) : 1
    points.push({
      date: new Date(genesis + d * 86_400_000).toISOString().slice(0, 10),
      price: k * Math.pow(t, beta) * jitter,
    })
  }
  return points
}

describe('fitPowerLaw', () => {
  it('recovers beta on noiseless synthetic power-law data', () => {
    const fit = fitPowerLaw(synthetic(5.8, 1e-17, 12), [0.05, 0.5, 0.95])
    expect(fit.beta).toBeCloseTo(5.8, 1)
    expect(fit.r2).toBeGreaterThan(0.999)
  })

  it('places the median band through the data and outer bands around it', () => {
    const fit = fitPowerLaw(synthetic(5.8, 1e-17, 12, 0.35), [0.05, 0.5, 0.95])
    const date = '2020-01-01'
    const p5 = trendPriceAt(fit, date, 0.05)
    const p50 = trendPriceAt(fit, date, 0.5)
    const p95 = trendPriceAt(fit, date, 0.95)
    expect(p5).toBeLessThan(p50)
    expect(p50).toBeLessThan(p95)
    // Parallel bands: ratio of band prices is constant across dates.
    const ratio1 = p95 / p50
    const p95b = trendPriceAt(fit, '2024-06-01', 0.95)
    const p50b = trendPriceAt(fit, '2024-06-01', 0.5)
    expect(p95b / p50b).toBeCloseTo(ratio1, 6)
  })

  it('rejects tiny datasets', () => {
    expect(() => fitPowerLaw(synthetic(5, 1e-17, 1.2))).toThrow(/24 usable/)
  })
})

describe('impliedAnnualGrowth', () => {
  it('decays with time as beta/t', () => {
    const fit = fitPowerLaw(synthetic(5.8, 1e-17, 12))
    const g2020 = impliedAnnualGrowth(fit, '2020-01-01')
    const g2026 = impliedAnnualGrowth(fit, '2026-01-01')
    expect(g2020).toBeGreaterThan(g2026)
    // beta/tYears at 2026-01-01 ~= 5.8 / 17.0
    expect(g2026).toBeCloseTo(5.8 / 17.0, 1)
  })
})

describe('monthlyLogStep', () => {
  it('keeps a projected point exactly on the band', () => {
    const fit = fitPowerLaw(synthetic(5.8, 1e-17, 12))
    const start = '2026-06-30'
    const p0 = trendPriceAt(fit, start, 0.05)
    // Step forward one month along the band.
    const genesis = Date.UTC(2009, 0, 3)
    const t0 = (Date.parse(start) - genesis) / 86_400_000
    const next = new Date(genesis + (t0 + 365.25 / 12) * 86_400_000).toISOString().slice(0, 10)
    const projected = p0 * Math.exp(monthlyLogStep(fit, start))
    const onBand = trendPriceAt(fit, next, 0.05)
    expect(projected / onBand).toBeCloseTo(1, 3)
  })
})
