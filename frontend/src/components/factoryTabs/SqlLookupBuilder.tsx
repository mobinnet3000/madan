import { useMemo, useState } from 'react'
import { Database, Plus, Trash2 } from 'lucide-react'
import type { FactoryTabFull, OutputConditions, OutputOnErrorMode } from '../../types'

export const ON_ERROR_OPTIONS: { value: OutputOnErrorMode; label: string }[] = [
  { value: 'error', label: 'خطا بده و کلاً رکورد ثبت نشود (پیش‌فرض)' },
  { value: 'store_error', label: 'رکورد ثبت شود و متن خطا ذخیره شود' },
  { value: 'zero', label: 'در صورت خطا عدد صفر (۰) ثبت شود' },
  { value: 'empty', label: 'در صورت خطا مقدار خالی (—) بماند' },
  { value: 'custom', label: 'در صورت خطا مقدار دلخواه جایگزین ثبت شود' },
]

export function OutputErrorPolicyPicker({
  conditions,
  onChange,
  label = 'رفتار هنگام خطا یا برقرار نبودن شرط بین‌تبی:',
  compact = false,
}: {
  conditions?: OutputConditions
  onChange: (next: OutputConditions) => void
  label?: string
  compact?: boolean
}) {
  const mode: OutputOnErrorMode = conditions?.on_error ?? 'error'
  const update = (patch: Partial<OutputConditions>) => {
    const next: OutputConditions = { ...(conditions ?? {}), ...patch }
    if (!next.on_error || next.on_error === 'error') delete next.on_error
    if (next.on_error === 'custom') delete next.error_message
    else if (next.on_error === 'zero' || next.on_error === 'empty') {
      delete next.error_message
      delete next.error_value
    } else {
      delete next.error_value
    }
    onChange(next)
  }

  return (
    <div className={compact ? 'space-y-2' : 'mt-2 space-y-2 rounded-xl border border-ink-100 bg-ink-50/40 p-2.5 dark:border-slate-700/80 dark:bg-slate-800/40'}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="text-[11px] font-bold text-ink-600 dark:text-slate-300">{label}</label>
        <select
          className="input !h-8 w-auto flex-1 min-w-[240px] !py-0 text-[11px]"
          value={mode}
          onChange={(e) => update({ on_error: e.target.value as OutputOnErrorMode })}
        >
          {ON_ERROR_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {mode === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-[11px] font-semibold text-ink-600 dark:text-slate-300">
            مقدار جایگزین هنگام خطا (عدد یا متن) *:
          </label>
          <input
            type="text"
            className="input !h-8 flex-1 min-w-[200px] !py-0 text-[11px]"
            placeholder="مثلاً: 100 یا «توافقی» یا «در انتظار نرخ»"
            value={conditions?.error_value ?? ''}
            onChange={(e) => update({ error_value: e.target.value })}
          />
        </div>
      )}

      {(mode === 'error' || mode === 'store_error') && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-[11px] font-semibold text-ink-600 dark:text-slate-300">
            متن خطای دلخواه (اختیاری):
          </label>
          <input
            type="text"
            className="input !h-8 flex-1 min-w-[220px] !py-0 text-[11px]"
            placeholder={
              mode === 'store_error'
                ? 'مثلاً: «خطا: نرخ مرجع ثبت نشده» (خالی = متن خودکار خطا)'
                : 'مثلاً: «ابتدا رکورد تب مرجع را ثبت کنید» (خالی = پیام پیش‌فرض)'
            }
            value={conditions?.error_message ?? ''}
            onChange={(e) => update({ error_message: e.target.value })}
          />
        </div>
      )}
    </div>
  )
}

type LookupFunc =
  | 'lookup'
  | 'lookup_or'
  | 'lookup_first'
  | 'lookup_sum'
  | 'lookup_avg'
  | 'lookup_min'
  | 'lookup_max'
  | 'lookup_count'

type ConditionOp = '==' | '!=' | '<' | '<=' | '>' | '>='

interface ConditionRow {
  targetField: string
  op: ConditionOp
  rhsMode: 'field' | 'literal'
  rhsField: string
  rhsLiteral: string
}

const FUNC_OPTIONS: { value: LookupFunc; label: string }[] = [
  { value: 'lookup', label: 'آخرین رکورد مطابق (پیش‌فرض)' },
  { value: 'lookup_or', label: 'آخرین رکورد مطابق (با مقدار پیش‌فرض)' },
  { value: 'lookup_first', label: 'اولین رکورد مطابق' },
  { value: 'lookup_sum', label: 'مجموع مقادیر مطابق (SUM)' },
  { value: 'lookup_avg', label: 'میانگین مقادیر مطابق (AVG)' },
  { value: 'lookup_min', label: 'کمترین مقدار مطابق (MIN)' },
  { value: 'lookup_max', label: 'بیشترین مقدار مطابق (MAX)' },
  { value: 'lookup_count', label: 'تعداد رکوردهای مطابق (COUNT)' },
]

const OP_OPTIONS: { value: ConditionOp; label: string }[] = [
  { value: '==', label: 'برابر با (=)' },
  { value: '!=', label: 'مخالف با (≠)' },
  { value: '<', label: 'کوچک‌تر از (<)' },
  { value: '<=', label: 'کوچک‌تر یا مساوی (≤)' },
  { value: '>', label: 'بزرگ‌تر از (>)' },
  { value: '>=', label: 'بزرگ‌تر یا مساوی (≥)' },
]

const BUILTIN_FIELDS: { key: string; label: string }[] = [
  { key: 'line', label: 'خط تولید (شناسه)' },
  { key: 'line_name', label: 'نام خط تولید' },
  { key: 'contractor', label: 'پیمانکار (شناسه)' },
  { key: 'contractor_name', label: 'نام پیمانکار' },
  { key: 'date_from', label: 'تاریخ شروع (YYYY-MM-DD)' },
  { key: 'date_to', label: 'تاریخ پایان (YYYY-MM-DD)' },
  { key: 'hour', label: 'ساعت ثبت (HH:MM)' },
]

function normTabKey(key: string): string {
  return String(key || '').replace(/-/g, '_')
}

function formatLiteral(raw: string): string {
  const s = raw.trim()
  if (s !== '' && /^-?\d+(\.\d+)?$/.test(s)) return s
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export default function SqlLookupBuilder({
  currentTabId,
  allTabs,
  currentInputs,
  currentOutputs,
  onInsert,
  outputConditions,
  onChangeOutputConditions,
}: {
  currentTabId: number
  allTabs: FactoryTabFull[]
  currentInputs: { key: string; name: string; input_type: 'number' | 'text' | 'select' }[]
  currentOutputs: { key: string; name: string }[]
  onInsert: (expr: string) => void
  outputConditions?: OutputConditions
  onChangeOutputConditions?: (next: OutputConditions) => void
}) {
  const [open, setOpen] = useState(false)

  const orderedTabs = useMemo(() => {
    const active = allTabs.filter((t) => t.is_active)
    const others = active.filter((t) => t.id !== currentTabId)
    const self = active.filter((t) => t.id === currentTabId)
    return [...others, ...self]
  }, [allTabs, currentTabId])

  const [func, setFunc] = useState<LookupFunc>('lookup')
  const [defaultVal, setDefaultVal] = useState('0')
  const [targetTabId, setTargetTabId] = useState<string>(() =>
    orderedTabs[0] ? String(orderedTabs[0].id) : '',
  )
  const [targetField, setTargetField] = useState('')
  const [conditions, setConditions] = useState<ConditionRow[]>([
    { targetField: '', op: '==', rhsMode: 'field', rhsField: '', rhsLiteral: '' },
  ])

  const selectedTab = useMemo(
    () => orderedTabs.find((t) => String(t.id) === targetTabId) ?? orderedTabs[0] ?? null,
    [orderedTabs, targetTabId],
  )

  const targetNumericFields = useMemo(() => {
    if (!selectedTab) return []
    return [
      ...selectedTab.inputs
        .filter((i) => i.input_type === 'number')
        .map((i) => ({ key: i.key, label: `${i.name} (ورودی)` })),
      ...selectedTab.outputs.map((o) => ({ key: o.key, label: `${o.name} (خروجی)` })),
    ]
  }, [selectedTab])

  const targetAllFields = useMemo(() => {
    if (!selectedTab) return []
    const customKeys = new Set([
      ...selectedTab.inputs.map((i) => i.key),
      ...selectedTab.outputs.map((o) => o.key),
    ])
    return [
      ...selectedTab.inputs.map((i) => ({
        key: i.key,
        label: `${i.name} (${i.input_type === 'number' ? 'عدد' : i.input_type === 'select' ? 'انتخابی' : 'متن'})`,
      })),
      ...selectedTab.outputs.map((o) => ({ key: o.key, label: `${o.name} (خروجی)` })),
      ...BUILTIN_FIELDS.filter((b) => !customKeys.has(b.key)).map((b) => ({
        key: b.key,
        label: `${b.label} (رکورد)`,
      })),
    ]
  }, [selectedTab])

  const currentAllFields = useMemo(() => {
    const validInputs = currentInputs.filter((i) => i.key.trim())
    const validOutputs = currentOutputs.filter((o) => o.key.trim())
    const customKeys = new Set([
      ...validInputs.map((i) => i.key.trim()),
      ...validOutputs.map((o) => o.key.trim()),
    ])
    return [
      ...validInputs.map((i) => ({
        key: i.key.trim(),
        label: `${i.name || i.key} (${i.input_type === 'number' ? 'عدد' : i.input_type === 'select' ? 'انتخابی' : 'متن'})`,
      })),
      ...validOutputs.map((o) => ({
        key: o.key.trim(),
        label: `${o.name || o.key} (خروجی)`,
      })),
      ...BUILTIN_FIELDS.filter((b) => !customKeys.has(b.key)).map((b) => ({
        key: b.key,
        label: `${b.label} (رکورد)`,
      })),
    ]
  }, [currentInputs, currentOutputs])

  const effectiveTargetField =
    targetField && targetNumericFields.some((f) => f.key === targetField)
      ? targetField
      : targetNumericFields[0]?.key ?? ''

  const previewExpr = useMemo(() => {
    if (!selectedTab) return ''
    const tabKey = normTabKey(selectedTab.key)
    const targetRef =
      func === 'lookup_count' && !effectiveTargetField
        ? tabKey
        : effectiveTargetField
        ? `${tabKey}.${effectiveTargetField}`
        : ''
    if (!targetRef) return ''

    const condParts = conditions
      .map((c) => {
        const lhsField = c.targetField || targetAllFields[0]?.key || ''
        if (!lhsField) return null
        const lhs = `${tabKey}.${lhsField}`
        let rhs = ''
        if (c.rhsMode === 'field') {
          const rf = c.rhsField || currentAllFields[0]?.key || ''
          if (!rf) return null
          rhs = rf
        } else {
          rhs = formatLiteral(c.rhsLiteral)
        }
        return `${lhs} ${c.op} ${rhs}`
      })
      .filter((x): x is string => Boolean(x))

    const args: string[] = []
    if (func === 'lookup_or') {
      const def = defaultVal.trim() && /^-?\d+(\.\d+)?$/.test(defaultVal.trim()) ? defaultVal.trim() : '0'
      args.push(def)
    }
    args.push(targetRef, ...condParts)
    return `${func}(${args.join(', ')})`
  }, [selectedTab, func, effectiveTargetField, conditions, targetAllFields, currentAllFields, defaultVal])

  const updateCond = (idx: number, patch: Partial<ConditionRow>) => {
    setConditions((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
  }

  if (orderedTabs.length === 0) return null

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
          open
            ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
            : 'border-slate-200 bg-slate-50 text-ink-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
        }`}
      >
        <Database className="h-3.5 w-3.5" />
        <span>خواندن شرطی از تب دیگر (شبیه SQL)</span>
        <span className="text-[10px] opacity-60">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="mt-2 space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/20">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label className="label text-[11px]">۱. از تب (FROM)</label>
              <select
                className="input !h-8 !py-0 text-xs"
                value={selectedTab ? String(selectedTab.id) : ''}
                onChange={(e) => {
                  setTargetTabId(e.target.value)
                  setTargetField('')
                  setConditions([
                    { targetField: '', op: '==', rhsMode: 'field', rhsField: '', rhsLiteral: '' },
                  ])
                }}
              >
                {orderedTabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.id === currentTabId ? '(همین تب)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label text-[11px]">۲. نوع خواندن</label>
              <select
                className="input !h-8 !py-0 text-xs"
                value={func}
                onChange={(e) => setFunc(e.target.value as LookupFunc)}
              >
                {FUNC_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label text-[11px]">۳. فیلد مقدار / قیمت (SELECT)</label>
              <select
                className="input !h-8 !py-0 text-xs"
                value={effectiveTargetField}
                onChange={(e) => setTargetField(e.target.value)}
              >
                {func === 'lookup_count' && <option value="">همه رکوردهای مطابق</option>}
                {targetNumericFields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
                {targetNumericFields.length === 0 && func !== 'lookup_count' && (
                  <option value="">فیلد عددی تعریف نشده</option>
                )}
              </select>
            </div>
          </div>

          {func === 'lookup_or' && (
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-semibold text-ink-600 dark:text-slate-300">
                مقدار پیش‌فرض اگر رکوردی یافت نشد:
              </label>
              <input
                className="input !h-8 w-28 !py-0 font-mono text-xs"
                dir="ltr"
                value={defaultVal}
                onChange={(e) => setDefaultVal(e.target.value)}
                placeholder="0"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-ink-700 dark:text-slate-200">
                ۴. شرط‌های تطبیق (WHERE ... AND ...)
              </span>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900/40"
                onClick={() =>
                  setConditions((prev) => [
                    ...prev,
                    { targetField: '', op: '==', rhsMode: 'field', rhsField: '', rhsLiteral: '' },
                  ])
                }
              >
                <Plus className="h-3 w-3" /> افزودن شرط
              </button>
            </div>

            {conditions.map((c, cIdx) => (
              <div key={cIdx} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-white/80 p-1.5 dark:bg-slate-800/70">
                <select
                  className="input !h-8 min-w-[140px] flex-1 !py-0 text-xs"
                  value={c.targetField || targetAllFields[0]?.key || ''}
                  onChange={(e) => updateCond(cIdx, { targetField: e.target.value })}
                >
                  {targetAllFields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {selectedTab?.name}: {f.label}
                    </option>
                  ))}
                </select>

                <select
                  className="input !h-8 w-32 !py-0 text-xs"
                  value={c.op}
                  onChange={(e) => updateCond(cIdx, { op: e.target.value as ConditionOp })}
                >
                  {OP_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>

                <select
                  className="input !h-8 w-28 !py-0 text-xs"
                  value={c.rhsMode}
                  onChange={(e) => updateCond(cIdx, { rhsMode: e.target.value as 'field' | 'literal' })}
                >
                  <option value="field">فیلد این تب</option>
                  <option value="literal">مقدار ثابت</option>
                </select>

                {c.rhsMode === 'field' ? (
                  <select
                    className="input !h-8 min-w-[140px] flex-1 !py-0 text-xs"
                    value={c.rhsField || currentAllFields[0]?.key || ''}
                    onChange={(e) => updateCond(cIdx, { rhsField: e.target.value })}
                  >
                    {currentAllFields.map((f) => (
                      <option key={f.key} value={f.key}>
                        این تب: {f.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input !h-8 min-w-[120px] flex-1 !py-0 text-xs"
                    value={c.rhsLiteral}
                    onChange={(e) => updateCond(cIdx, { rhsLiteral: e.target.value })}
                    placeholder="مثلاً: سیمان یا 100"
                  />
                )}

                <button
                  type="button"
                  className="rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                  title="حذف شرط"
                  onClick={() => setConditions((prev) => prev.filter((_, i) => i !== cIdx))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {onChangeOutputConditions && (
            <div className="rounded-lg border border-indigo-200/80 bg-white/70 px-2.5 py-2 dark:border-indigo-900/50 dark:bg-slate-800/70">
              <OutputErrorPolicyPicker
                compact
                label="۵. اگر شرط برقرار نبود یا خطا رخ داد:"
                conditions={outputConditions}
                onChange={onChangeOutputConditions}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <code
              dir="ltr"
              className="flex-1 overflow-x-auto rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-indigo-800 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
            >
              {previewExpr || 'ابتدا فیلد هدف را انتخاب کنید'}
            </code>
            <button
              type="button"
              disabled={!previewExpr}
              onClick={() => previewExpr && onInsert(previewExpr)}
              className="btn-primary !h-8 !px-3 text-xs disabled:opacity-50"
            >
              درج در فرمول
            </button>
          </div>

          <p className="text-[10px] leading-relaxed text-ink-500 dark:text-slate-400">
            💡 مقدار خوانده‌شده هنگام ثبت رکورد محاسبه و در خروجی همین رکورد ذخیره می‌شود؛ تطبیق نام‌ها و متون در شرط‌های lookup به‌صورت خودکار بدون حساسیت به فاصله (Space)، نیم‌فاصله و حروف عربی/فارسی انجام می‌شود.
          </p>
        </div>
      )}
    </div>
  )
}
