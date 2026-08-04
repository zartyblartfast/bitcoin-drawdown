import { describe, expect, it } from 'vitest'
import { validateBmriSourcePair, type BmriSourcePair } from '../bmriSourceEvidence.js'

function pair(): BmriSourcePair {
  return {
    capturedAt: '2026-08-04T15:20:11.615Z',
    provenance: {
      independent: { dataDate: '2024-01-03', historyStartDate: '2024-01-01', historyLength: 3, observedBoundary: '2024-01-03' },
      incumbent: { historyStartDate: '2024-01-01', historyLength: 3, observedBoundary: '2024-01-03' },
    },
    independent: [
      { date: '2024-01-01', price: 40_000, liteIndex: 10 },
      { date: '2024-01-02', price: 41_000, liteIndex: 50 },
      { date: '2024-01-03', price: 42_000, liteIndex: 80 },
    ],
    incumbent: [
      { date: '2024-01-01', price: 40_000, liteIndex: 12 },
      { date: '2024-01-02', price: 41_000, liteIndex: 52 },
      { date: '2024-01-03', price: 42_000, liteIndex: 82 },
    ],
  }
}

describe('validateBmriSourcePair', () => {
  it('accepts a chronological pair with metadata matching each history boundary', () => {
    expect(validateBmriSourcePair(pair())).toEqual(pair())
  })

  it('rejects duplicate or out-of-order dates instead of letting a map overwrite them', () => {
    const value = pair()
    value.independent[2] = { ...value.independent[1]! }
    expect(() => validateBmriSourcePair(value)).toThrow(/independent history must have unique ascending dates/i)
  })

  it('rejects malformed dates and non-finite or non-positive numeric observations', () => {
    const malformedDate = pair()
    malformedDate.incumbent[1] = { ...malformedDate.incumbent[1]!, date: '2024-02-30' }
    expect(() => validateBmriSourcePair(malformedDate)).toThrow(/valid YYYY-MM-DD/i)

    const badNumber = pair()
    badNumber.independent[1] = { ...badNumber.independent[1]!, price: Number.NaN }
    expect(() => validateBmriSourcePair(badNumber)).toThrow(/finite positive price/i)
  })

  it('rejects source metadata that disagrees with captured history', () => {
    const value = pair()
    value.provenance.independent.historyLength = 2
    expect(() => validateBmriSourcePair(value)).toThrow(/historyLength/i)
  })
})
