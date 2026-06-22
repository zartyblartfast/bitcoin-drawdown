# Bitcoin Drawdown — MVP

A local-first, privacy-conscious app for modelling flexible withdrawals from a Bitcoin holding during retirement. For modelling and education only — not financial, investment, tax, or retirement advice.

---

## 1. Repo Findings Summary

Three repos were inspected (clones at `C:\hermes\inspect-repos\`):

**bitcoin-card** (MIT, TS pnpm monorepo)
- `@bitcoin-card/data` is a clean pure-TS data layer: `getPrice(currency)` for USD/EUR/GBP spot (Coinbase + Kraken, cross-verified); daily historical BTC price via Coin Metrics Community API (no key) through `parseCoinMetricsMvrvHistory`.
- Patterns reused: zod-validated types, multi-source fan-out with provenance, daily UTC cache, pure parsers, fetch-mock tests. The `priceUsd` field is parsed internally but not yet exposed on the public history type (minor upstream PR needed).

**RetirementIncomePlannerV3** (no LICENSE — formulas re-implemented in fresh MIT code)
- TS + React 18 + Vite + Tailwind + Recharts + Vitest. Pure-function strategy registry with uniform `ComputeFn` signature. ARVA: `12 · PMT(PV, r_monthly, N_months)`. ARVA+Guardrails: symmetric ±10% YoY clamp on prior withdrawal. Clean engine/UI separation, golden-fixture tests.
- No Bitcoin content. Math is not copyrightable; the formulas are re-implemented here and the conceptual lineage is attributed in code comments and the LICENSE.

**SteadyStack** (no LICENSE — UI patterns re-implemented in fresh code)
- Next.js + React + Tailwind + Recharts. Dark Bitcoin-orange theme, pill-button selectors, range sliders with `tabular-nums` readout, dual BTC/sats display, scenario-band AreaChart, "not financial advice" disclaimer. USD-only (no GBP). No persistence.

**Recommendation adopted:** standalone Vite SPA (not a SteadyStack module or shared library), with `@bitcoin-card/data` as a dependency for live/historical price, and fresh MIT-licensed re-implementations of the ARVA formula and the dark Bitcoin-orange theme.

## 2. Implemented MVP Features

### Calculation engine (pure, UI-agnostic, 85 tests)
- **4 strategies:** Fixed Fiat, Fixed Percentage, Bitcoin ARVA, Bitcoin ARVA + Guardrails.
- **Simulator:** `runDrawdown(input, annualPrices, strategyId, startYear)` — annual periods, depletion detection, summary aggregates, sats-precise rounding, price-series padding with `truncated` flag.
- **Backtest:** `runBacktest(input, historicalDaily, startYear, strategyIds)` — resamples daily to annual (first-of-year, carry-forward over gaps), runs all strategies, surfaces warnings.
- **Drawdown helpers:** `runningMax`, `pctFromAth`, `maxDrawdown`, `annualFromDaily` (carry-back before first data, no carry beyond last data).
- **Price series builders:** `buildFlatPriceSeries`, `buildGrowthPriceSeries`, `buildMockDailySeries`.
- **Decimal-safe:** all BTC amounts rounded to sats (`Math.round(x * 1e8) / 1e8`); final balance never negative.

### UI (Vite + React 18 + Tailwind + Recharts)
- **Scenario inputs:** age, planning age, BTC balance, BTC price (live/manual), currency (USD/EUR/GBP), annual target, floor, ceiling, real return %, fixed %, guardrail caps, strategy.
- **Strategy selector:** pill buttons for the 4 strategies with inline description.
- **Summary cards:** survives, depletion age, first-year withdrawal, average annual, total withdrawn, final BTC.
- **Tabs:** Projection (charts + year table), Comparison (all 4 strategies side-by-side), Backtest (historical start year), Explanation (formula disclosure + assumptions list).
- **Charts:** BTC balance over time (Area), fiat portfolio value (Area), annual withdrawal + BTC price (Composed Bar+Line with depletion ReferenceLine).
- **Price service:** `liveBtcPriceService` (Coinbase spot + Coin Metrics historical, direct fetch) and `mockBtcPriceService` (offline). Toggle button (live/mock), manual price override, refresh button.
- **Local storage:** save/load scenario to `localStorage` (no server, no PII).
- **Disclaimer:** "modelling and education only" in header and footer.

### Tests (Vitest, 85 passing)
All 8 required scenarios covered:
1. Fixed fiat depletes correctly (deterministic age).
2. Fixed percentage never withdraws more BTC than available (capped at `startBtc`).
3. ARVA recalculates with portfolio value and remaining years (higher price → higher withdrawal; fewer years → higher withdrawal).
4. Guardrails reduce withdrawals after a price fall (clamped to lower band, >= floor).
5. Guardrails permit higher withdrawals after a price rise (clamped to upper band, <= ceiling).
6. Historical backtest handles missing/incomplete data gracefully (empty, short, gapped, before-data — all warn and don't crash).
7. Depletion age calculated correctly (3 BTC at $10k, $10k/yr → age 67).
8. Final BTC balance never negative (across all strategies, edge inputs: tiny/huge balance, zero balance).

## 3. How to Run the App Locally

```bash
cd C:\hermes\bitcoin-drawdown
npm install
npm run dev
```

Open http://localhost:5173. The app fetches the live BTC spot price from Coinbase on load (toggle to mock/offline with the 🔒 button if the network is unavailable). Edit any input field; the projection and comparison update live. Save your scenario with the Save button; it persists in `localStorage`.

## 4. How to Run Tests

```bash
cd C:\hermes\bitcoin-drawdown
npm test           # vitest run (85 tests, ~1.5s)
npm run test:watch # vitest in watch mode
```

Tests are in `src/engine/__tests__/`:
- `pmt.test.ts` — annuity PMT helper (9 tests)
- `drawdown.test.ts` — runningMax, pctFromAth, maxDrawdown, annualFromDaily (11 tests)
- `strategies.test.ts` — all 4 strategies, scenarios 1-5, 8, edge cases (38 tests)
- `simulator.test.ts` — runDrawdown, scenarios 7-8, summary aggregates, padding (20 tests)
- `backtest.test.ts` — runBacktest, scenario 6, mock series (7 tests)

## 5. Drawdown Formulas

### Fixed Fiat Withdrawal
```
withdrawalFiat = min(annualTarget, startFiat)
withdrawalBtc  = withdrawalFiat / btcPrice   (capped at startBtc, rounded to sats)
endBtc         = max(0, startBtc - withdrawalBtc)
```
No price-responsiveness. Depletes when `startFiat < annualTarget`.

### Fixed Percentage
```
withdrawalFiat = startFiat × (pct / 100)
withdrawalBtc  = min(withdrawalFiat / btcPrice, startBtc)
endBtc         = max(0, startBtc - withdrawalBtc)
```
Never withdraws more BTC than held. Income scales with portfolio value.

### Bitcoin ARVA
Adapted from Waring & Siegel's Annually Recalculated Virtual Annuity; formula pattern from RetirementIncomePlannerV3's `computeArva`.
```
r_real       = realReturnPct / 100                (user-supplied, transparent)
r_monthly    = (1 + r_real)^(1/12) - 1
N_months     = remainingYears × 12               (inclusive of planningAge)
rawWithdrawal = 12 × PMT(startFiat, r_monthly, N_months)
withdrawalFiat = min(rawWithdrawal, startFiat)
withdrawalBtc  = min(withdrawalFiat / btcPrice, startBtc)

PMT(pv, r, n) = (pv × r) / (1 - (1+r)^(-n))      [zero-interest: pv/n]
```
No smooth-return assumption in the withdrawal itself; `r_real` is only the annuity discount rate. The simulator feeds actual/historical BTC prices period-by-period, so `startFiat` each year reflects the real price path. Withdraws more when BTC high, less when BTC low, by construction. Year-to-year income can be volatile — that is the honest educational point.

### Bitcoin ARVA + Guardrails
Clamp pattern adapted from RetirementIncomePlannerV3's `computeArvaGuardrails` (Vanguard Dynamic Spending style).
```
rawARVA = 12 × PMT(startFiat, r_monthly, N_months)          [as in plain ARVA]
year 1:  anchor = rawARVA
year t:  W_t = clamp(rawARVA_t, W_{t-1}×(1-maxDown), W_{t-1}×(1+maxUp))
then:    final = max(floor, min(ceiling, W_t))
override: if startFiat < floor → withdraw min(startFiat, floor), flag depletion
```
`maxUp` / `maxDown` default 10%, user-configurable. Floor/ceiling from the user's inputs.

## 6. Known Limitations

- **Annual periods only.** Monthly frequency is accepted in the type but the simulator runs annual steps. Monthly is a v2 item.
- **No inflation adjustment in projections.** `inflationPct` is accepted but not used in v1 (all values are real/nominal-ambiguous). Inflation-adjusted withdrawals are a v2 item.
- **No taxes or fees.** The engine does not model capital gains tax, income tax, or custody fees. These are jurisdiction-specific and out of scope for a modelling tool.
- **Backtest uses mock historical data.** The `liveBtcPriceService.getHistoricalDailySeries` calls Coin Metrics, but the UI backtest tab currently loads the mock series for reliability. Wiring the live historical fetch into the backtest tab is a one-line change once CORS is confirmed.
- **Single-asset.** The engine models one BTC holding. It does not support a mixed portfolio (BTC + fiat buffer + other assets).
- **No scenario naming / multiple saved scenarios.** One scenario in `localStorage`. Multiple named scenarios is a v2 item.
- **CORS dependency for live price.** Browser fetch to Coinbase/Coin Metrics works in most environments but may be blocked by CORS or network policy; the mock toggle and manual price override are the fallback.
- **Recharts bundle size.** The production bundle is ~587KB (166KB gzip). Recharts is the bulk. Code-splitting or a lighter chart lib would reduce this.
- **ARVA `r_real` is a single constant.** A time-varying or price-responsive planning return (e.g., lower `r_real` when BTC is at ATH) is a research item, not implemented.

## 7. Suggested Next Improvements

1. **Monthly periods.** The simulator already has `annualToMonthlyRate`; add a monthly stepping path and a frequency toggle in the UI.
2. **Inflation adjustment.** Apply CPI to withdrawals and display nominal vs real toggle.
3. **Live historical backtest.** Wire `liveBtcPriceService.getHistoricalDailySeries` into the backtest tab; add a date-range picker; cache the daily series in `localStorage` to avoid refetching.
4. **Upstream bitcoin-card PR.** Expose `priceUsd` on `BitcoinRiskHistoryPoint` so `@bitcoin-card/data` can be imported directly instead of calling Coin Metrics separately.
5. **Scenario corridor charts.** SteadyStack's tapering CAGR corridor (bear/base/bull bands) as an AreaChart overlay — show the envelope of plausible BTC price paths alongside the projection.
6. **Multiple named scenarios.** Save/load/list via `localStorage` with a scenario name field.
7. **Export to CSV/JSON.** Let the user download the projection rows for their own spreadsheet.
8. **Mobile layout polish.** The current grid is responsive but the year table and charts need horizontal scroll handling on narrow screens.
9. **Tax/fee overlay (optional, off by default).** A user-configurable capital-gains rate and annual fee %, applied in the simulator, with clear labelling that it is a simplification.
10. **More strategies.** Vanguard Dynamic Spending, Guyton-Klinger, and a "BTC-native" strategy that sizes withdrawals from the drawdown-from-ATH metric directly.

---

## Project Structure

```
bitcoin-drawdown/
  src/
    engine/                    # pure calculation core (no UI, no I/O)
      types.ts                    # DrawdownInput, ProjectionRow, ProjectionSummary, etc.
      pmt.ts                      # annuity PMT helper
      strategies.ts              # fixedFiat, fixedPct, bitcoinArva, bitcoinArvaGuardrails
      simulator.ts              # runDrawdown, buildFlatPriceSeries, buildGrowthPriceSeries
      backtest.ts                # runBacktest, buildMockDailySeries
      derive/drawdown.ts        # runningMax, pctFromAth, maxDrawdown, annualFromDaily
      index.ts                  # barrel export
      __tests__/                # 85 tests
    components/
      ProjectionCharts.tsx      # Recharts: balance, fiat value, withdrawal + price
    services/
      btcPriceService.ts        # interface + live (Coinbase/Coin Metrics) + mock
    storage/
      localScenario.ts          # localStorage save/load
    App.tsx                     # main UI: inputs, pills, summary, tabs, charts, tables
    main.tsx
    index.css
  package.json
  tsconfig*.json
  vite.config.ts
  vitest.config.ts
  tailwind.config.js
  LICENSE (MIT + attribution)
```
