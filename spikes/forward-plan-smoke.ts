/**
 * One-off smoke test: run runForwardPlan against the real cached BMRI history
 * and print headline numbers, to confirm the projection is plausible on real
 * data (not NaN, not exploding, sensible pause behaviour).
 *
 * Run: npx tsx spikes/forward-plan-smoke.ts
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { runForwardPlan } from '../src/engine/forwardPlan.ts'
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
  preInitiationDate: '2026-07',
  ageAtPreInitiation: 55,
  initiationDate: '2027-07', // 12-month pre-initiation stage
  planningAge: 90,
  btcBalance: 2.0,
  retentionPct: 10,
  planningDiscountPct: 5,
}

const data = load()
const r = runForwardPlan(input, data, 42)

console.log('=== Forward plan smoke (real BMRI cache) ===')
console.log(`spot $${r.spotPrice.toLocaleString('en-US')} @ ${r.anchorMonth} | fit beta=${r.fit.beta.toFixed(3)} r2=${r.fit.r2.toFixed(3)} n=${r.fit.n}`)
console.log(`price at initiation: stitched $${Math.round(r.priceAtInitiation.stitched).toLocaleString('en-US')} | smooth $${Math.round(r.priceAtInitiation.smooth).toLocaleString('en-US')}`)
console.log(`stats: starting $${Math.round(r.stats.startingMonthlyIncome).toLocaleString('en-US')}/mo | final-year $${Math.round(r.stats.finalYearMonthlyIncome).toLocaleString('en-US')}/mo | pauses median ${r.stats.pauses.medianMonths} months across ${r.stats.pauses.seeds} seeds (${(r.stats.pauses.shareOfSeedsWithPause * 100).toFixed(0)}% paused at least once)`)
console.log('')
for (const [label, v] of [['stitched', r.stitched], ['smooth', r.smooth]] as const) {
  const s = v.summary
  console.log(`${label}: rows=${v.rows.length} survives=${s.survives} ` +
    `avgInc=$${Math.round(s.avgMonthlyIncome).toLocaleString('en-US')}/mo ` +
    `min=$${Math.round(s.minMonthlyIncome).toLocaleString('en-US')} max=$${Math.round(s.maxMonthlyIncome).toLocaleString('en-US')} ` +
    `paused=${s.monthsFullyDeferred} finalBTC=${s.finalBtcBalance.toFixed(4)}`)
}
console.log('')
console.log('first 6 stitched rows:')
for (const row of r.stitched.rows.slice(0, 6)) {
  console.log(`  ${row.year}-${String(row.month).padStart(2, '0')} age=${row.ageFraction} price=$${Math.round(row.btcPrice).toLocaleString('en-US')} bmri=${row.bmriIndex.toFixed(0)} mult=${row.cycleMultiplier.toFixed(2)} out=$${Math.round(row.actualFiat).toLocaleString('en-US')} endBTC=${row.endBtc.toFixed(4)}`)
}
console.log('')
console.log(`warnings (${r.warnings.length}):`)
for (const w of r.warnings.slice(0, 6)) console.log(`  - ${w}`)

// Sanity assertions.
const bad = r.stitched.rows.some(row => !Number.isFinite(row.btcPrice) || !Number.isFinite(row.actualFiat) || row.btcPrice <= 0)
console.log('')
console.log(bad ? 'FAIL: non-finite or non-positive values in stitched rows' : 'OK: all stitched rows finite and positive')
