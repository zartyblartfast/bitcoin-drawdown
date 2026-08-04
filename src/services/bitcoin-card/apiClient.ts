/**
 * bitcoin-card API client — the ONLY source of Bitcoin metrics for this app.
 *
 * All Bitcoin metrics (price, BMRI, risk) come from the bitcoin-card HTTP API
 * (the `@bitcoin-card/data` layer exposed by examples/bitcoin-card-dashboard/server.mjs,
 * or any deployment of it). This app does NOT scrape Checkonchain or call
 * Coinbase/Kraken/Coin Metrics directly — that logic lives in the bitcoin-card
 * package, which is the single source of truth.
 *
 * Configure the base URL with VITE_BITCOIN_CARD_API (defaults to the local
 * dashboard server at http://127.0.0.1:8787).
 */

import type { Currency, PriceData, LiveMeanReversionIndex, BitcoinRisk } from './types.js'

const API_BASE = (import.meta.env?.VITE_BITCOIN_CARD_API ?? 'http://127.0.0.1:8787').replace(/\/$/, '')

const SPOT_MAX_AGE_MS = 15 * 60 * 1000
const BMRI_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

function assertFreshTimestamp(label: string, value: unknown, maxAgeMs: number, now = Date.now()): asserts value is string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error(`${label} timestamp is missing or invalid`)
  const ageMs = now - Date.parse(value)
  if (ageMs > maxAgeMs) throw new Error(`${label} is stale`)
  if (ageMs < -5 * 60 * 1000) throw new Error(`${label} timestamp is implausibly in the future`)
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(`bitcoin-card API ${status}: ${message}`)
    this.status = status
  }
}

/**
 * User-actionable message for a failed live-data fetch. The app deliberately
 * has NO stale-data fallback: a silently outdated cache previously caused
 * confusing behaviour changes (window sets shift with fresh BMRI history), so
 * a dead API must be loud, not quiet. The message tells the user exactly how
 * to bring the live source back.
 */
function liveDataUnavailable(detail: unknown): Error {
  const reason = detail instanceof Error ? detail.message : String(detail)
  return new ApiError(
    0,
    `Live Bitcoin data is unavailable (${reason}).\n` +
    `The app only shows live data — there is no cached fallback by design.\n` +
    `To fix: start the bitcoin-card API server (expected at ${API_BASE}):\n` +
    `  cd ~/bitcoin-card/examples/bitcoin-card-dashboard && node server.mjs\n` +
    `Then click Retry.`,
  )
}

async function getJson<T>(path: string, timeoutMs = 20_000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal })
    if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => res.statusText))
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Current BTC spot price from the bitcoin-card API (cross-sourced, verified upstream).
 * The dashboard `/api/summary` endpoint returns a USD price block; for other
 * currencies the API must expose them — USD is the supported path today.
 *
 * No cached fallback: a failure here must surface as an actionable error.
 */
export async function getPrice(currency: Currency = 'USD'): Promise<PriceData> {
  if (currency !== 'USD') {
    throw new ApiError(400, `currency ${currency} not yet exposed by the bitcoin-card API (USD only)`)
  }
  let summary: {
    price: { currency: Currency; sourceQuality: 'cross-source-spot'; value: number; agreement: PriceData['agreement']; sources: unknown[] }
    generatedAt: string
  }
  try {
    summary = await getJson('/api/summary')
  } catch (error) {
    throw liveDataUnavailable(error)
  }
  const p = summary.price
  try {
    if (!Number.isFinite(p?.value) || p.value <= 0 || p.currency !== 'USD' || p.sourceQuality !== 'cross-source-spot') throw new Error('spot price is missing or invalid')
    assertFreshTimestamp('spot price data', summary.generatedAt, SPOT_MAX_AGE_MS)
  } catch (error) {
    throw liveDataUnavailable(error)
  }
  return {
    price: p.value,
    currency: p.currency,
    sources: [],
    agreement: p.agreement,
    fetchedAt: summary.generatedAt,
  }
}

/** Independent BMRI-lite from Coin Metrics via bitcoin-card. No cached fallback — failures throw. */
export async function getMeanReversionIndex(): Promise<LiveMeanReversionIndex> {
  try {
    const value = await getJson<unknown>('/api/bmri-lite/history')
    if (!value || typeof value !== 'object') throw new Error('Independent BMRI-lite response is invalid')
    const data = value as Record<string, unknown>
    const source = data.source as Record<string, unknown> | undefined
    const history = data.history
    const latest = data.latest as Record<string, unknown> | undefined
    if (source?.sourceQuality !== 'community-api-derived' || !Array.isArray(history) || history.length === 0 || data.historyLength !== history.length || !latest) {
      throw new Error('Independent BMRI-lite response is invalid or inconsistent')
    }
    const finalPoint = history.at(-1) as Record<string, unknown>
    const firstPoint = history[0] as Record<string, unknown>
    if (latest.date !== finalPoint?.date || latest.liteIndex !== finalPoint?.liteIndex || data.dataDate !== finalPoint?.date || data.historyStartDate !== firstPoint?.date || !Number.isFinite(finalPoint?.liteIndex)) {
      throw new Error('Independent BMRI-lite response has invalid history start or inconsistent latest metadata')
    }
    assertFreshTimestamp('BMRI API response', data.generatedAt, SPOT_MAX_AGE_MS)
    assertFreshTimestamp('BMRI latest data', data.dataDate, BMRI_MAX_AGE_MS)
    return data as unknown as LiveMeanReversionIndex
  } catch (error) {
    throw liveDataUnavailable(error)
  }
}

/** Bitcoin risk composite from the bitcoin-card API. */
export async function getBitcoinRisk(): Promise<BitcoinRisk> {
  return getJson<BitcoinRisk>('/api/bitcoin-risk')
}
