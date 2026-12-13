import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  ComposedChart,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  LabelList,
  Brush,
} from 'recharts'
import {
  BarChart3,
  BarChartHorizontal,
  TrendingUp,
  TrendingDown,
  AreaChart as AreaChartIcon,
  CircleDot,
  Table2,
  Download,
  ImageDown,
  Maximize2,
  X,
  ArrowUpDown,
  Hash,
  Percent,
  Activity,
  ZoomIn,
  Link2,
} from 'lucide-react'
import { formatDate, formatNumber } from '../../utils'
import { CHART_PALETTES_MAP, type ChartKind, type ChartPaletteKey } from './ChartWidgetEditor'
import type { ReportWidgetData } from '../../types'

interface ChartSeriesMeta {
  key: string
  field?: string
  stat?: string
  label: string
  color?: string
  kind?: 'bar' | 'line' | 'area'
  unit?: string
}

interface ChartSummary {
  total?: number | null
  avg?: number | null
  min?: number | null
  max?: number | null
  min_label?: string
  max_label?: string
  points_count?: number
  filtered_rows?: number
}

interface ChartOptions {
  stacked?: boolean
  cumulative?: boolean
  show_values?: boolean
  show_grid?: boolean
  show_legend?: boolean
  smooth?: boolean
  height?: number
  target_value?: number | null
  target_label?: string
  color_palette?: ChartPaletteKey
}

type ClientSortMode = 'default' | 'desc' | 'asc'

const SOURCE_MODE_BADGE: Record<string, string> = {
  widget_kpi: 'متصل به شاخص‌های KPI',
  widget_table: 'متصل به جدول',
  widget_filtered: 'متصل به لیست فیلترشده',
  widget_combine: 'ترکیب چند ویجت',
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

function formatAxisLabel(raw: string, groupBy?: string): string {
  if (groupBy === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return formatDate(raw)
  }
  return raw
}

function formatCompactTick(val: number): string {
  const abs = Math.abs(val)
  if (abs >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}B`
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000) return `${(val / 1_000).toFixed(0)}K`
  return formatNumber(val, 1)
}

const CustomTooltip = memo(function CustomTooltip({
  active,
  payload,
  seriesMap,
  pieTotal,
  percentMode,
}: {
  active?: boolean
  payload?: Array<{
    name?: string
    dataKey?: string
    value?: number
    color?: string
    payload?: Record<string, unknown>
  }>
  seriesMap: Map<string, ChartSeriesMeta>
  pieTotal?: number
  percentMode?: boolean
}) {
  if (!active || !payload || payload.length === 0) return null
  const row = payload[0]?.payload
  const title = String(row?.fullName ?? payload[0]?.name ?? '')

  return (
    <div
      dir="rtl"
      className="min-w-[168px] max-w-[280px] rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 text-right shadow-lg backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95"
    >
      <div className="mb-1.5 border-b border-slate-100 pb-1 text-xs font-extrabold text-ink-900 dark:border-slate-800 dark:text-slate-100">
        {title}
      </div>
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const dk = String(entry.dataKey ?? '')
          const meta = seriesMap.get(dk)
          const num = typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0)
          const pct = !percentMode && pieTotal && pieTotal > 0 ? ((num / pieTotal) * 100).toFixed(1) : null
          return (
            <div key={idx} className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-1.5 min-w-0 text-ink-600 dark:text-slate-300">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color || '#efa73f' }}
                />
                <span className="truncate">{meta?.label || entry.name || 'مقدار'}</span>
              </span>
              <span className="shrink-0 font-extrabold text-ink-900 dark:text-white" dir="ltr">
                {percentMode ? `${formatNumber(num, 1)}%` : formatNumber(num, 2)}
                {!percentMode && meta?.unit ? (
                  <span className="mr-1 text-[10px] font-normal text-slate-400">{meta.unit}</span>
                ) : null}
                {pct !== null && (
                  <span className="mr-1.5 text-[10px] font-bold text-brand-600 dark:text-brand-400">({pct}%)</span>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
})

export interface CrossFilterState {
  key: string
  label: string
  sourceTitle: string
}

function ChartWidgetViewInner({
  title,
  data,
  crossFilter = null,
  onToggleCrossFilter,
}: {
  title: string
  data: ReportWidgetData & {
    group_by?: string
    source_mode?: string
    series?: ChartSeriesMeta[]
    summary?: ChartSummary
    options?: ChartOptions
  }
  crossFilter?: CrossFilterState | null
  onToggleCrossFilter?: (key: string, label: string) => void
}) {
  const uid = useId().replace(/:/g, '')
  const initialChart = (data.chart || 'bar') as ChartKind
  const options: ChartOptions = data.options ?? {}

  const [viewMode, setViewMode] = useState<ChartKind | 'table'>(initialChart)
  const [hiddenKeys, setHiddenKeys] = useState<Record<string, boolean>>({})
  const [clientSort, setClientSort] = useState<ClientSortMode>('default')
  const [showValuesLocal, setShowValuesLocal] = useState<boolean>(Boolean(options.show_values))
  const [showAvgLine, setShowAvgLine] = useState<boolean>(false)
  const [percentMode, setPercentMode] = useState<boolean>(false)
  const [zoomEnabled, setZoomEnabled] = useState<boolean>(false)
  const [fullscreen, setFullscreen] = useState<boolean>(false)
  const [hasBeenVisible, setHasBeenVisible] = useState<boolean>(false)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartBoxRef = useRef<HTMLDivElement | null>(null)

  // رندر تنبل برای نمودارهای پایین صفحه جهت جلوگیری از کندی بارگذاری اولیه
  useEffect(() => {
    if (hasBeenVisible) return
    const el = containerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setHasBeenVisible(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setHasBeenVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '250px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasBeenVisible])

  // همگام‌سازی تنظیم پیش‌فرض هنگام تغییر ویجت
  useEffect(() => {
    setViewMode((data.chart || 'bar') as ChartKind)
  }, [data.chart])

  useEffect(() => {
    setShowValuesLocal(Boolean(options.show_values))
  }, [options.show_values])

  // بستن حالت تمام‌صفحه با کلید Escape
  useEffect(() => {
    if (!fullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen])

  const paletteKey: ChartPaletteKey =
    options.color_palette && CHART_PALETTES_MAP[options.color_palette] ? options.color_palette : 'brand'
  const palette = CHART_PALETTES_MAP[paletteKey].colors

  const seriesList: ChartSeriesMeta[] = useMemo(() => {
    if (Array.isArray(data.series) && data.series.length > 0) {
      return data.series.map((s, idx) => ({
        ...s,
        color: s.color || palette[idx % palette.length],
      }))
    }
    return [
      {
        key: 'value',
        label: data.value_label || 'مقدار',
        color: palette[0],
        kind: 'bar',
      },
    ]
  }, [data.series, data.value_label, palette])

  const seriesMap = useMemo(() => new Map(seriesList.map((s) => [s.key, s])), [seriesList])
  const visibleSeries = useMemo(
    () => seriesList.filter((s) => !hiddenKeys[s.key]),
    [seriesList, hiddenKeys],
  )
  const primarySeries = visibleSeries[0] ?? seriesList[0]
  const primaryKey = primarySeries?.key ?? 'value'

  const basePoints = useMemo(() => {
    const raw = (data.points ?? []) as Array<Record<string, unknown>>
    const maxLen = viewMode === 'horizontal_bar' ? 20 : 14
    return raw.map((p) => {
      const rawLbl = String(p.label ?? p.x ?? '')
      const fullName = formatAxisLabel(rawLbl, data.group_by)
      const row: Record<string, unknown> = {
        ...p,
        name: truncate(fullName, maxLen),
        fullName,
        value: typeof p.value === 'number' ? p.value : 0,
      }
      for (let i = 0; i < seriesList.length; i++) {
        const s = seriesList[i]
        if (s.key !== 'value') {
          const sv = p[s.key]
          row[s.key] =
            typeof sv === 'number' ? sv : typeof p.value === 'number' && s.key === 's0' ? p.value : 0
        }
      }
      return row
    })
  }, [data.points, data.group_by, seriesList, viewMode])

  const sortedPoints = useMemo(() => {
    if (clientSort === 'default') return basePoints
    const copy = [...basePoints]
    copy.sort((a, b) => {
      const av = Number(a[primaryKey]) || 0
      const bv = Number(b[primaryKey]) || 0
      return clientSort === 'desc' ? bv - av : av - bv
    })
    return copy
  }, [basePoints, clientSort, primaryKey])

  // محاسبه مجموع هر سری برای حالت نمایش درصدی و خلاصه زنده
  const seriesTotals = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const s of seriesList) totals[s.key] = 0
    for (const p of sortedPoints) {
      for (const s of seriesList) {
        totals[s.key] += Number(p[s.key]) || 0
      }
    }
    return totals
  }, [sortedPoints, seriesList])

  const primaryTotal = seriesTotals[primaryKey] ?? 0

  const chartPoints = useMemo(() => {
    if (!percentMode) return sortedPoints
    return sortedPoints.map((p) => {
      const out: Record<string, unknown> = { ...p }
      for (const s of seriesList) {
        const t = seriesTotals[s.key] || 0
        const v = Number(p[s.key]) || 0
        out[s.key] = t > 0 ? Number(((v / t) * 100).toFixed(2)) : 0
      }
      out.value = primaryTotal > 0 ? Number((((Number(p[primaryKey]) || 0) / primaryTotal) * 100).toFixed(2)) : 0
      return out
    })
  }, [sortedPoints, percentMode, seriesList, seriesTotals, primaryKey, primaryTotal])

  // خلاصه آماری زنده متناسب با سری فعال
  const liveSummary = useMemo(() => {
    if (!sortedPoints.length) return null
    let total = 0
    let minVal = Infinity
    let maxVal = -Infinity
    let minLabel = ''
    let maxLabel = ''
    for (const p of sortedPoints) {
      const v = Number(p[primaryKey]) || 0
      total += v
      if (v < minVal) {
        minVal = v
        minLabel = String(p.fullName ?? '')
      }
      if (v > maxVal) {
        maxVal = v
        maxLabel = String(p.fullName ?? '')
      }
    }
    const avg = total / sortedPoints.length
    // محاسبه درصد روند بین نیمه دوم و نیمه اول برای داده‌های مرتب‌شده (مثل تاریخ/هفته/ماه)
    let trendPct: number | null = null
    if (
      sortedPoints.length >= 4 &&
      (data.group_by === 'date' || data.group_by === 'week' || data.group_by === 'month' || data.group_by === 'hour')
    ) {
      const mid = Math.floor(sortedPoints.length / 2)
      let firstHalf = 0
      let secondHalf = 0
      for (let i = 0; i < mid; i++) firstHalf += Number(sortedPoints[i][primaryKey]) || 0
      for (let i = mid; i < sortedPoints.length; i++) secondHalf += Number(sortedPoints[i][primaryKey]) || 0
      const firstAvg = firstHalf / mid
      const secondAvg = secondHalf / (sortedPoints.length - mid)
      if (Math.abs(firstAvg) > 1e-9) {
        trendPct = ((secondAvg - firstAvg) / Math.abs(firstAvg)) * 100
      }
    }
    return {
      total,
      avg,
      min: minVal,
      max: maxVal,
      min_label: minLabel,
      max_label: maxLabel,
      trendPct,
    }
  }, [sortedPoints, primaryKey, data.group_by])

  const height = Math.max(220, Math.min(600, options.height ?? 320))
  const showGrid = options.show_grid !== false
  const showLegend = options.show_legend !== false
  const curveType = options.smooth === false ? 'linear' : 'monotone'
  const stackId = options.stacked && visibleSeries.length > 1 ? 'stack1' : undefined
  const targetValue = !percentMode && typeof options.target_value === 'number' ? options.target_value : null
  const avgRefValue = useMemo(() => {
    if (!showAvgLine || !liveSummary) return null
    if (percentMode) return sortedPoints.length > 0 ? Number((100 / sortedPoints.length).toFixed(2)) : null
    return Number(liveSummary.avg.toFixed(2))
  }, [showAvgLine, liveSummary, percentMode, sortedPoints.length])

  const hasPerPointColors = useMemo(
    () => basePoints.some((p) => typeof p.color === 'string' && p.color.trim().length > 0),
    [basePoints],
  )
  const needsBarCells = visibleSeries.length === 1 || Boolean(crossFilter) || hasPerPointColors

  const toggleSeries = useCallback(
    (key: string) => {
      setHiddenKeys((prev) => {
        const next = { ...prev, [key]: !prev[key] }
        const activeCount = seriesList.filter((s) => !next[s.key]).length
        if (activeCount === 0) return prev
        return next
      })
    },
    [seriesList],
  )

  const cycleSort = useCallback(() => {
    setClientSort((prev) => (prev === 'default' ? 'desc' : prev === 'desc' ? 'asc' : 'default'))
  }, [])

  const downloadCsv = useCallback(() => {
    const header = ['برچسب', ...seriesList.map((s) => s.label), 'سهم (%)']
    const lines = [
      header.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','),
      ...sortedPoints.map((p) => {
        const v0 = Number(p[primaryKey]) || 0
        const pct = primaryTotal > 0 ? ((v0 / primaryTotal) * 100).toFixed(1) : '0.0'
        return [p.fullName, ...seriesList.map((s) => p[s.key] ?? ''), pct]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(',')
      }),
    ]
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title.replace(/\s+/g, '_')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }, [seriesList, sortedPoints, primaryKey, primaryTotal, title])

  const downloadPng = useCallback(() => {
    const box = chartBoxRef.current
    if (!box) return
    const svg = box.querySelector('svg.recharts-surface') as SVGSVGElement | null
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const w = Math.max(600, Math.round(rect.width))
    const h = Math.max(300, Math.round(rect.height))
    const scale = 2
    const padTop = 44
    const padSide = 20

    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(w))
    clone.setAttribute('height', String(h))

    const xml = new XMLSerializer().serializeToString(clone)
    const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(svgBlob)
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = (w + padSide * 2) * scale
      canvas.height = (h + padTop + 20) * scale
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const isDark = document.documentElement.classList.contains('dark')
        ctx.scale(scale, scale)
        ctx.fillStyle = isDark ? '#0f172a' : '#ffffff'
        ctx.fillRect(0, 0, w + padSide * 2, h + padTop + 20)
        ctx.fillStyle = isDark ? '#f8fafc' : '#0f1821'
        ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif'
        ctx.textAlign = 'right'
        ctx.fillText(title, w + padSide, 28)
        ctx.drawImage(img, padSide, padTop, w, h)
        const a = document.createElement('a')
        a.download = `${title.replace(/\s+/g, '_')}.png`
        a.href = canvas.toDataURL('image/png')
        a.click()
      }
      URL.revokeObjectURL(url)
    }
    img.onerror = () => URL.revokeObjectURL(url)
    img.src = url
  }, [title])

  const isPointMatched = useCallback(
    (p: Record<string, unknown>) => {
      if (!crossFilter) return true
      const px = String(p.x ?? '')
      const pf = String(p.fullName ?? '')
      const pl = String(p.label ?? '')
      return px === crossFilter.key || pf === crossFilter.label || pl === crossFilter.label
    },
    [crossFilter],
  )

  const handlePointClick = useCallback(
    (p: Record<string, unknown> | undefined) => {
      if (!p || !onToggleCrossFilter) return
      const k = String(p.x ?? p.fullName ?? '')
      const lbl = String(p.fullName ?? p.label ?? k)
      if (k || lbl) onToggleCrossFilter(k, lbl)
    },
    [onToggleCrossFilter],
  )

  const pointFillColor = useCallback(
    (p: Record<string, unknown>, idx: number, fallback: string) => {
      if (typeof p.color === 'string' && p.color.trim()) return p.color.trim()
      return fallback || palette[idx % palette.length]
    },
    [palette],
  )

  const yTickFmt = useCallback(
    (v: number) => (percentMode ? `${formatNumber(v, 0)}%` : formatCompactTick(v)),
    [percentMode],
  )

  if (!basePoints.length) {
    return (
      <div className="card p-4">
        <div className="mb-1 text-sm font-bold text-ink-800 dark:text-slate-100">{title}</div>
        <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-ink-400 dark:border-slate-700">
          داده‌ای در این بازه برای رسم نمودار یافت نشد.
        </div>
      </div>
    )
  }

  const quickModes: { id: ChartKind | 'table'; title: string; icon: typeof BarChart3 }[] = [
    { id: 'bar', title: 'میله‌ای', icon: BarChart3 },
    { id: 'horizontal_bar', title: 'افقی', icon: BarChartHorizontal },
    { id: 'line', title: 'خطی', icon: TrendingUp },
    { id: 'area', title: 'مساحتی', icon: AreaChartIcon },
    { id: 'donut', title: 'دوناتی', icon: CircleDot },
    { id: 'table', title: 'جدول داده‌ها', icon: Table2 },
  ]

  const isRadial = viewMode === 'pie' || viewMode === 'donut'
  const canZoom = !isRadial && viewMode !== 'table' && viewMode !== 'horizontal_bar' && chartPoints.length > 10
  const baseChartHeight = fullscreen ? Math.max(420, Math.round(window.innerHeight * 0.56)) : height
  const effectiveHeight =
    viewMode === 'horizontal_bar'
      ? Math.max(baseChartHeight, Math.min(fullscreen ? 720 : 560, chartPoints.length * 36 + 50))
      : baseChartHeight + (zoomEnabled && canZoom ? 36 : 0)

  const sourceBadge = data.source_mode ? SOURCE_MODE_BADGE[data.source_mode] : null

  const renderCardBody = (isModal = false) => (
    <div
      className={
        isModal
          ? 'flex h-full flex-col space-y-3 overflow-y-auto p-5'
          : 'card p-4 space-y-3'
      }
      style={!isModal ? { contain: 'layout style' } : undefined}
    >
      {/* هدر نمودار + کنترل‌های تعاملی Power BI */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-sm font-extrabold text-ink-900 dark:text-slate-100">{title}</h4>
            {sourceBadge && (
              <span className="inline-flex items-center gap-1 rounded-md bg-brand-100/80 px-1.5 py-0.5 text-[10px] font-bold text-brand-800 dark:bg-brand-950/60 dark:text-brand-300">
                <Link2 className="h-2.5 w-2.5" />
                {sourceBadge}
              </span>
            )}
            {options.cumulative && (
              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                تجمعی
              </span>
            )}
            {options.stacked && seriesList.length > 1 && (
              <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                انباشته
              </span>
            )}
            {liveSummary?.trendPct !== null && liveSummary?.trendPct !== undefined && (
              <span
                title="مقایسه میانگین نیمه دوم بازه نسبت به نیمه اول"
                className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                  liveSummary.trendPct >= 0
                    ? 'bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-rose-100/80 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                }`}
                dir="ltr"
              >
                {liveSummary.trendPct >= 0 ? (
                  <TrendingUp className="h-2.5 w-2.5" />
                ) : (
                  <TrendingDown className="h-2.5 w-2.5" />
                )}
                {liveSummary.trendPct >= 0 ? '+' : ''}
                {liveSummary.trendPct.toFixed(1)}%
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-400 dark:text-slate-400">
            {seriesList.map((s) => s.label).join(' · ')}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {/* تغییر سریع نوع نمودار */}
          <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-slate-50/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80">
            {quickModes.map((m) => {
              const Icon = m.icon
              const active = viewMode === m.id || (m.id === 'donut' && viewMode === 'pie')
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  title={m.title}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    active
                      ? 'bg-[#0f1821] text-[#efa73f] shadow-sm dark:bg-[#efa73f] dark:text-[#0f1821]'
                      : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              )
            })}
          </div>

          {/* ابزارهای تحلیلی زنده */}
          <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={cycleSort}
              title={
                clientSort === 'default'
                  ? 'مرتب‌سازی سریع (نزولی)'
                  : clientSort === 'desc'
                    ? 'مرتب‌سازی: بیشترین به کمترین (کلیک برای صعودی)'
                    : 'مرتب‌سازی: کمترین به بیشترین (کلیک برای پیش‌فرض)'
              }
              className={`rounded-lg p-1.5 transition cursor-pointer ${
                clientSort !== 'default'
                  ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>

            {!isRadial && viewMode !== 'table' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowValuesLocal((v) => !v)}
                  title={showValuesLocal ? 'مخفی کردن مقادیر روی نمودار' : 'نمایش مقادیر روی نمودار'}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    showValuesLocal
                      ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                      : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Hash className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowAvgLine((v) => !v)}
                  title={showAvgLine ? 'حذف خط میانگین' : 'نمایش خط مرجع میانگین'}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    showAvgLine
                      ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                      : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPercentMode((v) => !v)}
                  title={percentMode ? 'نمایش مقدار عددی واقعی' : 'نمایش سهم درصدی (%)'}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    percentMode
                      ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                      : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Percent className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            {canZoom && (
              <button
                type="button"
                onClick={() => setZoomEnabled((v) => !v)}
                title={zoomEnabled ? 'بستن نوار بزرگ‌نمایی بازه' : 'بزرگ‌نمایی و انتخاب بازه روی نمودار'}
                className={`rounded-lg p-1.5 transition cursor-pointer ${
                  zoomEnabled
                    ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'text-slate-500 hover:text-ink-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* خروجی تصویر PNG، CSV و تمام‌صفحه */}
          {viewMode !== 'table' && (
            <button
              type="button"
              onClick={downloadPng}
              title="ذخیره تصویر نمودار (PNG)"
              className="rounded-xl border border-slate-200/90 bg-white p-1.5 text-slate-500 transition hover:border-brand-400 hover:text-ink-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              <ImageDown className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={downloadCsv}
            title="دانلود داده‌های نمودار (CSV)"
            className="rounded-xl border border-slate-200/90 bg-white p-1.5 text-slate-500 transition hover:border-brand-400 hover:text-ink-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={isModal ? 'بستن نمای تمام‌صفحه' : 'نمایش تمام‌صفحه'}
            className="rounded-xl border border-slate-200/90 bg-white p-1.5 text-slate-500 transition hover:border-brand-400 hover:text-ink-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            {isModal ? <X className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* نوار آمار خلاصه زنده سری اصلی */}
      {liveSummary && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">مجموع</div>
            <div className="text-xs font-extrabold text-ink-900 dark:text-slate-100" dir="ltr">
              {formatNumber(liveSummary.total, 2)}
              {primarySeries?.unit ? (
                <span className="mr-1 text-[10px] font-normal text-slate-400">{primarySeries.unit}</span>
              ) : null}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">میانگین</div>
            <div className="text-xs font-extrabold text-ink-900 dark:text-slate-100" dir="ltr">
              {formatNumber(liveSummary.avg, 2)}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-2.5 py-1.5 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <div className="truncate text-[10px] text-emerald-700 dark:text-emerald-300">
              بیشترین {liveSummary.max_label ? `(${truncate(liveSummary.max_label, 12)})` : ''}
            </div>
            <div className="text-xs font-extrabold text-emerald-800 dark:text-emerald-200" dir="ltr">
              {formatNumber(liveSummary.max, 2)}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200/70 bg-rose-50/50 px-2.5 py-1.5 dark:border-rose-900/40 dark:bg-rose-950/20">
            <div className="truncate text-[10px] text-rose-700 dark:text-rose-300">
              کمترین {liveSummary.min_label ? `(${truncate(liveSummary.min_label, 12)})` : ''}
            </div>
            <div className="text-xs font-extrabold text-rose-800 dark:text-rose-200" dir="ltr">
              {formatNumber(liveSummary.min, 2)}
            </div>
          </div>
        </div>
      )}

      {/* راهنمای تعاملی سری‌ها */}
      {showLegend && !isRadial && viewMode !== 'table' && seriesList.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {seriesList.map((s) => {
            const hidden = Boolean(hiddenKeys[s.key])
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => toggleSeries(s.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  hidden
                    ? 'border-slate-200 bg-slate-50 text-slate-400 line-through dark:border-slate-800 dark:bg-slate-900'
                    : 'border-slate-200 bg-white text-ink-800 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span>{s.label}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* بدنه اصلی نمودار یا جدول داده‌ها */}
      {!hasBeenVisible && !isModal ? (
        <div
          style={{ height: effectiveHeight }}
          className="w-full animate-pulse rounded-xl bg-slate-100/70 dark:bg-slate-800/40"
        />
      ) : viewMode === 'table' ? (
        <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-right text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-ink-500 dark:bg-slate-800 dark:text-slate-300">
              <tr className="border-b border-slate-200 dark:border-slate-700">
                <th className="px-3 py-2 font-bold">#</th>
                <th className="px-3 py-2 font-bold">برچسب</th>
                {seriesList.map((s) => (
                  <th key={s.key} className="px-3 py-2 font-bold">{s.label}</th>
                ))}
                <th className="px-3 py-2 font-bold w-32">سهم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sortedPoints.map((p, idx) => {
                const v0 = Number(p[primaryKey]) || 0
                const pctNum = primaryTotal > 0 ? Math.max(0, Math.min(100, (v0 / primaryTotal) * 100)) : 0
                const matched = isPointMatched(p)
                return (
                  <tr
                    key={idx}
                    onClick={() => handlePointClick(p)}
                    className={`cursor-pointer transition ${
                      crossFilter && matched
                        ? 'bg-brand-50/80 font-bold dark:bg-brand-950/40'
                        : crossFilter && !matched
                          ? 'opacity-40 hover:opacity-80'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-3 py-2 text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 font-semibold text-ink-800 dark:text-slate-200">{String(p.fullName)}</td>
                    {seriesList.map((s) => (
                      <td key={s.key} className="px-3 py-2 font-bold text-ink-900 dark:text-slate-100" dir="ltr">
                        {formatNumber(Number(p[s.key]) || 0, 2)}
                      </td>
                    ))}
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pctNum}%`,
                              backgroundColor: primarySeries?.color || '#efa73f',
                            }}
                          />
                        </div>
                        <span className="w-10 text-left font-mono text-[10px] font-bold text-brand-700 dark:text-brand-300" dir="ltr">
                          {pctNum.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : isRadial ? (
        <div ref={chartBoxRef} className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
          <div className="relative md:col-span-7" style={{ height: Math.max(250, Math.min(isModal ? 460 : 360, baseChartHeight)) }}>
            <ResponsiveContainer width="100%" height="100%" debounce={60}>
              <PieChart>
                <Pie
                  data={sortedPoints}
                  dataKey={primaryKey}
                  nameKey="fullName"
                  cx="50%"
                  cy="50%"
                  innerRadius={viewMode === 'donut' ? '56%' : 0}
                  outerRadius="86%"
                  paddingAngle={sortedPoints.length > 1 ? 2 : 0}
                  isAnimationActive={false}
                  onClick={(entry) => handlePointClick(entry?.payload ?? entry)}
                  className="cursor-pointer"
                >
                  {sortedPoints.map((pt, i) => (
                    <Cell
                      key={i}
                      fill={pointFillColor(pt, i, palette[i % palette.length])}
                      fillOpacity={isPointMatched(pt) ? 1 : 0.25}
                      stroke="transparent"
                    />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} pieTotal={primaryTotal} />} />
              </PieChart>
            </ResponsiveContainer>
            {viewMode === 'donut' && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-bold text-slate-400">جمع کل</span>
                <span className="text-base font-black text-ink-900 dark:text-white" dir="ltr">
                  {formatCompactTick(primaryTotal)}
                </span>
              </div>
            )}
          </div>
          <div className="max-h-[300px] space-y-1.5 overflow-y-auto md:col-span-5">
            {sortedPoints.map((p, i) => {
              const val = Number(p[primaryKey]) || 0
              const pct = primaryTotal > 0 ? (val / primaryTotal) * 100 : 0
              const matched = isPointMatched(p)
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handlePointClick(p)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition cursor-pointer ${
                    crossFilter && matched
                      ? 'border-brand-400 bg-brand-50/70 dark:border-brand-600 dark:bg-brand-950/30'
                      : crossFilter && !matched
                        ? 'border-slate-100 bg-slate-50/40 opacity-45 dark:border-slate-800 dark:bg-slate-800/20'
                        : 'border-slate-100 bg-slate-50/70 hover:border-brand-300 dark:border-slate-800 dark:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: pointFillColor(p, i, palette[i % palette.length]) }}
                    />
                    <span className="truncate font-semibold text-ink-700 dark:text-slate-200">
                      {String(p.fullName)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2" dir="ltr">
                    <span className="font-extrabold text-ink-900 dark:text-white">{formatNumber(val, 1)}</span>
                    <span className="w-11 text-left font-mono text-[10px] font-bold text-slate-500">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div ref={chartBoxRef} style={{ height: effectiveHeight }}>
          <ResponsiveContainer width="100%" height="100%" debounce={60}>
            {viewMode === 'horizontal_bar' ? (
              <BarChart data={chartPoints} layout="vertical" margin={{ top: 8, right: 24, left: 12, bottom: 8 }}>
                {showGrid && <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} horizontal={false} />}
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={yTickFmt} />
                <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11 }} />
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} percentMode={percentMode} />} />
                {targetValue !== null && (
                  <ReferenceLine
                    x={targetValue}
                    stroke="#c92127"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{ value: options.target_label || `هدف: ${formatNumber(targetValue)}`, position: 'top', fill: '#c92127', fontSize: 11 }}
                  />
                )}
                {avgRefValue !== null && (
                  <ReferenceLine
                    x={avgRefValue}
                    stroke="#0ea5e9"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `میانگین: ${yTickFmt(avgRefValue)}`, position: 'top', fill: '#0ea5e9', fontSize: 10 }}
                  />
                )}
                {visibleSeries.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    stackId={stackId}
                    radius={[0, 6, 6, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(entry) => handlePointClick(entry?.payload ?? entry)}
                  >
                    {needsBarCells &&
                      chartPoints.map((pt, i) => (
                        <Cell
                          key={i}
                          fill={
                            visibleSeries.length === 1
                              ? pointFillColor(pt, i, palette[i % palette.length])
                              : s.color || palette[0]
                          }
                          fillOpacity={isPointMatched(pt) ? 1 : 0.25}
                        />
                      ))}
                    {showValuesLocal && (
                      <LabelList
                        dataKey={s.key}
                        position="right"
                        formatter={(v: unknown) => yTickFmt(Number(v) || 0)}
                        style={{ fontSize: 10, fontWeight: 700 }}
                      />
                    )}
                  </Bar>
                ))}
              </BarChart>
            ) : viewMode === 'line' ? (
              <LineChart data={chartPoints} margin={{ top: 12, right: 16, left: 8, bottom: 8 }}>
                {showGrid && <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} vertical={false} />}
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={52} tickFormatter={yTickFmt} />
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} percentMode={percentMode} />} />
                {targetValue !== null && (
                  <ReferenceLine
                    y={targetValue}
                    stroke="#c92127"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{ value: options.target_label || `هدف: ${formatNumber(targetValue)}`, position: 'insideTopRight', fill: '#c92127', fontSize: 11 }}
                  />
                )}
                {avgRefValue !== null && (
                  <ReferenceLine
                    y={avgRefValue}
                    stroke="#0ea5e9"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `میانگین: ${yTickFmt(avgRefValue)}`, position: 'insideBottomRight', fill: '#0ea5e9', fontSize: 10 }}
                  />
                )}
                {visibleSeries.map((s) => (
                  <Line
                    key={s.key}
                    type={curveType}
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.5}
                    isAnimationActive={false}
                    dot={chartPoints.length <= 24 ? { r: 3, strokeWidth: 1.5 } : false}
                    activeDot={{ r: 5 }}
                  >
                    {showValuesLocal && (
                      <LabelList
                        dataKey={s.key}
                        position="top"
                        formatter={(v: unknown) => yTickFmt(Number(v) || 0)}
                        style={{ fontSize: 10, fontWeight: 700 }}
                      />
                    )}
                  </Line>
                ))}
                {zoomEnabled && canZoom && (
                  <Brush dataKey="name" height={24} stroke="#efa73f" travellerWidth={8} />
                )}
              </LineChart>
            ) : viewMode === 'area' ? (
              <AreaChart data={chartPoints} margin={{ top: 12, right: 16, left: 8, bottom: 8 }}>
                <defs>
                  {visibleSeries.map((s) => (
                    <linearGradient key={s.key} id={`grad-${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={s.color} stopOpacity={0.35} />
                      <stop offset="95%" stopColor={s.color} stopOpacity={0.03} />
                    </linearGradient>
                  ))}
                </defs>
                {showGrid && <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} vertical={false} />}
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={52} tickFormatter={yTickFmt} />
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} percentMode={percentMode} />} />
                {targetValue !== null && (
                  <ReferenceLine
                    y={targetValue}
                    stroke="#c92127"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{ value: options.target_label || `هدف: ${formatNumber(targetValue)}`, position: 'insideTopRight', fill: '#c92127', fontSize: 11 }}
                  />
                )}
                {avgRefValue !== null && (
                  <ReferenceLine
                    y={avgRefValue}
                    stroke="#0ea5e9"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `میانگین: ${yTickFmt(avgRefValue)}`, position: 'insideBottomRight', fill: '#0ea5e9', fontSize: 10 }}
                  />
                )}
                {visibleSeries.map((s) => (
                  <Area
                    key={s.key}
                    type={curveType}
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.2}
                    fill={`url(#grad-${uid}-${s.key})`}
                    stackId={stackId}
                    isAnimationActive={false}
                  >
                    {showValuesLocal && (
                      <LabelList
                        dataKey={s.key}
                        position="top"
                        formatter={(v: unknown) => yTickFmt(Number(v) || 0)}
                        style={{ fontSize: 10, fontWeight: 700 }}
                      />
                    )}
                  </Area>
                ))}
                {zoomEnabled && canZoom && (
                  <Brush dataKey="name" height={24} stroke="#efa73f" travellerWidth={8} />
                )}
              </AreaChart>
            ) : viewMode === 'composed' ? (
              <ComposedChart data={chartPoints} margin={{ top: 12, right: 16, left: 8, bottom: 8 }}>
                {showGrid && <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} vertical={false} />}
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={52} tickFormatter={yTickFmt} />
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} percentMode={percentMode} />} />
                {targetValue !== null && (
                  <ReferenceLine
                    y={targetValue}
                    stroke="#c92127"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{ value: options.target_label || `هدف: ${formatNumber(targetValue)}`, position: 'insideTopRight', fill: '#c92127', fontSize: 11 }}
                  />
                )}
                {avgRefValue !== null && (
                  <ReferenceLine
                    y={avgRefValue}
                    stroke="#0ea5e9"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `میانگین: ${yTickFmt(avgRefValue)}`, position: 'insideBottomRight', fill: '#0ea5e9', fontSize: 10 }}
                  />
                )}
                {visibleSeries.map((s) =>
                  s.kind === 'line' ? (
                    <Line
                      key={s.key}
                      type={curveType}
                      dataKey={s.key}
                      name={s.label}
                      stroke={s.color}
                      strokeWidth={2.5}
                      isAnimationActive={false}
                      dot={chartPoints.length <= 24 ? { r: 3 } : false}
                    />
                  ) : s.kind === 'area' ? (
                    <Area
                      key={s.key}
                      type={curveType}
                      dataKey={s.key}
                      name={s.label}
                      stroke={s.color}
                      fill={s.color}
                      fillOpacity={0.18}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  ) : (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.label}
                      fill={s.color}
                      stackId={stackId}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                      isAnimationActive={false}
                      className="cursor-pointer"
                      onClick={(entry) => handlePointClick(entry?.payload ?? entry)}
                    />
                  ),
                )}
                {zoomEnabled && canZoom && (
                  <Brush dataKey="name" height={24} stroke="#efa73f" travellerWidth={8} />
                )}
              </ComposedChart>
            ) : (
              <BarChart data={chartPoints} margin={{ top: 12, right: 16, left: 8, bottom: 8 }}>
                {showGrid && <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} vertical={false} />}
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11 }} width={52} tickFormatter={yTickFmt} />
                <Tooltip content={<CustomTooltip seriesMap={seriesMap} percentMode={percentMode} />} />
                {targetValue !== null && (
                  <ReferenceLine
                    y={targetValue}
                    stroke="#c92127"
                    strokeDasharray="5 5"
                    strokeWidth={1.5}
                    label={{ value: options.target_label || `هدف: ${formatNumber(targetValue)}`, position: 'insideTopRight', fill: '#c92127', fontSize: 11 }}
                  />
                )}
                {avgRefValue !== null && (
                  <ReferenceLine
                    y={avgRefValue}
                    stroke="#0ea5e9"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    label={{ value: `میانگین: ${yTickFmt(avgRefValue)}`, position: 'insideBottomRight', fill: '#0ea5e9', fontSize: 10 }}
                  />
                )}
                {visibleSeries.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    stackId={stackId}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(entry) => handlePointClick(entry?.payload ?? entry)}
                  >
                    {needsBarCells &&
                      chartPoints.map((pt, i) => (
                        <Cell
                          key={i}
                          fill={
                            visibleSeries.length === 1
                              ? pointFillColor(pt, i, palette[i % palette.length])
                              : s.color || palette[0]
                          }
                          fillOpacity={isPointMatched(pt) ? 1 : 0.25}
                        />
                      ))}
                    {showValuesLocal && (
                      <LabelList
                        dataKey={s.key}
                        position="top"
                        formatter={(v: unknown) => yTickFmt(Number(v) || 0)}
                        style={{ fontSize: 10, fontWeight: 700 }}
                      />
                    )}
                  </Bar>
                ))}
                {zoomEnabled && canZoom && (
                  <Brush dataKey="name" height={24} stroke="#efa73f" travellerWidth={8} />
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )

  return (
    <div ref={containerRef}>
      {renderCardBody(false)}
      {fullscreen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setFullscreen(false)}
        >
          <div
            className="max-h-[92vh] w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {renderCardBody(true)}
          </div>
        </div>
      )}
    </div>
  )
}

const ChartWidgetView = memo(ChartWidgetViewInner)
export default ChartWidgetView
