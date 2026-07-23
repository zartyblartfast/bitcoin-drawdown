import { useState, useEffect, useRef } from 'react'
import {
  runBacktest, inferPhase,
  deriveTimeline, buildPreInitiationPath,
  resampleToMonthEnd, fitPowerLaw,
  openProfileSession, saveProfile, createProfile, setActiveProfile, loadProfileLibrary, loadProfile, duplicateProfile, deleteProfile, importProfileIntoLibrary, exportPlanBundleJson, importPlanBundleJson,
  createPlanBundle, PLAN_BUNDLE_EXPORT_FILENAME, DEFAULT_PERSISTED_CONFIG,
  DEFAULT_CYCLE_CONFIG, type DrawdownInput, type BacktestResult, type PhaseInfo,
  type PlanBundle,
  runForwardPlan, type ForwardPlanResult,
} from './engine'
import { getMeanReversionIndex, getPrice } from './services/bitcoin-card'
import type { MeanReversionIndex } from './services/bitcoin-card/types.js'
import { NumField, DecimalField, TextField, IncomeShapeSelector, Info, ProfileManager, fmt$ } from './ui'
import { PlanView } from './views/PlanView'
import { BacktestView } from './views/BacktestView'
import { WindowsView } from './views/WindowsView'
import { ReviewView } from './views/ReviewView'

const DEFAULT_INPUT: DrawdownInput = DEFAULT_PERSISTED_CONFIG.input
const DEFAULT_INFLATION_PCT = DEFAULT_PERSISTED_CONFIG.inflationPct

export default function App() {
  // Open the active complete browser-local profile once at startup; a new browser
  // gets one fresh complete profile rather than a detached single-plan draft.
  const [initialPlan] = useState<PlanBundle>(() => openProfileSession(
    () => createPlanBundle(DEFAULT_INPUT, DEFAULT_INFLATION_PCT, new Date().toISOString()),
  ))
  const [planBundle, setPlanBundle] = useState<PlanBundle>(initialPlan)
  const activeRevision = planBundle.revisions[planBundle.revisions.length - 1]!
  const input = activeRevision.input
  const inflationPct = activeRevision.inflationPct
  const [configMessage, setConfigMessage] = useState<string | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const importFileRef = useRef<HTMLInputElement>(null)
  const [bmriData, setBmriData] = useState<MeanReversionIndex | null>(null)
  const [spotPrice, setSpotPrice] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backtest, setBacktest] = useState<BacktestResult | null>(null)
  const [forwardPlan, setForwardPlan] = useState<ForwardPlanResult | null>(null)
  const [phase, setPhase] = useState<PhaseInfo>(() => inferPhase(input))
  const [tab, setTab] = useState<'plan' | 'windows' | 'backtest' | 'review'>('plan')

  // Settings and every Review fact persist together in the active complete profile.
  useEffect(() => {
    saveProfile(planBundle)
  }, [planBundle])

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
      setForwardPlan(runForwardPlan(input, bmriData, 42, DEFAULT_CYCLE_CONFIG, 12, { bundle: planBundle, asOfMonth: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}` }))
    } catch {
      setForwardPlan(null)
    }
  }, [input, bmriData, planBundle])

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
    setPlanBundle(prev => ({
      ...prev,
      revisions: prev.revisions.map((revision, index) => index === prev.revisions.length - 1
        ? { ...revision, input: { ...revision.input, [key]: value } }
        : revision),
    }))

  const setInflationPct = (value: number) => setPlanBundle(prev => ({
    ...prev,
    revisions: prev.revisions.map((revision, index) => index === prev.revisions.length - 1
      ? { ...revision, inflationPct: value }
      : revision),
  }))

  // Download the complete plan, including review records, for cross-device use.
  const handleExport = () => {
    const json = exportPlanBundleJson(planBundle)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = PLAN_BUNDLE_EXPORT_FILENAME
    a.click()
    URL.revokeObjectURL(url)
    setConfigMessage('Plan exported — copy the file to your other device and Import it there.')
  }

  // Invalid bundles never touch the current plan.
  const handleImportFile = async (file: File) => {
    const text = await file.text()
    const result = importPlanBundleJson(text)
    if (!result.bundle) {
      setConfigMessage(`Import failed: ${result.errors.join('; ')}`)
      return
    }
    const imported = importProfileIntoLibrary(text, {
      id: crypto.randomUUID(),
      name: `${result.bundle.metadata.name} imported`,
      createdAt: new Date().toISOString(),
    })
    if (!imported.bundle) {
      setConfigMessage(`Import failed: ${imported.errors.join('; ')}`)
      return
    }
    setConfigMessage(`Imported complete profile from ${file.name}. Open it from the profile manager.`)
  }

  const handleReset = () => {
    const fresh = createPlanBundle(DEFAULT_INPUT, DEFAULT_INFLATION_PCT, new Date().toISOString())
    if (!createProfile(fresh) || !setActiveProfile(fresh.metadata.id)) {
      setConfigMessage('Could not create a fresh browser-local profile.')
      return
    }
    setPlanBundle(fresh)
    setResetOpen(false)
    setConfigMessage('Fresh profile created; your previous profile remains saved.')
  }

  const profileLibrary = loadProfileLibrary()
  const profileEventCounts = Object.fromEntries((profileLibrary?.profiles ?? []).map(profile => [profile.id, loadProfile(profile.id)?.events.length ?? 0]))

  const openProfile = (id: string) => {
    const profile = loadProfile(id)
    if (profile && setActiveProfile(id)) setPlanBundle(profile)
  }
  const createFreshProfile = () => {
    const fresh = createPlanBundle(DEFAULT_INPUT, DEFAULT_INFLATION_PCT, new Date().toISOString())
    if (createProfile(fresh) && setActiveProfile(fresh.metadata.id)) setPlanBundle(fresh)
  }
  const duplicateActiveProfile = () => {
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    const duplicate = duplicateProfile(planBundle.metadata.id, { id, name: `${planBundle.metadata.name} copy`, createdAt: now })
    if (duplicate) openProfile(duplicate.metadata.id)
  }
  const renameActiveProfile = () => {
    const name = window.prompt('Profile name', planBundle.metadata.name)
    if (name?.trim()) setPlanBundle(prev => ({ ...prev, metadata: { ...prev.metadata, name: name.trim() } }))
  }
  const removeProfile = (id: string) => {
    if (id === planBundle.metadata.id) { setConfigMessage('Open another profile before deleting this one.'); return }
    setConfigMessage(deleteProfile(id) ? 'Profile deleted.' : 'Could not delete that profile.')
  }

  return (
    <div className="min-h-screen">
      {/* Page shell: the column scales WITH the viewport (92vw, clamped)
          instead of parking a fixed-width island on large monitors — small
          screens get ~full width, wide screens get a proportionally wider
          app. Content reflows inside the shell; nothing stretches
          unboundedly because grids own their columns. */}
      <div className="w-shell mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-10">
        <header className="mb-8">
          <h1 className="text-h1 text-accent">Bitcoin Drawdown</h1>
          <p className="text-small text-muted mt-1">
            Model Bitcoin-backed retirement income using historical cycle data.
            For modelling and education only — not financial, investment, tax, or retirement advice.
          </p>
        </header>

        <div className="mb-4 flex flex-wrap items-center gap-4 text-body">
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
            <h2 className="text-body font-semibold text-danger mb-2">Live data unavailable</h2>
            <p className="text-small text-slate-200 whitespace-pre-line mb-3">{error}</p>
            <button
              onClick={fetchData}
              className="px-3 py-1.5 text-small rounded border border-danger text-danger hover:bg-danger/20 transition-colors">
              Retry
            </button>
          </div>
        )}

        <ProfileManager
          activeProfileId={profileLibrary?.activeProfileId ?? null}
          profiles={profileLibrary?.profiles ?? []}
          reviewEventCounts={profileEventCounts}
          onOpen={openProfile}
          onNew={createFreshProfile}
          onDuplicate={duplicateActiveProfile}
          onRename={renameActiveProfile}
          onExport={handleExport}
          onImport={() => importFileRef.current?.click()}
          onDelete={removeProfile}
          resetOpen={resetOpen}
          onResetRequest={() => setResetOpen(true)}
          onResetAnyway={handleReset}
          onCancelReset={() => setResetOpen(false)}
        />

        <section className="mb-8 bg-card rounded-xl border border-border-strong p-5 sm:p-6 relative overflow-visible shadow-lg shadow-black/10">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-h2 text-slate-100">Scenario</h2>
                <Info caption="Scenario tools">
                  <p>Your scenario auto-saves in this browser.</p>
                  <p>Export copies it to a JSON file for your other device; Import loads such a file. Reset returns every field to the app defaults.</p>
                  <p className="flex gap-2 pt-1">
                    <button onClick={handleExport}
                      className="px-2 py-1 text-small rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
                      Export
                    </button>
                    <button onClick={() => importFileRef.current?.click()}
                      className="px-2 py-1 text-small rounded border border-border text-muted hover:text-slate-200 hover:border-accent transition-colors">
                      Import
                    </button>
                    <button onClick={() => setResetOpen(true)}
                      className="px-2 py-1 text-small rounded border border-border text-muted hover:text-slate-200 hover:border-danger transition-colors">
                      Reset
                    </button>
                  </p>
                </Info>
              </div>
              <p className="text-small text-muted mt-1">Adjust an assumption and see every plan view update straight away.</p>
            </div>
            <span className="text-small text-accent-soft">Live controls</span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-7">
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
          {configMessage && <span className="block text-small text-accent-soft mt-3">{configMessage}</span>}
          {timeline.preInitiationMonths > 0 && (
            <p className="text-body text-muted mt-3">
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

        <section className="mb-8">
          <div className="flex gap-2 mb-6 border-b border-border" role="tablist" aria-label="Plan views">
            {(['plan', 'windows', 'backtest', 'review'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} role="tab" aria-selected={tab === t}
                className={`px-4 py-3 text-body font-medium capitalize border-b-2 transition-colors ${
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
            <ReviewView bundle={planBundle} onChange={setPlanBundle} currentRow={forwardPlan?.stitched.rows.find(row => `${row.year}-${String(row.month).padStart(2, '0')}` === new Date().toISOString().slice(0, 7)) ?? null} />
          )}
        </section>

        <footer className="mt-8 text-small text-muted border-t border-border pt-4">
          For modelling and education only. Not financial, investment, tax, or retirement advice.
          No custody, no trading, no wallet access. BMRI from Checkonchain (public chart scrape).
        </footer>
      </div>
    </div>
  )
}
