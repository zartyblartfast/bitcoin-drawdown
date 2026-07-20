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

/** Development-only fallback using the checked-out month-end cache. */
async function getOfflineHistory(): Promise<MeanReversionIndex> {
  if (!import.meta.env.DEV) throw new Error('Offline Bitcoin data is only available in development.')
  const response = await fetch('/data/bmri_history.csv')
  if (!response.ok) throw new Error(`Cached BMRI history unavailable (${response.status}).`)

  const monthEnd = new Map<string, { date: string; price: number; liteIndex: number }>()
  for (const line of (await response.text()).trim().split(/\r?\n/).slice(1)) {
    const [date, priceText, bmriText] = line.split(',')
    const price = Number(priceText)
    const liteIndex = Number(bmriText)
    if (!date || !Number.isFinite(price) || !Number.isFinite(liteIndex)) continue
    monthEnd.set(date.slice(0, 7), { date, price, liteIndex })
  }

  const history = [...monthEnd.values()].sort((a, b) => a.date.localeCompare(b.date)).map(point => ({
    date: point.date,
    price: point.price,
    fullIndex: point.liteIndex,
    liteIndex: point.liteIndex,
    difference: 0,
  }))
  const latest = history[history.length - 1]
  if (!latest) throw new Error('Cached BMRI history contained no usable rows.')

  return {
    source: {
      full: 'Local cached BMRI history',
      url: '/data/bmri_history.csv',
      note: 'Development fallback; month-end observations from the checked-out cache.',
      sourceQuality: 'lite-fallback',
    },
    methodology: {
      lite: 'Cached BMRI lite index supplied by the development fixture.',
      liteAnchors: ['cached BMRI'],
      fullAnchors: [],
    },
    latest: { ...latest, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: history.length, recentMeanAbsoluteError: 0, allDays: history.length, allMeanAbsoluteError: 0 },
    history,
    fetchedAt: new Date().toISOString(),
  }
}

async function getOfflinePrice(): Promise<PriceData> {
  const history = await getOfflineHistory()
  return { price: history.latest.price, currency: 'USD', sources: [], agreement: 'single-source', fetchedAt: history.fetchedAt }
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
  let summary: {
    price: { currency: Currency; value: number; agreement: PriceData['agreement']; sources: unknown[] }
    generatedAt: string
  }
  try {
    summary = await getJson('/api/summary')
  } catch (error) {
    if (!import.meta.env.DEV) throw error
    return getOfflinePrice()
  }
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
  try {
    return await getJson<MeanReversionIndex>('/api/bmri-comparison')
  } catch (error) {
    if (!import.meta.env.DEV) throw error
    return getOfflineHistory()
  }
}

/** Bitcoin risk composite from the bitcoin-card API. */
export async function getBitcoinRisk(): Promise<BitcoinRisk> {
  return getJson<BitcoinRisk>('/api/bitcoin-risk')
}
