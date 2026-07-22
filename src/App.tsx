import { useState, useEffect, useRef } from 'react'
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

      <div className="mb-4 flex flex-wrap gap-4 text-xs">
        {loading && <span className="text-accent-soft">Loading BMRI data...</span>}
        {spotPrice && (
          <span className="text-success">
            BTC: {fmt$(spotPrice)}
          </span>
        )}
        {bmriData && (
          <span className="text-muted">
            BMRI: {Math.round(bmriData.latest.liteIndex)} | {backtest?.currentRegime?.replace('_', ' ') ?? 'unknown'}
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

      <section className="mb-6 bg-card-soft rounded-lg border border-border p-4">
        <h2 className="text-sm font-semibold text-slate-200 mb-3">Scenario</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-8">
          <TextField label="Position as-of (YYYY-MM)" value={input.preInitiationDate} onChange={v => set('preInitiationDate', v)} />
          <NumField label="Age at that date" value={input.ageAtPreInitiation} onChange={v => set('ageAtPreInitiation', v)} />
          <DecimalField label="BTC balance" value={input.btcBalance} onChange={v => set('btcBalance', v)} />
          <TextField label="Drawdown starts (YYYY-MM)" value={input.initiationDate} onChange={v => set('initiationDate', v)} />
          <NumField label="Planning age" value={input.planningAge} onChange={v => set('planningAge', v)} />
          <NumField label="Retention %" value={input.retentionPct} onChange={v => set('retentionPct', v)} />
          <DecimalField label="Assumed inflation %" value={inflationPct} onChange={setInflationPct} />
        </div>
        <IncomeShapeSelector
          planningDiscountPct={input.planningDiscountPct}
          onSelect={v => set('planningDiscountPct', v)}
        />
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-8">
          <NumField label="Planning discount rate % (fine-tune)" value={input.planningDiscountPct} onChange={v => set('planningDiscountPct', v)} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">Scenario auto-saves in this browser.</span>
          <button onClick={handleExport}
            className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
            Export JSON
          </button>
          <button onClick={() => importFileRef.current?.click()}
            className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
            Import JSON
          </button>
          <button onClick={handleReset}
            className="px-2 py-1 text-xs rounded border border-border text-muted hover:text-slate-200 hover:border-danger transition-colors">
            Reset to defaults
          </button>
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
        </div>
        {configMessage && (
          <p className="text-xs text-accent-soft mt-2">{configMessage}</p>
        )}
        {timeline.preInitiationMonths > 0 && (
          <p className="text-xs text-muted mt-3">
            Pre-initiation: {timeline.preInitiationMonths} months from {input.preInitiationDate} to {input.initiationDate} — you are{' '}
            {timeline.ageAtInitiation.toFixed(1)} when drawdowns begin, then {timeline.drawdownMonths} months to age {input.planningAge}.
            {preInitiation ? (
              <>
                {' '}Projected stack at initiation: <span className="text-slate-200 tabular-nums">{fmt$(preInitiation.stackFiatAtInitiation)}</span>
                {' '}({fmt$(preInitiation.priceAtInitiation)}/BTC, power-law from live spot — drifts with today's market until initiation).
              </>
            ) : (
              <> Price projection to initiation unavailable (no spot/data).</>
            )}
            {' '}The historical windows below replay only the drawdown stage over this shortened horizon.
          </p>
        )}
      </section>

      <section className="mb-6">
        <div className="flex gap-1 mb-4 border-b border-border">
          {(['plan', 'backtest', 'windows', 'review'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-2 text-sm capitalize border-b-2 transition-colors ${
                tab === t ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-slate-200'
              }`}>
              {t === 'plan' ? 'Your plan' : t === 'windows' ? 'Windows' : t}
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
 * Plain-language income-shape selector. A preset simply SETS planningDiscountPct;
 * it is a layer on top of the numeric field, not a replacement. The numeric
 * field stays visible below as fine-tuning, and this selector reads "Custom"
 * whenever the current value is off-preset (so the two never disagree).
 */
function IncomeShapeSelector({ planningDiscountPct, onSelect }: {
  planningDiscountPct: number
  onSelect: (planningDiscountPct: number) => void
}) {
  const active = presetForDiscount(planningDiscountPct)
  return (
    <div className="mt-3">
      <div className="text-xs text-muted mb-1">
        Income shape — how your monthly income is spread across retirement.
        {active ? ` "${active.label}" sets the discount rate to ${active.planningDiscountPct}%.` : ` Custom (${planningDiscountPct}%).`}
      </div>
      <div className="flex flex-wrap gap-2">
        {INCOME_SHAPE_PRESETS.map(p => {
          const selected = active?.id === p.id
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.planningDiscountPct)}
              title={p.blurb}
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
        {!active && (
          <span className="px-3 py-1.5 text-xs rounded border border-accent/50 text-accent-soft">
            Custom
          </span>
        )}
      </div>
      {active && <p className="text-xs text-muted mt-1">{active.blurb}</p>}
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
      <PlanChart stitched={stitched} smooth={smooth} initiationDate={input.initiationDate} />
      <p className="text-xs text-muted -mt-4">
        Solid lines: one plausible future — Bitcoin's long-term growth trend with real historical
        cycle ups and downs replayed along it. Dashed lines: growth trend only, no cycles — the
        comparison floor. This is a planning projection, not a price forecast.
        Anchored to today's price ({fmt$(plan.spotPrice)}, {plan.anchorMonth}).
      </p>

      {/* ── Pause note ── */}
      <div className="text-xs bg-card-soft rounded p-3 border border-border text-slate-200">
        <span className="font-semibold">When Bitcoin is weak: </span>
        <span className="text-muted">{pauseNote}</span>
      </div>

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

      {plan.warnings.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer hover:text-slate-200">How this projection is built ({plan.warnings.length} notes)</summary>
          <div className="mt-2 space-y-1 bg-card-soft rounded p-3 border border-border">
            {plan.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
          </div>
        </details>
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
function PlanChart({ stitched, smooth, initiationDate }: {
  stitched: ForwardPlanResult['stitched']
  smooth: ForwardPlanResult['smooth']
  initiationDate: string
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
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: '#fbbf24' }} /> monthly income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 rounded" style={{ background: '#38bdf8' }} /> BTC balance
        </span>
        <span>solid = cycles replayed · dashed = trend only</span>
      </div>
    </div>
  )
}

function BacktestView({ result, planningAge, initiationDate }: { result: BacktestResult; planningAge: number; initiationDate: string }) {
  const s = result.summary
  const comparison = currentPriceComparison(result)
  const onTargetCount = result.windows.filter(w => classifyWindow(w, planningAge) === 'on_target').length
  const earlyCount = result.windows.filter(w => classifyWindow(w, planningAge) === 'early').length
  const intactCount = result.windows.length - onTargetCount - earlyCount
  const collapse = tailCollapseSummary(result)
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* Count non-early (intact + on-target) as success, matching the table's
            outcome column: with retention 0% every window is DESIGNED to hit zero
            at the plan age, so "intact only" would always read 0/N and treat
            on-target amortization as failure. */}
        <Card label="Stack lasts to plan age" value={`${intactCount + onTargetCount}/${result.windows.length}`}
          title="Counts windows not exhausted early (intact + on-target amortization)"
          tone={earlyCount > 0 ? 'danger' : 'success'} />
        <Card label="Avg monthly @ current price" value={fmt$(comparison.avg)} />
        <Card label="Min monthly @ current price" value={fmt$(comparison.min)} />
        <Card label="Max monthly @ current price" value={fmt$(comparison.max)} />
        <Card label="Avg final BTC" value={btc(s.avgFinalBtc)} />
        <Card label="Windows" value={String(result.matchingWindows)} />
      </div>

      {result.warnings.length > 0 && (
        <div className="text-xs text-accent-soft bg-card-soft rounded p-2 border border-border">
          {result.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
        </div>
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

      {s.depletionAges.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-200 mb-1">Stack exhausted at age (across windows)</h3>
          <p className="text-xs text-muted tabular-nums">{s.depletionAges.join(', ')}</p>
          <p className="text-xs text-muted mt-1">
            With retention 0%, the coin-denominated ARVA is designed to amortize the stack to zero by the
            planning age — reaching zero near the target is the plan working, not failing. Amber = exhausted
            within 12 months of the planning age (on-target amortization: the annuity endgame rounding plus
            deferred-pool payback of paused months); red = exhausted materially early (real shortfall).
          </p>
        </div>
      )}

      {result.windows.length > 0 && (
        <WindowTrajectoriesChart windows={result.windows} initiationDate={initiationDate} />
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

function WindowsView({ backtest, planningAge, initiationDate, inflationPct }: {
  backtest: BacktestResult
  planningAge: number
  initiationDate: string
  inflationPct: number
}) {
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [inflationAdjusted, setInflationAdjusted] = useState(true)
  const w = backtest.windows[selectedIdx] ?? backtest.windows[0]!
  const comparison = currentPriceComparison(w)

  // Fan series across all windows: BTC balance and current-price income.
  const balanceFan = buildFanSeries(backtest.windows, row => row.endBtc)
  const currentPrice = w.result.rows[0]?.btcPrice ?? 0
  const incomeFan = buildFanSeries(backtest.windows, row => row.actualBtc * currentPrice)
  // Nominal (path-price) income: each window's withdrawal valued at THAT month's
  // simulated price. Grows into the tail — log scale required.
  // When inflationAdjusted, deflate to initiation-year purchasing power by
  // dividing by (1+inflation)^(months/12).
  const monthlyInflation = Math.pow(1 + Math.max(inflationPct, 0) / 100, 1 / 12)
  const incomePathFan = buildFanSeries(backtest.windows, row => Math.max(row.actualFiat, 1))
  const incomePathDisplay = inflationAdjusted
    ? incomePathFan.map(p => {
        const deflator = Math.pow(monthlyInflation, p.month)
        return { ...p, p10: p.p10 / deflator, p25: p.p25 / deflator, p50: p.p50 / deflator, p75: p.p75 / deflator, p90: p.p90 / deflator, mean: p.mean / deflator }
      })
    : incomePathFan
  const fullCount = backtest.windows.length
  const shortAt = balanceFan.findIndex(p => p.count < fullCount)

  return (
    <div className="space-y-6">
      <FanChart
        title="BTC balance across windows"
        subtitle="Percentile bands (p10-p90 outer, p25-p75 inner), mean line, per month from initiation"
        data={balanceFan}
        format={v => v.toFixed(3)}
        unit="BTC"
        initiationDate={initiationDate}
      />
      {shortAt > 0 && (
        <p className="text-xs text-muted -mt-4">
          Bands narrow after month {shortAt}: exhausted windows stop contributing, so the tail rests on fewer paths.
        </p>
      )}
      <FanChart
        title="Monthly income @ current price"
        subtitle="BTC withdrawal each month valued at today's spot; bands + mean as above"
        data={incomeFan}
        format={v => fmt$(v)}
        unit="$"
        initiationDate={initiationDate}
      />
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h3 className="text-sm font-semibold text-slate-200">
            Monthly income @ path price {inflationAdjusted ? `(real, ${inflationPct}% inflation-adjusted)` : '(nominal)'}
          </h3>
          <label className="flex items-center gap-1 text-xs text-muted cursor-pointer select-none">
            <input type="checkbox" checked={inflationAdjusted} onChange={e => setInflationAdjusted(e.target.checked)}
              className="accent-amber-500" />
            Inflation adjusted
          </label>
        </div>
        <p className="text-xs text-muted mb-2">
          {inflationAdjusted
            ? `Path-price income deflated at ${inflationPct}%/yr to initiation-year purchasing power — shows BTC's real growth above assumed inflation; log scale`
            : "Each month's withdrawal valued at that month's simulated BTC price — includes assumed BTC price growth AND fiat inflation; log scale"}
        </p>
        <FanChart
          title=""
          subtitle=""
          data={incomePathDisplay}
          format={v => fmt$(v)}
          unit="$"
          initiationDate={initiationDate}
          logScale
        />
      </div>

      <div>
        <h3 className="text-sm font-semibold text-slate-200 mb-2">Window detail</h3>
        <div className="flex flex-wrap gap-1 mb-3">
          {backtest.windows.map((win, i) => (
            <button key={i} onClick={() => setSelectedIdx(i)}
              className={`px-2 py-1 text-xs rounded border transition-colors ${
                i === selectedIdx ? 'border-accent text-accent' : 'border-border text-muted hover:text-slate-200'
              }`}>
              {win.startLabel.slice(0, 7)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs mb-3">
          <Card label="Outcome" value={outcomeLabel(w, planningAge)} />
          <Card label="Stack exhausted" value={w.result.summary.depletionAgeFraction?.toFixed(1) ?? '—'} />
          <Card label="Avg/mo @ current price" value={fmt$(comparison.avg)} />
          <Card label="Final BTC" value={btc(w.result.summary.finalBtcBalance)} />
        </div>
        <div className="overflow-x-auto max-h-[32rem] overflow-y-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="text-left text-muted border-b border-border sticky top-0 bg-card-soft">
              <tr>
                <th className="py-1 pr-2">Date</th>
                <th className="py-1 pr-2">Age</th>
                <th className="py-1 pr-2">Price</th>
                <th className="py-1 pr-2">ARVA</th>
                <th className="py-1 pr-2">Mult</th>
                <th className="py-1 pr-2">Rec BTC</th>
                <th className="py-1 pr-2">Rec $ (path price)</th>
                <th className="py-1 pr-2">Rec $ @ current</th>
                <th className="py-1 pr-2">End BTC</th>
              </tr>
            </thead>
            <tbody>
              {w.result.rows.map((r, i) => (
                <tr key={i} className={`border-b border-border ${r.depleted ? 'text-danger' : ''}`}>
                  <td className="py-1 pr-2">{r.year}-{String(r.month).padStart(2, '0')}</td>
                  <td className="py-1 pr-2">{r.ageFraction.toFixed(1)}</td>
                  <td className="py-1 pr-2">{fmt$(r.btcPrice)}</td>
                  <td className="py-1 pr-2">{r.arvaTargetBtc.toFixed(8)}</td>
                  <td className="py-1 pr-2">{r.cycleMultiplier.toFixed(2)}x</td>
                  <td className="py-1 pr-2">{r.recommendedBtc.toFixed(8)}</td>
                  <td className="py-1 pr-2">{fmt$(r.recommendedFiat)}</td>
                  <td className="py-1 pr-2">{fmt$(r.actualBtc * currentPrice)}</td>
                  <td className="py-1 pr-2">{r.endBtc.toFixed(8)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted mt-1">
          {w.result.rows.length} months shown (full horizon to planning age). Rec $ (path price) values the
          withdrawal at that month's simulated BTC price (which grows in the tail); Rec $ @ current values it
          at today's spot — the same basis as the @ current price chart above. The path-price chart can show
          this nominal series deflated by the assumed inflation rate.
        </p>
      </div>
    </div>
  )
}

interface FanChartProps {
  title: string
  subtitle: string
  data: ReturnType<typeof buildFanSeries>
  format: (v: number) => string
  unit: string
  initiationDate: string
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

function FanChart({ title, subtitle, data, format, unit, initiationDate, logScale }: FanChartProps) {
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
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      <p className="text-xs text-muted mb-2">{subtitle}</p>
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
 * Union-of-months chart rows: each window keeps its own length, so an exhausted
 * window's line simply stops (no zero-padding) — unlike the fan charts, where
 * percentiles rest on shrinking samples, here each line is fully visible.
 */
function WindowTrajectoriesChart({ windows, initiationDate }: {
  windows: BacktestWindowResult[]
  initiationDate: string
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  // Income valued at today's spot — same basis as the "Avg/mo @ current price"
  // cards (current price = row[0].btcPrice of the rebased path, shared by all windows).
  const currentPrice = windows[0]?.result.rows[0]?.btcPrice ?? 0
  const chartData = buildWindowSeries(windows, row => row.actualBtc * currentPrice)
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-200">Income trajectory per window</h3>
      <p className="text-xs text-muted mb-2">
        One line per historical window: monthly income valued at today's spot. Exhausted windows stop;
        legend shows each window's historical start (provenance — paths are rebased to today's price).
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
            {windows.map((_, i) => (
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
