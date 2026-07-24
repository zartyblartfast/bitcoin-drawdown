# ARVA Withdrawal Policies — Canonical Technical Design

> Status: design baseline established via backtest harness (`src/engine/harness.ts`).
> For modelling/education only. Not financial advice.
>
> Run the harness:  `npx vite-node src/engine/harness.ts`
> (The `node --experimental-strip-types` line in the harness header is WRONG — it
> cannot resolve the repo's `.js` import specifiers. Use `vite-node`, which ships
> with the already-installed `vitest`.)

## 1. The two policies in one sentence

Both policies recalculate a coin-denominated ARVA amount every month: **Steady ARVA**
uses it with neutral 1.0× timing, while **BMRI-timed ARVA** (ARVA + BMRI timing)
can reduce, pause, or increase it according to the retained BMRI cycle signal.

## 2. Two-layer model

**Layer 1 — ARVA (Annually Recalculated Virtual Annuity).**
Each month, compute the "fair" withdrawal that evenly depletes the *spendable* BTC
(`balance − retention floor`) by the planning age, using a finance PMT at the user's
`planningDiscountPct` discount rate. Recalculated every month, so it self-corrects
to the actual remaining balance.

`ARVA_btc = PMT(spendableBtc, monthlyRate, remainingMonths)`
where `spendableBtc = startBtc − retentionTargetBtc`.

The amortization is **coin-denominated**: the PMT runs on the BTC balance, so the
coin schedule is independent of the price path — price volatility moves the month's
*fiat income* (`ARVA_btc × price`), not the coin schedule. With `retentionPct = 0`
the stack reaches zero exactly at the planning age (annuity endgame), minus sats
rounding. (An earlier version amortized the *fiat* balance —
`PMT(btc×price, r, N)/price` — which sold more coin as price rose and drained the
stack a further ~10-18 months early on top of the deferred-pool effect below.)

**Layer 2 — selected timing policy.**
Steady ARVA supplies a neutral 1.0× signal, leaving the monthly ARVA target
unmodulated. BMRI-timed ARVA supplies the retained BMRI-keyed multiplier (the
`bmriMultiplierMap` curve). Under BMRI-timed ARVA, unspent/overspent amounts go into
a **deferred pool** that is re-amortized across the remaining months, so timing shifts
borrow from / lend to the future.
At a finite planning horizon, a deferred balance can remain unrecovered, so cumulative
BTC withdrawn can differ between BMRI-timed ARVA and Steady ARVA; the controlled
comparison reports that signed difference rather than assuming a fixed long-run total.

Both layers are pure, deterministic functions (`strategy.ts`, `simulator.ts`).

## 3. User choices and strategy configuration

| Dial | Controls | Guidance |
|------|----------|----------|
| `policy` | Steady ARVA or BMRI-timed ARVA. | A persisted scenario choice; neither is selected as universally preferable. |
| `retentionPct` | Legacy vs income. Hard floor on BTC you never spend. | Doubles as a survival backstop (see §4). Higher = more legacy, less income. |
| `planningDiscountPct` | **Income shape / budgeting trade-off.** | Compare the 5%, 10%, and 15% priority columns; none is universally preferable. |
| `bmriMultiplierMap` (CycleConfig) | BMRI timing aggressiveness. | Internal configuration used only by BMRI-timed ARVA, not a user-facing recommendation. |

## 4. "Survives" is a near-tautology — do not use it as the headline metric

With any `retentionPct > 0`, the retention floor is a hard asymptote: every withdrawal
is capped to leave the floor intact (`strategy.ts` line ~104, `simulator.ts` line ~140),
and depletion only fires when `endBtc ≤ 0`. The balance therefore approaches the floor
but can never cross it, so **`survives` is essentially always YES**. Verified: every
floored run ends at exactly `finalBTC = retentionPct%`.

With `retentionPct = 0` (no floor), ARVA depletes *on target* — e.g. age 91 against a
planning age of 92 — which is the amortization working correctly, not a failure.
Two mechanics land it a little ahead of the exact planning age: (1) the annuity
endgame rounds the final payments to zero sats a few months early, and (2) the
deferred pool pays paused-month coin back *on top of* later ARVA payments, so
heavy-pause paths pull depletion forward ~1-2 years further. Both are coin-schedule
effects, independent of the price path.

**Report these instead of `survives`:**
- Income adequacy: average + minimum monthly income, and the income *trajectory*.
- Income smoothness: **cvBTC** (coin-denominated CV) — strips out the USD price trend,
  so it measures how steady the *algorithm* makes withdrawals. cvUSD is kept for
  reference but conflates algorithm swings with the price trend.
- Pause profile: count of paused months + longest consecutive run.
- Legacy delivered: `finalBTC` vs retention target.

## 5. The master rule: income shape = (actual CAGR − planningDiscountPct)

> **What `planningDiscountPct` is NOT: it is not a Bitcoin price forecast.**
> It is the *discount rate* in the ARVA annuity (PMT) — the assumed annual return on
> the portion of the stack you have **not yet spent**. It controls budgeting
> conservatism only: how much of the stack ARVA lets you spend early versus hold back.
> The backtest's actual price path is a completely independent input — ARVA re-reads
> the live BTC price every month and re-amortizes, so real growth enters the model on
> its own, regardless of this dial. Setting it to 5% does **not** mean "I expect BTC to
> grow 5%/yr"; it means "for budgeting, assume my unspent coins barely grow, so I don't
> over-spend early." If price grows faster than that budgeting rate, the resulting
> modelled dollar income can rise later in the horizon. A low value schedules less BTC
> early and leaves more BTC for later recalculation; it is not a price call. (Field was previously named `planningReturnPct`, which misleadingly read
> as a return forecast; renamed to `planningDiscountPct` for exactly this reason.)

ARVA spends roughly `spendableBTC / N` in **coin terms** each month (exactly that at
0% discount; a PMT-shaped rising coin schedule at positive discount), so coin
withdrawals track the remaining stack. Whether USD income rises or falls depends
entirely on how fast price climbs relative to the planning-discount assumption:

| Relationship | USD income trajectory | When it happens |
|--------------|----------------------|-----------------|
| actual CAGR **>** planningDiscount | **RISES** over time (thin start → fat end) | one higher-growth scenario |
| actual CAGR **=** planningDiscount | LEVEL | knife-edge |
| actual CAGR **<** planningDiscount | DECLINES (fat start → thin tail) | only in a stagnant-BTC scenario, or if planningDiscount is set too high |

Verified income trajectories (1.0 BTC, 10% retention, 27y, smooth path):

```
                       y0-3    →  y24-27
plan=15%, CAGR=30%     $540    →  $13,077    rises ~24x
plan=5%,  CAGR=30%     $250    →  $72,910    rises ~290x
plan=0%,  CAGR=30%     $139    →  $151,759   rises ~1000x
plan=15%, CAGR=5%      $473    →  $50         fat→thin (tail collapse)
plan=15%, CAGR=0%      $442    →  $15         fat→thin (tail collapse)
```

Under an earlier BMRI-timed ARVA stitched path (real cycle shapes + real BMRI + ASYMMETRIC curve),
income by 3-year bucket:

```
                          y0     ...           y24
fwd 10% CAGR / planRet 5  $648   ...           $7,913      thin→fat ✓
fwd 20% CAGR / planRet 5  $760   ...           $70,503     thin→fat ✓✓
fwd 10% CAGR / planRet 15 $1,247 ... $549   →  $24         rise then COLLAPSE
fwd 30% CAGR / planRet 15 $1,683 ... $22,162 →  $1,355     rise then collapse
```

(Within-row wobble in this BMRI-timed example is the BMRI ASYMMETRIC modulation pausing through bears and
harvesting tops — working as designed, dampened in coin terms.)

**Trade-off:** a LOW `planningDiscountPct` (≈5%) schedules less BTC earlier and can
produce a **thin-start / fat-end** modelled dollar-income shape when price growth exceeds
the budgeting rate. A HIGH `planningDiscountPct` (15%) front-loads BTC scheduling and
can produce a **rise-then-collapse tail** when realised price growth is lower than the
budgeting rate later in the horizon. Neither setting is universally preferable.

## 6. Earlier design configuration (not a recommendation)

**ASYMMETRIC deferred-withdrawal curve** (an earlier design configuration):
```
bmriMultiplierMap: { 0:0.0, 10:0.0, 20:0.4, 35:0.8, 50:1.0, 70:1.2, 85:1.5, 95:1.8 }
minMultiplier: 0.0, maxMultiplier: 2.0
```
- Hard pause below BMRI ~20 (preserve coins through bears; rely on other income).
- Gentle, non-explosive slope at the top (don't over-harvest spikes; ARVA already
  spreads gains across the remaining horizon).
- In the cited 8-year backtest, coin-income variability was cvBTC ~52% (versus 72% for
  the then-default curve and 84% for an aggressive curve), alongside ~3-month bottom pauses.

**Earlier design example: `planningDiscountPct` 5%.**
NOTE: the engine currently ships `planningDiscountPct` examples at 15–30% and
`DEFAULT_CYCLE_CONFIG` is the non-asymmetric curve. Changing these in-code is a
separate, explicitly-confirmed step — this document records an earlier design example,
not the current committed defaults.

## 7. Backtest scope & honesty notes

- ~12 years of daily history (2014-06 .. 2026-06, 145 month-end points).
- Real-history backtests use an 8-year horizon (fits the data, spans a full cycle).
- The long 27-year (65→92) horizon uses **synthetic cycle-stitching**: real cycle
  *shapes* + real BMRI re-laid on an explicit, user-tunable forward CAGR (0–30%),
  decorrelated across wraps with a stride-17 phase shift. The historical fitted CAGR
  (~46%/yr) is explicitly treated as unrepeatable and excluded from the forward band.
- Long single pauses in a BMRI-timed synthetic path (up to ~33 months) are a
  backtest-data artifact — they reflect that policy's rule (low BMRI → reduce/stop).
  Steady ARVA does not apply BMRI pauses.

## 8. Modeling assumptions (time grid & price sampling)

The engine is **fully discrete on a whole-month grid**. There is no sub-month or
day-level modeling anywhere in the pipeline.

- **One step = one calendar month.** `simulator.ts` loops `for i in 0..totalMonths`
  and advances `month++ / year++`. `totalMonths` is integer month arithmetic
  (`(y2−y1)*12 + (m2−m1)`) — there is no day component.
- **Day-of-month is ignored.** Initiation dates are `YYYY-MM`; `2026-06-03` and
  `2026-06-28` are identical to the engine. Fine for a planning tool, but it is not
  date-accurate to the day, and there is no leap-year / day-count handling (a 27-year
  plan is exactly 324 months).
- **One withdrawal per month, at one price.** Each month uses a single scalar BTC
  price. The harness resamples daily history to **month-end** (last observation in the
  calendar month wins); intra-month price paths are discarded. This means mid-month
  spikes/crashes you might actually transact on are invisible to the backtest — a
  deliberate, conservative simplification, not a bug.
- **The discount rate is compounded per month**, not divided: monthly rate =
  `(1 + planningDiscountPct)^(1/12) − 1`, applied once per whole-month step via PMT
  with an integer remaining-months count. The retained BMRI multiplier is likewise one
  value per `YYYY-MM`; only BMRI-timed ARVA applies it to withdrawal timing.
- **Fractions that appear are quantities or display, never time.** `ageFraction`
  (`age + months/12`) is cosmetic/reporting only and never drives the loop; BTC rounds
  to sats (8 dp) and USD amounts are continuous. None of these represent a partial
  month of simulation.

## 9. Two-stage timeline: pre-initiation → drawdown

The scenario models a **pre-initiation stage** before drawdowns begin, so a user can
say "I'm 65 now with 2.1 BTC but won't start drawdowns for 2 years" and have the wait
period actually change the projection.

**Inputs (`DrawdownInput`):**
- `preInitiationDate` (`YYYY-MM`) + `ageAtPreInitiation` — the date the declared age
  and BTC balance are "as of". When the user's real position changes (they add BTC),
  they edit `btcBalance` and/or this date; there is no contribution schedule.
- `initiationDate` (`YYYY-MM`) — when drawdowns begin.
- `planningAge` — unchanged.

**Derived (`timeline.ts deriveTimeline`):**
- `preInitiationMonths` = months from preInitiationDate to initiationDate (≥ 0).
- `ageAtInitiation` = ageAtPreInitiation + preInitiationMonths/12.
- `drawdownMonths` = months from initiationDate to the month the user reaches
  planningAge. This is the horizon `runDrawdown` simulates — deferring initiation
  **shortens** it and **raises** age at initiation (previously the horizon was fixed
  at `(planningAge − currentAge)·12`, so the initiation date was inert).

**Pre-initiation price projection (`backtest.ts buildPreInitiationPath`):** the
untouched stack rides a power-law growth path **anchored to the live spot price**,
one step per pre-initiation month, to the initiation date. The projected stack value
at initiation therefore drifts with today's market until initiation passes; as real
months elapse the anchored spot updates and the remaining power-law gap shrinks, so
the projection converges to reality. Price movement changes the stack's *fiat value*
at initiation, never its *coin amount*.

**Separation of concerns:** the backtest historical windows replay only the
**drawdown stage** over the shortened horizon. The forward-looking pre-initiation
projection is shown separately in the UI (a derived readout), not fused into the
historical replays. `runDrawdown`'s core loop is unchanged.
