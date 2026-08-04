# V1 Release QA Checklist

Date: 2026-08-04

## Scope and environment

- Planner working-tree candidate: `d6ef788` plus the staged narrow-viewport QA improvement.
- Companion API source: `55a9557` (`bitcoin-card`).
- Live local services tested: planner `http://127.0.0.1:5173`; API `http://127.0.0.1:8787`.
- Live data observed during acceptance: BMRI data date `2026-08-03`; spot response carried a current response timestamp.
- Browser profile data is local to the browser. Exported profile JSON remains the backup/transfer route.

## Contract and safety checks

| Check | Result | Evidence |
|---|---|---|
| Live summary supplies provenance/quality | Pass | Fresh `generatedAt`; positive USD spot; `sourceQuality: cross-source-spot`. |
| Live BMRI history supplies complete provenance | Pass | Fresh `generatedAt`, `dataDate`, `historyStartDate`, and declared history length. |
| Planner accepts fresh real API data | Pass | Vite app loaded price, BMRI state, and separate BMRI/spot “Data as of” labels. |
| Old/malformed success payload is rejected safely | Pass | Playwright failure/retry scenario verifies derived plan output clears and both dependencies refetch. |
| Modelled forward values are not presented as historical evidence | Pass | Historical starting range is the sole large Plan outcome; forward chart carries a visible modelled/projected-price boundary. |
| Independent BMRI-lite is not described as Full Checkonchain BMRI | Pass | Visible footer and methodology label it as Coin Metrics Community API-derived BMRI-lite. |
| Active profile is not treated as a live plan | Pass | Narrow Review surface calls it exploratory and offers explicit Start monitoring. |

## Browser checks

### Desktop

- Fresh live data successfully rendered with no browser console errors.
- Primary tab navigator, Plan tools, scenario controls, Plan, ranges, backtest, review, and methodology routes loaded.
- No P0/P1 desktop clipping was observed after removal of the modelled final-year income/tail-growth headline.

### Narrow viewport — 390 x 844

- Real Chromium screenshots were captured for every top-level tab, expanded How It Works, expanded scenario, and Plan tools.
- Page width remained `390px` for every tab: no page-level horizontal overflow.
- Tab navigator is horizontally scrollable (`715px` content in a `306px` viewport) rather than clipped.
- Wide comparison/table surfaces expose their own `overflow-x: auto` scrolling containers.
- Scenario opens with focus moved to `#scenario-heading`; its panel remains within the viewport width.
- How It Works starts collapsed and opens successfully.
- Plan chart year labels originally overlapped at 390px. The candidate uses fewer, angled year labels; the follow-up screenshot confirms they are readable.
- Review shows the exploratory lifecycle and monitoring action without offering an unsafe withdrawal recommendation.

Generated screenshots and structured measurements are intentionally ignored under `.qa/viewport/`; regenerate with `npm run qa:viewport` while the local services are running.

## Automated verification

| Command | Result |
|---|---|
| `npm test` | Pass — 43 files, 294 tests. |
| `npm run test:e2e` | Pass — 4 browser lifecycle scenarios. |
| `npm run qa:viewport` | Pass — no console/page errors; all captured pages fit a 390px viewport. |
| `npm run build` | Pass — Vite reports the pre-existing/non-blocking 730.79 kB uncompressed (209.82 kB gzip) main chunk warning. |

## Known limitations

- The forward chart remains a planning illustration, not a forecast; its price-valued dollar axis can be visually large because it uses projected path prices. The visible modelled-forward label is required and present.
- The app is local-first: browser storage is not synchronised. Users should export profiles before changing browser/device or clearing browser data.
- The single main JavaScript bundle remains above Vite’s default 500 kB warning threshold. It is not a V1 blocker for this VPS tool but should be considered for V1.1 code-splitting.

## Task 5 result

Pass. No unresolved P0/P1 issue remains in the completed live, desktop, narrow-viewport, lifecycle, and safety-disclosure checks. Versioning, release notes, rollback instructions, final clean release build, and any public tag/deployment remain Task 6 gates.
