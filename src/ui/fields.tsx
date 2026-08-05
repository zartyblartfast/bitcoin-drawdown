import { useState, useEffect, type ReactNode } from 'react'

/**
 * Scenario form fields. All three share one visual treatment: small muted
 * label above a recessed input that fills its grid cell. The label wraps the
 * input so click targets stay generous.
 */

const INPUT_CLASS =
  'w-full bg-card-soft border border-border rounded-lg px-3 py-2 text-body tabular-nums focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/30'

export function syncNumericDraft(draft: string, value: number): string {
  const parsed = Number(draft)
  return draft.trim() === '' || !Number.isFinite(parsed) || parsed !== value ? String(value) : draft
}

export function NumField({ label, labelAccessory, value, onChange }: {
  label: string
  /** Optional compact control aligned with the label, such as contextual help. */
  labelAccessory?: ReactNode
  value: number
  onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => {
    setDraft(prev => syncNumericDraft(prev, value))
  }, [value])
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="inline-flex items-center gap-1.5 text-small font-medium text-slate-100">{label}{labelAccessory}</span>
      <input
        type="number"
        value={draft}
        onChange={e => {
          const raw = e.target.value
          setDraft(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) onChange(parsed)
        }}
        onBlur={() => {
          if (draft.trim() === '' || !Number.isFinite(Number(draft))) setDraft(String(value))
        }}
        className={INPUT_CLASS} />
    </label>
  )
}

/**
 * Decimal entry (BTC balances) needs finer control than a number spinner:
 * plain text with inputMode="decimal", the numeric scenario value only updates
 * when the draft parses to a finite number, and the last valid value is
 * restored on blur if the field is blank/invalid.
 */
export function DecimalField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  // Re-sync when the value changes EXTERNALLY (config import / reset-to-defaults).
  // Comparing Number(draft) to value instead of stringifying blindly avoids
  // clobbering in-progress typing like "4." (parses to 4 === value → untouched),
  // while a genuine external change (draft "9", incoming 4.2) is picked up.
  useEffect(() => {
    setDraft(prev => syncNumericDraft(prev, value))
  }, [value])
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="text-small font-medium text-slate-100">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={e => {
          const raw = e.target.value
          setDraft(raw)
          const parsed = Number(raw)
          if (raw.trim() !== '' && Number.isFinite(parsed)) onChange(parsed)
        }}
        onBlur={() => {
          if (draft.trim() === '' || !Number.isFinite(Number(draft))) setDraft(String(value))
        }}
        className={INPUT_CLASS}
      />
    </label>
  )
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    setDraft(value)
  }, [value])
  return (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="text-small font-medium text-slate-100">{label}</span>
      <input
        type="text"
        value={draft}
        onChange={e => {
          setDraft(e.target.value)
          onChange(e.target.value)
        }}
        onBlur={() => {
          if (draft !== value) setDraft(value)
        }}
        className={INPUT_CLASS} />
    </label>
  )
}
