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
})
