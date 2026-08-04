# Bitcoin Drawdown Planner

A local-first React app for modelling and monitoring long-term withdrawals from a Bitcoin holding.

For modelling and education only. It is not financial, investment, tax, legal, or retirement advice.

## Withdrawal policies

Every scenario uses one of two persisted withdrawal policies. Both begin with the same coin-denominated **ARVA** calculation — Annually Recalculated Virtual Annuity — recalculated monthly from spendable BTC and time remaining.

- **Steady ARVA** — ARVA without BMRI timing. It applies a neutral 1.0× timing signal, so BMRI does not reduce, pause, or increase the monthly ARVA amount.
- **BMRI-timed ARVA** — ARVA + BMRI timing. It applies the retained Bitcoin Mean Reversion Index signal after calculating the same ARVA amount, allowing bounded reductions, pauses, or increases and carrying timing differences into later recalculations.

Neither policy is presented as universally preferable. The app compares them over the same retained market windows so users can inspect income, withdrawal timing, deferred months, BTC withdrawn, and final BTC trade-offs.

The selected policy is stored on each immutable scenario revision and frozen into each Review recommendation snapshot. Historical v2 plans migrate to the incumbent BMRI-timed ARVA policy.

## What the app provides

- A forward plan with one explicitly modelled stitched path.
- Historically tested first-year income ranges.
- Backtests over retained historical market windows.
- Controlled Steady ARVA versus BMRI-timed ARVA evidence.
- Start-date, secular-price, BMRI-calibration, and income-priority stress views.
- Browser-local named profiles with complete JSON import/export.
- A monitored-plan Review ledger that keeps recommendations, actual withdrawals or additions, and balance reconciliations separate.
- Loud actionable errors when required live Bitcoin data is unavailable; there is no silent cached-data fallback.

Observed history and modelled tails are labelled separately. Historical replays and modelled paths are stress tools, not forecasts or probabilities.

## Documentation

- `docs/ABOUT.md` is the canonical public explanation rendered by the app's **How It Works** view. Edit it rather than maintaining duplicate in-app explainer copy.
- `docs/STRATEGY.md` is the technical ARVA and timing-policy design reference.
- `docs/BMRI_SOURCE_MIGRATION.md` records the independent BMRI-lite cutover evidence and its reproducible validation commands.
- `docs/RELEASE_QA_V1.md` records the completed live, desktop, and narrow-viewport acceptance checks.
- `docs/RELEASE_V1.md` gives the Version 1 build, deployment, backup, endpoint-check, and rollback procedure.
- `CHANGELOG.md` records the user-facing Version 1 changes.
- `docs/discovery.md` is a dated, pre-implementation research record and is not current product documentation.

## Development

Requirements:

- Node.js and npm
- The companion `bitcoin-card` API server for live data

Start the live-data service in one terminal:

```bash
node ~/bitcoin-card/examples/bitcoin-card-dashboard/server.mjs
```

Start the planner in another:

```bash
cd ~/bitcoin-drawdown
npm install
npm run dev
```

The planner defaults to `http://127.0.0.1:8787` for live data. Set `VITE_BITCOIN_CARD_API` to use another service URL.

## Verification

```bash
npm test
npm run typecheck
npm run build
```

The calculation engine is pure TypeScript with Vitest coverage. The UI uses React 18, Vite, Tailwind CSS, and Recharts.

## Privacy

Plan profiles and Review records remain in browser-local storage. There is no account or automatic cloud synchronisation. Exported JSON contains complete plan settings and Review history, so users are responsible for backing it up and handling it appropriately.

The app does not request wallet keys and cannot move Bitcoin.

## License

MIT
