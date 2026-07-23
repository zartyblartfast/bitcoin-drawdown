import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Info } from '../Info'

describe('Info', () => {
  it('renders a high-visibility info trigger with a generous hit target', () => {
    const html = renderToStaticMarkup(createElement(Info, { caption: 'Example' }))

    expect(html).toContain('w-7 h-7')
    expect(html).toContain('text-[14px]')
    expect(html).toContain('border-accent/80')
    expect(html).toContain('bg-card-soft')
  })
})
