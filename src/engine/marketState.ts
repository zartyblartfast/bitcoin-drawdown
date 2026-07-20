import type { MeanReversionHistoryPoint } from '../services/bitcoin-card/types.js'

export interface MarketState {
  bmri: number
  bmriChange3m: number
  bmriChange12m: number
  priceReturn3m: number
  priceReturn12m: number
  drawdownFromAth: number
}

function logReturn(current: number, previous: number | undefined): number {
  return previous && previous > 0 && current > 0 ? Math.log(current / previous) : 0
}

/** Derive the internal state vector used to find historical analogues. */
export function marketStateAt(history: MeanReversionHistoryPoint[], index: number): MarketState {
  const point = history[index]
  if (!point) throw new Error(`No history point at index ${index}.`)

  let ath = point.price
  for (let i = 0; i <= index; i++) ath = Math.max(ath, history[i]!.price)

  return {
    bmri: point.liteIndex,
    bmriChange3m: point.liteIndex - (history[index - 3]?.liteIndex ?? point.liteIndex),
    bmriChange12m: point.liteIndex - (history[index - 12]?.liteIndex ?? point.liteIndex),
    priceReturn3m: logReturn(point.price, history[index - 3]?.price),
    priceReturn12m: logReturn(point.price, history[index - 12]?.price),
    drawdownFromAth: ath > 0 ? point.price / ath - 1 : 0,
  }
}

function distance(a: MarketState, b: MarketState): number {
  // Weights favour the current BMRI level and recent price direction while
  // still distinguishing a falling market from a post-bottom recovery.
  return (
    Math.abs(a.bmri - b.bmri) / 25 +
    Math.abs(a.bmriChange3m - b.bmriChange3m) / 20 +
    Math.abs(a.bmriChange12m - b.bmriChange12m) / 30 +
    Math.abs(a.priceReturn3m - b.priceReturn3m) / 0.75 +
    Math.abs(a.priceReturn12m - b.priceReturn12m) / 1.5 +
    Math.abs(a.drawdownFromAth - b.drawdownFromAth) / 0.5
  )
}

/**
 * Select separated historical starts similar to the latest market state.
 * The returned indices are ordered from closest to furthest match.
 */
export function selectHistoricalStarts(
  history: MeanReversionHistoryPoint[],
  regimeBand: number,
  maxWindows = 20,
  minSeparation = 12,
): number[] {
  if (history.length < 2) return []
  const current = marketStateAt(history, history.length - 1)
  // Leave a full year between the latest observation and any analogue start;
  // otherwise the current market can be selected as its own "history".
  const candidateEnd = history.length > 24 ? history.length - 12 : history.length - 1
  const candidates = history
    .slice(0, candidateEnd)
    .map((point, index) => ({ index, point, score: distance(current, marketStateAt(history, index)) }))
    .filter(candidate => Math.abs(candidate.point.liteIndex - current.bmri) <= regimeBand)
    .sort((a, b) => a.score - b.score || a.index - b.index)

  const selected: number[] = []
  for (const candidate of candidates) {
    if (selected.every(index => Math.abs(index - candidate.index) >= minSeparation)) {
      selected.push(candidate.index)
      if (selected.length >= maxWindows) break
    }
  }
  return selected
}
