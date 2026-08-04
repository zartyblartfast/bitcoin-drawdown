# Independent BMRI-lite Source Migration Evidence

> Captured 2026-08-04. This document records a source-migration validation, not an investment recommendation and not proof that either indicator predicts Bitcoin prices.

## Decision

The planner will retain the independent Coin Metrics-derived BMRI-lite source introduced in `30f147c` for Version 1, with no BMRI multiplier-map recalibration from this comparison.

The two series are not declared interchangeable: the controlled policy run is classified as `trade_off` because values are continuously interpolated and no monthly multiplier is bit-for-bit identical. The observed effect in the retained 120-month run was small, and the app must continue to name the source as **independent BMRI-lite**, not Full Checkonchain BMRI.

Re-run this evidence process before changing the independent methodology, changing the timing curve, or making a further source cutover.

## What was compared

| Role | Series | Provenance at capture |
|---|---|---|
| Candidate / current planner source | Independent BMRI-lite | Coin Metrics Community API-derived, transparent 200-day MA, 1,400-day MA, and realized-price percentile components. Data through 2026-08-03; 5,861 daily rows from 2010-07-18. |
| Incumbent planner source | Checkonchain-chart lite index | Public Checkonchain chart scrape. This is the **lite** index that the planner consumed before `30f147c`, not Checkonchain Full BMRI. Data through 2026-08-04; 4,464 daily rows from 2014-05-16. |

The current source’s known limitation remains: it is not the exact Checkonchain Full BMRI and does not include unavailable/proprietary anchors.

## Reproducible capture and report

Run from `/root/bitcoin-drawdown` after the companion data package has been built:

```bash
node scripts/capture-bmri-source-pair.mjs
npx vite-node scripts/generate-bmri-source-impact.mjs .hermes/evidence/independent-bmri-lite-live-pair.json
```

Optional environment override for a non-standard companion build:

```bash
BITCOIN_CARD_DATA_MODULE=/absolute/path/to/packages/data/dist/index.js node scripts/capture-bmri-source-pair.mjs
```

The scripts deliberately write raw capture and generated evidence under ignored `.hermes/evidence/` paths, rather than committing a stale market-data snapshot. The generator prints the complete report and writes:

```text
.hermes/evidence/independent-bmri-lite-source-impact.json
```

The report fixes the price path to the independent Coin Metrics price series. It changes only the lite-index sequence, so any resulting policy difference is attributable to the source signal rather than a different historical price level.

## Alignment method

1. Intersect candidate and incumbent data on exact shared daily dates.
2. For each calendar month, use the final **shared** daily observation.
3. Count rather than pad excluded observations.
4. Exclude the capture calendar month, even if it has an observation, because it is still in progress.
5. Select the most recent 120 complete aligned months.
6. Run the same 1 BTC, age 65→75, 10% retention, 5% planning-discount scenario and the same policy mapping for both series.

No modelled tail is included in this controlled result.

## Source-level results (2026-08-04 capture)

- Exact shared daily observations: **4,463**.
- Excluded independent days: **1,398** (the independent source begins earlier).
- Excluded incumbent days: **1** (the incumbent chart had one later unmatched day).
- Mean / median / p95 / maximum absolute index difference: **0.324 / 0.267 / 0.796 / 16.332** points.
- Correlation: **0.999870**.
- Difference on the latest exact shared date: **+0.053** points (independent minus incumbent).
- Agreement at every timing-relevant threshold—regime boundaries and default multiplier-map knots `0, 5, 15, 30, 35, 50, 55, 70, 75, 85, 90, 95`: **53,391 / 53,556 = 99.692%**.

The large maximum difference is retained rather than hidden; aggregate correlation/average error is not sufficient evidence by itself when thresholds drive behaviour.

## Controlled policy-impact results

| Metric | Incumbent chart lite | Independent lite | Difference |
|---|---:|---:|---:|
| Aligned observed months | 120 | 120 | 0 |
| Window | 2016-08 through 2026-07 | Same | August 2026 excluded as in progress |
| Monthly regime agreement | 96.667% | — | — |
| Monthly exact multiplier agreement | 0% | — | Continuous values differ even when close |
| Reduced/deferred months | 61 | 61 | 0 |
| Fully deferred months | 0 | 0 | 0 |
| Lowest rolling 12-month income | $19.85 | $19.55 | -$0.29 |
| Difficult-month income | $2.22 | $2.12 | -$0.10 |
| Cumulative BTC withdrawn | 0.89734903 BTC | 0.89771012 BTC | +0.00036109 BTC |
| Final BTC | 0.10265097 BTC | 0.10228988 BTC | -0.00036109 BTC |
| Named result | `trade_off` | `trade_off` | See below |

`trade_off` is intentionally conservative: `identity_or_negligible` requires exact equality in selected end metrics, while `material_change` requires both a greater-than-5% rolling-income-floor change and a final-BTC change greater than 0.0001 BTC. This run did not meet the material-change rule. The conjunctive rule is deliberately narrow: it avoids labelling harmless numerical drift as a material source change, but a large adverse movement in either metric remains a `trade_off` that requires explicit human review before a cutover is accepted.

## Interpretation and release consequence

- The policy result has **no extra reduced or fully deferred months** under the new source in this observed window.
- The current source is sufficiently close to the incumbent lite source in this capture to avoid a curve recalibration for V1.
- It is still a different derived indicator. The app must not present this evidence as a proof of future performance or as evidence that BMRI timing is beneficial.
- Public/app methodology must continue to say that independent BMRI-lite is not Full Checkonchain BMRI and that policy outcomes can differ when the source changes.
- This comparison does not replace the ordinary policy comparison against Steady ARVA; it only assesses the source migration for BMRI-timed ARVA.
