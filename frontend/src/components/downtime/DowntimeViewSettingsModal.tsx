import { useState } from 'react'
import {
  ArrowUpDown,
  Check,
  Columns3,
  LayoutList,
  RotateCcw,
  Search,
  Sigma,
  SlidersHorizontal,
  Table2,
} from 'lucide-react'
import Modal from '../ui/Modal'
import type { SortDir, SortKey } from '../../features/reports/reportFilters'

export type DowntimeViewMode = 'grouped' | 'flat'
export type DowntimeExpandMode = 'all_open' | 'first_open' | 'all_closed'
export type DowntimeAggMode = 'sum' | 'avg' | 'max' | 'min'

export type DowntimeColumnKey =
  | 'date'
  | 'line'
  | 'shift'
  | 'device'
  | 'failure_cause'
  | 'downtime_hours'
  | 'runtime_hours'
  | 'efficiency'
  | 'failure_description'
  | 'repair_description'

export interface DowntimeViewSettings {
  viewMode: DowntimeViewMode
  defaultExpand: DowntimeExpandMode
  itemsPerPage: number
  sortKey: SortKey
  sortDir: SortDir
  showTopSummaryBar: boolean
  showSearchBox: boolean
  showNotesInGroup: boolean
  visibleColumns: DowntimeColumnKey[]
  summaryModes: {
    downtime: DowntimeAggMode
    runtime: DowntimeAggMode
    efficiency: DowntimeAggMode
  }
}

export const DOWNTIME_COLUMNS: { key: DowntimeColumnKey; label: string }[] = [
  { key: 'date', label: 'تاریخ' },
  { key: 'line', label: 'خط تولید' },
  { key: 'shift', label: 'شیفت' },
  { key: 'device', label: 'دستگاه' },
  { key: 'failure_cause', label: 'علت خرابی' },
  { key: 'downtime_hours', label: 'مدت توقف' },
  { key: 'runtime_hours', label: 'کارکرد مفید' },
  { key: 'efficiency', label: 'راندمان' },
  { key: 'failure_description', label: 'توضیحات خرابی' },
  { key: 'repair_description', label: 'اقدامات / تعمیرات' },
]

export const DEFAULT_DOWNTIME_VIEW_SETTINGS: DowntimeViewSettings = {
  viewMode: 'grouped',
  defaultExpand: 'all_open',
  itemsPerPage: 25,
  sortKey: 'date',
  sortDir: 'desc',
  showTopSummaryBar: true,
  showSearchBox: true,
  showNotesInGroup: true,
  visibleColumns: DOWNTIME_COLUMNS.map((c) => c.key),
  summaryModes: {
    downtime: 'sum',
    runtime: 'sum',
    efficiency: 'avg',
  },
}

export function loadDowntimeViewSettings(scopeKey?: number | string | null): DowntimeViewSettings {
  const key = `downtime_view_settings_${scopeKey ?? 'default'}`
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { ...DEFAULT_DOWNTIME_VIEW_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<DowntimeViewSettings>
    return {
      ...DEFAULT_DOWNTIME_VIEW_SETTINGS,
      ...parsed,
      visibleColumns: Array.isArray(parsed.visibleColumns) && parsed.visibleColumns.length
        ? parsed.visibleColumns
        : [...DEFAULT_DOWNTIME_VIEW_SETTINGS.visibleColumns],
      summaryModes: {
        ...DEFAULT_DOWNTIME_VIEW_SETTINGS.summaryModes,
        ...(parsed.summaryModes || {}),
      },
    }
  } catch {
    return { ...DEFAULT_DOWNTIME_VIEW_SETTINGS }
  }
}

export function saveDowntimeViewSettings(
  scopeKey: number | string | null | undefined,
  settings: DowntimeViewSettings,
): void {
  const key = `downtime_view_settings_${scopeKey ?? 'default'}`
  try {
    localStorage.setItem(key, JSON.stringify(settings))
  } catch (e) {
    console.error(e)
  }
}

export const DOWNTIME_AGG_LABEL: Record<DowntimeAggMode, string> = {
  sum: 'مجموع',
  avg: 'میانگین',
  max: 'بیشینه',
  min: 'کمینه',
}

type Section = 'layout' | 'columns' | 'summary'

export default function DowntimeViewSettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onResetAll,
}: {
  open: boolean
  onClose: () => void
  settings: DowntimeViewSettings
  onUpdateSettings: (updater: (prev: DowntimeViewSettings) => DowntimeViewSettings) => void
  onResetAll: () => void
}) {
  const [section, setSection] = useState<Section>('layout')

  const toggleColumn = (key: DowntimeColumnKey) => {
    onUpdateSettings((prev) => {
      const exists = prev.visibleColumns.includes(key)
      if (exists && prev.visibleColumns.length <= 2) return prev
      const next = exists
        ? prev.visibleColumns.filter((k) => k !== key)
        : DOWNTIME_COLUMNS.map((c) => c.key).filter((k) => prev.visibleColumns.includes(k) || k === key)
      return { ...prev, visibleColumns: next }
    })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تنظیمات نمایش و خلاصه توقفات تولید"
      subtitle="شخصی‌سازی چیدمان جدول، ستون‌های قابل نمایش و کارت‌های آماری"
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between">
          <button
            type="button"
            className="btn-ghost !text-rose-600 text-xs font-bold flex items-center gap-1"
            onClick={onResetAll}
          >
            <RotateCcw className="h-3.5 w-3.5" /> بازنشانی پیش‌فرض
          </button>
          <button type="button" className="btn-primary text-xs font-bold" onClick={onClose}>
            تأیید و بستن
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { key: 'layout' as const, label: 'نحوه نمایش و صفحه‌بندی', icon: SlidersHorizontal },
            { key: 'columns' as const, label: 'ستون‌های جدول', icon: Columns3 },
            { key: 'summary' as const, label: 'کارت‌های خلاصه و محاسبات', icon: Sigma },
          ].map((t) => {
            const Icon = t.icon
            const active = section === t.key
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSection(t.key)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-700 dark:text-brand-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>

        {section === 'layout' && (
          <div className="space-y-4">
            <div>
              <label className="label">حالت نمایش لیست توقفات</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onUpdateSettings((p) => ({ ...p, viewMode: 'grouped' }))}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-right transition ${
                    settings.viewMode === 'grouped'
                      ? 'border-brand-500 bg-brand-50/70 dark:border-brand-700 dark:bg-brand-950/30'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <LayoutList className="h-5 w-5 text-brand-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-ink-800 dark:text-slate-100">روزانه (به تفکیک شیفت)</div>
                    <div className="text-[11px] text-slate-500">گروه‌بندی شیفت‌های هر روز با قابلیت باز و بسته کردن</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings((p) => ({ ...p, viewMode: 'flat' }))}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-right transition ${
                    settings.viewMode === 'flat'
                      ? 'border-brand-500 bg-brand-50/70 dark:border-brand-700 dark:bg-brand-950/30'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <Table2 className="h-5 w-5 text-brand-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-ink-800 dark:text-slate-100">جدول کامل (سبک اکسل)</div>
                    <div className="text-[11px] text-slate-500">نمایش تمام ردیف‌های خرابی در یک جدول ستونی پیوسته</div>
                  </div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="label">تعداد ردیف/شیفت در صفحه</label>
                <select
                  className="input text-xs"
                  value={settings.itemsPerPage}
                  onChange={(e) => onUpdateSettings((p) => ({ ...p, itemsPerPage: Number(e.target.value) }))}
                >
                  {[15, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>{n} مورد</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">مرتب‌سازی پیش‌فرض</label>
                <div className="flex gap-1.5">
                  <select
                    className="input flex-1 text-xs"
                    value={settings.sortKey}
                    onChange={(e) => onUpdateSettings((p) => ({ ...p, sortKey: e.target.value as SortKey }))}
                  >
                    <option value="date">تاریخ</option>
                    <option value="downtime">مدت توقف</option>
                    <option value="runtime">کارکرد مفید</option>
                    <option value="line">خط تولید</option>
                    <option value="efficiency">راندمان</option>
                  </select>
                  <button
                    type="button"
                    className="btn-secondary !h-10 !px-2.5"
                    onClick={() => onUpdateSettings((p) => ({ ...p, sortDir: p.sortDir === 'asc' ? 'desc' : 'asc' }))}
                    title={settings.sortDir === 'asc' ? 'صعودی' : 'نزولی'}
                  >
                    <ArrowUpDown className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div>
                <label className="label">وضعیت باز شدن شیفت‌ها</label>
                <select
                  className="input text-xs"
                  value={settings.defaultExpand}
                  onChange={(e) => onUpdateSettings((p) => ({ ...p, defaultExpand: e.target.value as DowntimeExpandMode }))}
                >
                  <option value="all_open">همه باز باشند</option>
                  <option value="first_open">فقط اولین مورد باز باشد</option>
                  <option value="all_closed">همه بسته باشند</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-ink-700 dark:text-slate-200">
                <span className="flex items-center gap-2"><Sigma className="h-4 w-4 text-brand-600" /> نمایش نوار کارت‌های خلاصه آماری بالای جدول</span>
                <input
                  type="checkbox"
                  checked={settings.showTopSummaryBar}
                  onChange={(e) => onUpdateSettings((p) => ({ ...p, showTopSummaryBar: e.target.checked }))}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-ink-700 dark:text-slate-200">
                <span className="flex items-center gap-2"><Search className="h-4 w-4 text-brand-600" /> نمایش نوار جستجوی پیشرفته در بالای جدول</span>
                <input
                  type="checkbox"
                  checked={settings.showSearchBox}
                  onChange={(e) => onUpdateSettings((p) => ({ ...p, showSearchBox: e.target.checked }))}
                />
              </label>
            </div>
          </div>
        )}

        {section === 'columns' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink-700 dark:text-slate-200">
                انتخاب ستون‌های قابل نمایش ({settings.visibleColumns.length} از {DOWNTIME_COLUMNS.length})
              </span>
              <button
                type="button"
                className="text-xs font-bold text-brand-600 hover:underline"
                onClick={() => onUpdateSettings((p) => ({ ...p, visibleColumns: DOWNTIME_COLUMNS.map((c) => c.key) }))}
              >
                نمایش همه ستون‌ها
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DOWNTIME_COLUMNS.map((col) => {
                const active = settings.visibleColumns.includes(col.key)
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => toggleColumn(col.key)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      active
                        ? 'border-brand-400 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950/40 dark:text-brand-200'
                        : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                    }`}
                  >
                    <span>{col.label}</span>
                    {active && <Check className="h-3.5 w-3.5 text-brand-600" />}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {section === 'summary' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              نحوه محاسبه کارت‌های خلاصه بالای جدول توقفات را انتخاب کنید (روی کارت‌ها نیز می‌توانید کلیک کنید تا سریع تغییر کنند):
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { key: 'downtime' as const, label: 'شاخص مدت توقف' },
                { key: 'runtime' as const, label: 'شاخص کارکرد مفید' },
                { key: 'efficiency' as const, label: 'شاخص راندمان' },
              ].map((item) => (
                <div key={item.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <label className="label">{item.label}</label>
                  <select
                    className="input text-xs"
                    value={settings.summaryModes[item.key]}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({
                        ...p,
                        summaryModes: { ...p.summaryModes, [item.key]: e.target.value as DowntimeAggMode },
                      }))
                    }
                  >
                    {Object.entries(DOWNTIME_AGG_LABEL).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
