# Bitcoin Drawdown — Discovery Summary & Implementation Plan

Date: 2026-06-21
Status: For approval before implementation

---

## 1. Repo Findings

### 1.1 bitcoin-card — Bitcoin metrics data layer

- **Stack:** TypeScript 5.5+ strict ESM, pnpm 11.5 + Turborepo 2.3 monorepo, Node >=22, zod 3.23 runtime validation, Vitest 2.1 + MSW 2.6 tests. No frontend framework.
- **License:** MIT (C) 2026 zartyblartfast — permissive, reusable with attribution.
- **Reusable asset:** `packages/data` (`@bitcoin-card/data`) is a pure-TS library of async functions with **zero transport coupling**. Designed to be imported.
- **Price API (current):** `getPrice(currency: "USD"|"EUR"|"GBP")` fetches Coinbase + Kraken in parallel (`Promise.allSettled`), cross-verifies, returns mean price with `agreement: "verified"|"disputed"|"single-source"` provenance.
- **Historical price:** Coin Metrics Community API (no key) via `parseCoinMetricsMvrvHistory` — daily `{date, priceUsd, marketCapUsd, mvrv}[]`. Caveat: `priceUsd` is parsed internally but **not exposed on the public `BitcoinRiskHistoryPoint` type** (only `mvrv`/`mvrvZScore`/`riskScore`/`band`). Minor extension needed, or call Coin Metrics directly via the same `getJson` + parser pattern.
- **Other metrics:** `getBitcoinRisk` (MVRV-Z risk score, daily-cached), `getMeanReversionIndex` (Checkonchain scrape, history with `price` field), `getNetworkSummary`, `getDcaMetrics`, fees, hashrate, unmined supply.
- **Currency:** USD/EUR/GBP for spot price only. All other metrics USD-denominated.
- **Patterns to carry over:** `getJson` HTTP client with `AbortController` + `HttpError`; `SourceResult<T>` provenance fields (`source`, `fetchedAt`, `sourceQuality`, `caveat`); daily in-process UTC cache with `_resetForTests` hook; pure parser functions decoupled from network; zod-validated types as source of truth; vanilla SVG chart example (no chart lib dependency); MSW + `vi.fn()` fetch-mock test pattern.
- **Gaps for drawdown:** no running-max / %-from-ATH / max-drawdown math (fits as a new `derive/drawdown.ts`); no chart components (dashboard is hand-rolled vanilla JS/SVG); no local-storage pattern.

### 1.2 RetirementIncomePlannerV3 — Drawdown engine + UI template

- **Stack:** TypeScript 5.6 strict, React 18.3, Vite 6, TailwindCSS 3.4 + shadcn-style (`class-variance-authority`/`clsx`/`tailwind-merge`), Recharts 2.15, lucide-react, Vitest 2.1 + happy-dom, PWA via vite-plugin-pwa, Netlify deploy.
- **License:** **No LICENSE file** — all-rights-reserved. Re-implement formulas in fresh MIT code; attribute conceptual lineage in comments. Math is not copyrightable.
- **Architecture:** `src/engine/` = pure-TS calculation core (UI-agnostic, deterministic); `src/store/` = client-side config/case/scenario state; `src/pages/` = Dashboard/WhatIf/Review/Optimise; `src/components/` = dashboard/whatif/review/onboarding/common. Clean engine/UI separation.
- **Strategy registry (`src/engine/strategies.ts`):** `STRATEGIES` (metadata + param defs) + `COMPUTE_MAP` (id -> fn) + uniform signature:
  ```ts
  type ComputeFn = (
    params, state, portfolioValue, cpiRate, currentAge, planEndAge
  ) => [StrategyTarget, StrategyState]
  ```
  Trivially extensible — register a `bitcoin_arva` fn with the same signature.
- **ARVA formula (`computeArva`):** Recalculates virtual-annuity withdrawal each year from current portfolio value, target depletion by `planEndAge` inclusive, using a real (after-inflation) return assumption. Monthly compounding via PMT, then x12:
  ```ts
  function pmt(pv, r, n) {
    if (n <= 0) return pv;
    if (Math.abs(r) < 1e-10) return pv / n;
    return (pv * r) / (1 - Math.pow(1 + r, -n));
  }
  // r_monthly = (1 + r_real)^(1/12) - 1
  // N_months  = (planEndAge - currentAge + 1) * 12   // +1 = inclusive
  // withdrawal = max(0, 12 * PMT(portfolioValue, r_monthly, N_months))
  ```
- **ARVA + Guardrails (`computeArvaGuardrails`):** Same ARVA PMT core, then clamp year-on-year change to symmetric caps (default +10% / -10%) using `prev_withdrawal` state:
  ```ts
  // rawARVA = 12 * PMT(PV, r_monthly, N_months)
  // year 1: anchor = rawARVA
  // year t: W_t = clamp(rawARVA_t, W_{t-1}*(1 - maxDown), W_{t-1}*(1 + maxUp))
  ```
  This is Vanguard Dynamic Spending's ceiling/floor pattern applied to a portfolio-driven ARVA base.
- **Other strategies:** `fixed_target`, `fixed_percentage` (`PV * rate`), `vanguard_dynamic` (CPI-adjusted +/-cap), `guyton_klinger` (guardrails on withdrawal-rate ratio).
- **Simulator (`src/engine/projection.ts`, 1113 lines, `runProjection`):** Monthly stepping, annual tax. Year boundary: finalise previous AnnualAgg -> buildYearRow + annual tax; feed back portfolio value to stateful strategies; dispatch `computeAnnualTarget` -> [target, newState]; allocate per withdrawal_priority; grow/fee balances per month; detect depletion (DepletionEvent{pot,age,month}); shortfall detection (`netIncome < target` -> `firstShortfallAge`). ARVA tolerance: shortfall at >= endAge-1 treated as on-target depletion. Summary: `sustainable = firstShortfallAge === null`.
- **Data models (`src/engine/types.ts`):** `PlannerConfig` (personal, target_income, guaranteed_income[], dc_pots[], tax, drawdown_strategy + params); `YearRow` (age, target_net, withdrawals, tax, net_income_achieved, shortfall, pot_balances, pot_pnl); `ProjectionSummary` (sustainable, first_shortfall_age, depletion_events[], remaining_capital); `ProjectionResult {years, summary, warnings, monthly_rows?}`.
- **Patterns to carry over:** pure-function strategy registry with uniform `ComputeFn` signature (highest-value port); `pmt`-based ARVA with monthly compounding; symmetric-clamp guardrail; `pot_net` strategy mode (separates withdrawal sizing from realised-income accounting); year-boundary feedback of portfolio value to stateful strategies; engine/UI separation via `useProjection` hook; chart data adapters (`chartData.ts`); comparison views (`ShootoutPanel` ranks strategies by survival/income/capital, `ComparePanel`, `StressTestPanel`); explanation panels (`YearWorkingsModal`, `TaxContextSummary`); backtest wrapper (`backtest.ts` injects year-varying growth/CPI schedules via `_dc_growth_schedules`/`cpi_rate_schedule`); golden JSON snapshots + `generate.ts` regression testing; colocated `__tests__/`; spec docs paired with `workedExamples.test.ts`.
- **Bitcoin-specific:** None. The "pot" abstraction (name + starting_balance + growth_rate + fees + tax_free_portion) is generic enough to host a single BTC pot with a user-supplied growth assumption, but there's no native support for volatile/lumpy assets or a single-asset holding. Greenfield for the new app.

### 1.3 SteadyStack — Bitcoin DCA UI patterns

- **Stack:** Frontend: Next.js 16 + React 19 + Tailwind v4 + Recharts 3 + lucide-react + Geist fonts. Backend: Python 3.12 + FastAPI + Pydantic + SQLAlchemy; pytest/hypothesis/golden-YAML tests. **No frontend tests.**
- **License:** README says "License: TBD"; **no LICENSE file** — all-rights-reserved. Re-implement patterns in fresh code (patterns/idioms aren't copyrightable; literal files are).
- **Styling:** Polished dark Bitcoin-orange theme declared as CSS variables in `globals.css` and surfaced as Tailwind tokens (`bg-card`, `text-accent`, etc.) — directly reusable as a design language.
- **Inputs:** Two clean idioms: (a) preset pill buttons + custom numeric `<input>`; (b) native `<input type="range">` with live `tabular-nums` readout. No form library, no zod on the client; ad-hoc validation.
- **Charts:** Recharts — AreaChart (scenario bands with tapering CAGR corridors + dashed baseline overlay), LineChart (cumulative delta), BarChart (edge vs baseline with ReferenceLine). Data is flat object arrays built via `useMemo` from a pure client-side model (`lib/projection.ts`).
- **Bitcoin conventions:** dual BTC/sats display via `*1e8`; **USD-only** (no GBP — a gap for the UK retiree use case that bitcoin-card fills); client-side projection hardcodes `BTC_START_PRICE=76000`; backend pulls live USD from CoinGecko/Binance. Scenario bands (bear/base/bull tapering CAGRs) are directly portable to decumulation (good/bad price path envelopes).
- **Persistence:** none — no localStorage/IndexedDB. All state ephemeral. A gap to fill in the new app per the local-first requirement.
- **Patterns to carry over:** theme tokens (dark Bitcoin-orange), app shell + tab layout, pill-button selectors, range sliders with `tabular-nums` readout, scenario-band AreaChart, delta LineChart, the pure `computeProjection`-style model module, the "Not financial advice" disclaimer block, docs scaffold.

---

## 2. Recommended App Structure

### Decision: Standalone new app (not a module in SteadyStack, not a shared-library across repos)

Rationale:
- The three repos use three different build systems (Vite vs Next.js vs pnpm lib). A module inside SteadyStack would force Next.js + SSR complexity onto a local-first SPA that doesn't need it. A shared-library across three non-consenting repos with different stacks is more coordination overhead than value.
- A standalone Vite + React SPA is the simplest local-first, privacy-conscious, no-backend option — matches the "no server-side storage of user financial data" rule and the "deterministic and testable" rule.
- The new app's domain (Bitcoin drawdown) is distinct enough from accumulation (SteadyStack) and pension drawdown (RetirementIncomePlannerV3) that merging would dilute all three.
- bitcoin-card's `@bitcoin-card/data` is MIT-licensed and designed as an importable library — it becomes a dependency, not a fork.

### Architecture

- **Build/framework:** Vite 6 + React 18 + TypeScript 5.6 strict + TailwindCSS 3.4 + Recharts 2.15 + Vitest 2.1 (mirrors RetirementIncomePlannerV3 — proven, simple, no SSR, fast).
- **Price data:** Depend on `@bitcoin-card/data` (MIT) for `getPrice(currency)` spot and historical daily price. For the MVP, call the Coin Metrics Community endpoint directly via the same `getJson` + `parseCoinMetricsMvrvHistory` pattern to get the daily `priceUsd` series; add a small upstream PR to bitcoin-card to expose `priceUsd` on the public `BitcoinRiskHistoryPoint` type as a follow-up. Ship a clean `BtcPriceService` adapter interface so the UI never imports `@bitcoin-card/data` directly — this keeps the engine testable with a mock series and decouples the live-data integration from the calculation engine.
- **Styling:** Re-implement SteadyStack's dark Bitcoin-orange theme tokens in fresh `globals.css` + Tailwind config. Pill-button selectors + range sliders with `tabular-nums` readout for inputs. Dual BTC/sats display via `*1e8`. Add GBP support (bitcoin-card provides it).
- **Engine (pure, UI-agnostic, the first thing to build):**
  ```
  src/engine/
    types.ts            # DrawdownInput, ProjectionRow, ProjectionSummary, StrategyDef
    strategies.ts       # registry: fixedFiat, fixedPct, bitcoinArva, bitcoinArvaGuardrails
    pmt.ts             # annuity PMT helper (ported formula, fresh MIT code)
    simulator.ts       # runDrawdown(input, priceSeries, strategyId) -> ProjectionResult
    backtest.ts        # runBacktest(input, historicalPriceSeries, strategyIds[]) -> BacktestResult
    derive/drawdown.ts # pure helpers: runningMax, pctFromAth, maxDrawdown over a price series
    __tests__/         # Vitest, golden JSON fixtures, the 8 required test scenarios
  ```
  Strategy signature (adapted from RetirementIncomePlannerV3's `ComputeFn`, simplified for BTC — no tax, no CPI schedule for v1):
  ```ts
  type StrategyFn = (
    input: DrawdownInput,
    state: StrategyState,
    period: PeriodContext,   // {age, year, btcPrice, startBtcBalance, startFiatValue, remainingYears}
  ) => { withdrawalFiat: number; withdrawalBtc: number; endBtcBalance: number; endFiatValue: number; reason: string; newState: StrategyState }
  ```
- **Strategies (formulas, documented in code comments):**
  1. **Fixed Fiat:** `withdrawalFiat = min(annualTarget, startFiatValue)`; `withdrawalBtc = withdrawalFiat / btcPrice`; `endBtc = startBtc - withdrawalBtc`. Depletes when `startFiatValue < annualTarget`.
  2. **Fixed Percentage:** `withdrawalFiat = startFiatValue * pct`; `withdrawalBtc = withdrawalFiat / btcPrice`; floor at `min(annualTarget, startFiatValue)`. Never withdraws more BTC than available (cap `withdrawalBtc <= startBtc`).
  3. **Bitcoin ARVA:** Each period, `raw = 12 * PMT(startFiatValue, r_monthly, N_months)` where `r_monthly = (1 + r_real)^(1/12) - 1`, `N = (planningAge - age + 1) * 12`. `withdrawalFiat = min(raw, startFiatValue)`; `withdrawalBtc = withdrawalFiat / btcPrice`. `r_real` is a user-supplied planning return assumption (transparent, exposed in UI). No smooth-return assumption — the simulator feeds actual (or historical) BTC prices period-by-period, so the portfolio value used by ARVA each year reflects real price path. Withdraws more when price high, less when price low, by construction.
  4. **Bitcoin ARVA + Guardrails:** Same ARVA core, then clamp YoY change to symmetric caps (user-configurable `maxAnnualIncreasePct` / `maxAnnualDecreasePct`, defaults 10%): `W_t = clamp(rawARVA_t, W_{t-1}*(1-maxDown), W_{t-1}*(1+maxUp))`, anchored to raw ARVA in year 1. Additionally respect floor/ceiling from input: final withdrawal is `max(floorIncome, min(ceilingIncome, clamped))` unless severe depletion risk (startFiatValue < 1 year of floorIncome) in which case allow withdrawal down to `min(floorIncome, startFiatValue)` to avoid negative balance.
- **Simulator (`runDrawdown`):** Annual periods for v1 (monthly later). Steps: (1) fetch period price from `priceSeries[year]` (mock or historical); (2) compute `startFiatValue = startBtc * btcPrice`; (3) dispatch strategy fn -> withdrawal + end balances; (4) record `ProjectionRow`; (5) if `endBtc <= 0`, set `depleted = true`, `depletionAge = age`, break; (6) if `age >= planningAge`, set `survives = true`, break. Pure function — no I/O, no UI. Decimal-safe via a small `btc` unit chosen as sats internally (`Math.round(withdrawalBtc * 1e8)` for sats, then `/1e8` for BTC display) to avoid floating-point rounding on user-facing outputs.
- **Backtest (`runBacktest`):** Takes a historical `priceSeries` (daily Coin Metrics or mock) and a `startYear`, slices the series from `startYear` forward, resamples to annual (close on Jan 1 or yearly average — documented), runs `runDrawdown` for each selected strategy, returns `BacktestResult { perStrategy: ProjectionResult[], comparison: ComparisonTable }`. Handles missing/incomplete data gracefully: if the series ends before `planningAge`, it continues the simulation with the last known price (or a user-configured fallback assumption) and flags `truncated: true` with a warning. This is the required test scenario #6.
- **UI (simple, built after the engine + tests pass):**
  ```
  src/
    App.tsx           # tab layout: Scenario | Strategy | Projection | Charts | Comparison | Explanation
    components/
      ScenarioInputs.tsx     # age, planningAge, btcBalance, btcPrice (auto/manual override), currency, annualTarget, floor, ceiling, frequency, r_real, inflation
      StrategySelector.tsx  # pill buttons for the 4 strategies
      ProjectionSummary.tsx # summary cards: survives, depletionAge, firstYearWithdrawal, avgWithdrawal, totalWithdrawn, finalBtcBalance
      ProjectionCharts.tsx  # Recharts: BTC balance over time, fiat value over time, annual withdrawal, BTC price path
      StrategyComparison.tsx # side-by-side table + delta chart
      ExplanationPanel.tsx   # plain-English strategy explanation + formula disclosure
      Disclaimer.tsx         # "modelling and education only" block
    hooks/
      useDrawdown.ts         # wraps engine.runDrawdown with priceSeries from BtcPriceService
    services/
      btcPriceService.ts     # interface {getCurrentPrice(currency), getHistoricalSeries(from, to)}; mock impl + bitcoin-card impl
    storage/
      localScenario.ts      # localStorage save/load of DrawdownInput (no server, no PII)
  ```
- **Tests (Vitest, the 8 required scenarios + golden fixtures):**
  1. Fixed fiat depletes correctly (deterministic age).
  2. Fixed percentage never withdraws more BTC than available.
  3. ARVA recalculates as remaining value/years change (year-over-year withdrawal changes with price).
  4. Guardrails reduce withdrawals after a major BTC price fall (simulate -50% year, assert withdrawal < prior * (1 + maxUp) and >= floor).
  5. Guardrails permit higher withdrawals after a major BTC price rise (simulate +100% year, assert withdrawal <= ceiling and <= prior * (1 + maxUp)).
  6. Historical backtest handles missing/incomplete data gracefully (series shorter than horizon -> `truncated: true`, no crash).
  7. Depletion age calculated correctly (known fixture).
  8. Final BTC balance never negative (across all strategies, edge inputs).
  Plus golden JSON fixtures per strategy (like RetirementIncomePlannerV3's `golden/`).

### MVP build order (small, reviewable steps)

1. Scaffold: Vite + React + TS strict + Tailwind + Vitest. `src/engine/` skeleton with `types.ts`. (This file.)
2. `pmt.ts` + `derive/drawdown.ts` pure helpers + unit tests.
3. `strategies.ts`: `fixedFiat`, `fixedPct` + tests (scenarios 1, 2, 8).
4. `strategies.ts`: `bitcoinArva` + tests (scenario 3).
5. `strategies.ts`: `bitcoinArvaGuardrails` + tests (scenarios 4, 5).
6. `simulator.ts` `runDrawdown` + tests (scenarios 7, 8). Mock price series fixture.
7. `backtest.ts` `runBacktest` + tests (scenario 6). Mock historical series with a gap.
8. `btcPriceService.ts` interface + mock impl. Wire `useDrawdown` hook to mock.
9. UI: `App.tsx` shell + `ScenarioInputs` + `StrategySelector` + `ProjectionSummary` (manual inputs, mock prices). Verify end-to-end with a known scenario.
10. `ProjectionCharts` (Recharts) + `StrategyComparison` + `ExplanationPanel` + `Disclaimer`.
11. `btcPriceService` bitcoin-card impl: live spot via `getPrice(currency)`; historical via Coin Metrics direct fetch. Manual price override toggle.
12. `storage/localScenario.ts` save/load.
13. Copy polish: labels, validation, disclaimers, decimal display in BTC/sats.

---

## 3. Open Questions for Approval

1. **App structure:** standalone Vite SPA (recommended) vs module in SteadyStack vs shared-library?
2. **Price data source for MVP:** ship with mock + adapter interface first (recommended — keeps engine testable in isolation, matches "separate calculation logic from UI" principle), then wire bitcoin-card live + historical in step 11?
3. **Currency:** GBP + USD for MVP (bitcoin-card supports both)? EUR too, or defer?
4. **Period frequency:** annual for MVP (recommended — simpler, matches "MVP can use annual periods first"), monthly later?
5. **Inflation:** optional for MVP (real vs nominal). Include a simple CPI toggle or defer to v2?
6. **ARVA planning return assumption:** user-supplied `r_real` (recommended — transparent, exposed in UI as "planning return assumption"), no hidden default?
7. **Guardrail caps:** user-configurable `maxAnnualIncreasePct` / `maxAnnualDecreasePct` with 10% defaults (recommended), plus floor/ceiling from input?
8. **Backtest historical resampling:** annual close on Jan 1 (simplest, recommended) vs yearly average? Document the choice either way.
