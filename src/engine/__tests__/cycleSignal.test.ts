import { describe, it, expect } from 'vitest'
import { computeCycleSignal, regimeFromBmri, regimeFromRiskBand } from '../cycleSignal.js'
import { DEFAULT_CYCLE_CONFIG } from '../types.js'

describe('regimeFromBmri', () => {
  it('classifies bear_bottom at bmri 0-4', () => {
    expect(regimeFromBmri(0)).toBe('bear_bottom')
    expect(regimeFromBmri(4)).toBe('bear_bottom')
  })

  it('classifies deep_value at bmri 5-14', () => {
    expect(regimeFromBmri(5)).toBe('deep_value')
    expect(regimeFromBmri(14)).toBe('deep_value')
  })

  it('classifies value at bmri 15-34', () => {
    expect(regimeFromBmri(15)).toBe('value')
    expect(regimeFromBmri(30)).toBe('value')
  })

  it('classifies neutral at bmri 35-54', () => {
    expect(regimeFromBmri(35)).toBe('neutral')
    expect(regimeFromBmri(50)).toBe('neutral')
  })

  it('classifies warm at bmri 55-74', () => {
    expect(regimeFromBmri(55)).toBe('warm')
    expect(regimeFromBmri(70)).toBe('warm')
  })

  it('classifies overbought at bmri 75-89', () => {
    expect(regimeFromBmri(75)).toBe('overbought')
    expect(regimeFromBmri(85)).toBe('overbought')
  })

  it('classifies peak at bmri 90+', () => {
    expect(regimeFromBmri(95)).toBe('peak')
  })
})

describe('regimeFromRiskBand', () => {
  it('maps all risk bands', () => {
    expect(regimeFromRiskBand('extreme')).toBe('peak')
    expect(regimeFromRiskBand('high')).toBe('overbought')
    expect(regimeFromRiskBand('elevated')).toBe('warm')
    expect(regimeFromRiskBand('neutral')).toBe('neutral')
    expect(regimeFromRiskBand('value')).toBe('value')
    expect(regimeFromRiskBand('deep_value')).toBe('deep_value')
  })
})

describe('computeCycleSignal', () => {
  it('returns 1.0 multiplier at neutral (bmri 50)', () => {
    const sig = computeCycleSignal(50, 'neutral', DEFAULT_CYCLE_CONFIG)
    expect(sig.multiplier).toBeCloseTo(1.0, 2)
    expect(sig.regime).toBe('neutral')
  })

  it('returns 0.0 multiplier at bear bottom (bmri 0)', () => {
    const sig = computeCycleSignal(0, 'deep_value', DEFAULT_CYCLE_CONFIG)
    expect(sig.multiplier).toBeCloseTo(0.0, 2)
  })

  it('returns 3.0 multiplier at peak (bmri 95)', () => {
    const sig = computeCycleSignal(95, 'high', DEFAULT_CYCLE_CONFIG)
    expect(sig.multiplier).toBeCloseTo(3.0, 2)
  })

  it('linear interpolates between map points', () => {
    // bmri 30 maps to 0.7 in default config. bmri 15 maps to 0.3.
    // Midpoint (22.5) should be around 0.5.
    const sig = computeCycleSignal(22, 'value', DEFAULT_CYCLE_CONFIG)
    // Between 15→0.3 and 30→0.7, at 22: (22-15)/(30-15) = 0.467, 0.3 + 0.467*0.4 = 0.487
    expect(sig.multiplier).toBeCloseTo(0.49, 1)
  })

  it('risk band override takes precedence', () => {
    // extreme band override is 4.0
    const sig = computeCycleSignal(50, 'extreme', DEFAULT_CYCLE_CONFIG)
    expect(sig.multiplier).toBeCloseTo(4.0, 2)
  })

  it('deep_value band override is 0', () => {
    const sig = computeCycleSignal(50, 'deep_value', DEFAULT_CYCLE_CONFIG)
    expect(sig.multiplier).toBeCloseTo(0.0, 2)
  })

  it('clamps to maxMultiplier', () => {
    const conf = { ...DEFAULT_CYCLE_CONFIG, maxMultiplier: 1.5 }
    const sig = computeCycleSignal(95, 'high', conf)
    expect(sig.multiplier).toBeCloseTo(1.5, 2)
  })

  it('clamps to minMultiplier', () => {
    const conf = { ...DEFAULT_CYCLE_CONFIG, minMultiplier: 0.5 }
    const sig = computeCycleSignal(0, 'deep_value', conf)
    expect(sig.multiplier).toBeCloseTo(0.5, 2)
  })

  it('custom map allows different shapes', () => {
    const conf = { ...DEFAULT_CYCLE_CONFIG, bmriMultiplierMap: { 0: 0, 100: 5 }, maxMultiplier: 10 }
    const sig = computeCycleSignal(100, 'neutral', conf)
    expect(sig.multiplier).toBeCloseTo(5.0, 2)
  })
})
