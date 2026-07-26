/**
 * Stat card — one labelled figure in a raised containment unit. Cards are the
 * app's primary "key number" presentation; they always render in a responsive
 * grid owned by the caller (this component only styles the cell).
 */
export function Card({ label, value, tone, title, emphasis = false, surface = 'default' }: {
  label: string
  value: string
  tone?: 'success' | 'danger'
  title?: string | undefined
  emphasis?: boolean
  /** Quieter supporting facts must not visually compete with the outcome panel. */
  surface?: 'default' | 'quiet'
}) {
  return (
    <div className={`${surface === 'quiet' ? 'bg-card-soft' : 'bg-card'} rounded-xl border border-border p-4`} title={title}>
      <div className="text-body font-semibold text-slate-100">{label}</div>
      <div className={`${emphasis ? 'text-h1' : 'text-h2'} font-semibold mt-1 tabular-nums ${tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-slate-100'}`}>
        {value}
      </div>
    </div>
  )
}
