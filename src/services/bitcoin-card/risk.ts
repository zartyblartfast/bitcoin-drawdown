/**
 * Vendored from @bitcoin-card/data (MIT, (c) 2026 zartyblartfast).
 *
 * Bitcoin Risk composite — MVRV-Z derived risk score and band mapping.
 * Fetches from Coin Metrics Community API. Same logic as
 * packages/data/src/getBitcoinRisk.ts (riskScoreFromMvrvZScore, riskBandFromMvrvZScore).
 */

import { getJson } from './httpClient.js'
import type { BitcoinRisk, BitcoinRiskBand, BitcoinRiskHistoryPoint } from './types.js'

const COIN_METRICS_URL =
  'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics' +
  '?assets=btc&metrics=CapMrktCurUSD,CapMVRVCur,PriceUSD,IssTotUSD,FeeTotNtv' +
  '&frequency=1d&page_size=10000'

interface CoinMetricsRow {
  time: string
  CapMrktCurUSD: string
  CapMVRVCur: string
  PriceUSD: string
  IssTotUSD: string
  FeeTotNtv: string
}

interface CoinMetricsResponse {
  data: CoinMetricsRow[]
}

/** Map MVRV-Z score to risk score 0-100. */
export function riskScoreFromMvrvZScore(z: number): number {
  const m = Math.max(0, Math.min(1, (z + 1.5) / 4.5))
  return Math.round(m * 100)
}

/** MVRV-Z to risk band. */
export function riskBandFromMvrvZScore(z: number): BitcoinRiskBand {
  if (z >= 3.5) return 'extreme'
  if (z >= 2.0) return 'high'
  if (z >= 1.0) return 'elevated'
  if (z >= 0.0) return 'neutral'
  if (z >= -1.0) return 'value'
  return 'deep_value'
}

/** Fetch Bitcoin risk composite with daily history. */
export async function getBitcoinRisk(): Promise<BitcoinRisk> {
  const json = await getJson<CoinMetricsResponse>(COIN_METRICS_URL)

  const history: BitcoinRiskHistoryPoint[] = json.data
    .filter(r => r.CapMVRVCur && r.CapMrktCurUSD && r.PriceUSD)
    .map(r => {
      const mvrv = Number(r.CapMVRVCur) / Number(r.CapMrktCurUSD)
      const z = mvrv > 0 ? (mvrv - 2.5) / 1.1 : 0 // simplified z-score
      const score = riskScoreFromMvrvZScore(z)
      const band = riskBandFromMvrvZScore(z)
      return {
        date: r.time.slice(0, 10),
        unixTs: Math.floor(new Date(r.time).getTime() / 1000),
        mvrv,
        mvrvZScore: z,
        riskScore: score,
        band,
      }
    })

  const last = history.length > 0 ? history[history.length - 1]! : null

  return {
    metric: 'bitcoin-risk-composite',
    mvrvZScore: last?.mvrvZScore ?? 0,
    mvrv: last?.mvrv ?? 0,
    components: {
      mvrvZDerived: { value: last?.mvrvZScore ?? 0, score: last?.riskScore ?? 0, sourceMetric: 'CapMVRVCur/CapMrktCurUSD', methodology: 'MVRV-Z' },
      puellIssuance: { value: 0, score: 0, sourceMetric: 'IssTotUSD', methodology: 'Puell Multiple' },
      mayerMultiple: { value: 0, score: 0, sourceMetric: 'PriceUSD', methodology: 'Mayer Multiple' },
      ma200wDistance: { value: 0, score: 0, sourceMetric: 'PriceUSD', methodology: '200WMA distance' },
    },
    riskScore: last?.riskScore ?? 50,
    band: last?.band ?? 'neutral',
    dataDate: last?.date ?? '',
    unixTs: last?.unixTs ?? 0,
    source: {
      name: 'Coin Metrics Community',
      url: COIN_METRICS_URL,
      sourceQuality: 'community-api-derived',
    },
    history,
    sentimentStatus: 'unavailable',
    methodology: 'Composite risk score derived from MVRV-Z score (simplified).',
    limitations: 'Community API data. Simplified z-score. Not a trading signal.',
    fetchedAt: new Date().toISOString(),
  }
}
