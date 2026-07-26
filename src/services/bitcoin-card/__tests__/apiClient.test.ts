import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getMeanReversionIndex } from '../apiClient.js'

const originalFetch = globalThis.fetch

function validPayload() {
  const history = [
    { date: '2026-07-24', price: 100_000, realizedPrice: 50_000, dma200: 90_000, wma200: 70_000, components: { dma200Percentile: 60, wma200Percentile: 70, realizedPricePercentile: 80 }, liteIndex: 70, contributingComponents: 3 },
    { date: '2026-07-25', price: 101_000, realizedPrice: 50_100, dma200: 90_100, wma200: 70_100, components: { dma200Percentile: 61, wma200Percentile: 71, realizedPricePercentile: 81 }, liteIndex: 71, contributingComponents: 3 },
  ]
  return { source: { name: 'Coin Metrics Community API', url: 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics', sourceQuality: 'community-api-derived' }, methodology: 'Independent BMRI-lite', limitations: 'Not Full Checkonchain BMRI.', dataDate: '2026-07-25', historyStartDate: '2010-07-18', historyLength: history.length, fetchedAt: '2026-07-26T00:00:00.000Z', latest: history.at(-1), history }
}

afterEach(() => { globalThis.fetch = originalFetch })

describe('getMeanReversionIndex', () => {
  it('uses the independent history endpoint and accepts a valid Coin Metrics BMRI-lite history', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(validPayload()), { status: 200 }))
    const result = await getMeanReversionIndex()
    expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/bmri-lite/history'), expect.anything())
    expect(result.source.sourceQuality).toBe('community-api-derived')
    expect(result.latest.liteIndex).toBe(71)
  })
  it('rejects an independent response whose declared latest point does not match its history', async () => {
    const payload = validPayload(); payload.latest = { ...payload.latest!, liteIndex: 72 }
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }))
    await expect(getMeanReversionIndex()).rejects.toThrow(/inconsistent/i)
  })
  it('turns a primary endpoint 503 into the existing actionable live-data failure', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Independent BMRI-lite is unavailable, stale, or invalid' }), { status: 503 }))
    await expect(getMeanReversionIndex()).rejects.toBeInstanceOf(ApiError)
    await expect(getMeanReversionIndex()).rejects.toThrow(/no cached fallback/i)
  })
})
