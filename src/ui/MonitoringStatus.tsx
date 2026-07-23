import type { MonitoringPhase } from '../engine'

function displayMonth(month: string): string {
  const [year, value] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year!, value! - 1, 1)))
}

export function MonitoringStatus({ phase, initiationDate, onStart }: {
  phase: MonitoringPhase
  initiationDate: string
  onStart: () => void
}) {
  if (phase.kind === 'not_monitoring') {
    return <section className="mb-6 rounded-xl border border-accent/60 bg-accent/10 p-5">
      <h2 className="text-h2 text-slate-100">Explore this plan, then start monitoring when it is real</h2>
      <p className="text-body text-slate-100 mt-1">Starting monitoring records that you began tracking this real-world plan. It does not change your planned drawdown date or move any Bitcoin.</p>
      <button onClick={onStart} className="mt-4 rounded bg-accent px-4 py-2 text-body font-semibold text-slate-950">Start monitoring this plan</button>
    </section>
  }
  if (phase.kind === 'monitoring_before_drawdown') {
    return <section className="mb-6 rounded-xl border border-accent/60 bg-accent/10 p-5">
      <h2 className="text-h2 text-slate-100">Monitoring now · no withdrawal planned until {displayMonth(initiationDate)}</h2>
      <p className="text-body text-slate-100 mt-1">Record BTC added or reconcile your actual balance while you accumulate. The planned date is an intention: no withdrawal is automatic.</p>
    </section>
  }
  return <section className="mb-6 rounded-xl border border-accent/60 bg-accent/10 p-5">
    <h2 className="text-h2 text-slate-100">Drawdown phase · review this month’s recommendation</h2>
    <p className="text-body text-slate-100 mt-1">The planned start has arrived. You can withdraw, take less, or defer; nothing happens automatically.</p>
  </section>
}
