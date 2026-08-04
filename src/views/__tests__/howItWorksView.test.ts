import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import aboutMarkdown from '../../../docs/ABOUT.md?raw'
import { HowItWorksView, nextExpandedSection, splitAboutDocument } from '../HowItWorksView'

describe('HowItWorksView', () => {
  it('keeps only the section the reader opens expanded', () => {
    expect(nextExpandedSection(0, 3, true)).toBe(3)
    expect(nextExpandedSection(3, 3, false)).toBeNull()
  })

  it('uses every top-level section from the canonical About document', () => {
    const document = splitAboutDocument(aboutMarkdown)

    expect(document.title).toBe('About the Bitcoin Drawdown Planner')
    expect(document.introduction).toContain('drawdown simply means')
    expect(document.sections.map(section => section.title)).toEqual([
      'Part One — What the app helps you do',
      'Part Two — How the drawdown strategy works',
      'Part Three — How Bitcoin market information is used',
      'Part Four — Using the plan over time',
      'Part Five — Interpreting the results responsibly',
      'Reference material',
    ])
  })

  it('documents the completed controlled comparisons and their evidence boundaries without prohibited claims', () => {
    expect(aboutMarkdown).toContain('choose between **Steady ARVA** and **BMRI-timed ARVA**')
    expect(aboutMarkdown).toContain('**Steady ARVA** — ARVA without BMRI timing')
    expect(aboutMarkdown).toContain('**BMRI-timed ARVA** — ARVA + BMRI timing')
    expect(aboutMarkdown).toContain('Steady ARVA uses a neutral 1.0× timing signal')
    expect(aboutMarkdown).toContain('What BMRI-timed ARVA changed compared with Steady ARVA')
    expect(aboutMarkdown).toContain('same market windows twice')
    expect(aboutMarkdown).toContain('neutral 1.0× multiplier')
    expect(aboutMarkdown).toContain('historically tested first-year range')
    expect(aboutMarkdown).toContain('one modelled stitched path')
    expect(aboutMarkdown).toContain('half-trend growth')
    expect(aboutMarkdown).toContain('flat secular trend')
    expect(aboutMarkdown).toContain('not probabilities')
    expect(aboutMarkdown).toContain('does not validate BMRI')
    expect(aboutMarkdown).toContain('does not choose a policy for the user')
    expect(aboutMarkdown).toContain('More income later (5%)')
    expect(aboutMarkdown).toContain('Even (10%)')
    expect(aboutMarkdown).toContain('More income early (15%)')
    expect(aboutMarkdown).not.toMatch(/BMRI always|assumption-free|safe withdrawal|optimal strategy|prediction/i)
    expect(aboutMarkdown).not.toContain('calculates a baseline withdrawal, adjusts its timing for current or modelled market conditions')
    expect(aboutMarkdown).not.toContain('the final monthly recommendation may differ after BMRI and deferred amounts are applied')
  })

  it('renders concise section summaries with all detail closed initially', () => {
    const html = renderToStaticMarkup(createElement(HowItWorksView))

    expect(html).toContain('How the Bitcoin Drawdown Planner works')
    expect((html.match(/<details/g) ?? [])).toHaveLength(6)
    expect((html.match(/<details open=""/g) ?? [])).toHaveLength(0)
    expect(html).toContain('Set up a Bitcoin withdrawal plan, compare choices, and keep separate saved plans for real use and experiments.')
    expect(html).toContain('ARVA recalculates a BTC withdrawal as your balance and remaining time change; you can choose steady or BMRI-timed scheduling.')
    expect(html).toContain('Historical replays test the rules against recorded conditions; forward paths are modelled illustrations, not forecasts.')
    expect(html).toContain('Start monitoring only when the plan becomes real, then record actual withdrawals, additions, and balance reconciliations.')
    expect(html).toContain('The tool makes assumptions and trade-offs visible, but cannot predict price, guarantee income, or replace personal advice.')
    expect(html).toContain('Definitions, methodology notes, data boundaries, and the full disclaimer.')
    expect(html).toContain('Read more')
    expect(html).toContain('Part One — What the app helps you do')
    expect(html).toContain('Reference material')
    expect(html).toContain('<table')
    expect(html).toContain('<ol')
    expect(html).toMatch(/<strong[^>]*>ARVA:<\/strong>/)
    expect(html).not.toContain('›')
    expect(html).not.toContain('_Drafting aim')
  })
})
