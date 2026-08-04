export interface BmriLiteEvidencePoint {
  date: string
  price: number
  liteIndex: number
}

export interface BmriSourceBoundary {
  historyStartDate: string
  historyLength: number
  observedBoundary: string
  dataDate?: string
  [key: string]: unknown
}

export interface BmriSourcePair {
  capturedAt: string
  provenance: {
    independent: BmriSourceBoundary & { dataDate: string }
    incumbent: BmriSourceBoundary
    [key: string]: unknown
  }
  independent: BmriLiteEvidencePoint[]
  incumbent: BmriLiteEvidencePoint[]
}

function isIsoDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year!, month! - 1, day!))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month! - 1 && parsed.getUTCDate() === day
}

function assertHistory(label: string, history: BmriLiteEvidencePoint[], minimumHistoryRows: number): void {
  if (!Array.isArray(history) || history.length < minimumHistoryRows) {
    throw new Error(`${label} history requires at least ${minimumHistoryRows} observations`)
  }
  let previousDate: string | null = null
  for (const point of history) {
    if (!isIsoDay(point.date)) throw new Error(`${label} history must use valid YYYY-MM-DD dates`)
    if (previousDate !== null && point.date <= previousDate) {
      throw new Error(`${label} history must have unique ascending dates`)
    }
    if (!Number.isFinite(point.price) || point.price <= 0) {
      throw new Error(`${label} history must have finite positive price observations`)
    }
    if (!Number.isFinite(point.liteIndex) || point.liteIndex < 0 || point.liteIndex > 100) {
      throw new Error(`${label} history must have finite BMRI-lite observations from 0 to 100`)
    }
    previousDate = point.date
  }
}

function assertBoundary(label: string, boundary: BmriSourceBoundary, history: BmriLiteEvidencePoint[]): void {
  const first = history[0]!
  const last = history.at(-1)!
  if (boundary.historyLength !== history.length) {
    throw new Error(`${label} provenance historyLength does not match captured history`)
  }
  if (boundary.historyStartDate !== first.date) {
    throw new Error(`${label} provenance historyStartDate does not match captured history`)
  }
  if (boundary.observedBoundary !== last.date) {
    throw new Error(`${label} provenance observedBoundary does not match captured history`)
  }
  if (boundary.dataDate !== undefined && boundary.dataDate !== last.date) {
    throw new Error(`${label} provenance dataDate does not match captured history`)
  }
}

/**
 * Validates immutable source evidence before source-drift or policy-impact work.
 * The comparison never pads malformed, duplicate, stale, or metadata-inconsistent data.
 */
export function validateBmriSourcePair(pair: BmriSourcePair, minimumHistoryRows = 2): BmriSourcePair {
  if (!Number.isInteger(minimumHistoryRows) || minimumHistoryRows < 2) {
    throw new Error('minimumHistoryRows must be an integer of at least 2')
  }
  if (typeof pair.capturedAt !== 'string' || !Number.isFinite(Date.parse(pair.capturedAt))) {
    throw new Error('BMRI source pair capturedAt must be a valid timestamp')
  }
  assertHistory('independent', pair.independent, minimumHistoryRows)
  assertHistory('incumbent', pair.incumbent, minimumHistoryRows)
  assertBoundary('independent', pair.provenance.independent, pair.independent)
  assertBoundary('incumbent', pair.provenance.incumbent, pair.incumbent)
  return pair
}
