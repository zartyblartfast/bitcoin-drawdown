import type { ReactNode } from 'react'
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts'
import { buildFanSeries, buildFanTooltipRows } from '../engine'
import { FAN_COLORS, AXIS_TICK, AXIS_STROKE, GRID_PROPS, TOOLTIP_STYLE, chartText } from '../tokens'

/**
 * Percentile fan chart (p10–p90 outer band, p25–p75 inner band, median/mean
 * lines). Recharts traps handled here: bands are stacked areas whose spans and
 * invisible bases would corrupt the default tooltip, log scale is a
 * pre-transform the tooltip must un-do, and the payload arrives value-sorted —
 * so the tooltip is a custom component reading the ORIGINAL datum
 * (payload[0].payload), and every percentile edge is a visible coloured Line
 * that shares one colour map with the tooltip rows and the HTML legend.
 */

interface FanChartProps {
  title: string
  subtitle: string
  data: ReturnType<typeof buildFanSeries>
  format: (v: number) => string
  unit: string
  initiationDate: string
  /** Optional (i) popover rendered next to the title — long explanations live
   *  there instead of in a permanent subtitle paragraph. */
  info?: ReactNode
  /** Log-scale rendering for nominal series spanning orders of magnitude.
   *  Implemented by pre-transforming values to log10 (recharts can't stack
   *  bands on a log axis); tick labels are mapped back to $. */
  logScale?: boolean
}

export function chartTickInterval(monthCount: number): number {
  return monthCount > 120 ? 47 : 23
}

export function fanYAxisWidthForLabels(labels: string[]): number {
  return Math.max(84, Math.min(140, Math.max(0, ...labels.map(label => label.length * 8 + 12))))
}

export function FanChart({ title, subtitle, data, format, unit, initiationDate, info, logScale }: FanChartProps) {
  // Label every ~2 years with the calendar year derived from initiation.
  const [initY, initM] = initiationDate.split('-').map(Number)
  const tickYear = (month: number) => {
    const total = (initY ?? 0) * 12 + (initM ?? 1) - 1 + month
    return String(Math.floor(total / 12))
  }
  const log10 = (v: number) => Math.log10(Math.max(v, 1e-6))
  const chartData = logScale
    ? data.map(p => ({ ...p, p10: log10(p.p10), p25: log10(p.p25), p50: log10(p.p50), p75: log10(p.p75), p90: log10(p.p90), mean: log10(p.mean) }))
    : data
  const yFormat = logScale
    ? (v: number) => format(Math.pow(10, v))
    : format
  const yAxisWidth = fanYAxisWidthForLabels(chartData.flatMap(point =>
    [point.p10, point.p25, point.p50, point.p75, point.p90, point.mean].map(yFormat),
  ))
  return (
    <div>
      {title && (
        <h3 className="text-h2 text-slate-200 inline-flex items-center gap-1.5">
          {title}{info}
        </h3>
      )}
      {subtitle && <p className="text-small text-muted mb-2">{subtitle}</p>}
      <div className="h-64 w-full">
        <ResponsiveContainer>
          <ComposedChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 12 }}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis dataKey="month" tickFormatter={tickYear} tick={AXIS_TICK}
              interval={chartTickInterval(chartData.length)} minTickGap={24} stroke={AXIS_STROKE} />
            <YAxis tickFormatter={v => yFormat(v as number)} tick={AXIS_TICK}
              width={yAxisWidth} stroke={AXIS_STROKE} />
            <Tooltip
              content={<FanTooltip format={format} unit={unit} tickYear={tickYear} logScale={logScale} />}
            />
            {/* Bands are a subtle backdrop only: they orient (inside vs outside
                the likely range) but the MEANING lives in the coloured edge lines.
                Stack base + span keeps the band floating (not from zero);
                tooltipType='none' keeps the invisible bases out of the hover payload. */}
            <Area dataKey="p10" stackId="outer" stroke="none" fill="transparent" legendType="none" tooltipType="none" />
            <Area dataKey={(d: { p90: number; p10: number }) => d.p90 - d.p10} stackId="outer"
              stroke="none" fill={FAN_COLORS.p90} fillOpacity={0.08} legendType="none" tooltipType="none" />
            <Area dataKey="p25" stackId="inner" stroke="none" fill="transparent" legendType="none" tooltipType="none" />
            <Area dataKey={(d: { p75: number; p25: number }) => d.p75 - d.p25} stackId="inner"
              stroke="none" fill={FAN_COLORS.p75} fillOpacity={0.12} legendType="none" tooltipType="none" />
            {/* Every percentile as a VISIBLE coloured line so the tooltip/legend
                colours have something on the chart to refer to. tooltipType='none'
                on all of them: the custom FanTooltip reads the raw datum, not the
                per-series payload, so these would only add noise. */}
            <Line dataKey="p90" stroke={FAN_COLORS.p90} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p75" stroke={FAN_COLORS.p75} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p25" stroke={FAN_COLORS.p25} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p10" stroke={FAN_COLORS.p10} strokeOpacity={0.8} dot={false} strokeWidth={1} tooltipType="none" legendType="none" />
            <Line dataKey="p50" stroke={FAN_COLORS.p50} dot={false} strokeWidth={2} tooltipType="none" legendType="none" />
            <Line dataKey="mean" stroke={FAN_COLORS.mean} strokeOpacity={0.9} strokeDasharray="4 3" dot={false} strokeWidth={1.5} tooltipType="none" legendType="none" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {/* Compact legend decoding the line colours without needing to hover. */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-small">
        {([
          ['p90', 'p90 (good)'], ['p75', 'p75'], ['p50', 'median'],
          ['mean', 'mean'], ['p25', 'p25'], ['p10', 'p10 (bad)'],
        ] as const).map(([key, label]) => (
          <span key={key} className="inline-flex items-center gap-1.5 text-muted">
            <span className="inline-block w-3 h-0.5 rounded" style={{ background: FAN_COLORS[key] }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

/**
 * Custom fan-chart tooltip. Reads the hovered point's RAW percentile fields
 * (payload[0].payload is the original datum — log10-transformed on log charts)
 * and un-transforms with 10^v, instead of trusting recharts' per-series values,
 * which are stack spans (p90-p10) or log-domain numbers. Also hides the
 * invisible stack bases entirely, so the popup only shows real statistics.
 */
function FanTooltip({ active, payload, label, format, unit, tickYear, logScale }: {
  active?: boolean
  payload?: Array<{ payload?: Record<string, unknown> }>
  label?: number | string
  format: (v: number) => string
  unit: string
  tickYear: (month: number) => string
  logScale?: boolean | undefined
}) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload as Record<string, number> | undefined
  if (!point || typeof point.p50 !== 'number') return null
  const undoLog = (v: number) => (logScale ? Math.pow(10, v) : v)
  const suffix = unit === 'BTC' ? ' BTC' : ''
  const month = typeof label === 'number' ? label : Number(label)
  // Tooltip label → the line colour it refers to, so the popup and the chart
  // speak the same language. (buildFanTooltipRows uses 'median'/'mean'/'pNN'.)
  const labelColor = (l: string): string =>
    l === 'median' ? FAN_COLORS.p50
    : l === 'mean' ? FAN_COLORS.mean
    : l === 'p10' ? FAN_COLORS.p10
    : l === 'p25' ? FAN_COLORS.p25
    : l === 'p75' ? FAN_COLORS.p75
    : l === 'p90' ? FAN_COLORS.p90
    : chartText.tick
  return (
    <div style={{ ...TOOLTIP_STYLE, padding: '6px 10px', borderRadius: 4 }}>
      <div style={{ color: chartText.tick, marginBottom: 4 }}>
        Month {month} ({tickYear(month)})
      </div>
      {buildFanTooltipRows(point as unknown as ReturnType<typeof buildFanSeries>[number]).map(r => (
        <div key={r.label} className="tabular-nums" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: labelColor(r.label) }}>
            <span style={{ display: 'inline-block', width: 10, height: 2, background: labelColor(r.label), borderRadius: 1 }} />
            {r.label}
          </span>
          <span style={{ color: labelColor(r.label) }}>{format(undoLog(r.value))}{suffix}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * Yearly companion table for a fan chart: one row per calendar year of the
 * plan, columns P10 (tough luck) / Median / P90 (good luck). Each cell is the
 * monthly average within that year for the given percentile series — so the
 * three columns compare cases side by side (no dropdown flipping).
 */
export function YearlyPercentileTable({ fan, initiationDate, format, unit }: {
  fan: ReturnType<typeof buildFanSeries>
  initiationDate: string
  format: (v: number) => string
  unit: string
}) {
  const [initY, initM] = initiationDate.split('-').map(Number)
  const startAbs = (initY ?? 0) * 12 + (initM ?? 1) - 1
  interface YearRow { year: number; p10: number; p50: number; p90: number }
  const years: YearRow[] = []
  for (let m = 0; m < fan.length; m += 12) {
    const slice = fan.slice(m, Math.min(m + 12, fan.length))
    const avg = (pick: (p: (typeof fan)[number]) => number) =>
      slice.reduce((s, p) => s + pick(p), 0) / slice.length
    years.push({
      year: Math.floor((startAbs + m) / 12),
      p10: avg(p => p.p10),
      p50: avg(p => p.p50),
      p90: avg(p => p.p90),
    })
  }
  return (
    <details className="mt-3">
      <summary className="text-small text-muted cursor-pointer hover:text-slate-200">
        Year-by-year table ({years.length} years, {unit})
      </summary>
      <div className="overflow-x-auto max-h-96 overflow-y-auto mt-2">
        <table className="w-full text-small tabular-nums">
          <thead className="text-left text-muted border-b border-border sticky top-0 bg-card">
            <tr>
              <th className="py-1 pr-2">Year</th>
              <th className="py-1 pr-2">P10 (tough luck)</th>
              <th className="py-1 pr-2">Median</th>
              <th className="py-1 pr-2">P90 (good luck)</th>
            </tr>
          </thead>
          <tbody>
            {years.map(y => (
              <tr key={y.year} className="border-b border-border">
                <td className="py-1 pr-2">{y.year}</td>
                <td className="py-1 pr-2">{format(y.p10)}</td>
                <td className="py-1 pr-2">{format(y.p50)}</td>
                <td className="py-1 pr-2">{format(y.p90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-small text-muted mt-1">
        Monthly income averaged within each calendar year, per percentile across the {fan[0]?.count ?? 0} historical
        windows. P10 = only 1-in-10 windows did worse; P90 = only 1-in-10 did better.
      </p>
    </details>
  )
}
