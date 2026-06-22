/**
 * Review log persistence — monthly record of recommendations vs actuals.
 * Stored in localStorage alongside the scenario.
 *
 * No server, no PII. The user "sets the record straight" by editing past months.
 */

import type { ReviewEntry, ReviewLog } from '../engine/types.js'

const KEY = 'bitcoin-drawdown:review-log'

/** Load the review log, or return an empty one. */
export function loadReviewLog(): ReviewLog {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return emptyLog()
    return JSON.parse(raw) as ReviewLog
  } catch {
    return emptyLog()
  }
}

/** Save the review log. */
export function saveReviewLog(log: ReviewLog): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(log))
    return true
  } catch {
    return false
  }
}

/** Empty log. */
export function emptyLog(): ReviewLog {
  return { entries: [], lastReviewedYear: 0, lastReviewedMonth: 0 }
}

/** Find an entry for a specific year-month, or undefined. */
export function findEntry(log: ReviewLog, year: number, month: number): ReviewEntry | undefined {
  return log.entries.find(e => e.year === year && e.month === month)
}

/** Upsert an entry (add or update). Returns a new log (does not mutate). */
export function upsertEntry(log: ReviewLog, entry: ReviewEntry): ReviewLog {
  const idx = log.entries.findIndex(e => e.year === entry.year && e.month === entry.month)
  const entries = [...log.entries]
  if (idx >= 0) {
    entries[idx] = entry
  } else {
    entries.push(entry)
  }
  // Keep sorted by date.
  entries.sort((a, b) => a.year - b.year || a.month - b.month)
  return {
    entries,
    lastReviewedYear: Math.max(log.lastReviewedYear, entry.year),
    lastReviewedMonth: entry.year > log.lastReviewedYear
      ? entry.month
      : entry.year === log.lastReviewedYear
        ? Math.max(log.lastReviewedMonth, entry.month)
        : log.lastReviewedMonth,
  }
}

/** Delete an entry. */
export function deleteEntry(log: ReviewLog, year: number, month: number): ReviewLog {
  return {
    ...log,
    entries: log.entries.filter(e => !(e.year === year && e.month === month)),
  }
}
