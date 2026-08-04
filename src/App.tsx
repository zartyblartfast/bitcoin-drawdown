import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  runBacktest, runPolicyComparisonForBacktestWindow, runBmriSensitivityForBacktestWindow, runIncomePriorityComparison, runStartDateStress, getMonitoringPhase, plannedDrawdownHorizon, inferPhase,
  deriveTimeline, computeCycleSignal, regimeFromBmri,
  openProfileSession, saveProfile, createProfile, setActiveProfile, loadProfileLibrary, loadProfile, duplicateProfile, deleteProfile, importProfileIntoLibrary, exportPlanBundleJson, importPlanBundleJson,
  createPlanBundle, appendScenarioRevision, PLAN_BUNDLE_EXPORT_FILENAME, DEFAULT_PERSISTED_CONFIG,
  DEFAULT_CYCLE_CONFIG, type DrawdownInput, type BacktestResult, type PhaseInfo, type StartDateStressSummary, type PolicyComparisonResult, type BmriSensitivityResult, type IncomePriorityComparisonResult,
  type PlanBundle,
  runForwardPlan, runSecularStress, type ForwardPlanResult, type SecularStressResult,
} from './engine'
import { getMeanReversionIndex, getPrice } from './services/bitcoin-card'
import type { LiveMeanReversionIndex } from './services/bitcoin-card/types.js'
import { NumField, DecimalField, TextField, IncomeShapeSelector, WithdrawalPolicySelector, Info, ProfileManager, fmt$ } from './ui'
import { MonitoringStatus } from './ui/MonitoringStatus'
import { PlanView } from './views/PlanView'
import { SecularStressView } from './views/SecularStressView'
import { IncomePriorityComparison } from './views/IncomePriorityComparison'
import { BacktestView } from './views/BacktestView'
import { BmriComparison } from './views/BmriComparison'
import { BmriSensitivityView } from './views/BmriSensitivityView'
import { WindowsView } from './views/WindowsView'
import { ReviewView } from './views/ReviewView'
import { HowItWorksView } from './views/HowItWorksView'

const DEFAULT_INPUT: DrawdownInput = DEFAULT_PERSISTED_CONFIG.input
const DEFAULT_INFLATION_PCT = DEFAULT_PERSISTED_CONFIG.inflationPct
const TABS = ['plan', 'windows', 'backtest', 'review', 'how-it-works'] as const
type TabId = typeof TABS[number]

export function tabFromKey(current: TabId, key: string): TabId | null {
  const index = TABS.indexOf(current)
  if (key === 'Home') return TABS[0]
  if (key === 'End') return TABS.at(-1)!
  if (key === 'ArrowRight') return TABS[(index + 1) % TABS.length]!
  if (key === 'ArrowLeft') return TABS[(index - 1 + TABS.length) % TABS.length]!
  return null
}

export function PlanEvidenceDisclosure({ label, description, children, className = 'mt-10' }: {
  label: string
  description: string
  children?: ReactNode
  className?: string
}) {
  return <details className={`${className} rounded-xl border border-border bg-card-soft/50 p-5 sm:p-6`}>
    <summary className="cursor-pointer text-h2 text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
      {label}
    </summary>
    <p className="mt-2 text-small text-muted">{description}</p>
    <div className="mt-5">{children}</div>
  </details>
}

export interface AppProps {
  loadLiveData?: boolean
}

export default function App({ loadLiveData = true }: AppProps = {}) {
  // Open the active complete browser-local profile once at startup; a new browser
  // gets one fresh complete profile rather than a detached single-plan draft.
  const [initialPlan] = useState<PlanBundle>(() => openProfileSession(
    () => createPlanBundle(DEFAULT_INPUT, DEFAULT_INFLATION_PCT, new Date().toISOString()),
  ))
  const [planBundle, setPlanBundle] = useState<PlanBundle>(initialPlan)
  const activeRevision = planBundle.revisions[planBundle.revisions.length - 1]!
  const input = activeRevision.input
  const inflationPct = activeRevision.inflationPct
  const policy = activeRevision.policy
  const [configMessage, setConfigMessage] = useState<string | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const importFileRef = useRef<HTMLInputElement>(null)
  const [bmriData, setBmriData] = useState<LiveMeanReversionIndex | null>(null)
  const [spotPrice, setSpotPrice] = useState<number | null>(null)
  const [spotAsOf, setSpotAsOf] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [backtest, setBacktest] = useState<BacktestResult | null>(null)
  const [bmriComparisons, setBmriComparisons] = useState<PolicyComparisonResult[]>([])
  const [bmriSensitivity, setBmriSensitivity] = useState<BmriSensitivityResult[]>([])
  const [startDateStress, setStartDateStress] = useState<StartDateStressSummary | null>(null)
  const [forwardPlan, setForwardPlan] = useState<ForwardPlanResult | null>(null)
  const [secularStress, setSecularStress] = useState<SecularStressResult | null>(null)
  const [incomePriorityComparison, setIncomePriorityComparison] = useState<IncomePriorityComparisonResult | null>(null)
  const [phase, setPhase] = useState<PhaseInfo>(() => inferPhase(input))
  const [tab, setTab] = useState<TabId>('plan')
  const [scenarioOpen, setScenarioOpen] = useState(false)
  const [planToolsOpen, setPlanToolsOpen] = useState(false)
  const scenarioHeadingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (scenarioOpen) scenarioHeadingRef.current?.focus()
  }, [scenarioOpen])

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
      setSpotAsOf(priceData.fetchedAt)
    }).catch(e => {
      // Never leave outputs from an earlier successful fetch visible after a live-data failure.
      setBmriData(null)
      setSpotPrice(null)
      setSpotAsOf(null)
      setBacktest(null)
      setBmriComparisons([])
      setBmriSensitivity([])
      setStartDateStress(null)
      setForwardPlan(null)
      setSecularStress(null)
      setIncomePriorityComparison(null)
      setError(e instanceof Error ? e.message : 'Fetch failed')
    }).finally(() => setLoading(false))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (loadLiveData) fetchData()
  }, [loadLiveData])

  useEffect(() => {
    if (!bmriData || !spotPrice) return
    setPhase(inferPhase(input))
    const result = runBacktest(input, bmriData, DEFAULT_CYCLE_CONFIG, 8, policy)
    setBacktest(result)
    setBmriComparisons(result.windows.flatMap(window => {
      try { return [runPolicyComparisonForBacktestWindow(input, window, spotPrice)] }
      catch { return [] }
    }))
    setBmriSensitivity(result.windows.flatMap(window => {
      try { return [runBmriSensitivityForBacktestWindow(input, window, spotPrice, DEFAULT_CYCLE_CONFIG)] }
      catch { return [] }
    }))
    setStartDateStress(runStartDateStress(input, bmriData, DEFAULT_CYCLE_CONFIG, policy))
    // Forward plan: same live data, one deterministic seed. Pure + cheap
    // (a few hundred months per stitched run, 9 runs incl. the pause sweep).
    try {
      const asOfMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
      const currentBmri = bmriData.latest.liteIndex
      const currentSignal = computeCycleSignal(currentBmri, 'neutral', DEFAULT_CYCLE_CONFIG)
      currentSignal.regime = regimeFromBmri(currentBmri)
      const reviewContext = {
        bundle: planBundle,
        asOfMonth,
        currentMarket: { price: spotPrice, bmriIndex: currentBmri, cycleSignal: currentSignal },
      }
      setForwardPlan(runForwardPlan(input, bmriData, 42, DEFAULT_CYCLE_CONFIG, 12, reviewContext, { policy }))
      setSecularStress(runSecularStress(input, bmriData, 42, DEFAULT_CYCLE_CONFIG, 12, reviewContext, policy))
      setIncomePriorityComparison(runIncomePriorityComparison(input, {
        backtest: result,
        bmriData,
        currentPrice: spotPrice,
        seed: 42,
        config: DEFAULT_CYCLE_CONFIG,
        blockMonths: 12,
        reviewContext,
        policy,
      }))
    } catch {
      setForwardPlan(null)
      setSecularStress(null)
      setIncomePriorityComparison(null)
    }
  }, [input, bmriData, spotPrice, planBundle])

  // Two-stage timeline + pre-initiation projection (forward-looking, anchored to
  // live spot). Derived, not simulated: the stack's coin amount is unchanged by
  // price movement; only its projected fiat value at initiation moves.
  const timeline = deriveTimeline(input)
  const horizon = plannedDrawdownHorizon(input)
  const currentMonth = new Date().toISOString().slice(0, 7)
  const monitoringPhase = getMonitoringPhase(planBundle, currentMonth)

  const startMonitoring = () => setPlanBundle(prev => prev.metadata.monitoring
    ? prev
    : { ...prev, metadata: { ...prev.metadata, monitoring: { startedAt: new Date().toISOString(), note: null } } })

  const set = <K extends keyof DrawdownInput>(key: K, value: DrawdownInput[K]) =>
    setPlanBundle(prev => appendScenarioRevision(prev, { input: { [key]: value } }, new Date().toISOString()))

  const setInflationPct = (value: number) => setPlanBundle(prev =>
    appendScenarioRevision(prev, { inflationPct: value }, new Date().toISOString()))

  const setPolicy = (value: typeof policy) => setPlanBundle(prev =>
    appendScenarioRevision(prev, { policy: value }, new Date().toISOString()))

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
              BMRI state: {backtest?.currentRegime?.replace('_', ' ') ?? 'unknown'} ({Math.round(bmriData.latest.liteIndex)}/100)
              <Info caption="Bitcoin Mean Reversion Index (BMRI)">
                <p>
                  This app uses independent BMRI-lite: a transparent 0–100 Coin Metrics-derived measure built from Bitcoin’s 200-day average, 1,400-day average, and realized-price relationship. It is not Full Checkonchain BMRI.
                </p>
                <p>“State” is the strategy’s plain-language reading of today’s BMRI, not a buy or sell instruction.</p>
              </Info>
            </span>
          )}
          {bmriData && spotAsOf && (
            <span className="text-muted text-small">Data as of {bmriData.dataDate} (BMRI) · {new Date(spotAsOf).toLocaleString()} (spot)</span>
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

        <section aria-label="Explore your plan" className="sm:sticky sm:top-3 z-20 mb-8 rounded-2xl border border-border-strong bg-card p-4 shadow-lg shadow-black/20 sm:p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-h2 text-slate-100">Explore your plan</h2>
              <p className="mt-1 text-small text-muted">Choose the view you need — your plan, income ranges, historical checks, review, or the method.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-small font-medium text-accent-soft">Plan views</span>
              <button aria-controls="scenario-panel" aria-expanded={scenarioOpen} onClick={() => setScenarioOpen(open => !open)} className="rounded-lg border border-border px-3 py-2 text-small font-semibold text-slate-100 hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                Adjust scenario
              </button>
              <button aria-controls="plan-tools-panel" aria-expanded={planToolsOpen} onClick={() => setPlanToolsOpen(open => !open)} className="rounded-lg border border-border px-3 py-2 text-small font-semibold text-slate-100 hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                Plan tools
              </button>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card-soft/70 p-1.5" role="tablist" aria-label="Plan views">
            {TABS.map(t => (
              <button key={t} id={`tab-${t}`} aria-controls={`panel-${t}`} onClick={() => setTab(t)} onKeyDown={event => {
                const next = tabFromKey(t, event.key)
                if (!next) return
                event.preventDefault()
                setTab(next)
                requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus())
              }} role="tab" aria-selected={tab === t} tabIndex={tab === t ? 0 : -1}
                className={`shrink-0 whitespace-nowrap rounded-lg px-4 py-3 text-body font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                  tab === t ? 'bg-accent text-app shadow-sm shadow-black/30' : 'text-slate-200 hover:bg-card hover:text-slate-100'
                }`}>
                {t === 'plan' ? 'Your plan' : t === 'windows' ? 'Income ranges' : t === 'how-it-works' ? 'How it works' : t}
              </button>
            ))}
          </div>
        </section>

        {planToolsOpen && <section id="plan-tools-panel" aria-label="Plan tools" className="mb-8 rounded-2xl border border-border bg-card-soft/50 p-4 sm:p-6">
          <div className="mb-5">
            <h2 className="text-h2 text-slate-100">Plan tools and monitoring</h2>
            <p className="mt-1 text-small text-muted">Manage this browser-local plan or start monitoring only when it becomes real.</p>
          </div>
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

        <MonitoringStatus phase={monitoringPhase} initiationDate={input.initiationDate} onStart={startMonitoring} />
        </section>}

        {scenarioOpen && <section id="scenario-panel" aria-label="Live scenario controls" className="mb-8 rounded-2xl border border-border-strong bg-card p-5 shadow-lg shadow-black/10 sm:p-6">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 id="scenario-heading" ref={scenarioHeadingRef} tabIndex={-1} className="text-h2 text-slate-100">Scenario</h2>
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
              <p className="mt-1 text-small text-muted">Changes update every plan view immediately.</p>
            </div>
            <span className="rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-small font-medium text-accent-soft">Live controls</span>
          </div>

          <div className="grid gap-5 xl:grid-cols-12">
            <section className="rounded-xl border border-border bg-card-soft/50 p-4 xl:col-span-5" aria-labelledby="scenario-starting-position">
              <h3 id="scenario-starting-position" className="text-small font-semibold uppercase tracking-wide text-accent-soft">Starting position</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <TextField label="Position as-of" value={input.preInitiationDate} onChange={v => set('preInitiationDate', v)} />
                <NumField label="Age then" value={input.ageAtPreInitiation} onChange={v => set('ageAtPreInitiation', v)} />
                <DecimalField label="BTC balance" value={input.btcBalance} onChange={v => set('btcBalance', v)} />
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card-soft/50 p-4 xl:col-span-3" aria-labelledby="scenario-timing">
              <h3 id="scenario-timing" className="text-small font-semibold uppercase tracking-wide text-accent-soft">Timing</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <TextField label="Drawdown starts" value={input.initiationDate} onChange={v => set('initiationDate', v)} />
                <NumField label="Planning age" value={input.planningAge} onChange={v => set('planningAge', v)} />
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card-soft/50 p-4 xl:col-span-4" aria-labelledby="scenario-display">
              <h3 id="scenario-display" className="text-small font-semibold uppercase tracking-wide text-accent-soft">Display</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <NumField
                  label="Keep aside %"
                  labelAccessory={<Info caption="Keep aside %"><p>The percentage of your starting Bitcoin that the plan will not schedule for spending. It is a BTC retention floor, not a cash reserve: with 10% on a 1 BTC plan, the model keeps 0.10 BTC aside.</p></Info>}
                  value={input.retentionPct}
                  onChange={v => set('retentionPct', v)}
                />
                <DecimalField label="Inflation %" value={inflationPct} onChange={setInflationPct} />
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card-soft/50 p-4 xl:col-span-12" aria-labelledby="scenario-withdrawal-policy">
              <h3 id="scenario-withdrawal-policy" className="text-small font-semibold uppercase tracking-wide text-accent-soft">Withdrawal policy</h3>
              <IncomeShapeSelector
                planningDiscountPct={input.planningDiscountPct}
                onSelect={v => set('planningDiscountPct', v)}
              />
              <WithdrawalPolicySelector
                policy={policy}
                onSelect={setPolicy}
                evidence={bmriComparisons.length > 0
                  ? <BmriComparison comparisons={bmriComparisons} />
                  : <p className="text-small text-muted">Comparison evidence is available after live market history loads.</p>}
              />
            </section>
          </div>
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
              {timeline.preInitiationMonths} months until drawdowns begin — you'll be {timeline.ageAtInitiation.toFixed(1)}, then {timeline.drawdownMonths} months to age {input.planningAge}. Your BTC balance stays in BTC until you choose to record a real change in Review.
            </p>
          )}
        </section>}


        <main aria-label="Plan workspace">
          <section className="mb-8">
          <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'plan' && forwardPlan && <>
              <PlanView plan={forwardPlan} input={input} horizon={horizon} stress={startDateStress} monitoringPhase={monitoringPhase} />
              {incomePriorityComparison && <PlanEvidenceDisclosure
                label="Show income-priority trade-offs"
                description="Compare how the three income shapes schedule Bitcoin. Historical results and modelled illustrations are labelled separately inside."
              >
                <IncomePriorityComparison comparison={incomePriorityComparison} planningAge={input.planningAge} />
              </PlanEvidenceDisclosure>}
              {secularStress && <PlanEvidenceDisclosure
                className="mt-6"
                label="Show secular price-assumption stress"
                description="These are sensitivity assumptions, not forecasts or probabilities. The full labelled comparison is available inside."
              >
                <SecularStressView stress={secularStress} planningAge={input.planningAge} />
              </PlanEvidenceDisclosure>}
            </>}
            {tab === 'backtest' && backtest && <div className="space-y-10">
              <BacktestView result={backtest} planningAge={input.planningAge} initiationDate={input.initiationDate} />
              {bmriComparisons.length > 0 && <BmriComparison comparisons={bmriComparisons} />}
              {bmriSensitivity.length > 0 && <BmriSensitivityView results={bmriSensitivity} />}
            </div>}
            {tab === 'windows' && backtest && backtest.windows.length > 0 && (
              <WindowsView backtest={backtest} planningAge={input.planningAge} initiationDate={input.initiationDate} inflationPct={inflationPct} />
            )}
            {tab === 'review' && (
              <ReviewView bundle={planBundle} phase={monitoringPhase} dataStatus={bmriData && forwardPlan ? 'ready' : 'unavailable'} onChange={setPlanBundle} onStartMonitoring={startMonitoring} currentRow={forwardPlan?.stitched.rows.find(row => `${row.year}-${String(row.month).padStart(2, '0')}` === currentMonth) ?? null} />
            )}
            {tab === 'how-it-works' && <HowItWorksView />}
          </div>
          </section>
        </main>

        <footer className="mt-8 text-small text-muted border-t border-border pt-4">
          For modelling and education only. Not financial, investment, tax, or retirement advice.
          No custody, no trading, no wallet access. Independent BMRI-lite from the Coin Metrics Community API; not Full Checkonchain BMRI.
        </footer>
      </div>
    </div>
  )
}
