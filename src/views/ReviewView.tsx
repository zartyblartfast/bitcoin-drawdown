import type { ReviewLog, ReviewEntry, PhaseInfo } from '../engine'
import { fmt$ } from '../ui'

export function ReviewView({ log, onUpdate, phase }: { log: ReviewLog; onUpdate: (e: ReviewEntry) => void; phase: PhaseInfo }) {
  return (
    <div className="space-y-4">
      <h3 className="text-h2 text-slate-200">Review Log</h3>
      {phase.phase === 'active_drawdown' && (
        <div className="text-small text-accent-soft bg-card rounded p-3 border border-border">
          <p>You are in the active drawdown phase.</p>
          <p>Monthly recommendations appear here. During drawdown, record actual withdrawals to keep the projection accurate. You can come back and correct past months.</p>
          <p className="mt-2">To add an entry (demo): click below.</p>
          <button onClick={() => {
            const now = new Date()
            onUpdate({
              year: now.getFullYear(),
              month: now.getMonth() + 1,
              recommendedBtc: 0.01,
              recommendedFiat: 0,
              actualBtc: 0.01,
              actualFiat: 0,
              btcPrice: 60000,
              cycleMultiplier: 1.0,
              cycleRegime: 'neutral',
            })
          }} className="px-2 py-1 text-small rounded border border-border hover:border-accent mt-1">
            Record this month
          </button>
        </div>
      )}
      {log.entries.length === 0 ? (
        <p className="text-small text-muted">No entries recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-small tabular-nums">
            <thead className="text-left text-muted border-b border-border">
              <tr>
                <th className="py-1 pr-2">Date</th>
                <th className="py-1 pr-2">Rec BTC</th>
                <th className="py-1 pr-2">Actual BTC</th>
                <th className="py-1 pr-2">Rec $</th>
                <th className="py-1 pr-2">Actual $</th>
                <th className="py-1 pr-2">Mult</th>
              </tr>
            </thead>
            <tbody>
              {log.entries.map((e, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="py-1 pr-2">{e.year}-{String(e.month).padStart(2, '0')}</td>
                  <td className="py-1 pr-2">{e.recommendedBtc.toFixed(8)}</td>
                  <td className="py-1 pr-2">{e.actualBtc?.toFixed(8) ?? '—'}</td>
                  <td className="py-1 pr-2">{fmt$(e.recommendedFiat)}</td>
                  <td className="py-1 pr-2">{e.actualFiat !== null ? fmt$(e.actualFiat) : '—'}</td>
                  <td className="py-1 pr-2">{e.cycleMultiplier.toFixed(2)}x</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
