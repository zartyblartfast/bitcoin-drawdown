/**
 * Vendored from @bitcoin-card/data (MIT, (c) 2026 zartyblartfast).
 * Simplified — plain TS interfaces, no zod runtime validation. The full
 * package at ../inspect-repos/bitcoin-card/packages/data/ has zod schemas
 * and cross-source verification. We keep the same data shapes.
 */

export type Currency = 'USD' | 'EUR' | 'GBP'

export interface SourceResult<T> {
  source: string
  value: T
  fetchedAt: string
}

export interface PriceData {
  price: number
  currency: Currency
  sources: SourceResult<number>[]
  agreement: 'verified' | 'disputed' | 'single-source'
  fetchedAt: string
}

export type MeanReversionSourceQuality = 'public-chart-scrape' | 'lite-fallback' | 'api' | 'community-api-derived'

export interface MeanReversionHistoryPoint {
  date: string
  price: number
  fullIndex: number
  liteIndex: number
  difference: number
}

export interface MeanReversionLatest extends MeanReversionHistoryPoint {
  liteComponents: Record<string, number | null>
  fullAnchors: { name: string; value: number | null }[]
  fastIndex?: number | null
  slowIndex?: number | null
  floorIndex?: number | null
  ceilingIndex?: number | null
  indexSpread?: number | null
}

export interface MeanReversionIndex {
  source: {
    full: string
    url: string
    note: string
    sourceQuality: MeanReversionSourceQuality
  }
  methodology: {
    lite: string
    liteAnchors: string[]
    fullAnchors: string[]
  }
  latest: MeanReversionLatest
  stats: {
    recentDays: number
    recentMeanAbsoluteError: number | null
    allDays: number
    allMeanAbsoluteError: number | null
  }
  history: MeanReversionHistoryPoint[]
  fetchedAt: string
}

/** The API client's validated live-data contract; engine fixtures need not include these fields. */
export interface LiveMeanReversionIndex extends MeanReversionIndex {
  generatedAt: string
  dataDate: string
  historyStartDate: string
  historyLength: number
}

export type BitcoinRiskBand =
  | 'deep_value' | 'value' | 'neutral' | 'elevated' | 'high' | 'extreme'

export type BitcoinRiskSourceQuality = 'community-api-derived'
export type BitcoinSentimentSourceQuality = 'free-api-attribution-required'

export interface BitcoinRiskComponent {
  value: number
  score: number
  sourceMetric: string
  methodology: string
}

export interface BitcoinRiskComponents {
  mvrvZDerived: BitcoinRiskComponent
  puellIssuance: BitcoinRiskComponent
  mayerMultiple: BitcoinRiskComponent
  ma200wDistance: BitcoinRiskComponent
}

export interface BitcoinSentiment {
  metric: 'crypto-fear-and-greed'
  value: number
  classification: string
  dataDate: string
  unixTs: number
  source: { name: string; url: string; sourceQuality: BitcoinSentimentSourceQuality }
  methodology: string
  limitations: string
}

export interface BitcoinRiskHistoryPoint {
  date: string
  unixTs: number
  mvrv: number
  mvrvZScore: number
  riskScore: number
  band: BitcoinRiskBand
}

export interface BitcoinRisk {
  metric: 'bitcoin-risk-composite'
  mvrvZScore: number
  mvrv: number
  components: BitcoinRiskComponents
  riskScore: number
  band: BitcoinRiskBand
  dataDate: string
  unixTs: number
  source: { name: string; url: string; sourceQuality: BitcoinRiskSourceQuality }
  history: BitcoinRiskHistoryPoint[]
  sentiment?: BitcoinSentiment
  sentimentStatus: 'available' | 'unavailable'
  methodology: string
  limitations: string
  fetchedAt: string
}

export type DcaMeanReversionZone =
  | 'deep_value' | 'value' | 'neutral' | 'warm' | 'expensive' | 'overheated'
