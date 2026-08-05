import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProfileManager } from '../ProfileManager'

const props = {
  activeProfileId: 'plan-a',
  profiles: [
    { id: 'plan-a', name: 'Retirement plan', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' },
    { id: 'plan-b', name: 'Backup copy', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' },
  ],
  reviewEventCounts: { 'plan-a': 2 },
  onOpen: () => {}, onNew: () => {}, onDuplicate: () => {}, onRename: () => {}, onExport: () => {}, onImport: () => {}, onDelete: () => {},
}

describe('ProfileManager', () => {
  it('leads with saved plans and only the everyday actions', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, props))

    expect(html).toContain('Current plan:')
    expect(html).toContain('Retirement plan')
    expect(html).toContain('Select a saved plan to open it')
    for (const label of ['New plan', 'Backup / restore', 'More actions']) expect(html).toContain(label)
    for (const removedLabel of ['>Open<', '>Reset<', '>Export<', '>Import<']) expect(html).not.toContain(removedLabel)
  })

  it('keeps backup and restore together with a non-destructive restore explanation', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, { ...props, initialBackupOpen: true }))

    expect(html).toContain('Download backup')
    expect(html).toContain('Restore backup')
    expect(html).toContain('opens the restored plan')
  })

  it('keeps duplicate and rename in more actions, and delete on inactive saved plans', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, { ...props, initialMoreOpen: true }))

    expect(html).toContain('Duplicate plan')
    expect(html).toContain('Rename plan')
    expect(html).toContain('aria-label="Delete Backup copy"')
  })
})
