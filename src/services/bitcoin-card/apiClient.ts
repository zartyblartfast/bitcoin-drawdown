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

import type { Currency, PriceData, MeanReversionIndex, BitcoinRisk } from './types.js'

const API_BASE = (import.meta.env?.VITE_BITCOIN_CARD_API ?? 'http://127.0.0.1:8787').replace(/\/$/, '')

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(`bitcoin-card API ${status}: ${message}`)
    this.status = status
  }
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
 */
export async function getPrice(currency: Currency = 'USD'): Promise<PriceData> {
  if (currency !== 'USD') {
    throw new ApiError(400, `currency ${currency} not yet exposed by the bitcoin-card API (USD only)`)
  }
  const summary = await getJson<{
    price: { currency: Currency; value: number; agreement: PriceData['agreement']; sources: unknown[] }
    generatedAt: string
  }>('/api/summary')
  const p = summary.price
  return {
    price: p.value,
    currency: p.currency,
    sources: [],
    agreement: p.agreement,
    fetchedAt: summary.generatedAt,
  }
}

/** Full BMRI (lite + full composite) from the bitcoin-card API. */
export async function getMeanReversionIndex(): Promise<MeanReversionIndex> {
  return getJson<MeanReversionIndex>('/api/bmri-comparison')
}

/** Bitcoin risk composite from the bitcoin-card API. */
export async function getBitcoinRisk(): Promise<BitcoinRisk> {
  return getJson<BitcoinRisk>('/api/bitcoin-risk')
}
