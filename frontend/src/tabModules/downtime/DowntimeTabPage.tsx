import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Plus, Pencil, Trash2, Filter, X, ClipboardList, Layers, Search, ArrowUpDown,
  Download, FileText, FileSpreadsheet, FileJson, ChevronDown, ChevronUp, Calendar,
  Sparkles, Clock, Activity, BarChart3, TableProperties, LayoutDashboard, Settings2,
  SlidersHorizontal, Table2, LayoutList, HelpCircle, Loader2,
} from 'lucide-react'
import DowntimeReportPanel from '../../components/downtime/DowntimeReportPanel'
import BulkDowntimeModal from '../../components/downtime/BulkDowntimeModal'
import DowntimeViewSettingsModal, {
  DEFAULT_DOWNTIME_VIEW_SETTINGS,
  DOWNTIME_AGG_LABEL,
  loadDowntimeViewSettings,
  saveDowntimeViewSettings,
  type DowntimeAggMode,
  type DowntimeColumnKey,
  type DowntimeViewSettings,
} from '../../components/downtime/DowntimeViewSettingsModal'
import DowntimeTabSettings from './DowntimeTabSettings'
import { tabColorBg, tabIcon } from '../../utils/tabIcons'
import type { TabModuleProps } from '../types'
import TabReportPanel from '../../components/factoryTabs/TabReportPanel'
import ReportBuilderPanel from '../../components/factoryTabs/ReportBuilderPanel'
import HighlightText from '../../components/ui/HighlightText'
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { hasPerm, hasTabPerm } from '../../constants'
import { addReportHistoryEntry } from '../../features/reportHistory'
import { createLog, updateLog, deleteLog } from '../../api/logs'
import { getDowntimeReportSchema, getFactoryTabReports, runFactoryTabReport } from '../../api/factoryTabs'
import type {
  DeviceLog,
  DeviceLogPayload,
  DowntimeTabTypeConfig,
  FactoryTabBrief,
  FactoryTabReport,
  FactoryTabReportRun,
  FailureReason,
  ProductionLine,
  Shift,
} from '../../types'
import { useToast } from '../../components/ui/Toast'
import { ErrorBanner, EmptyState, TableSkeleton } from '../../components/ui/States'
import Modal from '../../components/ui/Modal'
import Pagination from '../../components/ui/Pagination'
import JalaliDateInput from '../../components/ui/JalaliDateInput'
import { formatDate, formatDateWithWeekday, formatNumber, todayISO, shiftHours, formatHours, parseHoursHM, round2 } from '../../utils'
import { useReportState } from '../../features/reports/useReportState'
import { PRESETS } from '../../features/reports/reportFilters'
import { buildDowntimeReport } from '../../templates/pdf/reports/downtimeReport'
import { buildTabReportPdf } from '../../templates/pdf/reports/tabReport'
import { buildPdfHtml } from '../../utils/pdf/renderer'
import { htmlToPdf } from '../../utils/pdf/printer'
import { exportData } from '../../utils/exports'
import type { ExportFormat } from '../../utils/exports'

type RowState = { device: string; failure_cause: string; downtime_hours: string; failure_description: string; repair_description: string }
type FormState = { line: string; shift: string; date: string; rows: RowState[] }
const emptyRow: RowState = { device: '', failure_cause: '', downtime_hours: '0:00', failure_description: '', repair_description: '' }
const emptyForm: FormState = { line: '', shift: '', date: todayISO(), rows: [{ ...emptyRow }] }

const AGG_CYCLE: DowntimeAggMode[] = ['sum', 'avg', 'max', 'min']

function LogForm({ form, setForm, editing, allowedLines, allowedReasons }: { form: FormState; setForm: (f: FormState) => void; editing: DeviceLog | null; allowedLines: ProductionLine[]; allowedReasons: FailureReason[] }) {
  const { selectedFactory } = useFactory()
  const selectedLine = useMemo(() => allowedLines.find((l) => l.id === Number(form.line)), [form.line, allowedLines])
  const shifts = useMemo(() => selectedLine?.shifts ?? selectedFactory?.shifts ?? [], [selectedLine, selectedFactory])
  const lineDevices = useMemo(() => selectedLine?.devices ?? [], [selectedLine])
  const selectedShift = useMemo(() => shifts.find((s) => s.id === Number(form.shift)), [shifts, form.shift])
  const totalShiftHours = useMemo(() => shiftHours(selectedShift?.start_time, selectedShift?.end_time), [selectedShift])
  const totalDowntime = useMemo(() => form.rows.reduce((s, r) => s + parseHoursHM(r.downtime_hours), 0), [form.rows])
  const runtime = Math.max(0, totalShiftHours - totalDowntime)
  const downtimeWarning = totalDowntime > totalShiftHours
  const onLineChange = (v: string) => setForm({ ...form, line: v, shift: '' })
  const setRow = (idx: number, k: keyof RowState, v: string) => {
    let nv = v
    if (k === 'downtime_hours') {
      nv = v.replace(/[^0-9:۰-۹٠-٩]/g, '')
    }
    setForm({ ...form, rows: form.rows.map((r, i) => (i === idx ? { ...r, [k]: nv } : r)) })
  }
  const addRow = () => setForm({ ...form, rows: [...form.rows, { ...emptyRow }] })
  const removeRow = (idx: number) => { if (form.rows.length <= 1) return; setForm({ ...form, rows: form.rows.filter((_, i) => i !== idx) }) }
  return (
    <div className="space-y-4 min-h-[360px] pb-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="label">خط تولید *</label>
          <select className="input" value={form.line} onChange={(e) => onLineChange(e.target.value)}>
            <option value="">انتخاب خط</option>
            {allowedLines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">شیفت *</label>
          <select className="input" value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })} disabled={!form.line}>
            <option value="">انتخاب شیفت</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}-{s.end_time.slice(0, 5)})</option>)}
          </select>
        </div>
        <div>
          <label className="label">تاریخ *</label>
          <JalaliDateInput value={form.date} onChange={(iso) => setForm({ ...form, date: iso })} />
        </div>
      </div>
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-bold text-ink-700 dark:text-slate-200"><Layers className="h-4 w-4 text-brand-600" /> توقف‌های این گزارش <span className="chip">برای این خط/شیفت/تاریخ</span></div>
          {!editing && <button type="button" className="btn-ghost !h-9 !px-3 text-xs" onClick={addRow}><Plus className="h-4 w-4" /> افزودن ردیف توقف</button>}
        </div>
        {form.rows.map((row, idx) => (
          <div key={idx} className="mb-3 rounded-xl border border-ink-100 p-3 dark:border-slate-700">
            <div className="mb-2 flex items-center justify-between">
              <span className="badge bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">توقف {idx + 1}</span>
              {!editing && form.rows.length > 1 && <button type="button" className="rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => removeRow(idx)} title="حذف ردیف"><Trash2 className="h-4 w-4" /></button>}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="label">دستگاه</label>
                <select className="input" value={row.device} onChange={(e) => setRow(idx, 'device', e.target.value)} disabled={!form.line}>
                  <option value="">بدون دستگاه</option>
                  {lineDevices.map((d) => <option key={d.id} value={d.id}>{d.code ? `${d.code} - ${d.name}` : d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label">علت خرابی</label>
                <select className="input" value={row.failure_cause} onChange={(e) => setRow(idx, 'failure_cause', e.target.value)}>
                  <option value="">بدون علت</option>
                  {allowedReasons.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
                </select>
              </div>
              <div>
                <label className="label">ساعت توقف</label>
                <input type="text" inputMode="numeric" placeholder="0:00" dir="ltr" className="input text-center tracking-widest" value={row.downtime_hours} onChange={(e) => setRow(idx, 'downtime_hours', e.target.value)} />
                <span className="mt-1 block text-[11px] text-ink-400">فرمت HH:MM — مثال 1:30</span>
              </div>
              <div className="sm:col-span-3"><label className="label">توضیحات خرابی</label><textarea className="input min-h-[56px]" value={row.failure_description} onChange={(e) => setRow(idx, 'failure_description', e.target.value)} /></div>
              <div className="sm:col-span-3"><label className="label">شرح اقدامات / تعمیرات</label><textarea className="input min-h-[56px]" value={row.repair_description} onChange={(e) => setRow(idx, 'repair_description', e.target.value)} /></div>
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-ink-100 bg-ink-50/60 p-3 text-sm dark:border-slate-700 dark:bg-slate-800/50">
        <div className="mb-1 flex flex-wrap items-center justify-between text-xs text-ink-500 dark:text-slate-400">
          <span>طول شیفت: {formatHours(totalShiftHours)}</span>
          <span>مجموع توقف: {formatHours(totalDowntime)} ({form.rows.length} ردیف)</span>
        </div>
        <div className="flex items-center justify-between"><span className="font-medium text-ink-700 dark:text-slate-200">ساعت کارکرد مفید</span><span className="text-lg font-extrabold tabular-nums text-emerald-600" dir="ltr">{formatHours(runtime)}</span></div>
        {downtimeWarning && <div className="mt-2 rounded-md bg-rose-50 px-3 py-1.5 text-xs text-rose-600 dark:bg-rose-950/40 dark:text-rose-300">مجموع توقف از طول شیفت بیشتر است.</div>}
      </div>
    </div>
  )
}

export default function DowntimeTabPage({ tab: selectedTab }: TabModuleProps) {
  const { selectedFactory } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()
  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const perms = user?.permissions
  const canExport = isAdmin || hasPerm(perms, 'reports.export')
  const canCreate = Boolean(isAdmin || hasTabPerm(perms, selectedTab.id, 'create') || hasPerm(perms, 'logs.create'))
  const canBulk = Boolean(isAdmin || hasTabPerm(perms, selectedTab.id, 'bulk') || hasPerm(perms, 'logs.bulk'))
  const canEdit = Boolean(isAdmin || hasTabPerm(perms, selectedTab.id, 'edit') || hasPerm(perms, 'logs.edit'))
  const canDelete = Boolean(isAdmin || hasTabPerm(perms, selectedTab.id, 'delete') || hasPerm(perms, 'logs.delete'))
  const canManageTab = Boolean(isAdmin || hasTabPerm(perms, selectedTab.id, 'manage'))
  const canManageWidgets = Boolean(
    isAdmin ||
      canManageTab ||
      hasTabPerm(perms, selectedTab.id, 'widgets') ||
      hasPerm(perms, 'factory-tabs.widgets') ||
      hasPerm(perms, 'factory-tabs.manage'),
  )
  const canViewReports = Boolean(
    isAdmin ||
      canManageWidgets ||
      hasTabPerm(perms, selectedTab.id, 'reports') ||
      hasPerm(perms, 'logs.reports') ||
      hasPerm(perms, 'reports.view'),
  )
  const canViewSettingsTab = Boolean(
    isAdmin ||
      canManageTab ||
      hasTabPerm(perms, selectedTab.id, 'view_settings') ||
      hasPerm(perms, 'settings.view') ||
      hasPerm(perms, 'settings.manage'),
  )
  const canViewSettingsModal = Boolean(
    isAdmin ||
      canManageTab ||
      hasTabPerm(perms, selectedTab.id, 'view_settings') ||
      hasPerm(perms, 'logs.view_settings') ||
      hasPerm(perms, 'settings.manage'),
  )

  const typeCfg = (selectedTab.type_config ?? {}) as DowntimeTabTypeConfig
  const allowedLineIds = useMemo(
    () => (Array.isArray(typeCfg.allowed_line_ids) ? typeCfg.allowed_line_ids : []),
    [selectedTab.type_config], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const reasonScope = typeCfg.failure_reason_scope === 'own_only' ? 'own_only' : 'shared_and_own'

  const allowedLines = useMemo(() => {
    const all = selectedFactory?.lines ?? []
    if (!allowedLineIds.length) return all
    const idSet = new Set(allowedLineIds)
    return all.filter((l) => idSet.has(l.id))
  }, [selectedFactory?.lines, allowedLineIds])

  const allowedShifts = useMemo(() => {
    if (!allowedLineIds.length) return selectedFactory?.shifts ?? []
    const seen = new Set<number>()
    const out: Shift[] = []
    for (const l of allowedLines) {
      for (const s of l.shifts ?? []) {
        if (!seen.has(s.id)) {
          seen.add(s.id)
          out.push(s)
        }
      }
    }
    return out
  }, [allowedLineIds.length, allowedLines, selectedFactory?.shifts])

  const allowedReasons = useMemo(() => {
    const all = selectedFactory?.failure_reasons ?? []
    if (reasonScope === 'own_only') {
      return all.filter((r) => r.tab === selectedTab.id)
    }
    return all.filter((r) => !r.tab || r.tab === selectedTab.id)
  }, [selectedFactory?.failure_reasons, reasonScope, selectedTab.id])

  const viewStorageKey = `tab_${selectedTab.id}`
  const [viewSettings, setViewSettings] = useState<DowntimeViewSettings>(() =>
    loadDowntimeViewSettings(viewStorageKey),
  )
  const [viewSettingsOpen, setViewSettingsOpen] = useState(false)

  const report = useReportState(
    { sortKey: viewSettings.sortKey, sortDir: viewSettings.sortDir },
    viewSettings.itemsPerPage,
    { tabId: selectedTab.id, allowedLineIds },
  )

  const [tab, setTab] = useState<'list' | 'report' | 'widgets' | 'settings'>('list')
  const [modalOpen, setModalOpen] = useState(false)
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [editing, setEditing] = useState<DeviceLog | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [searchHelpOpen, setSearchHelpOpen] = useState(false)

  // گزارش‌ها و ویجت‌های سفارشی توقفات
  const [downtimeSchema, setDowntimeSchema] = useState<FactoryTabBrief | null>(null)
  const [customReports, setCustomReports] = useState<FactoryTabReport[]>([])
  const [customReportId, setCustomReportId] = useState<string>('__builtin__')
  const [runData, setRunData] = useState<FactoryTabReportRun | null>(null)
  const [loadingCustomReport, setLoadingCustomReport] = useState(false)

  useEffect(() => {
    const loaded = loadDowntimeViewSettings(viewStorageKey)
    setViewSettings(loaded)
    report.setPageSize(loaded.itemsPerPage)
  }, [viewStorageKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateViewSettings = useCallback(
    (updater: (prev: DowntimeViewSettings) => DowntimeViewSettings) => {
      setViewSettings((prev) => {
        const next = updater(prev)
        saveDowntimeViewSettings(viewStorageKey, next)
        if (next.itemsPerPage !== prev.itemsPerPage) {
          report.setPageSize(next.itemsPerPage)
        }
        if (next.sortKey !== prev.sortKey || next.sortDir !== prev.sortDir) {
          report.setFilters((f) => ({ ...f, sortKey: next.sortKey, sortDir: next.sortDir }))
        }
        return next
      })
    },
    [viewStorageKey, report],
  )

  const resetViewSettings = useCallback(() => {
    const def = { ...DEFAULT_DOWNTIME_VIEW_SETTINGS }
    saveDowntimeViewSettings(viewStorageKey, def)
    setViewSettings(def)
    report.setPageSize(def.itemsPerPage)
    report.setFilters((f) => ({ ...f, sortKey: def.sortKey, sortDir: def.sortDir }))
    notify('تنظیمات نمایش توقفات به حالت پیش‌فرض بازنشانی شد')
  }, [viewStorageKey, report, notify])

  const loadDowntimeSchemaAndReports = useCallback(() => {
    if (!selectedFactory?.id) {
      setDowntimeSchema(null)
      setCustomReports([])
      return
    }
    getDowntimeReportSchema(selectedFactory.id, selectedTab.id).then(setDowntimeSchema).catch(() => setDowntimeSchema(null))
    getFactoryTabReports({ tab: selectedTab.id, active: 1 })
      .then((list) => {
        setCustomReports(list)
        setCustomReportId((prev) => {
          if (prev === '__builtin__') {
            const def = list.find((r) => r.is_default)
            return def ? String(def.id) : '__builtin__'
          }
          if (list.some((r) => String(r.id) === prev)) return prev
          const def = list.find((r) => r.is_default) ?? list[0]
          return def ? String(def.id) : '__builtin__'
        })
      })
      .catch(() => setCustomReports([]))
  }, [selectedFactory?.id, selectedTab.id])

  useEffect(() => {
    loadDowntimeSchemaAndReports()
  }, [loadDowntimeSchemaAndReports])

  const loadCustomReportRun = useCallback(() => {
    if (!customReportId || customReportId === '__builtin__') {
      setRunData(null)
      return
    }
    setLoadingCustomReport(true)
    const params: Record<string, unknown> = {}
    if (report.filters.line) params.line = report.filters.line
    if (report.filters.shift) params.shift = report.filters.shift
    if (report.filters.device) params.device = report.filters.device
    if (report.filters.failure_cause) params.failure_cause = report.filters.failure_cause
    if (report.filters.date_from) params.date_from = report.filters.date_from
    if (report.filters.date_to) params.date_to = report.filters.date_to
    if (report.debouncedSearch) params.search = report.debouncedSearch
    if (report.filters.search_field && report.filters.search_field !== 'all') {
      params.search_field = report.filters.search_field
    }
    runFactoryTabReport(Number(customReportId), params)
      .then(setRunData)
      .catch((e) => notify(e instanceof Error ? e.message : 'خطا در اجرای گزارش ویجتی', 'error'))
      .finally(() => setLoadingCustomReport(false))
  }, [customReportId, report.filters, report.debouncedSearch, notify])

  useEffect(() => {
    if (tab === 'report' && customReportId !== '__builtin__') {
      loadCustomReportRun()
    }
  }, [tab, customReportId, loadCustomReportRun])

  const allDevices = useMemo(
    () => allowedLines.flatMap((l) => l.devices.map((d) => ({ ...d, lineName: l.name }))),
    [allowedLines],
  )

  interface ShiftDayGroup {
    key: string
    date: string
    dayOfWeek: string
    line: DeviceLog['line']
    shift: Shift
    shiftHours: number
    records: DeviceLog[]
    totalDowntime: number
    usefulRuntime: number
    efficiency: number
    causes: string[]
    devices: string[]
  }

  const groupedLogs = useMemo(() => {
    const groups: ShiftDayGroup[] = []
    const map = new Map<string, ShiftDayGroup>()

    for (const r of report.sorted) {
      const k = `${r.date}_${r.line.id}_${r.shift.id}`
      let g = map.get(k)
      if (!g) {
        const sHours = shiftHours(r.shift?.start_time, r.shift?.end_time) || 12
        g = {
          key: k,
          date: r.date,
          dayOfWeek: r.day_of_week || '',
          line: r.line,
          shift: r.shift,
          shiftHours: sHours,
          records: [],
          totalDowntime: 0,
          usefulRuntime: sHours,
          efficiency: 100,
          causes: [],
          devices: [],
        }
        map.set(k, g)
        groups.push(g)
      }
      g.records.push(r)
      g.totalDowntime = round2(g.totalDowntime + (r.downtime_hours || 0))
      if (r.failure_cause?.title && !g.causes.includes(r.failure_cause.title)) {
        g.causes.push(r.failure_cause.title)
      }
      const devName = r.device ? (r.device.code ? `${r.device.code} - ${r.device.name}` : r.device.name) : ''
      if (devName && !g.devices.includes(devName)) {
        g.devices.push(devName)
      }
    }

    for (const g of groups) {
      g.usefulRuntime = Math.max(0, round2(g.shiftHours - g.totalDowntime))
      g.efficiency = g.shiftHours > 0 ? round2((g.usefulRuntime / g.shiftHours) * 100) : 0
    }

    return groups
  }, [report.sorted])

  const [groupPage, setGroupPage] = useState(1)
  const groupPageSize = viewSettings.itemsPerPage || 25
  const totalGroupPages = Math.max(1, Math.ceil(groupedLogs.length / groupPageSize))
  const paginatedGroups = useMemo(() => {
    const start = (groupPage - 1) * groupPageSize
    return groupedLogs.slice(start, start + groupPageSize)
  }, [groupedLogs, groupPage, groupPageSize])

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})
  const isGroupExpanded = useCallback(
    (k: string, idx: number) => {
      if (expandedGroups[k] !== undefined) return expandedGroups[k]
      if (report.debouncedSearch) return idx < 5
      if (viewSettings.defaultExpand === 'all_closed') return false
      if (viewSettings.defaultExpand === 'first_open') return idx === 0
      return true
    },
    [expandedGroups, report.debouncedSearch, viewSettings.defaultExpand],
  )
  const toggleGroup = (k: string, idx: number) =>
    setExpandedGroups((prev) => ({ ...prev, [k]: !isGroupExpanded(k, idx) }))
  const allGroupsExpanded = useMemo(() => {
    if (paginatedGroups.length === 0) return false
    return paginatedGroups.every((g, idx) => isGroupExpanded(g.key, idx))
  }, [paginatedGroups, isGroupExpanded])
  const toggleAllGroups = () => {
    const nextVal = !allGroupsExpanded
    const next: Record<string, boolean> = {}
    paginatedGroups.forEach((g) => { next[g.key] = nextVal })
    setExpandedGroups(next)
  }

  const stats = useMemo(() => {
    const downs = report.sorted.map((r) => r.downtime_hours || 0)
    const runs = groupedLogs.map((g) => g.usefulRuntime)
    const effs = groupedLogs.map((g) => g.efficiency)
    const agg = (vals: number[], mode: DowntimeAggMode) => {
      if (!vals.length) return 0
      if (mode === 'sum') return round2(vals.reduce((a, b) => a + b, 0))
      if (mode === 'avg') return round2(vals.reduce((a, b) => a + b, 0) / vals.length)
      if (mode === 'max') return round2(Math.max(...vals))
      return round2(Math.min(...vals))
    }

    const totalDown = round2(groupedLogs.reduce((s, g) => s + g.totalDowntime, 0))
    const totalRun = round2(groupedLogs.reduce((s, g) => s + g.usefulRuntime, 0))
    const totalShiftCapacity = groupedLogs.reduce((s, g) => s + g.shiftHours, 0)
    const overallEff = totalShiftCapacity > 0 ? round2((totalRun / totalShiftCapacity) * 100) : null
    const withDown = report.sorted.filter((r) => r.downtime_hours > 0).length

    return {
      total: report.sorted.length,
      groupCount: groupedLogs.length,
      totalDown,
      totalRun,
      overallEff,
      withDown,
      withoutDown: report.sorted.length - withDown,
      downtimeVal: viewSettings.summaryModes.downtime === 'sum' ? totalDown : agg(downs, viewSettings.summaryModes.downtime),
      runtimeVal: viewSettings.summaryModes.runtime === 'sum' ? totalRun : agg(runs, viewSettings.summaryModes.runtime),
      efficiencyVal: viewSettings.summaryModes.efficiency === 'avg' ? (overallEff ?? 0) : agg(effs, viewSettings.summaryModes.efficiency),
    }
  }, [groupedLogs, report.sorted, viewSettings.summaryModes])

  const cycleSummaryMode = (key: 'downtime' | 'runtime' | 'efficiency', label: string) => {
    const cur = viewSettings.summaryModes[key]
    const next = AGG_CYCLE[(AGG_CYCLE.indexOf(cur) + 1) % AGG_CYCLE.length]
    updateViewSettings((p) => ({
      ...p,
      summaryModes: { ...p.summaryModes, [key]: next },
    }))
    notify(`حالت محاسبه «${label}» به «${DOWNTIME_AGG_LABEL[next]}» تغییر یافت`)
  }

  const colVisible = (k: DowntimeColumnKey) => viewSettings.visibleColumns.includes(k)

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm, line: String(allowedLines[0]?.id ?? ''), rows: [{ ...emptyRow }] })
    setModalOpen(true)
  }
  const openEdit = (log: DeviceLog) => {
    setEditing(log)
    setForm({
      line: String(log.line.id), shift: String(log.shift.id), date: log.date,
      rows: [{ device: log.device ? String(log.device.id) : '', failure_cause: log.failure_cause ? String(log.failure_cause.id) : '', downtime_hours: formatHours(log.downtime_hours), failure_description: log.failure_description ?? '', repair_description: log.repair_description ?? '' }],
    })
    setModalOpen(true)
  }
  const submit = async () => {
    if (!form.line || !form.shift || !form.date) { notify('خط، شیفت و تاریخ الزامی هستند', 'error'); return }
    if (form.rows.length === 0) { notify('حداقل یک ردیف توقف وارد کنید', 'error'); return }
    const line = Number(form.line); const shift = Number(form.shift)
    const allShifts = selectedFactory ? [...(selectedFactory.shifts ?? []), ...selectedFactory.lines.flatMap(l => (l as any).shifts ?? [])] : []
    const shiftObj = allShifts.find((s) => s.id === shift)
    const shiftLen = shiftHours(shiftObj?.start_time, shiftObj?.end_time) || 12
    const totalFormDown = form.rows.reduce((sum, r) => sum + parseHoursHM(r.downtime_hours), 0)
    const usefulRuntime = Math.max(0, round2(shiftLen - totalFormDown))

    const buildPayload = (row: RowState): DeviceLogPayload => {
      const down = parseHoursHM(row.downtime_hours)
      return {
        tab: selectedTab.id,
        line, shift, date: form.date,
        device: row.device ? Number(row.device) : null,
        failure_cause: row.failure_cause ? Number(row.failure_cause) : null,
        runtime_hours: usefulRuntime,
        downtime_hours: down,
        failure_description: row.failure_description,
        repair_description: row.repair_description,
      }
    }
    setSaving(true)
    try {
      if (editing) { await updateLog(editing.id, buildPayload(form.rows[0])); notify('توقف خط تولید با موفقیت ویرایش شد') }
      else { for (const row of form.rows) await createLog(buildPayload(row)); notify(`توقف خط تولید ثبت شد (${form.rows.length} ردیف توقف)`) }
      setModalOpen(false); report.reload()
      if (tab === 'report' && customReportId !== '__builtin__') loadCustomReportRun()
    } catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی', 'error') } finally { setSaving(false) }
  }
  const confirmDelete = async () => {
    if (confirmId == null) return
    try {
      await deleteLog(confirmId); notify('توقف حذف شد'); setConfirmId(null); report.reload()
      if (tab === 'report' && customReportId !== '__builtin__') loadCustomReportRun()
    }
    catch (e: unknown) { notify(e instanceof Error ? e.message : 'خطا در حذف', 'error') }
  }

  const handleExport = async (fmt: ExportFormat) => {
    if (!canExport) { notify('شما دسترسی خروجی ندارید', 'error'); return }
    if (!report.sorted.length) { notify('داده‌ای برای خروجی وجود ندارد', 'error'); return }
    setExporting(fmt); setShowExportMenu(false)
    const hasDate = !!report.filters.date_from || !!report.filters.date_to
    const baseName = `${selectedTab.name}_${selectedFactory?.name ?? 'گزارش'}_${hasDate ? `${report.filters.date_from || 'همه'}_${report.filters.date_to || 'همه'}` : 'همه_داده'}`
    const titleDate = hasDate ? `${report.filters.date_from ? formatDate(report.filters.date_from) : 'ابتدا'} تا ${report.filters.date_to ? formatDate(report.filters.date_to) : 'اکنون'}` : 'همه داده‌ها'
    const title = `${selectedTab.name} — ${selectedFactory?.name ?? ''} — ${titleDate}`
    const chips = report.chips.map(c => ({ label: c.label, value: c.value }))
    const filtersRec: Record<string, unknown> = {
      line: report.filters.line, shift: report.filters.shift, device: report.filters.device, failure_cause: report.filters.failure_cause,
      date_from: report.filters.date_from, date_to: report.filters.date_to, search: report.filters.search, sortKey: report.filters.sortKey, sortDir: report.filters.sortDir,
    }
    try {
      const excelRows: Record<string, string | number>[] = report.sorted.map((l) => ({
        'تاریخ': formatDate(l.date),
        'خط': l.line?.name || '—',
        'شیفت': l.shift?.name || '—',
        'دستگاه': l.device ? `${l.device.code ? l.device.code + ' - ' : ''}${l.device.name}` : '—',
        'علت توقف': l.failure_cause?.title || '—',
        'توقف': formatHours(l.downtime_hours),
        'کارکرد': formatHours(l.runtime_hours),
        'راندمان': l.efficiency != null ? round2(l.efficiency) : '—',
        'توضیحات': l.failure_description || '—',
        'اقدامات / تعمیرات': l.repair_description || '—',
      }))

      if (fmt === 'pdf') {
        if (customReportId !== '__builtin__' && downtimeSchema && runData) {
          const opts = buildTabReportPdf({
            title,
            factoryName: selectedFactory?.name ?? '',
            factoryAddress: selectedFactory?.address,
            dateFrom: report.filters.date_from || '',
            dateTo: report.filters.date_to || '',
            tab: downtimeSchema,
            run: runData,
            detailRows: excelRows,
            chips,
          })
          htmlToPdf(buildPdfHtml(opts), baseName, { title })
        } else {
          const rows = report.sorted.map((l) => ({
            date: l.date, line: l.line.name, shift: l.shift.name,
            device: l.device?.name ?? '—', cause: l.failure_cause?.title ?? '—',
            downtime_hours: l.downtime_hours, runtime_hours: l.runtime_hours, efficiency: l.efficiency != null ? round2(l.efficiency) : 0,
          }))
          const opts = buildDowntimeReport({
            title, factoryName: selectedFactory?.name ?? '', factoryAddress: selectedFactory?.address,
            dateFrom: report.filters.date_from || '', dateTo: report.filters.date_to || '', rows,
            chips,
          })
          htmlToPdf(buildPdfHtml(opts), baseName, { title })
        }
      } else {
        await exportData(excelRows, { fileName: baseName, title, factoryName: selectedFactory?.name ?? '', dateFrom: report.filters.date_from || undefined, dateTo: report.filters.date_to || undefined, format: fmt })
      }
      addReportHistoryEntry({
        kind: 'downtime', factoryName: selectedFactory?.name, fileName: `${baseName}.${fmt}`, title, format: fmt,
        recordCount: report.sorted.length,
        dateFrom: report.filters.date_from || undefined, dateTo: report.filters.date_to || undefined,
        chips, filters: filtersRec,
      })
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در خروجی', 'error')
    } finally { setExporting(null) }
  }

  const isFiltered = report.chips.length > 0 || !!report.filters.date_from || !!report.filters.date_to
  const activePreset = useMemo(() => {
    if (!report.filters.date_from && !report.filters.date_to) return 'all'
    return null
  }, [report.filters.date_from, report.filters.date_to])

  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <div className="card relative z-20 p-5 sm:p-6">
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex gap-4">
            {(() => {
              const TabIco = tabIcon(selectedTab.icon)
              return (
                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-sm ${tabColorBg(selectedTab.color)}`}>
                  <TabIco className="h-6 w-6" />
                </div>
              )
            })()}
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-black tracking-tight text-[#0f1821] dark:text-white sm:text-xl">
                <span>{selectedTab.name}</span>
                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/60">
                  {selectedTab.tab_type_badge || 'توقفاتی'}
                </span>
                <span className="chip !text-xs font-extrabold">
                  {selectedFactory?.name ?? '—'}
                </span>
              </h1>
              {selectedTab.description && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{selectedTab.description}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="chip">
                  <Activity className="h-3.5 w-3.5 text-[#c92127]" />
                  {formatNumber(stats.total)} رویداد توقف ({formatNumber(stats.groupCount)} شیفت)
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100/80 px-2.5 py-1 text-xs font-bold text-[#c92127] dark:bg-rose-950/40 dark:text-rose-300" dir="ltr">
                  <Clock className="h-3.5 w-3.5" />
                  {formatHours(stats.totalDown)}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            <div className="relative">
              <button
                className="btn-outline !h-9 !px-3.5 !text-xs font-extrabold"
                onClick={() => setShowExportMenu((v) => !v)}
                disabled={!canExport || exporting !== null || report.loading}
              >
                {exporting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#0f1821] border-t-transparent dark:border-white" /> : <Download className="h-4 w-4" />}
                <span>خروجی</span>
                <span className="hidden opacity-75 sm:inline">({stats.total})</span>
                <ChevronDown className={`h-3.5 w-3.5 opacity-70 transition ${showExportMenu ? 'rotate-180' : ''}`} />
              </button>
              {showExportMenu && (
                <div className="absolute left-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white p-1.5 shadow-modal text-[#0f1821] dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  <div className="px-3 py-2 text-[11px] font-bold text-slate-400">خروجی گزارش (بر اساس فیلتر فعلی)</div>
                  <button onClick={() => handleExport('pdf')} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                    <FileText className="h-4 w-4 text-[#c92127]" /> PDF صنعتی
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
                </div>
              )}
              {showExportMenu && <button className="fixed inset-0 z-40" aria-hidden onClick={() => setShowExportMenu(false)} tabIndex={-1} />}
            </div>
            {tab === 'list' && (canCreate || canBulk) && (
              <div className="flex items-center gap-2">
                {canBulk && (
                  <button
                    className="btn-secondary !h-9 !px-3.5 !text-xs font-bold shadow-sm"
                    onClick={() => setBulkModalOpen(true)}
                    title="ورود گروهی چندین توقف، بارگذاری اکسل یا مقادیر ثابت"
                  >
                    <TableProperties className="h-4 w-4" />
                    <span>ثبت گروهی توقفات</span>
                  </button>
                )}
                {canCreate && (
                  <button className="btn-primary !h-9 !px-4 !text-xs font-bold shadow-brand-glow" onClick={openCreate}>
                    <Plus className="h-4 w-4" /> ثبت توقف جدید
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ۴ سربرگ کامل هم‌تراز با تب‌های کارخانه */}
      <div className="tab-pill-bar w-full">
        <button
          onClick={() => setTab('list')}
          className={`flex-1 justify-center tab-pill ${
            tab === 'list' ? 'tab-pill-active' : 'tab-pill-idle'
          }`}
        >
          <ClipboardList className="h-4 w-4" /> ثبت و لیست رخدادهای توقف
        </button>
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
        {canManageWidgets && (
          <button
            onClick={() => setTab('widgets')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'widgets' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <LayoutDashboard className="h-4 w-4" /> طراحی گزارش و ویجت‌ها
          </button>
        )}
        {canViewSettingsTab && (
          <button
            onClick={() => setTab('settings')}
            className={`flex-1 justify-center tab-pill ${
              tab === 'settings' ? 'tab-pill-active' : 'tab-pill-idle'
            }`}
          >
            <Settings2 className="h-4 w-4" /> تنظیمات توقفات و علل خرابی
          </button>
        )}
      </div>

      {tab === 'widgets' && canManageWidgets ? (
        <ReportBuilderPanel
          tab={downtimeSchema}
          scope="tab"
          factoryId={selectedFactory?.id}
          onReportsChanged={loadDowntimeSchemaAndReports}
        />
      ) : tab === 'settings' && canViewSettingsTab ? (
        <div className="space-y-4">
          {canManageWidgets && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50/60 p-3 text-xs text-brand-900 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-brand-200">
              <div className="flex items-center gap-2">
                <LayoutDashboard className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                <span>قصد ساخت فلوشیت توقفات، لیست فیلتر اکسلی، KPI یا نمودار برای توقفات را دارید؟</span>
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
          <DowntimeTabSettings
            tab={selectedTab}
            onOpenViewSettings={() => setViewSettingsOpen(true)}
            onResetViewSettings={resetViewSettings}
            onReasonsChanged={loadDowntimeSchemaAndReports}
            onTabUpdated={loadDowntimeSchemaAndReports}
          />
        </div>
      ) : (
        <>
          {/* کارت فیلترها (مشترک بین لیست و گزارش) */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 dark:text-slate-200"><Filter className="h-4 w-4 text-slate-400" /> فیلترها</span>
                  <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" />
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    <span className="hidden whitespace-nowrap text-xs leading-9 text-slate-500 dark:text-slate-400 sm:inline">مرتب‌سازی:</span>
                    <select className="input !h-9 !w-[126px] !rounded-xl !py-0 leading-9 !text-sm" value={report.filters.sortKey} onChange={(e) => report.setSort(e.target.value as never)}><option value="date">تاریخ</option><option value="downtime">توقف</option><option value="runtime">کارکرد</option><option value="line">خط</option><option value="efficiency">راندمان</option></select>
                    <button className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300" onClick={() => report.setFilter('sortDir', report.filters.sortDir === 'asc' ? 'desc' : 'asc')} title={report.filters.sortDir === 'asc' ? 'صعودی' : 'نزولی'}><ArrowUpDown className="h-4 w-4" /></button>
                  </div>
                  {(isFiltered || report.filters.search) && <button className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300" onClick={report.clearFilters}><X className="h-3.5 w-3.5" /> پاک کردن همه</button>}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                  <select className="input !h-9 !rounded-xl !py-0 leading-9 !text-sm" value={report.filters.line ?? ''} onChange={(e) => report.setFilter('line', e.target.value)}><option value="">همه خطوط</option>{allowedLines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  <select className="input !h-9 !rounded-xl !py-0 leading-9 !text-sm" value={report.filters.shift ?? ''} onChange={(e) => report.setFilter('shift', e.target.value)}><option value="">همه شیفت‌ها</option>{allowedShifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                  <select className="input !h-9 !rounded-xl !py-0 leading-9 !text-sm" value={report.filters.device ?? ''} onChange={(e) => report.setFilter('device', e.target.value)}><option value="">همه دستگاه‌ها</option>{allDevices.map((d) => <option key={d.id} value={String(d.id)}>{d.code ? `${d.code} - ${d.name}` : d.name} · {d.lineName}</option>)}</select>
                  <select className="input !h-9 !rounded-xl !py-0 leading-9 !text-sm" value={report.filters.failure_cause ?? ''} onChange={(e) => report.setFilter('failure_cause', e.target.value)}><option value="">همه علل</option>{allowedReasons.map((f) => <option key={f.id} value={String(f.id)}>{f.title}</option>)}</select>
                  <div className="flex items-center gap-1"><span className="shrink-0 whitespace-nowrap text-xs leading-9 text-slate-500">از</span><JalaliDateInput value={report.filters.date_from} onChange={(iso) => report.setFilter('date_from', iso)} /></div>
                  <div className="flex items-center gap-1"><span className="shrink-0 whitespace-nowrap text-xs leading-9 text-slate-500">تا</span><JalaliDateInput value={report.filters.date_to} onChange={(iso) => report.setFilter('date_to', iso)} /></div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {PRESETS.map((p) => {
                    const isAll = p.key === 'all'
                    const active = isAll ? activePreset === 'all' : false
                    return <button key={p.key} onClick={() => report.applyPreset(p.key)} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${active ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>{p.label}</button>
                  })}
                  <span className="mr-2 hidden text-xs text-slate-400 dark:text-slate-500 sm:inline">· برای اعمال بازه سریع</span>
                </div>

                {report.chips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Sparkles className="h-3.5 w-3.5 text-brand-500" />
                    {report.chips.map((c, i) => <span key={i} className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white dark:bg-white dark:text-slate-900">{c.label}: {c.value} <button onClick={c.onRemove} className="rounded-full bg-white/20 p-0.5 hover:bg-white/30 dark:bg-slate-900/10"><X className="h-3 w-3" /></button></span>)}
                    <span className="text-xs text-slate-500 dark:text-slate-400">{formatNumber(report.totalCount)} رکورد</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {tab === 'report' ? (
            <div className="space-y-3">
              {/* انتخاب گزارش ویجت‌دار یا گزارش تحلیلی پیش‌فرض */}
              <div className="card flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-ink-500 dark:text-slate-400">نمای گزارش:</span>
                  <button
                    type="button"
                    onClick={() => setCustomReportId('__builtin__')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      customReportId === '__builtin__'
                        ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-300 dark:bg-brand-950/40 dark:text-brand-300'
                        : 'bg-ink-50 text-ink-500 hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-400'
                    }`}
                  >
                    تحلیل سریع سیستمی
                  </button>
                  {customReports.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setCustomReportId(String(r.id))}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        customReportId === String(r.id)
                          ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-300 dark:bg-brand-950/40 dark:text-brand-300'
                          : 'bg-ink-50 text-ink-500 hover:bg-slate-100 dark:bg-slate-800/60 dark:text-slate-400'
                      }`}
                    >
                      {r.name}{r.is_default ? ' (پیش‌فرض)' : ''}
                    </button>
                  ))}
                </div>
                {canManageWidgets && (
                  <button
                    type="button"
                    onClick={() => setTab('widgets')}
                    className="btn-secondary !h-8 !px-3 text-xs font-bold flex items-center gap-1.5 shadow-2xs"
                  >
                    <Plus className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                    <span>افزودن و طراحی ویجت‌ها (فلوشیت، فیلتر اکسل...)</span>
                  </button>
                )}
              </div>

              {customReportId === '__builtin__' ? (
                <DowntimeReportPanel records={report.sorted} />
              ) : loadingCustomReport ? (
                <TableSkeleton columns={6} />
              ) : runData ? (
                <TabReportPanel
                  run={runData}
                  tab={downtimeSchema}
                  onManageWidgets={canManageWidgets ? () => setTab('widgets') : undefined}
                />
              ) : null}
            </div>
          ) : (
            <>
              {report.error && <ErrorBanner message={report.error} onRetry={report.reload} />}

              {report.loading && !report.hasLoadedOnce && !report.debouncedSearch && !report.filters.search ? (
                <TableSkeleton columns={7} />
              ) : report.sorted.length === 0 && !report.debouncedSearch && !report.filters.search && !report.loading ? (
                <EmptyState
                  icon={<ClipboardList className="h-10 w-10" />}
                  title="توقفی یافت نشد"
                  description="با فیلترهای فعلی رکوردی یافت نشد."
                  action={
                    <div className="mt-3 flex gap-2">
                      <button className="btn-ghost" onClick={report.clearFilters}><X className="h-4 w-4" /> پاک کردن فیلترها</button>
                      {canCreate && <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> ثبت اولین توقف</button>}
                    </div>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {/* نوار خلاصه آماری قابل کلیک بالای جدول */}
                  {viewSettings.showTopSummaryBar && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                      <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                        <div className="text-[11px] font-bold text-slate-500">کل رویدادها / شیفت‌ها</div>
                        <div className="mt-1 flex items-baseline gap-1.5">
                          <span className="text-sm font-black text-ink-900 dark:text-white">{formatNumber(stats.total)}</span>
                          <span className="text-[10px] text-slate-400">({formatNumber(stats.groupCount)} شیفت)</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => cycleSummaryMode('downtime', 'مدت توقف')}
                        title="کلیک برای تغییر حالت محاسبه (مجموع/میانگین/بیشینه/کمینه)"
                        className="flex flex-col justify-between rounded-2xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 text-right transition hover:border-rose-400 dark:border-rose-900/50 dark:bg-rose-950/20"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                          <span>مدت توقف</span>
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] dark:bg-rose-900/60">
                            {DOWNTIME_AGG_LABEL[viewSettings.summaryModes.downtime]}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-black text-rose-600 tabular-nums" dir="ltr">
                          {formatHours(stats.downtimeVal)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => cycleSummaryMode('runtime', 'کارکرد مفید')}
                        title="کلیک برای تغییر حالت محاسبه"
                        className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5 text-right transition hover:border-emerald-400 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          <span>کارکرد مفید</span>
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] dark:bg-emerald-900/60">
                            {DOWNTIME_AGG_LABEL[viewSettings.summaryModes.runtime]}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-black text-emerald-600 tabular-nums" dir="ltr">
                          {formatHours(stats.runtimeVal)}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => cycleSummaryMode('efficiency', 'راندمان')}
                        title="کلیک برای تغییر حالت محاسبه"
                        className="flex flex-col justify-between rounded-2xl border border-brand-200 bg-white px-3.5 py-2.5 text-right transition hover:border-brand-400 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <span>راندمان زمانی</span>
                          <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[10px] text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                            {DOWNTIME_AGG_LABEL[viewSettings.summaryModes.efficiency]}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-black text-ink-900 dark:text-white">
                          {formatNumber(stats.efficiencyVal, 2)}٪
                        </div>
                      </button>

                      <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                        <div className="text-[11px] font-bold text-slate-500">با توقف / بدون توقف</div>
                        <div className="mt-1 flex items-center gap-2 text-xs font-bold">
                          <span className="text-rose-600">{formatNumber(stats.withDown)} با توقف</span>
                          <span className="text-slate-300">•</span>
                          <span className="text-emerald-600">{formatNumber(stats.withoutDown)} عادی</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* بدنه اصلی جدول و نوار ابزار جستجو (همیشه مانت‌شده) */}
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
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
                            <span>روزانه (شیفت)</span>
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

                        <span className="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {viewSettings.viewMode === 'grouped'
                            ? `${formatNumber(groupedLogs.length)} شیفت • ${formatNumber(report.totalCount)} ردیف`
                            : `${formatNumber(report.paginated.length)} از ${formatNumber(report.totalCount)} ردیف`}
                        </span>

                        {viewSettings.showSearchBox && (
                          <div className="relative flex flex-wrap items-center gap-1.5">
                            <select
                              value={report.filters.search_field ?? 'all'}
                              onChange={(e) => report.setSearchField(e.target.value)}
                              title="محدوده ستون جستجو"
                              className="h-8 rounded-lg border border-ink-200 bg-white px-2 text-[11px] font-semibold text-ink-700 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <option value="all">همه ستون‌ها</option>
                              <option value="meta.date">تاریخ (شمسی/میلادی)</option>
                              <option value="meta.line">خط تولید</option>
                              <option value="in.shift">شیفت</option>
                              <option value="in.device">دستگاه / کد</option>
                              <option value="in.failure_cause">علت خرابی</option>
                              <option value="in.downtime_hours">مدت توقف</option>
                              <option value="in.failure_description">توضیحات خرابی</option>
                              <option value="in.repair_description">اقدامات / تعمیرات</option>
                            </select>

                            <div className="relative">
                              <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={report.filters.search}
                                onChange={(e) => report.setSearch(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    report.commitSearchNow(report.filters.search)
                                  } else if (e.key === 'Escape') {
                                    report.commitSearchNow('')
                                  }
                                }}
                                placeholder="جستجو (دستگاه، علت، تاریخ شمسی، >2)..."
                                className="h-8 w-56 rounded-lg border border-ink-200 bg-white pr-8 pl-12 text-xs outline-none transition focus:w-72 focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              <div className="absolute left-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                                {report.loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-500" />}
                                {report.filters.search && (
                                  <button
                                    type="button"
                                    onClick={() => report.commitSearchNow('')}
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
                        {canViewSettingsModal && (
                          <button
                            type="button"
                            className="btn-secondary !h-7 !px-2.5 text-xs font-semibold flex items-center gap-1.5"
                            onClick={() => setViewSettingsOpen(true)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                            <span>تنظیمات نمایش و خلاصه</span>
                          </button>
                        )}
                        {viewSettings.viewMode === 'grouped' && (
                          <button
                            type="button"
                            className="btn-ghost !h-7 !px-2.5 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-slate-800"
                            onClick={toggleAllGroups}
                          >
                            {allGroupsExpanded ? 'بستن همه شیفت‌ها' : 'باز کردن همه شیفت‌ها'}
                          </button>
                        )}
                      </div>
                    </div>

                    {searchHelpOpen && (
                      <div className="border-b border-brand-200 bg-brand-50/60 px-4 py-2.5 text-[11px] text-ink-700 dark:border-brand-900/50 dark:bg-brand-950/20 dark:text-slate-300">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span><b>چند کلمه:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">فکی شیفت صبح</code></span>
                            <span><b>تاریخ شمسی/ماه:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">1405/09</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">آذر</code></span>
                            <span><b>مقایسه عددی:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">&gt;2</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">1..5</code></span>
                            <span><b>فیلدمحور:</b> <code className="rounded bg-white/80 px-1 dark:bg-slate-800">دستگاه:هیدروکن</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">علت:برق</code> یا <code className="rounded bg-white/80 px-1 dark:bg-slate-800">توقف&gt;3</code></span>
                          </div>
                          <button type="button" onClick={() => setSearchHelpOpen(false)} className="text-slate-400 hover:text-slate-700">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {report.debouncedSearch && (report.filters.date_from || report.filters.date_to || report.filters.line || report.filters.shift || report.filters.device || report.filters.failure_cause) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/70 px-4 py-2 text-[11px] text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/25 dark:text-amber-200">
                        <span>
                          نتایج جستجو برای «<b>{report.debouncedSearch}</b>» در محدوده فیلتر فعلی ({formatNumber(report.totalCount)} مورد).
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            report.setFilters((f) => ({
                              ...f,
                              date_from: '',
                              date_to: '',
                              line: undefined,
                              shift: undefined,
                              device: undefined,
                              failure_cause: undefined,
                            }))
                          }
                          className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                        >
                          جستجو در کل تاریخ‌ها و خطوط
                        </button>
                      </div>
                    )}

                    {report.loading && report.sorted.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-brand-600" />
                        در حال جستجو و دریافت اطلاعات...
                      </div>
                    ) : report.sorted.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        هیچ توقفی با عبارت «{report.debouncedSearch || report.filters.search}» مطابقت ندارد.
                      </div>
                    ) : viewSettings.viewMode === 'flat' ? (
                      /* حالت جدول کامل اکسل‌مانند */
                      <div className={`overflow-x-auto transition-opacity ${report.loading ? 'opacity-60' : ''}`}>
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50/80 text-right text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                              <th className="px-3 py-3 text-center">#</th>
                              {colVisible('date') && <th className="px-3 py-3 whitespace-nowrap">تاریخ</th>}
                              {colVisible('line') && <th className="px-3 py-3 whitespace-nowrap">خط تولید</th>}
                              {colVisible('shift') && <th className="px-3 py-3 whitespace-nowrap">شیفت</th>}
                              {colVisible('device') && <th className="px-3 py-3 whitespace-nowrap">دستگاه</th>}
                              {colVisible('failure_cause') && <th className="px-3 py-3 whitespace-nowrap">علت خرابی</th>}
                              {colVisible('downtime_hours') && <th className="px-3 py-3 text-center whitespace-nowrap">مدت توقف</th>}
                              {colVisible('runtime_hours') && <th className="px-3 py-3 text-center whitespace-nowrap">کارکرد مفید</th>}
                              {colVisible('efficiency') && <th className="px-3 py-3 text-center whitespace-nowrap">راندمان</th>}
                              {colVisible('failure_description') && <th className="px-3 py-3 whitespace-nowrap">توضیحات خرابی</th>}
                              {colVisible('repair_description') && <th className="px-3 py-3 whitespace-nowrap">اقدامات / تعمیرات</th>}
                              <th className="px-3 py-3 text-center whitespace-nowrap">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {report.paginated.map((r, idx) => (
                              <tr key={r.id} className="transition hover:bg-brand-50/30 dark:hover:bg-slate-800/40">
                                <td className="px-3 py-2.5 text-center text-[11px] font-mono text-slate-400">
                                  {(report.page - 1) * report.pageSize + idx + 1}
                                </td>
                                {colVisible('date') && (
                                  <td className="px-3 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                    <HighlightText text={formatDate(r.date)} query={report.debouncedSearch} />
                                  </td>
                                )}
                                {colVisible('line') && (
                                  <td className="px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    <HighlightText text={r.line?.name ?? '—'} query={report.debouncedSearch} />
                                  </td>
                                )}
                                {colVisible('shift') && (
                                  <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    <HighlightText text={r.shift?.name ?? '—'} query={report.debouncedSearch} />
                                  </td>
                                )}
                                {colVisible('device') && (
                                  <td className="px-3 py-2.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                    <HighlightText
                                      text={r.device ? `${r.device.code ? r.device.code + ' - ' : ''}${r.device.name}` : 'توقف کل خط'}
                                      query={report.debouncedSearch}
                                    />
                                  </td>
                                )}
                                {colVisible('failure_cause') && (
                                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                                    {r.failure_cause ? (
                                      <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/50">
                                        <HighlightText text={r.failure_cause.title} query={report.debouncedSearch} />
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                )}
                                {colVisible('downtime_hours') && (
                                  <td className="px-3 py-2.5 text-center text-xs font-bold text-rose-600 tabular-nums whitespace-nowrap" dir="ltr">
                                    {formatHours(r.downtime_hours)}
                                  </td>
                                )}
                                {colVisible('runtime_hours') && (
                                  <td className="px-3 py-2.5 text-center text-xs font-bold text-emerald-600 tabular-nums whitespace-nowrap" dir="ltr">
                                    {formatHours(r.runtime_hours)}
                                  </td>
                                )}
                                {colVisible('efficiency') && (
                                  <td className="px-3 py-2.5 text-center text-xs font-bold whitespace-nowrap">
                                    {r.efficiency != null ? `${round2(r.efficiency)}٪` : '—'}
                                  </td>
                                )}
                                {colVisible('failure_description') && (
                                  <td className="max-w-[200px] truncate px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300" title={r.failure_description || ''}>
                                    <HighlightText text={r.failure_description || '—'} query={report.debouncedSearch} />
                                  </td>
                                )}
                                {colVisible('repair_description') && (
                                  <td className="max-w-[200px] truncate px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300" title={r.repair_description || ''}>
                                    <HighlightText text={r.repair_description || '—'} query={report.debouncedSearch} />
                                  </td>
                                )}
                                <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                  <div className="flex items-center justify-center gap-1">
                                    {canEdit && (
                                      <button className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800" onClick={() => openEdit(r)} title="ویرایش">
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40" onClick={() => setConfirmId(r.id)} title="حذف">
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      /* حالت گروه‌بندی روزانه / به تفکیک شیفت */
                      <div className={`overflow-x-auto transition-opacity ${report.loading ? 'opacity-60' : ''}`}>
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50/80 text-right text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                              <th className="whitespace-nowrap px-4 py-3">تاریخ (روز)</th>
                              {colVisible('line') && <th className="whitespace-nowrap px-4 py-3">خط تولید</th>}
                              {colVisible('shift') && <th className="whitespace-nowrap px-4 py-3">شیفت</th>}
                              <th className="px-4 py-3">علل و دستگاه‌های خرابی</th>
                              {colVisible('runtime_hours') && <th className="whitespace-nowrap px-4 py-3 text-center">کارکرد مفید</th>}
                              {colVisible('downtime_hours') && <th className="whitespace-nowrap px-4 py-3 text-center">مجموع توقف</th>}
                              {colVisible('efficiency') && <th className="whitespace-nowrap px-4 py-3 text-center">راندمان</th>}
                              <th className="whitespace-nowrap px-4 py-3 text-center">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {paginatedGroups.map((g, gIdx) => {
                              const isExpanded = isGroupExpanded(g.key, gIdx)
                              const hasDowntime = g.totalDowntime > 0
                              const colSpanCount =
                                3 +
                                (colVisible('line') ? 1 : 0) +
                                (colVisible('shift') ? 1 : 0) +
                                (colVisible('runtime_hours') ? 1 : 0) +
                                (colVisible('downtime_hours') ? 1 : 0) +
                                (colVisible('efficiency') ? 1 : 0)
                              return (
                                <Fragment key={g.key}>
                                  <tr
                                    className="group cursor-pointer bg-slate-50/90 font-medium transition hover:bg-brand-50/40 dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                    onClick={() => toggleGroup(g.key, gIdx)}
                                  >
                                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                                      <div className="flex items-center gap-2">
                                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white text-slate-600 shadow-xs transition group-hover:bg-brand-100 group-hover:text-brand-700 dark:bg-slate-700 dark:text-slate-200">
                                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                        </span>
                                        <div>
                                          <div className="font-bold">
                                            <HighlightText text={formatDate(g.date)} query={report.debouncedSearch} />
                                          </div>
                                          <div className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                                            {formatDateWithWeekday(g.date).split('،')[0] || g.dayOfWeek || ''}
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    {colVisible('line') && (
                                      <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300 font-medium">
                                        <HighlightText text={g.line.name} query={report.debouncedSearch} />
                                      </td>
                                    )}
                                    {colVisible('shift') && (
                                      <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">
                                        <div><HighlightText text={g.shift.name} query={report.debouncedSearch} /></div>
                                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                          طول شیفت: {formatHours(g.shiftHours)}
                                        </div>
                                      </td>
                                    )}
                                    <td className="px-4 py-3">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${
                                          hasDowntime
                                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/50'
                                            : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                                        }`}>
                                          {hasDowntime ? `${formatNumber(g.records.length)} خرابی` : 'بدون توقف'}
                                        </span>
                                        {g.causes.map((c, i) => (
                                          <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                            <HighlightText text={c} query={report.debouncedSearch} />
                                          </span>
                                        ))}
                                        {g.devices.length > 0 && (
                                          <span className="text-[11px] text-slate-400">
                                            (<HighlightText text={g.devices.slice(0, 2).join('، ')} query={report.debouncedSearch} />{g.devices.length > 2 ? '...' : ''})
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    {colVisible('runtime_hours') && (
                                      <td className="whitespace-nowrap px-4 py-3 text-center">
                                        <span className="font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 text-base" dir="ltr">
                                          {formatHours(g.usefulRuntime)}
                                        </span>
                                      </td>
                                    )}
                                    {colVisible('downtime_hours') && (
                                      <td className="whitespace-nowrap px-4 py-3 text-center">
                                        <span className={hasDowntime ? 'font-extrabold tabular-nums text-rose-600 dark:text-rose-400 text-base' : 'tabular-nums text-slate-300 dark:text-slate-600'} dir="ltr">
                                          {formatHours(g.totalDowntime)}
                                        </span>
                                      </td>
                                    )}
                                    {colVisible('efficiency') && (
                                      <td className="whitespace-nowrap px-4 py-3 text-center">
                                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-black ${
                                          g.efficiency >= 85
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                            : g.efficiency >= 60
                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                        }`}>
                                          {formatNumber(g.efficiency, 2)}٪
                                        </span>
                                      </td>
                                    )}
                                    <td className="whitespace-nowrap px-4 py-3 text-center">
                                      <button
                                        type="button"
                                        className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
                                        onClick={(e) => { e.stopPropagation(); toggleGroup(g.key, gIdx) }}
                                      >
                                        {isExpanded ? 'بستن جزئیات' : 'مشاهده خرابی‌ها'}
                                      </button>
                                    </td>
                                  </tr>

                                  {isExpanded && (
                                    <tr className="bg-slate-50/50 dark:bg-slate-900/50">
                                      <td colSpan={colSpanCount} className="p-0">
                                        <div className="border-t border-b border-slate-200/80 bg-white/60 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                                          <div className="mb-2.5 flex items-center justify-between">
                                            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                                              <Layers className="h-3.5 w-3.5 text-brand-600" />
                                              <span>لیست خرابی‌ها و توقف‌های ثبت‌شده ({formatNumber(g.records.length)} مورد)</span>
                                            </div>
                                            {canCreate && (
                                              <button
                                                type="button"
                                                className="btn-ghost !h-7 !px-2 text-xs font-medium text-brand-600 dark:text-brand-400"
                                                onClick={() => {
                                                  setEditing(null)
                                                  setForm({
                                                    line: String(g.line.id),
                                                    shift: String(g.shift.id),
                                                    date: g.date,
                                                    rows: [{ ...emptyRow }],
                                                  })
                                                  setModalOpen(true)
                                                }}
                                              >
                                                <Plus className="h-3.5 w-3.5" /> افزودن خرابی به این شیفت
                                              </button>
                                            )}
                                          </div>

                                          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                                            <table className="w-full text-xs">
                                              <thead>
                                                <tr className="border-b border-slate-200 bg-slate-50 text-right font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                                                  <th className="px-3 py-2 w-10 text-center">#</th>
                                                  {colVisible('device') && <th className="px-3 py-2">دستگاه</th>}
                                                  {colVisible('failure_cause') && <th className="px-3 py-2">علت خرابی</th>}
                                                  {colVisible('downtime_hours') && <th className="px-3 py-2">مدت توقف</th>}
                                                  {colVisible('failure_description') && <th className="px-3 py-2">توضیحات خرابی</th>}
                                                  {colVisible('repair_description') && <th className="px-3 py-2">اقدامات / تعمیرات</th>}
                                                  <th className="px-3 py-2 text-center w-24">عملیات</th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {g.records.map((r, rIdx) => (
                                                  <tr key={r.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                    <td className="px-3 py-2 text-center text-slate-400 font-mono">
                                                      {rIdx + 1}
                                                    </td>
                                                    {colVisible('device') && (
                                                      <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                                                        <HighlightText
                                                          text={r.device ? `${r.device.code ? r.device.code + ' - ' : ''}${r.device.name}` : 'توقف کل خط'}
                                                          query={report.debouncedSearch}
                                                        />
                                                      </td>
                                                    )}
                                                    {colVisible('failure_cause') && (
                                                      <td className="px-3 py-2">
                                                        {r.failure_cause ? (
                                                          <span className="inline-flex rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/50">
                                                            <HighlightText text={r.failure_cause.title} query={report.debouncedSearch} />
                                                          </span>
                                                        ) : (
                                                          <span className="text-slate-400">—</span>
                                                        )}
                                                      </td>
                                                    )}
                                                    {colVisible('downtime_hours') && (
                                                      <td className="px-3 py-2 font-bold text-rose-600 dark:text-rose-400 tabular-nums" dir="ltr">
                                                        {formatHours(r.downtime_hours)}
                                                      </td>
                                                    )}
                                                    {colVisible('failure_description') && (
                                                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-xs truncate" title={r.failure_description || ''}>
                                                        <HighlightText text={r.failure_description || '—'} query={report.debouncedSearch} />
                                                      </td>
                                                    )}
                                                    {colVisible('repair_description') && (
                                                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-xs truncate" title={r.repair_description || ''}>
                                                        <HighlightText text={r.repair_description || '—'} query={report.debouncedSearch} />
                                                      </td>
                                                    )}
                                                    <td className="px-3 py-2 text-center">
                                                      <div className="flex items-center justify-center gap-1">
                                                        {canEdit && (
                                                          <button
                                                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                                                            onClick={() => openEdit(r)}
                                                            title="ویرایش"
                                                          >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                          </button>
                                                        )}
                                                        {canDelete && (
                                                          <button
                                                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                                                            onClick={() => setConfirmId(r.id)}
                                                            title="حذف"
                                                          >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                          </button>
                                                        )}
                                                      </div>
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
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

                    {/* صفحه‌بندی پایین جدول */}
                    {report.sorted.length > 0 && (
                      <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50/50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                        {viewSettings.viewMode === 'flat' ? (
                          <>
                            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              نمایش {Math.min((report.page - 1) * report.pageSize + 1, report.totalCount)} تا {Math.min(report.page * report.pageSize, report.totalCount)} از {formatNumber(report.totalCount)} ردیف
                            </span>
                            <Pagination currentPage={report.page} totalPages={report.totalPages} onPageChange={report.setPage} />
                          </>
                        ) : (
                          <>
                            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              نمایش {Math.min((groupPage - 1) * groupPageSize + 1, groupedLogs.length)} تا {Math.min(groupPage * groupPageSize, groupedLogs.length)} از {formatNumber(groupedLogs.length)} شیفت روزانه ({formatNumber(report.totalCount)} رکورد خرابی)
                            </span>
                            <Pagination currentPage={groupPage} totalPages={totalGroupPages} onPageChange={setGroupPage} />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'ویرایش توقف خط تولید' : 'ثبت توقف خط تولید'} subtitle={selectedFactory?.name} size="lg" footer={<><button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit} disabled={saving}>{saving ? 'در حال ذخیره...' : editing ? 'ذخیره تغییرات' : 'ثبت توقف'}</button></>}>
        <LogForm form={form} setForm={setForm} editing={editing} allowedLines={allowedLines} allowedReasons={allowedReasons} />
      </Modal>
      <Modal open={confirmId != null} onClose={() => setConfirmId(null)} title="حذف توقف" footer={<><button className="btn-ghost" onClick={() => setConfirmId(null)}>انصراف</button><button className="btn-danger" onClick={confirmDelete}><Trash2 className="h-4 w-4" /> حذف قطعی</button></>}>
        <p className="text-sm text-ink-600 dark:text-slate-300">آیا از حذف این توقف خط تولید اطمینان دارید؟ این عمل قابل بازگشت نیست.</p>
      </Modal>

      <BulkDowntimeModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        onSuccess={() => report.reload()}
        tabId={selectedTab.id}
        allowedLines={allowedLines}
        failureReasons={allowedReasons}
      />

      <DowntimeViewSettingsModal
        open={viewSettingsOpen}
        onClose={() => setViewSettingsOpen(false)}
        settings={viewSettings}
        onUpdateSettings={updateViewSettings}
        onResetAll={resetViewSettings}
      />
    </div>
  )
}
