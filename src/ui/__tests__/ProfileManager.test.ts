import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProfileManager } from '../ProfileManager'

describe('ProfileManager', () => {
  it('shows the active profile and explicit library actions', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, {
      activeProfileId: 'plan-a',
      profiles: [{ id: 'plan-a', name: 'Retirement plan', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' }],
      reviewEventCounts: { 'plan-a': 2 },
      onOpen: () => {}, onNew: () => {}, onDuplicate: () => {}, onRename: () => {}, onExport: () => {}, onImport: () => {}, onDelete: () => {},
    }))

    expect(html).toContain('Retirement plan')
    expect(html).toContain('Active profile')
    for (const label of ['New', 'Open', 'Duplicate', 'Rename', 'Export', 'Import', 'Delete']) expect(html).toContain(label)
    expect(html).toContain('Profiles live in this browser')
    expect(html).toContain('2 Review events')
  })

  it('offers export, reset anyway, and cancel before creating a fresh profile', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, {
      activeProfileId: 'plan-a',
      profiles: [{ id: 'plan-a', name: 'Retirement plan', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' }],
      reviewEventCounts: {}, resetOpen: true,
      onOpen: () => {}, onNew: () => {}, onDuplicate: () => {}, onRename: () => {}, onExport: () => {}, onImport: () => {}, onDelete: () => {},
      onResetRequest: () => {}, onResetAnyway: () => {}, onCancelReset: () => {},
    }))

    for (const label of ['Export current profile', 'Reset anyway', 'Cancel']) expect(html).toContain(label)
  })

  it('offers a delete control for an inactive saved profile', () => {
    const html = renderToStaticMarkup(createElement(ProfileManager, {
      activeProfileId: 'plan-a',
      profiles: [
        { id: 'plan-a', name: 'Active plan', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' },
        { id: 'plan-b', name: 'Archived plan', createdAt: '2026-07-23T00:00:00.000Z', updatedAt: '2026-07-24T00:00:00.000Z' },
      ],
      reviewEventCounts: {}, onOpen: () => {}, onNew: () => {}, onDuplicate: () => {}, onRename: () => {}, onExport: () => {}, onImport: () => {}, onDelete: () => {},
    }))

    expect(html).toContain('aria-label="Delete Archived plan"')
  })
})
