/**
 * Vendored from @bitcoin-card/data (MIT, (c) 2026 zartyblartfast).
 *
 * Bitcoin Mean Reversion Index (BMRI) — scrapes Checkonchain's public Plotly chart
 * and extracts daily history with price and index values. Same parser logic as
 * packages/data/src/getMeanReversionIndex.ts.
 *
 * NOTE: this is a public-chart-scrape, not an official API. It may break if the
 * Checkonchain page format changes. The sourceQuality field carries this caveat.
 */

import type {
  MeanReversionIndex, MeanReversionHistoryPoint, MeanReversionLatest,
} from './types.js'

const BMRI_URL =
  'https://charts.checkonchain.com/btconchain/pricing/meanreversion_index/meanreversion_index_light.html'

/** Decode a Plotly base64-encoded number array. */
function decodePlotlyArray(encoded: string): number[] {
  const raw = atob(encoded)
  const buf = new Float64Array(raw.length)
  // Plotly encodes float64 arrays as base64 of the raw bytes.
  for (let i = 0; i < raw.length; i++) {
    // Reconstruct: read each char as a byte, pack into Float64Array
    ;(buf as unknown as Uint8Array)[i] = raw.charCodeAt(i)
  }
  return Array.from(buf)
}

/** Crude regex-based extraction of Plotly trace data from the HTML page. */
function parsePlotlyHtml(html: string): {
  dates: string[]
  prices: number[]
  fullIndexes: number[]
  liteIndexes: number[]
} {
  // Find the Plotly.newPlot call and extract the x/y data arrays.
  // This is fragile — if Checkonchain changes their chart format, it breaks.
  const dateMatch = html.match(/x:\s*\[([^\]]+)\]/)
  const xValues = dateMatch ? dateMatch[1].split(',').map(s => s.trim().replace(/['"]/g, '')) : []

  // Try to find the trace data. Plotly uses base64-encoded float64 arrays.
  const b64Matches = html.match(/"b64":"([A-Za-z0-9+/=]+)"/g)
  const decoded: number[][] = []
  if (b64Matches) {
    for (const m of b64Matches.slice(0, 4)) {
      const b64 = m.match(/"b64":"([^"]+)"/)?.[1]
      if (b64) {
        try {
          decoded.push(decodePlotlyArray(b64))
        } catch { /* skip malformed */ }
      }
    }
  }

  // Map decoded arrays to price, fullIndex, liteIndex based on position.
  // Trace order in the BMRI chart: [prices, fullIndex, liteIndex, ...]
  const prices = decoded[0] ?? []
  const fullIndexes = decoded[1] ?? []
  const liteIndexes = decoded[2] ?? []

  return { dates: xValues, prices, fullIndexes, liteIndexes }
}

/**
 * Fetch and parse the BMRI from Checkonchain's public chart.
 * Returns full history with {date, price, fullIndex, liteIndex, difference}.
 */
export async function getMeanReversionIndex(): Promise<MeanReversionIndex> {
  const html = await fetch(BMRI_URL, {
    headers: { 'user-agent': 'bitcoin-drawdown/0.1' },
  }).then(r => {
    if (!r.ok) throw new Error(`Checkonchain BMRI fetch failed: ${r.status}`)
    return r.text()
  })

  const { dates, prices, fullIndexes, liteIndexes } = parsePlotlyHtml(html)

  const history: MeanReversionHistoryPoint[] = []
  const len = Math.min(dates.length, prices.length, fullIndexes.length, liteIndexes.length)
  for (let i = 0; i < len; i++) {
    history.push({
      date: dates[i]!,
      price: prices[i]!,
      fullIndex: fullIndexes[i]!,
      liteIndex: liteIndexes[i]!,
      difference: fullIndexes[i]! - liteIndexes[i]!,
    })
  }

  const last = history.length > 0 ? history[history.length - 1]! : null
  const latest: MeanReversionLatest = {
    date: last?.date ?? '',
    price: last?.price ?? 0,
    fullIndex: last?.fullIndex ?? 0,
    liteIndex: last?.liteIndex ?? 0,
    difference: last?.difference ?? 0,
    liteComponents: {},
    fullAnchors: [],
  }

  return {
    source: {
      full: 'Checkonchain BMRI',
      url: BMRI_URL,
      note: 'Public chart scrape — not an official API. May break if page format changes.',
      sourceQuality: 'public-chart-scrape',
    },
    methodology: {
      lite: 'BMRI lite index from Checkonchain',
      liteAnchors: ['200DMA', '200WMA', 'Realized Price'],
      fullAnchors: ['200DMA', '200WMA', '365d-Onchain VWAP', '90d-Onchain VWAP',
        'Realized Price', 'True Market Mean', 'STH Cost Basis', 'Cointime Price', 'Powerlaw'],
    },
    latest,
    stats: {
      recentDays: 0,
      recentMeanAbsoluteError: null,
      allDays: history.length,
      allMeanAbsoluteError: null,
    },
    history,
    fetchedAt: new Date().toISOString(),
  }
}
