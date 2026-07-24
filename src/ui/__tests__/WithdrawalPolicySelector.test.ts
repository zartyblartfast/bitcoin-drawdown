import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { WithdrawalPolicySelector } from '../WithdrawalPolicySelector'

const render = (policy: 'steady_arva' | 'bmri_timed_arva') => renderToStaticMarkup(createElement(WithdrawalPolicySelector, {
  policy,
  onSelect: () => {},
}))

describe('WithdrawalPolicySelector', () => {
  it('shows two accessible side-by-side choices and only the selected concise explanation', () => {
    const steady = render('steady_arva')
    const timed = render('bmri_timed_arva')

    for (const html of [steady, timed]) {
      expect(html).toContain('role="radiogroup"')
      expect(html).toContain('Steady ARVA')
      expect(html).toContain('BMRI-timed ARVA')
      expect(html).toContain('focus-visible:ring-2')
    }
    expect(steady).toContain('Selected: Steady ARVA keeps the monthly ARVA schedule even through cycle changes.')
    expect(steady).not.toContain('Selected: BMRI-timed ARVA shifts the same ARVA schedule between weaker and stronger market conditions.')
    expect(timed).toContain('Selected: BMRI-timed ARVA shifts the same ARVA schedule between weaker and stronger market conditions.')
    expect(timed).not.toContain('Selected: Steady ARVA keeps the monthly ARVA schedule even through cycle changes.')
  })

  it('keeps evidence details closed by default', () => {
    const html = render('bmri_timed_arva')
    expect(html).toContain('Compare timing choices — historical evidence')
    expect(html).toContain('Observed history and modelled tails are shown separately inside.')
    expect(html).toMatch(/<details(?![^>]*\bopen\b)[^>]*>/)
    expect(html).not.toContain('Controlled comparison evidence')
  })

  it('emits the selected persisted policy value', () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const onSelect = vi.fn()
    const host = document.createElement('div')
    const root = createRoot(host)
    act(() => root.render(createElement(WithdrawalPolicySelector, { policy: 'bmri_timed_arva', onSelect })))

    const steady = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('Steady ARVA'))
    act(() => steady?.dispatchEvent(new MouseEvent('click', { bubbles: true })))

    expect(onSelect).toHaveBeenCalledWith('steady_arva')
    act(() => root.unmount())
  })

  it('supports radio-group arrow-key selection', () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const onSelect = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    act(() => root.render(createElement(WithdrawalPolicySelector, { policy: 'bmri_timed_arva', onSelect })))
    const timed = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('BMRI-timed ARVA'))

    act(() => timed?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))

    expect(onSelect).toHaveBeenCalledWith('steady_arva')
    expect(document.activeElement?.textContent).toContain('Steady ARVA')
    act(() => root.unmount())
    host.remove()
  })
})
