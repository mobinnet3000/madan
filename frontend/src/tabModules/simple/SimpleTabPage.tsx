import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Pencil, Trash2, X, Filter, Loader2, Layers, BarChart3, ListChecks, Download, FileText, FileSpreadsheet, FileJson, Globe, ChevronDown, ChevronUp, Activity, Settings2, TableProperties, SlidersHorizontal, LayoutDashboard, Search, Table2, LayoutList, HelpCircle, Lock, RefreshCw, History, CheckSquare } from 'lucide-react'
import TabReportPanel from '../../components/factoryTabs/TabReportPanel'
import { tabIcon } from '../../utils/tabIcons'
import { TabRecordForm, type TabFormState } from '../../components/factoryTabs/TabRecordForm'
import {
  type AggregationMode,
  AGGREGATION_MODES,
  getDefaultAggMode,
} from '../../components/factoryTabs/DailyAggregationsModal'
import TabViewSettingsModal, {
  type TabViewSettings,
  DEFAULT_TAB_VIEW_SETTINGS,
  loadTabViewSettings,
  saveTabViewSettings,
} from '../../components/factoryTabs/TabViewSettingsModal'

const TabSettingsPanel = lazy(() => import('../../components/factoryTabs/TabSettingsPanel'))
const PdfReportExportModal = lazy(() => import('../../components/reports/PdfReportExportModal'))
const ReportBuilderPanel = lazy(() => import('../../components/factoryTabs/ReportBuilderPanel'))
const BulkRecordModal = lazy(() => import('../../components/factoryTabs/BulkRecordModal'))
const BulkBatchesModal = lazy(() => import('../../components/factoryTabs/BulkBatchesModal'))
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { hasPerm, hasTabPerm } from '../../constants'
import { useToast } from '../../components/ui/Toast'
import {
  bulkDeleteFactoryTabRecords,
  bulkRecomputeTabRecords,
  createFactoryTabRecord,
  deleteFactoryTabRecord,
  fetchAllFactoryTabRecords,
  getFactoryTabDailySummary,
  getFactoryTabRecords,
  getFactoryTabReports,
  getFactoryTabSchema,
  getMatchingFactoryTabRecordIds,
  invalidateFactoryTabSchema,
  runFactoryTabReport,
  updateFactoryTabRecord,
  type AggStatBucket,
  type DailySummaryDay,
  type DailySummaryResponse,
} from '../../api/factoryTabs'
import type { FactoryTabBrief, FactoryTabRecord, FactoryTabRecordFilters, FactoryTabRecordPayload, FactoryTabReport, FactoryTabReportRun, FactoryTabSchema } from '../../types'
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/States'
import Modal from '../../components/ui/Modal'
import Pagination from '../../components/ui/Pagination'
import JalaliDateInput from '../../components/ui/JalaliDateInput'
import JalaliQuickRangeBar from '../../components/ui/JalaliQuickRangeBar'
import { currentJalaliMonthRange, formatDate, formatDateWithWeekday, formatNumber, round2, todayISO } from '../../utils'
import { tabOutputLabel } from '../../utils/outputLabels'
import { exportData } from '../../utils/exports'
import type { ExportFormat } from '../../utils/exports'
import { addReportHistoryEntry } from '../../features/reportHistory'
import { buildTabReportPdf } from '../../templates/pdf/reports/tabReport'
import HighlightText from '../../components/ui/HighlightText'

const emptyForm: TabFormState = { tab: '', line: '', contractor: '', date_from: todayISO(), date_to: todayISO(), hour: '', note: '', values: {}, linked_records: {} }

import type { TabModuleProps } from '../types'

export default function SimpleTabPage({ tab: selectedTab }: TabModuleProps) {
  const { selectedFactory, reload } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()
  const activeTabId = selectedTab ? String(selectedTab.id) : ''
  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const perms = user?.permissions
  const canViewTab = Boolean(
    isAdmin ||
      !selectedTab ||
      hasTabPerm(perms, selectedTab.id, 'view') ||
      hasTabPerm(perms, selectedTab.id, 'manage') ||
      hasTabPerm(perms, selectedTab.id, 'widgets') ||
      hasTabPerm(perms, selectedTab.id, 'reports'),
  )
  const canViewRecords = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'view'))
  const canCreate = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'create'))
  const canEdit = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'edit'))
  const canDelete = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'delete'))
  const canSelect = Boolean(canEdit || canDelete)
  const canBulk = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'bulk'))
  const canExport = Boolean(isAdmin || hasPerm(perms, 'reports.export'))
  const isDaily = selectedTab?.record_type === 'daily'
  const lineMode = selectedTab?.line_mode ?? (selectedTab?.require_line ? 'required' : 'optional')
  const contractorMode = selectedTab?.contractor_mode ?? (selectedTab?.contractor_required ? 'required' : 'optional')
  const hourMode = selectedTab?.hour_mode ?? (isDaily ? 'required' : 'disabled')

  const [tab, setTab] = useState<'records' | 'report' | 'widgets' | 'settings'>('records')
  const [items, setItems] = useState<FactoryTabRecord[]>([])
  const [dailyGroupsRaw, setDailyGroupsRaw] = useState<DailySummaryDay[]>([])
  const [overallStats, setOverallStats] = useState<DailySummaryResponse['overall'] | null>(null)
  const [dayChildren, setDayChildren] = useState<Record<string, { items: FactoryTabRecord[]; count: number; page: number; loading: boolean }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filters, setFilters] = useState<FactoryTabRecordFilters>(() => currentJalaliMonthRange())
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<FactoryTabRecord | null>(null)
  const [form, setForm] = useState<TabFormState>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [page, setPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalRecordsCount, setTotalRecordsCount] = useState(0)

  const [reports, setReports] = useState<FactoryTabReport[]>([])
  const [reportId, setReportId] = useState<string>('')
  const [runData, setRunData] = useState<FactoryTabReportRun | null>(null)
  const [loadingReport, setLoadingReport] = useState(false)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [pdfBuilderOpen, setPdfBuilderOpen] = useState(false)
  const [pdfPrepared, setPdfPrepared] = useState<{ columns: string[]; rows: Record<string, string | number>[]; totalCount: number }>({ columns: [], rows: [], totalCount: 0 })
  const [tabSchema, setTabSchema] = useState<FactoryTabSchema | null>(null)
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [bulkBatchesOpen, setBulkBatchesOpen] = useState(false)
  const [selectingAllMatching, setSelectingAllMatching] = useState(false)
  const [selectingDayDate, setSelectingDayDate] = useState<string | null>(null)
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [customAggModes, setCustomAggModes] = useState<Record<string, AggregationMode>>({})
  const [viewSettings, setViewSettings] = useState<TabViewSettings>(DEFAULT_TAB_VIEW_SETTINGS)
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [searchField, setSearchField] = useState<string>('all')
  const [searchHelpOpen, setSearchHelpOpen] = useState(false)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [selectedRecordIds, setSelectedRecordIds] = useState<number[]>([])
  const [recomputeOpen, setRecomputeOpen] = useState(false)
  const [recomputeMode, setRecomputeMode] = useState<'selected' | 'range'>('range')
  const [recomputeDateFrom, setRecomputeDateFrom] = useState('')
  const [recomputeDateTo, setRecomputeDateTo] = useState('')
  const [recomputeLoading, setRecomputeLoading] = useState(false)
  const loadAbortRef = useRef<AbortController | null>(null)
  const reportAbortRef = useRef<AbortController | null>(null)
  const lastReportKeyRef = useRef<string>('')
  const inFlightReportKeyRef = useRef<string>('')
  const runDataRef = useRef<FactoryTabReportRun | null>(null)
  runDataRef.current = runData
  const pageSize = viewSettings.daysPerPage
  const FLAT_PAGE_SIZE = 50
  const DAY_CHILD_PAGE_SIZE = 50
  const canManage = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'manage'))
  const canDesignWidgets = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'widgets') || canManage)
  const canViewReports = Boolean(
    isAdmin ||
      canDesignWidgets ||
      hasTabPerm(perms, selectedTab?.id, 'reports') ||
      hasPerm(perms, 'reports.view'),
  )
  const canViewSettings = Boolean(isAdmin || hasTabPerm(perms, selectedTab?.id, 'view_settings') || canManage)

  useEffect(() => {
    if (!activeTabId) {
      setCustomAggModes({})
      setViewSettings({ ...DEFAULT_TAB_VIEW_SETTINGS })
      return
    }
    try {
      const raw = localStorage.getItem(`tab_aggregations_${activeTabId}`)
      setCustomAggModes(raw ? JSON.parse(raw) : {})
    } catch {
      setCustomAggModes({})
    }
    setViewSettings(loadTabViewSettings(activeTabId))
    setSelectedRecordIds([])
  }, [activeTabId])

  useEffect(() => {
    setSelectedRecordIds([])
  }, [filters, debouncedSearch, searchField, activeTabId])

  const updateViewSettings = useCallback((updater: (prev: TabViewSettings) => TabViewSettings) => {
    setViewSettings((prev) => {
      const next = updater(prev)
      if (activeTabId) saveTabViewSettings(activeTabId, next)
      if (next.daysPerPage !== prev.daysPerPage || next.viewMode !== prev.viewMode) setPage(1)
      if (next.defaultExpand !== prev.defaultExpand) setExpandedDates({})
      return next
    })
  }, [activeTabId])

  const setOutputAggMode = useCallback((outputKey: string, mode: AggregationMode) => {
    setCustomAggModes((prev) => {
      const next = { ...prev, [outputKey]: mode }
      if (activeTabId) {
        try {
          localStorage.setItem(`tab_aggregations_${activeTabId}`, JSON.stringify(next))
        } catch (e) {
          console.error(e)
        }
      }
      return next
    })
  }, [activeTabId])

  const resetAllViewSettings = useCallback(() => {
    if (activeTabId) {
      try {
        localStorage.removeItem(`tab_aggregations_${activeTabId}`)
        localStorage.removeItem(`tab_view_settings_${activeTabId}`)
      } catch {}
    }
    setCustomAggModes({})
    setViewSettings({ ...DEFAULT_TAB_VIEW_SETTINGS })
    setExpandedDates({})
    setPage(1)
    notify('تنظیمات نمایش و خلاصه این تب به حالت پیش‌فرض بازنشانی شد')
  }, [activeTabId, notify])

  const cycleAggMode = useCallback((source: 'output' | 'input', fieldKey: string, name: string) => {
    const cycleList: AggregationMode[] = ['sum', 'avg', 'max', 'min', 'last']
    const current =
      source === 'output'
        ? customAggModes[fieldKey] || getDefaultAggMode(fieldKey, name)
        : viewSettings.inputAggModes[fieldKey] || 'sum'
    const idx = cycleList.indexOf(current)
    const next = cycleList[(idx + 1) % cycleList.length]
    if (source === 'output') {
      setOutputAggMode(fieldKey, next)
    } else {
      updateViewSettings((prev) => ({
        ...prev,
        inputAggModes: { ...prev.inputAggModes, [fieldKey]: next },
      }))
    }
    const nextInfo = AGGREGATION_MODES.find((m) => m.key === next)
    notify(`نحوه محاسبه «${name}» به «${nextInfo?.label || next}» تغییر یافت`)
  }, [customAggModes, viewSettings.inputAggModes, setOutputAggMode, updateViewSettings, notify])

  useEffect(() => {
    if (activeTabId && canViewTab) {
      getFactoryTabSchema(Number(activeTabId)).then(setTabSchema).catch(() => setTabSchema(null))
    } else {
      setTabSchema(null)
    }
  }, [activeTabId, canViewTab])

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch((prev) => {
        const next = searchQuery.trim()
        if (prev !== next) setPage(1)
        return next
      })
    }, 220)
    return () => clearTimeout(t)
  }, [searchQuery])

  const loadDayChildren = useCallback((dateStr: string, dayPage = 1) => {
    if (!activeTabId) return
    setDayChildren((prev) => ({
      ...prev,
      [dateStr]: {
        items: prev[dateStr]?.items ?? [],
        count: prev[dateStr]?.count ?? 0,
        page: dayPage,
        loading: true,
      },
    }))
    getFactoryTabRecords(
      {
        ...filters,
        tab: Number(activeTabId),
        date_from: dateStr,
        date_to: dateStr,
        compact: 1,
        ordering: viewSettings.sortOrder,
        search: debouncedSearch || undefined,
        search_field: searchField !== 'all' ? searchField : undefined,
      },
      dayPage,
      DAY_CHILD_PAGE_SIZE,
    )
      .then((res) => {
        setDayChildren((prev) => ({
          ...prev,
          [dateStr]: {
            items: res.results,
            count: res.count,
            page: dayPage,
            loading: false,
          },
        }))
      })
      .catch(() => {
        setDayChildren((prev) => ({
          ...prev,
          [dateStr]: {
            items: prev[dateStr]?.items ?? [],
            count: prev[dateStr]?.count ?? 0,
            page: dayPage,
            loading: false,
          },
        }))
      })
  }, [activeTabId, filters, viewSettings.sortOrder, debouncedSearch, searchField])

  const load = useCallback(() => {
    if (!activeTabId) {
      setItems([])
      setDailyGroupsRaw([])
      setOverallStats(null)
      setDayChildren({})
      setTotalCount(0)
      setTotalRecordsCount(0)
      setLoading(false)
      return
    }
    loadAbortRef.current?.abort()
    const ctrl = new AbortController()
    loadAbortRef.current = ctrl
    setLoading(true)

    const searchParam = debouncedSearch || undefined
    const searchFieldParam = searchField !== 'all' ? searchField : undefined

    if (viewSettings.viewMode === 'flat') {
      const recPromise = getFactoryTabRecords(
        {
          ...filters,
          tab: Number(activeTabId),
          compact: 1,
          ordering: viewSettings.sortOrder,
          search: searchParam,
          search_field: searchFieldParam,
        },
        page,
        FLAT_PAGE_SIZE,
        ctrl.signal,
      )
      const summaryPromise = viewSettings.showTopSummaryBar
        ? getFactoryTabDailySummary(
            {
              ...filters,
              tab: Number(activeTabId),
              search: searchParam,
              search_field: searchFieldParam,
            },
            1,
            1,
            ctrl.signal,
          ).catch(() => null)
        : Promise.resolve(null)

      Promise.all([recPromise, summaryPromise])
        .then(([recRes, sumRes]) => {
          if (ctrl.signal.aborted) return
          setItems(recRes.results)
          setTotalRecordsCount(recRes.count)
          if (sumRes) {
            setTotalCount(sumRes.count)
            setOverallStats(sumRes.overall)
          }
          setHasLoadedOnce(true)
          setError(null)
        })
        .catch((e: { name?: string; code?: string; message?: string }) => {
          if (e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
          setError(e?.message || 'خطا در دریافت داده‌ها')
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false)
        })
      return
    }

    // حالت روزانه (پیش‌فرض): دریافت خلاصه سریع روزها بدون دانلود هزاران ردیف فرزند
    setDayChildren({})
    getFactoryTabDailySummary(
      {
        ...filters,
        tab: Number(activeTabId),
        ordering: viewSettings.sortOrder,
        search: searchParam,
        search_field: searchFieldParam,
      },
      page,
      pageSize,
      ctrl.signal,
    )
      .then((res) => {
        if (ctrl.signal.aborted) return
        setDailyGroupsRaw(res.results)
        setOverallStats(res.overall)
        setTotalCount(res.count)
        setTotalRecordsCount(res.total_records)
        setHasLoadedOnce(true)
        setError(null)

        // بارگذاری تنبل: اگر جستجو فعال است تا ۵ روز اول خودکار باز و لود می‌شوند
        if (res.results.length > 0) {
          if (searchParam) {
            res.results.slice(0, 5).forEach((d) => loadDayChildren(d.date, 1))
          } else if (viewSettings.defaultExpand === 'first_open') {
            loadDayChildren(res.results[0].date, 1)
          } else if (viewSettings.defaultExpand === 'all_open') {
            res.results.slice(0, 5).forEach((d) => loadDayChildren(d.date, 1))
          }
        }
      })
      .catch((e: { name?: string; code?: string; message?: string }) => {
        if (e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
        setError(e?.message || 'خطا در دریافت خلاصه روزانه')
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
  }, [
    filters,
    page,
    pageSize,
    activeTabId,
    viewSettings.viewMode,
    viewSettings.sortOrder,
    viewSettings.showTopSummaryBar,
    viewSettings.defaultExpand,
    debouncedSearch,
    searchField,
    loadDayChildren,
  ])

  const loadReports = useCallback(() => {
    if (!activeTabId) { setReports([]); setReportId(''); return }
    getFactoryTabReports({ tab: Number(activeTabId), active: 1 })
      .then((list) => {
        setReports(list)
        const def = list.find((r) => r.is_default) ?? list[0]
        setReportId((prev) => (list.some((r) => String(r.id) === prev) ? prev : def ? String(def.id) : ''))
      })
      .catch((e) => notify(e.message || 'خطا در دریافت گزارش‌ها', 'error'))
  }, [activeTabId, notify])

  const loadReport = useCallback((force = false) => {
    if (!reportId) {
      setRunData(null)
      lastReportKeyRef.current = ''
      inFlightReportKeyRef.current = ''
      return
    }
    const params: Record<string, unknown> = {}
    if (filters.line) params.line = filters.line
    if (filters.contractor) params.contractor = filters.contractor
    if (filters.date_from) params.date_from = filters.date_from
    if (filters.date_to) params.date_to = filters.date_to
    const reqKey = `${reportId}|${JSON.stringify(params)}`
    if (!force && lastReportKeyRef.current === reqKey && runDataRef.current) return
    if (!force && inFlightReportKeyRef.current === reqKey) return

    reportAbortRef.current?.abort()
    const ctrl = new AbortController()
    reportAbortRef.current = ctrl
    inFlightReportKeyRef.current = reqKey
    setLoadingReport(true)
    runFactoryTabReport(Number(reportId), params, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return
        lastReportKeyRef.current = reqKey
        inFlightReportKeyRef.current = ''
        setRunData(res)
      })
      .catch((e: { name?: string; code?: string; message?: string }) => {
        if (ctrl.signal.aborted || e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
        inFlightReportKeyRef.current = ''
        notify(e.message || 'خطا در اجرای گزارش', 'error')
      })
      .finally(() => {
        if (!ctrl.signal.aborted) {
          inFlightReportKeyRef.current = ''
          setLoadingReport(false)
        }
      })
  }, [reportId, filters, notify])

  useEffect(() => {
    if (selectedFactory && canViewRecords) load()
    else setLoading(false)
  }, [selectedFactory, canViewRecords, load])
  useEffect(() => {
    if (selectedFactory && (canViewReports || canDesignWidgets)) loadReports()
    else setReports([])
  }, [selectedFactory, canViewReports, canDesignWidgets, loadReports])
  useEffect(() => {
    if (tab === 'report' && reportId && canViewReports) loadReport(false)
  }, [tab, reportId, canViewReports, loadReport])
  useEffect(() => {
    if (tab === 'widgets') {
      lastReportKeyRef.current = ''
      inFlightReportKeyRef.current = ''
    }
  }, [tab])
  useEffect(() => {
    const initialTab = canViewRecords ? 'records' : canViewReports ? 'report' : canDesignWidgets ? 'widgets' : canManage ? 'settings' : 'records'
    setTab(initialTab)
    lastReportKeyRef.current = ''
    inFlightReportKeyRef.current = ''
    reportAbortRef.current?.abort()
    setPage(1); setFilters(currentJalaliMonthRange()); setReportId(''); setRunData(null); setSearchQuery(''); setDebouncedSearch(''); setSearchField('all'); setHasLoadedOnce(false); setExpandedDates({}); setDayChildren({})
  }, [activeTabId])

  const onSaved = () => {
    lastReportKeyRef.current = ''
    load()
    if (tab === 'report') loadReport(true)
  }

  const openCreate = () => {
    setEditing(null)
    setForm({
      ...emptyForm,
      tab: activeTabId,
      line: lineMode !== 'disabled' ? String(selectedFactory?.lines[0]?.id ?? '') : '',
    })
    setModalOpen(true)
  }

  const openEdit = (p: FactoryTabRecord) => {
    setEditing(p)
    setForm({
      tab: String(p.tab.id),
      line: p.line ? String(p.line.id) : '',
      contractor: p.contractor ? String(p.contractor.id) : '',
      date_from: p.date_from,
      date_to: p.date_to,
      hour: (p.hour || '').slice(0, 5),
      note: p.note || '',
      values: {},
      linked_records: { ...(p.linked_records ?? {}) },
    })
    setModalOpen(true)
  }

  const submit = async () => {
    if (!selectedTab) { notify('تب یافت نشد', 'error'); return }
    if (!form.date_from || !form.date_to) { notify('بازه تاریخ الزامی است', 'error'); return }
    if (form.date_to < form.date_from) { notify('تاریخ پایان معتبر نیست', 'error'); return }
    if (hourMode === 'required' && !form.hour) { notify('ساعت ثبت الزامی است', 'error'); return }
    if (lineMode === 'required' && !form.line) { notify('خط تولید برای این تب الزامی است', 'error'); return }
    if (contractorMode === 'required' && !form.contractor) { notify('پیمانکار برای این تب الزامی است', 'error'); return }

    const selectedLineId = lineMode !== 'disabled' && form.line ? Number(form.line) : null
    const inputs: Record<string, number | string> = {}
    selectedTab.inputs.forEach((inp) => {
      const condLines = inp.conditions?.lines
      if (condLines && condLines.length > 0 && (!selectedLineId || !condLines.includes(selectedLineId))) {
        // شرط خط تولید برقرار نیست -> مقدار صفر در دیتابیس
        inputs[inp.key] = 0
      } else {
        const raw = form.values[inp.key]
        const v = (raw ?? '').trim()
        if (v !== '') inputs[inp.key] = isNaN(Number(v)) ? v : Number(v)
      }
    })
    Object.entries(form.values).forEach(([k, raw]) => {
      if (!(k in inputs)) {
        const v = (raw ?? '').trim()
        if (v !== '') inputs[k] = isNaN(Number(v)) ? v : Number(v)
      }
    })

    const linked_records: Record<string, number> = {}
    Object.entries(form.linked_records ?? {}).forEach(([k, v]) => {
      if (v !== '' && v != null && Number.isFinite(Number(v))) linked_records[k] = Number(v)
    })
    const payload: FactoryTabRecordPayload = {
      tab: selectedTab.id,
      line_id: lineMode !== 'disabled' && form.line ? Number(form.line) : null,
      contractor_id: contractorMode !== 'disabled' && form.contractor ? Number(form.contractor) : null,
      date_from: form.date_from,
      date_to: form.date_to,
      inputs,
      linked_records: Object.keys(linked_records).length ? linked_records : undefined,
      note: form.note,
    }
    if (hourMode !== 'disabled' && form.hour) payload.hour = form.hour
    setSaving(true)
    try {
      if (editing) { await updateFactoryTabRecord(editing.id, payload); notify('رکورد ویرایش شد') }
      else { await createFactoryTabRecord(payload); notify('رکورد ثبت شد') }
      setModalOpen(false); onSaved()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی', 'error') }
    finally { setSaving(false) }
  }

  const confirmDelete = async () => {
    if (confirmId == null) return
    try { await deleteFactoryTabRecord(confirmId); notify('رکورد حذف شد'); setConfirmId(null); onSaved() }
    catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در حذف', 'error') }
  }

  const handleSelectAllMatching = async () => {
    if (!activeTabId) return
    if (selectedRecordIds.length > 0 && selectedRecordIds.length >= totalRecordsCount) {
      setSelectedRecordIds([])
      return
    }
    setSelectingAllMatching(true)
    try {
      const res = await getMatchingFactoryTabRecordIds({
        ...filters,
        tab: Number(activeTabId),
        ordering: viewSettings.sortOrder,
        search: debouncedSearch || undefined,
        search_field: searchField !== 'all' ? searchField : undefined,
      })
      setSelectedRecordIds(res.ids || [])
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در انتخاب رکوردها', 'error')
    } finally {
      setSelectingAllMatching(false)
    }
  }

  const handleToggleDaySelection = async (dateStr: string) => {
    if (!activeTabId) return
    const cached = dayChildren[dateStr]
    let dayIds: number[] = []
    if (cached && cached.items.length === cached.count && cached.count > 0) {
      dayIds = cached.items.map((r) => r.id)
    } else {
      setSelectingDayDate(dateStr)
      try {
        const res = await getMatchingFactoryTabRecordIds({
          ...filters,
          tab: Number(activeTabId),
          date_from: dateStr,
          date_to: dateStr,
          ordering: viewSettings.sortOrder,
          search: debouncedSearch || undefined,
          search_field: searchField !== 'all' ? searchField : undefined,
        })
        dayIds = res.ids || []
      } catch (e: unknown) {
        notify(e instanceof Error ? e.message : 'خطا در انتخاب رکوردهای این روز', 'error')
        return
      } finally {
        setSelectingDayDate(null)
      }
    }
    if (!dayIds.length) return
    setSelectedRecordIds((prev) => {
      const prevSet = new Set(prev)
      const allSelected = dayIds.every((id) => prevSet.has(id))
      if (allSelected) {
        const daySet = new Set(dayIds)
        return prev.filter((id) => !daySet.has(id))
      }
      return Array.from(new Set([...prev, ...dayIds]))
    })
  }

  const handleConfirmBulkDelete = async () => {
    if (!selectedTab || selectedRecordIds.length === 0) return
    setBulkDeleting(true)
    try {
      const res = await bulkDeleteFactoryTabRecords(selectedTab.id, selectedRecordIds)
      notify(`${formatNumber(res.deleted_count)} رکورد حذف شد`)
      setSelectedRecordIds([])
      setBulkDeleteConfirmOpen(false)
      onSaved()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در حذف گروهی', 'error')
    } finally {
      setBulkDeleting(false)
    }
  }

  const setFilter = (k: keyof FactoryTabRecordFilters, v: string) => { setPage(1); setFilters((prev) => ({ ...prev, [k]: v === '' ? undefined : (v as never) })) }

  const reportParams = useCallback(() => {
    const params: Record<string, unknown> = {}
    if (filters.line) params.line = filters.line
    if (filters.contractor) params.contractor = filters.contractor
    if (filters.date_from) params.date_from = filters.date_from
    if (filters.date_to) params.date_to = filters.date_to
    return params
  }, [filters])

  const buildTabExportRows = (
    allRecords: FactoryTabRecord[],
    tabDef: FactoryTabBrief,
  ): { columns: string[]; rows: Record<string, string | number>[]; outputKeys: string[] } => {
    const inputDefs = tabDef.inputs ?? []
    const outputKeys = Array.from(new Set(allRecords.flatMap((r) => Object.keys(r.outputs || {})))).sort((a, b) => a.localeCompare(b, 'fa'))
    const inputNames = new Set(inputDefs.map((inp) => inp.name))

    const rows: Record<string, string | number>[] = allRecords.map((r) => {
      const row: Record<string, string | number> = {
        'تاریخ': isDaily ? formatDate(r.date_from) : `${formatDate(r.date_from)} تا ${formatDate(r.date_to)}`,
      }
      if (hourMode !== 'disabled') row['ساعت'] = (r.hour || '').slice(0, 5) || '—'
      if (lineMode !== 'disabled') row['خط'] = r.line?.name || '—'
      if (contractorMode !== 'disabled') row['پیمانکار'] = r.contractor?.name || '—'

      inputDefs.forEach((inp) => {
        const raw = (r.inputs as Record<string, unknown> | undefined)?.[inp.key]
        if (raw === undefined || raw === null || raw === '') {
          row[inp.name] = '—'
        } else if (inp.input_type === 'number' && !Number.isNaN(Number(raw))) {
          row[inp.name] = round2(Number(raw))
        } else {
          row[inp.name] = String(raw)
        }
      })

      outputKeys.forEach((k) => {
        const v = (r.outputs as Record<string, unknown> | undefined)?.[k]
        const baseLabel = tabOutputLabel(tabDef, k)
        const colLabel = inputNames.has(baseLabel) ? `${baseLabel} (خروجی)` : baseLabel
        if (v === undefined || v === null || v === '') {
          row[colLabel] = '—'
        } else if (typeof v === 'number') {
          row[colLabel] = round2(v)
        } else {
          row[colLabel] = v as string | number
        }
      })

      if (r.note) row['یادداشت'] = r.note.slice(0, 60)
      return row
    })

    const cols = rows.length ? Object.keys(rows[0]) : []
    return { columns: cols, rows, outputKeys }
  }

  const openCustomPdfBuilder = async () => {
    if (!selectedTab) return
    setShowExportMenu(false)
    try {
      const merged = {
        ...filters,
        tab: selectedTab.id,
        search: debouncedSearch.trim() || undefined,
        search_field: searchField !== 'all' ? searchField : undefined,
      }
      let allRecords: FactoryTabRecord[] = items
      let totalCountHint = totalRecordsCount || items.length
      // حداکثر یک درخواست سبک (۲۰۰ رکورد) برای جلوگیری از کوئری‌های پشت‌سرهم و اشغال رم در PDF
      if (items.length === 0 || (totalRecordsCount > items.length && items.length < 200)) {
        const res = await getFactoryTabRecords(
          { ...merged, compact: 1, ordering: viewSettings.sortOrder },
          1,
          200,
        )
        allRecords = res.results
        totalCountHint = res.total_records ?? res.count ?? res.results.length
      }
      const { columns, rows } = buildTabExportRows(allRecords, selectedTab)
      setPdfPrepared({ columns, rows, totalCount: totalCountHint })
      setPdfBuilderOpen(true)
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در آماده‌سازی داده‌های گزارش', 'error')
    }
  }

  const handleExport = async (fmt: ExportFormat) => {
    if (!canExport) { notify('شما دسترسی خروجی ندارید', 'error'); return }
    if (!selectedTab) { notify('تبی انتخاب نشده است', 'error'); return }
    setExporting(fmt); setShowExportMenu(false)
    try {
      const merged = {
        ...filters,
        tab: Number(activeTabId),
        search: debouncedSearch || undefined,
        search_field: searchField !== 'all' ? searchField : undefined,
      }
      let allRecords: FactoryTabRecord[] = items
      if (fmt === 'pdf') {
        if (items.length === 0 || (totalRecordsCount > items.length && items.length < 250)) {
          const res = await getFactoryTabRecords(
            { ...merged, compact: 1, ordering: viewSettings.sortOrder },
            1,
            250,
          )
          allRecords = res.results
        }
      } else if (totalRecordsCount > items.length || viewSettings.viewMode === 'grouped' || tab === 'report') {
        allRecords = await fetchAllFactoryTabRecords({ ...merged, compact: 1 }, 500)
      }
      if (!allRecords.length) { notify('داده‌ای برای خروجی وجود ندارد', 'error'); return }
      const dateFrom = filters.date_from || ''
      const dateTo = filters.date_to || ''
      const hasDate = !!dateFrom || !!dateTo
      const baseName = `${selectedTab.name}_${selectedFactory?.name ?? 'گزارش'}_${hasDate ? `${dateFrom || 'ابتدا'}_${dateTo || 'اکنون'}` : 'همه'}`
      const titleDate = hasDate ? `${dateFrom ? formatDate(dateFrom) : 'ابتدا'} تا ${dateTo ? formatDate(dateTo) : 'اکنون'}` : 'همه داده‌ها'
      const title = `${selectedTab.name} — ${selectedFactory?.name ?? ''} — ${titleDate}`
      const chips: { label: string; value: string }[] = [{ label: 'تب', value: selectedTab.name }]
      const lineName = filters.line ? (selectedFactory?.lines.find(l => l.id === Number(filters.line))?.name ?? String(filters.line)) : ''
      const contractorName = filters.contractor ? (selectedFactory?.contractors.find(c => c.id === Number(filters.contractor))?.name ?? String(filters.contractor)) : ''
      if (lineName) chips.push({ label: 'خط', value: lineName })
      if (contractorName) chips.push({ label: 'پیمانکار', value: contractorName })
      if (dateFrom) chips.push({ label: 'از تاریخ', value: formatDate(dateFrom) })
      if (dateTo) chips.push({ label: 'تا تاریخ', value: formatDate(dateTo) })
      const { rows, outputKeys } = buildTabExportRows(allRecords, selectedTab)

      if (fmt === 'pdf') {
        // PDF گزارش‌محور: KPI/نمودار/جدول‌های گزارش اول، جدول رکوردها آخر
        const { buildPdfHtml } = await import('../../utils/pdf/renderer')
        const { htmlToPdf } = await import('../../utils/pdf/printer')
        let run: FactoryTabReportRun | null = runData
        if (!run && reportId) {
          try { run = await runFactoryTabReport(Number(reportId), reportParams()) }
          catch { run = null }
        }
        const safeRun: FactoryTabReportRun = run ?? {
          report: { id: 0, name: selectedTab.name, tab: { id: selectedTab.id, key: selectedTab.key, name: selectedTab.name } },
          filters_applied: {},
          record_count: allRecords.length,
          metrics: [],
          widgets: [],
          meta: { engine: 'tab_reports/1', generated_at: new Date().toISOString(), max_records: 10000, widget_types: [] },
        }
        const opts = buildTabReportPdf({
          title, factoryName: selectedFactory?.name ?? '',
          factoryAddress: selectedFactory?.address,
          dateFrom, dateTo, tab: selectedTab, run: safeRun, detailRows: rows, chips,
        })
        htmlToPdf(buildPdfHtml(opts), baseName, { title })
      } else {
        await exportData(rows, {
          fileName: baseName, title, factoryName: selectedFactory?.name ?? '',
          dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, format: fmt,
          outputLabelMap: Object.fromEntries(outputKeys.map(k => [k, tabOutputLabel(selectedTab, k)])),
        })
      }

      addReportHistoryEntry({
        kind: 'general', factoryName: selectedFactory?.name, fileName: `${baseName}.${fmt}`, title, format: fmt,
        recordCount: allRecords.length,
        dateFrom: dateFrom || undefined, dateTo: dateTo || undefined,
        chips, filters: { tab: activeTabId, line: filters.line as never, contractor: filters.contractor as never, date_from: dateFrom, date_to: dateTo },
      })
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در خروجی', 'error')
    } finally { setExporting(null) }
  }

  const totalPages = viewSettings.viewMode === 'flat'
    ? Math.max(1, Math.ceil(totalRecordsCount / FLAT_PAGE_SIZE))
    : Math.max(1, Math.ceil(totalCount / pageSize))

  const visibleInputDefs = useMemo(() => {
    const defs = selectedTab?.inputs ?? []
    if (viewSettings.visibleInputs === null) return defs
    const allow = new Set(viewSettings.visibleInputs)
    return defs.filter((d) => allow.has(d.key))
  }, [selectedTab?.inputs, viewSettings.visibleInputs])

  const allOutputKeys = useMemo(() => {
    const defKeys = (selectedTab?.outputs ?? []).map((o) => o.key)
    const overallKeys = overallStats ? Object.keys(overallStats.outputs || {}) : []
    const itemKeys = items.flatMap((r) => Object.keys(r.outputs || {}))
    return Array.from(new Set([...defKeys, ...overallKeys, ...itemKeys]))
  }, [selectedTab?.outputs, overallStats, items])

  const visibleOutputKeys = useMemo(() => {
    if (viewSettings.visibleOutputs === null) return allOutputKeys
    const allow = new Set(viewSettings.visibleOutputs)
    return allOutputKeys.filter((k) => allow.has(k))
  }, [allOutputKeys, viewSettings.visibleOutputs])

  const showHourCol = hourMode !== 'disabled' && viewSettings.visibleMeta.hour
  const showLineCol = lineMode !== 'disabled' && viewSettings.visibleMeta.line
  const showContractorCol = contractorMode !== 'disabled' && viewSettings.visibleMeta.contractor

  const sorted = items

  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({})

  interface DayAggregatedOutput {
    source: 'output' | 'input'
    key: string
    name: string
    unit: string
    mode: AggregationMode
    modeLabel: string
    value: number
    count: number
  }

  interface DayRecordGroup {
    date: string
    dateFormatted: string
    recordCount: number
    singleHour: string
    aggregatedOutputs: DayAggregatedOutput[]
    lineNames: string[]
    contractorNames: string[]
    errorCount: number
  }

  const computeAggListFromBuckets = useCallback((
    outBuckets: Record<string, AggStatBucket> | undefined,
    inBuckets: Record<string, AggStatBucket> | undefined,
  ): DayAggregatedOutput[] => {
    const outputDefs = selectedTab?.outputs ?? []
    const numericInputDefs = (selectedTab?.inputs ?? []).filter((i) => i.input_type === 'number')
    const outKeys = Array.from(new Set([
      ...outputDefs.map((o) => o.key),
      ...Object.keys(outBuckets || {}),
    ]))

    const aggList: DayAggregatedOutput[] = []

    for (const k of outKeys) {
      const st = outBuckets?.[k]
      if (!st || st.count === 0) continue
      const def = outputDefs.find((o) => o.key === k)
      const name = def?.name || tabOutputLabel(selectedTab, k)
      const unit = def?.unit || ''
      const mode = customAggModes[k] || getDefaultAggMode(k, name, unit)
      if (mode === 'none') continue

      aggList.push({
        source: 'output',
        key: k,
        name,
        unit,
        mode,
        modeLabel: AGGREGATION_MODES.find((m) => m.key === mode)?.shortLabel || 'مجموع',
        value: round2(st[mode]),
        count: st.count,
      })
    }

    for (const inp of numericInputDefs) {
      const mode = viewSettings.inputAggModes[inp.key] || 'none'
      if (mode === 'none') continue
      const st = inBuckets?.[inp.key]
      if (!st || st.count === 0) continue

      aggList.push({
        source: 'input',
        key: inp.key,
        name: inp.name,
        unit: inp.unit || '',
        mode,
        modeLabel: AGGREGATION_MODES.find((m) => m.key === mode)?.shortLabel || 'مجموع',
        value: round2(st[mode]),
        count: st.count,
      })
    }

    return aggList
  }, [selectedTab, customAggModes, viewSettings.inputAggModes])

  const pageSummaryStats = useMemo(
    () => (overallStats ? computeAggListFromBuckets(overallStats.outputs, overallStats.inputs) : []),
    [computeAggListFromBuckets, overallStats],
  )

  const groupedByDay = useMemo<DayRecordGroup[]>(() => {
    return dailyGroupsRaw.map((d) => ({
      date: d.date,
      dateFormatted: formatDate(d.date),
      recordCount: d.record_count,
      singleHour: d.single_hour || '',
      aggregatedOutputs: computeAggListFromBuckets(d.outputs, d.inputs),
      lineNames: d.line_names || [],
      contractorNames: d.contractor_names || [],
      errorCount: d.error_count || 0,
    }))
  }, [dailyGroupsRaw, computeAggListFromBuckets])

  const isDateExpanded = useCallback((d: string, index: number) => {
    if (expandedDates[d] !== undefined) return expandedDates[d]
    if (debouncedSearch) return index < 5
    if (viewSettings.defaultExpand === 'all_closed') return false
    if (viewSettings.defaultExpand === 'first_open') return index === 0
    return true
  }, [expandedDates, viewSettings.defaultExpand, debouncedSearch])

  const toggleDate = (d: string, index: number) => {
    const currentlyOpen = isDateExpanded(d, index)
    const nextOpen = !currentlyOpen
    setExpandedDates((prev) => ({ ...prev, [d]: nextOpen }))
    if (nextOpen && !dayChildren[d]) {
      loadDayChildren(d, 1)
    }
  }

  const allExpanded = useMemo(() => {
    if (groupedByDay.length === 0) return false
    return groupedByDay.every((g, idx) => isDateExpanded(g.date, idx))
  }, [groupedByDay, isDateExpanded])

  const toggleAllDates = () => {
    const nextVal = !allExpanded
    const next: Record<string, boolean> = {}
    groupedByDay.forEach((g) => { next[g.date] = nextVal })
    setExpandedDates(next)
    if (nextVal) {
      groupedByDay.slice(0, 8).forEach((g) => {
        if (!dayChildren[g.date]) loadDayChildren(g.date, 1)
      })
    }
  }

  const parentOfTab = useMemo(
    () =>
      selectedTab?.parent
        ? (selectedFactory?.parent_tabs ?? []).find((p) => p.id === selectedTab.parent) ?? null
        : null,
    [selectedTab, selectedFactory],
  )

  if (parentOfTab && !parentOfTab.is_active) {
    const msg =
      parentOfTab.disabled_message?.trim() ||
      'شما دسترسی مجاز به این بخش را ندارید. جهت خرید و فعال‌سازی این بخش با پشتیبانی تماس بگیرید.'
    return (
      <div className="card mx-auto mt-6 max-w-xl border-2 border-[#c92127]/25 p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#c92127]/10 text-[#c92127]">
          <Lock className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-black text-[#c92127]">
          بخش «{parentOfTab.name}» غیرفعال است
        </h2>
        <p className="mt-3 whitespace-pre-line text-sm font-bold leading-relaxed text-[#0f1821] dark:text-slate-200">
          {msg}
        </p>
      </div>
    )
  }

  return (
    <div className="animate-fade-in space-y-5">
      <div className="card relative z-20 p-5 sm:p-6">
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#c92127] text-white shadow-sm">
              {(() => {
                const HeaderIcon = tabIcon(selectedTab?.icon)
                return <HeaderIcon className="h-6 w-6 text-white" />
              })()}
            </div>
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-black tracking-tight text-[#0f1821] dark:text-white sm:text-xl">
                <span>{selectedTab?.name ?? 'تب کارخانه'}</span>
                <span className="chip !text-xs font-extrabold">
                  {selectedFactory?.name ?? '—'}
                </span>
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="chip">
                  <Activity className="h-3.5 w-3.5 text-[#c92127]" />
                  {formatNumber(totalRecordsCount)} رکورد ({formatNumber(totalCount)} روز)
                </span>
                {selectedTab && (
                  <span className="chip font-mono !text-[11px]">
                    {selectedTab.key}
                  </span>
                )}
                <span className="chip">
                  {isDaily ? 'ثبت روزانه' : 'ثبت بازه‌ای'}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            <div className="relative">
              <button
                className="btn-outline !h-9 !px-3.5 !text-xs font-extrabold"
                onClick={() => setShowExportMenu(v => !v)}
                disabled={!canExport || exporting !== null || loading}
              >
                {exporting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#0f1821] border-t-transparent dark:border-white" /> : <Download className="h-4 w-4" />} خروجی <span className="hidden opacity-75 sm:inline">({totalRecordsCount})</span> <ChevronDown className={`h-3.5 w-3.5 opacity-70 transition ${showExportMenu ? 'rotate-180' : ''}`} />
              </button>
              {showExportMenu && (
                <div className="absolute left-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white p-1.5 shadow-modal text-[#0f1821] dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  <div className="px-3 py-2 text-[11px] font-bold text-slate-400">خروجی گزارش (بر اساس فیلتر فعلی)</div>
                  <button onClick={openCustomPdfBuilder} className="flex w-full items-center gap-2.5 rounded-xl bg-[#fae8ce]/60 px-3 py-2 text-xs font-black text-[#c92127] hover:bg-[#fae8ce] dark:bg-amber-950/30 dark:text-[#efa73f]">
                    <FileText className="h-4 w-4 text-[#c92127]" /> ساخت گزارش رسمی PDF (قابل تنظیم)
                  </button>
                  <button onClick={() => handleExport('pdf')} className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileText className="h-4 w-4 text-[#c92127]" /> PDF سریع
                  </button>
                  <button onClick={() => handleExport('xlsx')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Excel (XLSX)
                  </button>
                  <button onClick={() => handleExport('csv')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileJson className="h-4 w-4 text-[#efa73f]" /> CSV
                  </button>
                  <button onClick={() => handleExport('docx')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileText className="h-4 w-4 text-sky-600" /> Word (DOCX)
                  </button>
                  <div className="h-px bg-slate-100 dark:bg-slate-800" />
                  <button onClick={() => handleExport('html')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Globe className="h-4 w-4 text-sky-600" /> HTML
                  </button>
                  <button onClick={() => handleExport('json')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileJson className="h-4 w-4 text-violet-600" /> JSON
                  </button>
                </div>
              )}
              {showExportMenu && <button className="fixed inset-0 z-40" aria-hidden onClick={() => setShowExportMenu(false)} tabIndex={-1} />}
            </div>
            {tab === 'records' && canEdit && selectedTab && (
              <button
                className="btn-secondary !h-9 !px-3.5 !text-xs font-bold shadow-sm"
                onClick={() => {
                  setRecomputeMode(selectedRecordIds.length > 0 ? 'selected' : 'range')
                  setRecomputeDateFrom(filters.date_from || '')
                  setRecomputeDateTo(filters.date_to || '')
                  setRecomputeOpen(true)
                }}
                title="بازخوانی و بروزرسانی خروجی رکوردها"
              >
                <RefreshCw className="h-4 w-4" />
                بروزرسانی
                {selectedRecordIds.length > 0 && (
                  <span className="mr-1 rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {formatNumber(selectedRecordIds.length)}
                  </span>
                )}
              </button>
            )}
            {tab === 'records' && (canDelete || canBulk || canManage) && selectedTab && (
              <button
                type="button"
                className="btn-secondary !h-9 !px-3.5 !text-xs font-bold shadow-sm"
                onClick={() => setBulkBatchesOpen(true)}
              >
                <History className="h-4 w-4" />
                سوابق ورود گروهی
              </button>
            )}
            {tab === 'records' && (canBulk || canManage) && selectedTab && (
              <button
                className="btn-secondary !h-9 !px-3.5 !text-xs font-bold shadow-sm"
                onClick={() => setBulkModalOpen(true)}
              >
                <TableProperties className="h-4 w-4" />
                ورود گروهی رکوردها
              </button>
            )}
            {tab === 'records' && canCreate && selectedTab && (
              <button className="btn-primary !h-9 !px-4 !text-xs font-bold shadow-brand-glow" onClick={openCreate}>
                <Plus className="h-4 w-4" /> ثبت رکورد جدید
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="tab-pill-bar w-full">
        {canViewRecords && (
          <button
            onClick={() => setTab('records')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'records' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <ListChecks className="h-4 w-4" /> ثبت و مدیریت رکوردها
          </button>
        )}
        {canViewReports && (
          <button
            onClick={() => setTab('report')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'report' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <BarChart3 className="h-4 w-4" /> گزارش و نمودار تحلیلی
          </button>
        )}
        {canDesignWidgets && (
          <button
            onClick={() => setTab('widgets')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'widgets' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <LayoutDashboard className="h-4 w-4" /> طراحی گزارش و ویجت‌ها
          </button>
        )}
        {canManage && (
          <button
            onClick={() => setTab('settings')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'settings' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <Settings2 className="h-4 w-4" /> تنظیمات تب و فرمول‌ها
          </button>
        )}
      </div>

      {tab === 'widgets' && selectedTab && canDesignWidgets ? (
        <Suspense fallback={<TableSkeleton rows={5} />}>
          <ReportBuilderPanel tab={selectedTab} />
        </Suspense>
      ) : tab === 'settings' && selectedTab && canManage ? (
        <div className="space-y-4">
          {canDesignWidgets && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50/60 p-3 text-xs text-brand-900 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-brand-200">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <span>قصد ایجاد یا ویرایش ویجت‌های تحلیلی، KPIها و نمودارهای این تب را دارید؟</span>
              </div>
              <button
                type="button"
                onClick={() => setTab('widgets')}
                className="btn-primary !h-7 !px-3 text-xs font-bold flex items-center gap-1"
              >
                <span>رفتن به طراحی گزارش و ویجت‌ها</span>
                <ChevronDown className="h-3.5 w-3.5 -rotate-90" />
              </button>
            </div>
          )}
          <Suspense fallback={<TableSkeleton rows={5} />}>
            <TabSettingsPanel
              tabId={selectedTab.id}
              onChanged={() => {
                invalidateFactoryTabSchema(selectedTab.id)
                lastReportKeyRef.current = ''
                reload()
              }}
            />
          </Suspense>
        </div>
      ) : !selectedTab ? (
        <EmptyState
          icon={<Layers className="h-10 w-10" />}
          title="این تب یافت نشد"
          description="این تب برای کارخانه فعلی تعریف نشده یا غیرفعال است."
        />
      ) : !canViewTab ? (
        <EmptyState
          icon={<Lock className="h-10 w-10 text-rose-500" />}
          title="عدم دسترسی به این تب"
          description="شما مجوز مشاهده یا مدیریت این تب کارخانه را ندارید. از مدیر سیستم بخواهید دسترسی این تب را برای نقش یا حساب شما فعال کند."
        />
      ) : (
        <>
          <div className="card flex flex-wrap items-end gap-3 p-4">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-600 dark:text-slate-300"><Filter className="h-4 w-4" /> فیلترها</div>
            {lineMode !== 'disabled' && (
              <div className="min-w-[150px] flex-1">
                <label className="label">خط</label>
                <select className="input" value={filters.line ?? ''} onChange={(e) => setFilter('line', e.target.value)}>
                  <option value="">همه خطوط</option>
                  {selectedFactory?.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
            )}
            {contractorMode !== 'disabled' && (
              <div className="min-w-[140px]">
                <label className="label">پیمانکار</label>
                <select className="input" value={filters.contractor ?? ''} onChange={(e) => setFilter('contractor', e.target.value)}>
                  <option value="">همه پیمانکاران</option>
                  {selectedFactory?.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <div className="min-w-[130px]"><label className="label">از تاریخ</label><JalaliDateInput value={filters.date_from ?? ''} onChange={(iso) => setFilter('date_from', iso)} /></div>
            <div className="min-w-[130px]"><label className="label">تا تاریخ</label><JalaliDateInput value={filters.date_to ?? ''} onChange={(iso) => setFilter('date_to', iso)} /></div>
            <button className="btn-ghost" onClick={() => { setFilters({}); setPage(1) }}><X className="h-4 w-4" /> نمایش همه</button>
            <JalaliQuickRangeBar
              dateFrom={filters.date_from}
              dateTo={filters.date_to}
              onChangeRange={(df, dt) => {
                setFilters((prev) => ({ ...prev, date_from: df, date_to: dt }))
                setPage(1)
              }}
              onResetAll={() => {
                setFilters((prev) => {
                  const next = { ...prev }
                  delete next.date_from
                  delete next.date_to
                  return next
                })
                setPage(1)
              }}
            />
          </div>

          {tab === 'report' ? (
            <div className="space-y-3">
              <div className="card flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-ink-500 dark:text-slate-400">گزارش تب:</span>
                  {reports.length === 0 ? (
                    <span className="text-xs text-slate-400">هنوز گزارشی ایجاد نشده</span>
                  ) : (
                    reports.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => setReportId(String(r.id))}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          reportId === String(r.id)
                            ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-300 dark:bg-brand-950/40 dark:text-brand-300'
                            : 'bg-ink-50 text-ink-500 hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-400'
                        }`}
                      >
                        {r.name}{r.is_default ? ' (پیش‌فرض)' : ''}
                      </button>
                    ))
                  )}
                </div>
                {canDesignWidgets && (
                  <button
                    type="button"
                    onClick={() => setTab('widgets')}
                    className="btn-secondary !h-8 !px-3 text-xs font-bold flex items-center gap-1.5 shadow-2xs"
                    title="افزودن ویجت جدید یا ویرایش ویجت‌های این گزارش"
                  >
                    <Plus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span>افزودن و مدیریت ویجت‌ها</span>
                  </button>
                )}
              </div>
              {loadingReport ? (
                <TableSkeleton columns={6} />
              ) : !reportId ? (
                <EmptyState
                  icon={<BarChart3 className="h-10 w-10 text-brand-500" />}
                  title="گزارشی ثبت نشده است"
                  action={
                    canDesignWidgets ? (
                      <button
                        className="btn-primary mt-3 !h-9 !px-4 text-xs font-bold flex items-center gap-1.5 shadow-brand-glow"
                        onClick={() => setTab('widgets')}
                      >
                        <Plus className="h-4 w-4" />
                        <span>طراحی گزارش</span>
                      </button>
                    ) : undefined
                  }
                />
              ) : runData ? (
                <TabReportPanel
                  run={runData}
                  tab={selectedTab}
                  onManageWidgets={canDesignWidgets ? () => setTab('widgets') : undefined}
                />
              ) : null}
            </div>
          ) : (
            <>
              {error && <ErrorBanner message={error} onRetry={load} />}
              {loading && !hasLoadedOnce && !debouncedSearch && !searchQuery ? (
                <TableSkeleton columns={6} />
              ) : (viewSettings.viewMode === 'flat' ? sorted.length === 0 : groupedByDay.length === 0) && !debouncedSearch && !searchQuery && !loading ? (
                <EmptyState
                  icon={<Layers className="h-10 w-10" />}
                  title="رکوردی یافت نشد"
                  description="برای این فیلترها رکوردی ثبت نشده است."
                  action={canCreate ? <button className="btn-primary mt-2" onClick={openCreate}><Plus className="h-4 w-4" /> ثبت اولین رکورد</button> : undefined}
                />
              ) : (
                <div className="space-y-3">
                  {/* نوار خلاصه آماری بالای جدول */}
                  {viewSettings.showTopSummaryBar && pageSummaryStats.length > 0 && totalRecordsCount > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                      {pageSummaryStats.map((stat) => (
                        <button
                          key={`${stat.source}:${stat.key}`}
                          type="button"
                          onClick={() => cycleAggMode(stat.source, stat.key, stat.name)}
                          title={`حالت محاسبه: ${stat.modeLabel} (${stat.name}) — برای تغییر حالت کلیک کنید`}
                          className={`group flex flex-col justify-between rounded-2xl border px-3.5 py-2.5 text-right transition hover:shadow-xs cursor-pointer ${
                            stat.source === 'input'
                              ? 'border-sky-200 bg-sky-50/60 hover:border-sky-400 dark:border-sky-900/50 dark:bg-sky-950/20'
                              : 'border-brand-200 bg-white hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            <span className="truncate">{stat.name}</span>
                            <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] ${
                              stat.source === 'input'
                                ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300'
                                : 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                            }`}>
                              {stat.modeLabel}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1">
                            <span className="text-sm font-black text-ink-900 dark:text-white">
                              {formatNumber(stat.value, 2)}
                            </span>
                            {stat.unit && (
                              <span className="text-[10px] font-semibold text-slate-400">{stat.unit}</span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="card overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between border-b border-ink-100 bg-ink-50/50 px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/40 gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {/* سوییچر سریع حالت نمایش */}
                        <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5 dark:bg-slate-800">
                          <button
                            type="button"
                            onClick={() => updateViewSettings((p) => ({ ...p, viewMode: 'grouped' }))}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                              viewSettings.viewMode === 'grouped'
                                ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-700 dark:text-brand-300'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                            }`}
                          >
                            <LayoutList className="h-3.5 w-3.5" />
                            <span>روزانه</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => updateViewSettings((p) => ({ ...p, viewMode: 'flat' }))}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                              viewSettings.viewMode === 'flat'
                                ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-700 dark:text-brand-300'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                            }`}
                          >
                            <Table2 className="h-3.5 w-3.5" />
                            <span>جدول کامل</span>
                          </button>
                        </div>

                        <span className="badge bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {viewSettings.viewMode === 'grouped'
                            ? `${formatNumber(groupedByDay.length)} روز • ${formatNumber(totalRecordsCount)} رکورد`
                            : `${formatNumber(sorted.length)} از ${formatNumber(totalRecordsCount)} رکورد`}
                        </span>

                        {canSelect && totalRecordsCount > 0 && (
                          <button
                            type="button"
                            disabled={selectingAllMatching}
                            onClick={handleSelectAllMatching}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition ${
                              selectedRecordIds.length > 0 && selectedRecordIds.length >= totalRecordsCount
                                ? 'border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-300'
                                : 'border-ink-200 bg-white text-ink-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                            }`}
                          >
                            {selectingAllMatching ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckSquare className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {selectedRecordIds.length > 0 && selectedRecordIds.length >= totalRecordsCount
                                ? 'لغو انتخاب همه'
                                : `انتخاب همه (${formatNumber(totalRecordsCount)})`}
                            </span>
                          </button>
                        )}

                        {viewSettings.showSearchBox && (
                          <div className="relative flex flex-wrap items-center gap-1.5">
                            <select
                              value={searchField}
                              onChange={(e) => {
                                setSearchField(e.target.value)
                                setPage(1)
                              }}
                              title="محدوده ستون جستجو"
                              className="h-8 rounded-lg border border-ink-200 bg-white px-2 text-[11px] font-semibold text-ink-700 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <option value="all">همه ستون‌ها</option>
                              <option value="meta.date">تاریخ (شمسی/میلادی)</option>
                              {lineMode !== 'disabled' && <option value="meta.line">خط تولید</option>}
                              {contractorMode !== 'disabled' && <option value="meta.contractor">پیمانکار</option>}
                              {hourMode !== 'disabled' && <option value="meta.hour">ساعت</option>}
                              <option value="meta.note">توضیحات</option>
                              {(selectedTab?.inputs ?? []).map((inp) => (
                                <option key={`in.${inp.key}`} value={`in.${inp.key}`}>
                                  ورودی: {inp.name}
                                </option>
                              ))}
                              {(selectedTab?.outputs ?? []).map((out) => (
                                <option key={`out.${out.key}`} value={`out.${out.key}`}>
                                  خروجی: {out.name}
                                </option>
                              ))}
                            </select>

                            <div className="relative">
                              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    setPage(1)
                                    setDebouncedSearch(searchQuery.trim())
                                  } else if (e.key === 'Escape') {
                                    setSearchQuery('')
                                    setDebouncedSearch('')
                                    setPage(1)
                                  }
                                }}
                                placeholder="جستجو در ردیف‌ها (متن، تاریخ، >عدد، چند کلمه)..."
                                className="h-8 w-56 rounded-lg border border-ink-200 bg-white pr-8 pl-12 text-xs outline-none transition focus:w-72 focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              <div className="absolute left-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-500" />}
                                {searchQuery && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSearchQuery('')
                                      setDebouncedSearch('')
                                      setPage(1)
                                    }}
                                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                                    title="پاک کردن جستجو (Esc)"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setSearchHelpOpen((v) => !v)}
                              className={`rounded-lg p-1.5 transition ${
                                searchHelpOpen
                                  ? 'bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                                  : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800'
                              }`}
                              title="راهنمای جستجوی پیشرفته"
                            >
                              <HelpCircle className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {canViewSettings && (
                          <button
                            type="button"
                            className="btn-secondary !h-7 !px-2.5 text-xs font-semibold flex items-center gap-1.5"
                            onClick={() => setViewSettingsOpen(true)}
                            title="تنظیم ستون‌های قابل نمایش، فیلدهای خلاصه، تعداد رکورد در صفحه و نحوه نمایش"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                            <span>تنظیمات نمایش و خلاصه</span>
                          </button>
                        )}
                        {viewSettings.viewMode === 'grouped' && (
                          <button
                            type="button"
                            className="btn-ghost !h-7 !px-2.5 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-slate-800"
                            onClick={toggleAllDates}
                          >
                            {allExpanded ? 'بستن همه روزها' : 'باز کردن همه روزها'}
                          </button>
                        )}
                      </div>
                    </div>

                    {searchHelpOpen && (
                      <div className="border-b border-brand-200 bg-brand-50/60 px-4 py-2.5 text-[11px] text-ink-700 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-slate-300">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span><b>چند کلمه هم‌زمان:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">فکی خط ۱</code></span>
                            <span><b>تاریخ شمسی/ماه/روز:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">1405/09</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">آذر</code></span>
                            <span><b>مقایسه عددی:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">&gt;100</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">10..50</code></span>
                            <span><b>فیلدمحور:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">خط:۱</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">توقف&gt;2</code></span>
                            <span><b>عبارت دقیق:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">"خرابی خود دستگاه"</code></span>
                          </div>
                          <button type="button" onClick={() => setSearchHelpOpen(false)} className="text-slate-400 hover:text-slate-700">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {debouncedSearch && (filters.date_from || filters.date_to || filters.line || filters.contractor) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/70 px-4 py-2 text-[11px] text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/25 dark:text-amber-200">
                        <span>
                          نتایج جستجو برای «<b>{debouncedSearch}</b>» فقط در محدوده فیلتر فعلی (تاریخ/خط/پیمانکار) نمایش داده می‌شوند ({formatNumber(totalRecordsCount)} رکورد).
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setFilters({})
                            setPage(1)
                          }}
                          className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                        >
                          جستجو در کل تاریخ‌ها و خطوط
                        </button>
                      </div>
                    )}

                    {canSelect && selectedRecordIds.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-200 bg-brand-50/80 px-4 py-2 text-xs dark:border-brand-900/40 dark:bg-brand-950/30">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-brand-800 dark:text-brand-200">
                            {formatNumber(selectedRecordIds.length)} رکورد انتخاب شده
                          </span>
                          {totalRecordsCount > selectedRecordIds.length && (
                            <button
                              type="button"
                              disabled={selectingAllMatching}
                              onClick={handleSelectAllMatching}
                              className="rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-bold text-brand-700 ring-1 ring-brand-200 transition hover:bg-white dark:bg-slate-900 dark:text-brand-300 dark:ring-brand-800"
                            >
                              {selectingAllMatching
                                ? 'در حال انتخاب...'
                                : `انتخاب همه ${formatNumber(totalRecordsCount)} رکورد این بازه`}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setRecomputeMode('selected')
                                setRecomputeDateFrom(filters.date_from || '')
                                setRecomputeDateTo(filters.date_to || '')
                                setRecomputeOpen(true)
                              }}
                              className="btn-primary !h-7 !px-3 !text-[11px] font-bold"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              بروزرسانی انتخاب‌شده‌ها
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setBulkDeleteConfirmOpen(true)}
                              className="btn-danger !h-7 !px-3 !text-[11px] font-bold"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              حذف انتخاب‌شده‌ها ({formatNumber(selectedRecordIds.length)})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedRecordIds([])}
                            className="btn-ghost !h-7 !px-2.5 !text-[11px]"
                          >
                            لغو انتخاب
                          </button>
                        </div>
                      </div>
                    )}

                    {loading && (viewSettings.viewMode === 'flat' ? sorted.length === 0 : groupedByDay.length === 0) ? (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-brand-600" />
                        در حال جستجو و دریافت اطلاعات...
                      </div>
                    ) : (viewSettings.viewMode === 'flat' ? sorted.length === 0 : groupedByDay.length === 0) ? (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        هیچ رکوردی با عبارت «{debouncedSearch || searchQuery}» مطابقت ندارد.
                      </div>
                    ) : viewSettings.viewMode === 'flat' ? (
                      /* حالت جدول کامل ستونی (مشابه اکسل) */
                      <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-60' : ''}`}>
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                              {canSelect && (
                                <th className="w-9 px-3 py-3 text-center">
                                  <input
                                    type="checkbox"
                                    className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                                    checked={sorted.length > 0 && sorted.every((r) => selectedRecordIds.includes(r.id))}
                                    onChange={(e) => {
                                      const pageIds = sorted.map((r) => r.id)
                                      if (e.target.checked) {
                                        setSelectedRecordIds((prev) => Array.from(new Set([...prev, ...pageIds])))
                                      } else {
                                        const pageSet = new Set(pageIds)
                                        setSelectedRecordIds((prev) => prev.filter((id) => !pageSet.has(id)))
                                      }
                                    }}
                                    title="انتخاب این صفحه"
                                  />
                                </th>
                              )}
                              <th className="px-3 py-3 font-semibold whitespace-nowrap">#</th>
                              <th className="px-3 py-3 font-semibold whitespace-nowrap">{isDaily ? 'تاریخ' : 'بازه تاریخ'}</th>
                              {showHourCol && <th className="px-3 py-3 font-semibold whitespace-nowrap">ساعت</th>}
                              {showLineCol && <th className="px-3 py-3 font-semibold whitespace-nowrap">خط تولید</th>}
                              {showContractorCol && <th className="px-3 py-3 font-semibold whitespace-nowrap">پیمانکار</th>}
                              {visibleInputDefs.map((inp) => (
                                <th key={inp.key} className="px-3 py-3 font-semibold whitespace-nowrap">
                                  {inp.name}
                                  {inp.unit ? <span className="mr-1 text-[10px] text-slate-400">({inp.unit})</span> : null}
                                </th>
                              ))}
                              {visibleOutputKeys.map((k) => (
                                <th key={k} className="px-3 py-3 font-semibold whitespace-nowrap text-brand-700 dark:text-brand-300">
                                  {tabOutputLabel(selectedTab, k)}
                                </th>
                              ))}
                              {viewSettings.showNoteInRow && (
                                <th className="px-3 py-3 font-semibold whitespace-nowrap">توضیحات</th>
                              )}
                              <th className="px-3 py-3 font-semibold text-center whitespace-nowrap">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
                            {sorted.map((p, idx) => (
                              <tr
                                key={p.id}
                                className="bg-white/80 transition hover:bg-brand-50/30 dark:bg-slate-900/60 dark:hover:bg-slate-800/50"
                              >
                                {canSelect && (
                                  <td className="w-9 px-3 py-2.5 text-center">
                                    <input
                                      type="checkbox"
                                      className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                                      checked={selectedRecordIds.includes(p.id)}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedRecordIds((prev) => (prev.includes(p.id) ? prev : [...prev, p.id]))
                                        } else {
                                          setSelectedRecordIds((prev) => prev.filter((id) => id !== p.id))
                                        }
                                      }}
                                    />
                                  </td>
                                )}
                                <td className="px-3 py-2.5 text-[11px] font-bold text-slate-400 whitespace-nowrap">
                                  {(page - 1) * FLAT_PAGE_SIZE + idx + 1}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-xs font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap" dir="ltr">
                                  {isDaily ? formatDate(p.date_from) : `${formatDate(p.date_from)} تا ${formatDate(p.date_to)}`}
                                </td>
                                {showHourCol && (
                                  <td className="px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap" dir="ltr">
                                    {(p.hour || '').slice(0, 5) || '—'}
                                  </td>
                                )}
                                {showLineCol && (
                                  <td className="px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    <HighlightText text={p.line?.name ?? '—'} query={debouncedSearch} />
                                  </td>
                                )}
                                {showContractorCol && (
                                  <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    <HighlightText text={p.contractor?.name ?? '—'} query={debouncedSearch} />
                                  </td>
                                )}
                                {visibleInputDefs.map((inp) => {
                                  const raw = p.inputs?.[inp.key]
                                  const hasVal = raw !== undefined && raw !== null && raw !== ''
                                  return (
                                    <td key={inp.key} className="px-3 py-2.5 text-xs text-ink-700 dark:text-slate-200 whitespace-nowrap">
                                      {!hasVal ? (
                                        <span className="text-slate-300 dark:text-slate-600">—</span>
                                      ) : inp.input_type === 'number' && !isNaN(Number(raw)) ? (
                                        <span className="font-semibold"><HighlightText text={formatNumber(Number(raw), 2)} query={debouncedSearch} /></span>
                                      ) : (
                                        <span><HighlightText text={String(raw)} query={debouncedSearch} /></span>
                                      )}
                                    </td>
                                  )
                                })}
                                {visibleOutputKeys.map((k) => {
                                  const v = p.outputs?.[k]
                                  const outDef = selectedTab?.outputs?.find((o) => o.key === k)
                                  const isErrStr =
                                    typeof v === 'string' &&
                                    (outDef?.conditions?.on_error === 'store_error' || v.startsWith('خطا'))
                                  return (
                                    <td key={k} className="px-3 py-2.5 text-xs whitespace-nowrap">
                                      {v === undefined || v === null || v === '' ? (
                                        <span className="text-slate-300 dark:text-slate-600">—</span>
                                      ) : typeof v === 'string' ? (
                                        <span
                                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                            isErrStr
                                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                          }`}
                                          title={v}
                                        >
                                          {v}
                                        </span>
                                      ) : (
                                        <span className="font-bold text-brand-700 dark:text-brand-300">
                                          {formatNumber(v, 2)}
                                        </span>
                                      )}
                                    </td>
                                  )
                                })}
                                {viewSettings.showNoteInRow && (
                                  <td className="max-w-[220px] truncate px-3 py-2.5 text-xs text-ink-500 dark:text-slate-400" title={p.note || ''}>
                                    <HighlightText text={p.note || '—'} query={debouncedSearch} />
                                  </td>
                                )}
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="flex items-center justify-center gap-1">
                                    {canEdit && (
                                      <button
                                        className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-slate-800"
                                        onClick={() => openEdit(p)}
                                        title="ویرایش این رکورد"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button
                                        className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                                        onClick={() => setConfirmId(p.id)}
                                        title="حذف این رکورد"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    )}
                                    {!canEdit && !canDelete && <span className="text-xs text-slate-400">—</span>}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      /* حالت دسته‌بندی‌شده بر اساس روز */
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                              <th className="px-4 py-3 font-semibold">{isDaily ? 'تاریخ (روز)' : 'بازه تاریخ'}</th>
                              {showHourCol && <th className="px-4 py-3 font-semibold">ساعت</th>}
                              {showLineCol && <th className="px-4 py-3 font-semibold">خط تولید</th>}
                              {showContractorCol && <th className="px-4 py-3 font-semibold">پیمانکار</th>}
                              <th className="px-4 py-3 font-semibold">فیلدها و خلاصه (روز / رکورد)</th>
                              <th className="px-4 py-3 font-semibold text-center">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
                            {groupedByDay.map((g, gIdx) => {
                              const isExpanded = isDateExpanded(g.date, gIdx)
                              const hasMultiple = g.recordCount > 1
                              const dayState = dayChildren[g.date]
                              const dayRows = dayState?.items ?? []
                              const dayTotal = dayState?.count ?? g.recordCount
                              const dayPage = dayState?.page ?? 1
                              const dayTotalPages = Math.max(1, Math.ceil(dayTotal / DAY_CHILD_PAGE_SIZE))
                              const colSpanAll =
                                3 +
                                (showHourCol ? 1 : 0) +
                                (showLineCol ? 1 : 0) +
                                (showContractorCol ? 1 : 0)
                              return (
                                <Fragment key={g.date}>
                                  {/* ردیف خلاصه روز */}
                                  <tr
                                    className="group cursor-pointer bg-slate-50/90 font-medium transition hover:bg-brand-50/40 dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                    onClick={() => toggleDate(g.date, gIdx)}
                                  >
                                    <td className="px-4 py-3 text-ink-800 dark:text-slate-100">
                                      <div className="flex items-center gap-2">
                                        {canSelect && (
                                          <span
                                            className="inline-flex items-center"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            {selectingDayDate === g.date ? (
                                              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                                            ) : (
                                              <input
                                                type="checkbox"
                                                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                                                checked={
                                                  (selectedRecordIds.length > 0 && selectedRecordIds.length >= totalRecordsCount) ||
                                                  (dayRows.length > 0 &&
                                                    dayRows.length === dayTotal &&
                                                    dayRows.every((r) => selectedRecordIds.includes(r.id)))
                                                }
                                                onChange={() => handleToggleDaySelection(g.date)}
                                                title="انتخاب رکوردهای این روز"
                                              />
                                            )}
                                          </span>
                                        )}
                                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white text-ink-600 shadow-xs transition group-hover:bg-brand-100 group-hover:text-brand-700 dark:bg-slate-700 dark:text-slate-200">
                                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                        </span>
                                        <div>
                                          <span className="font-bold">{formatDateWithWeekday(g.date)}</span>
                                          <span className={`mr-2 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                            hasMultiple
                                              ? 'bg-brand-100 text-brand-800 dark:bg-brand-950/60 dark:text-brand-300'
                                              : 'bg-slate-200/70 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                          }`}>
                                            {formatNumber(g.recordCount)} رکورد
                                          </span>
                                        </div>
                                      </div>
                                    </td>
                                    {showHourCol && (
                                      <td className="px-4 py-3 text-xs text-ink-500 dark:text-slate-400">
                                        {hasMultiple
                                          ? `${formatNumber(g.recordCount)} نوبت ثبت`
                                          : g.singleHour || '—'}
                                      </td>
                                    )}
                                    {showLineCol && (
                                      <td className="px-4 py-3 text-xs text-ink-600 dark:text-slate-300">
                                        {g.lineNames.length ? g.lineNames.join('، ') : '—'}
                                      </td>
                                    )}
                                    {showContractorCol && (
                                      <td className="px-4 py-3 text-xs text-ink-500 dark:text-slate-400">
                                        {g.contractorNames.length ? g.contractorNames.join('، ') : '—'}
                                      </td>
                                    )}
                                    <td className="px-4 py-3">
                                      <div className="flex max-w-[520px] flex-wrap gap-1.5">
                                        {g.aggregatedOutputs.length === 0 && g.errorCount === 0 ? (
                                          <span className="text-xs text-slate-400">—</span>
                                        ) : (
                                          <>
                                            {g.aggregatedOutputs.map((item) => (
                                              <button
                                                key={`${item.source}:${item.key}`}
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  cycleAggMode(item.source, item.key, item.name)
                                                }}
                                                className={`group/chip inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-xs font-medium shadow-2xs transition cursor-pointer ${
                                                  item.source === 'input'
                                                    ? 'border-sky-200 bg-sky-50/70 text-sky-900 hover:border-sky-400 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200'
                                                    : 'border-brand-200 bg-white text-brand-900 hover:border-brand-500 hover:bg-brand-50/70 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-300 dark:hover:border-brand-600 dark:hover:bg-slate-800'
                                                }`}
                                                title={`حالت محاسبه: ${item.modeLabel} (${item.name}) — برای تغییر سریع حالت کلیک کنید`}
                                              >
                                                <span className="text-ink-500 dark:text-slate-400">
                                                  {hasMultiple && (
                                                    <span className={`font-bold ${
                                                      item.source === 'input'
                                                        ? 'text-sky-700 dark:text-sky-300'
                                                        : 'text-brand-700 dark:text-brand-300'
                                                    }`}>
                                                      {item.modeLabel}{' '}
                                                    </span>
                                                  )}
                                                  {item.name}:
                                                </span>
                                                <span className={`font-bold ${
                                                  item.source === 'input'
                                                    ? 'text-sky-700 dark:text-sky-300'
                                                    : 'text-brand-600 dark:text-brand-400'
                                                }`}>
                                                  {formatNumber(item.value, 2)}
                                                </span>
                                                {item.unit && (
                                                  <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                                    {item.unit}
                                                  </span>
                                                )}
                                              </button>
                                            ))}
                                            {g.errorCount > 0 && (
                                              <span className="inline-flex items-center rounded-xl border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                                                {formatNumber(g.errorCount)} رکورد با خطا
                                              </span>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 text-center">
                                      <span className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
                                        {isExpanded ? 'بستن ردیف‌ها' : 'مشاهده ردیف‌ها'}
                                      </span>
                                    </td>
                                  </tr>

                                  {/* ردیف‌های بازشونده فرزند این روز (بارگذاری تنبل ۵۰تایی) */}
                                  {isExpanded && !dayState && (
                                    <tr className="border-b border-ink-100/60 bg-white/70 dark:border-slate-800 dark:bg-slate-900/60">
                                      <td colSpan={colSpanAll} className="px-6 py-3 text-center text-xs">
                                        <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); loadDayChildren(g.date, 1) }}
                                          className="btn-secondary !h-7 !px-3 text-xs font-bold"
                                        >
                                          بارگذاری ردیف‌های این روز ({formatNumber(g.recordCount)} رکورد)
                                        </button>
                                      </td>
                                    </tr>
                                  )}
                                  {isExpanded && dayState?.loading && dayRows.length === 0 && (
                                    <tr className="border-b border-ink-100/60 bg-white/70 dark:border-slate-800 dark:bg-slate-900/60">
                                      <td colSpan={colSpanAll} className="px-6 py-4 text-center text-xs text-slate-500">
                                        <Loader2 className="inline-block h-4 w-4 animate-spin ml-1.5 text-brand-600" />
                                        در حال بارگذاری رکوردهای {formatDate(g.date)}...
                                      </td>
                                    </tr>
                                  )}
                                  {isExpanded && dayRows.map((p, idx) => (
                                    <tr
                                      key={p.id}
                                      className="border-b border-ink-100/60 bg-white/70 transition hover:bg-ink-50/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800/40"
                                    >
                                      <td className="pr-10 pl-4 py-2.5 text-xs text-ink-600 dark:text-slate-300">
                                        <div className="flex items-center gap-2">
                                          {canSelect && (
                                            <input
                                              type="checkbox"
                                              className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer"
                                              checked={selectedRecordIds.includes(p.id)}
                                              onChange={(e) => {
                                                if (e.target.checked) {
                                                  setSelectedRecordIds((prev) => (prev.includes(p.id) ? prev : [...prev, p.id]))
                                                } else {
                                                  setSelectedRecordIds((prev) => prev.filter((id) => id !== p.id))
                                                }
                                              }}
                                            />
                                          )}
                                          <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                                            #{(dayPage - 1) * DAY_CHILD_PAGE_SIZE + idx + 1}
                                          </span>
                                          <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200" dir="ltr">
                                            {isDaily ? formatDate(p.date_from) : `${formatDate(p.date_from)} تا ${formatDate(p.date_to)}`}
                                          </span>
                                          {viewSettings.showNoteInRow && p.note ? (
                                            <span className="text-ink-600 italic text-[11px] dark:text-slate-400">(<HighlightText text={p.note} query={debouncedSearch} />)</span>
                                          ) : null}
                                        </div>
                                      </td>
                                      {showHourCol && (
                                        <td className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300" dir="ltr">
                                          {(p.hour || '').slice(0, 5) || '—'}
                                        </td>
                                      )}
                                      {showLineCol && (
                                        <td className="px-4 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                                          <HighlightText text={p.line?.name ?? '—'} query={debouncedSearch} />
                                        </td>
                                      )}
                                      {showContractorCol && (
                                        <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                                          <HighlightText text={p.contractor?.name ?? '—'} query={debouncedSearch} />
                                        </td>
                                      )}
                                      <td className="px-4 py-2.5">
                                        <div className="flex max-w-[560px] flex-wrap gap-1.5">
                                          {visibleInputDefs.map((inp) => {
                                            const raw = p.inputs?.[inp.key]
                                            if (raw === undefined || raw === null || raw === '') return null
                                            const formatted =
                                              inp.input_type === 'number' && !isNaN(Number(raw))
                                                ? formatNumber(Number(raw), 2)
                                                : String(raw)
                                            return (
                                              <span
                                                key={`in-${inp.key}`}
                                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
                                                title={inp.key}
                                              >
                                                <span className="text-slate-500 dark:text-slate-400">{inp.name}:</span>
                                                <span className="font-semibold text-ink-800 dark:text-slate-100"><HighlightText text={formatted} query={debouncedSearch} /></span>
                                                {inp.unit ? <span className="text-[10px] text-slate-400">{inp.unit}</span> : null}
                                              </span>
                                            )
                                          })}
                                          {visibleOutputKeys.map((k) => {
                                            const v = p.outputs?.[k]
                                            if (v === undefined || v === null || v === '') return null
                                            const outDef = selectedTab?.outputs?.find((o) => o.key === k)
                                            const isErrStr =
                                              typeof v === 'string' &&
                                              (outDef?.conditions?.on_error === 'store_error' || v.startsWith('خطا'))
                                            return typeof v === 'string' ? (
                                              <span
                                                key={`out-${k}`}
                                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${
                                                  isErrStr
                                                    ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300'
                                                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300'
                                                }`}
                                                title={v}
                                              >
                                                {tabOutputLabel(selectedTab, k)}: <span className="font-semibold">{v}</span>
                                              </span>
                                            ) : (
                                              <span key={`out-${k}`} className="chip text-[11px]" title={k}>
                                                {tabOutputLabel(selectedTab, k)}: <span className="font-semibold text-brand-600 dark:text-brand-400">{formatNumber(v, 2)}</span>
                                              </span>
                                            )
                                          })}
                                        </div>
                                        {viewSettings.showLinkedInRow && p.linked_records_detail?.length ? (
                                          <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-amber-700 dark:text-amber-300">
                                            {p.linked_records_detail.map((d) => (
                                              <span key={d.tab_key} className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 dark:border-amber-800 dark:bg-amber-950/30">
                                                {d.tab_name}: {formatDate(d.date_from!)}#{d.record_id}
                                              </span>
                                            ))}
                                          </div>
                                        ) : null}
                                      </td>
                                      <td className="px-4 py-2.5">
                                        <div className="flex items-center justify-center gap-1">
                                          {canEdit && (
                                            <button
                                              className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-slate-800"
                                              onClick={() => openEdit(p)}
                                              title="ویرایش این رکورد"
                                            >
                                              <Pencil className="h-4 w-4" />
                                            </button>
                                          )}
                                          {canDelete && (
                                            <button
                                              className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                                              onClick={() => setConfirmId(p.id)}
                                              title="حذف این رکورد"
                                            >
                                              <Trash2 className="h-4 w-4" />
                                            </button>
                                          )}
                                          {!canEdit && !canDelete && <span className="text-xs text-slate-400">—</span>}
                                        </div>
                                      </td>
                                    </tr>
                                  ))}
                                  {isExpanded && dayState && dayTotal > DAY_CHILD_PAGE_SIZE && (
                                    <tr className="border-b border-ink-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/40">
                                      <td colSpan={colSpanAll} className="px-6 py-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                          <span className="text-slate-500 dark:text-slate-400">
                                            نمایش {(dayPage - 1) * DAY_CHILD_PAGE_SIZE + 1} تا {Math.min(dayPage * DAY_CHILD_PAGE_SIZE, dayTotal)} از {formatNumber(dayTotal)} رکورد این روز
                                            {dayState.loading && <Loader2 className="inline-block h-3.5 w-3.5 animate-spin mr-2 text-brand-600" />}
                                          </span>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={dayPage <= 1 || dayState.loading}
                                              onClick={(e) => { e.stopPropagation(); loadDayChildren(g.date, dayPage - 1) }}
                                              className="btn-secondary !h-7 !px-2.5 text-xs font-bold disabled:opacity-40"
                                            >
                                              قبلی
                                            </button>
                                            <span className="px-2 font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                              صفحه {dayPage} / {dayTotalPages}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={dayPage >= dayTotalPages || dayState.loading}
                                              onClick={(e) => { e.stopPropagation(); loadDayChildren(g.date, dayPage + 1) }}
                                              className="btn-secondary !h-7 !px-2.5 text-xs font-bold disabled:opacity-40"
                                            >
                                              بعدی
                                            </button>
                                          </div>
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-ink-100 px-4 py-3 dark:border-slate-700">
                      <span className="text-xs text-ink-400">
                        {viewSettings.viewMode === 'flat'
                          ? `نمایش رکورد ${Math.min((page - 1) * FLAT_PAGE_SIZE + 1, totalRecordsCount)} تا ${Math.min(page * FLAT_PAGE_SIZE, totalRecordsCount)} از ${formatNumber(totalRecordsCount)} رکورد`
                          : `نمایش روز ${Math.min((page - 1) * pageSize + 1, totalCount)} تا ${Math.min(page * pageSize, totalCount)} از ${formatNumber(totalCount)} روز (${formatNumber(totalRecordsCount)} رکورد کل)`}
                      </span>
                      <Pagination currentPage={page} totalPages={totalPages} onPageChange={(p) => setPage(p)} />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'ویرایش رکورد تب' : 'ثبت رکورد جدید'} subtitle={`${selectedTab?.name ?? ''} — ${selectedFactory?.name ?? ''}`} size="lg"
        footer={<><button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? 'ذخیره تغییرات' : 'ثبت رکورد'}</button></>}>
        <TabRecordForm form={form} setForm={setForm} editing={editing} fixedTab={selectedTab ? { id: selectedTab.id, name: selectedTab.name } : null} />
      </Modal>

      <Modal open={confirmId != null} onClose={() => setConfirmId(null)} title="حذف رکورد"
        footer={<><button className="btn-ghost" onClick={() => setConfirmId(null)}>انصراف</button><button className="btn-danger" onClick={confirmDelete}><Trash2 className="h-4 w-4" /> حذف قطعی</button></>}>
        <p className="text-sm text-ink-700 dark:text-slate-300">آیا از حذف این رکورد اطمینان دارید؟</p>
      </Modal>

      <Modal
        open={bulkDeleteConfirmOpen}
        onClose={() => { if (!bulkDeleting) setBulkDeleteConfirmOpen(false) }}
        title="حذف گروهی رکوردها"
        footer={
          <>
            <button type="button" className="btn-ghost" disabled={bulkDeleting} onClick={() => setBulkDeleteConfirmOpen(false)}>
              انصراف
            </button>
            <button type="button" className="btn-danger" disabled={bulkDeleting} onClick={handleConfirmBulkDelete}>
              {bulkDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              حذف قطعی
            </button>
          </>
        }
      >
        <p className="text-sm text-ink-700 dark:text-slate-300">
          آیا از حذف <b>{formatNumber(selectedRecordIds.length)}</b> رکورد انتخاب‌شده اطمینان دارید؟
        </p>
      </Modal>

      {bulkModalOpen && selectedTab && (
        <Suspense fallback={null}>
          <BulkRecordModal
            open={bulkModalOpen}
            onClose={() => setBulkModalOpen(false)}
            tab={selectedTab}
            schema={tabSchema}
            onSuccess={onSaved}
          />
        </Suspense>
      )}

      {bulkBatchesOpen && selectedTab && (
        <Suspense fallback={null}>
          <BulkBatchesModal
            open={bulkBatchesOpen}
            onClose={() => setBulkBatchesOpen(false)}
            tabId={selectedTab.id}
            tabName={selectedTab.name}
            canDelete={canDelete}
            onDeleted={onSaved}
          />
        </Suspense>
      )}

      {pdfBuilderOpen && selectedTab && selectedFactory && (
        <Suspense fallback={null}>
          <PdfReportExportModal
            open={pdfBuilderOpen}
            onClose={() => setPdfBuilderOpen(false)}
            factoryId={selectedFactory.id}
            factoryName={selectedFactory.name}
            tab={selectedTab}
            initialDateFrom={filters.date_from || ''}
            initialDateTo={filters.date_to || ''}
            rawColumns={pdfPrepared.columns}
            rawRows={pdfPrepared.rows}
            totalRecordsCount={pdfPrepared.totalCount}
            initialReports={reports}
            initialReportId={reportId}
            initialRun={runData}
            filterLine={filters.line}
            filterContractor={filters.contractor}
          />
        </Suspense>
      )}

      {selectedTab && (
        <TabViewSettingsModal
          open={viewSettingsOpen}
          onClose={() => setViewSettingsOpen(false)}
          tab={selectedTab}
          extraOutputKeys={allOutputKeys}
          customAggModes={customAggModes}
          onSetOutputAggMode={setOutputAggMode}
          settings={viewSettings}
          onUpdateSettings={updateViewSettings}
          onResetAll={resetAllViewSettings}
        />
      )}

      {selectedTab && (
        <Modal
          open={recomputeOpen}
          onClose={() => { if (!recomputeLoading) setRecomputeOpen(false) }}
          title="بروزرسانی خروجی رکوردها"
          subtitle={`${selectedTab.name} — بازخوانی و محاسبه مجدد خروجی‌ها`}
          size="md"
          footer={
            <>
              <button
                type="button"
                className="btn-ghost"
                disabled={recomputeLoading}
                onClick={() => setRecomputeOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  recomputeLoading ||
                  (recomputeMode === 'selected' ? selectedRecordIds.length === 0 : !recomputeDateFrom && !recomputeDateTo)
                }
                onClick={async () => {
                  if (!selectedTab) return
                  setRecomputeLoading(true)
                  try {
                    const res = await bulkRecomputeTabRecords({
                      tab: selectedTab.id,
                      ...(recomputeMode === 'selected'
                        ? { ids: selectedRecordIds }
                        : {
                            date_from: recomputeDateFrom || undefined,
                            date_to: recomputeDateTo || undefined,
                            line: filters.line || undefined,
                            contractor: filters.contractor || undefined,
                          }),
                    })
                    if (res.updated_count > 0) {
                      notify(`${formatNumber(res.updated_count)} رکورد با موفقیت بروزرسانی شد`, 'success')
                    } else if (res.total_matched === 0) {
                      notify('رکوردی در محدوده مشخص‌شده یافت نشد', 'info')
                    }
                    if (res.failed_count > 0) {
                      const firstErr = res.errors?.[0]?.error || ''
                      notify(
                        `${formatNumber(res.failed_count)} رکورد به دلیل خطای فرمول بروزرسانی نشد${firstErr ? `: ${firstErr}` : ''}`,
                        'error',
                      )
                    }
                    setSelectedRecordIds([])
                    setRecomputeOpen(false)
                    load()
                  } catch (e: any) {
                    notify(e?.message || 'خطا در بروزرسانی رکوردها', 'error')
                  } finally {
                    setRecomputeLoading(false)
                  }
                }}
              >
                {recomputeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {recomputeLoading ? 'در حال بروزرسانی...' : 'اجرای بروزرسانی'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={selectedRecordIds.length === 0}
                onClick={() => setRecomputeMode('selected')}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                  recomputeMode === 'selected'
                    ? 'border-brand-500 bg-brand-50 text-brand-800 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                رکوردهای انتخاب‌شده ({formatNumber(selectedRecordIds.length)})
              </button>
              <button
                type="button"
                onClick={() => setRecomputeMode('range')}
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                  recomputeMode === 'range'
                    ? 'border-brand-500 bg-brand-50 text-brand-800 dark:border-brand-400 dark:bg-brand-950/40 dark:text-brand-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                بر اساس بازه تاریخ
              </button>
            </div>

            {recomputeMode === 'selected' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                خروجی‌های <b>{formatNumber(selectedRecordIds.length)}</b> رکورد انتخاب‌شده مجدداً محاسبه و ذخیره می‌شوند.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">از تاریخ</label>
                    <JalaliDateInput
                      value={recomputeDateFrom}
                      onChange={setRecomputeDateFrom}
                    />
                  </div>
                  <div>
                    <label className="label">تا تاریخ</label>
                    <JalaliDateInput
                      value={recomputeDateTo}
                      onChange={setRecomputeDateTo}
                    />
                  </div>
                </div>
                {(filters.line || filters.contractor) && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    فیلترهای خط تولید / پیمانکار فعالِ جدول نیز در این بروزرسانی اعمال می‌شوند.
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
