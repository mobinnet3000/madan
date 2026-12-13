import { lazy, memo, Suspense, useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle, Plus, LayoutDashboard, ChevronDown, FolderTree,
  Grid2x2, List, Table as TableIcon, Filter, X,
} from 'lucide-react'
import { formatNumber } from '../../utils'
import type {
  FactoryTabBrief,
  FactoryTabReportRun,
  ReportWidgetData,
  ReportWidgetResult,
} from '../../types'
import { tabInputLabel } from '../../utils/outputLabels'
import FilteredListWidget from './FilteredListWidget'
import type { CrossFilterState } from './ChartWidgetView'

const FlowsheetWidget = lazy(() => import('./FlowsheetWidget'))
const ChartWidgetView = lazy(() => import('./ChartWidgetView'))

function ChartSkeleton({ title }: { title: string }) {
  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-bold text-ink-800 dark:text-slate-100">{title}</div>
        <div className="h-6 w-28 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
      </div>
      <div className="h-[260px] w-full animate-pulse rounded-xl bg-slate-100/80 dark:bg-slate-800/50" />
    </div>
  )
}

const cellVal = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'number') return formatNumber(v)
  return String(v)
}

function colSpanClass(col?: 'full' | 'half' | 'third'): string {
  if (col === 'half') return 'lg:col-span-6'
  if (col === 'third') return 'lg:col-span-4'
  return 'lg:col-span-12'
}

interface WidgetTreeItem {
  widget: ReportWidgetResult
  children: WidgetTreeItem[]
}

export default function TabReportPanel({
  run,
  tab,
  onManageWidgets,
}: {
  run: FactoryTabReportRun
  tab: FactoryTabBrief | null
  onManageWidgets?: () => void
}) {
  const metrics = useMemo(() => run.metrics, [run])
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})

  const sectionGroups = useMemo(() => {
    const idSet = new Set(run.widgets.map((w) => w.id))
    const childrenByParent = new Map<number, ReportWidgetResult[]>()
    const roots: ReportWidgetResult[] = []

    for (const w of run.widgets) {
      const pid = w.layout?.parent_id
      if (pid && pid !== w.id && idSet.has(pid)) {
        const list = childrenByParent.get(pid) ?? []
        list.push(w)
        childrenByParent.set(pid, list)
      } else {
        roots.push(w)
      }
    }

    const buildTree = (w: ReportWidgetResult, visited: Set<number>): WidgetTreeItem => {
      visited.add(w.id)
      const kids = (childrenByParent.get(w.id) ?? [])
        .filter((ch) => !visited.has(ch.id))
        .map((ch) => buildTree(ch, new Set(visited)))
      return { widget: w, children: kids }
    }

    const sectionOrder: string[] = []
    const bySec = new Map<string, WidgetTreeItem[]>()
    for (const r of roots) {
      const sec = (r.layout?.section ?? '').trim()
      if (!bySec.has(sec)) {
        sectionOrder.push(sec)
        bySec.set(sec, [])
      }
      bySec.get(sec)!.push(buildTree(r, new Set<number>()))
    }
    return sectionOrder.map((sec) => ({ section: sec, items: bySec.get(sec) ?? [] }))
  }, [run.widgets])

  const [crossFilter, setCrossFilter] = useState<CrossFilterState | null>(null)
  const handleToggleCrossFilter = useCallback((key: string, label: string, sourceTitle: string) => {
    setCrossFilter((prev) =>
      prev && (prev.key === key || prev.label === label) ? null : { key, label, sourceTitle },
    )
  }, [])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-500 dark:text-slate-400">
          <span className="rounded-full bg-slate-900 px-2.5 py-1 font-bold text-white dark:bg-white dark:text-slate-900">{formatNumber(run.record_count)} رکورد</span>
          {metrics.map((m) => (
            <span key={m.key} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {m.label}: <span className="font-bold text-brand-600">{m.value == null ? '—' : formatNumber(m.value)}{m.unit ? ` ${m.unit}` : ''}</span>
            </span>
          ))}
        </div>
        {onManageWidgets && (
          <button
            type="button"
            onClick={onManageWidgets}
            className="btn-secondary !h-8 !px-3 text-xs font-bold flex items-center gap-1.5 shadow-2xs"
            title="ویرایش، افزودن، دسته‌بندی یا مرتب‌سازی ویجت‌های این گزارش"
          >
            <LayoutDashboard className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            <span>ویرایش و تنظیم ویجت‌ها ({run.widgets.length})</span>
          </button>
        )}
      </div>

      {crossFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-300 bg-brand-50/80 px-3.5 py-2 text-xs dark:border-brand-700 dark:bg-brand-950/40">
          <div className="flex items-center gap-2 font-bold text-brand-900 dark:text-brand-200">
            <Filter className="h-3.5 w-3.5 text-brand-600" />
            <span>
              فیلتر متقاطع فعال: «{crossFilter.label}»
              <span className="mr-1.5 font-normal text-ink-500 dark:text-slate-400">
                (انتخاب‌شده از {crossFilter.sourceTitle})
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCrossFilter(null)}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-ink-700 shadow-sm hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" /> پاک کردن فیلتر
          </button>
        </div>
      )}

      {run.widgets.length === 0 && (
        <div className="card p-8 text-center space-y-3 dark:border-slate-800">
          <LayoutDashboard className="mx-auto h-10 w-10 text-slate-400" />
          <p className="font-semibold text-ink-700 dark:text-slate-200">
            برای این گزارش هنوز ویجتی (شاخص KPI، نمودار یا جدول) تعریف نشده است.
          </p>
          <p className="text-xs text-ink-400 dark:text-slate-400">
            با افزودن ویجت، خلاصه عملکرد، روندها و جداول آماری به صورت خودکار در این صفحه نمایش داده می‌شوند.
          </p>
          {onManageWidgets && (
            <div className="pt-2">
              <button
                type="button"
                className="btn-primary !h-9 !px-4 text-xs font-bold inline-flex items-center gap-1.5 shadow-brand-glow"
                onClick={onManageWidgets}
              >
                <Plus className="h-4 w-4" />
                <span>افزودن و طراحی ویجت‌ها</span>
              </button>
            </div>
          )}
        </div>
      )}

      {sectionGroups.map((grp) => {
        const isCollapsed = grp.section ? Boolean(collapsedSections[grp.section]) : false
        if (!grp.section) {
          return (
            <div key="__ungrouped__" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {grp.items.map((node) => (
                <WidgetTreeNode
                  key={node.widget.id}
                  node={node}
                  tab={tab}
                  crossFilter={crossFilter}
                  onToggleCrossFilter={handleToggleCrossFilter}
                />
              ))}
            </div>
          )
        }
        return (
          <div
            key={grp.section}
            className="rounded-2xl border border-brand-200/70 bg-brand-50/20 p-3.5 dark:border-brand-900/50 dark:bg-slate-900/40"
          >
            <button
              type="button"
              onClick={() =>
                setCollapsedSections((p) => ({ ...p, [grp.section]: !p[grp.section] }))
              }
              className="flex w-full items-center justify-between gap-2 pb-2 text-right"
            >
              <div className="flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <span className="text-sm font-extrabold text-brand-900 dark:text-brand-200">
                  {grp.section}
                </span>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                  {grp.items.length} ویجت
                </span>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-brand-600 transition ${isCollapsed ? '' : 'rotate-180'}`}
              />
            </button>
            {!isCollapsed && (
              <div className="mt-1 grid grid-cols-1 gap-4 lg:grid-cols-12">
                {grp.items.map((node) => (
                  <WidgetTreeNode
                    key={node.widget.id}
                    node={node}
                    tab={tab}
                    crossFilter={crossFilter}
                    onToggleCrossFilter={handleToggleCrossFilter}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

const WidgetTreeNode = memo(function WidgetTreeNode({
  node,
  tab,
  crossFilter,
  onToggleCrossFilter,
}: {
  node: WidgetTreeItem
  tab: FactoryTabBrief | null
  crossFilter: CrossFilterState | null
  onToggleCrossFilter: (key: string, label: string, sourceTitle: string) => void
}) {
  const { widget, children } = node
  const [collapsed, setCollapsed] = useState(() => Boolean(widget.layout?.collapsed))
  const isCollapsible = Boolean(widget.layout?.collapsible)

  return (
    <div className={`${colSpanClass(widget.layout?.col_span)} space-y-2.5`}>
      <div className="relative">
        {isCollapsible && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="mb-1 flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-ink-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <span>{widget.title} {children.length > 0 ? `(${children.length} زیرمجموعه)` : ''}</span>
            <ChevronDown className={`h-4 w-4 transition ${collapsed ? '' : 'rotate-180'}`} />
          </button>
        )}
        {!collapsed && (
          <WidgetBlock
            widget={widget}
            tab={tab}
            crossFilter={crossFilter}
            onToggleCrossFilter={onToggleCrossFilter}
          />
        )}
      </div>
      {!collapsed && children.length > 0 && (
        <div className="mr-3 grid grid-cols-1 gap-3 border-r-2 border-brand-300/70 pr-3 dark:border-brand-800/70 lg:grid-cols-12">
          {children.map((ch) => (
            <WidgetTreeNode
              key={ch.widget.id}
              node={ch}
              tab={tab}
              crossFilter={crossFilter}
              onToggleCrossFilter={onToggleCrossFilter}
            />
          ))}
        </div>
      )}
    </div>
  )
})

const WidgetBlock = memo(function WidgetBlock({
  widget,
  tab,
  crossFilter,
  onToggleCrossFilter,
}: {
  widget: ReportWidgetResult
  tab: FactoryTabBrief | null
  crossFilter: CrossFilterState | null
  onToggleCrossFilter: (key: string, label: string, sourceTitle: string) => void
}) {
  const handleToggle = useCallback(
    (k: string, l: string) => onToggleCrossFilter(k, l, widget.title),
    [onToggleCrossFilter, widget.title],
  )

  if (widget.error) {
    return (
      <div className="card p-4">
        <div className="mb-2 text-sm font-bold text-ink-700 dark:text-slate-200">{widget.title}</div>
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {widget.error}
        </div>
      </div>
    )
  }
  const data = widget.data
  if (!data) return null
  if (widget.type === 'kpi') return <KpiWidget title={widget.title} data={data} />
  if (widget.type === 'stat_table') return <StatTableWidget title={widget.title} data={data} tab={tab} />
  if (widget.type === 'group_table') {
    return (
      <GroupTableWidget
        title={widget.title}
        data={data}
        tab={tab}
        crossFilter={crossFilter}
        onToggleCrossFilter={handleToggle}
      />
    )
  }
  if (widget.type === 'chart') {
    return (
      <Suspense fallback={<ChartSkeleton title={widget.title} />}>
        <ChartWidgetView
          title={widget.title}
          data={data}
          crossFilter={crossFilter}
          onToggleCrossFilter={handleToggle}
        />
      </Suspense>
    )
  }
  if (widget.type === 'filtered_list') return <FilteredListWidget title={widget.title} data={data} />
  if (widget.type === 'flowsheet') {
    return (
      <Suspense fallback={<ChartSkeleton title={widget.title} />}>
        <FlowsheetWidget title={widget.title} data={data} />
      </Suspense>
    )
  }
  return null
})

const KpiWidget = memo(function KpiWidget({ title, data }: { title: string; data: ReportWidgetData }) {
  const allCards = data.cards ?? []
  const visibleCards = useMemo(() => allCards.filter((c) => !c.hidden), [allCards])
  const defaultMode = data.display?.layout_mode ?? 'grid'
  const [viewMode, setViewMode] = useState<'grid' | 'stack' | 'table'>(defaultMode)
  const columns = data.display?.columns ?? 'auto'
  const tableOrient = data.display?.table_orientation ?? 'rows'
  const showSubStats = data.display?.show_sub_stats !== false
  const hasAnySub = showSubStats && visibleCards.some((c) => Object.keys(c.sub ?? {}).length > 0)

  const gridColsCls =
    columns === 1
      ? 'grid-cols-1'
      : columns === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : columns === 3
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          : columns === 4
            ? 'grid-cols-2 lg:grid-cols-4'
            : columns === 6
              ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
              : 'grid-cols-2 lg:grid-cols-4'

  const renderCardValue = (c: (typeof visibleCards)[number]) =>
    c.value == null || c.value === ''
      ? '—'
      : typeof c.value === 'string'
        ? c.value
        : formatNumber(c.value)

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold text-ink-700 dark:text-slate-200">{title}</div>
        {visibleCards.length > 1 && (
          <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-md p-1 transition ${viewMode === 'grid' ? 'bg-white text-brand-600 shadow-2xs dark:bg-slate-900' : 'text-ink-400 hover:text-ink-700'}`}
              title="نمایش کنار هم (شبکه‌ای)"
            >
              <Grid2x2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('stack')}
              className={`rounded-md p-1 transition ${viewMode === 'stack' ? 'bg-white text-brand-600 shadow-2xs dark:bg-slate-900' : 'text-ink-400 hover:text-ink-700'}`}
              title="نمایش زیر هم (لیستی)"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`rounded-md p-1 transition ${viewMode === 'table' ? 'bg-white text-brand-600 shadow-2xs dark:bg-slate-900' : 'text-ink-400 hover:text-ink-700'}`}
              title="نمایش در قالب جدول"
            >
              <TableIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {visibleCards.length === 0 ? (
        <div className="text-xs text-ink-400">کارت شاخص فعالی برای نمایش وجود ندارد.</div>
      ) : viewMode === 'table' ? (
        tableOrient === 'columns' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  {visibleCards.map((c, i) => (
                    <th key={c.key || i} className="px-3 py-2 font-semibold">
                      <div>{c.label}</div>
                      {c.unit && <div className="text-[10px] font-normal text-ink-400">({c.unit})</div>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {visibleCards.map((c, i) => (
                    <td key={c.key || i} className="px-3 py-2.5 font-extrabold text-slate-900 dark:text-white">
                      {renderCardValue(c)}
                      {c.error && <div className="mt-0.5 text-[10px] font-normal text-rose-600">{c.error}</div>}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold">شاخص</th>
                  <th className="px-3 py-2 font-semibold">مقدار</th>
                  {hasAnySub && <th className="px-3 py-2 font-semibold">آمار تکمیلی</th>}
                  <th className="px-3 py-2 font-semibold">تعداد ردیف مبنا</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
                {visibleCards.map((c, i) => (
                  <tr key={c.key || i} className="transition hover:bg-ink-50/50 dark:hover:bg-slate-800/50">
                    <td className="px-3 py-2 text-xs text-ink-400">{formatNumber(i + 1)}</td>
                    <td className="px-3 py-2 font-medium text-ink-800 dark:text-slate-100">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{c.label}</span>
                        {c.filtered && (
                          <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                            فیلترشده
                          </span>
                        )}
                      </div>
                      {c.error && <div className="mt-0.5 text-[11px] text-rose-600">{c.error}</div>}
                    </td>
                    <td className="px-3 py-2 font-extrabold text-slate-900 dark:text-white">
                      {renderCardValue(c)}
                      {c.unit && c.value != null && c.value !== '' && (
                        <span className="mr-1 text-xs font-semibold text-ink-500 dark:text-slate-400">{c.unit}</span>
                      )}
                    </td>
                    {hasAnySub && (
                      <td className="px-3 py-2 text-xs text-ink-500 dark:text-slate-400">
                        {Object.keys(c.sub ?? {}).length
                          ? Object.entries(c.sub)
                              .map(([k, v]) => `${statLabel(k)}: ${v == null ? '—' : formatNumber(v)}`)
                              .join(' · ')
                          : '—'}
                      </td>
                    )}
                    <td className="px-3 py-2 text-xs text-ink-500 dark:text-slate-400">
                      {formatNumber(c.matched_count ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : viewMode === 'stack' ? (
        <div className="space-y-2">
          {visibleCards.map((c, i) => (
            <div
              key={c.key || i}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800/50"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-ink-800 dark:text-slate-100">{c.label}</span>
                  {c.filtered && (
                    <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 ring-1 ring-brand-200 dark:bg-brand-950/40 dark:text-brand-300">
                      {formatNumber(c.matched_count ?? 0)} ردیف
                    </span>
                  )}
                </div>
                {showSubStats && !!Object.keys(c.sub ?? {}).length && (
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-ink-400 dark:text-slate-400">
                    {Object.entries(c.sub).map(([k, v]) => (
                      <span key={k}>
                        {statLabel(k)}: <span className="font-semibold text-ink-600 dark:text-slate-300">{v == null ? '—' : formatNumber(v)}</span>
                      </span>
                    ))}
                  </div>
                )}
                {c.error && (
                  <div className="mt-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                    {c.error}
                  </div>
                )}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xl font-extrabold text-slate-900 dark:text-white">{renderCardValue(c)}</span>
                {c.unit && c.value != null && c.value !== '' && (
                  <span className="text-xs font-bold text-ink-500 dark:text-slate-400">{c.unit}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={`grid gap-3 ${gridColsCls}`}>
          {visibleCards.map((c, i) => (
            <div
              key={c.key || i}
              className={`rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/50 ${
                c.col_span === 2 ? 'col-span-2' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="text-xs text-ink-500 dark:text-slate-400">{c.label}</div>
                {c.filtered && (
                  <span
                    className="shrink-0 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 ring-1 ring-brand-200 dark:bg-brand-950/40 dark:text-brand-300 dark:ring-brand-800/60"
                    title="این شاخص فقط روی ردیف‌های مطابق با فیلتر شرطی محاسبه شده است"
                  >
                    {formatNumber(c.matched_count ?? 0)} ردیف فیلترشده
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <div className="text-xl font-extrabold text-slate-900 dark:text-white">{renderCardValue(c)}</div>
                {c.unit && c.value != null && c.value !== '' && (
                  <span className="text-xs font-bold text-ink-500 dark:text-slate-400">{c.unit}</span>
                )}
              </div>
              {c.error && (
                <div className="mt-1.5 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  {c.error}
                </div>
              )}
              {showSubStats && !!Object.keys(c.sub ?? {}).length && (
                <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink-400 dark:text-slate-500">
                  {Object.entries(c.sub).map(([k, v]) => (
                    <span key={k}>{statLabel(k)}: <span className="font-semibold text-ink-600 dark:text-slate-300">{v == null ? '—' : formatNumber(v)}</span></span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
})

const StatTableWidget = memo(function StatTableWidget({ title, data, tab }: { title: string; data: ReportWidgetData; tab: FactoryTabBrief | null }) {
  const cols = data.columns ?? []
  const rows = data.rows ?? []
  return (
    <div className="card overflow-hidden">
      <div className="px-4 pt-4 text-sm font-bold text-ink-700 dark:text-slate-200">{title}</div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
              <th className="px-4 py-2.5 font-semibold">پارامتر</th>
              {cols.filter((c) => c !== 'field' && c !== 'label').map((c) => (
                <th key={c} className="px-4 py-2.5 font-semibold">{statLabel(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
            {rows.map((r, i) => (
              <tr key={i} className="transition hover:bg-ink-50/50 dark:hover:bg-slate-800/50">
                <td className="px-4 py-2.5 font-medium text-ink-700 dark:text-slate-200">{fieldLabel(String(r.field ?? ''), String(r.label ?? ''), tab)}</td>
                {cols.filter((c) => c !== 'field' && c !== 'label').map((c) => (
                  <td key={c} className="px-4 py-2.5 dark:text-slate-300">{cellVal(r[c])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
})

const GroupTableWidget = memo(function GroupTableWidget({
  title,
  data,
  tab,
  crossFilter = null,
  onToggleCrossFilter,
}: {
  title: string
  data: ReportWidgetData
  tab: FactoryTabBrief | null
  crossFilter?: CrossFilterState | null
  onToggleCrossFilter?: (key: string, label: string) => void
}) {
  const cols = data.columns ?? []
  const rows = data.rows ?? []
  const total = data.total
  return (
    <div className="card overflow-hidden">
      <div className="px-4 pt-4 text-sm font-bold text-ink-700 dark:text-slate-200">{title}</div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
              <th className="px-4 py-2.5 font-semibold">گروه</th>
              <th className="px-4 py-2.5 font-semibold">تعداد</th>
              {cols.filter((c) => c !== 'label' && c !== 'count').map((c) => (
                <th key={c} className="px-4 py-2.5 font-semibold">{aggColLabel(c, tab)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
            {rows.map((r, i) => {
              const rKey = String(r.key ?? r.label ?? '')
              const rLbl = String(r.label ?? '—')
              const matched = !crossFilter || rKey === crossFilter.key || rLbl === crossFilter.label
              return (
                <tr
                  key={i}
                  onClick={() => onToggleCrossFilter?.(rKey, rLbl)}
                  className={`cursor-pointer transition ${
                    crossFilter && matched
                      ? 'bg-brand-50/80 font-bold dark:bg-brand-950/35'
                      : crossFilter && !matched
                        ? 'opacity-40 hover:opacity-80'
                        : 'hover:bg-ink-50/50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <td className="px-4 py-2.5 font-medium text-ink-700 dark:text-slate-200">{rLbl}</td>
                  <td className="px-4 py-2.5 dark:text-slate-300">{cellVal(r.count)}</td>
                  {cols.filter((c) => c !== 'label' && c !== 'count').map((c) => (
                    <td key={c} className="px-4 py-2.5 dark:text-slate-300">{cellVal(r[c])}</td>
                  ))}
                </tr>
              )
            })}
            {total && (
              <tr className="bg-ink-50/70 font-bold dark:bg-slate-800/70">
                <td className="px-4 py-2.5 text-ink-800 dark:text-slate-100">{String(total.label ?? 'جمع کل')}</td>
                <td className="px-4 py-2.5 dark:text-slate-200">{cellVal(total.count)}</td>
                {cols.filter((c) => c !== 'label' && c !== 'count').map((c) => (
                  <td key={c} className="px-4 py-2.5 dark:text-slate-200">{cellVal(total[c])}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
})

function statLabel(s: string): string {
  return { sum: 'جمع کل', avg: 'میانگین', min: 'کمینه', max: 'بیشینه', count: 'تعداد مقدار' }[s] ?? s
}

function fieldLabel(ref: string, label: string, tab: FactoryTabBrief | null): string {
  if (label && label !== ref) return label
  const [src, key] = ref.split('.')
  if (src === 'in') return tabInputLabel(tab, key ?? ref)
  const found = tab?.outputs.find((o) => o.key === (key ?? ref))?.name
  return found || ref
}

function aggColLabel(col: string, tab: FactoryTabBrief | null): string {
  const idx = col.lastIndexOf('__')
  if (idx < 0) return col
  const ref = col.slice(0, idx)
  const stat = col.slice(idx + 2)
  return `${fieldLabel(ref, ref, tab)} (${statLabel(stat)})`
}
