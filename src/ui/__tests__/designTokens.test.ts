import { describe, expect, it } from 'vitest'
// @ts-expect-error Tailwind config is JavaScript and intentionally has no d.ts.
import tailwindConfig from '../../../tailwind.config.js'

const fontSize = tailwindConfig.theme.extend.fontSize as Record<string, [string, Record<string, string>]>

describe('readable UI typography tokens', () => {
  it('keeps interactive and explanatory text at readable desktop sizes', () => {
    expect(fontSize.body[0]).toBe('1rem')
    expect(fontSize.small[0]).toBe('0.875rem')
    expect(fontSize.h2[0]).toBe('1.25rem')
  })

  it('gives the outcome headline substantially more visual weight', () => {
    expect(fontSize.h1[0]).toBe('1.75rem')
    expect(fontSize.display[0]).toBe('2.5rem')
  })
})
