import { useMemo, useState } from 'react'
import {
  SlidersHorizontal,
  RotateCcw,
  Check,
  Columns3,
  LayoutList,
  Table2,
  Sigma,
  Search,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
} from 'lucide-react'
import Modal from '../ui/Modal'
import {
  AGGREGATION_MODES,
  getDefaultAggMode,
  type AggregationMode,
} from './DailyAggregationsModal'
import type { FactoryTabBrief } from '../../types'

export type RecordsViewMode = 'grouped' | 'flat'
export type DefaultExpandMode = 'all_open' | 'first_open' | 'all_closed'
export type RecordsSortOrder = 'date_desc' | 'date_asc' | 'created_desc'
export type DaysPerPageSize = 30 | 60 | 100 | 200

export interface TabViewSettings {
  viewMode: RecordsViewMode
  defaultExpand: DefaultExpandMode
  daysPerPage: DaysPerPageSize
  sortOrder: RecordsSortOrder
  showTopSummaryBar: boolean
  showSearchBox: boolean
  showNoteInRow: boolean
  showLinkedInRow: boolean
  /** null means all inputs visible; string[] restricts visible input keys */
  visibleInputs: string[] | null
  /** null means all outputs visible; string[] restricts visible output keys */
  visibleOutputs: string[] | null
  visibleMeta: {
    hour: boolean
    line: boolean
    contractor: boolean
  }
  /** Aggregation modes for numeric inputs (keyed by input.key). Default is 'none'. */
  inputAggModes: Record<string, AggregationMode>
}

export const DEFAULT_TAB_VIEW_SETTINGS: TabViewSettings = {
  viewMode: 'grouped',
  defaultExpand: 'first_open',
  daysPerPage: 100,
  sortOrder: 'date_desc',
  showTopSummaryBar: true,
  showSearchBox: true,
  showNoteInRow: true,
  showLinkedInRow: true,
  visibleInputs: null,
  visibleOutputs: null,
  visibleMeta: {
    hour: true,
    line: true,
    contractor: true,
  },
  inputAggModes: {},
}

export function loadTabViewSettings(tabId: string | number): TabViewSettings {
  if (!tabId) return { ...DEFAULT_TAB_VIEW_SETTINGS }
  try {
    const raw = localStorage.getItem(`tab_view_settings_${tabId}`)
    if (!raw) return { ...DEFAULT_TAB_VIEW_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<TabViewSettings>
    return {
      ...DEFAULT_TAB_VIEW_SETTINGS,
      ...parsed,
      visibleMeta: {
        ...DEFAULT_TAB_VIEW_SETTINGS.visibleMeta,
        ...(parsed.visibleMeta || {}),
      },
      inputAggModes: parsed.inputAggModes || {},
    }
  } catch {
    return { ...DEFAULT_TAB_VIEW_SETTINGS }
  }
}

export function saveTabViewSettings(tabId: string | number, settings: TabViewSettings): void {
  if (!tabId) return
  try {
    localStorage.setItem(`tab_view_settings_${tabId}`, JSON.stringify(settings))
  } catch (e) {
    console.error(e)
  }
}

export function computeAggregatedValue(nums: number[], mode: AggregationMode): number {
  if (nums.length === 0) return 0
  if (mode === 'sum') return nums.reduce((a, b) => a + b, 0)
  if (mode === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length
  if (mode === 'max') return Math.max(...nums)
  if (mode === 'min') return Math.min(...nums)
  if (mode === 'last') return nums[nums.length - 1]
  return 0
}

type SettingsSectionTab = 'summary' | 'columns' | 'layout'

interface TabViewSettingsModalProps {
  open: boolean
  onClose: () => void
  tab: FactoryTabBrief
  extraOutputKeys: string[]
  customAggModes: Record<string, AggregationMode>
  onSetOutputAggMode: (outputKey: string, mode: AggregationMode) => void
  settings: TabViewSettings
  onUpdateSettings: (updater: (prev: TabViewSettings) => TabViewSettings) => void
  onResetAll: () => void
}

const INPUT_TYPE_LABEL: Record<string, string> = {
  number: 'عددی',
  text: 'متنی',
  select: 'انتخابی',
}

export default function TabViewSettingsModal({
  open,
  onClose,
  tab,
  extraOutputKeys,
  customAggModes,
  onSetOutputAggMode,
  settings,
  onUpdateSettings,
  onResetAll,
}: TabViewSettingsModalProps) {
  const [section, setSection] = useState<SettingsSectionTab>('summary')

  const outputDefs = tab.outputs || []
  const inputDefs = tab.inputs || []
  const numericInputs = useMemo(
    () => inputDefs.filter((i) => i.input_type === 'number'),
    [inputDefs],
  )

  const allOutputItems = useMemo(() => {
    const map = new Map<string, { key: string; name: string; unit: string }>()
    for (const o of outputDefs) {
      map.set(o.key, { key: o.key, name: o.name, unit: o.unit || '' })
    }
    for (const k of extraOutputKeys) {
      if (!map.has(k)) {
        map.set(k, { key: k, name: k, unit: '' })
      }
    }
    return Array.from(map.values())
  }, [outputDefs, extraOutputKeys])

  const allInputKeys = useMemo(() => inputDefs.map((i) => i.key), [inputDefs])
  const allOutputKeys = useMemo(() => allOutputItems.map((o) => o.key), [allOutputItems])

  const isInputVisible = (key: string) =>
    settings.visibleInputs === null || settings.visibleInputs.includes(key)

  const isOutputVisible = (key: string) =>
    settings.visibleOutputs === null || settings.visibleOutputs.includes(key)

  const toggleVisibleInput = (key: string) => {
    onUpdateSettings((prev) => {
      const current = prev.visibleInputs === null ? [...allInputKeys] : [...prev.visibleInputs]
      const exists = current.includes(key)
      const next = exists ? current.filter((k) => k !== key) : [...current, key]
      // Keep original order from allInputKeys
      const ordered = allInputKeys.filter((k) => next.includes(k))
      return { ...prev, visibleInputs: ordered.length === allInputKeys.length ? null : ordered }
    })
  }

  const toggleVisibleOutput = (key: string) => {
    onUpdateSettings((prev) => {
      const current = prev.visibleOutputs === null ? [...allOutputKeys] : [...prev.visibleOutputs]
      const exists = current.includes(key)
      const next = exists ? current.filter((k) => k !== key) : [...current, key]
      const ordered = allOutputKeys.filter((k) => next.includes(k))
      return { ...prev, visibleOutputs: ordered.length === allOutputKeys.length ? null : ordered }
    })
  }

  const setInputAggMode = (inputKey: string, mode: AggregationMode) => {
    onUpdateSettings((prev) => ({
      ...prev,
      inputAggModes: { ...prev.inputAggModes, [inputKey]: mode },
    }))
  }

  const lineMode = tab.line_mode ?? (tab.require_line ? 'required' : 'optional')
  const contractorMode = tab.contractor_mode ?? (tab.contractor_required ? 'required' : 'optional')
  const hourMode = tab.hour_mode ?? (tab.record_type === 'daily' ? 'required' : 'disabled')

  const visibleInputCount =
    settings.visibleInputs === null ? allInputKeys.length : settings.visibleInputs.length
  const visibleOutputCount =
    settings.visibleOutputs === null ? allOutputKeys.length : settings.visibleOutputs.length

  const activeSummaryCount =
    allOutputItems.filter(
      (o) => (customAggModes[o.key] || getDefaultAggMode(o.key, o.name, o.unit)) !== 'none',
    ).length +
    numericInputs.filter((i) => (settings.inputAggModes[i.key] || 'none') !== 'none').length

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تنظیمات نمایش و خلاصه رکوردها"
      subtitle={`سفارشی‌سازی جدول، ستون‌ها و خلاصه آماری برای تب «${tab.name}»`}
      size="xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            className="btn-ghost text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 flex items-center gap-1.5"
            onClick={onResetAll}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>بازنشانی همه به پیش‌فرض</span>
          </button>
          <button type="button" className="btn-primary !px-5" onClick={onClose}>
            <Check className="h-4 w-4" />
            <span>تأیید و بستن</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1.5 rounded-2xl bg-slate-100 p-1.5 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setSection('summary')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
              section === 'summary'
                ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Sigma className="h-4 w-4" />
            <span>فیلدهای خلاصه و تجمیع</span>
            <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
              {activeSummaryCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSection('columns')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
              section === 'columns'
                ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Columns3 className="h-4 w-4" />
            <span>ستون‌ها و فیلدهای هر ردیف</span>
            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700 dark:bg-slate-700 dark:text-slate-300">
              {visibleInputCount + visibleOutputCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSection('layout')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
              section === 'layout'
                ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-900 dark:text-brand-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>چیدمان و تنظیمات صفحه</span>
          </button>
        </div>

        {/* Section 1: Summary & Aggregations */}
        {section === 'summary' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50/70 p-3 text-xs text-brand-900 dark:border-brand-900/50 dark:bg-brand-950/30 dark:text-brand-200">
              <div>
                <p className="font-bold">انتخاب داده‌های خلاصه در نوار بالا و ردیف روزانه</p>
                <p className="mt-0.5 opacity-85">
                  تعیین کنید کدام خروجی‌ها و ورودی‌های عددی (مثل تعداد) در خلاصه روزانه و نوار آماری بالای جدول محاسبه و نمایش داده شوند.
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-white px-3 py-1.5 font-bold shadow-2xs ring-1 ring-brand-200 dark:bg-slate-900 dark:ring-brand-800">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={settings.showTopSummaryBar}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({ ...p, showTopSummaryBar: e.target.checked }))
                  }
                />
                <span>نمایش نوار خلاصه بالای جدول</span>
              </label>
            </div>

            {/* Outputs Summary */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  خروجی‌های محاسباتی ({allOutputItems.length})
                </h4>
              </div>
              {allOutputItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ink-200 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
                  خروجی‌ای برای این تب تعریف نشده است.
                </div>
              ) : (
                <div className="max-h-[230px] space-y-2 overflow-y-auto pr-1">
                  {allOutputItems.map((item) => {
                    const defaultMode = getDefaultAggMode(item.key, item.name, item.unit)
                    const currentMode = customAggModes[item.key] || defaultMode
                    const isCustom = Boolean(
                      customAggModes[item.key] && customAggModes[item.key] !== defaultMode,
                    )
                    return (
                      <div
                        key={item.key}
                        className="flex flex-col gap-2 rounded-xl border border-ink-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-ink-800 dark:text-slate-100">
                            {item.name}
                          </span>
                          {item.unit && (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {item.unit}
                            </span>
                          )}
                          {isCustom && (
                            <span className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                              سفارشی
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {AGGREGATION_MODES.map((m) => {
                            const Icon = m.icon
                            const active = currentMode === m.key
                            return (
                              <button
                                key={m.key}
                                type="button"
                                onClick={() => onSetOutputAggMode(item.key, m.key)}
                                title={m.description}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                                  active
                                    ? m.activeClass
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                }`}
                              >
                                <Icon className="h-3 w-3" />
                                <span>{m.shortLabel}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Numeric Inputs Summary */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  فیلدهای ورودی عددی ({numericInputs.length})
                </h4>
                {numericInputs.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                      onClick={() => {
                        const next: Record<string, AggregationMode> = {}
                        numericInputs.forEach((i) => {
                          next[i.key] = 'sum'
                        })
                        onUpdateSettings((p) => ({ ...p, inputAggModes: next }))
                      }}
                    >
                      مجموع همه ورودی‌های عددی
                    </button>
                    <button
                      type="button"
                      className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      onClick={() => onUpdateSettings((p) => ({ ...p, inputAggModes: {} }))}
                    >
                      مخفی کردن همه
                    </button>
                  </div>
                )}
              </div>
              {numericInputs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ink-200 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
                  فیلد ورودی عددی برای خلاصه‌سازی در این تب تعریف نشده است.
                </div>
              ) : (
                <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1">
                  {numericInputs.map((inp) => {
                    const currentMode = settings.inputAggModes[inp.key] || 'none'
                    return (
                      <div
                        key={inp.key}
                        className="flex flex-col gap-2 rounded-xl border border-ink-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-ink-800 dark:text-slate-100">
                            {inp.name}
                          </span>
                          {inp.unit && (
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {inp.unit}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-400">{inp.key}</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {AGGREGATION_MODES.map((m) => {
                            const Icon = m.icon
                            const active = currentMode === m.key
                            return (
                              <button
                                key={m.key}
                                type="button"
                                onClick={() => setInputAggMode(inp.key, m.key)}
                                title={m.description}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                                  active
                                    ? m.activeClass
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                }`}
                              >
                                <Icon className="h-3 w-3" />
                                <span>{m.shortLabel}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Section 2: Visible Columns & Fields per Row */}
        {section === 'columns' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
              تعیین کنید کدام فیلدهای ورودی، خروجی و اطلاعات پایه در هر ردیف رکورد (هم در حالت دسته‌بندی روزانه و هم در جدول کامل) نمایش داده شوند.
            </div>

            {/* Inputs Checklist */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  فیلدهای ورودی رکورد ({visibleInputCount} از {allInputKeys.length})
                </h4>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300"
                    onClick={() => onUpdateSettings((p) => ({ ...p, visibleInputs: null }))}
                  >
                    نمایش همه ورودی‌ها
                  </button>
                  <button
                    type="button"
                    className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    onClick={() => onUpdateSettings((p) => ({ ...p, visibleInputs: [] }))}
                  >
                    عدم نمایش ورودی‌ها
                  </button>
                </div>
              </div>
              {inputDefs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ink-200 p-4 text-center text-xs text-slate-400 dark:border-slate-700">
                  ورودی‌ای تعریف نشده است.
                </div>
              ) : (
                <div className="grid max-h-[210px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {inputDefs.map((inp) => {
                    const checked = isInputVisible(inp.key)
                    return (
                      <label
                        key={inp.key}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 text-xs transition ${
                          checked
                            ? 'border-brand-300 bg-brand-50/40 dark:border-brand-700 dark:bg-brand-950/20'
                            : 'border-ink-200 bg-white opacity-75 hover:opacity-100 dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-brand-600"
                            checked={checked}
                            onChange={() => toggleVisibleInput(inp.key)}
                          />
                          <div className="min-w-0">
                            <div className="truncate font-bold text-ink-800 dark:text-slate-100">
                              {inp.name}
                            </div>
                            <div className="flex items-center gap-1 text-[10px] text-slate-400">
                              <span>{INPUT_TYPE_LABEL[inp.input_type] || inp.input_type}</span>
                              {inp.unit && <span>• {inp.unit}</span>}
                            </div>
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Outputs Checklist */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  فیلدهای خروجی و محاسبه‌شده ({visibleOutputCount} از {allOutputKeys.length})
                </h4>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="rounded-lg bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300"
                    onClick={() => onUpdateSettings((p) => ({ ...p, visibleOutputs: null }))}
                  >
                    نمایش همه خروجی‌ها
                  </button>
                  <button
                    type="button"
                    className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    onClick={() => onUpdateSettings((p) => ({ ...p, visibleOutputs: [] }))}
                  >
                    مخفی کردن خروجی‌ها
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {allOutputItems.map((out) => {
                  const checked = isOutputVisible(out.key)
                  return (
                    <label
                      key={out.key}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2.5 text-xs transition ${
                        checked
                          ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                          : 'border-ink-200 bg-white opacity-75 hover:opacity-100 dark:border-slate-700 dark:bg-slate-900'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-emerald-600"
                        checked={checked}
                        onChange={() => toggleVisibleOutput(out.key)}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-bold text-ink-800 dark:text-slate-100">
                          {out.name}
                        </div>
                        {out.unit && <div className="text-[10px] text-slate-400">{out.unit}</div>}
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>

            {/* Metadata & Extras */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                اطلاعات تکمیلی ردیف
              </h4>
              <div className="flex flex-wrap gap-2">
                {hourMode !== 'disabled' && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-brand-600"
                      checked={settings.visibleMeta.hour}
                      onChange={(e) =>
                        onUpdateSettings((p) => ({
                          ...p,
                          visibleMeta: { ...p.visibleMeta, hour: e.target.checked },
                        }))
                      }
                    />
                    <span>ستون ساعت</span>
                  </label>
                )}
                {lineMode !== 'disabled' && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-brand-600"
                      checked={settings.visibleMeta.line}
                      onChange={(e) =>
                        onUpdateSettings((p) => ({
                          ...p,
                          visibleMeta: { ...p.visibleMeta, line: e.target.checked },
                        }))
                      }
                    />
                    <span>ستون خط تولید</span>
                  </label>
                )}
                {contractorMode !== 'disabled' && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-brand-600"
                      checked={settings.visibleMeta.contractor}
                      onChange={(e) =>
                        onUpdateSettings((p) => ({
                          ...p,
                          visibleMeta: { ...p.visibleMeta, contractor: e.target.checked },
                        }))
                      }
                    />
                    <span>ستون پیمانکار</span>
                  </label>
                )}
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={settings.showNoteInRow}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({ ...p, showNoteInRow: e.target.checked }))
                    }
                  />
                  <span>یادداشت / توضیحات ردیف</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={settings.showLinkedInRow}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({ ...p, showLinkedInRow: e.target.checked }))
                    }
                  />
                  <span>رکوردهای متصل</span>
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Section 3: Layout, Pagination & Page Behavior */}
        {section === 'layout' && (
          <div className="space-y-4">
            {/* View Mode */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                نحوه چیدمان جدول رکوردها
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onUpdateSettings((p) => ({ ...p, viewMode: 'grouped' }))}
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 text-right transition ${
                    settings.viewMode === 'grouped'
                      ? 'border-brand-500 bg-brand-50/70 ring-2 ring-brand-500/20 dark:border-brand-500 dark:bg-brand-950/30'
                      : 'border-ink-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-300">
                    <LayoutList className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-ink-800 dark:text-slate-100">
                      دسته‌بندی‌شده بر اساس روز
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      رکوردهای هر روز زیر یک سطر خلاصه با مجموع/میانگین روزانه جمع می‌شوند و قابل باز و بسته شدن هستند.
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings((p) => ({ ...p, viewMode: 'flat' }))}
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 text-right transition ${
                    settings.viewMode === 'flat'
                      ? 'border-brand-500 bg-brand-50/70 ring-2 ring-brand-500/20 dark:border-brand-500 dark:bg-brand-950/30'
                      : 'border-ink-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                    <Table2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-ink-800 dark:text-slate-100">
                      جدول کامل ستونی (مشابه اکسل)
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      هر فیلد ورودی و خروجی انتخاب‌شده به صورت یک ستون مجزا نمایش داده می‌شود؛ مناسب بررسی سریع ردیف‌ها.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Default Expand (Grouped mode) */}
            {settings.viewMode === 'grouped' && (
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  وضعیت پیش‌فرض باز/بسته بودن روزها هنگام ورود به صفحه
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    { key: 'all_open' as const, label: 'همه روزها باز باشند', icon: ChevronDown },
                    { key: 'first_open' as const, label: 'فقط اولین روز باز باشد', icon: ChevronDown },
                    { key: 'all_closed' as const, label: 'همه روزها بسته باشند (فقط خلاصه)', icon: ChevronUp },
                  ].map((opt) => {
                    const Icon = opt.icon
                    const active = settings.defaultExpand === opt.key
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() =>
                          onUpdateSettings((p) => ({ ...p, defaultExpand: opt.key }))
                        }
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                          active
                            ? 'border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-300'
                            : 'border-ink-200 bg-white text-ink-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Page Size & Sort Order */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  تعداد روز در هر صفحه
                </h4>
                <div className="flex gap-2">
                  {([30, 60, 100, 200] as DaysPerPageSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onUpdateSettings((p) => ({ ...p, daysPerPage: sz }))}
                      className={`flex-1 rounded-xl border py-2 text-xs font-extrabold transition ${
                        settings.daysPerPage === sz
                          ? 'border-brand-500 bg-brand-600 text-white shadow-xs'
                          : 'border-ink-200 bg-white text-ink-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {sz} روز
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-ink-700 dark:text-slate-200">
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  <span>ترتیب مرتب‌سازی</span>
                </h4>
                <select
                  className="input !py-2 text-xs font-bold"
                  value={settings.sortOrder}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({
                      ...p,
                      sortOrder: e.target.value as RecordsSortOrder,
                    }))
                  }
                >
                  <option value="date_desc">جدیدترین تاریخ ابتدا (نزولی)</option>
                  <option value="date_asc">قدیمی‌ترین تاریخ ابتدا (صعودی)</option>
                  <option value="created_desc">آخرین رکوردهای ثبت‌شده ابتدا</option>
                </select>
              </div>
            </div>

            {/* Extra UI Toggles */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                ابزارهای صفحه
              </h4>
              <div className="flex flex-wrap gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={settings.showTopSummaryBar}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({ ...p, showTopSummaryBar: e.target.checked }))
                    }
                  />
                  <span>نمایش کارت‌های خلاصه آماری بالای جدول</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={settings.showSearchBox}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({ ...p, showSearchBox: e.target.checked }))
                    }
                  />
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <span>نمایش جستجوی سریع در رکوردهای صفحه</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
