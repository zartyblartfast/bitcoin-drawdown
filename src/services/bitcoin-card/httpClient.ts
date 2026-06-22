/**
 * Vendored from @bitcoin-card/data (MIT, (c) 2026 zartyblartfast).
 *
 * Thin fetch wrapper — getJson() with AbortController timeout + HttpError.
 */

export class HttpError extends Error {
  status: number
  body: string
  constructor(status: number, body: string) {
    super(`HTTP ${status}: ${body.slice(0, 200)}`)
    this.status = status
    this.body = body
  }
}

export async function getJson<T>(url: string, timeoutMs = 15_000): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ''))
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}
