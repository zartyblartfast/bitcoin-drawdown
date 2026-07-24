/**
 * Design tokens for anything Tailwind classes can't reach: recharts SVG props
 * (stroke, fill, tick styles) and inline-style tooltip panels. Every chart
 * colour and every raw hex used in SVG must come from here — components never
 * hardcode hex values.
 *
 * Naming mirrors the Tailwind theme so the two stay in sync by inspection:
 * surface.*  ↔  bg-card / bg-card-soft / bg-app
 * border.*   ↔  border-border / border-border-strong
 * text.*     ↔  text-slate-100 / text-muted / text-faint
 */

export const surface = {
  /** Tooltip / popover panel background (raised above cards). */
  overlay: '#1e293b',
} as const

export const chartBorder = {
  default: '#334155', // chart grids, tooltip outlines
  axis: '#64748b',    // axis lines — deliberately visible on the dark canvas
} as const

export const chartText = {
  tick: '#e2e8f0',
} as const

/** Shared recharts presentational props for X/Y axes. */
export const AXIS_TICK = { fontSize: 13, fontWeight: 600, fill: chartText.tick } as const
export const AXIS_STROKE = chartBorder.axis
export const GRID_PROPS = {
  stroke: chartBorder.default,
  strokeDasharray: '3 3',
  opacity: 0.4,
} as const

/** Tooltip panel chrome (recharts contentStyle). */
export const TOOLTIP_STYLE = {
  background: surface.overlay,
  border: `1px solid ${chartBorder.default}`,
  fontSize: 12,
} as const

/**
 * Chart series palette.
 *
 * income/balance: the two metric hues of the plan chart — income is amber
 * (matches the app's accent family), balance is blue. Solid vs dashed SAME-HUE
 * pairs then distinguish scenario variant (cycles replayed vs trend-only).
 */
export const SERIES = {
  income: '#fbbf24',
  balance: '#38bdf8',
} as const

/**
 * Percentile fan colour identity — shared by chart lines, tooltip rows, and
 * the HTML legend so a label in the popup matches the line on the chart.
 * p90/p10 outer (best/worst), p75/p25 inner, p50 central estimate, mean avg.
 */
export const FAN_COLORS = {
  p90: '#4ade80',  // green — good-case upper bound
  p75: '#38bdf8',  // blue — inner upper
  p50: '#fbbf24',  // amber — median (app accent)
  mean: '#f8fafc', // white — mean
  p25: '#818cf8',  // indigo — inner lower
  p10: '#f472b6',  // pink — bad-case lower bound
} as const

/** Distinct line colours for per-window trajectories (cycles if >8 windows). */
export const WINDOW_COLORS = [
  '#fbbf24', '#38bdf8', '#a3e635', '#f472b6',
  '#c084fc', '#fb923c', '#2dd4bf', '#f8fafc',
] as const
