// Barrel — import everything from here.
export * from './types.js'
export {
  CURRENT_PLAN_BUNDLE_VERSION, createPlanBundle, validatePlanBundle,
  type PlanBundle, type PlanMetadata, type MonitoringState, type ScenarioRevision, type ReviewEvent,
  type ReviewEventKind, type RecommendationSnapshot, type BalanceReconciliation,
  type PlanBundleValidation, type PlanBundleIds,
} from './planBundle.js'
export {
  PLAN_BUNDLE_EXPORT_FILENAME,
  CURRENT_PROFILE_LIBRARY_VERSION, validateProfileLibrary,
  loadProfileLibrary, createProfile, loadProfile, saveProfile, setActiveProfile, duplicateProfile, importProfileIntoLibrary, deleteProfile,
  loadPlanBundle, savePlanBundle, clearPlanBundle,
  exportPlanBundleJson, importPlanBundleJson,
  type PlanBundleImportResult, type ProfileLibrary, type ProfileSummary, type ProfileLibraryValidation,
} from './planPersistence.js'
export { openProfileSession } from './profileSession.js'
export {
  deriveMonthStatus, replayLedger, createReconciliation,
  type MonthReviewState, type MonthReviewStatus, type LedgerAction, type LedgerReplay,
  type ReconciliationIds,
} from './reviewLedger.js'
export { computeCycleSignal, regimeFromBmri, regimeFromRiskBand, buildCycleSignalsFromHistory, getSignalForMonth } from './cycleSignal.js'
export { computeMonthlyWithdrawal, computeArvaTarget, arvaMonthlyRate } from './strategy.js'
export { runDrawdown, inferPhase, horizonMonths, type ReviewProjectionContext } from './simulator.js'
export { deriveTimeline, parseYearMonth, monthsBetweenYm, plannedDrawdownHorizon, type Timeline, type PlannedDrawdownHorizon } from './timeline.js'
export { getMonitoringPhase, type MonitoringPhase } from './monitoringPhase.js'
export { runBacktest, resampleToMonthEnd, rebasePricePath, extendWithPowerLaw, buildPreInitiationPath } from './backtest.js'
export { runStartDateStress, type StartDateStressSummary } from './startDateStress.js'
export { runForwardPlan, type ForwardPlanResult } from './forwardPlan.js'
export { marketStateAt, selectHistoricalStarts } from './marketState.js'
export { buildFanSeries, buildFanTooltipRows, buildWindowSeries, type FanPoint, type FanTooltipRow } from './fanChart.js'
export { fitPowerLaw, trendPriceAt, impliedAnnualGrowth, monthlyLogStep } from './powerLaw.js'
export {
  INCOME_SHAPE_PRESETS, presetForDiscount, detectTailCollapse,
  type IncomeShapeId, type IncomeShapePreset, type TailCollapse,
} from './incomeShape.js'
export { loadReviewLog, saveReviewLog, upsertEntry, deleteEntry, findEntry, emptyLog } from './review.js'
export {
  loadConfig, saveConfig, clearConfig, validateConfig,
  exportConfigJson, importConfigJson,
  DEFAULT_PERSISTED_CONFIG, CURRENT_CONFIG_VERSION,
  type PersistedConfig, type ConfigValidation, type ImportResult,
} from './config.js'
