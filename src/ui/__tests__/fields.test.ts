import { describe, expect, it } from 'vitest'
import { syncNumericDraft } from '../fields'

describe('syncNumericDraft', () => {
  it('replaces a blank draft when an external update supplies zero', () => {
    expect(syncNumericDraft('', 0)).toBe('0')
  })

  it('keeps a valid in-progress decimal representation for the current value', () => {
    expect(syncNumericDraft('4.', 4)).toBe('4.')
  })

  it('replaces a valid draft when the external value changes', () => {
    expect(syncNumericDraft('9', 4.2)).toBe('4.2')
  })
})
