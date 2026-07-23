import { describe, expect, it } from 'vitest'
import { incomeChangeLabel } from '../PlanView'

describe('incomeChangeLabel', () => {
  it('shows the change from the first to final year in plain language', () => {
    expect(incomeChangeLabel(6_000, 7_500)).toBe('+25%')
    expect(incomeChangeLabel(6_000, 4_500)).toBe('−25%')
  })

  it('does not invent a percentage when the starting income is zero', () => {
    expect(incomeChangeLabel(0, 4_500)).toBe('—')
  })
})
