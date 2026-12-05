import { useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  Layers,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react'
import Modal from '../ui/Modal'
import { createFactoryTabWidget } from '../../api/factoryTabs'
import type { FactoryTabWidget, FactoryTabWidgetType, FilterRule, WidgetLayoutConfig } from '../../types'
import type { FilterFieldOption } from './FilterRuleEditor'

export interface BulkWidgetCandidate {
  selected: boolean
  widget_type: FactoryTabWidgetType
  title: string
  is_active: boolean
  config: Record<string, unknown>
}

interface BulkSubmitResult {
  created_count: number
  failed_count: number
  results: { index: number; ok: boolean; id?: number; title?: string; error?: string }[]
}

type ImportMode = 'json' | 'csv' | 'svg' | 'export' | 'guide'
type SvgTargetMode = 'widgets' | 'flowsheet'

const VALID_TYPES = new Set<FactoryTabWidgetType>([
  'kpi',
  'stat_table',
  'group_table',
  'chart',
  'filtered_list',
  'flowsheet',
])

const TYPE_LABEL: Record<FactoryTabWidgetType, string> = {
  kpi: 'شاخص (KPI)',
  stat_table: 'جدول آماری',
  group_table: 'جدول گروه‌بندی',
  chart: 'نمودار',
  filtered_list: 'لیست فیلترشده',
  flowsheet: 'فلوشیت',
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u200c]+/g, '_')
}

function resolveCol(row: Record<string, unknown>, aliases: string[]): string {
  for (const k of Object.keys(row)) {
    const norm = normalizeHeader(k)
    if (aliases.includes(norm)) {
      const v = row[k]
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim()
    }
  }
  return ''
}

function parseWidgetType(raw: string, fallback: FactoryTabWidgetType = 'kpi'): FactoryTabWidgetType {
  const s = raw.trim().toLowerCase()
  if (VALID_TYPES.has(s as FactoryTabWidgetType)) return s as FactoryTabWidgetType
  if (s === 'شاخص' || s === 'کی‌پی‌آی') return 'kpi'
  if (s === 'جدول_آماری' || s === 'جدول') return 'stat_table'
  if (s === 'جدول_گروه‌بندی' || s === 'گروه‌بندی') return 'group_table'
  if (s === 'نمودار') return 'chart'
  if (s === 'لیست' || s === 'اکسل') return 'filtered_list'
  if (s === 'فلوشیت') return 'flowsheet'
  return fallback
}

function buildConfigFromRow(
  row: Record<string, unknown>,
  wtype: FactoryTabWidgetType,
  title: string,
  defaultField: string,
): Record<string, unknown> {
  const configJsonRaw = resolveCol(row, ['config', 'config_json', 'تنظیمات'])
  let baseCfg: Record<string, unknown> = {}
  if (configJsonRaw) {
    try {
      const parsed = JSON.parse(configJsonRaw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        baseCfg = parsed as Record<string, unknown>
      }
    } catch {
      // نادیده گرفتن JSON نامعتبر و ساخت خودکار از ستون‌ها
    }
  }

  const field = resolveCol(row, ['field', 'فیلد']) || defaultField
  const stat = resolveCol(row, ['stat', 'تجمیع']) || 'sum'
  const unit = resolveCol(row, ['unit', 'واحد'])
  const formula = resolveCol(row, ['formula', 'فرمول'])
  const fField = resolveCol(row, ['filter_field', 'فیلد_فیلتر'])
  const fOp = (resolveCol(row, ['filter_op', 'عملگر_فیلتر']) || 'eq') as FilterRule['op']
  const fVal = resolveCol(row, ['filter_value', 'مقدار_فیلتر'])
  const rules: FilterRule[] = fField ? [{ field: fField, op: fOp, value: fVal }] : []

  if (Object.keys(baseCfg).length === 0) {
    if (wtype === 'kpi') {
      const kind = formula ? 'formula' : field ? 'stat' : 'count'
      const card: Record<string, unknown> =
        kind === 'formula'
          ? { key: 'k1', kind: 'formula', label: title, formula }
          : kind === 'stat'
            ? { key: 'k1', kind: 'stat', label: title, field, stat, sub_stats: [] }
            : { key: 'k1', kind: 'count', label: title }
      if (unit) card.unit = unit
      if (rules.length) {
        card.rules = rules
        card.match = 'all'
      }
      baseCfg = { cards: [card] }
    } else if (wtype === 'stat_table') {
      baseCfg = { sources: ['out', 'in'], stats: ['sum', 'avg'], ...(field ? { fields: [field] } : {}) }
    } else if (wtype === 'group_table') {
      const groupBy = resolveCol(row, ['group_by', 'گروه‌بندی']) || 'line'
      baseCfg = {
        group_by: groupBy,
        stats: ['sum', 'avg'],
        sort: 'count_desc',
        limit: 50,
        include_total: true,
        ...(field ? { fields: [field] } : {}),
      }
    } else if (wtype === 'chart') {
      const chart = resolveCol(row, ['chart', 'نوع_نمودار']) || 'bar'
      const groupBy = resolveCol(row, ['group_by', 'گروه‌بندی']) || 'date'
      baseCfg = {
        chart,
        group_by: groupBy,
        value: field ? { field, stat } : 'count',
        sort: 'label_asc',
        limit: 15,
      }
    } else if (wtype === 'filtered_list') {
      baseCfg = {
        rules,
        match: 'all',
        search: '',
        sort_by: 'meta.date',
        sort_dir: 'desc',
        limit: 500,
        show_summary: true,
      }
    }
  }

  const section = resolveCol(row, ['section', 'بخش', 'گروه'])
  const colSpan = resolveCol(row, ['col_span', 'عرض'])
  if (section || (colSpan && ['half', 'third'].includes(colSpan))) {
    const layout: WidgetLayoutConfig = {
      ...((baseCfg.layout as WidgetLayoutConfig | undefined) ?? {}),
      ...(section ? { section } : {}),
      ...(colSpan === 'half' || colSpan === 'third' ? { col_span: colSpan } : {}),
    }
    baseCfg.layout = layout
  }
  return baseCfg
}

function parseJsonWidgets(text: string): BulkWidgetCandidate[] {
  const parsed: unknown = JSON.parse(text)
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { widgets?: unknown[] }).widgets)
      ? (parsed as { widgets: unknown[] }).widgets
      : parsed && typeof parsed === 'object' && 'widget_type' in parsed
        ? [parsed]
        : null
  if (!arr) throw new Error('JSON باید آرایه‌ای از ویجت‌ها یا آبجکتی شامل کلید widgets باشد.')

  return arr
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((item, idx) => {
      const wtype = parseWidgetType(String(item.widget_type ?? 'kpi'))
      const cfg =
        item.config && typeof item.config === 'object' && !Array.isArray(item.config)
          ? ({ ...item.config } as Record<string, unknown>)
          : {}
      // حذف parent_id قبلی هنگام وارد کردن گروهی چون شناسه‌ها در تب مقصد جدید هستند
      if (cfg.layout && typeof cfg.layout === 'object') {
        const lay = { ...(cfg.layout as Record<string, unknown>) }
        delete lay.parent_id
        if (Object.keys(lay).length > 0) cfg.layout = lay
        else delete cfg.layout
      }
      return {
        selected: true,
        widget_type: wtype,
        title: String(item.title ?? `ویجت ${idx + 1}`).slice(0, 100),
        is_active: item.is_active !== false,
        config: cfg,
      }
    })
}

function parseSvgWidgets(
  svgText: string,
  targetMode: SvgTargetMode,
  defaultField: string,
): BulkWidgetCandidate[] {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const parserErr = doc.querySelector('parsererror')
  if (parserErr) throw new Error('ساختار XML/SVG معتبر نیست.')

  const svgEl = doc.querySelector('svg')
  if (!svgEl) throw new Error('تگ ریشه <svg> یافت نشد.')

  // اگر متادیتای JSON داخل <svg> یا data-widgets وجود دارد، مستقیم همان را بخوان
  const metaJson =
    svgEl.getAttribute('data-widgets') ||
    svgEl.querySelector('metadata')?.textContent?.trim() ||
    ''
  if (metaJson.startsWith('[') || metaJson.startsWith('{')) {
    try {
      return parseJsonWidgets(metaJson)
    } catch {
      // ادامه به استخراج برداری المان‌های SVG
    }
  }

  // استخراج المان‌های دارای برچسب (<g>, <rect>, <circle>, <text>)
  const items: {
    id: string
    label: string
    wtype: FactoryTabWidgetType
    field: string
    stat: string
    section: string
    x: number
    y: number
    color: string
  }[] = []

  const seenLabels = new Set<string>()
  const groups = Array.from(svgEl.querySelectorAll('g'))
  groups.forEach((g, idx) => {
    const titleEl = g.querySelector(':scope > title')
    const textEl = g.querySelector('text')
    const shapeEl = g.querySelector('rect, circle, ellipse, polygon')
    const label = (
      g.getAttribute('data-title') ||
      g.getAttribute('aria-label') ||
      titleEl?.textContent ||
      textEl?.textContent ||
      g.getAttribute('id') ||
      ''
    ).trim()
    if (!label || seenLabels.has(label)) return
    seenLabels.add(label)

    const x = Number(
      shapeEl?.getAttribute('x') ??
        shapeEl?.getAttribute('cx') ??
        textEl?.getAttribute('x') ??
        100 + (idx % 4) * 240,
    )
    const y = Number(
      shapeEl?.getAttribute('y') ??
        shapeEl?.getAttribute('cy') ??
        textEl?.getAttribute('y') ??
        100 + Math.floor(idx / 4) * 200,
    )
    items.push({
      id: g.getAttribute('id') || `svg_${idx + 1}`,
      label,
      wtype: parseWidgetType(g.getAttribute('data-widget-type') || g.getAttribute('data-type') || 'kpi'),
      field: g.getAttribute('data-field') || defaultField,
      stat: g.getAttribute('data-stat') || 'sum',
      section: g.getAttribute('data-section') || '',
      x: Number.isFinite(x) ? x : 100 + (idx % 4) * 240,
      y: Number.isFinite(y) ? y : 100 + Math.floor(idx / 4) * 200,
      color: shapeEl?.getAttribute('fill') || '#0f2040',
    })
  })

  if (items.length === 0) {
    // جستجوی مستقیم <text> یا شکل‌های دارای id/title در سطح SVG
    const directNodes = Array.from(svgEl.querySelectorAll('text, rect[data-title], rect[id], circle[data-title]'))
    directNodes.forEach((el, idx) => {
      const label = (
        el.getAttribute('data-title') ||
        el.textContent ||
        el.getAttribute('id') ||
        ''
      ).trim()
      if (!label || seenLabels.has(label)) return
      seenLabels.add(label)
      const x = Number(el.getAttribute('x') ?? el.getAttribute('cx') ?? 100 + (idx % 4) * 240)
      const y = Number(el.getAttribute('y') ?? el.getAttribute('cy') ?? 100 + Math.floor(idx / 4) * 200)
      items.push({
        id: el.getAttribute('id') || `svg_el_${idx + 1}`,
        label,
        wtype: parseWidgetType(el.getAttribute('data-widget-type') || el.getAttribute('data-type') || 'kpi'),
        field: el.getAttribute('data-field') || defaultField,
        stat: el.getAttribute('data-stat') || 'sum',
        section: el.getAttribute('data-section') || '',
        x: Number.isFinite(x) ? x : 100 + (idx % 4) * 240,
        y: Number.isFinite(y) ? y : 100 + Math.floor(idx / 4) * 200,
        color: '#0f2040',
      })
    })
  }

  if (items.length === 0) {
    throw new Error('هیچ المان برچسب‌دار (<g>، <text> یا data-title) در فایل SVG پیدا نشد.')
  }

  if (targetMode === 'flowsheet') {
    const nodes = items.slice(0, 60).map((it) => ({
      id: it.id,
      label: it.label,
      code: '',
      icon: 'generic_machine',
      stage: it.section || 'general',
      color: it.color.startsWith('#') ? it.color : '#0f2040',
      x: Math.max(40, Math.min(2800, it.x)),
      y: Math.max(40, Math.min(2000, it.y)),
      filters: [],
      callout: {
        enabled: true,
        position: 'bottom',
        title: it.label,
        rows: it.field
          ? [{ key: 'r1', label: 'جمع مقدار', mode: 'agg', field: it.field, stat: it.stat, filters: [] }]
          : [{ key: 'r1', label: 'تعداد رکورد', mode: 'count', filters: [] }],
      },
    }))
    return [
      {
        selected: true,
        widget_type: 'flowsheet',
        title: svgEl.getAttribute('data-title') || 'فلوشیت واردشده از SVG',
        is_active: true,
        config: {
          canvas: { width: 1200, height: 680, direction: 'rtl', show_grid: true },
          zones: [],
          nodes,
          edges: [],
        },
      },
    ]
  }

  return items.map((it) => {
    const card: Record<string, unknown> = it.field
      ? { key: 'k1', kind: 'stat', label: it.label, field: it.field, stat: it.stat, sub_stats: [] }
      : { key: 'k1', kind: 'count', label: it.label }
    const cfg: Record<string, unknown> = { cards: [card] }
    if (it.section) cfg.layout = { section: it.section, col_span: 'half' }
    else cfg.layout = { col_span: 'half' }
    return {
      selected: true,
      widget_type: it.wtype,
      title: it.label.slice(0, 100),
      is_active: true,
      config: cfg,
    }
  })
}

export default function BulkWidgetsModal({
  open,
  onClose,
  reportId,
  ensureReport,
  existingWidgets,
  numericRefs,
  allFilterFields,
  metricKeys,
  notify,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  reportId?: number | null
  ensureReport: () => Promise<number | null>
  existingWidgets: FactoryTabWidget[]
  numericRefs: { ref: string; label: string }[]
  allFilterFields: FilterFieldOption[]
  metricKeys: string[]
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void
  onSuccess: () => void
}) {
  const [mode, setMode] = useState<ImportMode>('json')
  const [rawText, setRawText] = useState('')
  const [svgTarget, setSvgTarget] = useState<SvgTargetMode>('widgets')
  const [groupKpiRows, setGroupKpiRows] = useState(false)
  const [candidates, setCandidates] = useState<BulkWidgetCandidate[]>([])
  const [parseError, setParseError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<BulkSubmitResult | null>(null)

  const defaultField = numericRefs[0]?.ref ?? ''

  const exportJsonText = useMemo(
    () =>
      JSON.stringify(
        existingWidgets.map((w) => ({
          widget_type: w.widget_type,
          title: w.title,
          order: w.order,
          is_active: w.is_active,
          config: w.config,
        })),
        null,
        2,
      ),
    [existingWidgets],
  )

  const parseCsvRows = (rows: Record<string, unknown>[]): BulkWidgetCandidate[] => {
    if (!rows.length) throw new Error('هیچ سطری در فایل یا متن CSV یافت نشد.')
    if (groupKpiRows) {
      // گروه‌بندی ردیف‌های KPI هم‌عنوان یا هم‌بخش در یک ویجت KPI چندکارته
      const grouped = new Map<string, BulkWidgetCandidate>()
      const others: BulkWidgetCandidate[] = []
      rows.forEach((r, idx) => {
        const wtype = parseWidgetType(resolveCol(r, ['widget_type', 'نوع_ویجت', 'نوع']) || 'kpi')
        const rawTitle = resolveCol(r, ['title', 'عنوان', 'ویجت']) || `شاخص‌های ${idx + 1}`
        const cardTitle = resolveCol(r, ['card_label', 'برچسب_کارت', 'title', 'عنوان']) || `کارت ${idx + 1}`
        const section = resolveCol(r, ['section', 'بخش', 'گروه'])
        if (wtype !== 'kpi') {
          others.push({
            selected: true,
            widget_type: wtype,
            title: rawTitle.slice(0, 100),
            is_active: true,
            config: buildConfigFromRow(r, wtype, rawTitle, defaultField),
          })
          return
        }
        const gKey = resolveCol(r, ['widget_title', 'عنوان_ویجت']) || section || 'شاخص‌های کلیدی (KPI)'
        const singleCfg = buildConfigFromRow(r, 'kpi', cardTitle, defaultField)
        const card = ((singleCfg.cards as Record<string, unknown>[] | undefined) ?? [])[0]
        if (!grouped.has(gKey)) {
          grouped.set(gKey, {
            selected: true,
            widget_type: 'kpi',
            title: gKey.slice(0, 100),
            is_active: true,
            config: {
              cards: card ? [{ ...card, key: 'k1' }] : [],
              ...(section ? { layout: { section } } : {}),
            },
          })
        } else if (card) {
          const entry = grouped.get(gKey)!
          const curCards = (entry.config.cards as Record<string, unknown>[]) ?? []
          curCards.push({ ...card, key: `k${curCards.length + 1}` })
        }
      })
      return [...Array.from(grouped.values()), ...others]
    }

    return rows.map((r, idx) => {
      const wtype = parseWidgetType(resolveCol(r, ['widget_type', 'نوع_ویجت', 'نوع']) || 'kpi')
      const title = resolveCol(r, ['title', 'عنوان']) || `ویجت ${idx + 1}`
      return {
        selected: true,
        widget_type: wtype,
        title: title.slice(0, 100),
        is_active: true,
        config: buildConfigFromRow(r, wtype, title, defaultField),
      }
    })
  }

  const runParseText = (text: string, curMode = mode, curSvgTarget = svgTarget) => {
    setParseError(null)
    setResult(null)
    if (!text.trim()) {
      setCandidates([])
      return
    }
    try {
      if (curMode === 'json') {
        setCandidates(parseJsonWidgets(text))
      } else if (curMode === 'svg') {
        setCandidates(parseSvgWidgets(text, curSvgTarget, defaultField))
      } else if (curMode === 'csv') {
        const wb = XLSX.read(text, { type: 'string' })
        const sheet = wb.Sheets[wb.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
        setCandidates(parseCsvRows(rows))
      }
    } catch (e: unknown) {
      setCandidates([])
      setParseError(e instanceof Error ? e.message : 'خطا در خواندن داده‌ها')
    }
  }

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return
    setParseError(null)
    setResult(null)
    const lower = file.name.toLowerCase()
    try {
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer()
        const wb = XLSX.read(buf, { type: 'array' })
        const sheet = wb.Sheets[wb.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
        setMode('csv')
        setCandidates(parseCsvRows(rows))
        setRawText(XLSX.utils.sheet_to_csv(sheet))
        return
      }
      const txt = await file.text()
      setRawText(txt)
      if (lower.endsWith('.svg')) {
        setMode('svg')
        runParseText(txt, 'svg', svgTarget)
      } else if (lower.endsWith('.csv')) {
        setMode('csv')
        runParseText(txt, 'csv', svgTarget)
      } else {
        setMode('json')
        runParseText(txt, 'json', svgTarget)
      }
    } catch (e: unknown) {
      setParseError(e instanceof Error ? e.message : 'خطا در خواندن فایل')
    }
  }

  const downloadSampleCsv = () => {
    const f1 = defaultField || 'in.field'
    const csvContent =
      '\uFEFF' +
      [
        'widget_type,title,section,col_span,field,stat,unit,filter_field,filter_op,filter_value',
        `kpi,مجموع کل ${numericRefs[0]?.label ?? 'مقدار'},شاخص‌های اصلی,half,${f1},sum,,,`,
        `kpi,میانگین ${numericRefs[0]?.label ?? 'مقدار'},شاخص‌های اصلی,half,${f1},avg,,,`,
        `stat_table,جدول آماری تفکیکی,تحلیل عددی,full,${f1},sum,,,`,
        `chart,نمودار روند زمانی,تحلیل عددی,full,${f1},sum,,,`,
      ].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'widgets-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const downloadExportJson = () => {
    const blob = new Blob([exportJsonText], { type: 'application/json;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'widgets-export.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const insertSample = () => {
    const f1 = defaultField || 'in.stop_hours'
    if (mode === 'json') {
      const sample = JSON.stringify(
        [
          {
            widget_type: 'kpi',
            title: 'شاخص‌های نمونه گروهی',
            config: {
              layout: { section: 'نمای کلی', col_span: 'half' },
              cards: [
                { key: 'k1', kind: 'count', label: 'تعداد رکوردها' },
                ...(defaultField
                  ? [{ key: 'k2', kind: 'stat', label: numericRefs[0].label, field: f1, stat: 'sum', sub_stats: [] }]
                  : []),
              ],
            },
          },
          {
            widget_type: 'stat_table',
            title: 'جدول آماری کامل',
            config: { sources: ['out', 'in'], stats: ['sum', 'avg'], layout: { section: 'نمای کلی', col_span: 'half' } },
          },
        ],
        null,
        2,
      )
      setRawText(sample)
      runParseText(sample, 'json')
    } else if (mode === 'svg') {
      const sample = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" data-title="فلوشیت نمونه معدن">
  <g id="node_1" data-title="سنگ‌شکن اولیه" data-field="${f1}" data-stat="sum" data-section="خردایش">
    <rect x="80" y="90" width="140" height="70" fill="#0f2040" />
    <text x="150" y="125">سنگ‌شکن اولیه</text>
  </g>
  <g id="node_2" data-title="هیدروکن ثانویه" data-field="${f1}" data-stat="sum" data-section="خردایش">
    <rect x="340" y="90" width="140" height="70" fill="#ea580c" />
    <text x="410" y="125">هیدروکن ثانویه</text>
  </g>
</svg>`
      setRawText(sample)
      runParseText(sample, 'svg', svgTarget)
    } else {
      const sample = [
        'widget_type,title,section,col_span,field,stat',
        `kpi,شاخص اول,${'بخش ۱'},half,${f1},sum`,
        `kpi,شاخص دوم,${'بخش ۱'},half,${f1},avg`,
        `chart,نمودار روند,${'بخش ۱'},full,${f1},sum`,
      ].join('\n')
      setRawText(sample)
      runParseText(sample, 'csv')
    }
  }

  const selectedList = candidates.filter((c) => c.selected)

  const submitBulk = async () => {
    if (!selectedList.length) return
    setSubmitting(true)
    setResult(null)
    try {
      const targetReportId = reportId ?? (await ensureReport())
      if (!targetReportId) return

      const maxOrder = existingWidgets.reduce((m, w) => Math.max(m, w.order ?? 0), -1)
      let nextOrder = maxOrder + 1
      let createdCount = 0
      let failedCount = 0
      const itemResults: BulkSubmitResult['results'] = []

      for (let i = 0; i < selectedList.length; i += 1) {
        const c = selectedList[i]
        try {
          const created = await createFactoryTabWidget(targetReportId, {
            widget_type: c.widget_type,
            title: c.title,
            order: nextOrder,
            is_active: c.is_active,
            config: c.config,
          })
          nextOrder += 1
          createdCount += 1
          itemResults.push({ index: i, ok: true, id: created.id, title: created.title })
        } catch (err: unknown) {
          failedCount += 1
          const msg =
            (err as { response?: { data?: { detail?: string; config?: string; error?: string } } })?.response?.data
              ?.config ??
            (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
            (err instanceof Error ? err.message : 'خطا در اعتبارسنجی ویجت')
          itemResults.push({ index: i, ok: false, title: c.title, error: String(msg) })
        }
      }

      setResult({ created_count: createdCount, failed_count: failedCount, results: itemResults })
      if (createdCount > 0) {
        notify(`${createdCount} ویجت با موفقیت به گزارش اضافه شد`)
        onSuccess()
      }
      if (failedCount === 0) {
        onClose()
      }
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ثبت گروهی ویجت‌ها', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="افزودن و خروجی گروهی ویجت‌ها (JSON / CSV / اکسل / SVG)"
      size="xl"
      footer={
        mode === 'export' || mode === 'guide' ? (
          <button type="button" className="btn-primary" onClick={onClose}>
            بستن
          </button>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-ink-500 dark:text-slate-400">
              {selectedList.length} ویجت انتخاب‌شده برای ثبت
            </span>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" onClick={onClose}>
                انصراف
              </button>
              <button
                type="button"
                disabled={submitting || selectedList.length === 0}
                onClick={submitBulk}
                className="btn-primary disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>ثبت گروهی ({selectedList.length} ویجت)</span>
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {/* انتخاب نوع ورودی یا خروجی */}
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60">
          {[
            { id: 'json' as const, label: 'JSON (کامل)', icon: FileCode2 },
            { id: 'csv' as const, label: 'CSV / اکسل', icon: FileSpreadsheet },
            { id: 'svg' as const, label: 'SVG (گرافیکی)', icon: Layers },
            { id: 'export' as const, label: `خروجی (${existingWidgets.length})`, icon: Download },
            { id: 'guide' as const, label: 'راهنما و کلیدهای این تب', icon: BookOpen },
          ].map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id)
                  setParseError(null)
                  setResult(null)
                  if (t.id !== 'export' && t.id !== 'guide' && rawText.trim()) runParseText(rawText, t.id, svgTarget)
                }}
                className={`flex flex-1 min-w-[120px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition ${
                  mode === t.id
                    ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                    : 'text-ink-500 hover:text-ink-800 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>

        {mode === 'guide' ? (
          <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1 text-xs">
            <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3 dark:border-brand-900/50 dark:bg-brand-950/20">
              <div className="font-bold text-brand-900 dark:text-brand-200">
                کلیدهای عددی و فیلدهای آماده همین تب (کلیک برای کپی کلید):
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {numericRefs.map((r) => (
                  <button
                    key={r.ref}
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(r.ref)
                      notify(`کلید «${r.ref}» کپی شد`)
                    }}
                    className="chip !text-[11px]"
                    title={r.ref}
                  >
                    <span className="font-semibold">{r.label}:</span>{' '}
                    <code dir="ltr" className="font-mono text-brand-700 dark:text-brand-300">{r.ref}</code>
                  </button>
                ))}
                {metricKeys.map((mk) => (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(mk)
                      notify(`کلید متریک «${mk}» کپی شد`)
                    }}
                    className="chip !border-indigo-200 !bg-indigo-50 !text-[11px]"
                  >
                    متریک: <code dir="ltr" className="font-mono font-bold">{mk}</code>
                  </button>
                ))}
              </div>
              <div className="mt-2.5 text-[11px] font-bold text-ink-700 dark:text-slate-300">
                فیلدهای قابل فیلتر (`rules` / `filter_field`):
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {allFilterFields.map((f) => (
                  <code
                    key={f.key}
                    dir="ltr"
                    className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-ink-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                    title={f.label}
                  >
                    {f.key} ({f.label})
                  </code>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="font-bold text-ink-800 dark:text-slate-100">۱. انواع مجاز `widget_type`:</div>
                <ul className="mt-1.5 space-y-1 text-[11px] text-ink-600 dark:text-slate-300">
                  <li><code dir="ltr">kpi</code> — کارت‌های شاخص (تعداد، آمار، فرمول، فیلتر)</li>
                  <li><code dir="ltr">stat_table</code> — جدول آماری فیلدها (`sum, avg, min, max`)</li>
                  <li><code dir="ltr">group_table</code> — جدول گروه‌بندی (`line, contractor, date, week, month, hour, field_value`)</li>
                  <li><code dir="ltr">chart</code> — نمودار (`bar, line, pie`)</li>
                  <li><code dir="ltr">filtered_list</code> — لیست فیلترشده شبیه اکسل</li>
                  <li><code dir="ltr">flowsheet</code> — فلوشیت گرافیکی تجهیزات</li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="font-bold text-ink-800 dark:text-slate-100">۲. ستون‌های پشتیبانی‌شده در CSV / اکسل:</div>
                <ul className="mt-1.5 space-y-1 text-[11px] text-ink-600 dark:text-slate-300">
                  <li><code dir="ltr">widget_type</code>، <code dir="ltr">title</code> (یا عنوان فارسی: نوع_ویجت، عنوان)</li>
                  <li><code dir="ltr">section</code> (بخش/دسته‌بندی)، <code dir="ltr">col_span</code> (`full` | `half` | `third`)</li>
                  <li><code dir="ltr">field</code>، <code dir="ltr">stat</code> (`sum|avg|min|max|count`)، <code dir="ltr">unit</code>، <code dir="ltr">formula</code></li>
                  <li><code dir="ltr">filter_field</code>، <code dir="ltr">filter_op</code> (`eq|neq|in|contains|gt|lt|between`)، <code dir="ltr">filter_value</code></li>
                  <li><code dir="ltr">group_by</code>، <code dir="ltr">chart</code> و یا کل آبجکت در <code dir="ltr">config_json</code></li>
                </ul>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div className="font-bold text-ink-800 dark:text-slate-100">۳. ساختار فایل / کد SVG:</div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-600 dark:text-slate-300">
                در فایل‌های <strong>SVG</strong> می‌توانید ویژگی‌های زیر را روی تگ‌های <code>&lt;g&gt;</code> یا اشکال بگذارید، یا از تگ <code>&lt;text&gt;</code> برای عنوان استفاده کنید:
              </p>
              <code dir="ltr" className="mt-1.5 block overflow-x-auto rounded-lg bg-slate-100 p-2 font-mono text-[10px] text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                {'<g id="w1" data-title="توقف فکی" data-widget-type="kpi" data-field="in.stop_hours" data-stat="sum" data-section="تجهیزات"><rect x="80" y="90" .../><text>توقف فکی</text></g>'}
              </code>
              <p className="mt-1.5 text-[11px] text-ink-500 dark:text-slate-400">
                همچنین می‌توانید داخل <code>&lt;metadata&gt;[...]&lt;/metadata&gt;</code> کل آرایه JSON ویجت‌ها را قرار دهید یا با گزینه «ساخت فلوشیت از نقشه SVG» مختصات X/Y اشکال را مستقیم به گره‌های فلوشیت تبدیل کنید.
              </p>
            </div>
          </div>
        ) : mode === 'export' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-600 dark:text-slate-300">
                ساختار کامل تمام ویجت‌های این گزارش به فرمت JSON آماده کپی یا انتقال به تب‌های دیگر:
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(exportJsonText)
                    notify('JSON تمام ویجت‌ها در کلیپ‌بورد کپی شد')
                  }}
                  className="btn-secondary !h-8 !px-3 text-xs font-bold"
                >
                  <Copy className="h-3.5 w-3.5" /> کپی JSON
                </button>
                <button
                  type="button"
                  onClick={downloadExportJson}
                  className="btn-primary !h-8 !px-3 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" /> دانلود فایل JSON
                </button>
              </div>
            </div>
            <textarea
              dir="ltr"
              readOnly
              className="input min-h-[240px] font-mono text-[11px]"
              value={exportJsonText}
            />
          </div>
        ) : (
          <>
            {/* نوار آپلود فایل و گزینه‌ها */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200/70 bg-brand-50/30 p-3 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-secondary !h-8 !px-3 cursor-pointer text-xs font-bold">
                  <Upload className="h-3.5 w-3.5" />
                  <span>انتخاب فایل ({mode === 'json' ? '.json' : mode === 'svg' ? '.svg' : '.csv / .xlsx'})</span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".json,.csv,.xlsx,.xls,.svg"
                    onChange={(e) => {
                      void handleFileUpload(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={insertSample}
                  className="btn-ghost !h-8 !px-2.5 text-xs font-bold text-brand-700 dark:text-brand-300"
                >
                  <Sparkles className="h-3.5 w-3.5" /> درج نمونه آماده
                </button>
                {mode === 'csv' && (
                  <button
                    type="button"
                    onClick={downloadSampleCsv}
                    className="btn-ghost !h-8 !px-2.5 text-xs font-bold text-indigo-700 dark:text-indigo-300"
                  >
                    <Download className="h-3.5 w-3.5" /> دانلود فایل نمونه CSV
                  </button>
                )}
              </div>

              {mode === 'svg' && (
                <select
                  className="input !h-8 w-56 !py-0 text-xs font-bold"
                  value={svgTarget}
                  onChange={(e) => {
                    const next = e.target.value as SvgTargetMode
                    setSvgTarget(next)
                    if (rawText.trim()) runParseText(rawText, 'svg', next)
                  }}
                >
                  <option value="widgets">تبدیل المان‌های SVG به ویجت‌های مجزا</option>
                  <option value="flowsheet">ساخت یک ویجت فلوشیت از نقشه SVG</option>
                </select>
              )}

              {mode === 'csv' && (
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={groupKpiRows}
                    onChange={(e) => setGroupKpiRows(e.target.checked)}
                  />
                  <span>ادغام ردیف‌های KPI هم‌بخش در یک ویجت</span>
                </label>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink-700 dark:text-slate-200">
                  {mode === 'json'
                    ? 'متن JSON ویجت‌ها:'
                    : mode === 'svg'
                      ? 'کد SVG (تگ‌های <g>/<text> یا متادیتای JSON):'
                      : 'داده‌های CSV (جداشده با کاما):'}
                </span>
                <button
                  type="button"
                  onClick={() => runParseText(rawText, mode, svgTarget)}
                  className="text-xs font-bold text-brand-600 hover:underline"
                >
                  تحلیل و پیش‌نمایش
                </button>
              </div>
              <textarea
                dir="ltr"
                className="input min-h-[150px] font-mono text-[11px]"
                placeholder={
                  mode === 'json'
                    ? '[{ "widget_type": "kpi", "title": "...", "config": { "cards": [...] } }]'
                    : mode === 'svg'
                      ? '<svg>...</svg>'
                      : 'widget_type,title,section,col_span,field,stat'
                }
                value={rawText}
                onChange={(e) => {
                  const v = e.target.value
                  setRawText(v)
                  runParseText(v, mode, svgTarget)
                }}
              />
            </div>

            {parseError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            {candidates.length > 0 && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="flex items-center justify-between text-xs font-bold text-ink-700 dark:text-slate-200">
                  <span>پیش‌نمایش ویجت‌های استخراج‌شده ({candidates.length} مورد):</span>
                  <button
                    type="button"
                    className="text-[11px] text-brand-600 hover:underline"
                    onClick={() => {
                      const allSel = candidates.every((c) => c.selected)
                      setCandidates((p) => p.map((x) => ({ ...x, selected: !allSel })))
                    }}
                  >
                    {candidates.every((c) => c.selected) ? 'لغو انتخاب همه' : 'انتخاب همه'}
                  </button>
                </div>
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {candidates.map((c, idx) => {
                    const lay = (c.config.layout as WidgetLayoutConfig | undefined) ?? {}
                    const cardCount = Array.isArray(c.config.cards) ? c.config.cards.length : null
                    return (
                      <label
                        key={idx}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={c.selected}
                            onChange={(e) =>
                              setCandidates((p) =>
                                p.map((x, i) => (i === idx ? { ...x, selected: e.target.checked } : x)),
                              )
                            }
                          />
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
                            {TYPE_LABEL[c.widget_type] ?? c.widget_type}
                          </span>
                          <span className="truncate font-bold text-ink-800 dark:text-slate-100">{c.title}</span>
                          {cardCount !== null && (
                            <span className="text-[10px] text-ink-400">({cardCount} کارت)</span>
                          )}
                          {lay.section && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-ink-600 dark:bg-slate-800 dark:text-slate-300">
                              بخش: {lay.section}
                            </span>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {result && (
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>
                    نتیجه ثبت گروهی: {result.created_count} موفق، {result.failed_count} ناموفق
                  </span>
                </div>
                {result.results
                  .filter((r) => !r.ok)
                  .map((r) => (
                    <div key={r.index} className="text-[11px] text-rose-600">
                      • ردیف {r.index + 1} ({r.title}): {r.error}
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
