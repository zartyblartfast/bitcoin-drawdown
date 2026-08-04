# About the Bitcoin Drawdown Planner

The Bitcoin Drawdown Planner helps you explore how a Bitcoin holding could support a long-term stream of withdrawals. Here, drawdown simply means taking regular withdrawals from Bitcoin you already hold. You choose the balance, dates, age you want the plan to run to, amount to keep aside, broad shape of income you want, and one of two withdrawal policies. The app then applies that policy consistently, shows a forward planning scenario, and tests the same settings against historically observed Bitcoin market conditions.

This is a planning tool. It cannot know Bitcoin's future price, and it cannot promise a particular income or final balance. Its value lies elsewhere: it makes the withdrawal rules explicit, applies them consistently, and lets you see how different choices behave under the same model.

The app is intended for modelling and education. It does not provide financial, investment, tax, legal, or retirement advice.

---

# Part One — What the app helps you do

## Plan around your own Bitcoin and timescale

A useful drawdown plan starts with your circumstances rather than a generic withdrawal percentage. The app asks for:

- the month your Bitcoin balance is measured from;
- your age and BTC balance at that point;
- the month you want withdrawals to begin;
- the age you want the plan to run to;
- the percentage of your starting Bitcoin that the model should keep aside;
- your preferred balance between income earlier and income later; and
- an inflation rate for the views that show future dollar amounts in adjusted terms.

Change an input and the plan updates. You can therefore compare choices such as beginning sooner or later, retaining more Bitcoin, or accepting a smaller starting withdrawal in exchange for holding more BTC back for later years.

You also choose between **Steady ARVA** and **BMRI-timed ARVA**. In plain language:

- **Steady ARVA** — ARVA without BMRI timing. It uses the coin-denominated ARVA amount each month with a neutral 1.0× timing signal.
- **BMRI-timed ARVA** — ARVA + BMRI timing. It starts from the same ARVA amount, then shifts withdrawals between weaker and stronger market conditions.

The app applies the selected policy across Plan, Income ranges, Backtest, stress views, and Review rather than choosing a policy for the user.

Several named profiles can be kept in the same browser. This makes it possible to preserve a real plan while using a duplicate for experiments.

## How a scenario is prepared

The monthly loop is straightforward: the app checks the spendable BTC and time left, calculates the ARVA amount, applies the selected timing policy, and shows the result in BTC and at the price basis used by that view. Steady ARVA leaves timing neutral; BMRI-timed ARVA applies the current or modelled BMRI condition.

The calculation has two main layers.

First, the app calculates a baseline withdrawal from the spendable BTC, the time left, and the selected budgeting rate. It recalculates that baseline every month rather than treating the first result as a permanent promise.

Second, the selected withdrawal policy sets monthly timing. Steady ARVA uses a neutral 1.0× timing signal, so BMRI does not alter the monthly baseline. BMRI-timed ARVA uses the Bitcoin Mean Reversion Index: weaker conditions can reduce the baseline and stronger conditions can raise it within fixed limits. Under BMRI-timed ARVA, the difference is tracked inside the model and spread across the time remaining. For example, if a 0.010 BTC baseline is reduced to 0.006 BTC, the 0.004 BTC difference is carried into later recalculations; it is not promised as an automatic payment next month.

The app then presents the selected policy in several ways:

- Your plan shows one modelled forward scenario.
- Income ranges shows how BTC and dollar outcomes vary across the selected historical test windows, including disclosed modelled tails where the plan runs beyond observed data.
- Backtest examines how the strategy responds to different recorded Bitcoin market sequences.
- Review records what the user actually did once a plan is being monitored.

These views answer different questions. A forward projection is an illustration built from assumptions. A historical replay is evidence of how the rules respond to recorded market movements. Neither is a forecast of the path Bitcoin will take.

## The choices involve real trade-offs

A drawdown strategy cannot maximise every objective at once.

Taking more BTC earlier leaves less spendable BTC for later. Withdrawing less early keeps more spendable BTC inside later recalculations. The separate retention target places a fixed amount outside the planned withdrawal schedule altogether. Delaying the start shortens the period over which the spendable balance must provide income, but the future price at that date remains unknown.

Cycle-sensitive withdrawals introduce another trade-off. Reducing a withdrawal in weak conditions preserves more BTC, but the user needs enough flexibility or other liquid resources to cope with the lower income. A plan that includes possible reductions must be judged on that basis; the presence of a pause rule does not make the missing income disappear.

The planner makes these choices visible. It does not decide which trade-off is right for a particular person.

---

# Part Two — How the drawdown strategy works

## The ARVA foundation

ARVA stands for Annually Recalculated Virtual Annuity. The idea comes from traditional retirement-income planning: instead of setting one withdrawal and assuming it will remain affordable, periodically recalculate an amount from the assets still available and the time still to run.

ARVA is "virtual" because it is a calculation applied to the person's own assets. The app does not purchase an annuity, pool assets with other users, or guarantee an income.

The traditional name refers to annual recalculation. This app adapts the same principle to a monthly Bitcoin plan. Every modelled month begins with the BTC that remains and the number of monthly withdrawals left before the planning age.

## The Bitcoin adaptation

The baseline calculation is made in Bitcoin, not dollars. In simplified form:

> monthly ARVA baseline = a payment calculated from spendable BTC, the budgeting rate, and the months remaining

"Spendable BTC" means the current modelled balance minus the fixed BTC amount set aside by the retention choice. The app applies a standard annuity-payment calculation to that coin balance and rounds BTC quantities to satoshi precision.

Bitcoin price does not change this raw coin calculation. Price is used to show what a BTC withdrawal would be worth in dollars at the relevant price for that view. This separation matters: the strategy decides how much BTC to schedule, while the price path determines the modelled dollar value of that BTC.

The selected timing signal is applied after the baseline has been calculated. Under Steady ARVA it remains 1.0×. Under BMRI-timed ARVA it can reduce or increase the recommendation, and the deferred-balance mechanism carries that timing difference into later months.

Recalculation allows the model to respond to what remains. It does not guarantee that a chosen dollar income will continue regardless of Bitcoin's performance.

## The budgeting rate

The budgeting rate controls how strongly the plan favours earlier rather than later BTC withdrawals. Technically, it is an annual discount rate used inside the ARVA payment calculation and converted to an equivalent monthly rate.

It does not state that Bitcoin will grow at that percentage. The engine does not add BTC to the balance because of the budgeting rate, and Bitcoin prices come from a separate scenario path.

A higher budgeting rate generally permits larger BTC withdrawals earlier. That leaves less BTC for later years and creates a greater risk of later income becoming thin if the price path does not compensate. A lower rate holds more BTC back near the start, leaving more of the balance available for later recalculations.

## Income-shape choices

The app provides three plain-language presets:

- More income early sets the budgeting rate to 15%.
- Even sets it to 10%.
- More income later sets it to 5%.

You can also fine-tune the percentage. A value other than the three presets is shown as Custom.

The names describe the intended budgeting tendency, not a guaranteed dollar-income curve. Future prices, the selected timing policy, any deferred amounts, the retention target, and the time remaining all affect the result. In particular, "Even" should be read as a middle-ground setting, not a promise of identical income every month.

A simplified baseline example shows what the rate itself changes. Suppose a plan starts with 1 BTC, keeps 10% aside, and has 27 years, or 324 monthly withdrawals, remaining. Before applying either timing policy:

| Budgeting choice | Rate | First monthly ARVA baseline |
|---|---:|---:|
| More income later | 5% | 0.00500813 BTC |
| Even | 10% | 0.00776935 BTC |
| More income early | 15% | 0.01079130 BTC |

The higher setting schedules more BTC at the start. The following month is calculated again from the balance and time that remain. The figures are illustrative coin amounts, not dollar forecasts. Steady ARVA uses this recalculated amount without BMRI timing; BMRI-timed ARVA can reduce or increase it and carry the timing difference into later recalculations.

## Keeping part of the Bitcoin balance aside

The retention setting reserves a fixed percentage of the starting BTC from modelled withdrawals. With 1 BTC and a 10% setting, the model uses 0.90 BTC as the spendable starting amount and keeps a 0.10 BTC target outside the schedule.

The target is fixed in BTC. It is not a dollar reserve and it is not recalculated as a percentage of the changing balance. BTC added later does not automatically enlarge it.

A larger retention target leaves less BTC available for income. With no retention target, the spendable balance is intended to last roughly to the planning age, although rounding and deferred withdrawals can shift the exact final month.

The retention rule limits what the model will recommend. It cannot prevent a person from making a larger real withdrawal, and it is not a custody guarantee.

---

# Part Three — How Bitcoin market information is used

## Historical Bitcoin testing

The app requests dated Bitcoin price and BMRI history from the live data service and keeps the last available observation in each calendar month. Monthly sampling matches the frequency at which the strategy recalculates. It also means the model does not reproduce movements or transaction timing within a month.

In practical terms, the app finds several past market periods that resemble the latest BMRI dataset conditions and applies today's withdrawal rules to their monthly rises and falls. Behind that selection it compares BMRI level and recent change, three- and twelve-month price returns, and drawdown from the previous all-time high. Starts are kept apart so one episode is not counted repeatedly. If no suitable matches are available, the app uses starts distributed through the available history rather than pretending that close analogues exist.

For each selected start, the recorded sequence of monthly price changes and BMRI conditions is passed through the user's current drawdown rules. The price sequence is reset to the latest price bundled with the BMRI dataset. This preserves the historical percentage moves while putting the dollar figures on a common recent-price basis. That bundled price may differ slightly from the separately fetched spot used by current Review.

The output is a stress test of the rules, not evidence that the same cycle will repeat. It helps answer questions such as: How wide was the income range? Did an early-income setting leave a thin later tail? How much BTC remained? For BMRI-timed ARVA, it also shows whether weak conditions caused reductions or pauses.

Each line in the Backtest trajectory chart stops at that window's last observed month, or earlier if the spendable balance is depleted. If the chosen planning horizon continues beyond the available record, full-plan Backtest summaries and Income ranges can continue with a disclosed modelled tail.

## What “projected forward” means

A future scenario needs more months than history can directly supply. The app constructs those months in two stages.

First, it establishes an explicit long-term price trend using the Bitcoin power-law model. Second, it overlays blocks of historically observed deviations from that trend, together with the corresponding BMRI sequence. This preserves some of the rallies, drawdowns, and cycle timing found in the record rather than drawing a perfectly smooth line.

The resulting path is “historically shaped,” but it is not future historical data. It combines observed patterns with a model assumption. The displayed stitched path is deterministic: the same data, settings, and path identifier reproduce the same result. Income ranges is separate; it summarises percentiles across the selected historical Backtest windows, including any disclosed modelled tails. Those ranges are not probability guarantees or confidence intervals.

## The Bitcoin power law

The power-law model fits a long-term trend to Bitcoin's historical price. The trend assumes that percentage growth slows as Bitcoin matures.

The current app uses the fitted median trend. A smooth comparison follows that trend directly, while the displayed stitched scenario moves around it using the historical deviations described above. When a historical replay runs beyond the observed data, the same median power-law growth rate extends the price path while the last observed BMRI is carried forward.

This is a transparent modelling choice, not a law of nature. Bitcoin can remain above or below the fitted median trend for long periods, its historical relationship can change, and the future need not follow that trend. The power law gives the calculation a consistent long-horizon assumption; it does not validate the resulting price as a forecast.

## BMRI and market-cycle conditions

BMRI stands for Bitcoin Mean Reversion Index. It places current Bitcoin market conditions on a scale derived from price relative to long-run reference levels. The app uses an **independent BMRI-lite** value supplied by the live data service: a transparent Coin Metrics-derived measure, not Full Checkonchain BMRI. The exact source-migration comparison is recorded in `docs/BMRI_SOURCE_MIGRATION.md`.

Under BMRI-timed ARVA, BMRI changes the timing of the ARVA baseline:

- lower readings reduce the monthly amount and can defer it completely;
- middle readings keep the recommendation near the ARVA baseline; and
- higher readings increase it, subject to a fixed ceiling.

The app uses fixed BMRI points with smooth adjustments between them. It also gives the reading a plain-language regime such as value, neutral, warm, or overbought. The model carries the difference between the baseline and adjusted amount into later recalculations.

BMRI is not treated as a certain buy or sell signal. A low reading does not prove that price cannot fall further, and a high reading does not identify a market top. It is one selectable rule for changing withdrawal timing within the plan; Steady ARVA does not use it to change timing.

## Controlled evidence comparisons

### What BMRI-timed ARVA changed compared with Steady ARVA

Backtest runs the same market windows twice: once with BMRI-timed ARVA and once with Steady ARVA's neutral 1.0× multiplier. The ARVA baseline, starting BTC, dates, horizon, retained price rows, and observed-data boundary stay the same. Only the timing rule changes.

The comparison reports difficult-month income, reduced and fully deferred months, cumulative BTC withdrawn, final BTC and amortization status, later deferred-BTC recovery, and variability outside paused months. It can show negligible change, a trade-off, or an adverse outcome. It does not declare a winner or establish that BMRI will improve future outcomes, and it does not choose a policy for the user.

Observed-only measures are kept separate from full-horizon measures. A full-horizon number can include a modelled tail after a historical window ends, so it is not presented as observed historical evidence.

### Historical range and one forward illustration

Your plan leads with a historically tested first-year range from comparable historical starts: p25, median, and p75 monthly outcomes. That range is a stress test of recorded starting conditions, not a forecast of the user's future start.

Alongside it, the app shows one modelled stitched path. It uses a stated long-term trend and replayed historical residual/BMRI blocks. It is useful for seeing one scenario's income shape and final-year figures, but it is not the historical range and should not be read as a forecast.

### Secular price-assumption stress

The planner also compares the same stitched residual and BMRI sequence under three explicit long-term price assumptions: the fitted median trend, half-trend growth, and a flat secular trend. They are sensitivity assumptions, not probabilities. The comparison is designed to show how later dollar income can change when that price assumption changes; it does not assign likelihoods to the three cases.

### BMRI calibration sensitivity

A secondary Backtest check reruns the retained paths with a neutral signal, a milder signal, the current signal, a one-month lag, and BMRI readings shifted by five points in either direction. Named thresholds identify whether difficult-month income or final BTC changes materially. This deterministic sensitivity check does not validate BMRI or establish that its signal will remain useful.

### Income-priority trade-offs

The Plan view compares More income later (5%), Even (10%), and More income early (15%) side by side. These choices alter when BTC is scheduled, not Bitcoin's assumed return. The comparison shows observed-window first-year p25/median/p75 outcomes and difficult-month income alongside the modelled illustration's final-year income, BTC withdrawn, final BTC, reduced/deferred months, and full-horizon tail-collapse incidence. Dollar income on a modelled path need not move in a simple direction.

## Current Bitcoin price and monthly recommendations

During an active monitored drawdown, the app combines four things for the current month:

1. the remaining spendable BTC and time left;
2. the ARVA baseline produced from those values;
3. the selected timing policy, using the current live BMRI adjustment only for BMRI-timed ARVA; and
4. the current live Bitcoin price used for the indicative dollar value.

The result is a monthly recommendation in BTC, accompanied by its value at the current price. It is a recommendation for the user's review, not an instruction and not an automatic transaction. The app has no wallet access, custody, or trading function.

When the user records a fact for the month, the app freezes the recommendation, selected policy, revision, market context, and settings used at the time. What the user actually records is stored separately.

The app has no client-side cached fallback after a required request fails. It validates the returned source identity, timestamps, latest BMRI history point, and declared history length. A stale or inconsistent HTTP-success response produces the same actionable error and withholds the live recommendation.

---

# Part Four — Using the plan over time

## What the app produces

The principal output is a BTC withdrawal recommendation for each modelled month. Dollar values are translations of those coin amounts at the price basis stated in the view. They are not fixed-dollar entitlements.

The app also shows the modelled BTC balance, retained amount, total and average income, ranges across selected historical tests, months with a complete deferral, and whether the spendable balance lasts to the selected planning age. The Backtest view compares named historical windows; Income ranges summarises percentiles across those same windows, including any disclosed modelled tails.

Read the views together. A large average can conceal weak months, a favourable early path can leave a poor later tail, and a final BTC balance may have been achieved by accepting substantial income reductions.

## From exploration to a live monitored plan

A profile begins as an exploratory scenario. Editing it has no real-world effect. When the figures describe a plan the user genuinely wants to follow, the user explicitly starts monitoring.

Monitoring can begin before withdrawals are planned. Before withdrawals begin, Review states that no withdrawal is planned, while allowing BTC additions and balance corrections, labelled reconciliations, to be recorded. Those facts adjust the BTC available when drawdown begins.

Once the planned start month arrives, Review presents the current monthly recommendation. The user remains responsible for deciding whether and how to act.

## Monthly review and adjustment

Review separates three kinds of information:

- a frozen snapshot of what the app recommended, including its market context and the settings used at the time;
- the dated BTC and optional fiat amount the user records as actually withdrawn or added; and
- balance reconciliations that explain a difference between the balance calculated from recorded activity and an observed BTC balance.

Recorded facts change the balance used for later recalculations. They do not replace the older recommendation or rewrite prior activity. Changing the scenario creates a new dated revision, so a recommendation already captured remains linked to the assumptions in force at that time.

The ledger is only as complete as the information entered. The app cannot observe a wallet, exchange, fees, taxes, or transactions automatically.

## Saving, comparing, and transferring plans

Each browser can hold a library of named, complete profiles. A profile contains its scenario revisions, monitoring state, factual events, recommendation snapshots, and reconciliations. Profiles can be switched, duplicated for experimentation, renamed, or deleted.

Plans stay in this browser for this web address or hosted copy of the app. They do not automatically appear in another browser, device, or separately hosted copy. There is no user account or automatic cloud synchronisation. Export downloads a complete profile as JSON; import can add it elsewhere. Reset creates and activates a fresh profile while preserving the previous one. Deleting an inactive profile is destructive.

---

# Part Five — Interpreting the results responsibly

## What the app can do

The app can apply either stated withdrawal policy consistently, recalculate ARVA as the BTC balance and time remaining change, compare the policies on the same basis, replay recorded market sequences, and preserve a transparent monthly record. Given the same inputs, selected policy, source data, and deterministic scenario path, the calculation is reproducible.

It is especially useful for exposing trade-offs that a single withdrawal percentage hides: early versus later income, spending versus retention, smooth income versus cycle-sensitive deferral, and favourable averages versus difficult individual months.

## What the app cannot do

It cannot predict Bitcoin's future price, BMRI, volatility, adoption, liquidity, or market structure. It cannot guarantee that withdrawals will meet living costs, that a retained BTC target will be reached, or that a balance will last.

It does not model every personal or jurisdictional factor. Tax treatment, regulation, pension rules, benefits, inflation experienced by the individual, exchange and network fees, slippage, custody risks, and the timing of transactions can all change the real result.

## How calculation consistency is checked

Confidence in the calculation should not be confused with confidence in Bitcoin's future performance.

The engine uses explicit formulas and fixed rules rather than hidden discretionary decisions. BTC amounts are rounded to satoshi precision. The Backtest trajectory and related notices distinguish observed evidence from modelled tails. Request failure is reported instead of triggering a client-side cached fallback. Automated tests cover the ARVA calculation, monthly simulation, historical selection, power-law paths, BMRI adjustment, profile persistence, Review replay, and import/export behaviour.

These controls support confidence that the software applies its stated method accurately and consistently. They cannot make uncertain assumptions come true.

## Risks and practical considerations

Bitcoin drawdown carries sequence risk: poor returns or large withdrawals early in the period leave fewer coins available for a recovery. Under BMRI-timed ARVA, a BMRI deferral can reduce selling in weak conditions, but may also produce little or no planned income for a month. Steady ARVA does not apply those BMRI reductions or pauses. A higher budgeting rate can improve early income while creating a thin later tail.

A practical plan should consider spending flexibility, other cash reserves, custody and execution arrangements, fees, taxes, and what will happen if circumstances or law change. Users should revisit inputs when their actual balance, plans, or needs change rather than treating an old scenario as permanent.

## Privacy and user control

Profiles and Review records are kept in browser-local storage. The app sends requests for public Bitcoin price and BMRI data, but it does not need a name, email account, wallet address, private key, or exchange login. Nothing in the planner can move Bitcoin.

Local-first storage puts backup responsibility with the user. Clearing browser data, using another browser or hosted copy of the app, or losing the device may remove local profiles unless they were exported. Exported JSON files contain the plan's settings and Review history and should be handled according to the user's own privacy needs.

## Responsible-use statement

Use the planner to explore, compare, document, and monitor a strategy, not as proof that a desired outcome will occur. Decisions involving retirement income, taxation, legal duties, or substantial Bitcoin sales may warrant advice from appropriately qualified professionals who understand the user's circumstances and jurisdiction.

---

# Reference material

## Glossary

- **ARVA:** Annually Recalculated Virtual Annuity; a method that recalculates a withdrawal from assets remaining and time remaining.
- **Steady ARVA:** the selectable policy that applies ARVA with a neutral 1.0× monthly timing signal.
- **BMRI-timed ARVA:** the selectable policy that applies the same ARVA baseline with BMRI-based reductions, pauses, and later timing adjustments.
- **BMRI:** Bitcoin Mean Reversion Index; the market-cycle measure used to adjust withdrawal timing.
- **Budgeting rate:** the discount rate used to shape how much BTC the ARVA baseline schedules earlier or later. It is not a Bitcoin return forecast.
- **Drawdown:** taking withdrawals from an accumulated asset balance.
- **Retention target:** a fixed BTC amount reserved from the modelled withdrawal schedule.
- **Historical replay or backtest:** applying today's strategy settings to a recorded sequence of market changes.
- **Projected path:** a future scenario built from stated model assumptions; not observed data or a forecast.
- **Bitcoin power law:** the fitted long-term price trend used to give forward scenarios a consistent central direction.
- **Nominal dollars:** dollar amounts at the modelled price without an inflation adjustment.
- **Inflation-adjusted dollars:** nominal amounts restated using the user's selected inflation assumption.
- **BTC-denominated withdrawal:** the quantity of Bitcoin recommended for withdrawal before translating it into dollars.

## Methodology notes

- Bitcoin price, BMRI, and history are requested through the app's data service. The client rejects HTTP-success responses when required timestamps, source metadata, or BMRI history consistency checks fail, or when spot/BMRI data exceed their separate freshness limits.
- Dated observations returned by the service are reduced to the final available observation in each calendar month.
- The ARVA baseline uses spendable BTC, an equivalent monthly budgeting rate, and whole months remaining. BTC is rounded to satoshi precision.
- The selected policy is applied after the ARVA baseline: Steady ARVA uses 1.0×; BMRI-timed ARVA uses the bounded BMRI multiplier.
- Historical price changes are rebased to the latest price bundled with the BMRI dataset. The Backtest trajectory chart stops at each window's observed boundary; full-horizon summaries and Income ranges can include disclosed model extensions.
- Forward planning uses the median fitted power-law trend. The stitched path overlays blocks of historical price deviations with their associated BMRI values.
- Inflation changes displayed dollar values; it does not alter the BTC withdrawal calculation.
- Complete plan exports carry a schema version so unsupported newer files can be rejected rather than misread.

## Disclaimer

The Bitcoin Drawdown Planner is for modelling, education, and personal record-keeping only. It is not financial, investment, legal, tax, or retirement advice; it is not an annuity, price-projection service, custodian, broker, or trading system. Bitcoin is volatile and losses, reduced income, or depletion can occur. Model outputs and historical tests do not guarantee future results. Users remain responsible for transactions, records, security, professional advice, and compliance with the rules of their jurisdiction.
