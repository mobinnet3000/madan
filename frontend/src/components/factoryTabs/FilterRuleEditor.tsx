import { Plus, Trash2 } from 'lucide-react'
import type { FilterRule } from '../../types'

export interface FilterFieldOption {
  key: string
  label: string
  type: 'date' | 'text' | 'number'
  options?: string[]
}

export const FILTER_OP_OPTIONS: { value: FilterRule['op']; label: string }[] = [
  { value: 'eq', label: 'مساوی با (=)' },
  { value: 'neq', label: 'مخالف با (≠)' },
  { value: 'contains', label: 'شامل متن' },
  { value: 'not_contains', label: 'شامل نباشد' },
  { value: 'starts_with', label: 'شروع با' },
  { value: 'ends_with', label: 'پایان با' },
  { value: 'in', label: 'جزو مقادیر (با ویرگول جدا کنید)' },
  { value: 'not_in', label: 'به جز مقادیر (با ویرگول)' },
  { value: 'gt', label: 'بزرگتر از (>)' },
  { value: 'gte', label: 'بزرگتر یا مساوی (≥)' },
  { value: 'lt', label: 'کوچکتر از (<)' },
  { value: 'lte', label: 'کوچکتر یا مساوی (≤)' },
  { value: 'between', label: 'بین دو مقدار' },
  { value: 'is_empty', label: 'خالی باشد' },
  { value: 'not_empty', label: 'خالی نباشد' },
]

export default function FilterRuleEditor({
  fields,
  rules,
  onChange,
  addLabel = 'افزودن شرط فیلتر',
  compact = false,
}: {
  fields: FilterFieldOption[]
  rules: FilterRule[]
  onChange: (next: FilterRule[]) => void
  addLabel?: string
  compact?: boolean
}) {
  const addRule = () => {
    const first = fields[0]?.key ?? 'meta.line'
    onChange([...rules, { field: first, op: 'eq', value: '' }])
  }

  const updateRule = (idx: number, patch: Partial<FilterRule>) => {
    onChange(rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }

  const removeRule = (idx: number) => {
    onChange(rules.filter((_, i) => i !== idx))
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-ink-600 dark:text-slate-300">
          شرط‌های فیلتر ({rules.length})
        </span>
        <button
          type="button"
          onClick={addRule}
          className="btn-ghost !h-7 !px-2 text-[11px] font-bold text-brand-600 flex items-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" /> {addLabel}
        </button>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-3 py-2 text-[11px] text-slate-400 dark:border-slate-700">
          بدون شرط فیلتر — همه رکوردها در نظر گرفته می‌شوند.
        </div>
      ) : (
        <div className="space-y-1.5">
          {rules.map((r, idx) => {
            const fieldMeta = fields.find((f) => f.key === r.field)
            const isListOp = r.op === 'in' || r.op === 'not_in'
            const isUnary = r.op === 'is_empty' || r.op === 'not_empty'
            const listText = (r.values ?? []).join('، ')

            return (
              <div
                key={idx}
                className={`flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900 ${
                  compact ? 'text-[11px]' : 'text-xs'
                }`}
              >
                <select
                  className="input !h-8 min-w-[130px] flex-1 !py-0 text-xs"
                  value={r.field}
                  onChange={(e) => updateRule(idx, { field: e.target.value })}
                >
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>

                <select
                  className="input !h-8 min-w-[130px] !py-0 text-xs"
                  value={r.op}
                  onChange={(e) => {
                    const op = e.target.value as FilterRule['op']
                    if (op === 'in' || op === 'not_in') {
                      updateRule(idx, { op, values: r.values ?? (r.value ? [r.value] : []) })
                    } else {
                      updateRule(idx, { op, value: r.value ?? '' })
                    }
                  }}
                >
                  {FILTER_OP_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>

                {!isUnary && isListOp && (
                  <input
                    className="input !h-8 min-w-[160px] flex-1 text-xs"
                    placeholder="مقادیر با ، یا , جدا شوند"
                    value={listText}
                    onChange={(e) =>
                      updateRule(idx, {
                        values: e.target.value
                          .split(/[,،]+/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                )}

                {!isUnary && !isListOp && (
                  <>
                    {fieldMeta?.options?.length && (r.op === 'eq' || r.op === 'neq') ? (
                      <select
                        className="input !h-8 min-w-[140px] flex-1 !py-0 text-xs"
                        value={r.value ?? ''}
                        onChange={(e) => updateRule(idx, { value: e.target.value })}
                      >
                        <option value="">انتخاب مقدار...</option>
                        {fieldMeta.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="input !h-8 min-w-[130px] flex-1 text-xs"
                        placeholder={r.op === 'between' ? 'از مقدار...' : 'مقدار...'}
                        value={r.value ?? ''}
                        onChange={(e) => updateRule(idx, { value: e.target.value })}
                      />
                    )}
                    {r.op === 'between' && (
                      <input
                        className="input !h-8 min-w-[110px] flex-1 text-xs"
                        placeholder="تا مقدار..."
                        value={r.value2 ?? ''}
                        onChange={(e) => updateRule(idx, { value2: e.target.value })}
                      />
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => removeRule(idx)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  title="حذف شرط"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
