import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Card } from '../Card'

describe('Card', () => {
  it('can elevate an overview value without changing its readable label', () => {
    const html = renderToStaticMarkup(createElement(Card, { label: 'Stack lasts until', value: 'age 92+', emphasis: true }))

    expect(html).toContain('text-h1')
    expect(html).toContain('Stack lasts until')
  })

  it('can render a quieter supporting fact without competing with the primary outcome surface', () => {
    const html = renderToStaticMarkup(createElement(Card, {
      label: 'BTC left at age 92', value: '0.0007 BTC', surface: 'quiet',
    }))

    expect(html).toContain('bg-card-soft')
    expect(html).toContain('BTC left at age 92')
  })
})
