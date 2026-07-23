import type { BalanceReconciliation, PlanBundle, ReviewEvent } from './planBundle.js'

const SATS_PER_BTC = 100_000_000

export type MonthReviewState = 'unreviewed' | 'reviewed_withdrawal' | 'reviewed_no_withdrawal'

export interface MonthReviewStatus {
  status: MonthReviewState
  withdrawnBtc: number
  addedBtc: number
  eventIds: string[]
}

export interface LedgerAction {
  date: string
  kind: 'withdrawal' | 'btc_added' | 'reconciliation'
  id: string
  btcChange: number
  openingBtc: number
  closingBtc: number
}

export interface LedgerReplay {
  openingBtc: number
  closingBtc: number
  actions: LedgerAction[]
  errors: string[]
}

export interface ReconciliationIds {
  id?: string
  createdAt?: string
}

function roundSats(value: number): number {
  return Math.round(value * SATS_PER_BTC) / SATS_PER_BTC
}

function dateToMonth(date: string): string {
  return date.slice(0, 7)
}

function sortedEvents(events: ReviewEvent[]): ReviewEvent[] {
  return [...events].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

/** Aggregate dated factual events into one clear monthly review state. */
export function deriveMonthStatus(bundle: PlanBundle, month: string): MonthReviewStatus {
  const events = sortedEvents(bundle.events.filter(event => dateToMonth(event.date) === month))
  const withdrawnBtc = roundSats(events
    .filter(event => event.kind === 'withdrawal')
    .reduce((total, event) => total + event.btcAmount, 0))
  const addedBtc = roundSats(events
    .filter(event => event.kind === 'btc_added')
    .reduce((total, event) => total + event.btcAmount, 0))
  const confirmedNoWithdrawal = events.some(event => event.kind === 'no_withdrawal')

  return {
    status: withdrawnBtc > 0
      ? 'reviewed_withdrawal'
      : confirmedNoWithdrawal ? 'reviewed_no_withdrawal' : 'unreviewed',
    withdrawnBtc,
    addedBtc,
    eventIds: events.map(event => event.id),
  }
}

/**
 * Replays the factual review ledger through a specific date. Invalid withdrawals
 * or adjustments never make the balance negative; they are surfaced as errors
 * and excluded from the balance until corrected by the user.
 */
export function replayLedger(bundle: PlanBundle, throughDate: string): LedgerReplay {
  const initialRevision = bundle.revisions[0]
  let balance = roundSats(initialRevision?.input.btcBalance ?? 0)
  const openingBtc = balance
  const errors: string[] = []
  const actions: LedgerAction[] = []

  const datedActions = [
    ...bundle.events
      .filter(event => event.date <= throughDate && event.kind !== 'no_withdrawal')
      .map(event => ({ type: 'event' as const, date: event.date, id: event.id, event })),
    ...bundle.reconciliations
      .filter(reconciliation => reconciliation.date <= throughDate)
      .map(reconciliation => ({ type: 'reconciliation' as const, date: reconciliation.date, id: reconciliation.id, reconciliation })),
  ].sort((a, b) => a.date.localeCompare(b.date)
    || (a.type === b.type ? a.id.localeCompare(b.id) : a.type === 'event' ? -1 : 1))

  for (const action of datedActions) {
    const opening = balance
    if (action.type === 'event') {
      const change = action.event.kind === 'withdrawal' ? -action.event.btcAmount : action.event.btcAmount
      if (change < 0 && opening + change < 0) {
        errors.push(`Withdrawal event ${action.event.id} on ${action.event.date} exceeds the available BTC balance.`)
        continue
      }
      balance = roundSats(opening + change)
      actions.push({
        date: action.date,
        kind: action.event.kind === 'withdrawal' ? 'withdrawal' : 'btc_added',
        id: action.id,
        btcChange: change,
        openingBtc: opening,
        closingBtc: balance,
      })
      continue
    }

    const change = action.reconciliation.adjustmentBtc
    if (opening + change < 0) {
      errors.push(`Reconciliation ${action.reconciliation.id} on ${action.reconciliation.date} would make the BTC balance negative.`)
      continue
    }
    balance = roundSats(opening + change)
    actions.push({
      date: action.date,
      kind: 'reconciliation',
      id: action.id,
      btcChange: change,
      openingBtc: opening,
      closingBtc: balance,
    })
  }

  return { openingBtc, closingBtc: balance, actions, errors }
}

/** Create a transparent balance correction without mutating the saved plan. */
export function createReconciliation(
  bundle: PlanBundle,
  date: string,
  observedBtcBalance: number,
  note: string | null,
  ids: ReconciliationIds = {},
): BalanceReconciliation {
  const replay = replayLedger(bundle, date)
  const createdAt = ids.createdAt ?? new Date().toISOString()
  const replayedBtcBalance = replay.closingBtc
  return {
    id: ids.id ?? crypto.randomUUID(),
    date,
    observedBtcBalance,
    replayedBtcBalance,
    adjustmentBtc: roundSats(observedBtcBalance - replayedBtcBalance),
    note,
    createdAt,
  }
}
