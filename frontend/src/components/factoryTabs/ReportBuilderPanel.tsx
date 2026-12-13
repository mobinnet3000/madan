import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  Trash2,
  Loader2,
  AlertTriangle,
  Save,
  Pencil,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  Sparkles,
  LayoutDashboard,
  BarChart3,
  SlidersHorizontal,
  ChevronRight,
  Info,
  FolderTree,
  Copy,
  CopyPlus,
  ClipboardPaste,
  X,
  Upload,
  GripVertical,
} from 'lucide-react'
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../ui/Toast'
import { hasPerm, hasTabPerm } from '../../constants'
import {
  createFactoryTabReport,
  createFactoryTabWidget,
  deleteFactoryTabReport,
  deleteFactoryTabWidget,
  getFactoryTabFormulaVars,
  getFactoryTabReports,
  updateFactoryTabReport,
  updateFactoryTabWidget,
  type TabFormulaVar,
} from '../../api/factoryTabs'
import type {
  FactoryTabBrief,
  FactoryTabReport,
  FactoryTabReportMetric,
  FactoryTabWidget,
  FactoryTabWidgetType,
  FilterRule,
  FlowsheetCanvas,
  FlowsheetEdge,
  FlowsheetNodeConfig,
  FlowsheetZone,
  WidgetLayoutConfig,
} from '../../types'
import FilteredListBuilder, { type FilteredListConfigState } from './FilteredListBuilder'
import FlowsheetBuilder, { createEmptyFlowsheet, type FlowsheetConfigState } from './FlowsheetBuilder'
import ChartWidgetEditor, {
  hydrateChartConfig,
  makeDefaultChartConfig,
  serializeChartConfig,
  type ChartConfigState,
} from './ChartWidgetEditor'
import FilterRuleEditor, { type FilterFieldOption } from './FilterRuleEditor'
import KpiWidgetEditor, {
  buildKpiWidgetConfig,
  emptyKpiCard,
  parseKpiWidgetConfig,
  type KpiWidgetDraft,
  type KpiCardState,
} from './KpiWidgetEditor'
import {
  clearCopiedWidget,
  copyWidgetToClipboard,
  getCopiedWidget,
  prepareWidgetClonePayload,
  subscribeCopiedWidget,
  type CopiedWidgetPayload,
} from '../../features/widgetClipboard'
import BulkWidgetsModal from './BulkWidgetsModal'

const AGGS = ['sum', 'avg', 'min', 'max', 'count'] as const
const AGG_LABEL: Record<string, string> = { sum: 'جمع', avg: 'میانگین', min: 'کمینه', max: 'بیشینه', count: 'تعداد' }
const GROUP_BYS = ['line', 'contractor', 'date', 'week', 'month', 'hour', 'field_value'] as const
const GROUP_LABEL: Record<string, string> = {
  line: 'خط تولید', contractor: 'پیمانکار', date: 'روز', week: 'هفته',
  month: 'ماه', hour: 'ساعت', field_value: 'مقدار یک فیلد',
}
const TAB_FILTERS = ['line', 'contractor', 'date_from', 'date_to'] as const
const DOWNTIME_FILTERS = ['line', 'shift', 'device', 'failure_cause', 'date_from', 'date_to'] as const
const FILTER_LABEL: Record<string, string> = {
  line: 'خط تولید',
  contractor: 'پیمانکار',
  shift: 'شیفت',
  device: 'دستگاه',
  failure_cause: 'علت خرابی',
  date_from: 'از تاریخ',
  date_to: 'تا تاریخ',
}
const WIDGET_TYPES: { value: FactoryTabWidgetType; label: string; desc: string }[] = [
  { value: 'kpi', label: 'شاخص‌ها (KPI)', desc: 'کارت‌های آماری بزرگ برای نمایش مجموع، میانگین یا متریک‌ها' },
  { value: 'stat_table', label: 'جدول آماری فیلدها', desc: 'جدول تجمیعی مقادیر با ستون‌های جمع، میانگین، کمینه و بیشینه' },
  { value: 'group_table', label: 'جدول گروه‌بندی', desc: 'جدول گروه‌بندی داده‌ها بر اساس خط، پیمانکار، تاریخ یا فیلد دیگر' },
  { value: 'chart', label: 'نمودار تحلیلی', desc: 'نمودار میله‌ای، خطی یا دایره‌ای روندهای تولید و متغیرها' },
  { value: 'filtered_list', label: 'لیست فیلترشده (سبک اکسل)', desc: 'فیلتر کردن رکوردهای تب بر اساس شروط و جستجو، همراه با جدول تعاملی فیلتر ستونی و خروجی اکسل' },
  { value: 'flowsheet', label: 'فلوشیت گرافیکی خط و تجهیزات', desc: 'رسم گرافیکی خط فرآوری با آیکون‌های معدنی و باکس اطلاعات جامع توقفات و کارکرد هر دستگاه' },
]
const METRIC_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

const emptyMetric = (): FactoryTabReportMetric => ({ key: '', label: '', formula: '', unit: '' })
const emptyLayout = (): WidgetLayoutConfig => ({
  section: '',
  parent_id: null,
  col_span: 'full',
  collapsible: false,
  collapsed: false,
})

export default function ReportBuilderPanel({
  tab,
  scope = 'tab',
  factoryId,
  onReportsChanged,
}: {
  tab: FactoryTabBrief | null
  scope?: 'tab' | 'downtime'
  factoryId?: number | null
  onReportsChanged?: () => void
}) {
  const { user } = useAuth()
  const { notify } = useToast()
  const isLegacyDowntimeScope = scope === 'downtime' && (!tab || !tab.id)
  const isDowntime = scope === 'downtime' || tab?.tab_type === 'downtime'
  const canManage = Boolean(
    user?.is_superuser ||
      user?.role === 'admin' ||
      hasPerm(user?.permissions, 'factory-tabs.widgets') ||
      hasPerm(user?.permissions, 'factory-tabs.manage') ||
      (tab?.id && (hasTabPerm(user?.permissions, tab.id, 'widgets') || hasTabPerm(user?.permissions, tab.id, 'manage'))),
  )
  const allowedFilters = isDowntime ? DOWNTIME_FILTERS : TAB_FILTERS

  const [reports, setReports] = useState<FactoryTabReport[]>([])
  const [reportId, setReportId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [filters, setFilters] = useState<string[]>([...allowedFilters])
  const [metrics, setMetrics] = useState<FactoryTabReportMetric[]>([emptyMetric()])
  const [focusMetric, setFocusMetric] = useState<number | null>(null)
  const metricRefs = useRef<Record<number, HTMLTextAreaElement | null>>({})
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingWidget, setEditingWidget] = useState<FactoryTabWidget | null>(null)
  const [wType, setWType] = useState<FactoryTabWidgetType>('kpi')
  const [wTitle, setWTitle] = useState('')
  const [wLayout, setWLayout] = useState<WidgetLayoutConfig>(() => emptyLayout())
  const [wKpiDraft, setWKpiDraft] = useState<KpiWidgetDraft>(() => ({
    cards: [emptyKpiCard('k1')],
    display: { layout_mode: 'grid', columns: 'auto', table_orientation: 'rows' },
    rules: [],
    match: 'all',
    search: '',
  }))
  const [wSources, setWSources] = useState<string[]>(['out', 'in'])
  const [wFields, setWFields] = useState<string[]>([])
  const [wStats, setWStats] = useState<string[]>(['sum', 'avg'])
  const [wGroupBy, setWGroupBy] = useState<string>('line')
  const [wGroupField, setWGroupField] = useState('')
  const [wSort, setWSort] = useState('count_desc')
  const [wSortField, setWSortField] = useState('')
  const [wSortStat, setWSortStat] = useState('sum')
  const [wLimit, setWLimit] = useState(50)
  const [wIncludeTotal, setWIncludeTotal] = useState(true)
  const [wChartCfg, setWChartCfg] = useState<ChartConfigState>(() => makeDefaultChartConfig())
  const [draggingWidgetId, setDraggingWidgetId] = useState<number | null>(null)
  const [dragTarget, setDragTarget] = useState<{ id: number; pos: 'before' | 'after' } | null>(null)
  const [reordering, setReordering] = useState(false)
  const [wFiltered, setWFiltered] = useState<FilteredListConfigState>({
    columns: [],
    rules: [],
    match: 'all',
    search: '',
    sort_by: 'meta.date',
    sort_dir: 'desc',
    limit: 500,
    show_summary: true,
  })
  const [wFlowsheet, setWFlowsheet] = useState<FlowsheetConfigState>(() => createEmptyFlowsheet())
  const [wActive, setWActive] = useState(true)
  const [wSaving, setWSaving] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [copiedWidget, setCopiedWidget] = useState<CopiedWidgetPayload | null>(() => getCopiedWidget())
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)

  useEffect(() => subscribeCopiedWidget(setCopiedWidget), [])

  const [metricKeys, setMetricKeys] = useState<string[]>([])
  const [formulaVars, setFormulaVars] = useState<TabFormulaVar[]>([])
  const editorRef = useRef<HTMLDivElement>(null)

  const report = useMemo(() => reports.find((r) => String(r.id) === reportId) ?? null, [reports, reportId])

  const numericRefs = useMemo(() => {
    if (!tab) return [] as { ref: string; label: string; group?: string }[]
    const out = tab.outputs.map((o) => ({ ref: `out.${o.key}`, label: o.name, group: 'خروجی‌های این تب' }))
    const inn = tab.inputs.filter((i) => i.input_type === 'number').map((i) => ({ ref: `in.${i.key}`, label: i.name, group: 'ورودی‌های عددی این تب' }))
    const cross = formulaVars
      .filter((v) => v.var.includes('.'))
      .map((v) => ({ ref: `${v.var.split('.')[0]}.in.${v.var.split('.').slice(1).join('.')}`, label: v.label, group: v.group }))
    return [...out, ...inn, ...cross]
  }, [tab, formulaVars])

  const catRefs = useMemo(() => {
    if (!tab) return [] as { ref: string; label: string }[]
    return tab.inputs.filter((i) => i.input_type === 'select' || i.input_type === 'text').map((i) => ({ ref: `in.${i.key}`, label: i.name }))
  }, [tab])

  const allFilterFields = useMemo<FilterFieldOption[]>(() => {
    const base: FilterFieldOption[] = isDowntime
      ? [
          { key: 'meta.date', label: 'تاریخ', type: 'date' },
          { key: 'meta.line', label: 'خط تولید', type: 'text' },
        ]
      : [
          { key: 'meta.date', label: 'تاریخ شروع', type: 'date' },
          { key: 'meta.date_to', label: 'تاریخ پایان', type: 'date' },
          { key: 'meta.line', label: 'خط تولید', type: 'text' },
          { key: 'meta.contractor', label: 'پیمانکار', type: 'text' },
          { key: 'meta.hour', label: 'ساعت', type: 'text' },
          { key: 'meta.note', label: 'توضیحات', type: 'text' },
        ]
    if (!tab) return base
    const ins: FilterFieldOption[] = tab.inputs.map((i) => ({
      key: `in.${i.key}`,
      label: isDowntime ? i.name : `ورودی: ${i.name}`,
      type: i.input_type === 'number' ? 'number' : 'text',
      options: i.input_type === 'select' ? i.options : undefined,
    }))
    const outs: FilterFieldOption[] = tab.outputs.map((o) => ({
      key: `out.${o.key}`,
      label: isDowntime ? o.name : `خروجی: ${o.name}`,
      type: 'number',
    }))
    return [...base, ...ins, ...outs]
  }, [tab, isDowntime])

  useEffect(() => {
    setMetricKeys(metrics.map((m) => m.key.trim()).filter(Boolean))
  }, [metrics])

  const formulaVars2 = useMemo(() => {
    const vars: { var: string; label: string; group: string }[] = [
      { var: 'record_count', label: 'تعداد رکورد', group: 'پایه' },
    ]
    numericRefs.forEach((r) => {
      AGGS.forEach((a) => vars.push({
        var: `${r.ref}__${a}`,
        label: `${r.label} (${AGG_LABEL[a]})`,
        group: r.group ?? 'فیلدها',
      }))
    })
    metricKeys.forEach((k) => vars.push({ var: k, label: `متریک: ${k}`, group: 'متریک‌ها' }))
    return vars
  }, [numericRefs, metricKeys])

  const load = useCallback(async () => {
    if (!tab || (isLegacyDowntimeScope && !factoryId)) { setLoading(false); setReports([]); setReportId(''); return }
    setLoading(true)
    try {
      const [list, vars] = await Promise.all([
        isLegacyDowntimeScope
          ? getFactoryTabReports({ scope: 'downtime', factory: factoryId! })
          : getFactoryTabReports({ tab: tab.id }),
        isDowntime
          ? Promise.resolve([] as TabFormulaVar[])
          : getFactoryTabFormulaVars(tab.id).catch(() => [] as TabFormulaVar[]),
      ])
      setFormulaVars(vars)
      setReports(list)
      setReportId((prev) => {
        if (list.some((r) => String(r.id) === prev)) return prev
        const def = list.find((r) => r.is_default) ?? list[0]
        return def ? String(def.id) : ''
      })
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در دریافت گزارش‌ها', 'error') }
    finally { setLoading(false) }
  }, [tab, isLegacyDowntimeScope, isDowntime, factoryId, notify])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (report) {
      setName(report.name)
      setDescription(report.description || '')
      setIsDefault(report.is_default)
      setFilters(report.filters.length ? [...report.filters] : [...allowedFilters])
      setMetrics(report.metrics.length ? report.metrics.map((m) => ({ ...m })) : [emptyMetric()])
    } else {
      setName(tab ? `گزارش جامع ${tab.name}` : '')
      setDescription('')
      setIsDefault(true)
      setFilters([...allowedFilters])
      setMetrics([emptyMetric()])
    }
  }, [report, tab, allowedFilters])

  const toggle = (arr: string[], v: string, set: (x: string[]) => void) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  const insertMetricVar = (v: string) => {
    if (focusMetric == null) return
    const ta = metricRefs.current[focusMetric]
    if (!ta) return
    const s = ta.selectionStart ?? ta.value.length
    const e = ta.selectionEnd ?? ta.value.length
    const next = ta.value.slice(0, s) + v + ta.value.slice(e)
    setMetrics((prev) => prev.map((m, i) => (i === focusMetric ? { ...m, formula: next } : m)))
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(s + v.length, s + v.length) })
  }

  const saveReport = async () => {
    if (!tab) return
    if (!name.trim()) { notify('نام گزارش الزامی است', 'error'); return }
    const cleanMetrics = metrics.filter((m) => m.key.trim() || m.label.trim() || m.formula.trim())
    const seen = new Set<string>()
    for (const m of cleanMetrics) {
      if (!m.key.trim() || !METRIC_KEY_RE.test(m.key.trim())) { notify('کلید متریک باید انگلیسی (حروف/عدد/_) باشد', 'error'); return }
      if (seen.has(m.key)) { notify(`کلید متریک تکراری «${m.key}»`, 'error'); return }
      seen.add(m.key)
      if (!m.formula.trim()) { notify(`فرمول متریک «${m.key}» خالی است`, 'error'); return }
    }
    const buildReportTarget = () =>
      isLegacyDowntimeScope
        ? { scope: 'downtime' as const, factory: factoryId!, tab: null }
        : { scope: 'tab' as const, tab: tab!.id }

    setSaving(true)
    try {
      const payload = {
        ...buildReportTarget(),
        name: name.trim(), description,
        is_default: isDefault, filters, metrics: cleanMetrics,
      }
      if (report) {
        await updateFactoryTabReport(report.id, payload)
        notify('گزارش به‌روزرسانی شد')
      } else {
        const created = await createFactoryTabReport(payload)
        setReportId(String(created.id))
        notify('گزارش ساخته شد')
      }
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در ذخیره گزارش', 'error') }
    finally { setSaving(false) }
  }

  const removeReport = async () => {
    if (!report || !window.confirm(`گزارش «${report.name}» حذف شود؟`)) return
    setSaving(true)
    try {
      await deleteFactoryTabReport(report.id)
      notify('گزارش حذف شد')
      setReportId('')
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در حذف', 'error') }
    finally { setSaving(false) }
  }

  // ایجاد خودکار گزارش کامل با ۳ ویجت هوشمند
  const createDefaultReportWithWidgets = async () => {
    if (!tab || (isLegacyDowntimeScope && !factoryId)) return
    setSaving(true)
    try {
      const rep = await createFactoryTabReport({
        ...(isLegacyDowntimeScope ? { scope: 'downtime' as const, factory: factoryId!, tab: null } : { scope: 'tab' as const, tab: tab.id }),
        name: name.trim() || `گزارش جامع ${tab.name}`,
        description: 'گزارش تحلیلی همراه با ویجت‌های شاخص، نمودار و جدول',
        is_default: true,
        filters: [...allowedFilters],
        metrics: [],
      })

      // 1. KPI Widget
      const kpiCards: KpiCardState[] = [
        { ...emptyKpiCard('k1'), kind: 'count', label: isDowntime ? 'تعداد رخدادهای توقف' : 'تعداد کل رکوردها', sub: [] },
      ]
      if (isDowntime) {
        kpiCards.push(
          { ...emptyKpiCard('k2'), kind: 'stat', label: 'مجموع ساعت توقف', field: 'in.downtime_hours', stat: 'sum', sub: ['avg', 'min', 'max'], unit: 'ساعت' },
          { ...emptyKpiCard('k3'), kind: 'stat', label: 'مجموع ساعت کارکرد', field: 'in.runtime_hours', stat: 'sum', sub: ['avg', 'min', 'max'], unit: 'ساعت' },
          { ...emptyKpiCard('k4'), kind: 'formula', label: 'درصد کارکرد مفید', formula: 'k3 / (k3 + k2) * 100', unit: '٪', on_error: 'zero' },
        )
      } else {
        const outList = (tab.outputs ?? []).slice(0, 3)
        outList.forEach((o, i) => {
          const text = (o.name + o.key + (o.unit || '')).toLowerCase()
          const isAvg = ['درصد', 'عیار', 'رطوبت', 'راندمان', '%'].some(k => text.includes(k))
          kpiCards.push({
            ...emptyKpiCard(`k${i + 2}`),
            kind: 'stat',
            label: o.name,
            unit: o.unit || '',
            field: `out.${o.key}`,
            stat: isAvg ? 'avg' : 'sum',
            sub: ['avg', 'min', 'max'],
          })
        })
      }
      await createFactoryTabWidget(rep.id, {
        widget_type: 'kpi',
        title: 'شاخص‌های کلیدی عملکرد (KPI)',
        order: 0,
        is_active: true,
        config: buildKpiWidgetConfig({
          cards: kpiCards,
          display: { layout_mode: 'grid', columns: 'auto', table_orientation: 'rows' },
          rules: [],
          match: 'all',
          search: '',
        }),
      })

      // 2. Chart Widget
      const firstNumRef = isDowntime
        ? 'in.downtime_hours'
        : numericRefs[0]?.ref ?? (tab.outputs[0] ? `out.${tab.outputs[0].key}` : '')
      if (firstNumRef) {
        await createFactoryTabWidget(rep.id, {
          widget_type: 'chart',
          title: isDowntime ? 'نمودار روند روزانه ساعات توقف' : `نمودار روند روزانه ${numericRefs[0]?.label || 'خروجی'}`,
          order: 1,
          is_active: true,
          config: {
            chart: 'bar',
            group_by: 'date',
            value: { field: firstNumRef, stat: 'sum' },
            sort: 'label_asc',
            limit: 15,
          },
        })
      }

      // 3. Stat table Widget
      await createFactoryTabWidget(rep.id, {
        widget_type: 'stat_table',
        title: isDowntime ? 'جدول آماری توقف، کارکرد و تناژ' : 'جدول آماری مقادیر و خروجی‌ها',
        order: 2,
        is_active: true,
        config: {
          sources: ['out', 'in'],
          stats: ['sum', 'avg', 'min', 'max'],
        },
      })

      notify('گزارش و ویجت‌های تحلیلی با موفقیت ایجاد شدند!')
      await load()
      setReportId(String(rep.id))
      onReportsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ایجاد گزارش و ویجت‌های پیش‌فرض', 'error')
    } finally {
      setSaving(false)
    }
  }

  const ensureActiveReport = async (): Promise<FactoryTabReport | null> => {
    if (report) return report
    if (!tab || (isDowntime && !factoryId)) return null
    setSaving(true)
    try {
      const payload = {
        ...(isDowntime ? { scope: 'downtime' as const, factory: factoryId!, tab: null } : { tab: tab.id }),
        name: name.trim() || `گزارش تحلیلی ${tab.name}`,
        description: description || 'گزارش تحلیلی',
        is_default: true,
        filters: filters.length ? filters : [...allowedFilters],
        metrics: [],
      }
      const created = await createFactoryTabReport(payload)
      notify(`گزارش «${created.name}» ساخته شد`)
      await load()
      setReportId(String(created.id))
      onReportsChanged?.()
      return created
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ساخت گزارش برای ویجت', 'error')
      return null
    } finally {
      setSaving(false)
    }
  }

  const populateWidgetEditor = (
    spec: { widget_type: FactoryTabWidgetType; title: string; is_active?: boolean; config?: Record<string, unknown> },
    editTarget: FactoryTabWidget | null,
  ) => {
    setEditingWidget(editTarget)
    setWType(spec.widget_type)
    setWTitle(spec.title)
    setWActive(spec.is_active !== false)
    const c = (spec.config ?? {}) as Record<string, unknown>
    const lay = (c.layout as WidgetLayoutConfig | undefined) ?? {}
    setWLayout({
      section: lay.section ?? '',
      parent_id: lay.parent_id ?? null,
      col_span: lay.col_span ?? 'full',
      collapsible: Boolean(lay.collapsible),
      collapsed: Boolean(lay.collapsed),
    })
    if (spec.widget_type === 'kpi') {
      setWKpiDraft(parseKpiWidgetConfig(c))
    } else if (spec.widget_type === 'stat_table') {
      setWSources((c.sources as string[] | undefined) ?? ['out', 'in'])
      setWFields((c.fields as string[] | undefined) ?? [])
      setWStats((c.stats as string[] | undefined) ?? ['sum', 'avg'])
    } else if (spec.widget_type === 'group_table') {
      setWGroupBy(String(c.group_by ?? 'line'))
      setWGroupField(String(c.field ?? ''))
      setWFields((c.fields as string[] | undefined) ?? [])
      setWStats((c.stats as string[] | undefined) ?? ['sum', 'avg'])
      setWSort(String(c.sort ?? 'count_desc'))
      setWSortField(String(c.sort_field ?? ''))
      setWSortStat(String(c.sort_stat ?? 'sum'))
      setWLimit(Number(c.limit ?? 50))
      setWIncludeTotal(c.include_total !== false)
    } else if (spec.widget_type === 'filtered_list') {
      setWFiltered({
        columns: ((c.columns as string[] | undefined) ?? []).map(String),
        rules: (c.rules as FilterRule[] | undefined) ?? [],
        match: c.match === 'any' ? 'any' : 'all',
        search: String(c.search ?? ''),
        sort_by: String(c.sort_by ?? 'meta.date'),
        sort_dir: c.sort_dir === 'asc' ? 'asc' : 'desc',
        limit: Number(c.limit ?? 500),
        show_summary: c.show_summary !== false,
      })
    } else if (spec.widget_type === 'flowsheet') {
      const def = createEmptyFlowsheet()
      setWFlowsheet({
        canvas: { ...def.canvas, ...((c.canvas as Partial<FlowsheetCanvas>) ?? {}) },
        zones: (c.zones as FlowsheetZone[] | undefined) ?? [],
        nodes: ((c.nodes as FlowsheetNodeConfig[] | undefined) ?? []).map((n) => ({
          ...n,
          filters: n.filters ?? [],
          callout: {
            enabled: n.callout?.enabled !== false,
            position: n.callout?.position ?? 'bottom',
            title: n.callout?.title ?? '',
            rows: n.callout?.rows ?? [],
          },
        })),
        edges: (c.edges as FlowsheetEdge[] | undefined) ?? [],
      })
    } else {
      setWChartCfg(hydrateChartConfig(c, numericRefs[0]?.ref ?? ''))
    }
    setEditorOpen(true)
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 100)
  }

  const openNewWidget = async () => {
    const activeReport = await ensureActiveReport()
    if (!activeReport) return

    setEditingWidget(null)
    setWType('kpi')
    setWTitle('')
    setWActive(true)
    setWLayout(emptyLayout())
    setWKpiDraft({
      cards: [{ ...emptyKpiCard('k1'), field: numericRefs[0]?.ref ?? '' }],
      display: { layout_mode: 'grid', columns: 'auto', table_orientation: 'rows', show_sub_stats: true },
      rules: [],
      match: 'all',
      search: '',
    })
    setWSources(['out', 'in'])
    setWFields([])
    setWStats(['sum', 'avg'])
    setWGroupBy('line')
    setWGroupField(catRefs[0]?.ref ?? '')
    setWSort('count_desc')
    setWSortField(numericRefs[0]?.ref ?? '')
    setWSortStat('sum')
    setWLimit(50)
    setWIncludeTotal(true)
    setWChartCfg(makeDefaultChartConfig(numericRefs[0]?.ref ?? ''))
    setWFiltered({
      columns: [],
      rules: [],
      match: 'all',
      search: '',
      sort_by: 'meta.date',
      sort_dir: 'desc',
      limit: 500,
      show_summary: true,
    })
    setWFlowsheet(createEmptyFlowsheet())
    setEditorOpen(true)
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 100)
  }

  const openEditWidget = (w: FactoryTabWidget) => populateWidgetEditor(w, w)

  const buildConfig = (): Record<string, unknown> => {
    let baseCfg: Record<string, unknown>
    if (wType === 'kpi') {
      baseCfg = buildKpiWidgetConfig(wKpiDraft)
    } else if (wType === 'stat_table') {
      const cfg: Record<string, unknown> = { sources: wSources, stats: wStats }
      if (wFields.length) cfg.fields = wFields
      baseCfg = cfg
    } else if (wType === 'group_table') {
      const cfg: Record<string, unknown> = {
        group_by: wGroupBy, stats: wStats, sort: wSort,
        limit: wLimit, include_total: wIncludeTotal,
      }
      if (wGroupBy === 'field_value') cfg.field = wGroupField
      if (wFields.length) cfg.fields = wFields
      if (wSort === 'value_desc') { cfg.sort_field = wSortField; cfg.sort_stat = wSortStat }
      baseCfg = cfg
    } else if (wType === 'filtered_list') {
      baseCfg = {
        columns: wFiltered.columns,
        rules: wFiltered.rules,
        match: wFiltered.match,
        search: wFiltered.search,
        sort_by: wFiltered.sort_by,
        sort_dir: wFiltered.sort_dir,
        limit: wFiltered.limit,
        show_summary: wFiltered.show_summary,
      }
    } else if (wType === 'flowsheet') {
      baseCfg = {
        canvas: wFlowsheet.canvas,
        zones: wFlowsheet.zones,
        nodes: wFlowsheet.nodes,
        edges: wFlowsheet.edges,
      }
    } else {
      baseCfg = serializeChartConfig(wChartCfg)
    }

    const layoutOut: Record<string, unknown> = {}
    if (wLayout.section?.trim()) layoutOut.section = wLayout.section.trim()
    if (wLayout.parent_id) layoutOut.parent_id = wLayout.parent_id
    if (wLayout.col_span && wLayout.col_span !== 'full') layoutOut.col_span = wLayout.col_span
    if (wLayout.collapsible) {
      layoutOut.collapsible = true
      if (wLayout.collapsed) layoutOut.collapsed = true
    }
    if (Object.keys(layoutOut).length > 0) {
      baseCfg.layout = layoutOut
    }
    return baseCfg
  }

  const saveWidget = async () => {
    let activeReport = report
    if (!activeReport) {
      if (!tab || (isDowntime && !factoryId)) return
      setWSaving(true)
      try {
        activeReport = await createFactoryTabReport({
          ...(isDowntime ? { scope: 'downtime' as const, factory: factoryId!, tab: null } : { tab: tab.id }),
          name: name.trim() || `گزارش تحلیلی ${tab.name}`,
          description: description || '',
          is_default: true,
          filters: filters.length ? filters : [...allowedFilters],
          metrics: [],
        })
        setReportId(String(activeReport.id))
      } catch (e: unknown) {
        notify(e instanceof Error ? e.message : 'خطا در ذخیره گزارش اولیه', 'error')
        setWSaving(false)
        return
      }
    }

    if (!wTitle.trim()) { notify('عنوان ویجت الزامی است', 'error'); return }
    if (wType === 'kpi') {
      if (!wKpiDraft.cards.length) { notify('حداقل یک کارت شاخص لازم است', 'error'); return }
      for (const c of wKpiDraft.cards) {
        if (c.kind === 'stat' && !c.field) { notify('فیلد کارت شاخص الزامی است', 'error'); return }
        if (c.kind === 'metric' && !metricKeys.includes(c.metric)) { notify(`متریک «${c.metric}» در این گزارش تعریف نشده است`, 'error'); return }
        if (c.kind === 'formula' && !(c.formula ?? '').trim()) { notify(`فرمول کارت «${c.label || c.key}» خالی است`, 'error'); return }
        for (const st of c.operations ?? []) {
          if (st.source === 'field' && !st.field) { notify(`فیلد یکی از مراحل محاسباتی کارت «${c.label || c.key}» انتخاب نشده است`, 'error'); return }
          if (st.source === 'card' && !st.card_key) { notify(`کارت هدف یکی از مراحل محاسباتی «${c.label || c.key}» انتخاب نشده است`, 'error'); return }
          if (st.source === 'metric' && !st.metric) { notify(`متریک یکی از مراحل محاسباتی «${c.label || c.key}» انتخاب نشده است`, 'error'); return }
        }
      }
    }
    if (wType === 'group_table' && wGroupBy === 'field_value' && !wGroupField) { notify('فیلد گروه‌بندی الزامی است', 'error'); return }
    if (wType === 'group_table' && wSort === 'value_desc' && !wSortField) { notify('sort_field برای مرتب‌سازی مقداری الزامی است', 'error'); return }
    if (wType === 'chart') {
      const sm = wChartCfg.source_mode
      if ((sm === 'tab' || sm === 'widget_filtered') && wChartCfg.group_by === 'field_value' && !wChartCfg.field) {
        notify('فیلد گروه‌بندی نمودار الزامی است', 'error'); return
      }
      if ((sm === 'tab' || sm === 'widget_filtered') && (wChartCfg.series.length === 0 || wChartCfg.series.some((s) => !s.field))) {
        notify('فیلد همه سری‌های نمودار باید انتخاب شود', 'error'); return
      }
      if (sm === 'widget_kpi' && !wChartCfg.select_all_cards && wChartCfg.widget_items.length === 0) {
        notify('حداقل یک کارت شاخص از ویجت‌های KPI انتخاب کنید', 'error'); return
      }
      if (sm === 'widget_kpi' && wChartCfg.select_all_cards && !wChartCfg.source_widget_id) {
        notify('ویجت KPI مبدا را انتخاب کنید', 'error'); return
      }
      if ((sm === 'widget_table' || sm === 'widget_filtered') && !wChartCfg.source_widget_id) {
        notify('ویجت مبدا را انتخاب کنید', 'error'); return
      }
      if (sm === 'widget_combine' && wChartCfg.combine_sources.length === 0) {
        notify('حداقل یک ویجت منبع برای ترکیب انتخاب کنید', 'error'); return
      }
    }
    if (wType === 'flowsheet' && !wFlowsheet.nodes.length) { notify('حداقل یک تجهیز در فلوشیت لازم است', 'error'); return }
    setWSaving(true)
    try {
      const payload = {
        widget_type: wType,
        title: wTitle.trim(),
        order: editingWidget?.order ?? (activeReport.widgets?.length ?? 0),
        is_active: wActive,
        config: buildConfig(),
      }
      if (editingWidget) {
        await updateFactoryTabWidget(activeReport.id, editingWidget.id, payload)
        notify('ویجت به‌روزرسانی شد')
      } else {
        await createFactoryTabWidget(activeReport.id, payload)
        notify('ویجت با موفقیت اضافه شد')
      }
      setEditorOpen(false)
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در ذخیره ویجت', 'error') }
    finally { setWSaving(false) }
  }

  const removeWidget = async (w: FactoryTabWidget) => {
    if (!report || !window.confirm(`ویجت «${w.title}» حذف شود؟`)) return
    try {
      await deleteFactoryTabWidget(report.id, w.id)
      notify('ویجت حذف شد')
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در حذف', 'error') }
  }

  const reorderWidgets = async (orderedList: FactoryTabWidget[]) => {
    if (!report) return
    const nextWithOrder = orderedList.map((item, idx) => ({ ...item, order: idx }))
    const changed = nextWithOrder.filter((item) => {
      const prev = (report.widgets ?? []).find((x) => x.id === item.id)
      return !prev || prev.order !== item.order
    })
    if (changed.length === 0) return

    // بروزرسانی آنی در رابط کاربری (Optimistic UI)
    setReports((prev) =>
      prev.map((r) => (r.id === report.id ? { ...r, widgets: nextWithOrder } : r)),
    )
    setReordering(true)
    try {
      await Promise.all(
        changed.map((item) =>
          updateFactoryTabWidget(report.id, item.id, { order: item.order }),
        ),
      )
      notify('ترتیب نمایش ویجت‌ها ذخیره شد')
      onReportsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ذخیره ترتیب ویجت‌ها', 'error')
      load()
    } finally {
      setReordering(false)
    }
  }

  const moveWidget = async (w: FactoryTabWidget, dir: -1 | 1) => {
    if (!report) return
    const list = [...(report.widgets ?? [])].sort((a, b) => a.order - b.order || a.id - b.id)
    const idx = list.findIndex((x) => x.id === w.id)
    const targetIdx = idx + dir
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return
    const next = [...list]
    const [moved] = next.splice(idx, 1)
    next.splice(targetIdx, 0, moved)
    await reorderWidgets(next)
  }

  const startDragWidget = (e: React.PointerEvent, widgetId: number) => {
    if (!canManage || !report || reordering) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.preventDefault()

    setDraggingWidgetId(widgetId)
    let latestTarget: { id: number; pos: 'before' | 'after' } | null = null

    const onMove = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-widget-id]') as HTMLElement | null
      if (!el) return
      const tid = Number(el.getAttribute('data-widget-id'))
      if (!tid || Number.isNaN(tid)) return
      const rect = el.getBoundingClientRect()
      const pos: 'before' | 'after' = ev.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      if (!latestTarget || latestTarget.id !== tid || latestTarget.pos !== pos) {
        latestTarget = { id: tid, pos }
        setDragTarget(latestTarget)
      }
    }

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      setDraggingWidgetId(null)
      setDragTarget(null)
    }

    const onUp = () => {
      const target = latestTarget
      cleanup()
      if (!target || target.id === widgetId) return
      const list = [...(report.widgets ?? [])].sort((a, b) => a.order - b.order || a.id - b.id)
      const fromIdx = list.findIndex((x) => x.id === widgetId)
      if (fromIdx < 0) return
      const next = [...list]
      const [moved] = next.splice(fromIdx, 1)
      const toBaseIdx = next.findIndex((x) => x.id === target.id)
      if (toBaseIdx < 0) return
      const insertAt = target.pos === 'after' ? toBaseIdx + 1 : toBaseIdx
      next.splice(insertAt, 0, moved)
      void reorderWidgets(next)
    }

    const onCancel = () => {
      cleanup()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  const copyWidget = (w: FactoryTabWidget) => {
    copyWidgetToClipboard(w, { reportId: report?.id, tab })
    notify(`ویجت «${w.title}» کپی شد — می‌توانید در همین تب یا هر تب دیگری پیست کنید`)
  }

  const duplicateWidget = async (w: FactoryTabWidget) => {
    if (!report) return
    const existingWidgets = report.widgets ?? []
    const prepared = prepareWidgetClonePayload(
      { ...w, source_report_id: report.id },
      {
        targetReportId: report.id,
        existingTitles: existingWidgets.map((x) => x.title),
        existingWidgetIds: existingWidgets.map((x) => x.id),
      },
    )
    setPasting(true)
    try {
      await createFactoryTabWidget(report.id, {
        ...prepared,
        order: existingWidgets.length,
      })
      notify(`ویجت «${prepared.title}» تکثیر شد`)
      load()
      onReportsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در تکثیر ویجت', 'error')
    } finally {
      setPasting(false)
    }
  }

  const pasteCopiedWidget = async (openInEditor = false) => {
    if (!copiedWidget) return
    const existingWidgets = report?.widgets ?? []
    if (openInEditor) {
      const prepared = prepareWidgetClonePayload(copiedWidget, {
        targetReportId: report?.id,
        existingTitles: existingWidgets.map((x) => x.title),
        existingWidgetIds: existingWidgets.map((x) => x.id),
      })
      populateWidgetEditor(prepared, null)
      notify(`ویجت «${copiedWidget.title}» در ویرایشگر باز شد — تغییرات دلخواه را اعمال و ثبت کنید`)
      return
    }
    setPasting(true)
    try {
      const activeReport = await ensureActiveReport()
      if (!activeReport) return
      const curWidgets = activeReport.widgets ?? existingWidgets
      const prepared = prepareWidgetClonePayload(copiedWidget, {
        targetReportId: activeReport.id,
        existingTitles: curWidgets.map((x) => x.title),
        existingWidgetIds: curWidgets.map((x) => x.id),
      })
      try {
        await createFactoryTabWidget(activeReport.id, {
          ...prepared,
          order: curWidgets.length,
        })
        notify(`ویجت «${prepared.title}» با موفقیت پیست و ثبت شد!`)
        load()
        onReportsChanged?.()
      } catch (e: unknown) {
        // اگر فیلدهای تب مبدا در تب مقصد تعریف نشده باشد، با حفظ تمام تنظیمات در ویرایشگر باز شود
        populateWidgetEditor(prepared, null)
        notify(
          e instanceof Error
            ? `${e.message} — تنظیمات در ویرایشگر بارگذاری شد تا فیلدها را تطبیق دهید`
            : 'فیلدهای تب مبدا با این تب متفاوت است؛ در ویرایشگر تطبیق دهید',
          'info',
        )
      }
    } finally {
      setPasting(false)
    }
  }

  const toggleWidgetActive = async (w: FactoryTabWidget) => {
    if (!report) return
    try {
      await updateFactoryTabWidget(report.id, w.id, { is_active: !w.is_active })
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا', 'error') }
  }

  const quickUpdateWidgetLayout = async (w: FactoryTabWidget, patch: Partial<WidgetLayoutConfig>) => {
    if (!report) return
    const curCfg = (w.config ?? {}) as Record<string, unknown>
    const curLay = (curCfg.layout as WidgetLayoutConfig | undefined) ?? {}
    const merged: WidgetLayoutConfig = { ...curLay, ...patch }
    const cleanLay: Record<string, unknown> = {}
    if (merged.section?.trim()) cleanLay.section = merged.section.trim()
    if (merged.parent_id && merged.parent_id !== w.id) cleanLay.parent_id = merged.parent_id
    if (merged.col_span && merged.col_span !== 'full') cleanLay.col_span = merged.col_span
    if (merged.collapsible) {
      cleanLay.collapsible = true
      if (merged.collapsed) cleanLay.collapsed = true
    }
    const nextCfg: Record<string, unknown> = { ...curCfg }
    if (Object.keys(cleanLay).length > 0) nextCfg.layout = cleanLay
    else delete nextCfg.layout
    try {
      await updateFactoryTabWidget(report.id, w.id, { config: nextCfg })
      load()
      onReportsChanged?.()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در به‌روزرسانی چیدمان', 'error') }
  }

  const sortedWidgets = useMemo(
    () => [...(report?.widgets ?? [])].sort((a, b) => a.order - b.order),
    [report],
  )

  const existingSections = useMemo(() => {
    const seen = new Set<string>()
    for (const w of sortedWidgets) {
      const sec = ((w.config?.layout as WidgetLayoutConfig | undefined)?.section ?? '').trim()
      if (sec) seen.add(sec)
    }
    return Array.from(seen)
  }, [sortedWidgets])

  const hierarchicalWidgets = useMemo(() => {
    const childrenByParent = new Map<number, FactoryTabWidget[]>()
    const idSet = new Set(sortedWidgets.map((w) => w.id))
    const roots: FactoryTabWidget[] = []
    for (const w of sortedWidgets) {
      const pid = (w.config?.layout as WidgetLayoutConfig | undefined)?.parent_id
      if (pid && pid !== w.id && idSet.has(pid)) {
        const list = childrenByParent.get(pid) ?? []
        list.push(w)
        childrenByParent.set(pid, list)
      } else {
        roots.push(w)
      }
    }
    // مرتب‌سازی بخش‌ها کنار هم بر اساس اولین حضور هر بخش در ریشه‌ها
    const sectionOrder: string[] = []
    const bySection = new Map<string, FactoryTabWidget[]>()
    for (const r of roots) {
      const sec = ((r.config?.layout as WidgetLayoutConfig | undefined)?.section ?? '').trim()
      if (!bySection.has(sec)) {
        sectionOrder.push(sec)
        bySection.set(sec, [])
      }
      bySection.get(sec)!.push(r)
    }
    const out: { section: string; items: { widget: FactoryTabWidget; depth: number }[] }[] = []
    const pushWithChildren = (items: { widget: FactoryTabWidget; depth: number }[], w: FactoryTabWidget, depth: number, visited: Set<number>) => {
      if (visited.has(w.id)) return
      visited.add(w.id)
      items.push({ widget: w, depth })
      for (const ch of childrenByParent.get(w.id) ?? []) {
        pushWithChildren(items, ch, Math.min(depth + 1, 3), visited)
      }
    }
    for (const sec of sectionOrder) {
      const items: { widget: FactoryTabWidget; depth: number }[] = []
      const visited = new Set<number>()
      for (const r of bySection.get(sec) ?? []) {
        pushWithChildren(items, r, 0, visited)
      }
      out.push({ section: sec, items })
    }
    return out
  }, [sortedWidgets])

  if (!tab) {
    return <div className="card p-6 text-center text-sm text-ink-500 dark:text-slate-400">ابتدا یک تب را انتخاب کنید.</div>
  }

  const refLabel = (ref: string) => numericRefs.find((r) => r.ref === ref)?.label ?? catRefs.find((r) => r.ref === ref)?.label ?? ref

  return (
    <div className="space-y-5">
      {/* هدر بالایی: انتخاب یا ساخت گزارش */}
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <LayoutDashboard className="h-5 w-5 text-brand-600 dark:text-brand-400" />
            <div>
              <h2 className="text-sm font-bold text-ink-800 dark:text-slate-100">
                طراحی و تنظیم ویجت‌های تحلیلی — تب «{tab.name}»
              </h2>
              <p className="text-[11px] text-ink-400 dark:text-slate-400">
                شاخص‌ها (KPI)، نمودارهای میله‌ای/خطی و جداول آماری را برای این تب تعریف و سازمان‌دهی کنید.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <>
                <button
                  type="button"
                  className="btn-primary !h-9 !px-3.5 text-xs font-bold flex items-center gap-1.5 shadow-brand-glow"
                  onClick={openNewWidget}
                  disabled={loading || saving}
                >
                  <Plus className="h-4 w-4" />
                  <span>افزودن ویجت جدید</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary !h-9 !px-3 text-xs font-semibold flex items-center gap-1.5"
                  onClick={() => setBulkOpen(true)}
                  disabled={loading || saving}
                  title="افزودن یا خروجی گروهی ویجت‌ها با JSON، CSV، اکسل یا SVG همراه با راهنما"
                >
                  <Upload className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>افزودن / خروجی گروهی</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary !h-9 !px-3 text-xs font-semibold flex items-center gap-1.5"
                  onClick={createDefaultReportWithWidgets}
                  disabled={loading || saving}
                  title="ساخت خودکار یک گزارش کامل با شاخص‌های KPI، نمودار روند و جدول آماری"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>ایجاد ویجت‌های پیش‌فرض</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* انتخاب گزارش */}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1">
            <label className="label">گزارش فعال این تب</label>
            <select
              className="input"
              value={reportId}
              onChange={(e) => setReportId(e.target.value)}
            >
              <option value="">گزارش جدید (یا بدون گزارش)...</option>
              {reports.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.is_default ? ' (پیش‌فرض تب)' : ''} ({r.widgets?.length ?? 0} ویجت)
                </option>
              ))}
            </select>
          </div>
          {canManage && report && (
            <button
              className="btn-ghost !h-10 !px-3 text-xs !text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              onClick={removeReport}
              disabled={saving}
            >
              <Trash2 className="h-4 w-4" /> حذف کل گزارش
            </button>
          )}
        </div>

        {!canManage && (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> شما دسترسی ویرایش گزارش‌ها را ندارید — حالت مشاهده.
          </div>
        )}
      </div>

      {/* بخش اصلی: لیست ویجت‌ها (همواره در دسترس و آشکار) */}
      <div className="card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <span className="font-bold text-sm text-ink-800 dark:text-slate-100">
              ویجت‌های فعال گزارش {report ? `«${report.name}»` : ''} ({report?.widgets?.length ?? 0} ویجت)
            </span>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-1.5">
              {copiedWidget && (
                <button
                  type="button"
                  disabled={pasting}
                  className="btn-secondary !h-8 !px-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40 flex items-center gap-1"
                  onClick={() => pasteCopiedWidget(false)}
                  title={`پیست فوری ویجت کپی‌شده «${copiedWidget.title}» در این گزارش`}
                >
                  {pasting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardPaste className="h-3.5 w-3.5" />}
                  <span>پیست ویجت کپی‌شده</span>
                </button>
              )}
              <button
                type="button"
                className="btn-ghost !h-8 !px-2.5 text-xs font-bold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-slate-800 flex items-center gap-1"
                onClick={openNewWidget}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>افزودن ویجت</span>
              </button>
            </div>
          )}
        </div>

        {/* نوار کلیپ‌بورد کپی و پیست ویجت بین تب‌ها */}
        {canManage && copiedWidget && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
            <div className="flex flex-wrap items-center gap-2">
              <ClipboardPaste className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span className="font-bold text-indigo-900 dark:text-indigo-200">
                ویجت کپی‌شده آماده پیست:
              </span>
              <span className="rounded-lg bg-white px-2 py-0.5 font-bold text-ink-800 shadow-2xs dark:bg-slate-900 dark:text-slate-100">
                {copiedWidget.title}
              </span>
              <span className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                ({WIDGET_TYPES.find((t) => t.value === copiedWidget.widget_type)?.label ?? copiedWidget.widget_type}
                {copiedWidget.source_tab_name ? ` · از «${copiedWidget.source_tab_name}»` : ''})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={pasting}
                onClick={() => pasteCopiedWidget(false)}
                className="btn-primary !h-7 !px-3 text-[11px] font-bold flex items-center gap-1"
              >
                {pasting ? <Loader2 className="h-3 w-3 animate-spin" /> : <ClipboardPaste className="h-3 w-3" />}
                <span>پیست و ثبت در این تب</span>
              </button>
              <button
                type="button"
                disabled={pasting}
                onClick={() => pasteCopiedWidget(true)}
                className="btn-secondary !h-7 !px-2.5 text-[11px] font-bold flex items-center gap-1"
              >
                <Pencil className="h-3 w-3" />
                <span>پیست و باز کردن برای ویرایش</span>
              </button>
              <button
                type="button"
                onClick={clearCopiedWidget}
                className="rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                title="پاک کردن حافظه کپی ویجت"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* لیست ویجت‌ها */}
        {loading ? (
          <div className="py-6"><div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" /></div>
        ) : (
          <div className="space-y-2.5">
            {(!report || !(report.widgets?.length)) && (
              <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 p-6 text-center dark:border-slate-700 dark:bg-slate-800/30">
                <LayoutDashboard className="mx-auto h-10 w-10 text-slate-400 mb-2" />
                <h4 className="font-bold text-sm text-ink-700 dark:text-slate-200">
                  {report ? 'هنوز ویجتی برای این گزارش تعریف نشده است.' : 'هنوز گزارشی با ویجت برای این تب تعریف نشده است.'}
                </h4>
                <p className="mt-1 text-xs text-ink-400 dark:text-slate-400 max-w-md mx-auto">
                  می‌توانید همین حالا با دکمه‌های زیر ویجت‌های شاخص‌های کلیدی (KPI)، جدول آماری یا نمودارهای تحلیلی اضافه کنید.
                </p>
                {canManage && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      className="btn-primary !h-9 !px-4 text-xs font-bold flex items-center gap-1.5"
                      onClick={openNewWidget}
                    >
                      <Plus className="h-4 w-4" />
                      <span>افزودن اولین ویجت</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary !h-9 !px-3.5 text-xs font-semibold flex items-center gap-1.5"
                      onClick={createDefaultReportWithWidgets}
                      disabled={saving}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                      <span>ایجاد بسته ویجت‌های آماده</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {hierarchicalWidgets.map((grp) => (
              <div
                key={grp.section || '__ungrouped__'}
                className={
                  grp.section
                    ? 'space-y-2 rounded-2xl border border-brand-200/80 bg-brand-50/20 p-3 dark:border-brand-900/50 dark:bg-slate-800/30'
                    : 'space-y-2'
                }
              >
                {grp.section && (
                  <div className="flex items-center justify-between px-1 pb-1 text-xs font-bold text-brand-800 dark:text-brand-300">
                    <span className="flex items-center gap-1.5">
                      <FolderTree className="h-3.5 w-3.5" />
                      بخش: «{grp.section}»
                    </span>
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                      {grp.items.length} ویجت
                    </span>
                  </div>
                )}

                {grp.items.map(({ widget: w, depth }) => {
                  const typeInfo = WIDGET_TYPES.find((t) => t.value === w.widget_type)
                  const lay = (w.config?.layout as WidgetLayoutConfig | undefined) ?? {}
                  const parentWidget = lay.parent_id ? sortedWidgets.find((x) => x.id === lay.parent_id) : null
                  const orderPos = sortedWidgets.findIndex((x) => x.id === w.id) + 1
                  const isDragging = draggingWidgetId === w.id
                  const isDropBefore = dragTarget?.id === w.id && dragTarget.pos === 'before' && draggingWidgetId !== w.id
                  const isDropAfter = dragTarget?.id === w.id && dragTarget.pos === 'after' && draggingWidgetId !== w.id
                  return (
                    <div
                      key={w.id}
                      data-widget-id={w.id}
                      style={depth > 0 ? { marginRight: `${depth * 24}px` } : undefined}
                      className={`relative flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                        depth > 0 ? 'border-r-4 border-r-brand-400 ' : ''
                      }${
                        isDragging
                          ? 'scale-[0.99] opacity-60 ring-2 ring-brand-500 border-brand-400 bg-brand-50/40 dark:bg-brand-950/30 '
                          : w.is_active === false
                            ? 'border-dashed border-slate-300 bg-slate-50/50 opacity-60 dark:border-slate-700 dark:bg-slate-800/30 '
                            : 'border-ink-100 bg-white shadow-2xs hover:border-brand-200 dark:border-slate-700 dark:bg-slate-900/80 '
                      }${
                        isDropBefore ? 'border-t-2 border-t-brand-500 ' : ''
                      }${
                        isDropAfter ? 'border-b-2 border-b-brand-500 ' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {canManage && (
                          <button
                            type="button"
                            onPointerDown={(e) => startDragWidget(e, w.id)}
                            className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 text-slate-500 cursor-grab active:cursor-grabbing hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 touch-none select-none"
                            title="نگه دارید و به بالا یا پایین بکشید تا ترتیب نمایش تغییر کند"
                          >
                            <GripVertical className="h-4 w-4" />
                            <span className="font-mono text-[10px] font-bold">#{orderPos}</span>
                          </button>
                        )}
                        {depth > 0 && (
                          <span className="text-[11px] font-bold text-brand-600 dark:text-brand-400">↳</span>
                        )}
                        <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                          {typeInfo?.label ?? w.widget_type}
                        </span>
                        <span className="text-sm font-bold text-ink-800 dark:text-slate-100">
                          {w.title}
                        </span>
                        {lay.col_span && lay.col_span !== 'full' && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600 dark:bg-slate-800 dark:text-slate-300">
                            {lay.col_span === 'half' ? 'نیم‌عرض (۲ در ردیف)' : 'یک‌سوم (۳ در ردیف)'}
                          </span>
                        )}
                        {parentWidget && (
                          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                            زیرمجموعه: {parentWidget.title}
                          </span>
                        )}
                        {w.is_active === false && (
                          <span className="badge bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-400 text-[10px]">
                            غیرفعال
                          </span>
                        )}
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            className="input !h-7 w-28 !py-0 text-[11px]"
                            value={lay.col_span ?? 'full'}
                            onChange={(e) =>
                              quickUpdateWidgetLayout(w, {
                                col_span: e.target.value as 'full' | 'half' | 'third',
                              })
                            }
                            title="عرض نمایشی این ویجت در صفحه گزارش"
                          >
                            <option value="full">تمام‌عرض</option>
                            <option value="half">نصف (کنار هم)</option>
                            <option value="third">یک‌سوم (۳تایی)</option>
                          </select>
                          <select
                            className="input !h-7 w-32 !py-0 text-[11px]"
                            value={lay.parent_id ? String(lay.parent_id) : ''}
                            onChange={(e) =>
                              quickUpdateWidgetLayout(w, {
                                parent_id: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            title="تنظیم سریع ویجت والد (زیرمجموعه کردن)"
                          >
                            <option value="">مستقل (بدون والد)</option>
                            {sortedWidgets
                              .filter((other) => other.id !== w.id)
                              .map((other) => (
                                <option key={other.id} value={String(other.id)}>
                                  زیرمجموعه: {other.title}
                                </option>
                              ))}
                          </select>
                          <button
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 dark:hover:bg-slate-800"
                            title="جابه‌جایی به بالا"
                            onClick={() => moveWidget(w, -1)}
                          >
                            <ChevronUp className="h-4 w-4" />
                          </button>
                          <button
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 dark:hover:bg-slate-800"
                            title="جابه‌جایی به پایین"
                            onClick={() => moveWidget(w, 1)}
                          >
                            <ChevronDown className="h-4 w-4" />
                          </button>
                          <button
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 dark:hover:bg-slate-800"
                            title={w.is_active === false ? 'فعال‌سازی' : 'غیرفعال‌سازی'}
                            onClick={() => toggleWidgetActive(w)}
                          >
                            {w.is_active === false ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                          <button
                            className="btn-secondary !h-7 !px-2 text-xs font-bold flex items-center gap-1 hover:text-indigo-600"
                            title="کپی کامل این ویجت برای پیست در همین تب یا هر تب دیگر"
                            onClick={() => copyWidget(w)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>کپی</span>
                          </button>
                          <button
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-slate-800"
                            title="تکثیر فوری در همین تب"
                            disabled={pasting}
                            onClick={() => duplicateWidget(w)}
                          >
                            <CopyPlus className="h-4 w-4" />
                          </button>
                          <button
                            className="btn-secondary !h-7 !px-2 text-xs font-bold flex items-center gap-1 hover:text-brand-600"
                            title="ویرایش ویجت"
                            onClick={() => openEditWidget(w)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>ویرایش</span>
                          </button>
                          <button
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            title="حذف ویجت"
                            onClick={() => removeWidget(w)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}

        {/* فرم ویرایش / ساخت ویجت (در صورت باز بودن) */}
        {editorOpen && (
          <div
            ref={editorRef}
            className="rounded-2xl border-2 border-brand-300 bg-brand-50/40 p-4 shadow-sm dark:border-brand-800 dark:bg-brand-950/20 animate-fade-in"
          >
            <div className="mb-3 flex items-center justify-between border-b border-brand-200 pb-2 dark:border-brand-900/60">
              <span className="font-bold text-sm text-brand-900 dark:text-brand-200">
                {editingWidget ? `ویرایش ویجت: «${editingWidget.title}»` : 'افزودن ویجت جدید به گزارش'}
              </span>
              <button
                type="button"
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                onClick={() => setEditorOpen(false)}
              >
                بستن
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="label">نوع ویجت *</label>
                <select
                  className="input font-bold"
                  value={wType}
                  onChange={(e) => setWType(e.target.value as FactoryTabWidgetType)}
                >
                  {WIDGET_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-ink-400 dark:text-slate-400">
                  {WIDGET_TYPES.find((t) => t.value === wType)?.desc}
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="label">عنوان ویجت *</label>
                <input
                  className="input"
                  value={wTitle}
                  onChange={(e) => setWTitle(e.target.value)}
                  placeholder="مثلا: شاخص‌های کلیدی تولید، نمودار تناژ روزانه و..."
                />
              </div>
            </div>

            {/* تنظیمات دسته‌بندی، زیرمجموعه و چیدمان ویجت در گزارش */}
            <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-brand-200/70 bg-white/80 p-3 dark:border-slate-700 dark:bg-slate-900/60 sm:grid-cols-4">
              <div>
                <label className="label !text-[11px]">نام بخش / دسته‌بندی (اختیاری)</label>
                <input
                  className="input !h-8 text-xs"
                  list="report-widget-sections"
                  value={wLayout.section ?? ''}
                  onChange={(e) => setWLayout((p) => ({ ...p, section: e.target.value }))}
                  placeholder="مثلاً: سنگ‌شکن، توقفات، مالی..."
                />
                <datalist id="report-widget-sections">
                  {existingSections.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="label !text-[11px]">زیرمجموعه ویجت دیگر</label>
                <select
                  className="input !h-8 !py-0 text-xs"
                  value={wLayout.parent_id ? String(wLayout.parent_id) : ''}
                  onChange={(e) =>
                    setWLayout((p) => ({
                      ...p,
                      parent_id: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                >
                  <option value="">مستقل (سطح اصلی)</option>
                  {sortedWidgets
                    .filter((other) => other.id !== editingWidget?.id)
                    .map((other) => (
                      <option key={other.id} value={String(other.id)}>
                        {other.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="label !text-[11px]">عرض نمایش در صفحه گزارش</label>
                <select
                  className="input !h-8 !py-0 text-xs"
                  value={wLayout.col_span ?? 'full'}
                  onChange={(e) =>
                    setWLayout((p) => ({
                      ...p,
                      col_span: e.target.value as 'full' | 'half' | 'third',
                    }))
                  }
                >
                  <option value="full">تمام‌عرض (۱۲ ستون)</option>
                  <option value="half">نصف عرض (۲ ویجت کنار هم)</option>
                  <option value="third">یک‌سوم عرض (۳ ویجت کنار هم)</option>
                </select>
              </div>
              <div className="flex flex-col justify-end gap-1 pb-1">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-ink-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(wLayout.collapsible)}
                    onChange={(e) =>
                      setWLayout((p) => ({
                        ...p,
                        collapsible: e.target.checked,
                        collapsed: e.target.checked ? p.collapsed : false,
                      }))
                    }
                  />
                  <span>قابل باز و بسته شدن</span>
                </label>
                {wLayout.collapsible && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-500 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={Boolean(wLayout.collapsed)}
                      onChange={(e) => setWLayout((p) => ({ ...p, collapsed: e.target.checked }))}
                    />
                    <span>در ابتدا بسته باشد</span>
                  </label>
                )}
              </div>
            </div>

            {/* ویجت شاخص‌ها (KPI) */}
            {wType === 'kpi' && (
              <KpiWidgetEditor
                reportId={report?.id}
                draft={wKpiDraft}
                onChange={setWKpiDraft}
                numericRefs={numericRefs}
                metricKeys={metricKeys}
                allFilterFields={allFilterFields}
                formulaVars={formulaVars2}
              />
            )}

            {/* جدول آماری فیلدها */}
            {wType === 'stat_table' && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">منابع فیلدها</label>
                  <div className="flex gap-2">
                    {['out', 'in'].map((s) => (
                      <label key={s} className="flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        <input type="checkbox" checked={wSources.includes(s)} onChange={() => toggle(wSources, s, setWSources)} />
                        {s === 'out' ? 'خروجی‌های تب' : 'ورودی‌های تب'}
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="label">عملیات تجمیعی آماری</label>
                  <div className="flex flex-wrap gap-1.5">
                    {AGGS.map((a) => (
                      <label key={a} className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        <input type="checkbox" className="hidden" checked={wStats.includes(a)} onChange={() => toggle(wStats, a, setWStats)} />
                        <span className={wStats.includes(a) ? 'font-bold text-brand-600' : ''}>{AGG_LABEL[a]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="label">انتخاب فیلدها (در صورت خالی بودن، تمام فیلدها درج می‌شوند)</label>
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                    {numericRefs.filter((r) => wSources.includes(r.ref.split('.')[0])).map((r) => (
                      <label key={r.ref} className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        <input type="checkbox" className="hidden" checked={wFields.includes(r.ref)} onChange={() => toggle(wFields, r.ref, setWFields)} />
                        <span className={wFields.includes(r.ref) ? 'font-bold text-brand-600' : ''}>{r.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ویجت نمودار تحلیلی */}
            {wType === 'chart' && (
              <ChartWidgetEditor
                value={wChartCfg}
                onChange={setWChartCfg}
                numericRefs={numericRefs}
                catRefs={catRefs}
                allFilterFields={allFilterFields}
                availableWidgets={sortedWidgets.filter((x) => x.id !== editingWidget?.id)}
              />
            )}

            {/* جدول گروه‌بندی */}
            {wType === 'group_table' && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">مبنای گروه‌بندی</label>
                  <select className="input" value={wGroupBy} onChange={(e) => setWGroupBy(e.target.value)}>
                    {GROUP_BYS.map((g) => (
                      <option key={g} value={g}>{GROUP_LABEL[g]}</option>
                    ))}
                  </select>
                </div>
                {wGroupBy === 'field_value' && (
                  <div>
                    <label className="label">فیلد گروه‌بندی</label>
                    <select className="input" value={wGroupField} onChange={(e) => setWGroupField(e.target.value)}>
                      <option value="">انتخاب فیلد...</option>
                      {catRefs.map((r) => <option key={r.ref} value={r.ref}>{r.label}</option>)}
                      {numericRefs.map((r) => <option key={r.ref} value={r.ref}>{r.label} (عدد)</option>)}
                    </select>
                  </div>
                )}
                <>
                  <div className="sm:col-span-2">
                    <label className="label">فیلدهای جدول (خالی = همه)</label>
                    <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                      {numericRefs.map((r) => (
                        <label key={r.ref} className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                          <input type="checkbox" className="hidden" checked={wFields.includes(r.ref)} onChange={() => toggle(wFields, r.ref, setWFields)} />
                          <span className={wFields.includes(r.ref) ? 'font-bold text-brand-600' : ''}>{r.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="label">تجمیع‌ها</label>
                    <div className="flex flex-wrap gap-1.5">
                      {AGGS.map((a) => (
                        <label key={a} className="flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                          <input type="checkbox" className="hidden" checked={wStats.includes(a)} onChange={() => toggle(wStats, a, setWStats)} />
                          <span className={wStats.includes(a) ? 'font-bold text-brand-600' : ''}>{AGG_LABEL[a]}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-ink-600 dark:text-slate-300">
                    <input type="checkbox" checked={wIncludeTotal} onChange={(e) => setWIncludeTotal(e.target.checked)} /> نمایش ردیف جمع کل
                  </label>
                </>
                <div>
                  <label className="label">مرتب‌سازی</label>
                  <select className="input" value={wSort} onChange={(e) => setWSort(e.target.value)}>
                    <option value="count_desc">تعداد (نزولی)</option>
                    <option value="label_asc">برچسب (صعودی)</option>
                    <option value="value_desc">مقدار (نزولی)</option>
                  </select>
                </div>
                {wSort === 'value_desc' && (
                  <>
                    <div>
                      <label className="label">فیلد مرتب‌سازی</label>
                      <select className="input" value={wSortField} onChange={(e) => setWSortField(e.target.value)}>
                        <option value="">انتخاب فیلد...</option>
                        {numericRefs.map((r) => <option key={r.ref} value={r.ref}>{r.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label">تجمیع مرتب‌سازی</label>
                      <select className="input" value={wSortStat} onChange={(e) => setWSortStat(e.target.value)}>
                        {AGGS.map((a) => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}
                      </select>
                    </div>
                  </>
                )}
                <div>
                  <label className="label">سقف تعداد نمایش (Limit)</label>
                  <input type="number" className="input" min={1} max={200} value={wLimit} onChange={(e) => setWLimit(Number(e.target.value))} />
                </div>
              </div>
            )}

            {/* لیست فیلترشده اکسلی */}
            {wType === 'filtered_list' && (
              <FilteredListBuilder
                allColumns={allFilterFields}
                value={wFiltered}
                onChange={setWFiltered}
              />
            )}

            {/* فلوشیت گرافیکی خط فرآوری و توقفات */}
            {wType === 'flowsheet' && (
              <FlowsheetBuilder
                value={wFlowsheet}
                onChange={setWFlowsheet}
                numericRefs={numericRefs}
                allFilterFields={allFilterFields}
                metricKeys={metricKeys}
              />
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-brand-200/80 pt-3 dark:border-brand-900/60">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-700 dark:text-slate-300">
                <input type="checkbox" checked={wActive} onChange={(e) => setWActive(e.target.checked)} />
                <span>ویجت فعال باشد و در گزارش نمایش داده شود</span>
              </label>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost" onClick={() => setEditorOpen(false)}>
                  انصراف
                </button>
                <button type="button" className="btn-primary" onClick={saveWidget} disabled={wSaving}>
                  {wSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>{editingWidget ? 'ذخیره تغییرات ویجت' : 'ثبت و افزودن ویجت'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* بخش تنظیمات عمومی گزارش و متریک‌های محاسباتی */}
      <div className="card p-4 space-y-4">
        <div
          className="flex cursor-pointer items-center justify-between"
          onClick={() => setShowAdvancedSettings((p) => !p)}
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-500" />
            <span className="font-bold text-xs text-ink-700 dark:text-slate-300">
              تنظیمات عمومی گزارش، فیلترها و متریک‌های پیشرفته
            </span>
          </div>
          <span className="text-xs text-brand-600 font-semibold flex items-center gap-1">
            {showAdvancedSettings ? 'بستن تنظیمات' : 'مشاهده و ویرایش تنظیمات'}
            <ChevronDown className={`h-4 w-4 transition ${showAdvancedSettings ? 'rotate-180' : ''}`} />
          </span>
        </div>

        {showAdvancedSettings && (
          <div className="border-t border-ink-100 pt-4 space-y-4 dark:border-slate-800 animate-fade-in">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">نام گزارش *</label>
                <input
                  className="input"
                  disabled={!canManage}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثلا: گزارش جامع تب"
                />
              </div>
              <div className="flex items-center gap-4 pt-6">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                  />
                  <span>گزارش پیش‌فرض این تب باشد</span>
                </label>
              </div>
            </div>

            <div>
              <label className="label">توضیحات اختیاری گزارش</label>
              <textarea
                className="input min-h-[50px]"
                disabled={!canManage}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div>
              <label className="label">فیلترهای مجاز گزارش</label>
              <div className="flex flex-wrap gap-2">
                {allowedFilters.map((f) => (
                  <label
                    key={f}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      filters.includes(f)
                        ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300'
                        : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="hidden"
                      disabled={!canManage}
                      checked={filters.includes(f)}
                      onChange={() => toggle(filters, f, setFilters)}
                    />
                    {FILTER_LABEL[f] ?? f}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-ink-600 dark:text-slate-300">متریک‌های محاسباتی اختصاصی (فرمول)</span>
                  <p className="text-[11px] text-ink-400 dark:text-slate-500">برای محاسبه نسبت‌ها، درصدها و بازدهی‌های فرمولی در گزارش</p>
                </div>
                {canManage && (
                  <button
                    className="btn-ghost !h-7 !px-2 text-xs"
                    onClick={() => setMetrics((p) => [...p, emptyMetric()])}
                  >
                    <Plus className="h-3.5 w-3.5" /> افزودن متریک
                  </button>
                )}
              </div>
              <div className="mt-2 space-y-2">
                {metrics.map((m, idx) => (
                  <div key={idx} className="rounded-xl border border-ink-100 p-2.5 dark:border-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        className="input !h-9 w-32 !py-0 font-mono"
                        dir="ltr"
                        disabled={!canManage}
                        placeholder="key"
                        value={m.key}
                        onChange={(e) => setMetrics((p) => p.map((x, i) => (i === idx ? { ...x, key: e.target.value.replace(/\s+/g, '_') } : x)))}
                      />
                      <input
                        className="input !h-9 w-40 !py-0"
                        disabled={!canManage}
                        placeholder="نام نمایشی متریک"
                        value={m.label}
                        onChange={(e) => setMetrics((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                      />
                      <input
                        className="input !h-9 w-24 !py-0"
                        disabled={!canManage}
                        placeholder="واحد"
                        value={m.unit}
                        onChange={(e) => setMetrics((p) => p.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))}
                      />
                      {canManage && (
                        <button
                          className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                          onClick={() => setMetrics((p) => p.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <textarea
                        ref={(el) => { metricRefs.current[idx] = el }}
                        className="input min-h-[60px] flex-1 font-mono text-xs"
                        dir="ltr"
                        rows={2}
                        disabled={!canManage}
                        value={m.formula}
                        onFocus={() => setFocusMetric(idx)}
                        onChange={(e) => setMetrics((p) => p.map((x, i) => (i === idx ? { ...x, formula: e.target.value } : x)))}
                        placeholder="مثلا: out.recovery_pct__avg * 100"
                      />
                      {canManage && (
                        <div className="w-full shrink-0 sm:w-64">
                          <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
                            {formulaVars2.map((v) => (
                              <button
                                key={v.var}
                                type="button"
                                className="chip"
                                onClick={() => insertMetricVar(v.var)}
                                title={`${v.group} · ${v.var}`}
                              >
                                {v.label}
                              </button>
                            ))}
                          </div>
                          <div className="mt-1 text-[10px] text-ink-400 dark:text-slate-500">کلیک برای درج در فرمول</div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              {canManage && (
                <button
                  className="btn-primary !h-9 !px-4 text-xs font-bold"
                  onClick={saveReport}
                  disabled={saving}
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>{report ? 'ذخیره تنظیمات گزارش' : 'ساخت گزارش'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <BulkWidgetsModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        reportId={report?.id}
        ensureReport={async () => (await ensureActiveReport())?.id ?? null}
        existingWidgets={report?.widgets ?? []}
        numericRefs={numericRefs}
        allFilterFields={allFilterFields}
        metricKeys={metricKeys}
        notify={notify}
        onSuccess={() => {
          load()
          onReportsChanged?.()
        }}
      />
    </div>
  )
}
