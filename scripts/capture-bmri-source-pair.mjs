import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { validateBmriSourcePair } from '../src/engine/bmriSourceEvidence.ts'

const dataModulePath = process.env.BITCOIN_CARD_DATA_MODULE
  ?? '/root/bitcoin-card/packages/data/dist/index.js'
const outputPath = resolve(process.argv[2] ?? '.hermes/evidence/independent-bmri-lite-live-pair.json')
const { getIndependentMeanReversionIndex, getCheckonchainMeanReversionComparison } = await import(dataModulePath)

const [independent, incumbent] = await Promise.all([
  getIndependentMeanReversionIndex(),
  getCheckonchainMeanReversionComparison(),
])

const evidence = {
  capturedAt: new Date().toISOString(),
  provenance: {
    independent: {
      source: independent.source,
      dataDate: independent.dataDate,
      fetchedAt: independent.fetchedAt,
      historyStartDate: independent.historyStartDate,
      historyLength: independent.historyLength,
      observedBoundary: independent.dataDate,
    },
    incumbent: {
      source: incumbent.source,
      fetchedAt: incumbent.fetchedAt,
      historyStartDate: incumbent.history[0]?.date ?? null,
      historyLength: incumbent.history.length,
      observedBoundary: incumbent.latest.date,
    },
    pricePath: 'Independent Coin Metrics price is retained as the fixed neutral path; only lite-index values vary in the consumer validation.',
  },
  independent: independent.history.map(({ date, price, liteIndex }) => ({ date, price, liteIndex })),
  incumbent: incumbent.history.map(({ date, price, liteIndex }) => ({ date, price, liteIndex })),
}

validateBmriSourcePair(evidence, 120)
await mkdir(dirname(outputPath), { recursive: true })
await writeFile(outputPath, `${JSON.stringify(evidence, null, 2)}\n`)
console.log(JSON.stringify({
  outputPath,
  independentRows: evidence.independent.length,
  incumbentRows: evidence.incumbent.length,
  independentDataDate: independent.dataDate,
  incumbentDataDate: incumbent.latest.date,
}, null, 2))
