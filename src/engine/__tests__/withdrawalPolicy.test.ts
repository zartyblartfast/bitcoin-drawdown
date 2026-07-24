import { describe, expect, it } from 'vitest'
import { runDrawdown, signalForPolicy, type CycleSignal, type DrawdownInput, type WithdrawalPolicy } from '../index.js'

const bmriSignal: CycleSignal = {
  regime: 'deep_value',
  multiplier: 0.3,
  bmriIndex: 15,
  source: 'BMRI lite=15',
}

describe('signalForPolicy', () => {
  it('maps Steady ARVA to a neutral signal and preserves BMRI metadata without mutating the source', () => {
    const original = structuredClone(bmriSignal)

    const steady = signalForPolicy('steady_arva', bmriSignal)
    const timed = signalForPolicy('bmri_timed_arva', bmriSignal)

    expect(steady).toEqual({
      ...bmriSignal,
      regime: 'neutral',
      multiplier: 1,
      source: 'Steady ARVA neutral policy (BMRI lite=15)',
    })
    expect(timed).toEqual(bmriSignal)
    expect(steady).not.toBe(bmriSignal)
    expect(timed).not.toBe(bmriSignal)
    expect(bmriSignal).toEqual(original)
  })

  it('is an exact simulator identity for the existing neutral and BMRI controls', () => {
    const input: DrawdownInput = {
      preInitiationDate: '2026-01',
      ageAtPreInitiation: 65,
      initiationDate: '2026-01',
      planningAge: 66,
      btcBalance: 1,
      retentionPct: 0,
      planningDiscountPct: 5,
    }
    const prices = Array(12).fill(65_000)
    const signals: CycleSignal[] = [
      bmriSignal,
      { regime: 'peak', multiplier: 2, bmriIndex: 90, source: 'BMRI lite=90' },
      ...Array.from({ length: 10 }, () => ({ regime: 'neutral' as const, multiplier: 1, bmriIndex: 50, source: 'BMRI lite=50' })),
    ]
    const run = (policy: WithdrawalPolicy) => {
      let offset = 0
      return runDrawdown(input, prices, () => signalForPolicy(policy, signals[offset++]!))
    }
    let bmriOffset = 0
    const existingBmri = runDrawdown(input, prices, () => signals[bmriOffset++]!)
    let neutralOffset = 0
    const existingNeutral = runDrawdown(input, prices, () => ({
      ...signals[neutralOffset++]!,
      regime: 'neutral',
      multiplier: 1,
      source: 'Existing neutral control',
    }))

    expect(run('bmri_timed_arva')).toEqual(existingBmri)
    expect(run('steady_arva')).toEqual(existingNeutral)
    expect(run('bmri_timed_arva')).toEqual(run('bmri_timed_arva'))
    expect(run('steady_arva')).toEqual(run('steady_arva'))
  })
})
