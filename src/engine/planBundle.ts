import type { CycleRegime, DrawdownInput } from './types.js'
import { validateDrawdownInput } from './config.js'

export const CURRENT_PLAN_BUNDLE_VERSION = 3
const LEGACY_PLAN_BUNDLE_VERSION = 2

export type ReviewEventKind = 'withdrawal' | 'no_withdrawal' | 'btc_added'
export type WithdrawalPolicy = 'steady_arva' | 'bmri_timed_arva'

export interface MonitoringState {
  startedAt: string
  note: string | null
}

export interface PlanMetadata {
  id: string
  name: string
  createdAt: string
  /** Null until the user explicitly begins tracking this real-world plan. */
  monitoring: MonitoringState | null
}

export interface ScenarioRevision {
  id: string
  effectiveMonth: string
  createdAt: string
  input: DrawdownInput
  inflationPct: number
  policy: WithdrawalPolicy
  note: string | null
}

export interface ReviewEvent {
  id: string
  date: string
  kind: ReviewEventKind
  btcAmount: number
  fiatReceived: number | null
  note: string | null
  createdAt: string
  updatedAt: string
}

export interface RecommendationSnapshot {
  month: string
  capturedAt: string
  revisionId: string
  policy: WithdrawalPolicy
  recommendedBtc: number
  recommendedFiatAtSpot: number
  spotPrice: number
  bmriIndex: number | null
  cycleMultiplier: number
  cycleRegime: CycleRegime
  reason: string
}

export interface BalanceReconciliation {
  id: string
  date: string
  observedBtcBalance: number
  replayedBtcBalance: number
  adjustmentBtc: number
  note: string | null
  createdAt: string
}

export interface PlanBundle {
  version: number
  metadata: PlanMetadata
  revisions: ScenarioRevision[]
  events: ReviewEvent[]
  recommendations: RecommendationSnapshot[]
  reconciliations: BalanceReconciliation[]
}

export interface PlanBundleValidation {
  ok: boolean
  errors: string[]
}

export interface PlanBundleMigration {
  bundle: PlanBundle | null
  errors: string[]
}

export interface PlanBundleIds {
  id?: string
  name?: string
  revisionId?: string
}

export interface ScenarioRevisionChanges {
  input?: Partial<DrawdownInput>
  inflationPct?: number
  policy?: WithdrawalPolicy
  note?: string | null
}

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/
const REVIEW_EVENT_KINDS: readonly ReviewEventKind[] = ['withdrawal', 'no_withdrawal', 'btc_added']
const WITHDRAWAL_POLICIES: readonly WithdrawalPolicy[] = ['steady_arva', 'bmri_timed_arva']
const CYCLE_REGIMES: readonly CycleRegime[] = ['peak', 'overbought', 'warm', 'neutral', 'value', 'deep_value', 'bear_bottom']

function defaultId(): string {
  return crypto.randomUUID()
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year!, month! - 1, day!)).toISOString().slice(0, 10) === value
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function addPositiveFiniteError(errors: string[], label: string, value: unknown): void {
  if (!isFiniteNumber(value) || value < 0) errors.push(`${label} must be a finite number ≥ 0`)
}

/** Create a new local-first plan with one initial revision and no review activity. */
export function createPlanBundle(
  input: DrawdownInput,
  inflationPct: number,
  createdAt: string,
  ids: PlanBundleIds = {},
): PlanBundle {
  const id = ids.id ?? defaultId()
  return {
    version: CURRENT_PLAN_BUNDLE_VERSION,
    metadata: {
      id,
      name: ids.name ?? 'My Bitcoin drawdown plan',
      createdAt,
      monitoring: null,
    },
    revisions: [{
      id: ids.revisionId ?? defaultId(),
      effectiveMonth: input.preInitiationDate,
      createdAt,
      input: { ...input },
      inflationPct,
      policy: 'bmri_timed_arva',
      note: null,
    }],
    events: [],
    recommendations: [],
    reconciliations: [],
  }
}

/** Append a dated scenario revision while preserving every configuration referenced by history. */
export function appendScenarioRevision(
  bundle: PlanBundle,
  changes: ScenarioRevisionChanges,
  createdAt: string,
  revisionId = defaultId(),
): PlanBundle {
  const current = bundle.revisions[bundle.revisions.length - 1]
  if (!current) throw new Error('Cannot revise a plan without an existing scenario revision.')
  const createdMonth = createdAt.slice(0, 7)
  const input = { ...current.input, ...changes.input }
  const inflationPct = changes.inflationPct ?? current.inflationPct
  // Controlled fields emit temporary blanks/partial values while a user edits.
  // Never let those drafts become immutable revisions that poison persistence.
  if (validateDrawdownInput(input).length > 0 || !isFiniteNumber(inflationPct) || inflationPct < 0 || inflationPct > 30) return bundle
  const revision: ScenarioRevision = {
    id: revisionId,
    effectiveMonth: createdMonth < current.effectiveMonth ? current.effectiveMonth : createdMonth,
    createdAt,
    input,
    inflationPct,
    policy: changes.policy ?? current.policy,
    note: changes.note === undefined ? current.note : changes.note,
  }
  return { ...bundle, revisions: [...bundle.revisions, revision] }
}

/** Upgrade supported legacy data in memory, then validate the complete result. */
export function migratePlanBundle(raw: unknown): PlanBundleMigration {
  let candidate = raw
  if (typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>).version === LEGACY_PLAN_BUNDLE_VERSION) {
    const legacy = raw as Record<string, unknown>
    candidate = {
      ...legacy,
      version: CURRENT_PLAN_BUNDLE_VERSION,
      revisions: Array.isArray(legacy.revisions)
        ? legacy.revisions.map((revision) => typeof revision === 'object' && revision !== null
          ? { ...revision, policy: (revision as Record<string, unknown>).policy ?? 'bmri_timed_arva' }
          : revision)
        : legacy.revisions,
      recommendations: Array.isArray(legacy.recommendations)
        ? legacy.recommendations.map((recommendation) => typeof recommendation === 'object' && recommendation !== null
          ? { ...recommendation, policy: (recommendation as Record<string, unknown>).policy ?? 'bmri_timed_arva' }
          : recommendation)
        : legacy.recommendations,
    }
  }

  const validation = validatePlanBundle(candidate)
  return validation.ok
    ? { bundle: candidate as PlanBundle, errors: [] }
    : { bundle: null, errors: validation.errors }
}

/** Strict structural/range validation for the complete portable plan bundle. */
export function validatePlanBundle(raw: unknown): PlanBundleValidation {
  const errors: string[] = []
  if (typeof raw !== 'object' || raw === null) return { ok: false, errors: ['Plan bundle is not an object'] }
  const bundle = raw as Record<string, unknown>

  if (bundle.version !== CURRENT_PLAN_BUNDLE_VERSION) {
    errors.push(
      typeof bundle.version === 'number' && bundle.version > CURRENT_PLAN_BUNDLE_VERSION
        ? `Plan bundle version ${bundle.version} is newer than this app understands (${CURRENT_PLAN_BUNDLE_VERSION})`
        : `Unsupported plan bundle version ${String(bundle.version)} (expected ${CURRENT_PLAN_BUNDLE_VERSION})`,
    )
  }

  validateMetadata(bundle.metadata, errors)
  const revisionIds = validateRevisions(bundle.revisions, errors)
  validateEvents(bundle.events, errors)
  validateRecommendations(bundle.recommendations, revisionIds, errors)
  validateReconciliations(bundle.reconciliations, errors)

  return { ok: errors.length === 0, errors }
}

function validateMetadata(raw: unknown, errors: string[]): void {
  if (typeof raw !== 'object' || raw === null) {
    errors.push('Missing metadata object')
    return
  }
  const metadata = raw as Record<string, unknown>
  if (!isNonBlankString(metadata.id)) errors.push('metadata.id must be a non-empty string')
  if (!isNonBlankString(metadata.name)) errors.push('metadata.name must be a non-empty string')
  if (!isIsoTimestamp(metadata.createdAt)) errors.push('metadata.createdAt must be an ISO timestamp')
  if (metadata.monitoring !== null) {
    if (typeof metadata.monitoring !== 'object' || metadata.monitoring === null) {
      errors.push('metadata.monitoring must be null or an object')
    } else {
      const monitoring = metadata.monitoring as Record<string, unknown>
      if (!isNonBlankString(monitoring.startedAt) || !isIsoTimestamp(monitoring.startedAt)) {
        errors.push('metadata.monitoring.startedAt must be a non-empty ISO timestamp')
      }
      if (!isNullableString(monitoring.note)) errors.push('metadata.monitoring.note must be a string or null')
    }
  }
}

function validateRevisions(raw: unknown, errors: string[]): Set<string> {
  const ids = new Set<string>()
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push('revisions must contain at least one revision')
    return ids
  }

  let previousMonth: string | null = null
  raw.forEach((value, index) => {
    const label = `revisions[${index}]`
    if (typeof value !== 'object' || value === null) {
      errors.push(`${label} must be an object`)
      return
    }
    const revision = value as Record<string, unknown>
    if (!isNonBlankString(revision.id)) {
      errors.push(`${label}.id must be a non-empty string`)
    } else if (ids.has(revision.id)) {
      errors.push(`${label}.id is duplicated`)
    } else {
      ids.add(revision.id)
    }
    if (typeof revision.effectiveMonth !== 'string' || !YEAR_MONTH_RE.test(revision.effectiveMonth)) {
      errors.push(`${label}.effectiveMonth must be "YYYY-MM"`)
    } else {
      if (previousMonth !== null && revision.effectiveMonth < previousMonth) {
        errors.push('revisions must be ordered by effectiveMonth')
      }
      previousMonth = revision.effectiveMonth
    }
    if (!isIsoTimestamp(revision.createdAt)) errors.push(`${label}.createdAt must be an ISO timestamp`)
    errors.push(...validateDrawdownInput(revision.input))
    if (!isFiniteNumber(revision.inflationPct) || revision.inflationPct < 0 || revision.inflationPct > 30) {
      errors.push(`${label}.inflationPct must be a number 0–30`)
    }
    if (!WITHDRAWAL_POLICIES.includes(revision.policy as WithdrawalPolicy)) {
      errors.push(`${label}.policy is not recognised`)
    }
    if (!isNullableString(revision.note)) errors.push(`${label}.note must be a string or null`)
  })
  return ids
}

function validateEvents(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('events must be an array')
    return
  }
  const ids = new Set<string>()
  raw.forEach((value, index) => {
    const label = `events[${index}]`
    if (typeof value !== 'object' || value === null) {
      errors.push(`${label} must be an object`)
      return
    }
    const event = value as Record<string, unknown>
    if (!isNonBlankString(event.id)) errors.push(`${label}.id must be a non-empty string`)
    else if (ids.has(event.id)) errors.push(`${label}.id is duplicated`)
    else ids.add(event.id)
    if (!isCalendarDate(event.date)) errors.push(`${label}.date must be a valid "YYYY-MM-DD" date`)
    if (!REVIEW_EVENT_KINDS.includes(event.kind as ReviewEventKind)) errors.push(`${label}.kind is not recognised`)
    if (!isFiniteNumber(event.btcAmount) || event.btcAmount < 0) {
      errors.push(`${label}.btcAmount must be a finite number ≥ 0`)
    } else if (event.kind === 'no_withdrawal' && event.btcAmount !== 0) {
      errors.push(`${label}.btcAmount must be 0 for no_withdrawal`)
    } else if (event.kind !== 'no_withdrawal' && event.btcAmount <= 0) {
      errors.push(`${label}.btcAmount must be greater than 0 for ${String(event.kind)}`)
    }
    if (event.fiatReceived !== null) addPositiveFiniteError(errors, `${label}.fiatReceived`, event.fiatReceived)
    if (!isNullableString(event.note)) errors.push(`${label}.note must be a string or null`)
    if (!isIsoTimestamp(event.createdAt)) errors.push(`${label}.createdAt must be an ISO timestamp`)
    if (!isIsoTimestamp(event.updatedAt)) errors.push(`${label}.updatedAt must be an ISO timestamp`)
  })
}

function validateRecommendations(raw: unknown, revisionIds: Set<string>, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('recommendations must be an array')
    return
  }
  const months = new Set<string>()
  raw.forEach((value, index) => {
    const label = `recommendations[${index}]`
    if (typeof value !== 'object' || value === null) {
      errors.push(`${label} must be an object`)
      return
    }
    const recommendation = value as Record<string, unknown>
    if (typeof recommendation.month !== 'string' || !YEAR_MONTH_RE.test(recommendation.month)) {
      errors.push(`${label}.month must be "YYYY-MM"`)
    } else if (months.has(recommendation.month)) {
      errors.push(`${label} has a duplicate month ${recommendation.month}`)
    } else {
      months.add(recommendation.month)
    }
    if (!isIsoTimestamp(recommendation.capturedAt)) errors.push(`${label}.capturedAt must be an ISO timestamp`)
    if (!isNonBlankString(recommendation.revisionId) || !revisionIds.has(recommendation.revisionId)) {
      errors.push(`${label}.revisionId references an unknown revision`)
    }
    if (!WITHDRAWAL_POLICIES.includes(recommendation.policy as WithdrawalPolicy)) {
      errors.push(`${label}.policy is not recognised`)
    }
    addPositiveFiniteError(errors, `${label}.recommendedBtc`, recommendation.recommendedBtc)
    addPositiveFiniteError(errors, `${label}.recommendedFiatAtSpot`, recommendation.recommendedFiatAtSpot)
    if (!isFiniteNumber(recommendation.spotPrice) || recommendation.spotPrice <= 0) {
      errors.push(`${label}.spotPrice must be a finite number > 0`)
    }
    if (recommendation.bmriIndex !== null && (!isFiniteNumber(recommendation.bmriIndex) || recommendation.bmriIndex < 0)) {
      errors.push(`${label}.bmriIndex must be a finite number ≥ 0 or null`)
    }
    if (!isFiniteNumber(recommendation.cycleMultiplier) || recommendation.cycleMultiplier < 0) {
      errors.push(`${label}.cycleMultiplier must be a finite number ≥ 0`)
    }
    if (!CYCLE_REGIMES.includes(recommendation.cycleRegime as CycleRegime)) errors.push(`${label}.cycleRegime is not recognised`)
    if (!isNonBlankString(recommendation.reason)) errors.push(`${label}.reason must be a non-empty string`)
  })
}

function validateReconciliations(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw)) {
    errors.push('reconciliations must be an array')
    return
  }
  const ids = new Set<string>()
  raw.forEach((value, index) => {
    const label = `reconciliations[${index}]`
    if (typeof value !== 'object' || value === null) {
      errors.push(`${label} must be an object`)
      return
    }
    const reconciliation = value as Record<string, unknown>
    if (!isNonBlankString(reconciliation.id)) errors.push(`${label}.id must be a non-empty string`)
    else if (ids.has(reconciliation.id)) errors.push(`${label}.id is duplicated`)
    else ids.add(reconciliation.id)
    if (!isCalendarDate(reconciliation.date)) errors.push(`${label}.date must be a valid "YYYY-MM-DD" date`)
    addPositiveFiniteError(errors, `${label}.observedBtcBalance`, reconciliation.observedBtcBalance)
    addPositiveFiniteError(errors, `${label}.replayedBtcBalance`, reconciliation.replayedBtcBalance)
    if (!isFiniteNumber(reconciliation.adjustmentBtc)) errors.push(`${label}.adjustmentBtc must be a finite number`)
    if (!isNullableString(reconciliation.note)) errors.push(`${label}.note must be a string or null`)
    if (!isIsoTimestamp(reconciliation.createdAt)) errors.push(`${label}.createdAt must be an ISO timestamp`)
  })
}
