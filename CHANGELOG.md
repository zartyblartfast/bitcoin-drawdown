# Changelog

All notable user-facing changes are recorded here.

## 1.0.0 — 2026-08-04

### Added

- Browser-local plan library with a simplified **Your plans** surface: select a saved plan directly, create a new plan, and keep duplicate/rename as secondary actions.
- Non-destructive backup restore: restoring a JSON backup retains the current plan, creates a separate copy, and opens that restored copy immediately.
- Complete JSON export/import for profile recovery or moving a plan across devices, including review history and audit entries.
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
