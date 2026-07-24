import { useState } from 'react'
import type { MonitoringPhase, PlanBundle, ProjectionRow } from '../engine'
import { createReconciliation, deriveMonthStatus, replayLedger } from '../engine'

const nowDate = () => new Date().toISOString().slice(0, 10)
const monthKey = () => nowDate().slice(0, 7)

type DataStatus = 'ready' | 'unavailable'

export function ReviewView({ bundle, phase, currentRow, dataStatus, onChange }: {
  bundle: PlanBundle
  phase: MonitoringPhase
  currentRow: ProjectionRow | null
  dataStatus: DataStatus
  onChange: (bundle: PlanBundle) => void
}) {
  const [actual, setActual] = useState('')
  const [fiat, setFiat] = useState('')
  const [observedBalance, setObservedBalance] = useState('')
  const month = monthKey()
  const ledger = replayLedger(bundle, nowDate())
  const status = deriveMonthStatus(bundle, month)
  const isDrawdown = phase.kind === 'drawdown'
  const canRecordFacts = phase.kind !== 'not_monitoring'

  const add = (kind: 'withdrawal' | 'no_withdrawal' | 'btc_added') => {
    const amount = kind === 'no_withdrawal' ? 0 : Number(actual)
    if (!Number.isFinite(amount) || amount < 0) return
    const at = new Date().toISOString()
    const event = { id: crypto.randomUUID(), date: nowDate(), kind, btcAmount: amount, fiatReceived: fiat === '' ? null : Number(fiat), note: null, createdAt: at, updatedAt: at }
    const recommendations = isDrawdown && currentRow && !bundle.recommendations.some(r => r.month === month)
      ? [...bundle.recommendations, { month, capturedAt: at, revisionId: bundle.revisions.at(-1)!.id, policy: bundle.revisions.at(-1)!.policy, recommendedBtc: currentRow.recommendedBtc, recommendedFiatAtSpot: currentRow.recommendedFiat, spotPrice: currentRow.btcPrice, bmriIndex: currentRow.bmriIndex, cycleMultiplier: currentRow.cycleMultiplier, cycleRegime: currentRow.cycleRegime, reason: 'Monthly recommendation captured at review.' }]
      : bundle.recommendations
    onChange({ ...bundle, events: [...bundle.events, event], recommendations })
    setActual(''); setFiat('')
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

  return <div className="space-y-6">
    <header><h3 className="text-h2 text-slate-100">Review this month</h3><p className="text-body text-muted mt-1">Record what actually happened. Your BTC facts re-balance future modelled months; they do not rewrite history.</p></header>
    <section className="bg-card rounded-xl border border-border-strong p-5"><div className="grid sm:grid-cols-3 gap-4">
      <div><p className="text-small text-muted">{isDrawdown ? 'Recommended this month' : 'Review status'}</p><p className="text-h2 text-slate-100 tabular-nums">{recommendation}</p></div>
      <div><p className="text-small text-muted">At current BTC price</p><p className="text-h2 text-slate-100 tabular-nums">{isDrawdown && currentRow && dataStatus === 'ready' ? `$${currentRow.recommendedFiat.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '—'}</p></div>
      <div><p className="text-small text-muted">Month status</p><p className="text-body text-accent-soft">{status.status.replaceAll('_', ' ')}</p></div>
    </div>{isDrawdown && dataStatus === 'unavailable' && <p className="mt-4 text-body text-danger">Live recommendation unavailable. Check the live-data error above and Retry; the app will not invent a zero withdrawal.</p>}</section>
    {canRecordFacts && <section className="bg-card rounded-xl border border-border p-5"><h4 className="text-body font-semibold text-slate-100">Record a dated BTC fact</h4><div className="grid sm:grid-cols-2 gap-3 mt-3"><label className="text-small text-muted">BTC amount<input value={actual} onChange={e => setActual(e.target.value)} inputMode="decimal" className="mt-1 block w-full rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="0.00000000" /></label>{isDrawdown && <label className="text-small text-muted">Fiat received (optional)<input value={fiat} onChange={e => setFiat(e.target.value)} inputMode="decimal" className="mt-1 block w-full rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="0" /></label>}</div><div className="flex flex-wrap gap-2 mt-4">{isDrawdown && <><button onClick={() => add('withdrawal')} className="px-3 py-2 rounded bg-accent text-slate-950 font-semibold">Record withdrawal</button><button onClick={() => add('no_withdrawal')} className="px-3 py-2 rounded border border-border text-slate-100">No withdrawal</button></>}<button onClick={() => add('btc_added')} className="px-3 py-2 rounded border border-border text-slate-100">Record BTC added</button></div></section>}
    {canRecordFacts && <section className="bg-card rounded-xl border border-border p-5"><h4 className="text-body font-semibold text-slate-100">Check your BTC balance</h4><p className="text-small text-muted mt-1">Ledger balance: {ledger.closingBtc.toFixed(8)} BTC. Enter an observed balance only when it differs; the difference is saved transparently as a reconciliation.</p><div className="flex gap-2 mt-3"><input value={observedBalance} onChange={e => setObservedBalance(e.target.value)} inputMode="decimal" className="rounded bg-slate-950 border border-border p-2 text-slate-100" placeholder="Observed BTC balance" /><button onClick={reconcile} className="px-3 py-2 rounded border border-border text-slate-100">Reconcile balance</button></div>{ledger.errors.map(error => <p key={error} className="text-small text-danger mt-2">{error}</p>)}</section>}
    <section><h4 className="text-body font-semibold text-slate-100 mb-2">Immutable review log</h4>{bundle.events.length === 0 ? <p className="text-small text-muted">No factual BTC events recorded yet.</p> : <div className="overflow-x-auto"><table className="w-full text-small"><thead className="text-left text-muted"><tr><th>Date</th><th>Type</th><th>BTC</th><th>Fiat</th></tr></thead><tbody>{[...bundle.events].sort((a,b) => b.date.localeCompare(a.date)).map(e => <tr key={e.id} className="border-t border-border"><td className="py-2">{e.date}</td><td>{e.kind.replaceAll('_', ' ')}</td><td>{e.btcAmount.toFixed(8)}</td><td>{e.fiatReceived == null ? '—' : `$${e.fiatReceived}`}</td></tr>)}</tbody></table></div>}</section>
    <section><h4 className="text-body font-semibold text-slate-100 mb-2">Recommendation snapshots</h4>{bundle.recommendations.length === 0 ? <p className="text-small text-muted">No monthly recommendation has been captured yet.</p> : <div className="overflow-x-auto"><table className="w-full text-small tabular-nums"><thead className="text-left text-muted"><tr><th>Month</th><th>Policy</th><th>Revision</th><th>Recommended BTC</th><th>Fiat at spot</th><th>Spot</th><th>BMRI</th><th>Multiplier</th></tr></thead><tbody>{[...bundle.recommendations].sort((a,b) => b.month.localeCompare(a.month)).map(r => <tr key={r.month} className="border-t border-border"><td className="py-2">{r.month}</td><td>{r.policy === 'steady_arva' ? 'Steady ARVA' : 'BMRI-timed ARVA'}</td><td>{r.revisionId}</td><td>{r.recommendedBtc.toFixed(8)}</td><td>${r.recommendedFiatAtSpot.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td><td>${r.spotPrice.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td><td>{r.bmriIndex == null ? '—' : r.bmriIndex.toFixed(1)}</td><td>{r.cycleMultiplier.toFixed(2)}×</td></tr>)}</tbody></table></div>}</section>
    <section><h4 className="text-body font-semibold text-slate-100 mb-2">Balance reconciliations</h4>{bundle.reconciliations.length === 0 ? <p className="text-small text-muted">No balance reconciliation has been recorded.</p> : <div className="overflow-x-auto"><table className="w-full text-small tabular-nums"><thead className="text-left text-muted"><tr><th>Date</th><th>Observed BTC</th><th>Ledger BTC</th><th>Adjustment</th></tr></thead><tbody>{[...bundle.reconciliations].sort((a,b) => b.date.localeCompare(a.date)).map(r => <tr key={r.id} className="border-t border-border"><td className="py-2">{r.date}</td><td>{r.observedBtcBalance.toFixed(8)}</td><td>{r.replayedBtcBalance.toFixed(8)}</td><td>{r.adjustmentBtc.toFixed(8)}</td></tr>)}</tbody></table></div>}</section>
  </div>
}
