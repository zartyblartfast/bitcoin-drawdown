# Bitcoin Drawdown — Simplified Projection and Strategy Plan

Status: Proposed design for the next model revision

For modelling and education only. Not financial, investment, tax, or retirement advice.

## 1. Purpose

The Bitcoin Drawdown app should work like the conventional Retirement Income Planner:

- the user supplies a retirement/drawdown plan;
- historical Bitcoin price periods are used as forward scenario paths;
- the app shows a fan chart and month-by-month projection table;
- a Bitcoin-specific withdrawal strategy reacts to falling, recovering, neutral, and rising market conditions;
- a live review process later records recommendations and actual withdrawals.

The app should not require users to understand annuity mathematics, discount rates, PMT formulas, or the distinction between "spent" and "unspent" BTC.

## 2. Core design decision

Remove `planningDiscountPct` from the user-facing model and from the primary strategy.

The existing ARVA/PMT implementation uses `planningDiscountPct` as an assumed return on the portion of the BTC balance not yet withdrawn. Although mathematically valid, it is difficult to explain and is easily confused with an assumption about future Bitcoin price growth.

There are already enough uncertainties in the model. Future Bitcoin price behaviour should be represented by historical scenario paths, not by a second, hidden-looking growth assumption.

The simplified model has two clearly separated layers:

```text
Historical price scenario = what Bitcoin might do

Drawdown strategy = how the app reacts to that price/cycle behaviour
```

## 3. User inputs

### Required inputs

| Input | Meaning |
|---|---|
| Drawdown start month | The month recommendations begin. |
| Current age | Age at the start of drawdown. |
| Planning age | The age through which the plan is intended to run. |
| Initial BTC balance | BTC available at the start of drawdown. |

### Optional input

| Input | Meaning |
|---|---|
| BTC reserve | BTC intended to remain at the end of the plan. This may be entered as BTC or a percentage, but the UI should use one clear representation. |

The first version should avoid exposing additional technical controls. Strategy parameters such as BMRI thresholds and pause multipliers remain implementation configuration until the strategy has been tested adequately.

## 4. Baseline drawdown rule

The baseline should be transparent and require no return assumption:

```text
Spendable BTC = Initial BTC balance − BTC reserve

Number of drawdown months = months between start month and planning age

Normal monthly BTC drawdown = Spendable BTC ÷ number of drawdown months
```

This is a simple BTC budget. It answers the understandable question:

> “If I spread the BTC I intend to use across the plan, how much would the normal monthly withdrawal be?”

At a constant Bitcoin price, it produces a broadly level income path in today's dollars. If Bitcoin falls or rises, the dollar value changes because the asset price changes—not because a hidden return assumption changes the withdrawal budget.

## 5. Bitcoin-specific strategy overlay

The strategy changes timing, not the total planned BTC budget.

### Market conditions

The internal market-state logic may use:

- BMRI level;
- BMRI direction;
- recent BTC price returns;
- drawdown from the historical high;
- price position relative to long-term averages;
- time spent in a weak or strong regime.

These features are for internal decisions and analogue selection. They do not need to be displayed to the user.

### Recommendation behaviour

At each monthly review:

| Condition | Recommendation |
|---|---|
| Falling/weak Bitcoin market | Reduce or pause BTC withdrawal. |
| Deep drawdown | Pause or use a defined minimum withdrawal. |
| Recovery/neutral market | Move toward the normal monthly BTC budget. |
| Strong market | Optionally withdraw somewhat more, within a hard cap. |

The exact multipliers should remain conservative and testable. The app must not allow a strong-market rule to spend the entire reserve early.

### Deferred BTC

If the recommendation is below the normal BTC budget, the difference is deferred rather than lost:

```text
Deferred BTC = Normal BTC budget − Actual/recommended BTC withdrawal
```

Deferred BTC is re-spread across later months, subject to:

- the remaining months;
- the BTC reserve;
- a maximum monthly withdrawal;
- the current market condition.

This creates the core Bitcoin drawdown behaviour without requiring the user to understand "unspent" BTC:

> “The app reduces withdrawals during weak markets and plans to make up some of the difference later when conditions improve.”

## 6. Historical scenario generation

Historical data has two distinct uses and they must not be conflated.

### 6.1 Current-state-conditioned projections

For forward projections from today, the app should:

1. derive the current internal market state;
2. find historical months with reasonably similar states;
3. select separated historical analogues;
4. copy each historical price path from its start point onward;
5. rebase the start point to the current BTC price;
6. replay the drawdown strategy over each path.

The analogue features remain internal. The user sees the resulting range of outcomes, not a technical similarity score.

### 6.2 Strategy behaviour backtests

For testing whether the strategy is sensible, the app should use the complete historical timeline or rolling historical windows, including:

- prolonged declines;
- bear-market bottoms;
- recoveries;
- bull markets;
- bull-to-bear reversals;
- sideways periods.

This second backtest should not select only periods similar to today's state. Its purpose is to test strategy behaviour across market transitions.

## 7. Price rebasing and dollar presentation

Historical USD prices must not be used at their original historical levels when comparing today's BTC holding.

For each analogue:

```text
Rebased price[t] = Current BTC price × Historical price[t] ÷ Historical start price
```

This preserves the historical percentage movement while beginning the scenario at today's price level.

Two dollar views are required:

### Scenario-price income

The detailed scenario view may show:

```text
Recommended BTC × scenario BTC price
```

This represents nominal income if the historical price path occurred.

### Current-price-equivalent comparison

The summary table and fan-chart comparison should primarily show:

```text
Recommended BTC × current BTC price
```

This keeps analogue comparisons understandable and prevents a historical bull run from making one row appear better solely because its future nominal BTC price became very large.

The UI should label these explicitly, for example:

- `Income at scenario price`;
- `Income at today's BTC price`.

## 8. Handling limited historical data

The available history is currently shorter than a typical retirement horizon. The app must not silently treat a carried-forward final historical price as a genuine 20- or 30-year forecast.

Preferred behaviour:

- show genuine historical-path results only for the period covered by the analogue;
- show the available-history horizon clearly;
- use a separate, clearly labelled extension method for the period beyond available history;
- do not include unsupported carried-forward months in headline historical averages without an explicit label.

Possible later extension methods:

- conditional historical bootstrapping;
- stitched historical cycles;
- scenario bands with transparent long-term assumptions;
- user-selected planning horizons limited to available history for pure historical comparisons.

For the next revision, the app should at minimum warn clearly and distinguish genuine historical months from any extension months.

## 9. Projection view

The main projection view should resemble the conventional Retirement Income Planner.

### Fan chart

Show an area band across forward months using the selected historical analogues, for example:

- lower historical scenario percentile;
- middle/median scenario;
- upper historical scenario percentile.

The primary chart should show income at today's BTC price for comparability. A secondary toggle or detail view may show income at each scenario's actual rebased price.

The chart should make clear that the band represents historical analogues, not probability or a forecast guarantee.

### Month-by-month table

The table should contain at least:

| Column | Meaning |
|---|---|
| Month | Forward calendar month. |
| Scenario/percentile | Which historical scenario or band is shown. |
| BTC price | Scenario BTC price, where relevant. |
| Market condition | Human-readable strategy state, such as falling, recovery, neutral, or strong. |
| Normal BTC budget | The unmodulated monthly BTC amount. |
| Recommended BTC withdrawal | The strategy-adjusted amount. |
| Income at today's BTC price | Comparable current-price-equivalent income. |
| Income at scenario price | Nominal scenario-price income. |
| BTC remaining | Balance after the recommendation. |
| Reason | Brief explanation, such as “reduced during falling market”. |

The table should not lead with “survival rate”. More useful headline measures are:

- income range;
- minimum income;
- BTC remaining/reserve delivered;
- number and longest run of pauses;
- average and minimum BTC withdrawal;
- number of months with reduced withdrawals.

## 10. Live review mode

When live, the app should establish a review cadence, such as monthly or quarterly.

Each review should show:

- the current market condition;
- normal BTC budget;
- recommended BTC withdrawal;
- current-price income equivalent;
- reason for reduction or pause;
- previous recommendation;
- actual BTC withdrawn in the previous period;
- actual income received;
- updated BTC balance.

Actual withdrawals should feed back into subsequent recommendations. The app should clearly distinguish:

- model recommendation;
- user's recorded actual withdrawal;
- current estimated balance.

## 11. Strategy backtest metrics

The transition-oriented backtest should test the strategy across the full historical record and report:

- BTC withdrawn by market condition;
- number of paused/reduced months;
- longest pause;
- time taken to return to the normal BTC budget after a drawdown;
- BTC reserve/ending balance;
- income volatility in BTC terms;
- current-price-equivalent income volatility;
- behaviour during bear-to-recovery transitions;
- behaviour during bull-to-bear transitions;
- whether the strategy overreacts to short-term price changes.

The backtest should compare at least:

1. straight-line BTC budget with no cycle adjustment;
2. Bitcoin cycle-aware strategy;
3. optionally, a simple fixed-percentage BTC strategy.

The comparison should focus on behaviour and trade-offs, not a single “best strategy” score.

## 12. Migration from the current model

### Remove from the user model

- `planningDiscountPct` input;
- ARVA/PMT explanation in the primary UI;
- terminology involving assumed returns on unspent BTC.

### Replace in the engine

- ARVA target calculation with a transparent normal BTC budget;
- deferred-pool logic retained, but expressed as deferred BTC budget;
- BMRI/cycle multiplier retained as a timing overlay;
- historical analogue selection retained and expanded with internal state features;
- price rebasing retained;
- current-price-equivalent comparison metrics retained.

### Retain

- monthly discrete simulation;
- month-end price/BMRI observations;
- BTC satoshi rounding;
- review log and actual-withdrawal recording;
- historical analogue projection mode;
- separate full-history strategy backtest mode;
- live Bitcoin price and BMRI integration;
- explicit cached/offline data labelling.

## 13. Recommended implementation order

1. Add a pure `computeNormalBtcBudget` function.
2. Add tests for budget calculation, reserve handling, and month counts.
3. Replace the ARVA target in the primary strategy with the normal BTC budget.
4. Rework the deferred pool terminology and tests around deferred BTC.
5. Keep cycle modulation and add transition-focused tests.
6. Make the UI inputs match the simplified model.
7. Add projection data structures for fan-chart bands.
8. Add the month-by-month projection table.
9. Separate scenario-price and current-price-equivalent income metrics.
10. Add the full historical transition backtest.
11. Update `docs/STRATEGY.md` to make this document the implemented design baseline.
12. Add live review workflow support and actual withdrawal feedback.

## 14. Success criteria

The simplified model is successful when a user can understand the following without knowing finance terminology:

> “I enter how much BTC I have, when I start, and how long it should last. The app shows what income could have looked like under comparable historical Bitcoin paths. It normally spreads my BTC across the plan, but recommends taking less or pausing when Bitcoin is weak, then catches up later when conditions improve.”

That is the core promise of the Bitcoin Drawdown app.
