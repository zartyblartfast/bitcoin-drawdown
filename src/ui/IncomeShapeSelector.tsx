import { INCOME_SHAPE_PRESETS, presetForDiscount } from '../engine'
import { Info } from './Info'

/**
 * Plain-language income-shape selector. A preset simply SETS planningDiscountPct;
 * it is a layer on top of the numeric field, not a replacement. The fine-tune
 * spinner sits inline on the same row; the selector reads "Custom" whenever the
 * value is off-preset (so the two never disagree). The selected preset's blurb
 * lives behind an (i) dot instead of a permanent paragraph.
 */
export function IncomeShapeSelector({ planningDiscountPct, onSelect }: {
  planningDiscountPct: number
  onSelect: (planningDiscountPct: number) => void
}) {
  const active = presetForDiscount(planningDiscountPct)
  return (
    <div className="mt-5 pt-4 border-t border-border">
      <div className="text-body font-medium text-slate-200 mb-2">
        Income shape — how your monthly income is spread across retirement
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {INCOME_SHAPE_PRESETS.map(p => {
          const selected = active?.id === p.id
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.planningDiscountPct)}
              className={`px-3 py-2 text-small rounded-lg border transition-colors ${
                selected
                  ? 'border-accent bg-accent/15 text-accent'
                  : 'border-border text-muted hover:text-slate-200 hover:border-accent'
              }`}
            >
              {p.label}
            </button>
          )
        })}
        {active ? (
          <Info caption={active.label}>
            <p>{active.blurb}</p>
            <p>This sets the planning discount rate to {active.planningDiscountPct}% — the assumed growth of your
              unspent coins used for budgeting. Lower = cautious early spending with a rising tail; higher =
              more income now, but the tail can fall away if Bitcoin underdelivers late.</p>
          </Info>
        ) : (
          <span className="px-3 py-2 text-small rounded-lg border border-accent/50 text-accent-soft">
            Custom
          </span>
        )}
        <label className="flex items-center gap-1.5 text-small text-muted ml-2">
          Fine-tune budgeting rate
          <input
            type="number"
            value={planningDiscountPct}
            onChange={e => onSelect(Number(e.target.value))}
            className="w-16 bg-card-soft border border-border rounded-lg px-2 py-1.5 text-body tabular-nums focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/30"
          />
          %
          <Info caption="Fine-tune budgeting rate">
            <p>This is not a Bitcoin price forecast. It is the cautious growth rate used to budget the coins you have not spent yet.</p>
            <p>Lower means smaller withdrawals early and more room for income later. Higher means more income early, but more risk that later income tapers if Bitcoin grows less than this budgeting rate.</p>
          </Info>
        </label>
      </div>
    </div>
  )
}
