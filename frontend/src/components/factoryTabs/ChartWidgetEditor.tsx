import { useMemo, useState } from 'react'
import {
  BarChart3,
  BarChartHorizontal,
  TrendingUp,
  AreaChart as AreaChartIcon,
  PieChart as PieChartIcon,
  CircleDot,
  Layers,
  Plus,
  Trash2,
  SlidersHorizontal,
  Filter,
  ChevronDown,
  ChevronUp,
  Target,
  Database,
  Link2,
  GitMerge,
  TableProperties,
  ListFilter,
} from 'lucide-react'
import FilterRuleEditor, { type FilterFieldOption } from './FilterRuleEditor'
import type { FactoryTabWidget, FilterRule } from '../../types'

export type ChartKind =
  | 'bar'
  | 'horizontal_bar'
  | 'line'
  | 'area'
  | 'composed'
  | 'donut'
  | 'pie'

export type ChartSortMode =
  | 'label_asc'
  | 'label_desc'
  | 'value_desc'
  | 'value_asc'
  | 'count_desc'

export type ChartPaletteKey = 'brand' | 'ocean' | 'emerald' | 'sunset' | 'vivid'

export type ChartSourceMode =
  | 'tab'
  | 'widget_kpi'
  | 'widget_table'
  | 'widget_filtered'
  | 'widget_combine'

export interface ChartSeriesConfig {
  field: string
  stat: string
  label: string
  color: string
  kind: 'bar' | 'line' | 'area'
}

export interface ChartKpiItemConfig {
  widget_id: number
  card_key: string
  label: string
  color: string
}

export interface ChartSourceColConfig {
  col_key: string
  label: string
  color: string
  kind: 'bar' | 'line' | 'area'
}

export interface ChartCombineSourceConfig {
  widget_id: number
  col_key: string
  label: string
  color: string
  kind: 'bar' | 'line' | 'area'
}

export interface ChartConfigState {
  chart: ChartKind
  source_mode: ChartSourceMode
  source_widget_id: number | null
  select_all_cards: boolean
  widget_items: ChartKpiItemConfig[]
  source_columns: ChartSourceColConfig[]
  combine_sources: ChartCombineSourceConfig[]
  group_by: string
  field: string
  series: ChartSeriesConfig[]
  sort: ChartSortMode
  limit: number
  rules: FilterRule[]
  match: 'all' | 'any'
  stacked: boolean
  cumulative: boolean
  show_values: boolean
  show_grid: boolean
  show_legend: boolean
  smooth: boolean
  height: number
  target_value: string
  target_label: string
  color_palette: ChartPaletteKey
}

export const CHART_PALETTES_MAP: Record<ChartPaletteKey, { label: string; colors: string[] }> = {
  brand: {
    label: 'برند معدنکو',
    colors: ['#efa73f', '#0f1821', '#c92127', '#0ea5e9', '#10b981', '#8b5cf6'],
  },
  ocean: {
    label: 'اقیانوسی',
    colors: ['#0284c7', '#0ea5e9', '#14b8a6', '#6366f1', '#0f766e', '#38bdf8'],
  },
  emerald: {
    label: 'زمردی',
    colors: ['#059669', '#10b981', '#84cc16', '#0d9488', '#15803d', '#34d399'],
  },
  sunset: {
    label: 'گرم صنعتی',
    colors: ['#ea580c', '#f59e0b', '#dc2626', '#d97706', '#9333ea', '#ec4899'],
  },
  vivid: {
    label: 'رنگارنگ',
    colors: ['#2563eb', '#16a34a', '#ea580c', '#9333ea', '#e11d48', '#0891b2'],
  },
}

const CHART_TYPE_CARDS: { value: ChartKind; label: string; desc: string; icon: typeof BarChart3 }[] = [
  { value: 'bar', label: 'میله‌ای', desc: 'مقایسه مقادیر', icon: BarChart3 },
  { value: 'horizontal_bar', label: 'میله‌ای افقی', desc: 'عالی برای نام‌های طولانی', icon: BarChartHorizontal },
  { value: 'line', label: 'خطی', desc: 'روند تغییرات زمانی', icon: TrendingUp },
  { value: 'area', label: 'مساحتی', desc: 'روند با حجم زیر منحنی', icon: AreaChartIcon },
  { value: 'composed', label: 'ترکیبی', desc: 'میله + خط هم‌زمان', icon: Layers },
  { value: 'donut', label: 'دوناتی', desc: 'سهم درصدی + جمع کل', icon: CircleDot },
  { value: 'pie', label: 'دایره‌ای', desc: 'توزیع سهم بخش‌ها', icon: PieChartIcon },
]

const SOURCE_MODE_CARDS: { value: ChartSourceMode; label: string; desc: string; icon: typeof Database }[] = [
  { value: 'tab', label: 'رکوردهای تب', desc: 'مستقیم از داده‌های همین تب', icon: Database },
  { value: 'widget_kpi', label: 'از ویجت‌های KPI', desc: 'مقایسه کارت‌های ۱ یا چند KPI', icon: Link2 },
  { value: 'widget_table', label: 'از ویجت جدول', desc: 'رسم مستقیم از جدول گروه‌بندی/آماری', icon: TableProperties },
  { value: 'widget_filtered', label: 'از لیست فیلترشده', desc: 'نمودار روی داده‌های یک لیست فیلترشده', icon: ListFilter },
  { value: 'widget_combine', label: 'ترکیب چند ویجت', desc: 'ادغام چند جدول/نمودار روی یک محور', icon: GitMerge },
]

const GROUP_OPTIONS: { value: string; label: string }[] = [
  { value: 'date', label: 'تاریخ (روزانه)' },
  { value: 'week', label: 'هفته' },
  { value: 'month', label: 'ماه' },
  { value: 'hour', label: 'ساعت ثبت' },
  { value: 'line', label: 'خط تولید' },
  { value: 'contractor', label: 'پیمانکار' },
  { value: 'field_value', label: 'مقدار یک فیلد (مثلاً نام جنس / دستگاه)' },
]

const AGG_OPTIONS: { value: string; label: string }[] = [
  { value: 'sum', label: 'جمع کل' },
  { value: 'avg', label: 'میانگین' },
  { value: 'max', label: 'بیشینه (Max)' },
  { value: 'min', label: 'کمینه (Min)' },
  { value: 'count', label: 'تعداد مقدار' },
]

const STAT_FA: Record<string, string> = {
  sum: 'جمع کل',
  avg: 'میانگین',
  min: 'کمینه',
  max: 'بیشینه',
  count: 'تعداد',
}

function getWidgetColumnOptions(
  w: FactoryTabWidget | undefined,
  refLabelMap: Map<string, string>,
): { key: string; label: string }[] {
  if (!w) return []
  const cfg = (w.config || {}) as Record<string, unknown>
  if (w.widget_type === 'group_table') {
    const out: { key: string; label: string }[] = [{ key: 'count', label: 'تعداد رکورد' }]
    const fields = Array.isArray(cfg.fields) ? (cfg.fields as string[]) : []
    const stats = Array.isArray(cfg.stats) ? (cfg.stats as string[]) : ['sum', 'avg']
    fields.forEach((f) => {
      const fLbl = refLabelMap.get(f) || f
      stats.forEach((s) => {
        out.push({ key: `${f}__${s}`, label: `${fLbl} (${STAT_FA[s] || s})` })
      })
    })
    return out
  }
  if (w.widget_type === 'stat_table') {
    const stats = Array.isArray(cfg.stats) ? (cfg.stats as string[]) : ['sum', 'avg']
    return stats.map((s) => ({ key: s, label: STAT_FA[s] || s }))
  }
  if (w.widget_type === 'chart') {
    const series = Array.isArray(cfg.series) ? (cfg.series as Record<string, unknown>[]) : []
    if (series.length > 0) {
      return series.map((s, idx) => ({
        key: `s${idx}`,
        label: String(s.label || refLabelMap.get(String(s.field || '')) || `سری ${idx + 1}`),
      }))
    }
    return [{ key: 'value', label: 'مقدار اصلی نمودار' }]
  }
  return []
}

function getKpiCards(w: FactoryTabWidget): { key: string; label: string }[] {
  const cfg = (w.config || {}) as Record<string, unknown>
  const cards = Array.isArray(cfg.cards) ? (cfg.cards as Record<string, unknown>[]) : []
  return cards.map((c, idx) => ({
    key: String(c.key || `k${idx + 1}`),
    label: String(c.label || c.key || `کارت ${idx + 1}`),
  }))
}

export function makeDefaultChartConfig(firstNumericRef = ''): ChartConfigState {
  return {
    chart: 'bar',
    source_mode: 'tab',
    source_widget_id: null,
    select_all_cards: false,
    widget_items: [],
    source_columns: [],
    combine_sources: [],
    group_by: 'date',
    field: '',
    series: [
      {
        field: firstNumericRef || '__count__',
        stat: 'sum',
        label: '',
        color: '',
        kind: 'bar',
      },
    ],
    sort: 'label_asc',
    limit: 24,
    rules: [],
    match: 'all',
    stacked: false,
    cumulative: false,
    show_values: false,
    show_grid: true,
    show_legend: true,
    smooth: true,
    height: 320,
    target_value: '',
    target_label: '',
    color_palette: 'brand',
  }
}

export function hydrateChartConfig(c: Record<string, unknown>, firstNumericRef = ''): ChartConfigState {
  const base = makeDefaultChartConfig(firstNumericRef)
  const rawSeries = Array.isArray(c.series) ? (c.series as Record<string, unknown>[]) : []
  let series: ChartSeriesConfig[]
  if (rawSeries.length > 0) {
    series = rawSeries.map((s, idx) => ({
      field: String(s.field ?? '__count__'),
      stat: String(s.stat ?? 'sum'),
      label: String(s.label ?? ''),
      color: String(s.color ?? ''),
      kind: (s.kind === 'line' || s.kind === 'area' ? s.kind : idx > 0 && c.chart === 'composed' ? 'line' : 'bar'),
    }))
  } else if (c.value && typeof c.value === 'object') {
    const v = c.value as { field?: string; stat?: string }
    series = [{ field: v.field || firstNumericRef || '__count__', stat: v.stat || 'sum', label: '', color: '', kind: 'bar' }]
  } else {
    series = [{ field: '__count__', stat: 'count', label: '', color: '', kind: 'bar' }]
  }

  const sourceMode = (
    ['tab', 'widget_kpi', 'widget_table', 'widget_filtered', 'widget_combine'].includes(String(c.source_mode))
      ? String(c.source_mode)
      : 'tab'
  ) as ChartSourceMode

  return {
    chart: (CHART_TYPE_CARDS.some((k) => k.value === c.chart) ? c.chart : 'bar') as ChartKind,
    source_mode: sourceMode,
    source_widget_id: typeof c.source_widget_id === 'number' ? c.source_widget_id : null,
    select_all_cards: Boolean(c.select_all_cards),
    widget_items: Array.isArray(c.widget_items)
      ? (c.widget_items as Record<string, unknown>[]).map((it) => ({
          widget_id: Number(it.widget_id) || 0,
          card_key: String(it.card_key || ''),
          label: String(it.label || ''),
          color: String(it.color || ''),
        }))
      : [],
    source_columns: Array.isArray(c.source_columns)
      ? (c.source_columns as Record<string, unknown>[]).map((it) => ({
          col_key: String(it.col_key || ''),
          label: String(it.label || ''),
          color: String(it.color || ''),
          kind: (it.kind === 'line' || it.kind === 'area' ? it.kind : 'bar'),
        }))
      : [],
    combine_sources: Array.isArray(c.combine_sources)
      ? (c.combine_sources as Record<string, unknown>[]).map((it) => ({
          widget_id: Number(it.widget_id) || 0,
          col_key: String(it.col_key || ''),
          label: String(it.label || ''),
          color: String(it.color || ''),
          kind: (it.kind === 'line' || it.kind === 'area' ? it.kind : 'bar'),
        }))
      : [],
    group_by: String(c.group_by && c.group_by !== 'custom' ? c.group_by : base.group_by),
    field: String(c.field ?? ''),
    series,
    sort: (['label_asc', 'label_desc', 'value_desc', 'value_asc', 'count_desc'].includes(String(c.sort))
      ? String(c.sort)
      : 'label_asc') as ChartSortMode,
    limit: typeof c.limit === 'number' ? c.limit : 24,
    rules: Array.isArray(c.rules) ? (c.rules as FilterRule[]) : [],
    match: c.match === 'any' ? 'any' : 'all',
    stacked: Boolean(c.stacked),
    cumulative: Boolean(c.cumulative),
    show_values: Boolean(c.show_values),
    show_grid: c.show_grid !== false,
    show_legend: c.show_legend !== false,
    smooth: c.smooth !== false,
    height: typeof c.height === 'number' ? c.height : 320,
    target_value: c.target_value !== undefined && c.target_value !== null ? String(c.target_value) : '',
    target_label: String(c.target_label ?? ''),
    color_palette: (['brand', 'ocean', 'emerald', 'sunset', 'vivid'].includes(String(c.color_palette))
      ? String(c.color_palette)
      : 'brand') as ChartPaletteKey,
  }
}

export function serializeChartConfig(state: ChartConfigState): Record<string, unknown> {
  const first = state.series[0]
  const value =
    !first || first.field === '__count__'
      ? 'count'
      : { field: first.field, stat: first.stat }
  const targetNum = state.target_value.trim() === '' ? null : Number(state.target_value.trim())
  return {
    chart: state.chart,
    source_mode: state.source_mode,
    source_widget_id: state.source_widget_id,
    select_all_cards: state.select_all_cards,
    widget_items: state.widget_items.filter((i) => i.widget_id > 0 && i.card_key),
    source_columns: state.source_columns.filter((c) => c.col_key),
    combine_sources: state.combine_sources.filter((s) => s.widget_id > 0),
    group_by: state.group_by,
    field: state.group_by === 'field_value' ? state.field : null,
    value,
    series: state.series.map((s) => ({
      field: s.field,
      stat: s.field === '__count__' ? 'count' : s.stat,
      label: s.label.trim(),
      color: s.color.trim(),
      kind: s.kind,
    })),
    sort: state.sort,
    limit: Math.max(1, Math.min(200, Number(state.limit) || 24)),
    rules: state.rules,
    match: state.match,
    stacked: state.stacked,
    cumulative: state.cumulative,
    show_values: state.show_values,
    show_grid: state.show_grid,
    show_legend: state.show_legend,
    smooth: state.smooth,
    height: state.height,
    target_value: targetNum !== null && !Number.isNaN(targetNum) ? targetNum : null,
    target_label: state.target_label.trim(),
    color_palette: state.color_palette,
  }
}

export default function ChartWidgetEditor({
  value,
  onChange,
  numericRefs,
  catRefs,
  allFilterFields,
  availableWidgets = [],
}: {
  value: ChartConfigState
  onChange: (next: ChartConfigState) => void
  numericRefs: { ref: string; label: string }[]
  catRefs: { ref: string; label: string }[]
  allFilterFields: FilterFieldOption[]
  availableWidgets?: FactoryTabWidget[]
}) {
  const [showFilters, setShowFilters] = useState(value.rules.length > 0)
  const [showDisplay, setShowDisplay] = useState(
    Boolean(value.target_value || value.cumulative || value.stacked || value.show_values || value.color_palette !== 'brand'),
  )

  const patch = (p: Partial<ChartConfigState>) => onChange({ ...value, ...p })
  const paletteColors = CHART_PALETTES_MAP[value.color_palette]?.colors ?? CHART_PALETTES_MAP.brand.colors
  const isRadial = value.chart === 'pie' || value.chart === 'donut'

  const refLabelMap = useMemo(() => new Map(numericRefs.map((r) => [r.ref, r.label])), [numericRefs])
  const kpiWidgets = useMemo(() => availableWidgets.filter((w) => w.widget_type === 'kpi'), [availableWidgets])
  const tableWidgets = useMemo(
    () => availableWidgets.filter((w) => w.widget_type === 'group_table' || w.widget_type === 'stat_table'),
    [availableWidgets],
  )
  const filteredWidgets = useMemo(
    () => availableWidgets.filter((w) => w.widget_type === 'filtered_list'),
    [availableWidgets],
  )
  const combinableWidgets = useMemo(
    () => availableWidgets.filter((w) => ['group_table', 'stat_table', 'chart'].includes(w.widget_type)),
    [availableWidgets],
  )

  const selectedTableWidget = useMemo(
    () => tableWidgets.find((w) => w.id === value.source_widget_id),
    [tableWidgets, value.source_widget_id],
  )
  const selectedTableCols = useMemo(
    () => getWidgetColumnOptions(selectedTableWidget, refLabelMap),
    [selectedTableWidget, refLabelMap],
  )

  const updateSeries = (idx: number, p: Partial<ChartSeriesConfig>) => {
    patch({ series: value.series.map((s, i) => (i === idx ? { ...s, ...p } : s)) })
  }

  const addSeries = () => {
    if (value.series.length >= 6) return
    const used = new Set(value.series.map((s) => s.field))
    const nextRef = numericRefs.find((r) => !used.has(r.ref))?.ref ?? numericRefs[0]?.ref ?? '__count__'
    const nextColor = paletteColors[value.series.length % paletteColors.length]
    patch({
      series: [
        ...value.series,
        {
          field: nextRef,
          stat: 'sum',
          label: '',
          color: nextColor,
          kind: value.chart === 'composed' ? 'line' : 'bar',
        },
      ],
    })
  }

  const removeSeries = (idx: number) => {
    if (value.series.length <= 1) return
    patch({ series: value.series.filter((_, i) => i !== idx) })
  }

  const addKpiItem = () => {
    const firstW = kpiWidgets[0]
    if (!firstW) return
    const cards = getKpiCards(firstW)
    const usedKeys = new Set(value.widget_items.filter((i) => i.widget_id === firstW.id).map((i) => i.card_key))
    const nextCard = cards.find((c) => !usedKeys.has(c.key)) ?? cards[0]
    patch({
      select_all_cards: false,
      widget_items: [
        ...value.widget_items,
        {
          widget_id: firstW.id,
          card_key: nextCard?.key ?? 'k1',
          label: '',
          color: paletteColors[value.widget_items.length % paletteColors.length],
        },
      ],
    })
  }

  const addCombineSource = () => {
    if (value.combine_sources.length >= 6) return
    const nextW = combinableWidgets[value.combine_sources.length % Math.max(1, combinableWidgets.length)]
    if (!nextW) return
    const cols = getWidgetColumnOptions(nextW, refLabelMap)
    patch({
      combine_sources: [
        ...value.combine_sources,
        {
          widget_id: nextW.id,
          col_key: cols[0]?.key ?? '',
          label: '',
          color: paletteColors[value.combine_sources.length % paletteColors.length],
          kind: value.combine_sources.length > 0 && value.chart === 'composed' ? 'line' : 'bar',
        },
      ],
    })
  }

  const needsTabGrouping = value.source_mode === 'tab' || value.source_mode === 'widget_filtered'

  return (
    <div className="mt-4 space-y-4">
      {/* ۰. منبع داده نمودار (رکوردهای تب یا ارتباط با ویجت‌های دیگر) */}
      <div>
        <label className="label mb-2">منبع داده نمودار (مستقیم یا متصل به سایر ویجت‌ها)</label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {SOURCE_MODE_CARDS.map((card) => {
            const Icon = card.icon
            const active = value.source_mode === card.value
            return (
              <button
                key={card.value}
                type="button"
                onClick={() => {
                  const nextPatch: Partial<ChartConfigState> = { source_mode: card.value }
                  if (card.value === 'widget_kpi' && value.widget_items.length === 0 && !value.select_all_cards && kpiWidgets[0]) {
                    nextPatch.source_widget_id = kpiWidgets[0].id
                    nextPatch.select_all_cards = true
                  } else if (card.value === 'widget_table' && !value.source_widget_id && tableWidgets[0]) {
                    const cols = getWidgetColumnOptions(tableWidgets[0], refLabelMap)
                    nextPatch.source_widget_id = tableWidgets[0].id
                    nextPatch.source_columns = cols.slice(0, 2).map((c, i) => ({
                      col_key: c.key,
                      label: '',
                      color: paletteColors[i % paletteColors.length],
                      kind: 'bar',
                    }))
                  } else if (card.value === 'widget_filtered' && !value.source_widget_id && filteredWidgets[0]) {
                    nextPatch.source_widget_id = filteredWidgets[0].id
                  } else if (card.value === 'widget_combine' && value.combine_sources.length === 0 && combinableWidgets.length > 0) {
                    nextPatch.combine_sources = combinableWidgets.slice(0, 2).map((w, i) => {
                      const cols = getWidgetColumnOptions(w, refLabelMap)
                      return {
                        widget_id: w.id,
                        col_key: cols[0]?.key ?? '',
                        label: '',
                        color: paletteColors[i % paletteColors.length],
                        kind: i > 0 ? 'line' : 'bar',
                      }
                    })
                  }
                  patch(nextPatch)
                }}
                className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-right transition cursor-pointer ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/80 text-indigo-950 ring-1 ring-indigo-400 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-200'
                    : 'border-slate-200 bg-white text-ink-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
                  <span className="text-xs font-extrabold">{card.label}</span>
                </div>
                <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">{card.desc}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ۱. انتخاب بصری نوع نمودار */}
      <div>
        <label className="label mb-2">۱. نوع نمودار</label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {CHART_TYPE_CARDS.map((card) => {
            const Icon = card.icon
            const active = value.chart === card.value
            return (
              <button
                key={card.value}
                type="button"
                onClick={() => patch({ chart: card.value })}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center transition cursor-pointer ${
                  active
                    ? 'border-brand-500 bg-brand-50/80 text-brand-900 ring-1 ring-brand-400 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-200'
                    : 'border-slate-200 bg-white text-ink-600 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400'}`} />
                <span className="text-xs font-extrabold">{card.label}</span>
                <span className="text-[10px] leading-tight text-slate-400 line-clamp-1">{card.desc}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* پیکربندی اختصاصی منبع ویجت KPI */}
      {value.source_mode === 'widget_kpi' && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
              اتصال به ویجت‌های کارت شاخص (KPI)
            </div>
            {kpiWidgets.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    checked={value.select_all_cards}
                    onChange={() =>
                      patch({
                        select_all_cards: true,
                        source_widget_id: value.source_widget_id || kpiWidgets[0].id,
                      })
                    }
                  />
                  همه کارت‌های یک ویجت KPI
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    checked={!value.select_all_cards}
                    onChange={() => {
                      if (value.widget_items.length === 0) addKpiItem()
                      else patch({ select_all_cards: false })
                    }}
                  />
                  انتخاب و ترکیب از چند ویجت KPI
                </label>
              </div>
            )}
          </div>

          {kpiWidgets.length === 0 ? (
            <div className="rounded-lg bg-white/80 p-3 text-xs text-amber-700 dark:bg-slate-900 dark:text-amber-300">
              هنوز هیچ ویجت «کارت شاخص (KPI)» در این گزارش ساخته نشده است. ابتدا یک ویجت KPI بسازید.
            </div>
          ) : value.select_all_cards ? (
            <div>
              <label className="label">انتخاب ویجت KPI مبدا</label>
              <select
                className="input !h-9 text-xs"
                value={value.source_widget_id ?? ''}
                onChange={(e) => patch({ source_widget_id: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">انتخاب کنید...</option>
                {kpiWidgets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title} ({getKpiCards(w).length} کارت)
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-2">
              {value.widget_items.map((item, idx) => {
                const wObj = kpiWidgets.find((w) => w.id === item.widget_id)
                const cards = wObj ? getKpiCards(wObj) : []
                return (
                  <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-4">
                      <label className="label !mb-1 text-[11px]">ویجت KPI</label>
                      <select
                        className="input !h-8 text-xs"
                        value={item.widget_id || ''}
                        onChange={(e) => {
                          const wid = Number(e.target.value)
                          const targetW = kpiWidgets.find((w) => w.id === wid)
                          const firstKey = targetW ? getKpiCards(targetW)[0]?.key ?? 'k1' : ''
                          patch({
                            widget_items: value.widget_items.map((x, i) =>
                              i === idx ? { ...x, widget_id: wid, card_key: firstKey } : x,
                            ),
                          })
                        }}
                      >
                        {kpiWidgets.map((w) => (
                          <option key={w.id} value={w.id}>{w.title}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="label !mb-1 text-[11px]">کارت شاخص</label>
                      <select
                        className="input !h-8 text-xs"
                        value={item.card_key}
                        onChange={(e) =>
                          patch({
                            widget_items: value.widget_items.map((x, i) =>
                              i === idx ? { ...x, card_key: e.target.value } : x,
                            ),
                          })
                        }
                      >
                        {cards.map((c) => (
                          <option key={c.key} value={c.key}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="label !mb-1 text-[11px]">برچسب روی نمودار</label>
                      <input
                        className="input !h-8 text-xs"
                        value={item.label}
                        onChange={(e) =>
                          patch({
                            widget_items: value.widget_items.map((x, i) =>
                              i === idx ? { ...x, label: e.target.value } : x,
                            ),
                          })
                        }
                        placeholder="خودکار (عنوان کارت)"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-between gap-1">
                      <input
                        type="color"
                        value={item.color || paletteColors[idx % paletteColors.length]}
                        onChange={(e) =>
                          patch({
                            widget_items: value.widget_items.map((x, i) =>
                              i === idx ? { ...x, color: e.target.value } : x,
                            ),
                          })
                        }
                        className="h-7 w-9 cursor-pointer rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          patch({ widget_items: value.widget_items.filter((_, i) => i !== idx) })
                        }
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
              <button type="button" onClick={addKpiItem} className="btn-secondary !h-8 !px-3 text-xs font-bold">
                <Plus className="h-3.5 w-3.5" /> افزودن کارت شاخص دیگر
              </button>
            </div>
          )}
        </div>
      )}

      {/* پیکربندی منبع ویجت جدول */}
      {value.source_mode === 'widget_table' && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20 space-y-3">
          <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
            رسم نمودار مستقیم از روی یک ویجت جدول (جدول گروه‌بندی یا آماری)
          </div>
          {tableWidgets.length === 0 ? (
            <div className="rounded-lg bg-white/80 p-3 text-xs text-amber-700 dark:bg-slate-900 dark:text-amber-300">
              هنوز هیچ ویجت جدول گروه‌بندی یا جدول آماری در این گزارش تعریف نشده است.
            </div>
          ) : (
            <>
              <div>
                <label className="label">ویجت جدول مبدا</label>
                <select
                  className="input !h-9 text-xs"
                  value={value.source_widget_id ?? ''}
                  onChange={(e) => {
                    const wid = e.target.value ? Number(e.target.value) : null
                    const wObj = tableWidgets.find((w) => w.id === wid)
                    const cols = getWidgetColumnOptions(wObj, refLabelMap)
                    patch({
                      source_widget_id: wid,
                      source_columns: cols.slice(0, 2).map((c, i) => ({
                        col_key: c.key,
                        label: '',
                        color: paletteColors[i % paletteColors.length],
                        kind: 'bar',
                      })),
                    })
                  }}
                >
                  <option value="">انتخاب کنید...</option>
                  {tableWidgets.map((w) => (
                    <option key={w.id} value={w.id}>{w.title}</option>
                  ))}
                </select>
              </div>
              {selectedTableCols.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="label !mb-0">ستون‌های انتخابی برای رسم روی نمودار</label>
                    {value.source_columns.length < 6 && (
                      <button
                        type="button"
                        onClick={() => {
                          const used = new Set(value.source_columns.map((c) => c.col_key))
                          const next = selectedTableCols.find((c) => !used.has(c.key)) ?? selectedTableCols[0]
                          patch({
                            source_columns: [
                              ...value.source_columns,
                              {
                                col_key: next.key,
                                label: '',
                                color: paletteColors[value.source_columns.length % paletteColors.length],
                                kind: value.chart === 'composed' ? 'line' : 'bar',
                              },
                            ],
                          })
                        }}
                        className="btn-secondary !h-7 !px-2.5 text-[11px] font-bold"
                      >
                        <Plus className="h-3.5 w-3.5" /> افزودن ستون
                      </button>
                    )}
                  </div>
                  {value.source_columns.map((col, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-5">
                        <label className="label !mb-1 text-[11px]">ستون جدول</label>
                        <select
                          className="input !h-8 text-xs"
                          value={col.col_key}
                          onChange={(e) =>
                            patch({
                              source_columns: value.source_columns.map((x, i) =>
                                i === idx ? { ...x, col_key: e.target.value } : x,
                              ),
                            })
                          }
                        >
                          {selectedTableCols.map((c) => (
                            <option key={c.key} value={c.key}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="label !mb-1 text-[11px]">برچسب دلخواه</label>
                        <input
                          className="input !h-8 text-xs"
                          value={col.label}
                          onChange={(e) =>
                            patch({
                              source_columns: value.source_columns.map((x, i) =>
                                i === idx ? { ...x, label: e.target.value } : x,
                              ),
                            })
                          }
                          placeholder="خودکار"
                        />
                      </div>
                      {value.chart === 'composed' && (
                        <div className="sm:col-span-2">
                          <label className="label !mb-1 text-[11px]">شکل</label>
                          <select
                            className="input !h-8 text-xs"
                            value={col.kind}
                            onChange={(e) =>
                              patch({
                                source_columns: value.source_columns.map((x, i) =>
                                  i === idx ? { ...x, kind: e.target.value as 'bar' | 'line' | 'area' } : x,
                                ),
                              })
                            }
                          >
                            <option value="bar">میله</option>
                            <option value="line">خط</option>
                            <option value="area">مساحت</option>
                          </select>
                        </div>
                      )}
                      <div className={`${value.chart === 'composed' ? 'sm:col-span-2' : 'sm:col-span-4'} flex items-center justify-between gap-1`}>
                        <input
                          type="color"
                          value={col.color || paletteColors[idx % paletteColors.length]}
                          onChange={(e) =>
                            patch({
                              source_columns: value.source_columns.map((x, i) =>
                                i === idx ? { ...x, color: e.target.value } : x,
                              ),
                            })
                          }
                          className="h-7 w-9 cursor-pointer rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
                        />
                        {value.source_columns.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              patch({ source_columns: value.source_columns.filter((_, i) => i !== idx) })
                            }
                            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* پیکربندی منبع لیست فیلترشده */}
      {value.source_mode === 'widget_filtered' && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20 space-y-2">
          <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
            رسم نمودار روی خروجی یک ویجت «لیست فیلترشده»
          </div>
          {filteredWidgets.length === 0 ? (
            <div className="rounded-lg bg-white/80 p-3 text-xs text-amber-700 dark:bg-slate-900 dark:text-amber-300">
              هنوز هیچ ویجت «لیست فیلترشده» در این گزارش تعریف نشده است.
            </div>
          ) : (
            <div>
              <label className="label">انتخاب ویجت لیست فیلترشده مبدا</label>
              <select
                className="input !h-9 text-xs"
                value={value.source_widget_id ?? ''}
                onChange={(e) => patch({ source_widget_id: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">انتخاب کنید...</option>
                {filteredWidgets.map((w) => (
                  <option key={w.id} value={w.id}>{w.title}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* پیکربندی ترکیب چند ویجت هم‌محور */}
      {value.source_mode === 'widget_combine' && (
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
                ترکیب و ادغام چند ویجت (جدول گروه‌بندی / نمودار / جدول آماری) روی یک نمودار
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                نقاط ویجت‌ها بر اساس محور مشترک (تاریخ، خط، دسته و ...) به‌صورت خودکار با هم ادغام می‌شوند.
              </div>
            </div>
            {combinableWidgets.length > 0 && value.combine_sources.length < 6 && (
              <button type="button" onClick={addCombineSource} className="btn-secondary !h-8 !px-2.5 text-xs font-bold">
                <Plus className="h-3.5 w-3.5" /> افزودن ویجت منبع
              </button>
            )}
          </div>
          {combinableWidgets.length === 0 ? (
            <div className="rounded-lg bg-white/80 p-3 text-xs text-amber-700 dark:bg-slate-900 dark:text-amber-300">
              برای ترکیب، ابتدا حداقل یک ویجت «جدول گروه‌بندی»، «جدول آماری» یا «نمودار» در این گزارش بسازید.
            </div>
          ) : (
            <div className="space-y-2">
              {value.combine_sources.map((src, idx) => {
                const wObj = combinableWidgets.find((w) => w.id === src.widget_id)
                const cols = getWidgetColumnOptions(wObj, refLabelMap)
                return (
                  <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-4">
                      <label className="label !mb-1 text-[11px]">ویجت منبع {idx + 1}</label>
                      <select
                        className="input !h-8 text-xs"
                        value={src.widget_id || ''}
                        onChange={(e) => {
                          const wid = Number(e.target.value)
                          const nw = combinableWidgets.find((w) => w.id === wid)
                          const nCols = getWidgetColumnOptions(nw, refLabelMap)
                          patch({
                            combine_sources: value.combine_sources.map((x, i) =>
                              i === idx ? { ...x, widget_id: wid, col_key: nCols[0]?.key ?? '' } : x,
                            ),
                          })
                        }}
                      >
                        {combinableWidgets.map((w) => (
                          <option key={w.id} value={w.id}>{w.title}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="label !mb-1 text-[11px]">ستون / سری</label>
                      <select
                        className="input !h-8 text-xs"
                        value={src.col_key}
                        onChange={(e) =>
                          patch({
                            combine_sources: value.combine_sources.map((x, i) =>
                              i === idx ? { ...x, col_key: e.target.value } : x,
                            ),
                          })
                        }
                      >
                        {cols.map((c) => (
                          <option key={c.key} value={c.key}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className={value.chart === 'composed' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                      <label className="label !mb-1 text-[11px]">برچسب</label>
                      <input
                        className="input !h-8 text-xs"
                        value={src.label}
                        onChange={(e) =>
                          patch({
                            combine_sources: value.combine_sources.map((x, i) =>
                              i === idx ? { ...x, label: e.target.value } : x,
                            ),
                          })
                        }
                        placeholder="خودکار"
                      />
                    </div>
                    {value.chart === 'composed' && (
                      <div className="sm:col-span-1">
                        <label className="label !mb-1 text-[11px]">شکل</label>
                        <select
                          className="input !h-8 !px-1 text-xs"
                          value={src.kind}
                          onChange={(e) =>
                            patch({
                              combine_sources: value.combine_sources.map((x, i) =>
                                i === idx ? { ...x, kind: e.target.value as 'bar' | 'line' | 'area' } : x,
                              ),
                            })
                          }
                        >
                          <option value="bar">میله</option>
                          <option value="line">خط</option>
                          <option value="area">مساحت</option>
                        </select>
                      </div>
                    )}
                    <div className="sm:col-span-2 flex items-center justify-between gap-1">
                      <input
                        type="color"
                        value={src.color || paletteColors[idx % paletteColors.length]}
                        onChange={(e) =>
                          patch({
                            combine_sources: value.combine_sources.map((x, i) =>
                              i === idx ? { ...x, color: e.target.value } : x,
                            ),
                          })
                        }
                        className="h-7 w-9 cursor-pointer rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
                      />
                      {value.combine_sources.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            patch({ combine_sources: value.combine_sources.filter((_, i) => i !== idx) })
                          }
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ۲. محور افقی (گروه‌بندی) و مرتب‌سازی */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3 dark:border-slate-700/80 dark:bg-slate-900/50">
        <div className="mb-2.5 text-xs font-extrabold text-ink-700 dark:text-slate-200">
          ۲. {needsTabGrouping ? 'محور دسته‌بندی و مرتب‌سازی' : 'مرتب‌سازی و سقف نمایش نقاط'}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {needsTabGrouping && (
            <div>
              <label className="label">مبنای گروه‌بندی (محور X)</label>
              <select
                className="input !h-9 text-xs"
                value={value.group_by}
                onChange={(e) => {
                  const gb = e.target.value
                  const autoSort: ChartSortMode = ['date', 'week', 'month', 'hour'].includes(gb)
                    ? 'label_asc'
                    : 'value_desc'
                  patch({ group_by: gb, sort: autoSort })
                }}
              >
                {GROUP_OPTIONS.map((g) => (
                  <option key={g.value} value={g.value}>{g.label}</option>
                ))}
              </select>
            </div>
          )}

          {needsTabGrouping && value.group_by === 'field_value' && (
            <div>
              <label className="label">فیلد گروه‌بندی *</label>
              <select
                className="input !h-9 text-xs"
                value={value.field}
                onChange={(e) => patch({ field: e.target.value })}
              >
                <option value="">انتخاب فیلد...</option>
                {catRefs.map((r) => (
                  <option key={r.ref} value={r.ref}>{r.label}</option>
                ))}
                {numericRefs.map((r) => (
                  <option key={r.ref} value={r.ref}>{r.label} (عددی)</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="label">مرتب‌سازی نقاط</label>
            <select
              className="input !h-9 text-xs"
              value={value.sort}
              onChange={(e) => patch({ sort: e.target.value as ChartSortMode })}
            >
              <option value="label_asc">برچسب / تاریخ (صعودی)</option>
              <option value="label_desc">برچسب / تاریخ (نزولی)</option>
              <option value="value_desc">مقدار (بیشترین به کمترین)</option>
              <option value="value_asc">مقدار (کمترین به بیشترین)</option>
              {needsTabGrouping && <option value="count_desc">تعداد رکورد (نزولی)</option>}
            </select>
          </div>

          <div>
            <label className="label">حداکثر تعداد نقطه (۱ تا ۲۰۰)</label>
            <input
              type="number"
              className="input !h-9 text-xs"
              min={1}
              max={200}
              value={value.limit}
              onChange={(e) => patch({ limit: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })}
            />
          </div>
        </div>
      </div>

      {/* ۳. سری‌های داده (فقط برای حالت تب و لیست فیلترشده) */}
      {needsTabGrouping && (
        <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3 dark:border-slate-700/80 dark:bg-slate-900/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-ink-700 dark:text-slate-200">
                ۳. سری‌های داده (محور Y)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isRadial
                  ? 'نمودار دایره‌ای و دوناتی از سری اول استفاده می‌کنند.'
                  : 'می‌توانید تا ۶ فیلد را هم‌زمان روی یک نمودار مقایسه کنید.'}
              </div>
            </div>
            {!isRadial && value.series.length < 6 && (
              <button
                type="button"
                onClick={addSeries}
                className="btn-secondary !h-8 !px-2.5 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" /> افزودن سری جدید
              </button>
            )}
          </div>

          <div className="space-y-2">
            {value.series.map((s, idx) => {
              const defaultColor = paletteColors[idx % paletteColors.length]
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="label !mb-1 text-[11px]">فیلد سری {idx + 1}</label>
                    <select
                      className="input !h-8 text-xs"
                      value={s.field}
                      onChange={(e) => updateSeries(idx, { field: e.target.value })}
                    >
                      <option value="__count__">تعداد رکوردها</option>
                      {numericRefs.map((r) => (
                        <option key={r.ref} value={r.ref}>{r.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="label !mb-1 text-[11px]">تجمیع</label>
                    <select
                      className="input !h-8 text-xs"
                      disabled={s.field === '__count__'}
                      value={s.field === '__count__' ? 'count' : s.stat}
                      onChange={(e) => updateSeries(idx, { stat: e.target.value })}
                    >
                      {AGG_OPTIONS.map((a) => (
                        <option key={a.value} value={a.value}>{a.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className={value.chart === 'composed' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                    <label className="label !mb-1 text-[11px]">برچسب دلخواه</label>
                    <input
                      className="input !h-8 text-xs"
                      value={s.label}
                      onChange={(e) => updateSeries(idx, { label: e.target.value })}
                      placeholder="خودکار"
                    />
                  </div>

                  {value.chart === 'composed' && (
                    <div className="sm:col-span-2">
                      <label className="label !mb-1 text-[11px]">شکل نمایش</label>
                      <select
                        className="input !h-8 text-xs"
                        value={s.kind}
                        onChange={(e) => updateSeries(idx, { kind: e.target.value as 'bar' | 'line' | 'area' })}
                      >
                        <option value="bar">میله‌ای</option>
                        <option value="line">خطی</option>
                        <option value="area">مساحتی</option>
                      </select>
                    </div>
                  )}

                  <div className={value.chart === 'composed' ? 'sm:col-span-2 flex items-center justify-between gap-2' : 'sm:col-span-3 flex items-center justify-between gap-2'}>
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] font-bold text-ink-600 dark:text-slate-300">رنگ:</label>
                      <input
                        type="color"
                        value={s.color || defaultColor}
                        onChange={(e) => updateSeries(idx, { color: e.target.value })}
                        className="h-7 w-9 cursor-pointer rounded-lg border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
                        title="انتخاب رنگ این سری"
                      />
                      {s.color && (
                        <button
                          type="button"
                          onClick={() => updateSeries(idx, { color: '' })}
                          className="text-[10px] text-slate-400 hover:text-slate-600"
                          title="بازگشت به رنگ پالت"
                        >
                          ریست
                        </button>
                      )}
                    </div>
                    {value.series.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSeries(idx)}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="حذف این سری"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ۴. تنظیمات تحلیلی و ظاهری (بازشونده) */}
      <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-900/50">
        <button
          type="button"
          onClick={() => setShowDisplay((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-extrabold text-ink-700 dark:text-slate-200"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-brand-600" />
            تنظیمات ظاهری، پالت رنگی و خط هدف
          </span>
          {showDisplay ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showDisplay && (
          <div className="space-y-3 border-t border-slate-200/80 p-3 dark:border-slate-700/80">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label">پالت رنگی</label>
                <select
                  className="input !h-9 text-xs"
                  value={value.color_palette}
                  onChange={(e) => patch({ color_palette: e.target.value as ChartPaletteKey })}
                >
                  {(Object.keys(CHART_PALETTES_MAP) as ChartPaletteKey[]).map((k) => (
                    <option key={k} value={k}>{CHART_PALETTES_MAP[k].label}</option>
                  ))}
                </select>
                <div className="mt-1.5 flex items-center gap-1">
                  {paletteColors.map((hex) => (
                    <span key={hex} className="h-3 w-5 rounded-sm border border-black/10" style={{ backgroundColor: hex }} />
                  ))}
                </div>
              </div>

              <div>
                <label className="label">ارتفاع نمودار</label>
                <select
                  className="input !h-9 text-xs"
                  value={value.height}
                  onChange={(e) => patch({ height: Number(e.target.value) })}
                >
                  <option value={240}>فشرده (240px)</option>
                  <option value={320}>استاندارد (320px)</option>
                  <option value={400}>بزرگ (400px)</option>
                  <option value={480}>خیلی بزرگ (480px)</option>
                </select>
              </div>

              {!isRadial && (
                <>
                  <div>
                    <label className="label flex items-center gap-1">
                      <Target className="h-3 w-3 text-rose-500" />
                      مقدار خط هدف (اختیاری)
                    </label>
                    <input
                      type="number"
                      step="any"
                      className="input !h-9 text-xs"
                      value={value.target_value}
                      onChange={(e) => patch({ target_value: e.target.value })}
                      placeholder="خالی = بدون خط هدف"
                    />
                  </div>
                  <div>
                    <label className="label">عنوان خط هدف</label>
                    <input
                      className="input !h-9 text-xs"
                      value={value.target_label}
                      onChange={(e) => patch({ target_label: e.target.value })}
                      placeholder="عنوان روی خط هدف"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-1 text-xs text-ink-700 dark:text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.show_values}
                  onChange={(e) => patch({ show_values: e.target.checked })}
                />
                نمایش عدد روی نمودار
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.cumulative}
                  onChange={(e) => patch({ cumulative: e.target.checked })}
                />
                حالت تجمعی (Cumulative)
              </label>
              {!isRadial && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.stacked}
                    onChange={(e) => patch({ stacked: e.target.checked })}
                  />
                  انباشته (Stacked)
                </label>
              )}
              {(value.chart === 'line' || value.chart === 'area' || value.chart === 'composed') && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.smooth}
                    onChange={(e) => patch({ smooth: e.target.checked })}
                  />
                  منحنی نرم
                </label>
              )}
              {!isRadial && (
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={value.show_grid}
                    onChange={(e) => patch({ show_grid: e.target.checked })}
                  />
                  خطوط راهنمای شبکه
                </label>
              )}
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value.show_legend}
                  onChange={(e) => patch({ show_legend: e.target.checked })}
                />
                نمایش راهنمای سری‌ها
              </label>
            </div>
          </div>
        )}
      </div>

      {/* ۵. فیلتر اختصاصی داده‌های نمودار (برای حالت رکوردهای تب / لیست فیلترشده) */}
      {needsTabGrouping && (
        <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 dark:border-slate-700/80 dark:bg-slate-900/50">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-extrabold text-ink-700 dark:text-slate-200"
          >
            <span className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-brand-600" />
              فیلتر اختصاصی رکوردهای این نمودار
              {value.rules.length > 0 && (
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-800 dark:bg-brand-950/60 dark:text-brand-300">
                  {value.rules.length} شرط
                </span>
              )}
            </span>
            {showFilters ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showFilters && (
            <div className="space-y-2.5 border-t border-slate-200/80 p-3 dark:border-slate-700/80">
              {value.rules.length > 1 && (
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-bold text-ink-600 dark:text-slate-300">ترکیب شرط‌ها:</span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={value.match === 'all'}
                      onChange={() => patch({ match: 'all' })}
                    />
                    همه شرط‌ها (AND)
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={value.match === 'any'}
                      onChange={() => patch({ match: 'any' })}
                    />
                    حداقل یکی (OR)
                  </label>
                </div>
              )}
              <FilterRuleEditor
                fields={allFilterFields}
                rules={value.rules}
                onChange={(rules) => patch({ rules })}
                addLabel="افزودن شرط فیلتر نمودار"
                compact
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
