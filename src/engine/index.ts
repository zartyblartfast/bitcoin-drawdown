// Barrel — import everything from here.
export * from './types.js'
export { computeCycleSignal, regimeFromBmri, regimeFromRiskBand, buildCycleSignalsFromHistory, getSignalForMonth } from './cycleSignal.js'
export { computeMonthlyWithdrawal, computeArvaTarget, arvaMonthlyRate } from './strategy.js'
export { runDrawdown, inferPhase, horizonMonths } from './simulator.js'
export { runBacktest, resampleToMonthEnd, rebasePricePath } from './backtest.js'
export { marketStateAt, selectHistoricalStarts } from './marketState.js'
export { loadReviewLog, saveReviewLog, upsertEntry, deleteEntry, findEntry, emptyLog } from './review.js'
