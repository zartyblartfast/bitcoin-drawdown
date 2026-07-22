import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  runBacktest, inferPhase, loadReviewLog, saveReviewLog, upsertEntry, buildFanSeries,
  buildFanTooltipRows, buildWindowSeries, deriveTimeline, buildPreInitiationPath,
  resampleToMonthEnd, fitPowerLaw,
  loadConfig, saveConfig, clearConfig, exportConfigJson, importConfigJson,
  DEFAULT_PERSISTED_CONFIG,
  DEFAULT_CYCLE_CONFIG, type DrawdownInput, type BacktestResult, type BacktestWindowResult, type PhaseInfo,
  type ReviewLog, type ReviewEntry,
  INCOME_SHAPE_PRESETS, presetForDiscount, detectTailCollapse,
  runForwardPlan, type ForwardPlanResult,
} from './engine'
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts'
import { getMeanReversionIndex, getPrice } from './services/bitcoin-card'
import type { MeanReversionIndex } from './services/bitcoin-card/types.js'

const DEFAULT_INPUT: DrawdownInput = DEFAULT_PERSISTED_CONFIG.input
const DEFAULT_INFLATION_PCT = DEFAULT_PERSISTED_CONFIG.inflationPct

function fmt$(n: number): string {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function btc(n: number): string {
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 8, maximumFractionDigits: 8 })} BTC`
}

export default function App() {
  // Restore the saved scenario once at startup (localStorage); fall back to
  // defaults when nothing is stored or the stored entry is corrupt.
  const [initialConfig] = useState(() => loadConfig())
  const [input, setInput] = useState<DrawdownInput>(() => initialConfig?.input ?? DEFAULT_INPUT)
  // Assumed fiat inflation, %/yr. Display-only: deflates the nominal
  // (path-price) income chart to initiation-year purchasing power. Not part of
  // DrawdownInput — it does not affect the withdrawal math.
  const [inflationPct, setInflationPct] = useState(() => initialConfig?.inflationPct ?? DEFAULT_INFLATION_PCT)
  const [configMessage, setConfigMessage] = useState<string | null>(null)
  const importFileRef = useRef<HTMLInputElement>(null)
  const [bmriData, setBmriData] = useState<MeanReversionIndex | null>(null)
  const [spotPrice, setSpotPrice] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backtest, setBacktest] = useState<BacktestResult | null>(null)
  const [forwardPlan, setForwardPlan] = useState<ForwardPlanResult | null>(null)
  const [reviewLog, setReviewLog] = useState<ReviewLog>(() => loadReviewLog())
  const [phase, setPhase] = useState<PhaseInfo>(() => inferPhase(input))
  const [tab, setTab] = useState<'plan' | 'windows' | 'backtest' | 'review'>('plan')

  // Autosave the scenario to localStorage on every change. This is the
  // same-browser store; cross-device restore uses the JSON export below.
  useEffect(() => {
    saveConfig({ version: DEFAULT_PERSISTED_CONFIG.version, input, inflationPct })
  }, [input, inflationPct])

  // Fetch live Bitcoin data. There is NO stale-data fallback by design: a dead
  // API surfaces as a clear, actionable error panel (with Retry) instead of
  // silently showing outdated numbers, which previously caused confusing
  // behaviour changes when the window set shifted with fresh history.
  const fetchData = () => {
    setLoading(true)
    setError(null)
    Promise.all([
      getMeanReversionIndex().catch(e => { throw new Error(e instanceof Error ? e.message : String(e)) }),
      getPrice('USD').catch(e => { throw new Error(e instanceof Error ? e.message : String(e)) }),
    ]).then(([bmri, priceData]) => {
      setBmriData(bmri)
      setSpotPrice(priceData.price)
    }).catch(e => {
      setBmriData(null)
      setSpotPrice(null)
      setError(e instanceof Error ? e.message : 'Fetch failed')
    }).finally(() => setLoading(false))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fetchData, [])

  useEffect(() => {
    if (!bmriData) return
    setPhase(inferPhase(input))
    const result = runBacktest(input, bmriData, DEFAULT_CYCLE_CONFIG, 8)
    setBacktest(result)
    // Forward plan: same live data, one deterministic seed. Pure + cheap
    // (a few hundred months per stitched run, 9 runs incl. the pause sweep).
    try {
      setForwardPlan(runForwardPlan(input, bmriData))
    } catch {
      setForwardPlan(null)
    }
  }, [input, bmriData])

  // Two-stage timeline + pre-initiation projection (forward-looking, anchored to
  // live spot). Derived, not simulated: the stack's coin amount is unchanged by
  // price movement; only its projected fiat value at initiation moves.
  const timeline = deriveTimeline(input)
  const preInitiation = (() => {
    if (!bmriData || !spotPrice || timeline.preInitiationMonths <= 0) return null
    const monthly = resampleToMonthEnd(bmriData.history)
    if (monthly.length === 0) return null
    let fit
    try {
      fit = fitPowerLaw(bmriData.history.map(p => ({ date: p.date, price: p.price })), [0.5])
    } catch {
      return null
    }
    const lastDate = monthly[monthly.length - 1]!.date
    const path = buildPreInitiationPath(input, fit, lastDate, spotPrice)
    const priceAtInitiation = path.length > 0 ? path[path.length - 1]! : spotPrice
    return { months: timeline.preInitiationMonths, priceAtInitiation, stackFiatAtInitiation: priceAtInitiation * input.btcBalance }
  })()

  const set = <K extends keyof DrawdownInput>(key: K, value: DrawdownInput[K]) =>
    setInput(prev => ({ ...prev, [key]: value }))

  const handleReview = (entry: ReviewEntry) => {
    const updated = upsertEntry(reviewLog, entry)
    setReviewLog(updated)
    saveReviewLog(updated)
  }

  // Download the current scenario as a pretty-printed JSON file — the
  // portable cross-device form (VPS and laptop have separate localStorage).
  const handleExport = () => {
    const json = exportConfigJson({ version: DEFAULT_PERSISTED_CONFIG.version, input, inflationPct })
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'bitcoin-drawdown-config.json'
    a.click()
    URL.revokeObjectURL(url)
    setConfigMessage('Config exported — copy the file to your other device and Import it there.')
  }

  // Import a previously exported JSON file. Invalid files never touch the
  // live scenario; all problems are shown inline.
  const handleImportFile = async (file: File) => {
    const text = await file.text()
    const result = importConfigJson(text)
    if (!result.config) {
      setConfigMessage(`Import failed: ${result.errors.join('; ')}`)
      return
    }
    setInput(result.config.input)
    setInflationPct(result.config.inflationPct)
    setConfigMessage(`Imported config from ${file.name}.`)
  }

  // Drop the saved scenario and return every field to the app defaults.
  const handleReset = () => {
    clearConfig()
    setInput(DEFAULT_INPUT)
    setInflationPct(DEFAULT_INFLATION_PCT)
    setConfigMessage('Config reset to defaults.')
  }

  return (
    <div className="min-h-screen p-4 sm:p-6 lg:p-8 w-full max-w-[min(100%,96rem)] mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-accent">Bitcoin Drawdown</h1>
        <p className="text-sm text-muted mt-1">
          Model Bitcoin-backed retirement income using historical cycle data.
          For modelling and education only — not financial, investment, tax, or retirement advice.
        </p>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        {loading && <span className="text-accent-soft">Loading BMRI data...</span>}
        {spotPrice && (
          <span className="text-slate-100 font-medium tabular-nums">BTC {fmt$(spotPrice)}</span>
        )}
        {bmriData && (
          <span className="text-muted inline-flex items-center gap-1.5">
            BMRI {Math.round(bmriData.latest.liteIndex)} · {backtest?.currentRegime?.replace('_', ' ') ?? 'unknown'}
            <Info caption="Bitcoin Mean Reversion Index (BMRI)">
              <p>
                A 0–100 measure of where Bitcoin sits versus its own history: low numbers mean historically cheap
                (deep value), high numbers mean historically stretched. The strategy reads it each month to scale
                your withdrawal — pausing or shrinking it when Bitcoin is weak, paying deferred amounts back when
                it recovers.
              </p>
            </Info>
          </span>
        )}
        <span className="text-muted">Phase: {phase.phase.replace('_', ' ')}</span>
      </div>

      {error && !loading && (
        <div className="mb-6 rounded-lg border border-danger/60 bg-danger/10 p-4" role="alert">
          <h2 className="text-sm font-semibold text-danger mb-2">Live data unavailable</h2>
          <p className="text-xs text-slate-200 whitespace-pre-line mb-3">{error}</p>
          <button
            onClick={fetchData}
            className="px-3 py-1.5 text-xs rounded border border-danger text-danger hover:bg-danger/20 transition-colors">
            Retry
          </button>
        </div>
      )}

      <section className="mb-6 bg-card-soft rounded-lg border border-border p-4 relative overflow-visible">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">Scenario</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
          <TextField label="Position as-of" value={input.preInitiationDate} onChange={v => set('preInitiationDate', v)} />
          <NumField label="Age then" value={input.ageAtPreInitiation} onChange={v => set('ageAtPreInitiation', v)} />
          <DecimalField label="BTC balance" value={input.btcBalance} onChange={v => set('btcBalance', v)} />
          <TextField label="Drawdown starts" value={input.initiationDate} onChange={v => set('initiationDate', v)} />
          <NumField label="Planning age" value={input.planningAge} onChange={v => set('planningAge', v)} />
          <NumField label="Keep aside %" value={input.retentionPct} onChange={v => set('retentionPct', v)} />
          <DecimalField label="Inflation %" value={inflationPct} onChange={setInflationPct} />
        </div>
        <IncomeShapeSelector
          planningDiscountPct={input.planningDiscountPct}
          onSelect={v => set('planningDiscountPct', v)}
        />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Info caption="Scenario tools">
            <p>Your scenario auto-saves in this browser.</p>
            <p>Export copies it to a JSON file for your other device; Import loads such a file. Reset returns every field to the app defaults.</p>
            <p className="flex gap-2 pt-1">
              <button onClick={handleExport}
                className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
                Export
              </button>
              <button onClick={() => importFileRef.current?.click()}
                className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
                Import
              </button>
              <button onClick={handleReset}
                className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-danger transition-colors">
                Reset
              </button>
            </p>
          </Info>
          <input
            ref={importFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) void handleImportFile(file)
              e.target.value = '' // allow re-importing the same file
            }}
          />
          {configMessage && <span className="text-xs text-accent-soft">{configMessage}</span>}
        </div>
        {timeline.preInitiationMonths > 0 && (
          <p className="text-sm text-muted mt-3">
            {timeline.preInitiationMonths} months until drawdowns begin — you'll be {timeline.ageAtInitiation.toFixed(1)},
            then {timeline.drawdownMonths} months to age {input.planningAge}.
            {preInitiation && (
              <> Projected stack at initiation: <span className="text-slate-100 tabular-nums">{fmt$(preInitiation.stackFiatAtInitiation)}</span>.</>
            )}
            <Info caption="The pre-initiation stage">
              <p>
                Between now and your start month your coins ride the projection untouched — price only changes what
                the stack is worth at initiation ({preInitiation ? `${fmt$(preInitiation.priceAtInitiation)}/BTC projected` : 'projection unavailable'}),
                never how many coins you hold. The projection drifts with today's market until initiation.
              </p>
              <p>The historical windows replay only the drawdown stage over the shortened horizon.</p>
            </Info>
          </p>
        )}
      </section>

      <section className="mb-6">
        <div className="flex gap-1 mb-4 border-b border-border">
          {(['plan', 'windows', 'backtest', 'review'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-2 text-sm capitalize border-b-2 transition-colors ${
                tab === t ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-slate-200'
              }`}>
              {t === 'plan' ? 'Your plan' : t === 'windows' ? 'Income ranges' : t}
            </button>
          ))}
        </div>

        {tab === 'plan' && forwardPlan && <PlanView plan={forwardPlan} input={input} />}
        {tab === 'backtest' && backtest && <BacktestView result={backtest} planningAge={input.planningAge} initiationDate={input.initiationDate} />}
        {tab === 'windows' && backtest && backtest.windows.length > 0 && (
          <WindowsView backtest={backtest} planningAge={input.planningAge} initiationDate={input.initiationDate} inflationPct={inflationPct} />
        )}
        {tab === 'review' && (
          <ReviewView log={reviewLog} onUpdate={handleReview} phase={phase} />
        )}
      </section>

      <footer className="mt-8 text-xs text-muted border-t border-border pt-4">
        For modelling and education only. Not financial, investment, tax, or retirement advice.
        No custody, no trading, no wallet access. BMRI from Checkonchain (public chart scrape).
      </footer>
    </div>
  )
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <input type="number" value={value} onChange={e => onChange(Number(e.target.value))}
        className="bg-card border border-border rounded px-2 py-1 text-sm tabular-nums focus:outline-none focus:border-accent" />
    </label>
  )
}

function DecimalField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  // Re-sync when the value changes EXTERNALLY (config import / reset-to-defaults).
  // Comparing Number(draft) to value instead of stringifying blindly avoids
  // clobbering in-progress typing like "4." (parses to 4 === value → untouched),
  // while a genuine external change (draft "9", incoming 4.2) is picked up.
  useEffect(() => {
    setDraft(prev => (Number(prev) !== value ? String(value) : prev))
  }, [value])
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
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
        className="bg-card border border-border rounded px-2 py-1 text-sm tabular-nums focus:outline-none focus:border-accent"
      />
    </label>
  )
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <input type="text" value={value} onChange={e => onChange(e.target.value)}
        className="bg-card border border-border rounded px-2 py-1 text-sm tabular-nums focus:outline-none focus:border-accent" />
    </label>
  )
}

/**
 * (i) info popover — the home for explanatory prose that used to sit inline.
 * Plain React state (no library): click the dot to toggle, ✕ or outside-click
 * to close. `caption` is a short plain-language line shown bold at the top of
 * the panel; `children` carry the detail. Rendered relative to the trigger so
 * it never needs a portal.
 */
function Info({ caption, children }: { caption: string; children?: ReactNode }) {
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
        className={`w-4 h-4 rounded-full border text-[10px] leading-none inline-flex items-center justify-center transition-colors ${
          open ? 'border-accent text-accent' : 'border-border text-muted hover:text-slate-200 hover:border-accent'
        }`}>
        i
      </button>
      {open && (
        <div className="absolute z-30 left-0 top-6 w-72 max-w-[calc(100vw-3rem)] rounded-lg border border-border bg-card p-3 shadow-xl shadow-black/40 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200">{caption}</div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close"
              className="text-muted hover:text-slate-200 text-xs leading-none px-1">✕</button>
          </div>
          {children && <div className="text-xs text-muted mt-1.5 space-y-1.5">{children}</div>}
        </div>
      )}
    </span>
  )
}

/**
 * Plain-language income-shape selector. A preset simply SETS planningDiscountPct;
 * it is a layer on top of the numeric field, not a replacement. The fine-tune
 * spinner sits inline on the same row; the selector reads "Custom" whenever the
 * value is off-preset (so the two never disagree). The selected preset's blurb
 * lives behind an (i) dot instead of a permanent paragraph.
 */
function IncomeShapeSelector({ planningDiscountPct, onSelect }: {
  planningDiscountPct: number
  onSelect: (planningDiscountPct: number) => void
}) {
  const active = presetForDiscount(planningDiscountPct)
  return (
    <div className="mt-4">
      <div className="text-xs text-muted mb-1.5">
        Income shape — how your monthly income is spread across retirement
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {INCOME_SHAPE_PRESETS.map(p => {
          const selected = active?.id === p.id
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.planningDiscountPct)}
              className={`px-3 py-1.5 text-xs rounded border transition-colors ${
                selected
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-border text-muted hover:text-slate-200 hover:border-accent'
              }`}
            >
              {p.label}
            </button>
          )
        })}
        {active ? (
          <Info caption={active.label}>
            <p>{active.blurb}</p>
            <p>This sets the planning discount rate to {active.planningDiscountPct}% — the assumed growth of your
              unspent coins used for budgeting. Lower = cautious early spending with a rising tail; higher =
              more income now, but the tail can fall away if Bitcoin underdelivers late.</p>
          </Info>
        ) : (
          <span className="px-3 py-1.5 text-xs rounded border border-accent/50 text-accent-soft">
            Custom
          </span>
        )}
        <label className="flex items-center gap-1.5 text-xs text-muted ml-2">
          Fine-tune
          <input
            type="number"
            value={planningDiscountPct}
            onChange={e => onSelect(Number(e.target.value))}
            className="w-16 bg-card border border-border rounded px-2 py-1 text-sm tabular-nums focus:outline-none focus:border-accent"
          />
          %
        </label>
      </div>
    </div>
  )
}

/**
 * PlanView — the forward "what do I get?" tab. Leads with the monthly income
 * answer, then the shape in plain words, then ONE combined chart (income at
 * that month's projected price + BTC balance), then the pause note and the
 * tail-collapse warning. All numbers come from the stitched projection
 * (power-law trend + replayed historical cycle blocks); the smooth trend-only
 * path is drawn dashed as the no-cycles comparison, never as the headline.
 */
function PlanView({ plan, input }: { plan: ForwardPlanResult; input: DrawdownInput }) {
  const { stats, stitched, smooth } = plan
  const rows = stitched.rows

  // Shape-in-words: compare the two ends of the plan. The thresholds are
  // deliberately coarse — this sentence is orientation, not measurement.
  const start = stats.startingMonthlyIncome
  const end = stats.finalYearMonthlyIncome
  const shape = start > 0 && end > 0
    ? end >= start * 1.2 ? 'rises toward the later years'
    : end <= start / 1.2 ? 'is higher at the start and tapers off'
    : 'stays roughly level'
    : end > start ? 'rises toward the later years' : 'tapers off toward the later years'

  const finalBtc = stitched.summary.finalBtcBalance
  const retentionBtc = input.btcBalance * (input.retentionPct / 100)
  const endPhrase = input.retentionPct > 0 && finalBtc <= retentionBtc * 1.001
    ? `${input.retentionPct}% kept aside as agreed`
    : finalBtc > 0.00000001
      ? `${btc(finalBtc)} left at age ${input.planningAge}`
      : `stack fully used by age ${input.planningAge} — as designed`

  // Pause note, aggregated across the engine's 8-seed sweep so one lucky seed
  // can't claim "never pauses". A full pause only triggers in an extreme crash
  // (BMRI in the teens); replayed history rarely produces it — say so honestly.
  const pauses = stats.pauses
  const pauseNote = pauses.seeds === 0
    ? 'This projection ran on a simplified flat-price path, so the pause behaviour of the real strategy is not shown here.'
    : pauses.shareOfSeedsWithPause === 0
      ? 'Full pauses are rare — they only trigger in an extreme crash, and none occurred in the replayed cycles. ' +
        'Withdrawals still shrink automatically whenever Bitcoin is weak, and any skipped amount is paid out on top of later withdrawals when conditions improve.'
      : `In the replayed historical cycles, withdrawals were fully paused in about ${Math.round(pauses.medianMonths)} month${Math.round(pauses.medianMonths) === 1 ? '' : 's'} ` +
        `(median across ${pauses.seeds} replays; ${Math.round(pauses.shareOfSeedsWithPause * 100)}% of replays paused at least once). ` +
        'Paused months are not lost — the skipped Bitcoin is paid out on top of later withdrawals when conditions improve.'

  // Method notes for the (i) popover: engine warnings minus the price-anchor
  // line, which the "How to read this chart" popover already states.
  const methodNotes = plan.warnings.filter(w => !w.startsWith('Forward projection: anchored'))

  // Tail collapse on the forward stitched path — same detector as the backtest.
  const collapse = detectTailCollapse(rows.map(r => r.actualFiat), rows.length)

  const depletionAge = stitched.summary.depletionAgeFraction

  return (
    <div className="space-y-6">
      {/* ── Headline: what do I get monthly ── */}
      <div>
        <p className="text-lg text-slate-100">
          About <span className="font-bold text-accent tabular-nums">{fmt$(start)}</span> a month to start.
        </p>
        <p className="text-sm text-muted mt-1">
          Over the plan your income {shape} — about {fmt$(end)} a month in the final year —
          with {endPhrase}.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card label="Monthly income, first year" value={fmt$(start)} />
        <Card label="Monthly income, final year" value={fmt$(end)} />
        <Card label={`BTC left at ${input.planningAge}`} value={finalBtc > 0.00000001 ? btc(finalBtc) : '—'}
          title={input.retentionPct > 0 ? 'The retention floor: this much is never spent' : 'Designed to amortize to zero at the planning age'} />
        <Card label="Stack lasts until"
          value={depletionAge !== null ? `age ${depletionAge.toFixed(1)}` : `age ${input.planningAge}+`}
          tone={depletionAge !== null && depletionAge < input.planningAge - 1 ? 'danger' : 'success'} />
      </div>

      {/* ── The one chart: income (left axis) + balance (right axis) ── */}
      <PlanChart stitched={stitched} smooth={smooth} initiationDate={input.initiationDate} spotPrice={plan.spotPrice} anchorMonth={plan.anchorMonth} pauseNote={pauseNote} methodNotes={methodNotes} />

      {/* ── Tail collapse warning (conditional) ── */}
      {collapse && (
        <div className="text-xs bg-danger/10 border border-danger/40 rounded p-3 text-slate-200">
          <div className="font-semibold text-danger mb-1">⚠ Income falls off a cliff late in this plan</div>
          <p className="text-muted">
            On this projection your monthly income peaks around {fmt$(collapse.peakMonthly)} but falls to about{' '}
            {fmt$(collapse.tailMonthly)} with years of the plan still left — the signature of front-loading
            (a high planning discount rate). Choosing <span className="text-slate-200">"More income later"</span>{' '}
            in the scenario above makes the tail grow instead, at the cost of smaller withdrawals early on.
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * The single Plan chart: monthly income at that month's projected price (left
 * axis, $) and BTC balance (right axis), stitched solid vs smooth dashed.
 * Linear scales: unlike the backtest fan there is no model-assumption tail
 * here — both lines are real simulated months to the planning age, so the
 * chart stops where the plan stops.
 */
function PlanChart({ stitched, smooth, initiationDate, spotPrice, anchorMonth, pauseNote, methodNotes }: {
  stitched: ForwardPlanResult['stitched']
  smooth: ForwardPlanResult['smooth']
  initiationDate: string
  spotPrice: number
  anchorMonth: string
  pauseNote: string
  methodNotes: string[]
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const chartData = stitched.rows.map((r, i) => ({
    month: i,
    incomeStitched: Math.max(r.actualFiat, 0),
    incomeSmooth: smooth.rows[i] ? Math.max(smooth.rows[i]!.actualFiat, 0) : undefined,
    balanceStitched: r.endBtc,
    balanceSmooth: smooth.rows[i]?.endBtc,
  }))
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-200">Your income and Bitcoin balance over the plan</h3>
      <p className="text-xs text-muted mb-2">Monthly income at that month's projected price (left, $) · balance (right, BTC)</p>
      <div className="h-72 w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 4, right: 12, bottom: 4, left: 8 }}>
            <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.4} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={{ fontSize: 11, fill: '#94a3b8' }}
              interval={23} stroke="#475569" />
            <YAxis yAxisId="income" tickFormatter={v => fmt$(v as number)} tick={{ fontSize: 11, fill: '#94a3b8' }}
              width={70} stroke="#475569" />
            <YAxis yAxisId="balance" orientation="right" tickFormatter={v => (v as number).toFixed(2)}
              tick={{ fontSize: 11, fill: '#94a3b8' }} width={50} stroke="#475569" />
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', fontSize: 12 }}
              labelFormatter={m => `Month ${m} (${tickYear(m as number)})`}
              formatter={(value: number, name: string) => {
                switch (name) {
                  case 'incomeStitched': return [fmt$(value), 'income (cycles replayed)']
                  case 'incomeSmooth': return [fmt$(value), 'income (trend only)']
                  case 'balanceStitched': return [`${value.toFixed(4)} BTC`, 'balance (cycles replayed)']
                  case 'balanceSmooth': return [`${value.toFixed(4)} BTC`, 'balance (trend only)']
                  default: return [value, name]
                }
              }}
            />
            <Line yAxisId="income" dataKey="incomeStitched" stroke="#fbbf24" dot={false} strokeWidth={2} name="incomeStitched" />
            <Line yAxisId="income" dataKey="incomeSmooth" stroke="#fbbf24" strokeOpacity={0.55} strokeDasharray="5 4" dot={false} strokeWidth={1.25} name="incomeSmooth" />
            <Line yAxisId="balance" dataKey="balanceStitched" stroke="#38bdf8" dot={false} strokeWidth={1.5} name="balanceStitched" />
            <Line yAxisId="balance" dataKey="balanceSmooth" stroke="#38bdf8" strokeOpacity={0.55} strokeDasharray="5 4" dot={false} strokeWidth={1} name="balanceSmooth" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: '#fbbf24' }} /> monthly income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: '#38bdf8' }} /> BTC balance
        </span>
        <span>solid = cycles replayed · dashed = trend only</span>
        <Info caption="How to read this chart">
          <p>
            Solid lines: one plausible future — Bitcoin's long-term growth trend with real historical cycle ups
            and downs replayed along it. Dashed lines: the growth trend alone, no cycles — the comparison floor.
          </p>
          <p>
            This is a planning projection, not a price forecast. It is anchored to today's price
            ({fmt$(spotPrice)}, {anchorMonth}).
          </p>
        </Info>
        <Info caption="When Bitcoin is weak">
          <p>{pauseNote}</p>
        </Info>
        {methodNotes.length > 0 && (
          <Info caption="How this projection is built">
            {methodNotes.map((w, i) => <p key={i}>{w}</p>)}
          </Info>
        )}
      </div>
    </div>
  )
}

function BacktestView({ result, planningAge, initiationDate }: { result: BacktestResult; planningAge: number; initiationDate: string }) {
  const s = result.summary
  const comparison = currentPriceComparison(result)
  const collapse = tailCollapseSummary(result)
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Card label="Avg monthly @ current price" value={fmt$(comparison.avg)} />
        <Card label="Min monthly @ current price" value={fmt$(comparison.min)} />
        <Card label="Max monthly @ current price" value={fmt$(comparison.max)} />
        <Card label="Avg final BTC" value={btc(s.avgFinalBtc)} />
        <Card label="Windows" value={String(result.matchingWindows)} />
      </div>

      {result.warnings.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer hover:text-slate-200">Method notes ({result.warnings.length})</summary>
          <div className="mt-2 space-y-1 bg-card-soft rounded p-3 border border-border">
            {result.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
          </div>
        </details>
      )}

      {collapse && (
        <div className="text-xs bg-danger/10 border border-danger/40 rounded p-3 text-slate-200">
          <div className="font-semibold text-danger mb-1">⚠ Late-retirement income collapse in {collapse.count} of {collapse.total} historical windows</div>
          <p className="text-muted">
            Front-loading your income (a high planning discount rate) means the monthly amount can fall off a cliff in the
            final years if Bitcoin's growth doesn't keep up. In the affected windows income dropped to under a quarter of its
            peak with years of the plan still left — e.g. one window fell from {fmt$(collapse.worstPeak)}/mo at its peak to
            about {fmt$(collapse.worstTail)}/mo late in retirement.
            {' '}Choosing <span className="text-slate-200">"More income later"</span> (a lower discount rate) makes the tail
            grow instead, at the cost of smaller withdrawals early on.
          </p>
        </div>
      )}

      {result.windows.length > 0 && (
        <WindowTrajectoriesChart windows={result.windows} historyMonths={result.historyMonths} initiationDate={initiationDate} />
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-left text-muted border-b border-border">
            <tr>
              <th className="py-1 pr-2">Start</th>
              <th className="py-1 pr-2">Outcome</th>
              <th className="py-1 pr-2">Stack exhausted</th>
              <th className="py-1 pr-2">Avg/mo @ current</th>
              <th className="py-1 pr-2">Min @ current</th>
              <th className="py-1 pr-2">Max @ current</th>
              <th className="py-1 pr-2">Final</th>
            </tr>
          </thead>
          <tbody>
            {result.windows.map((w, i) => (
              <tr key={i} className="border-b border-border">
                <td className="py-1 pr-2">{w.startLabel}</td>
                <td className={outcomeTone(w, planningAge)}>
                  {outcomeLabel(w, planningAge)}
                </td>
                <td className="py-1 pr-2">{w.result.summary.depletionAgeFraction?.toFixed(1) ?? '—'}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).avg)}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).min)}</td>
                <td className="py-1 pr-2">{fmt$(currentPriceComparison(w).max)}</td>
                <td className="py-1 pr-2">{btc(w.result.summary.finalBtcBalance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Outcome classification: intact (stack > 0 at plan age), on-target (hit 0 within 12mo of plan age), early. */
type WindowOutcome = 'intact' | 'on_target' | 'early'

/**
 * On-target margin, in months. With retention 0% the coin-denominated ARVA is
 * DESIGNED to reach zero at the plan age. It lands a little ahead for two reasons:
 * the annuity endgame rounds the final payments to zero sats a few months early,
 * and the deferred pool pays paused-month coin back on top of later ARVA payments
 * (heavy-pause paths land up to ~1-2y early). 12 months covers the designed landing
 * without masking real shortfalls; the old 2-year margin treated genuinely early
 * exhaustion as "on-target". The engine's own survives/onTarget semantics
 * (simulator.ts, >= planningAge) are unchanged — this is purely the UI bucket label.
 */
const ON_TARGET_MARGIN_MONTHS = 12

function classifyWindow(w: BacktestWindowResult, planningAge: number): WindowOutcome {
  const s = w.result.summary
  if (s.survives || s.depletionAgeFraction === null) return 'intact'
  return s.depletionAgeFraction >= planningAge - ON_TARGET_MARGIN_MONTHS / 12 ? 'on_target' : 'early'
}

function outcomeLabel(w: BacktestWindowResult, planningAge: number): string {
  switch (classifyWindow(w, planningAge)) {
    case 'intact': return 'Lasts to plan age'
    case 'on_target': return 'On-target amortization'
    case 'early': return 'Exhausted early'
  }
}

function outcomeTone(w: BacktestWindowResult, planningAge: number): string {
  switch (classifyWindow(w, planningAge)) {
    case 'intact': return 'text-success'
    case 'on_target': return 'text-accent-soft'
    case 'early': return 'text-danger'
  }
}

function currentPriceComparison(result: BacktestResult | BacktestWindowResult) {
  const windows = 'windows' in result ? result.windows : [result]
  const values = windows.flatMap(w => {
    const currentPrice = w.result.rows[0]?.btcPrice ?? 0
    return w.result.rows.map(row => row.actualBtc * currentPrice)
  })
  return {
    avg: values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    min: values.length > 0 ? Math.min(...values) : 0,
    max: values.length > 0 ? Math.max(...values) : 0,
  }
}

/**
 * Tail-collapse guardrail summary across backtest windows. Flags windows where
 * monthly income falls off a cliff in the final years while material time remains
 * — the signature risk of front-loading via a high planning discount rate.
 * Returns null when no window collapses (or too few windows to judge).
 */
function tailCollapseSummary(result: BacktestResult): {
  count: number
  total: number
  worstPeak: number
  worstTail: number
} | null {
  let count = 0
  let worstPeak = 0
  let worstTail = 0
  for (const w of result.windows) {
    const fiat = w.result.rows.map(r => r.actualFiat)
    const hit = detectTailCollapse(fiat, fiat.length)
    if (hit) {
      count++
      if (hit.peakMonthly > worstPeak) {
        worstPeak = hit.peakMonthly
        worstTail = hit.tailMonthly
      }
    }
  }
  return count > 0 ? { count, total: result.windows.length, worstPeak, worstTail } : null
}

function WindowsView({ backtest, initiationDate, inflationPct }: {
  backtest: BacktestResult
  planningAge: number
  initiationDate: string
  inflationPct: number
}) {
  const [inflationAdjusted, setInflationAdjusted] = useState(true)

  // (a) BTC income per month — the strategy's real output, price-free. Pauses
  // show as gaps toward zero, deferred-pool payback as bumps. No price
  // assumption of any kind is embedded in this chart.
  const incomeBtcFan = buildFanSeries(backtest.windows, row => row.actualBtc)
  // (b) $ income at each month's projected path price — includes BTC growth
  // AND fiat inflation; the growth-assumption view. Log scale (grows into the
  // tail). Optionally deflated to initiation-year purchasing power.
  const monthlyInflation = Math.pow(1 + Math.max(inflationPct, 0) / 100, 1 / 12)
  const incomePathFan = buildFanSeries(backtest.windows, row => Math.max(row.actualFiat, 1))
  const incomePathDisplay = inflationAdjusted
    ? incomePathFan.map(p => {
        const deflator = Math.pow(monthlyInflation, p.month)
        return { ...p, p10: p.p10 / deflator, p25: p.p25 / deflator, p50: p.p50 / deflator, p75: p.p75 / deflator, p90: p.p90 / deflator, mean: p.mean / deflator }
      })
    : incomePathFan

  return (
    <div className="space-y-8">
      {/* (a) BTC amounts — pure strategy */}
      <section>
        <FanChart
          title="Monthly income in Bitcoin"
          subtitle="How much BTC the strategy pays out each month, across historical windows."
          data={incomeBtcFan}
          format={v => v.toFixed(5)}
          unit="BTC"
          initiationDate={initiationDate}
          info={
            <Info caption="The assumption-free view">
              <p>
                This chart needs no price assumption at all — it shows the strategy's real output in coins.
                Pauses in weak markets read as dips toward zero; the payback of skipped coins reads as bumps.
                Percentile bands (p10–p90 outer, p25–p75 inner) plus mean line, across the historical windows.
              </p>
            </Info>
          }
        />
        <YearlyPercentileTable
          fan={incomeBtcFan}
          initiationDate={initiationDate}
          format={v => v.toFixed(5)}
          unit="BTC/mo"
        />
      </section>

      {/* (b) $ at projected path price — growth assumption labelled */}
      <section>
        <div className="flex items-center gap-2 mb-1">
          <h3 className="text-sm font-semibold text-slate-200">
            What that could be worth in dollars {inflationAdjusted ? `(real, ${inflationPct}% inflation-adjusted)` : '(nominal)'}
          </h3>
          <Info caption="A growth assumption, not a forecast">
            <p>
              Each month's BTC income valued at that month's projected price — the dollar figures assume Bitcoin
              keeps growing along the fitted power-law corridor. That is a growth assumption, not a forecast;
              the BTC chart above is the assumption-free view. Log scale.
            </p>
          </Info>
          <label className="flex items-center gap-1 text-xs text-muted cursor-pointer select-none">
            <input type="checkbox" checked={inflationAdjusted} onChange={e => setInflationAdjusted(e.target.checked)}
              className="accent-amber-500" />
            Inflation adjusted
          </label>
        </div>
        <FanChart
          title=""
          subtitle=""
          data={incomePathDisplay}
          format={v => fmt$(v)}
          unit="$"
          initiationDate={initiationDate}
          logScale
        />
        <YearlyPercentileTable
          fan={incomePathDisplay}
          initiationDate={initiationDate}
          format={v => fmt$(v)}
          unit="$/mo"
        />
      </section>
    </div>
  )
}

/**
 * Yearly companion table for a fan chart: one row per calendar year of the
 * plan, columns P10 (tough luck) / Median / P90 (good luck). Each cell is the
 * monthly average within that year for the given percentile series — so the
 * three columns compare cases side by side (no dropdown flipping).
 */
function YearlyPercentileTable({ fan, initiationDate, format, unit }: {
  fan: ReturnType<typeof buildFanSeries>
  initiationDate: string
  format: (v: number) => string
  unit: string
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const startAbs = (initY ?? 0) * 12 + (initM ?? 1) - 1
  interface YearRow { year: number; p10: number; p50: number; p90: number }
  const years: YearRow[] = []
  for (let m = 0; m < fan.length; m += 12) {
    const slice = fan.slice(m, Math.min(m + 12, fan.length))
    const avg = (pick: (p: (typeof fan)[number]) => number) =>
      slice.reduce((s, p) => s + pick(p), 0) / slice.length
    years.push({
      year: Math.floor((startAbs + m) / 12),
      p10: avg(p => p.p10),
      p50: avg(p => p.p50),
      p90: avg(p => p.p90),
    })
  }
  return (
    <details className="mt-3">
      <summary className="text-xs text-muted cursor-pointer hover:text-slate-200">
        Year-by-year table ({years.length} years, {unit})
      </summary>
      <div className="overflow-x-auto max-h-96 overflow-y-auto mt-2">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-left text-muted border-b border-border sticky top-0 bg-card-soft">
            <tr>
              <th className="py-1 pr-2">Year</th>
              <th className="py-1 pr-2">P10 (tough luck)</th>
              <th className="py-1 pr-2">Median</th>
              <th className="py-1 pr-2">P90 (good luck)</th>
            </tr>
          </thead>
          <tbody>
            {years.map(y => (
              <tr key={y.year} className="border-b border-border">
                <td className="py-1 pr-2">{y.year}</td>
                <td className="py-1 pr-2">{format(y.p10)}</td>
                <td className="py-1 pr-2">{format(y.p50)}</td>
                <td className="py-1 pr-2">{format(y.p90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted mt-1">
        Monthly income averaged within each calendar year, per percentile across the {fan[0]?.count ?? 0} historical
        windows. P10 = only 1-in-10 windows did worse; P90 = only 1-in-10 did better.
      </p>
    </details>
  )
}

interface FanChartProps {
  title: string
  subtitle: string
  data: ReturnType<typeof buildFanSeries>
  format: (v: number) => string
  unit: string
  initiationDate: string
  /** Optional (i) popover rendered next to the title — long explanations live
   *  there instead of in a permanent subtitle paragraph. */
  info?: ReactNode
  /** Log-scale rendering for nominal series spanning orders of magnitude.
   *  Implemented by pre-transforming values to log10 (recharts can't stack
   *  bands on a log axis); tick labels are mapped back to $. */
  logScale?: boolean
}

/**
 * Colour identity for each percentile series — shared by the chart lines AND
 * the tooltip rows, so a label in the popup matches the line on the chart.
 * p90/p10 are the outer (best/worst-case) bounds, p75/p25 the inner, median is
 * the central estimate, mean the average. Kept distinct enough to tell apart on
 * the dark card; the two band fills below reuse the outer/inner hues at low
 * opacity purely as a backdrop, not as the carrier of meaning.
 */
const FAN_COLORS = {
  p90: '#4ade80',  // green — good-case upper bound
  p75: '#38bdf8',  // blue — inner upper
  p50: '#fbbf24',  // amber — median (app accent)
  mean: '#f8fafc', // white — mean
  p25: '#818cf8',  // indigo — inner lower
  p10: '#f472b6',  // pink — bad-case lower bound
} as const

function FanChart({ title, subtitle, data, format, unit, initiationDate, info, logScale }: FanChartProps) {
  // Label every ~2 years with the calendar year derived from initiation.
  const [initY, initM] = initiationDate.split('-').map(Number)
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  const log10 = (v: number) => Math.log10(Math.max(v, 1e-6))
  const chartData = logScale
    ? data.map(p => ({ ...p, p10: log10(p.p10), p25: log10(p.p25), p50: log10(p.p50), p75: log10(p.p75), p90: log10(p.p90), mean: log10(p.mean) }))
    : data
  const yFormat = logScale
    ? (v: number) => format(Math.pow(10, v))
    : format
  return (
    <div>
      {title && (
        <h3 className="text-sm font-semibold text-slate-200 inline-flex items-center gap-1.5">
          {title}{info}
        </h3>
      )}
      {subtitle && <p className="text-xs text-muted mb-2">{subtitle}</p>}
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 4, right: 12, bottom: 4, left: 8 }}>
            <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.4} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={{ fontSize: 11, fill: '#94a3b8' }}
              interval={23} stroke="#475569" />
            <YAxis tickFormatter={v => yFormat(v as number)} tick={{ fontSize: 11, fill: '#94a3b8' }}
              width={70} stroke="#475569" />
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', fontSize: 12 }}
              content={<FanTooltip format={format} unit={unit} tickYear={tickYear} logScale={logScale} />}
            />
            {/* Bands are now a subtle backdrop only: they orient (inside vs outside
                the likely range) but the MEANING lives in the coloured edge lines.
                Stack base + span keeps the band floating (not from zero);
                tooltipType='none' keeps the invisible bases out of the hover payload. */}
            <Area dataKey="p10" stackId="outer" stroke="none" fill="transparent" legendType="none" tooltipType="none" />
            <Area dataKey={(d: { p90: number; p10: number }) => d.p90 - d.p10} stackId="outer"
              stroke="none" fill={FAN_COLORS.p90} fillOpacity={0.08} legendType="none" tooltipType="none" />
            <Area dataKey="p25" stackId="inner" stroke="none" fill="transparent" legendType="none" tooltipType="none" />
            <Area dataKey={(d: { p75: number; p25: number }) => d.p75 - d.p25} stackId="inner"
              stroke="none" fill={FAN_COLORS.p75} fillOpacity={0.12} legendType="none" tooltipType="none" />
            {/* Every percentile as a VISIBLE coloured line so the tooltip/legend
                colours have something on the chart to refer to. tooltipType='none'
                on all of them: the custom FanTooltip reads the raw datum, not the
                per-series payload, so these would only add noise. */}
            <Line dataKey="p90" stroke={FAN_COLORS.p90} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p75" stroke={FAN_COLORS.p75} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p25" stroke={FAN_COLORS.p25} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p10" stroke={FAN_COLORS.p10} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p50" stroke={FAN_COLORS.p50} dot={false} strokeWidth={2} tooltipType="none" legendType="none" />
            <Line dataKey="mean" stroke={FAN_COLORS.mean} strokeOpacity={0.9} strokeDasharray="4 3" dot={false} strokeWidth={1.5} tooltipType="none" legendType="none" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {/* Compact legend decoding the line colours without needing to hover. */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs">
        {([
          ['p90', 'p90 (good)'], ['p75', 'p75'], ['p50', 'median'],
          ['mean', 'mean'], ['p25', 'p25'], ['p10', 'p10 (bad)'],
        ] as const).map(([key, label]) => (
          <span key={key} className="inline-flex items-center gap-1.5 text-muted">
            <span className="inline-block w-3 h-0.5 rounded" style={{ background: FAN_COLORS[key] }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Per-window income trajectories: one line per historical window, monthly income
 * valued at today's spot (same basis as the "Avg/mo @ current price" cards).
 * CUT AT THE END OF REAL HISTORY: months beyond the observed data are a
 * model-assumption tail (power-law extension + carried-forward signal), not
 * evidence — drawing them as if they were data is misleading, so every line
 * stops at the last real month. The x-axis ends there too.
 */
function WindowTrajectoriesChart({ windows, historyMonths, initiationDate }: {
  windows: BacktestWindowResult[]
  /** Month-end observations in the real history — rows past this are the
   *  power-law-extended tail and must not be drawn as evidence. */
  historyMonths: number
  initiationDate: string
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  // Cut every window at the end of real history. All windows replay the same
  // history from different start offsets, so one bound applies to all; a
  // window shorter than that (short horizon) keeps its own length.
  const cutWindows = windows.map(w => ({
    ...w,
    result: { ...w.result, rows: w.result.rows.slice(0, Math.max(1, historyMonths)) },
  }))
  // Income valued at today's spot — same basis as the "Avg/mo @ current price"
  // cards (current price = row[0].btcPrice of the rebased path, shared by all windows).
  const currentPrice = windows[0]?.result.rows[0]?.btcPrice ?? 0
  const chartData = buildWindowSeries(cutWindows, row => row.actualBtc * currentPrice)
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-200">Income trajectory per window</h3>
      <p className="text-xs text-muted mb-2 inline-flex items-center gap-1.5">
        One line per historical window — monthly income valued at today's spot, over real observed history only.
        Lines stop where the data stops.
        <Info caption="Why the lines stop">
          <p>
            Each window replays what actually happened from its start month. Beyond the observed data the engine
            extends prices at the fitted power-law rate — a growth assumption, not evidence — so those months are
            not drawn here. Legend labels show each window's historical start; paths are rebased to today's price.
          </p>
        </Info>
      </p>
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 4, right: 12, bottom: 4, left: 8 }}>
            <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.4} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={{ fontSize: 11, fill: '#94a3b8' }}
              interval={23} stroke="#475569" />
            <YAxis tickFormatter={v => fmt$(v as number)} tick={{ fontSize: 11, fill: '#94a3b8' }}
              width={70} stroke="#475569" />
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', fontSize: 12 }}
              labelFormatter={m => `Month ${m} (${tickYear(m as number)})`}
              formatter={(value: number, name: string) => {
                const idx = Number(String(name).slice(1))
                return [fmt$(value), windows[idx]?.startLabel.slice(0, 7) ?? name]
              }}
            />
            {cutWindows.map((_, i) => (
              <Line key={i} dataKey={`w${i}`} stroke={WINDOW_COLORS[i % WINDOW_COLORS.length]}
                dot={false} strokeWidth={1.5} connectNulls={false} name={`w${i}`} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Distinct line colors for per-window trajectories (up to 8 windows; cycles if more). */
const WINDOW_COLORS = ['#fbbf24', '#38bdf8', '#a3e635', '#f472b6', '#c084fc', '#fb923c', '#2dd4bf', '#f8fafc']

/**
 * Custom fan-chart tooltip. Reads the hovered point's RAW percentile fields
 * (payload[0].payload is the original datum — log10-transformed on log charts)
 * and un-transforms with 10^v, instead of trusting recharts' per-series values,
 * which are stack spans (p90-p10) or log-domain numbers. Also hides the
 * invisible stack bases entirely, so the popup only shows real statistics.
 */
function FanTooltip({ active, payload, label, format, unit, tickYear, logScale }: {
  active?: boolean
  payload?: Array<{ payload?: Record<string, unknown> }>
  label?: number | string
  format: (v: number) => string
  unit: string
  tickYear: (month: number) => string
  logScale?: boolean | undefined
}) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload as Record<string, number> | undefined
  if (!point || typeof point.p50 !== 'number') return null
  const undoLog = (v: number) => (logScale ? Math.pow(10, v) : v)
  const suffix = unit === 'BTC' ? ' BTC' : ''
  const month = typeof label === 'number' ? label : Number(label)
  // Tooltip label → the line colour it refers to, so the popup and the chart
  // speak the same language. (buildFanTooltipRows uses 'median'/'mean'/'pNN'.)
  const labelColor = (l: string): string =>
    l === 'median' ? FAN_COLORS.p50
    : l === 'mean' ? FAN_COLORS.mean
    : l === 'p10' ? FAN_COLORS.p10
    : l === 'p25' ? FAN_COLORS.p25
    : l === 'p75' ? FAN_COLORS.p75
    : l === 'p90' ? FAN_COLORS.p90
    : '#94a3b8'
  return (
    <div style={{ background: '#1e293b', border: '1px solid #334155', fontSize: 12, padding: '6px 10px', borderRadius: 4 }}>
      <div style={{ color: '#94a3b8', marginBottom: 4 }}>
        Month {month} ({tickYear(month)})
      </div>
      {buildFanTooltipRows(point as unknown as ReturnType<typeof buildFanSeries>[number]).map(r => (
        <div key={r.label} className="tabular-nums" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: labelColor(r.label) }}>
            <span style={{ display: 'inline-block', width: 10, height: 2, background: labelColor(r.label), borderRadius: 1 }} />
            {r.label}
          </span>
          <span style={{ color: labelColor(r.label) }}>{format(undoLog(r.value))}{suffix}</span>
        </div>
      ))}
    </div>
  )
}

function ReviewView({ log, onUpdate, phase }: { log: ReviewLog; onUpdate: (e: ReviewEntry) => void; phase: PhaseInfo }) {
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-slate-200">Review Log</h3>
      {phase.phase === 'active_drawdown' && (
        <div className="text-xs text-accent-soft bg-card-soft rounded p-3 border border-border">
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
          }} className="px-2 py-1 text-xs rounded border border-border hover:border-accent mt-1">
            Record this month
          </button>
        </div>
      )}
      {log.entries.length === 0 ? (
        <p className="text-xs text-muted">No entries recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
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

function Card({ label, value, tone, title }: { label: string; value: string; tone?: 'success' | 'danger'; title?: string | undefined }) {
  return (
    <div className="bg-card-soft rounded-lg border border-border p-3" title={title}>
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-sm font-semibold mt-1 tabular-nums ${tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-slate-100'}`}>
        {value}
      </div>
    </div>
  )
}
