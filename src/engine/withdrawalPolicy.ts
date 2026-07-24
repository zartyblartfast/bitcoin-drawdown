import type { WithdrawalPolicy } from './planBundle.js'
import type { CycleSignal } from './types.js'

/** Apply the selected withdrawal-timing policy without changing the retained market signal. */
export function signalForPolicy(policy: WithdrawalPolicy, signal: CycleSignal): CycleSignal {
  if (policy === 'steady_arva') {
    return {
      ...signal,
      regime: 'neutral',
      multiplier: 1,
      source: `Steady ARVA neutral policy (${signal.source})`,
    }
  }
  return { ...signal }
}
