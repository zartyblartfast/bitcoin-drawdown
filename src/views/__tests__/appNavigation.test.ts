import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import App, { PlanEvidenceDisclosure, tabFromKey, type AppProps } from '../../App'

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

  it('presents plan views as a named primary navigator rather than a bare tab row', () => {
    const tablist = document.querySelector('[role="tablist"]')
    const navigator = tablist?.closest('section')

    expect(navigator?.getAttribute('aria-label')).toBe('Explore your plan')
    expect(navigator?.textContent).toContain('Explore your plan')
    expect(navigator?.textContent).toContain('Choose the view you need')
  })

  it('keeps the primary navigator available while scenario detail is closed by default', () => {
    const navigator = document.querySelector('section[aria-label="Explore your plan"]')

    expect(navigator?.classList.contains('sm:sticky')).toBe(true)
    expect(navigator?.classList.contains('sticky')).toBe(false)
    expect(document.querySelector('section[aria-label="Live scenario controls"]')).toBeNull()
  })

  it('starts in a plan workspace with explicit utility entry points instead of an admin-card parade', () => {
    const navigator = document.querySelector('section[aria-label="Explore your plan"]')
    const workspace = document.querySelector('main[aria-label="Plan workspace"]')
    const scenarioTrigger = document.querySelector('button[aria-controls="scenario-panel"]')
    const toolsTrigger = document.querySelector('button[aria-controls="plan-tools-panel"]')

    expect(workspace).not.toBeNull()
    expect(navigator?.compareDocumentPosition(workspace!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(scenarioTrigger?.textContent).toContain('Adjust scenario')
    expect(toolsTrigger?.textContent).toContain('Your plans')
    expect(document.querySelector('section[aria-label="Live scenario controls"]')).toBeNull()
    expect(document.querySelector('section[aria-label="Saved plan library"]')).toBeNull()
  })

  it('moves focus into the Scenario utility when it opens', async () => {
    const host = document.createElement('div')
    document.body.replaceChildren(host)
    const root = createRoot(host)
    ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

    await act(async () => { root.render(createElement<AppProps>(App, { loadLiveData: false })) })
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-controls="scenario-panel"]')
    expect(trigger).not.toBeNull()

    await act(async () => { trigger?.click() })

    expect(document.querySelector('section[aria-label="Live scenario controls"]')).not.toBeNull()
    expect(document.activeElement?.id).toBe('scenario-heading')
    await act(async () => { root.unmount() })
  })

  it('keeps all five tabs readable in a horizontally scrollable narrow layout', () => {
    const tablist = document.querySelector('[role="tablist"]')
    const tabs = [...document.querySelectorAll('[role="tab"]')]

    expect(tablist?.classList.contains('overflow-x-auto')).toBe(true)
    expect(tabs.every(tab => tab.classList.contains('shrink-0'))).toBe(true)
  })

  it('keeps the persisted withdrawal policy reachable through the named scenario utility', () => {
    const trigger = document.querySelector('button[aria-controls="scenario-panel"]')

    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    expect(trigger?.textContent).toContain('Adjust scenario')
  })

  it('keeps the live Scenario entry point explicit while its detail is on demand', () => {
    const trigger = document.querySelector('button[aria-controls="scenario-panel"]')

    expect(trigger).not.toBeNull()
    expect(trigger?.textContent).toContain('Adjust scenario')
    expect(document.querySelector('section[aria-label="Live scenario controls"]')).toBeNull()
  })

  it('keeps comparison-heavy plan evidence available but closed by default', () => {
    const html = renderToStaticMarkup(createElement(PlanEvidenceDisclosure, {
      label: 'Show income-priority trade-offs',
      description: 'Historical results and modelled illustrations are labelled separately inside.',
    }, createElement('p', null, 'Detailed comparison')))

    expect(html).toContain('Show income-priority trade-offs')
    expect(html).toContain('Historical results and modelled illustrations are labelled separately inside.')
    expect(html).toMatch(/<details(?![^>]*\bopen\b)[^>]*>/)
  })
})
