import { useState } from 'react'
import type { ProfileSummary } from '../engine'

interface ProfileManagerProps {
  activeProfileId: string | null
  profiles: ProfileSummary[]
  reviewEventCounts: Record<string, number>
  onOpen: (id: string) => void
  onNew: () => void
  onDuplicate: () => void
  onRename: (id: string) => void
  onExport: () => void
  onImport: () => void
  onDelete: (id: string) => void
  initialBackupOpen?: boolean
  initialMoreOpen?: boolean
}

const actionClass = 'px-3 py-2 text-small rounded border border-border text-slate-100 hover:border-accent hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

export function formatProfileTimestamp(timestamp: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(timestamp))
}

export function ProfileManager({ activeProfileId, profiles, reviewEventCounts, onOpen, onNew, onDuplicate, onRename, onExport, onImport, onDelete, initialBackupOpen = false, initialMoreOpen = false }: ProfileManagerProps) {
  const active = profiles.find(profile => profile.id === activeProfileId)
  const [backupOpen, setBackupOpen] = useState(initialBackupOpen)
  const [moreOpen, setMoreOpen] = useState(initialMoreOpen)

  return <section className="mb-5 rounded-lg border border-border-strong bg-black/15 p-4" aria-label="Saved plan library">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-body font-semibold text-slate-100">Current plan: {active?.name ?? 'No active plan'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={actionClass} onClick={onNew}>New plan</button>
        <button aria-expanded={backupOpen} aria-controls="backup-restore-panel" className={actionClass} onClick={() => setBackupOpen(open => !open)}>Backup / restore</button>
        <button aria-expanded={moreOpen} aria-controls="plan-more-actions" className={actionClass} onClick={() => setMoreOpen(open => !open)}>More actions</button>
      </div>
    </div>

    {backupOpen && <div id="backup-restore-panel" className="mt-3 rounded border border-border bg-card-soft/60 p-3">
      <p className="text-small text-slate-200">Download a complete backup for another browser or device. Restore adds a separate copy and opens the restored plan, so your current plan stays saved.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={actionClass} onClick={onExport}>Download backup</button>
        <button className={actionClass} onClick={onImport}>Restore backup</button>
      </div>
    </div>}

    {moreOpen && <div id="plan-more-actions" className="mt-3 flex flex-wrap gap-2 rounded border border-border bg-card-soft/60 p-3">
      <button className={actionClass} onClick={onDuplicate}>Duplicate current plan</button>
    </div>}

    <p className="mt-3 text-small text-muted">Select a saved plan to open it. Plans live in this browser unless you download a backup.</p>
    <ul className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Saved plans">
      {profiles.map(profile => <li key={profile.id} className="flex gap-2">
        <button onClick={() => onOpen(profile.id)} className={`flex-1 rounded border p-3 text-left ${profile.id === activeProfileId ? 'border-accent bg-accent/10' : 'border-border hover:border-accent'}`}>
          <span className="block text-body font-medium text-slate-100">{profile.name}{profile.id === activeProfileId ? ' · Current plan' : ''}</span>
          <span className="block text-small text-muted">Updated {formatProfileTimestamp(profile.updatedAt)} · {reviewEventCounts[profile.id] ?? 0} Review events</span>
        </button>
        <div className="flex flex-col gap-2">
          <button aria-label={`Rename ${profile.name}`} onClick={() => onRename(profile.id)} className="rounded border border-border px-3 text-small text-muted hover:border-accent hover:text-accent">Rename</button>
          {profile.id !== activeProfileId && <button aria-label={`Delete ${profile.name}`} onClick={() => onDelete(profile.id)} className="rounded border border-border px-3 text-small text-muted hover:border-danger hover:text-danger">Delete</button>}
        </div>
      </li>)}
    </ul>
  </section>
}
