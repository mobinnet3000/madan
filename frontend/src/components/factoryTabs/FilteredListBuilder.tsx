import FilterRuleEditor, { type FilterFieldOption } from './FilterRuleEditor'
import type { FilterRule } from '../../types'

export interface FilteredListConfigState {
  columns: string[]
  rules: FilterRule[]
  match: 'all' | 'any'
  search: string
  sort_by: string
  sort_dir: 'asc' | 'desc'
  limit: number
  show_summary: boolean
}

export default function FilteredListBuilder({
  allColumns,
  value,
  onChange,
}: {
  allColumns: FilterFieldOption[]
  value: FilteredListConfigState
  onChange: (next: FilteredListConfigState) => void
}) {
  const toggleCol = (key: string) => {
    const exists = value.columns.includes(key)
    onChange({
      ...value,
      columns: exists ? value.columns.filter((c) => c !== key) : [...value.columns, key],
    })
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
        این ویجت رکوردهای تب را طبق شرط‌های زیر فیلتر کرده و در صفحه گزارش یک <b>جدول تعاملی دقیقاً مشابه فیلتر اکسل</b> (دارای فیلتر ستونی، جستجو، انتخاب چک‌باکسی مقادیر، جمع ردیف‌های فیلترشده و خروجی اکسل) نمایش می‌دهد.
      </div>

      {/* انتخاب ستون‌های خروجی */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="label !mb-0">ستون‌های نمایشی لیست (خالی = همه ستون‌های پیش‌فرض)</label>
          <div className="flex gap-2 text-[11px]">
            <button
              type="button"
              className="font-semibold text-brand-600 hover:underline"
              onClick={() => onChange({ ...value, columns: allColumns.map((c) => c.key) })}
            >
              انتخاب همه
            </button>
            <button
              type="button"
              className="font-semibold text-slate-500 hover:underline"
              onClick={() => onChange({ ...value, columns: [] })}
            >
              حالت پیش‌فرض
            </button>
          </div>
        </div>
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
          {allColumns.map((c) => {
            const active = value.columns.includes(c.key)
            return (
              <label
                key={c.key}
                className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs transition ${
                  active
                    ? 'border-brand-400 bg-brand-50 font-bold text-brand-700 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-300'
                    : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  className="hidden"
                  checked={active}
                  onChange={() => toggleCol(c.key)}
                />
                <span>{c.label}</span>
              </label>
            )
          })}
        </div>
      </div>

      {/* شرط‌های فیلتر پیش‌فرض */}
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-700 dark:text-slate-200">
            قوانین فیلتر اولیه (اختیاری)
          </span>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">نحوه ترکیب شرط‌ها:</span>
            <select
              className="input !h-8 w-44 !py-0 text-xs"
              value={value.match}
              onChange={(e) => onChange({ ...value, match: e.target.value as 'all' | 'any' })}
            >
              <option value="all">همه شرط‌ها برقرار باشد (AND)</option>
              <option value="any">حداقل یک شرط برقرار باشد (OR)</option>
            </select>
          </div>
        </div>
        <FilterRuleEditor
          fields={allColumns}
          rules={value.rules}
          onChange={(rules) => onChange({ ...value, rules })}
        />
      </div>

      {/* جستجو، مرتب‌سازی، سقف و خلاصه */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div>
          <label className="label">جستجوی متنی پیش‌فرض</label>
          <input
            className="input text-xs"
            placeholder="عبارت جستجو در کل ردیف..."
            value={value.search}
            onChange={(e) => onChange({ ...value, search: e.target.value })}
          />
        </div>
        <div>
          <label className="label">مرتب‌سازی پیش‌فرض</label>
          <select
            className="input text-xs"
            value={value.sort_by}
            onChange={(e) => onChange({ ...value, sort_by: e.target.value })}
          >
            {allColumns.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">جهت مرتب‌سازی</label>
          <select
            className="input text-xs"
            value={value.sort_dir}
            onChange={(e) => onChange({ ...value, sort_dir: e.target.value as 'asc' | 'desc' })}
          >
            <option value="desc">نزولی (جدیدتر / بزرگتر اول)</option>
            <option value="asc">صعودی (قدیمی‌تر / کوچکتر اول)</option>
          </select>
        </div>
        <div>
          <label className="label">سقف ردیف (۱ تا ۲۰۰۰)</label>
          <input
            type="number"
            min={1}
            max={2000}
            className="input text-xs"
            value={value.limit}
            onChange={(e) => onChange({ ...value, limit: Math.max(1, Math.min(2000, Number(e.target.value) || 500)) })}
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs font-semibold text-ink-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={value.show_summary}
          onChange={(e) => onChange({ ...value, show_summary: e.target.checked })}
        />
        <span>نمایش ردیف جمع کل و میانگین ستون‌های عددی در پایین جدول</span>
      </label>
    </div>
  )
}
