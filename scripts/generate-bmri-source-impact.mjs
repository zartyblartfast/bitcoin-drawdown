import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { validateBmriSourcePair } from '../src/engine/bmriSourceEvidence.ts'
import { compareBmriLiteSourceDrift, alignBmriLiteHistoriesToMonthEnd, selectLatestCompleteAlignedMonths, runBmriSourceImpact } from '../src/engine/bmriSourceImpact.ts'

const DEFAULT_PAIR_PATH = '/root/bitcoin-card/.hermes/evidence/independent-bmri-lite-live-pair.json'
const DEFAULT_OUTPUT_PATH = '.hermes/evidence/independent-bmri-lite-source-impact.json'
const OBSERVED_MONTHS = 120
// Regime boundaries plus every Default Cycle Config knot: all source threshold
// crossings that can change user-facing timing language or multiplier behaviour.
const POLICY_THRESHOLDS = [0, 5, 15, 30, 35, 50, 55, 70, 75, 85, 90, 95]

const pairPath = resolve(process.argv[2] ?? DEFAULT_PAIR_PATH)
const outputPath = resolve(process.argv[3] ?? DEFAULT_OUTPUT_PATH)
const pair = validateBmriSourcePair(JSON.parse(await readFile(pairPath, 'utf8')), OBSERVED_MONTHS)
const sourceDrift = compareBmriLiteSourceDrift(pair.independent, pair.incumbent, POLICY_THRESHOLDS)
const aligned = alignBmriLiteHistoriesToMonthEnd(pair.independent, pair.incumbent)

const selected = selectLatestCompleteAlignedMonths(aligned, pair.capturedAt, OBSERVED_MONTHS)
const { dates, prices, incumbentLiteIndexes, independentLiteIndexes } = selected
const startMonth = dates[0].slice(0, 7)
const impact = runBmriSourceImpact(
  {
    preInitiationDate: startMonth,
    ageAtPreInitiation: 65,
    initiationDate: startMonth,
    planningAge: 75,
    btcBalance: 1,
    retentionPct: 10,
    planningDiscountPct: 5,
  },
  prices,
  incumbentLiteIndexes,
  independentLiteIndexes,
)

const evidence = {
  generatedAt: new Date().toISOString(),
  pairPath,
  pairCapturedAt: pair.capturedAt,
  provenance: pair.provenance,
  sourceDrift: { policyThresholds: POLICY_THRESHOLDS, ...sourceDrift },
  alignment: {
    method: 'Exact shared daily dates, then the final shared observation per calendar month.',
    sourceAlignedMonths: aligned.dates.length,
    selectedObservedMonths: OBSERVED_MONTHS,
    excludedInProgressMonth: selected.excludedInProgressMonth,
    firstSelectedDate: dates[0],
    lastSelectedDate: dates.at(-1),
    modelledMonths: 0,
    excludedIndependentDays: aligned.excludedIndependentDays,
    excludedIncumbentDays: aligned.excludedIncumbentDays,
    fixedPricePath: 'Independent Coin Metrics price; only lite-index sequences vary.',
  },
  scenario: {
    startMonth,
    ageAtPreInitiation: 65,
    planningAge: 75,
    btcBalance: 1,
    retentionPct: 10,
    planningDiscountPct: 5,
  },
  result: {
    monthlyRegimeAgreement: impact.monthlyRegimeAgreement,
    monthlyMultiplierAgreement: impact.monthlyMultiplierAgreement,
    classification: impact.classification,
    incumbent: impact.incumbent.metrics,
    independent: impact.independent.metrics,
  },
}

await mkdir(dirname(outputPath), { recursive: true })
await writeFile(outputPath, `${JSON.stringify(evidence, null, 2)}\n`)
console.log(JSON.stringify({ outputPath, ...evidence }, null, 2))
