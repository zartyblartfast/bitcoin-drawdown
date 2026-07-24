import { useState, type ReactNode } from 'react'
import type { WithdrawalPolicy } from '../engine'

const OPTIONS: readonly { policy: WithdrawalPolicy; label: string }[] = [
  { policy: 'steady_arva', label: 'Steady ARVA' },
  { policy: 'bmri_timed_arva', label: 'BMRI-timed ARVA' },
]

const SUMMARY: Record<WithdrawalPolicy, string> = {
  steady_arva: 'Selected: Steady ARVA keeps the monthly ARVA schedule even through cycle changes.',
  bmri_timed_arva: 'Selected: BMRI-timed ARVA shifts the same ARVA schedule between weaker and stronger market conditions.',
}

export function WithdrawalPolicySelector({ policy, onSelect, evidence }: {
  policy: WithdrawalPolicy
  onSelect: (policy: WithdrawalPolicy) => void
  evidence?: ReactNode
}) {
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  return (
    <div className="mt-4 pt-4 border-t border-border">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-body font-medium text-slate-200">Withdrawal timing</span>
        <div className="inline-flex rounded-lg border border-border p-1" role="radiogroup" aria-label="Withdrawal policy">
          {OPTIONS.map((option, index) => {
            const selected = option.policy === policy
            return <button
              key={option.policy}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelect(option.policy)}
              onKeyDown={event => {
                const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                  ? -1
                  : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? 1
                    : 0
                if (direction === 0) return
                event.preventDefault()
                const nextIndex = (index + direction + OPTIONS.length) % OPTIONS.length
                const next = OPTIONS[nextIndex]!
                ;(event.currentTarget.parentElement?.querySelectorAll('button')[nextIndex] as HTMLButtonElement | undefined)?.focus()
                onSelect(next.policy)
              }}
              className={`rounded-md px-3 py-2 text-small font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card ${selected
                ? 'bg-accent/15 text-accent'
                : 'text-muted hover:bg-card-soft hover:text-slate-100'
              }`}
            >{option.label}</button>
          })}
        </div>
        <span className="text-small text-slate-200">{SUMMARY[policy]}</span>
        <details className="basis-full text-small text-muted" onToggle={event => setEvidenceOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            Compare timing choices — historical evidence · Observed history and modelled tails are shown separately inside.
          </summary>
          {evidenceOpen && <div className="mt-4">{evidence ?? <p>Comparison evidence is available after live market history loads.</p>}</div>}
        </details>
      </div>
    </div>
  )
}
