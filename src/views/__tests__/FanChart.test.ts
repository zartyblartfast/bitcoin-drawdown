import { describe, expect, it } from 'vitest'
import { fanYAxisWidthForLabels } from '../FanChart'

describe('fanYAxisWidthForLabels', () => {
  it('reserves enough room for a ten-digit dollar tick', () => {
    expect(fanYAxisWidthForLabels(['$1,234,567,890'])).toBe(124)
  })

  it('retains the compact width for short labels', () => {
    expect(fanYAxisWidthForLabels(['$10', '$900'])).toBe(84)
  })
})
