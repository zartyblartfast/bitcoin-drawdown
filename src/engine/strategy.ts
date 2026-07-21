/**
 * Cycle-Aware Bitcoin Amortization — the one strategy.
 *
 * Two layers:
 *   1. ARVA computes the smooth depletion curve (PMT over remaining months).
 *   2. BMRI shifts timing — borrow from future months when cycle is favorable,
 *      lend to future months when cycle is unfavorable. ARVA recalculates each month.
 *
 * Pure functions. No I/O, no UI, deterministic.
 */

import type { DrawdownInput, CycleSignal } from './types.js'
import { SATS_PER_BTC } from './types.js'

/** Standard finance PMT (annuity payment). */
function pmt(pv: number, r: number, n: number): number {
  if (n <= 0) return pv
  if (Math.abs(r) < 1e-10) return pv / n
  return (pv * r) / (1 - Math.pow(1 + r, -n))
}

/** Annual rate → monthly compounded: (1 + r)^(1/12) - 1. */
function annualToMonthly(annualRate: number): number {
  return Math.pow(1 + annualRate, 1 / 12) - 1
}

/** Round BTC to sats (8 decimal places). */
function roundSats(btc: number): number {
  return Math.round(btc * SATS_PER_BTC) / SATS_PER_BTC
}

/**
 * Compute the ARVA target withdrawal in BTC for one month.
 *
 * ARVA = PMT(spendableBtc, r_monthly, N_months)
 *
 * This is the "fair" monthly withdrawal that evenly depletes the spendable portion
 * of the BTC holding by the planning age, using the user's planning discount rate.
 *
 * The amortization is COIN-denominated: it amortizes the BTC balance directly, so
 * the coin schedule is independent of the price path. Price volatility moves the
 * month's FIAT income (recommendedBtc × price), not the coin schedule. (Previously
 * this amortized the fiat balance — PMT(btc×price, r, N)/price — which on a rising
 * path sold more coin early. With retentionPct = 0 the stack still reaches zero near
 * the planning age by design: the annuity endgame rounds the final payments to zero
 * sats, and the deferred pool pays paused-month coin back on top of later ARVA
 * payments, pulling heavy-pause paths ~1-2y earlier than the neutral-signal 91.9.
 * Verified 2026-07-21 against the real engine in spikes/001-arva-throttle.)
 *
 * @param btcPrice current BTC price in fiat — UNUSED by the coin PMT; retained in
 *                 the signature for API compatibility with callers and the
 *                 deferred-pool/multiplier layers.
 */
export function computeArvaTarget(
  startBtc: number,
  retentionTargetBtc: number,
  btcPrice: number,
  monthlyRate: number,
  remainingMonths: number,
): number {
  void btcPrice // coin-denominated PMT — price does not enter the coin schedule
  const spendableBtc = Math.max(0, startBtc - retentionTargetBtc)
  if (remainingMonths <= 0 || spendableBtc <= 0) return 0
  return roundSats(pmt(spendableBtc, monthlyRate, remainingMonths))
}

/** Parameters for one month's withdrawal computation. */
export interface WithdrawalParams {
  startBtc: number
  retentionTargetBtc: number
  btcPrice: number
  remainingMonths: number
  monthlyRate: number
  cycleSignal: CycleSignal
  /** Previous deferred pool (positive = lent to future, i.e., we withdrew less than ARVA in prior months). */
  deferredPool: number
}

/** Result of one month's withdrawal. */
export interface WithdrawalResult {
  arvaTargetBtc: number
  cycleMultiplier: number
  bmriIndex: number
  recommendedBtc: number
  recommendedFiat: number
  deferredBtc: number
  newDeferredPool: number
  endBtc: number
  reason: string
}

/**
 * Compute one month's withdrawal.
 *
 * @returns the recommended withdrawal and updated deferred pool.
 */
export function computeMonthlyWithdrawal(params: WithdrawalParams): WithdrawalResult {
  const {
    startBtc, retentionTargetBtc, btcPrice, remainingMonths,
    monthlyRate, cycleSignal, deferredPool,
  } = params

  // ARVA target — what we'd withdraw at neutral multiplier.
  const arvaTargetBtc = computeArvaTarget(startBtc, retentionTargetBtc, btcPrice, monthlyRate, remainingMonths)

  // Adjusted target: ARVA + deferred pool spread over remaining months.
  // If we deferred BTC in prior months (positive pool), we ADD it to the ARVA target
  // (we have more to spend). If we borrowed from future months (negative pool),
  // we subtract from the ARVA target.
  const deferredMonthlyAdjustment = remainingMonths > 0 ? deferredPool / remainingMonths : 0
  const adjustedTargetBtc = Math.max(0, arvaTargetBtc + deferredMonthlyAdjustment)

  // Recommended = adjusted target * cycle multiplier, capped at available spendable BTC.
  const spendableBtc = Math.max(0, Math.min(startBtc, startBtc - retentionTargetBtc))
  let recommendedBtc = roundSats(Math.min(adjustedTargetBtc * cycleSignal.multiplier, spendableBtc))

  // Actual withdrawal: capped at what's available (never go negative).
  const maxBtc = Math.max(0, startBtc - retentionTargetBtc)
  if (recommendedBtc > maxBtc) recommendedBtc = maxBtc

  // Deferred this month: difference between adjusted target and what we actually took.
  const deferredThisMonth = roundSats(adjustedTargetBtc - recommendedBtc)

  // Updated pool: remove the portion amortized this month, add new deferral.
  const amortizedPoolShare = remainingMonths > 0 ? deferredPool - deferredMonthlyAdjustment : deferredPool
  const newDeferredPool = roundSats(amortizedPoolShare + deferredThisMonth)

  const endBtc = roundSats(Math.max(0, startBtc - recommendedBtc))
  const recommendedFiat = roundSats(recommendedBtc * btcPrice)

  const reason = recommendedBtc > 0
    ? `ARVA=${arvaTargetBtc.toFixed(8)} BTC × ${cycleSignal.multiplier.toFixed(2)}x (${cycleSignal.regime}) = ${recommendedBtc.toFixed(8)} BTC`
    : `ARVA=${arvaTargetBtc.toFixed(8)} BTC; multiplier ${cycleSignal.multiplier.toFixed(2)}x (${cycleSignal.regime}) → fully deferred`

  return {
    arvaTargetBtc,
    cycleMultiplier: cycleSignal.multiplier,
    bmriIndex: 0, // filled in by caller if historical
    recommendedBtc,
    recommendedFiat,
    deferredBtc: deferredThisMonth,
    newDeferredPool,
    endBtc,
    reason,
  }
}

/**
 * Convenience: build the ARVA monthly rate from the user's planning discount rate.
 */
export function arvaMonthlyRate(input: DrawdownInput): number {
  const annualRate = input.planningDiscountPct / 100
  return annualToMonthly(annualRate)
}
