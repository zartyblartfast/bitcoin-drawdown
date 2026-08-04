# Changelog

All notable user-facing changes are recorded here.

## 1.0.0 — 2026-08-04

### Added

- Bitcoin-only, local-first drawdown planning with named browser-local profiles and complete JSON export/import.
- Steady ARVA and BMRI-timed ARVA as explicit persisted choices, with side-by-side historical trade-off evidence.
- Monitoring and Review lifecycle: factual BTC additions, withdrawals, reconciliations, frozen recommendation snapshots, and audit history.
- Reproducible historical stress, source-migration, browser-lifecycle, and narrow-viewport QA coverage.

### Safety and transparency

- Live price and BMRI responses are validated for provenance, internal consistency, and freshness. Invalid, stale, or unavailable live data disables recommendations loudly rather than silently retaining stale output.
- The planner identifies independent Coin Metrics Community API-derived BMRI-lite separately from Full Checkonchain BMRI.
- Historical evidence, modelled forward illustrations, and modelled tails are labelled separately; modelled tail figures are not Plan headlines.

### Limits

- This is modelling and education software, not financial, investment, tax, legal, or retirement advice.
- It does not access wallet keys, custody funds, or move Bitcoin.
