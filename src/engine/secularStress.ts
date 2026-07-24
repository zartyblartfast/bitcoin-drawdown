import { runForwardPlan, type ForwardPlanResult } from './forwardPlan.js'
import type { ReviewProjectionContext } from './simulator.js'
import type { CycleConfig, DrawdownInput } from './types.js'
import type { MeanReversionIndex } from '../services/bitcoin-card/types.js'
import type { WithdrawalPolicy } from './planBundle.js'

export type SecularStressId = 'median_trend' | 'half_trend_growth' | 'flat_secular_trend'
export interface SecularStressCase { id: SecularStressId; label: string; growthScale: number; plan: ForwardPlanResult }
export interface SecularStressResult { cases: { medianTrend: SecularStressCase; halfTrendGrowth: SecularStressCase; flatSecularTrend: SecularStressCase } }

export function runSecularStress(
  input: DrawdownInput,
  bmriData: MeanReversionIndex,
  seed = 42,
  config?: CycleConfig,
  blockMonths?: number,
  reviewContext?: ReviewProjectionContext,
  policy: WithdrawalPolicy = 'bmri_timed_arva',
): SecularStressResult {
  const make = (id: SecularStressId, label: string, growthScale: number): SecularStressCase => ({
    id, label, growthScale,
    plan: runForwardPlan(input, bmriData, seed, config, blockMonths, reviewContext, { trendGrowthScale: growthScale, policy }),
  })
  return { cases: {
    medianTrend: make('median_trend', 'Median fitted trend (1.0× monthly log growth)', 1),
    halfTrendGrowth: make('half_trend_growth', 'Half fitted trend growth (0.5× monthly log growth)', 0.5),
    flatSecularTrend: make('flat_secular_trend', 'Flat secular trend (0.0× monthly log growth)', 0),
  } }
}
