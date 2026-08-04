import { Fragment, useState, type ReactNode } from 'react'
import aboutMarkdown from '../../docs/ABOUT.md?raw'

export interface AboutSection {
  title: string
  markdown: string
}

export interface AboutDocument {
  title: string
  introduction: string
  sections: AboutSection[]
}

export function splitAboutDocument(markdown: string): AboutDocument {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const titleLine = lines.find(line => line.startsWith('# ')) ?? '# About the Bitcoin Drawdown Planner'
  const firstSection = lines.findIndex((line, index) => index > 0 && line.startsWith('# '))
  const sectionStarts = lines
    .map((line, index) => line.startsWith('# ') && index > 0 ? index : -1)
    .filter(index => index >= 0)

  const sections = sectionStarts.map((start, index) => ({
    title: lines[start]!.slice(2).trim(),
    markdown: lines.slice(start + 1, sectionStarts[index + 1] ?? lines.length).join('\n').trim(),
  }))

  return {
    title: titleLine.slice(2).trim(),
    introduction: lines.slice(1, firstSection < 0 ? lines.length : firstSection).filter(line => line.trim() !== '---').join('\n').trim(),
    sections,
  }
}

function inlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*.+?\*\*|`.+?`)/g)
  return tokens.filter(Boolean).map((token, index) => {
    if (token.startsWith('**') && token.endsWith('**')) return <strong key={index} className="font-semibold text-slate-50">{token.slice(2, -2)}</strong>
    if (token.startsWith('`') && token.endsWith('`')) return <code key={index} className="rounded bg-app px-1.5 py-0.5 font-mono text-[0.9em] text-accent-soft">{token.slice(1, -1)}</code>
    return <Fragment key={index}>{token}</Fragment>
  })
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())
}

function isTableDivider(line: string): boolean {
  return tableCells(line).every(cell => /^:?-{3,}:?$/.test(cell))
}

function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.split('\n')
  const blocks: ReactNode[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]!.trim()
    if (!line || line === '---') {
      index += 1
      continue
    }

    if (line.startsWith('## ')) {
      blocks.push(<h3 key={index} className="mt-9 text-h2 font-semibold text-slate-50 first:mt-0">{inlineMarkdown(line.slice(3))}</h3>)
      index += 1
      continue
    }

    if (line.startsWith('> ')) {
      blocks.push(<blockquote key={index} className="my-6 rounded-r-lg border-l-4 border-accent bg-accent/10 px-5 py-4 text-body font-medium leading-relaxed text-slate-100">{inlineMarkdown(line.slice(2))}</blockquote>)
      index += 1
      continue
    }

    if (line.startsWith('|') && lines[index + 1] && isTableDivider(lines[index + 1]!)) {
      const headers = tableCells(line)
      const rows: string[][] = []
      index += 2
      while (index < lines.length && lines[index]!.trim().startsWith('|')) {
        rows.push(tableCells(lines[index]!))
        index += 1
      }
      blocks.push(
        <div key={`table-${index}`} className="my-6 overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[36rem] text-left text-body">
            <thead className="bg-card-soft text-slate-50"><tr>{headers.map(header => <th key={header} className="px-4 py-3 font-semibold">{inlineMarkdown(header)}</th>)}</tr></thead>
            <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="border-t border-border">{row.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-3 text-slate-200">{inlineMarkdown(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
      continue
    }

    const unordered = line.startsWith('- ')
    const ordered = /^\d+\.\s/.test(line)
    if (unordered || ordered) {
      const items: string[] = []
      const itemPattern = ordered ? /^\d+\.\s+(.*)$/ : /^-\s+(.*)$/
      while (index < lines.length) {
        const match = lines[index]!.trim().match(itemPattern)
        if (!match) break
        items.push(match[1]!)
        index += 1
      }
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={`list-${index}`} className={`my-5 space-y-2 pl-7 text-body leading-relaxed text-slate-200 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items.map((item, itemIndex) => <li key={itemIndex} className="pl-1">{inlineMarkdown(item)}</li>)}</List>)
      continue
    }

    const paragraph = [line]
    index += 1
    while (index < lines.length) {
      const next = lines[index]!.trim()
      if (!next || next === '---' || next.startsWith('## ') || next.startsWith('> ') || next.startsWith('|') || next.startsWith('- ') || /^\d+\.\s/.test(next)) break
      paragraph.push(next)
      index += 1
    }
    blocks.push(<p key={`paragraph-${index}`} className="my-5 max-w-[78rem] text-body leading-relaxed text-slate-200">{inlineMarkdown(paragraph.join(' '))}</p>)
  }

  return blocks
}

const aboutDocument = splitAboutDocument(aboutMarkdown)

const sectionSummaries: Record<string, string> = {
  'Part One — What the app helps you do': 'Set up a Bitcoin withdrawal plan, compare choices, and keep separate saved plans for real use and experiments.',
  'Part Two — How the drawdown strategy works': 'ARVA recalculates a BTC withdrawal as your balance and remaining time change; you can choose steady or BMRI-timed scheduling.',
  'Part Three — How Bitcoin market information is used': 'Historical replays test the rules against recorded conditions; forward paths are modelled illustrations, not forecasts.',
  'Part Four — Using the plan over time': 'Start monitoring only when the plan becomes real, then record actual withdrawals, additions, and balance reconciliations.',
  'Part Five — Interpreting the results responsibly': 'The tool makes assumptions and trade-offs visible, but cannot predict price, guarantee income, or replace personal advice.',
  'Reference material': 'Definitions, methodology notes, data boundaries, and the full disclaimer.',
}

/** State transition for a native-details accordion: one section, or none, is open. */
export function nextExpandedSection(current: number | null, section: number, isOpen: boolean): number | null {
  return isOpen ? section : current === section ? null : current
}

export function HowItWorksView() {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  return (
    <article className="mx-auto w-full max-w-[96rem] space-y-7" aria-labelledby="how-it-works-title">
      <header className="rounded-xl border border-border bg-card p-6 sm:p-8">
        <p className="mb-2 text-body font-semibold uppercase tracking-wide text-accent-soft">Planning method and evidence</p>
        <h1 id="how-it-works-title" className="text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">How the Bitcoin Drawdown Planner works</h1>
        <div className="mt-5">{renderMarkdown(aboutDocument.introduction)}</div>
      </header>

      <div className="space-y-4">
        {aboutDocument.sections.map((section, index) => (
          <details
            key={section.title}
            open={expandedIndex === index}
            onToggle={event => setExpandedIndex(nextExpandedSection(expandedIndex, index, event.currentTarget.open))}
            className="group overflow-hidden rounded-xl border border-border bg-card"
          >
            <summary className="cursor-pointer select-none px-6 py-5 outline-none transition-colors hover:bg-card-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-8">
              <div className="flex items-start justify-between gap-5">
                <div>
                  <span className="block text-h2 font-semibold text-slate-50">{section.title}</span>
                  <p className="mt-2 max-w-[72rem] text-body leading-relaxed text-slate-200">{sectionSummaries[section.title]}</p>
                </div>
                <span className="shrink-0 pt-1 text-body font-semibold text-accent-soft group-open:hidden" aria-hidden="true">Read more</span>
                <span className="hidden shrink-0 pt-1 text-body font-semibold text-accent-soft group-open:inline" aria-hidden="true">Hide details</span>
              </div>
            </summary>
            <div className="border-t border-border px-6 pb-8 pt-2 sm:px-8">
              {renderMarkdown(section.markdown)}
            </div>
          </details>
        ))}
      </div>
    </article>
  )
}
