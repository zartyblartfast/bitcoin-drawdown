import type { ProfileSummary } from '../engine'

interface ProfileManagerProps {
  activeProfileId: string | null
  profiles: ProfileSummary[]
  reviewEventCounts: Record<string, number>
  onOpen: (id: string) => void
  onNew: () => void
  onDuplicate: () => void
  onRename: () => void
  onExport: () => void
  onImport: () => void
  onDelete: (id: string) => void
  resetOpen?: boolean
  onResetRequest?: () => void
  onResetAnyway?: () => void
  onCancelReset?: () => void
}

const actionClass = 'px-2 py-1 text-small rounded border border-border text-slate-100 hover:border-accent hover:text-accent transition-colors'

export function ProfileManager({ activeProfileId, profiles, reviewEventCounts, onOpen, onNew, onDuplicate, onRename, onExport, onImport, onDelete, resetOpen = false, onResetRequest, onResetAnyway, onCancelReset }: ProfileManagerProps) {
  const active = profiles.find(profile => profile.id === activeProfileId)
  return <section className="mb-5 rounded-lg border border-border-strong bg-black/15 p-4" aria-label="Profile library">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-small text-muted">Active profile</p>
        <p className="text-body font-semibold text-slate-100">{active?.name ?? 'No active profile'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={actionClass} onClick={onNew}>New</button>
        <button className={`${actionClass} hover:border-danger hover:text-danger`} onClick={onResetRequest}>Reset</button>
        <button className={actionClass} onClick={() => active && onOpen(active.id)}>Open</button>
        <button className={actionClass} onClick={onDuplicate}>Duplicate</button>
        <button className={actionClass} onClick={onRename}>Rename</button>
        <button className={actionClass} onClick={onExport}>Export</button>
        <button className={actionClass} onClick={onImport}>Import</button>
        <button className={`${actionClass} hover:border-danger hover:text-danger`} onClick={() => active && onDelete(active.id)}>Delete</button>
      </div>
    </div>
    <p className="mt-3 text-small text-muted">Profiles live in this browser. Export to move one to another browser/device.</p>
    {resetOpen && <div className="mt-3 rounded border border-danger/60 bg-danger/10 p-3" role="alert">
      <p className="text-body text-slate-100">Create a fresh profile? Your current profile stays saved.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={actionClass} onClick={onExport}>Export current profile</button>
        <button className={`${actionClass} hover:border-danger hover:text-danger`} onClick={onResetAnyway}>Reset anyway</button>
        <button className={actionClass} onClick={onCancelReset}>Cancel</button>
      </div>
    </div>}
    <ul className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Saved profiles">
      {profiles.map(profile => <li key={profile.id} className="flex gap-2">
        <button onClick={() => onOpen(profile.id)} className={`flex-1 rounded border p-3 text-left ${profile.id === activeProfileId ? 'border-accent bg-accent/10' : 'border-border hover:border-accent'}`}>
          <span className="block text-body font-medium text-slate-100">{profile.name}{profile.id === activeProfileId ? ' · Active profile' : ''}</span>
          <span className="block text-small text-muted">Updated {new Date(profile.updatedAt).toLocaleDateString()} · {reviewEventCounts[profile.id] ?? 0} Review events</span>
        </button>
        {profile.id !== activeProfileId && <button aria-label={`Delete ${profile.name}`} onClick={() => onDelete(profile.id)} className="rounded border border-border px-3 text-small text-muted hover:border-danger hover:text-danger">Delete</button>}
      </li>)}
    </ul>
  </section>
}
