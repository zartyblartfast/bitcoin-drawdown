import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getMeanReversionIndex, getPrice } from '../apiClient.js'

const originalFetch = globalThis.fetch

function validPayload() {
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const history = [
    { date: yesterday, price: 100_000, realizedPrice: 50_000, dma200: 90_000, wma200: 70_000, components: { dma200Percentile: 60, wma200Percentile: 70, realizedPricePercentile: 80 }, liteIndex: 70, contributingComponents: 3 },
    { date: today, price: 101_000, realizedPrice: 50_100, dma200: 90_100, wma200: 70_100, components: { dma200Percentile: 61, wma200Percentile: 71, realizedPricePercentile: 81 }, liteIndex: 71, contributingComponents: 3 },
  ]
  return { source: { name: 'Coin Metrics Community API', url: 'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics', sourceQuality: 'community-api-derived' }, methodology: 'Independent BMRI-lite', limitations: 'Not Full Checkonchain BMRI.', generatedAt: now.toISOString(), dataDate: today, historyStartDate: yesterday, historyLength: history.length, fetchedAt: now.toISOString(), latest: history.at(-1), history }
}

afterEach(() => { globalThis.fetch = originalFetch })

describe('getPrice', () => {
  it('accepts a finite fresh USD spot response and preserves its as-of timestamp', async () => {
    const generatedAt = new Date().toISOString()
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      generatedAt,
      price: { currency: 'USD', sourceQuality: 'cross-source-spot', value: 100_000, agreement: 'verified', sources: [] },
    }), { status: 200 }))

    await expect(getPrice()).resolves.toMatchObject({ price: 100_000, fetchedAt: generatedAt })
  })

  it('rejects an HTTP-200 spot response whose as-of timestamp is stale', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      generatedAt: '2020-01-01T00:00:00.000Z',
      price: { currency: 'USD', sourceQuality: 'cross-source-spot', value: 100_000, agreement: 'verified', sources: [] },
    }), { status: 200 }))

    await expect(getPrice()).rejects.toThrow(/stale/i)
  })
})

describe('getMeanReversionIndex', () => {
  it('uses the independent history endpoint and accepts a valid Coin Metrics BMRI-lite history', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(validPayload()), { status: 200 }))
    const result = await getMeanReversionIndex()
    expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/bmri-lite/history'), expect.anything())
    expect(result.source.sourceQuality).toBe('community-api-derived')
    expect(result.latest.liteIndex).toBe(71)
  })
  it('rejects a BMRI history whose declared start date disagrees with its first point', async () => {
    const payload = validPayload()
    payload.historyStartDate = '2020-01-01'
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }))
    await expect(getMeanReversionIndex()).rejects.toThrow(/history start/i)
  })

  it('rejects a BMRI history without an API response timestamp', async () => {
    const payload = validPayload()
    delete (payload as { generatedAt?: string }).generatedAt
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }))
    await expect(getMeanReversionIndex()).rejects.toThrow(/timestamp.*missing|missing.*timestamp/i)
  })

  it('rejects a stale but internally consistent BMRI history', async () => {
    const payload = validPayload()
    payload.generatedAt = '2020-01-02T00:00:00.000Z'
    payload.history = payload.history.map((point, index) => ({ ...point, date: index === 0 ? '2019-12-31' : '2020-01-01' }))
    payload.dataDate = '2020-01-01'
    payload.historyStartDate = '2019-12-31'
    payload.latest = payload.history.at(-1)
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }))
    await expect(getMeanReversionIndex()).rejects.toThrow(/stale/i)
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
