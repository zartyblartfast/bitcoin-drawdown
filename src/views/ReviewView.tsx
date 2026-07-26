import { useState } from 'react'
import type { MonitoringPhase, PlanBundle, ProjectionRow } from '../engine'
import { createReconciliation, deriveMonthStatus, replayLedger } from '../engine'

const nowDate = () => new Date().toISOString().slice(0, 10)
const monthKey = () => nowDate().slice(0, 7)

type DataStatus = 'ready' | 'unavailable'

export function reviewAction(phase: MonitoringPhase, dataStatus: DataStatus): { title: string; detail: string } {
  if (phase.kind === 'not_monitoring') return {
    title: 'This profile is exploratory',
    detail: 'Start monitoring this plan before recording real-world BTC facts.',
  }
  if (phase.kind === 'monitoring_before_drawdown') return {
    title: 'No withdrawal is planned this month',
    detail: 'Record BTC added or reconcile your balance while you deliberately accumulate.',
  }
  if (dataStatus === 'unavailable') return {
    title: 'Live recommendation unavailable',
    detail: 'Check the live-data error above and Retry. The app will not invent a zero withdrawal.',
  }
  return {
    title: 'Review this month’s recommendation',
    detail: 'Choose what actually happens, then record the BTC fact. Nothing is withdrawn automatically.',
  }
}

function lifecycleStep(phase: MonitoringPhase, step: 'explore' | 'monitor' | 'drawdown'): 'complete' | 'current' | 'upcoming' {
  const current = phase.kind === 'not_monitoring' ? 'explore' : phase.kind === 'monitoring_before_drawdown' ? 'monitor' : 'drawdown'
  const order = ['explore', 'monitor', 'drawdown']
  const difference = order.indexOf(step) - order.indexOf(current)
  return difference < 0 ? 'complete' : difference === 0 ? 'current' : 'upcoming'
}

export function ReviewView({ bundle, phase, currentRow, dataStatus, onChange, onStartMonitoring }: {
  bundle: PlanBundle
  phase: MonitoringPhase
  currentRow: ProjectionRow | null
  dataStatus: DataStatus
  onChange: (bundle: PlanBundle) => void
  onStartMonitoring?: () => void
}) {
  const [actual, setActual] = useState('')
  const [fiat, setFiat] = useState('')
  const [observedBalance, setObservedBalance] = useState('')
  const month = monthKey()
  const ledger = replayLedger(bundle, nowDate())
  const status = deriveMonthStatus(bundle, month)
  const isDrawdown = phase.kind === 'drawdown'
  const canRecordFacts = phase.kind !== 'not_monitoring'
  const action = reviewAction(phase, dataStatus)

  const add = (kind: 'withdrawal' | 'no_withdrawal' | 'btc_added') => {
    const amount = kind === 'no_withdrawal' ? 0 : Number(actual)
    if (!Number.isFinite(amount) || amount < 0) return
    const at = new Date().toISOString()
    const event = { id: crypto.randomUUID(), date: nowDate(), kind, btcAmount: amount, fiatReceived: fiat === '' ? null : Number(fiat), note: null, createdAt: at, updatedAt: at }
    const recommendations = isDrawdown && currentRow && !bundle.recommendations.some(r => r.month === month)
      ? [...bundle.recommendations, { month, capturedAt: at, revisionId: bundle.revisions.at(-1)!.id, policy: bundle.revisions.at(-1)!.policy, recommendedBtc: currentRow.recommendedBtc, recommendedFiatAtSpot: currentRow.recommendedFiat, spotPrice: currentRow.btcPrice, bmriIndex: currentRow.bmriIndex, cycleMultiplier: currentRow.cycleMultiplier, cycleRegime: currentRow.cycleRegime, reason: 'Monthly recommendation captured at review.' }]
      : bundle.recommendations
    onChange({ ...bundle, events: [...bundle.events, event], recommendations })
    setActual('')
    setFiat('')
  }

  const reconcile = () => {
    const observed = Number(observedBalance)
    if (!Number.isFinite(observed) || observed < 0) return
    onChange({ ...bundle, reconciliations: [...bundle.reconciliations, createReconciliation(bundle, nowDate(), observed, null)] })
    setObservedBalance('')
  }

  const recommendation = !isDrawdown
    ? phase.kind === 'not_monitoring' ? 'This profile is exploratory' : 'Monitoring now · No withdrawal planned this month'
    : dataStatus === 'unavailable' || !currentRow ? 'Live recommendation unavailable' : `${currentRow.recommendedBtc.toFixed(8)} BTC`

  return <div className="space-y-10">
    <section className="rounded-2xl border border-border-strong bg-card p-6 shadow-lg shadow-black/10 sm:p-8" aria-label="Monthly review status">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div>
          <p className="text-small font-semibold uppercase tracking-wide text-accent-soft">Review · this month</p>
          <h3 className="mt-2 text-h1 text-slate-100">{action.title}</h3>
          <p className="mt-3 max-w-prose text-body text-slate-100">{action.detail}</p>
          {phase.kind === 'not_monitoring' && <button onClick={onStartMonitoring} className="mt-6 rounded bg-accent px-4 py-3 text-body font-semibold text-slate-950">Start monitoring this plan</button>}
        </div>
        <div className="rounded-xl border border-border bg-card-soft/50 p-4" aria-label="Plan lifecycle">
          <p className="text-small font-semibold uppercase tracking-wide text-muted">Plan lifecycle</p>
          <ol className="mt-4 space-y-3">
            {[['explore', 'Explore'], ['monitor', 'Monitor'], ['drawdown', 'Draw down']].map(([key, label]) => {
              const state = lifecycleStep(phase, key as 'explore' | 'monitor' | 'drawdown')
              return <li key={key} className="flex items-center gap-3" aria-current={state === 'current' ? 'step' : undefined}>
                <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-small font-semibold ${state === 'current' ? 'border-accent bg-accent text-slate-950' : state === 'complete' ? 'border-accent-soft text-accent-soft' : 'border-border text-muted'}`}>{state === 'complete' ? '✓' : String(['explore', 'monitor', 'drawdown'].indexOf(key) + 1)}</span>
                <span className={state === 'current' ? 'text-body font-semibold text-slate-100' : 'text-body text-muted'}>{label}</span>
              </li>
            })}
          </ol>
        </div>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card-soft/50 p-4">
          <p className="text-small text-muted">{isDrawdown ? 'Recommended this month' : 'Review status'}</p>
          <p className="mt-1 text-h2 text-slate-100 tabular-nums">{recommendation}</p>
        </div>
        <div className="rounded-xl border border-border bg-card-soft/50 p-4">
          <p className="text-small text-muted">At current BTC price</p>
          <p className="mt-1 text-h2 text-slate-100 tabular-nums">{isDrawdown && currentRow && dataStatus === 'ready' ? `$${currentRow.recommendedFiat.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}</p>
        </div>
        <div className="rounded-xl border border-border bg-card-soft/50 p-4">
          <p className="text-small text-muted">Month status</p>
          <p className="mt-1 text-body text-accent-soft">{status.status.replaceAll('_', ' ')}</p>
        </div>
      </div>
      {isDrawdown && dataStatus === 'unavailable' && <p className="mt-4 text-body text-danger">Live recommendation unavailable. Check the live-data error above and Retry; the app will not invent a zero withdrawal.</p>}
    </section>

    {canRecordFacts && <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h4 className="text-h2 text-slate-100">Record what actually happened</h4>
      <p className="mt-1 text-small text-muted">BTC facts re-balance future modelled months; they never rewrite the review history.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-small text-muted">BTC amount<input value={actual} onChange={e => setActual(e.target.value)} inputMode="decimal" className="mt-1 block w-full rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="0.00000000" /></label>
        {isDrawdown && <label className="text-small text-muted">Fiat received (optional)<input value={fiat} onChange={e => setFiat(e.target.value)} inputMode="decimal" className="mt-1 block w-full rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="0" /></label>}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {isDrawdown && <><button onClick={() => add('withdrawal')} className="rounded bg-accent px-3 py-2 text-body font-semibold text-slate-950">Record withdrawal</button><button onClick={() => add('no_withdrawal')} className="rounded border border-border px-3 py-2 text-slate-100">No withdrawal</button></>}
        <button onClick={() => add('btc_added')} className="rounded border border-border px-3 py-2 text-slate-100">Record BTC added</button>
      </div>
    </section>}

    {canRecordFacts && <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h4 className="text-h2 text-slate-100">Check your BTC balance</h4>
      <p className="mt-1 text-small text-muted">Ledger balance: {ledger.closingBtc.toFixed(8)} BTC. Enter an observed balance only when it differs; the difference is saved transparently as a reconciliation.</p>
      <div className="mt-4 flex flex-wrap gap-2"><input value={observedBalance} onChange={e => setObservedBalance(e.target.value)} inputMode="decimal" className="rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="Observed BTC balance" /><button onClick={reconcile} className="rounded border border-border px-3 py-2 text-slate-100">Reconcile balance</button></div>
      {ledger.errors.map(error => <p key={error} className="mt-2 text-small text-danger">{error}</p>)}
    </section>}

    <details className="rounded-xl border border-border bg-card p-5 sm:p-6">
      <summary className="cursor-pointer text-h2 text-slate-100">Show review history and audit trail</summary>
      <p className="mt-2 text-small text-muted">Saved events, recommendation snapshots, and reconciliations remain immutable evidence of what was recorded at the time.</p>
      <div className="mt-6 space-y-8">
        <section><h4 className="mb-2 text-body font-semibold text-slate-100">Immutable review log</h4>{bundle.events.length === 0 ? <p className="text-small text-muted">No factual BTC events recorded yet.</p> : <div className="overflow-x-auto"><table className="w-full text-small"><thead className="text-left text-muted"><tr><th>Date</th><th>Type</th><th>BTC</th><th>Fiat</th></tr></thead><tbody>{[...bundle.events].sort((a, b) => b.date.localeCompare(a.date)).map(e => <tr key={e.id} className="border-t border-border"><td className="py-2">{e.date}</td><td>{e.kind.replaceAll('_', ' ')}</td><td>{e.btcAmount.toFixed(8)}</td><td>{e.fiatReceived == null ? '—' : `$${e.fiatReceived}`}</td></tr>)}</tbody></table></div>}</section>
        <section><h4 className="mb-2 text-body font-semibold text-slate-100">Recommendation snapshots</h4>{bundle.recommendations.length === 0 ? <p className="text-small text-muted">No monthly recommendation has been captured yet.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-small tabular-nums"><thead className="text-left text-muted"><tr><th>Month</th><th>Policy</th><th>Revision</th><th>Recommended BTC</th><th>Fiat at spot</th><th>Spot</th><th>BMRI</th><th>Multiplier</th></tr></thead><tbody>{[...bundle.recommendations].sort((a, b) => b.month.localeCompare(a.month)).map(r => <tr key={r.month} className="border-t border-border"><td className="py-2">{r.month}</td><td>{r.policy === 'steady_arva' ? 'Steady ARVA' : 'BMRI-timed ARVA'}</td><td>{r.revisionId}</td><td>{r.recommendedBtc.toFixed(8)}</td><td>${r.recommendedFiatAtSpot.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td><td>${r.spotPrice.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td><td>{r.bmriIndex == null ? '—' : r.bmriIndex.toFixed(1)}</td><td>{r.cycleMultiplier.toFixed(2)}×</td></tr>)}</tbody></table></div>}</section>
        <section><h4 className="mb-2 text-body font-semibold text-slate-100">Balance reconciliations</h4>{bundle.reconciliations.length === 0 ? <p className="text-small text-muted">No balance reconciliation has been recorded.</p> : <div className="overflow-x-auto"><table className="w-full text-small tabular-nums"><thead className="text-left text-muted"><tr><th>Date</th><th>Observed BTC</th><th>Ledger BTC</th><th>Adjustment</th></tr></thead><tbody>{[...bundle.reconciliations].sort((a, b) => b.date.localeCompare(a.date)).map(r => <tr key={r.id} className="border-t border-border"><td className="py-2">{r.date}</td><td>{r.observedBtcBalance.toFixed(8)}</td><td>{r.replayedBtcBalance.toFixed(8)}</td><td>{r.adjustmentBtc.toFixed(8)}</td></tr>)}</tbody></table></div>}</section>
      </div>
    </details>
  </div>
}
