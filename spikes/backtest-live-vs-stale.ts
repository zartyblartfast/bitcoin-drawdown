/**
 * Live-vs-stale comparison: run runBacktest on (a) the live API data and
 * (b) the stale CSV cache, same input, and diff per-window outcomes. This
 * shows exactly what the data-source change did to the exhaustion ordering.
 *
 * Run: npx tsx spikes/backtest-live-vs-stale.ts
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { runBacktest } from '../src/engine/backtest.ts'
import type { DrawdownInput } from '../src/engine/types.ts'
import type { MeanReversionHistoryPoint, MeanReversionIndex } from '../src/services/bitcoin-card/types.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))

function fromCsv(): MeanReversionIndex {
  const text = readFileSync(resolve(__dirname, '../data/bmri_history.csv'), 'utf8')
  const history: MeanReversionHistoryPoint[] = []
  for (const line of text.trim().split('\n').slice(1)) {
    const [date, price, bmri] = line.split(',')
    history.push({ date: date!, price: Number(price), fullIndex: Number(bmri), liteIndex: Number(bmri), difference: 0 })
  }
  const latest = history[history.length - 1]!
  return {
    source: { full: 'csv', url: 'csv', note: 'csv', sourceQuality: 'api' },
    methodology: { lite: 'csv', liteAnchors: [], fullAnchors: [] },
    latest: { ...latest, liteComponents: {}, fullAnchors: [] },
    stats: { recentDays: history.length, recentMeanAbsoluteError: 0, allDays: history.length, allMeanAbsoluteError: 0 },
    history, fetchedAt: new Date().toISOString(),
  }
}

async function fromApi(): Promise<MeanReversionIndex> {
  const res = await fetch('http://127.0.0.1:8787/api/bmri-comparison')
  return (await res.json()) as MeanReversionIndex
}

const input: DrawdownInput = {
  preInitiationDate: '2026-06', ageAtPreInitiation: 55, initiationDate: '2026-06',
  planningAge: 90, btcBalance: 2.0, retentionPct: 10, planningDiscountPct: 5,
}

function report(label: string, r: ReturnType<typeof runBacktest>) {
  console.log(`\n=== ${label} ===`)
  console.log(`regime=${r.currentRegime} matched=${r.matchingWindows} spot-in-warning=${r.warnings.find(w => w.includes('rebased')) ?? '(none)'}`)
  for (const w of r.windows) {
    const s = w.result.summary
    console.log(`  ${w.startLabel} (${w.regime}): surv=${s.survives} depl=${s.depletionAgeFraction?.toFixed(1) ?? '—'} rows=${w.result.rows.length} avg=$${Math.round(s.avgMonthlyIncome).toLocaleString('en-US')}/mo`)
  }
}

const [csv, api] = [fromCsv(), await fromApi()]
report('STALE CSV (ends 2026-06-22)', runBacktest(input, csv))
report('LIVE API (ends 2026-07-19)', runBacktest(input, api))
