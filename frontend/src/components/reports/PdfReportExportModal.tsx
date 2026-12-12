import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckSquare,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react'
import Modal from '../ui/Modal'
import JalaliDateInput from '../ui/JalaliDateInput'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../ui/Toast'
import { hasPerm } from '../../constants'
import {
  createPdfTemplate,
  getFactoryTabReports,
  getPdfTemplates,
  runFactoryTabReport,
} from '../../api/factoryTabs'
import { formatDate, todayISO } from '../../utils'
import { printCustomMadancoPdf, type CustomPdfChartSpec, type PdfSectionKind } from '../../utils/pdf/customReportPdf'
import type {
  FactoryTabBrief,
  FactoryTabReport,
  FactoryTabReportRun,
  PdfReportTemplate,
  ReportWidgetResult,
} from '../../types'

interface Props {
  open: boolean
  onClose: () => void
  factoryId: number
  factoryName: string
  tab: FactoryTabBrief
  initialDateFrom?: string
  initialDateTo?: string
  rawColumns: string[]
  rawRows: Record<string, string | number>[]
  totalRecordsCount?: number
  initialReports?: FactoryTabReport[]
  initialReportId?: string
  initialRun?: FactoryTabReportRun | null
  filterLine?: string | number
  filterContractor?: string | number
}

export default function PdfReportExportModal({
  open,
  onClose,
  factoryId,
  factoryName,
  tab,
  initialDateFrom = '',
  initialDateTo = '',
  rawColumns,
  rawRows,
  totalRecordsCount,
  initialReports,
  initialReportId = '',
  initialRun = null,
  filterLine,
  filterContractor,
}: Props) {
  const { user } = useAuth()
  const { notify } = useToast()
  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const canManageTemplates = isAdmin || hasPerm(user?.permissions, 'settings.manage')

  const [templates, setTemplates] = useState<PdfReportTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('')
  const [reportTitle, setReportTitle] = useState(`گزارش رسمی ${tab.name}`)
  const [subtitle, setSubtitle] = useState('')
  const [dateFrom, setDateFrom] = useState(initialDateFrom)
  const [dateTo, setDateTo] = useState(initialDateTo)
  const [saveAsDefault, setSaveAsDefault] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)

  const [reports, setReports] = useState<FactoryTabReport[]>([])
  const [selectedReportId, setSelectedReportId] = useState<string>(initialReportId)
  const [runs, setRuns] = useState<Record<number, FactoryTabReportRun>>({})
  const [loadingReports, setLoadingReports] = useState(false)
  const [loadingAllReports, setLoadingAllReports] = useState(false)
  const [selectedWidgetIds, setSelectedWidgetIds] = useState<number[]>([])
  const [widgetOrder, setWidgetOrder] = useState<number[]>([])
  const [sectionOrder, setSectionOrder] = useState<PdfSectionKind[]>(['widgets', 'charts', 'raw_table'])
  const [includeWidgetCharts, setIncludeWidgetCharts] = useState(true)
  const [includeRawTable, setIncludeRawTable] = useState(true)

  const runCacheRef = useRef<Map<string, FactoryTabReportRun>>(new Map())
  const templateCacheRef = useRef<Map<string, PdfReportTemplate[]>>(new Map())
  const reqSeqRef = useRef(0)

  // Manual Chart Builder + Magic AI Charts
  const [customCharts, setCustomCharts] = useState<CustomPdfChartSpec[]>([])
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>('bar')
  const [chartTitle, setChartTitle] = useState('')
  const [groupCol, setGroupCol] = useState('')
  const [metricCol, setMetricCol] = useState('')

  const fieldLabelMap = useMemo(() => {
    const map: Record<string, string> = {}
    ;(tab.inputs ?? []).forEach((inp) => {
      map[`in.${inp.key}`] = inp.name
      map[`inputs.${inp.key}`] = inp.name
      map[inp.key] = inp.name
    })
    ;(tab.outputs ?? []).forEach((out) => {
      map[`out.${out.key}`] = out.name
      map[`outputs.${out.key}`] = out.name
      map[out.key] = out.name
    })
    return map
  }, [tab.inputs, tab.outputs])

  useEffect(() => {
    if (!open) return
    setDateFrom(initialDateFrom)
    setDateTo(initialDateTo)
    setReportTitle(`گزارش رسمی ${tab.name}`)
    setSubtitle('')
    setCustomCharts([])
    if (initialReportId) setSelectedReportId(initialReportId)
  }, [open, tab.id, tab.name, initialDateFrom, initialDateTo, initialReportId])

  const applyTemplateDefaults = useCallback(
    (list: PdfReportTemplate[]) => {
      setTemplates(list)
      const def = list.find((t) => t.is_default && t.tab === tab.id) ?? list.find((t) => t.is_default) ?? list[0]
      if (def) {
        setSelectedTemplateId(String(def.id))
        setReportTitle(def.title)
        setSubtitle(def.subtitle || '')
        setIncludeRawTable(def.include_raw_table)
        setIncludeWidgetCharts(def.include_charts)
        if (def.selected_widgets?.length) {
          setSelectedWidgetIds(def.selected_widgets)
        }
      }
    },
    [tab.id],
  )

  // Load saved templates (cached per factory + tab to avoid repeated requests)
  useEffect(() => {
    if (!open) return
    const cacheKey = `${factoryId}|${tab.id}`
    const cached = templateCacheRef.current.get(cacheKey)
    if (cached) {
      applyTemplateDefaults(cached)
      return
    }
    getPdfTemplates({ factory: factoryId, tab: tab.id, active: 1 })
      .then((list) => {
        templateCacheRef.current.set(cacheKey, list)
        applyTemplateDefaults(list)
      })
      .catch(() => setTemplates([]))
  }, [open, factoryId, tab.id, applyTemplateDefaults])

  const buildRunParams = useCallback(() => {
    const params: Record<string, string | number> = {}
    if (dateFrom) params.date_from = dateFrom
    if (dateTo) params.date_to = dateTo
    if (filterLine) params.line = filterLine
    if (filterContractor) params.contractor = filterContractor
    return params
  }, [dateFrom, dateTo, filterLine, filterContractor])

  const makeRunCacheKey = useCallback(
    (repId: number) => `${repId}|${dateFrom}|${dateTo}|${filterLine ?? ''}|${filterContractor ?? ''}`,
    [dateFrom, dateTo, filterLine, filterContractor],
  )

  const syncWidgetsSelection = useCallback((runMap: Record<number, FactoryTabReportRun>) => {
    const allWIds: number[] = []
    Object.values(runMap).forEach((run) => {
      run.widgets.forEach((w) => {
        if (!w.error) allWIds.push(w.id)
      })
    })
    setSelectedWidgetIds((prev) => (prev.length ? prev.filter((id) => allWIds.includes(id)) : allWIds))
  }, [])

  // Load active report list & execute only the selected/default report (reusing initialRun if matching)
  useEffect(() => {
    if (!open) return
    const seq = ++reqSeqRef.current
    let timer: ReturnType<typeof setTimeout> | null = null

    const executeSingleReport = async () => {
      try {
        let activeReps = (initialReports ?? []).filter((r) => r.is_active)
        if (!activeReps.length) {
          const fetched = await getFactoryTabReports({ tab: tab.id, active: 1 })
          if (reqSeqRef.current !== seq) return
          activeReps = fetched.filter((r) => r.is_active)
        }
        setReports(activeReps)
        if (!activeReps.length) {
          setRuns({})
          setLoadingReports(false)
          return
        }

        const chosenRep =
          activeReps.find((r) => String(r.id) === selectedReportId) ??
          activeReps.find((r) => String(r.id) === initialReportId) ??
          activeReps.find((r) => r.is_default) ??
          activeReps[0]

        if (chosenRep && String(chosenRep.id) !== selectedReportId) {
          setSelectedReportId(String(chosenRep.id))
        }
        if (!chosenRep) {
          setLoadingReports(false)
          return
        }

        const cKey = makeRunCacheKey(chosenRep.id)
        // Reuse already-loaded initialRun from FactoryTabs when dates match -> 0 extra SQL queries
        if (
          initialRun &&
          initialRun.report?.id === chosenRep.id &&
          dateFrom === initialDateFrom &&
          dateTo === initialDateTo
        ) {
          runCacheRef.current.set(cKey, initialRun)
          const map = { [chosenRep.id]: initialRun }
          setRuns(map)
          syncWidgetsSelection(map)
          setLoadingReports(false)
          return
        }

        const cachedRun = runCacheRef.current.get(cKey)
        if (cachedRun) {
          const map = { [chosenRep.id]: cachedRun }
          setRuns(map)
          syncWidgetsSelection(map)
          setLoadingReports(false)
          return
        }

        setLoadingReports(true)
        const run = await runFactoryTabReport(chosenRep.id, buildRunParams())
        if (reqSeqRef.current !== seq) return
        runCacheRef.current.set(cKey, run)
        const map = { [chosenRep.id]: run }
        setRuns(map)
        syncWidgetsSelection(map)
      } catch {
        if (reqSeqRef.current === seq) setRuns({})
      } finally {
        if (reqSeqRef.current === seq) setLoadingReports(false)
      }
    }

    // Debounce date range adjustments cleanly so fast picking doesn't fire wasted requests
    const isInitialMatch = dateFrom === initialDateFrom && dateTo === initialDateTo
    if (isInitialMatch) {
      executeSingleReport()
    } else {
      timer = setTimeout(executeSingleReport, 450)
    }

    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [
    open,
    tab.id,
    initialReports,
    initialReportId,
    initialRun,
    initialDateFrom,
    initialDateTo,
    selectedReportId,
    dateFrom,
    dateTo,
    makeRunCacheKey,
    buildRunParams,
    syncWidgetsSelection,
  ])

  const loadAllTabReports = async () => {
    if (!reports.length) return
    setLoadingAllReports(true)
    try {
      const params = buildRunParams()
      const entries = await Promise.all(
        reports.map(async (r) => {
          const cKey = makeRunCacheKey(r.id)
          const cached = runCacheRef.current.get(cKey)
          if (cached) return [r.id, cached] as const
          try {
            const run = await runFactoryTabReport(r.id, params)
            runCacheRef.current.set(cKey, run)
            return [r.id, run] as const
          } catch {
            return null
          }
        }),
      )
      const nextMap: Record<number, FactoryTabReportRun> = { ...runs }
      entries.forEach((p) => {
        if (p) nextMap[p[0]] = p[1]
      })
      setRuns(nextMap)
      syncWidgetsSelection(nextMap)
    } finally {
      setLoadingAllReports(false)
    }
  }

  const applyTemplate = (idStr: string) => {
    setSelectedTemplateId(idStr)
    const tpl = templates.find((t) => String(t.id) === idStr)
    if (!tpl) return
    setReportTitle(tpl.title)
    setSubtitle(tpl.subtitle || '')
    setIncludeRawTable(tpl.include_raw_table)
    setIncludeWidgetCharts(tpl.include_charts)
    if (tpl.selected_widgets?.length) {
      setSelectedWidgetIds(tpl.selected_widgets)
    }
  }

  const handleSaveTemplate = async () => {
    if (!reportTitle.trim()) {
      notify('عنوان گزارش برای ذخیره قالب الزامی است', 'error')
      return
    }
    setSavingTemplate(true)
    try {
      const created = await createPdfTemplate({
        factory: factoryId,
        scope: 'tab',
        tab: tab.id,
        title: reportTitle.trim(),
        subtitle: subtitle.trim(),
        selected_widgets: selectedWidgetIds,
        include_raw_table: includeRawTable,
        include_charts: includeWidgetCharts,
        is_default: saveAsDefault,
        is_active: true,
      })
      const nextTemplates = [created, ...templates]
      templateCacheRef.current.set(`${factoryId}|${tab.id}`, nextTemplates)
      setTemplates(nextTemplates)
      setSelectedTemplateId(String(created.id))
      notify('قالب گزارش PDF ذخیره شد')
    } catch (e: any) {
      notify(e.message || 'خطا در ذخیره قالب', 'error')
    } finally {
      setSavingTemplate(false)
    }
  }

  // Detect numeric & categorical columns from rawRows for manual & magic charts
  const { catCols, numCols } = useMemo(() => {
    if (!rawRows.length) return { catCols: rawColumns, numCols: [] as string[] }
    const nums: string[] = []
    const cats: string[] = []
    rawColumns.forEach((col) => {
      let hasNum = false
      let hasText = false
      for (const r of rawRows.slice(0, 30)) {
        const v = r[col]
        if (v === '' || v === null || v === undefined || v === '—') continue
        if (typeof v === 'number' || (!Number.isNaN(Number(String(v).replace(/,/g, ''))) && String(v).trim() !== '')) {
          hasNum = true
        } else {
          hasText = true
        }
      }
      if (hasNum && !hasText) nums.push(col)
      else cats.push(col)
    })
    return { catCols: cats.length ? cats : rawColumns, numCols: nums }
  }, [rawColumns, rawRows])

  useEffect(() => {
    if (!groupCol && catCols.length) setGroupCol(catCols[0])
    if (!metricCol && numCols.length) setMetricCol(numCols[0])
  }, [catCols, numCols, groupCol, metricCol])

  const buildGroupedSeries = (gCol: string, mCol: string) => {
    const map = new Map<string, number>()
    rawRows.forEach((r) => {
      const key = String(r[gCol] ?? 'نامشخص')
      const rawVal = r[mCol]
      const numVal = typeof rawVal === 'number' ? rawVal : Number(String(rawVal ?? 0).replace(/,/g, '')) || 0
      map.set(key, (map.get(key) ?? 0) + numVal)
    })
    const entries = [...map.entries()].slice(0, 14)
    return {
      labels: entries.map(([k]) => k),
      values: entries.map(([, v]) => Math.round(v * 100) / 100),
    }
  }

  const addManualChart = () => {
    if (!groupCol || !metricCol || !rawRows.length) {
      notify('داده یا ستون کافی برای رسم نمودار موجود نیست', 'error')
      return
    }
    const { labels, values } = buildGroupedSeries(groupCol, metricCol)
    if (!labels.length) return
    setCustomCharts((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}`,
        title: chartTitle.trim() || `${metricCol} بر اساس ${groupCol}`,
        subtitle: `نمودار دستی · تجمیع ${metricCol}`,
        type: chartType,
        labels,
        series: [{ name: metricCol, values }],
      },
    ])
    setChartTitle('')
    notify('نمودار به گزارش PDF اضافه شد')
  }

  const generateMagicCharts = () => {
    if (!rawRows.length || !numCols.length) {
      notify('برای ساخت جادویی نمودار، حداقل یک ستون عددی و یک رکورد لازم است', 'error')
      return
    }

    const generated: CustomPdfChartSpec[] = []
    // Score numeric columns by variance/total to pick the most informative metrics
    const rankedNums = [...numCols]
      .map((col) => {
        const vals = rawRows.map((r) => Number(String(r[col] ?? 0).replace(/,/g, '')) || 0)
        const sum = vals.reduce((a, b) => a + Math.abs(b), 0)
        return { col, sum }
      })
      .filter((x) => x.sum > 0)
      .sort((a, b) => b.sum - a.sum)
      .slice(0, 2)

    if (!rankedNums.length) {
      notify('مقادیر عددی غیرصفر برای تحلیل هوشمند یافت نشد', 'error')
      return
    }

    // 1. Trend chart across date or first categorical column
    const dateCol = catCols.find((c) => c.includes('تاریخ')) ?? catCols[0]
    if (dateCol) {
      const series = rankedNums.map(({ col }) => {
        const g = buildGroupedSeries(dateCol, col)
        return { col, ...g }
      })
      const labels = series[0].labels
      if (labels.length >= 2) {
        generated.push({
          id: `magic-trend-${Date.now()}`,
          title: `روند ${rankedNums.map((x) => x.col).join(' و ')} بر اساس ${dateCol}`,
          subtitle: 'تحلیل هوشمند روند داده‌ها',
          type: labels.length > 4 ? 'line' : 'bar',
          labels,
          series: series.map((s) => ({ name: s.col, values: s.values })),
          isMagic: true,
        })
      }
    }

    // 2. Distribution pie chart on line / contractor / second category if distinct
    const distCol =
      catCols.find((c) => c !== dateCol && (c.includes('خط') || c.includes('پیمانکار') || c.includes('نوع'))) ??
      catCols.find((c) => c !== dateCol) ??
      dateCol
    if (distCol) {
      const primary = rankedNums[0].col
      const g = buildGroupedSeries(distCol, primary)
      if (g.labels.length >= 2) {
        generated.push({
          id: `magic-pie-${Date.now() + 1}`,
          title: `سهم ${primary} به تفکیک ${distCol}`,
          subtitle: 'توزیع درصدی هوشمند از داده‌های فیلترشده',
          type: 'pie',
          labels: g.labels,
          series: [{ name: primary, values: g.values }],
          isMagic: true,
        })
      }
    }

    if (!generated.length) {
      const fallback = buildGroupedSeries(catCols[0] || rawColumns[0], rankedNums[0].col)
      generated.push({
        id: `magic-bar-${Date.now()}`,
        title: `خلاصه ${rankedNums[0].col}`,
        subtitle: 'نمودار پیشنهادی هوشمند',
        type: 'bar',
        labels: fallback.labels,
        series: [{ name: rankedNums[0].col, values: fallback.values }],
        isMagic: true,
      })
    }

    setCustomCharts((prev) => [...prev.filter((c) => !c.isMagic), ...generated])
    notify(`${generated.length} نمودار هوشمند به‌صورت خودکار ساخته شد`)
  }

  const toggleWidget = (id: number) =>
    setSelectedWidgetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const allWidgetsList = useMemo(() => {
    const out: { reportName: string; widget: ReportWidgetResult }[] = []
    reports.forEach((r) => {
      const run = runs[r.id]
      if (!run) return
      run.widgets.forEach((w) => {
        if (!w.error) out.push({ reportName: r.name, widget: w })
      })
    })
    return out
  }, [reports, runs])

  useEffect(() => {
    const ids = allWidgetsList.map((x) => x.widget.id)
    setWidgetOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id))
      const added = ids.filter((id) => !kept.includes(id))
      return [...kept, ...added]
    })
  }, [allWidgetsList])

  const orderedWidgetsList = useMemo(() => {
    const byId = new Map(allWidgetsList.map((item) => [item.widget.id, item]))
    const ordered: { reportName: string; widget: ReportWidgetResult }[] = []
    widgetOrder.forEach((id) => {
      const item = byId.get(id)
      if (item) ordered.push(item)
    })
    allWidgetsList.forEach((item) => {
      if (!widgetOrder.includes(item.widget.id)) ordered.push(item)
    })
    return ordered
  }, [allWidgetsList, widgetOrder])

  const moveItem = <T,>(arr: T[], idx: number, dir: -1 | 1): T[] => {
    const target = idx + dir
    if (target < 0 || target >= arr.length) return arr
    const next = [...arr]
    const [picked] = next.splice(idx, 1)
    next.splice(target, 0, picked)
    return next
  }

  const moveWidget = (id: number, dir: -1 | 1) => {
    const ids = orderedWidgetsList.map((x) => x.widget.id)
    const idx = ids.indexOf(id)
    if (idx < 0) return
    setWidgetOrder(moveItem(ids, idx, dir))
  }

  const handlePrintPdf = () => {
    const chosenWidgets = orderedWidgetsList.filter((item) => selectedWidgetIds.includes(item.widget.id))
    const todayIso = todayISO()
    const generatedDateJalali = formatDate(todayIso)
    const generatedDateFileSlug = generatedDateJalali.replace(/\//g, '-')
    const userFullName =
      [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || 'کاربر سامانه'

    printCustomMadancoPdf({
      reportTitle: reportTitle.trim() || `گزارش ${tab.name}`,
      subtitle: subtitle.trim(),
      factoryName,
      tabName: tab.name,
      userFullName,
      dateFrom,
      dateTo,
      generatedDateJalali,
      generatedDateFileSlug,
      widgets: chosenWidgets,
      includeWidgetCharts,
      customCharts,
      rawColumns: includeRawTable ? rawColumns : [],
      rawRows: includeRawTable ? rawRows : [],
      fieldLabelMap,
      maxRawRows: 250,
      totalRawCount: totalRecordsCount,
      sectionOrder,
    })
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ساخت و خروجی گزارش رسمی PDF"
      subtitle={`${factoryName} — ${tab.name}`}
      size="lg"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>انصراف</button>
          <button className="btn-primary" onClick={handlePrintPdf}>
            <FileText className="h-4 w-4" /> ساخت و چاپ فایل PDF
          </button>
        </>
      }
    >
      <div className="space-y-5 max-h-[72vh] overflow-y-auto pl-1">
        {/* ۱. انتخاب قالب و عنوان گزارش */}
        <div className="surface-warm p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-black text-[#0f1821] dark:text-white">
              ۱. قالب و عنوان گزارش (قابل تنظیم در هدر تمام صفحات PDF)
            </div>
            {templates.length > 0 && (
              <select
                className="input !h-8 !w-56 !py-0 text-xs"
                value={selectedTemplateId}
                onChange={(e) => applyTemplate(e.target.value)}
              >
                <option value="">— انتخاب قالب آماده —</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}{t.is_default ? ' (پیش‌فرض)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">عنوان گزارش در هدر PDF *</label>
              <input
                className="input !h-9 text-xs"
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder="مثلاً: گزارش رسمی خروجی از انبار"
              />
            </div>
            <div>
              <label className="label">زیرعنوان / توضیحات (اختیاری)</label>
              <input
                className="input !h-9 text-xs"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="توضیح کوتاه برای صفحه اول"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">از تاریخ</label>
              <JalaliDateInput value={dateFrom} onChange={setDateFrom} />
            </div>
            <div>
              <label className="label">تا تاریخ</label>
              <JalaliDateInput value={dateTo} onChange={setDateTo} />
            </div>
          </div>

          {canManageTemplates && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ddd2] pt-2.5 dark:border-slate-700">
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#0f1821] dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsDefault}
                  onChange={(e) => setSaveAsDefault(e.target.checked)}
                />
                تنظیم به‌عنوان قالب پیش‌فرض «{tab.name}»
              </label>
              <button
                type="button"
                onClick={handleSaveTemplate}
                disabled={savingTemplate}
                className="btn-outline !h-8 !px-3 text-[11px] font-extrabold"
              >
                <Save className="h-3.5 w-3.5" />
                {savingTemplate ? '...' : 'ذخیره در قالب‌های گزارش'}
              </button>
            </div>
          )}
        </div>

        {/* ۲. انتخاب بخش‌به‌بخش جداول و ویجت‌های گزارش‌ساز */}
        <div className="card p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-black text-[#0f1821] dark:text-white">
              ۲. انتخاب بخش‌ها و جداول گزارش‌ساز برای درج در PDF
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {reports.length > 1 && (
                <>
                  <select
                    className="input !h-7 !w-44 !py-0 text-[11px]"
                    value={selectedReportId}
                    onChange={(e) => setSelectedReportId(e.target.value)}
                    title="انتخاب گزارش برای اجرا و دریافت ویجت‌ها"
                  >
                    {reports.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={loadAllTabReports}
                    disabled={loadingAllReports}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                    title="فقط در صورت نیاز به ترکیب چند گزارش هم‌زمان استفاده کنید"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingAllReports ? 'animate-spin' : ''}`} />
                    همه گزارش‌ها
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedWidgetIds(allWidgetsList.map((x) => x.widget.id))}
                className="font-bold text-[#c92127] hover:underline cursor-pointer"
              >
                انتخاب همه
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setSelectedWidgetIds([])}
                className="font-bold text-slate-500 hover:underline cursor-pointer"
              >
                حذف همه
              </button>
            </div>
          </div>

          {loadingReports ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#efa73f]" /> در حال آماده‌سازی ویجت‌های گزارش...
            </div>
          ) : allWidgetsList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700">
              هنوز ویجتی در بخش گزارش‌ساز این تب ساخته نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {orderedWidgetsList.map(({ reportName, widget }, idx) => {
                const checked = selectedWidgetIds.includes(widget.id)
                return (
                  <div
                    key={widget.id}
                    className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-right text-xs transition ${
                      checked
                        ? 'border-[#efa73f] bg-[#fae8ce]/50 font-extrabold text-[#0f1821] dark:bg-amber-950/30 dark:text-white'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleWidget(widget.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-right cursor-pointer"
                    >
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-[#c92127]" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{widget.title}</div>
                        <div className="truncate text-[10px] opacity-70">{reportName} · {widget.type}</div>
                      </div>
                    </button>
                    {orderedWidgetsList.length > 1 && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveWidget(widget.id, -1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-500 hover:bg-white/80 disabled:opacity-30 cursor-pointer"
                          title="انتقال به بالا"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveWidget(widget.id, 1)}
                          disabled={idx === orderedWidgetsList.length - 1}
                          className="rounded p-1 text-slate-500 hover:bg-white/80 disabled:opacity-30 cursor-pointer"
                          title="انتقال به پایین"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <div className="flex flex-wrap gap-4 border-t border-slate-100 pt-2.5 text-xs font-bold dark:border-slate-800">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeWidgetCharts}
                onChange={(e) => setIncludeWidgetCharts(e.target.checked)}
              />
              رسم نمودار ویجت‌ها در کنار جدول آن‌ها
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRawTable}
                onChange={(e) => setIncludeRawTable(e.target.checked)}
              />
              افزودن جدول رکوردهای ثبت‌شده ({rawRows.length} رکورد{rawRows.length > 250 || (totalRecordsCount && totalRecordsCount > rawRows.length) ? ' — تا ۲۵۰ رکورد برای سرعت بهینه PDF' : ''})
            </label>
          </div>
        </div>

        {/* ۳. ابزار ساخت نمودار + ساخت جادویی با هوش هوشمند */}
        <div className="card p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-[#0f1821] dark:text-white">
              <BarChart3 className="h-4 w-4 text-[#c92127]" />
              ۳. ساخت نمودار سفارشی و جادویی برای PDF
            </div>
            <button
              type="button"
              onClick={generateMagicCharts}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#c92127] to-[#efa73f] px-3 py-1.5 text-xs font-black text-white shadow-sm transition hover:opacity-95 cursor-pointer"
            >
              <Wand2 className="h-3.5 w-3.5" />
              ساخت جادویی نمودار از داده‌ها
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <div>
              <label className="label">نوع نمودار</label>
              <select className="input !h-9 text-xs" value={chartType} onChange={(e) => setChartType(e.target.value as any)}>
                <option value="bar">میله‌ای</option>
                <option value="line">خطی (روند)</option>
                <option value="pie">دایره‌ای (سهم)</option>
              </select>
            </div>
            <div>
              <label className="label">دسته‌بندی (محور X)</label>
              <select className="input !h-9 text-xs" value={groupCol} onChange={(e) => setGroupCol(e.target.value)}>
                {catCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">مقدار عددی</label>
              <select className="input !h-9 text-xs" value={metricCol} onChange={(e) => setMetricCol(e.target.value)}>
                {numCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button type="button" onClick={addManualChart} className="btn-outline !h-9 w-full text-xs font-extrabold">
                <Plus className="h-3.5 w-3.5" /> افزودن نمودار
              </button>
            </div>
          </div>

          <div>
            <input
              className="input !h-8 text-xs"
              value={chartTitle}
              onChange={(e) => setChartTitle(e.target.value)}
              placeholder="عنوان دلخواه نمودار دستی (اختیاری)"
            />
          </div>

          {customCharts.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <div className="text-[11px] font-bold text-slate-500">نمودارهای اضافه‌شده به PDF ({customCharts.length}):</div>
              {customCharts.map((ch, idx) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#fdf6ec] px-3 py-2 text-xs dark:bg-slate-800"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {ch.isMagic && <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#c92127]" />}
                    <span className="truncate font-extrabold text-[#0f1821] dark:text-white">{ch.title}</span>
                    <span className="chip !text-[10px]">
                      {ch.type === 'bar' ? 'میله‌ای' : ch.type === 'line' ? 'خطی' : 'دایره‌ای'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {customCharts.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setCustomCharts((prev) => moveItem(prev, idx, -1))}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                          title="انتقال به بالا"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomCharts((prev) => moveItem(prev, idx, 1))}
                          disabled={idx === customCharts.length - 1}
                          className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                          title="انتقال به پایین"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setCustomCharts((prev) => prev.filter((x) => x.id !== ch.id))}
                      className="rounded-lg p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ۴. ترتیب کلی بخش‌ها در فایل PDF */}
        <div className="card p-3.5 space-y-2">
          <div className="text-xs font-black text-[#0f1821] dark:text-white">
            ۴. ترتیب بخش‌های اصلی در فایل PDF
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {sectionOrder.map((kind, idx) => {
              const label =
                kind === 'widgets'
                  ? 'جداول و ویجت‌های گزارش‌ساز'
                  : kind === 'charts'
                    ? 'نمودارهای سفارشی و جادویی'
                    : 'جدول رکوردهای ثبت‌شده'
              return (
                <div
                  key={kind}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[11px] font-bold text-[#0f1821] dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                >
                  <span className="truncate">{idx + 1}. {label}</span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setSectionOrder((prev) => moveItem(prev, idx, -1))}
                      disabled={idx === 0}
                      className="rounded p-0.5 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                      title="اولویت بالاتر"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSectionOrder((prev) => moveItem(prev, idx, 1))}
                      disabled={idx === sectionOrder.length - 1}
                      className="rounded p-0.5 text-slate-500 hover:bg-white disabled:opacity-30 cursor-pointer"
                      title="اولویت پایین‌تر"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Modal>
  )
}
