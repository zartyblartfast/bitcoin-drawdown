import { describe, expect, it } from 'vitest'
// @ts-expect-error Tailwind config is JavaScript and intentionally has no d.ts.
import tailwindConfig from '../../../tailwind.config.js'

const fontSize = tailwindConfig.theme.extend.fontSize as Record<string, [string, Record<string, string>]>
const width = tailwindConfig.theme.extend.width as Record<string, string>
const colors = tailwindConfig.theme.extend.colors as Record<string, string>

describe('comfortable full-screen UI tokens', () => {
  it('keeps all ordinary reading and control text comfortably large', () => {
    expect(fontSize.body[0]).toBe('1.25rem')
    expect(fontSize.small[0]).toBe('1.125rem')
    expect(fontSize.h2[0]).toBe('1.625rem')
  })

  it('makes the outcome headline clearly dominant', () => {
    expect(fontSize.h1[0]).toBe('2.5rem')
    expect(fontSize.display[0]).toBe('3.75rem')
  })

  it('uses near-white secondary text instead of low-emphasis blue-gray for comfortable reading', () => {
    expect(colors.muted).toBe('#d0d7e2')
    expect(colors.faint).toBe('#b9c2cf')
  })

  it('uses almost all of a wide display instead of capping the work area narrowly', () => {
    expect(width.shell).toBe('clamp(20rem, 96vw, 180rem)')
  })
})
