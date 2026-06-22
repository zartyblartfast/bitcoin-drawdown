/**
 * Vendored from @bitcoin-card/data (MIT, (c) 2026 zartyblartfast).
 *
 * BTC spot price via Coinbase + Kraken cross-source verification.
 * Same endpoints and parser logic as packages/data/src/getPrice.ts.
 */

import { getJson } from './httpClient.js'
import type { Currency, PriceData, SourceResult } from './types.js'

interface CoinbaseSpot {
  data: { base: string; currency: string; amount: string }
}

interface KrakenTickerResult {
  result: Record<string, { c: [string, string] }>
}

const KRAKEN_PAIRS: Record<Currency, string> = {
  USD: 'XXBTZUSD',
  EUR: 'XXBTZEUR',
  GBP: 'XXBTZGBP',
}

async function fromCoinbase(currency: Currency): Promise<SourceResult<number>> {
  const url = `https://api.coinbase.com/v2/prices/BTC-${currency}/spot`
  const json = await getJson<CoinbaseSpot>(url)
  return {
    source: 'Coinbase',
    value: Number(json.data.amount),
    fetchedAt: new Date().toISOString(),
  }
}

async function fromKraken(currency: Currency): Promise<SourceResult<number>> {
  const pair = KRAKEN_PAIRS[currency]
  const url = `https://api.kraken.com/0/public/Ticker?pair=${pair}`
  const json = await getJson<KrakenTickerResult>(url)
  const price = Number(Object.values(json.result)[0]!.c[0])
  return {
    source: 'Kraken',
    value: price,
    fetchedAt: new Date().toISOString(),
  }
}

/** Current BTC spot price, cross-sourced from Coinbase + Kraken. */
export async function getPrice(currency: Currency): Promise<PriceData> {
  const results = await Promise.allSettled([fromCoinbase(currency), fromKraken(currency)])
  const sources: SourceResult<number>[] = []
  for (const r of results) {
    if (r.status === 'fulfilled') sources.push(r.value)
  }

  if (sources.length === 0) throw new Error('All BTC price sources failed')

  const prices = sources.map(s => s.value)
  const avg = prices.reduce((a, b) => a + b, 0) / prices.length

  return {
    price: avg,
    currency,
    sources,
    agreement: sources.length > 1 ? 'verified' : 'single-source',
    fetchedAt: new Date().toISOString(),
  }
}
