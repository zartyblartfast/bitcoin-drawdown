import { useState, useEffect, useRef, type ReactNode } from 'react'

/**
 * (i) info popover — the home for explanatory prose that would otherwise sit
 * inline. Plain React state (no library): click the dot to toggle, ✕ or
 * outside-click to close. `caption` is a short plain-language line shown bold
 * at the top of the panel; `children` carry the detail. Rendered relative to
 * the trigger so it never needs a portal.
 */
export function Info({ caption, children }: { caption: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])
  return (
    <span ref={ref} className="relative inline-flex align-middle">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label={open ? 'Close info' : `More info: ${caption}`}
        aria-expanded={open}
        className={`w-7 h-7 rounded-full border-2 text-[14px] font-bold leading-none inline-flex items-center justify-center bg-card-soft shadow-sm shadow-black/50 transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-app ${
          open
            ? 'border-accent bg-accent text-app'
            : 'border-accent/80 text-accent-soft hover:border-accent hover:bg-accent hover:text-app'
        }`}>
        i
      </button>
      {open && (
        <div className="absolute z-30 left-0 top-6 w-72 max-w-[calc(100vw-3rem)] rounded-lg border border-border bg-card p-3 shadow-xl shadow-black/40 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="text-small font-semibold text-slate-200">{caption}</div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close"
              className="text-muted hover:text-slate-200 text-small leading-none px-1">✕</button>
          </div>
          {children && <div className="text-small text-muted mt-1.5 space-y-1.5">{children}</div>}
        </div>
      )}
    </span>
  )
}
