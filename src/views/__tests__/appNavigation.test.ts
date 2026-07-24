import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import App, { tabFromKey } from '../../App'

describe('App navigation', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = renderToStaticMarkup(createElement(App))
  })

  it('places How it works immediately after Review', () => {
    const labels = [...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim())
    expect(labels).toEqual(['Your plan', 'Income ranges', 'backtest', 'review', 'How it works'])
  })

  it('has one selected tab on initial render', () => {
    const selected = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')]
    expect(selected).toHaveLength(1)
    expect(selected[0]?.textContent).toContain('Your plan')
  })

  it('connects the selected tab to its tab panel', () => {
    const selected = document.querySelector('[role="tab"][aria-selected="true"]')
    const panel = document.querySelector('[role="tabpanel"]')

    expect(selected?.getAttribute('aria-controls')).toBe('panel-plan')
    expect(panel?.id).toBe('panel-plan')
    expect(panel?.getAttribute('aria-labelledby')).toBe('tab-plan')
  })

  it('uses roving tab stops and standards keyboard navigation', () => {
    const tabs = [...document.querySelectorAll('[role="tab"]')]
    expect(tabs[0]?.getAttribute('tabindex')).toBe('0')
    expect(tabs.slice(1).every(tab => tab.getAttribute('tabindex') === '-1')).toBe(true)
    expect(tabFromKey('plan', 'ArrowLeft')).toBe('how-it-works')
    expect(tabFromKey('plan', 'ArrowRight')).toBe('windows')
    expect(tabFromKey('review', 'Home')).toBe('plan')
    expect(tabFromKey('review', 'End')).toBe('how-it-works')
  })

  it('keeps all five tabs readable in a horizontally scrollable narrow layout', () => {
    const tablist = document.querySelector('[role="tablist"]')
    const tabs = [...document.querySelectorAll('[role="tab"]')]

    expect(tablist?.classList.contains('overflow-x-auto')).toBe(true)
    expect(tabs.every(tab => tab.classList.contains('shrink-0'))).toBe(true)
  })

  it('keeps the persisted withdrawal policy as a compact scenario control', () => {
    const selector = document.querySelector('[role="radiogroup"][aria-label="Withdrawal policy"]')
    const choices = selector?.querySelectorAll('[role="radio"]') ?? []

    expect(choices).toHaveLength(2)
    expect(selector?.textContent).toContain('Steady ARVA')
    expect(selector?.textContent).toContain('BMRI-timed ARVA')
    expect(document.body.textContent).toContain('Compare timing choices — historical evidence')
    expect(document.body.textContent).not.toContain('What BMRI changed')
  })
})
