/**
 * Determinism check: run runBacktest twice on the same CSV data with the same
 * input and confirm identical per-window outcomes + depletion ages. If these
 * differ, an engine regression exists; if identical, the flip the user saw is
 * a DATA change (live API vs stale CSV fallback), not a code bug.
 *
 * Run: npx tsx spikes/backtest-determinism.ts
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { runBacktest } from '../src/engine/backtest.ts'
import type { DrawdownInput } from '../src/engine/types.ts'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../src/services/bitcoin-card/types.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CSV_PATH = resolve(__dirname, '../data/bmri_history.csv')

function load(): MeanReversionIndex {
  const text = readFileSync(CSV_PATH, 'utf8')
  const lines = text.trim().split('\n').slice(1)
  const history: MeanReversionHistoryPoint[] = []
  for (const line of lines) {
    const [date, price, bmri] = line.split(',')
    history.push({ date: date!, price: Number(price), fullIndex: Number(bmri), liteIndex: Number(bmri), difference: 0 })
  }
  const latest = history[history.length - 1]!
  return {
    source: { full: 'cache', url: 'cache', note: 'cache', sourceQuality: 'api' },
    methodology: { lite: 'cache', liteAnchors: [], fullAnchors: [] },
    latest: { ...latest, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: history.length, recentMeanAbsoluteError: 0, allDays: history.length, allMeanAbsoluteError: 0 },
    history,
    fetchedAt: new Date().toISOString(),
  }
}

const input: DrawdownInput = {
  preInitiationDate: '2026-06', ageAtPreInitiation: 55, initiationDate: '2026-06',
  planningAge: 90, btcBalance: 2.0, retentionPct: 10, planningDiscountPct: 5,
}

const data = load()
const a = runBacktest(input, data)
const b = runBacktest(input, data)

const sig = (r: typeof a) => r.windows.map(w =>
  `${w.startLabel}:surv=${w.result.summary.survives}:depl=${w.result.summary.depletionAgeFraction?.toFixed(1) ?? '—'}:rows=${w.result.rows.length}`
).join('\n')

console.log(`current regime: ${a.currentRegime} | windows matched: ${a.matchingWindows}`)
console.log('--- per-window outcomes (run A) ---')
console.log(sig(a))
console.log('')
console.log(sig(a) === sig(b) ? 'OK: two runs identical — engine deterministic on same data' : 'FAIL: non-deterministic — ENGINE REGRESSION')
