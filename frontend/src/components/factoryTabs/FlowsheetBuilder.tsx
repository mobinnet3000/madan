import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  BoxSelect,
  Copy,
  Grid,
  LayoutGrid,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  ZoomIn,
  ZoomOut,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { useFactory } from '../../store/FactoryContext'
import FilterRuleEditor, { type FilterFieldOption } from './FilterRuleEditor'
import {
  MINING_ICONS,
  MINING_ICON_CATEGORIES,
  MiningEquipmentIcon,
  getMiningIconDef,
  guessMiningIcon,
  type MiningIconCategory,
} from './miningIcons'
import {
  NODE_H,
  NODE_W,
  buildEdgePath,
  getCalloutLayout,
} from './flowsheetGeometry'
import type {
  FlowsheetCalloutPosition,
  FlowsheetCalloutRowConfig,
  FlowsheetCanvas,
  FlowsheetEdge,
  FlowsheetHighlight,
  FlowsheetNodeConfig,
  FlowsheetRowMode,
  FlowsheetValueFormat,
  FlowsheetZone,
} from '../../types'

export interface FlowsheetConfigState {
  canvas: FlowsheetCanvas
  zones: FlowsheetZone[]
  nodes: FlowsheetNodeConfig[]
  edges: FlowsheetEdge[]
}

const AGGS = [
  { value: 'sum', label: 'جمع' },
  { value: 'avg', label: 'میانگین' },
  { value: 'min', label: 'کمینه' },
  { value: 'max', label: 'بیشینه' },
  { value: 'count', label: 'تعداد' },
]

const DL_METRICS = [
  { value: 'downtime_sum', label: 'مجموع توقفات دستگاه (لاگ دستگاه‌ها)' },
  { value: 'runtime_sum', label: 'مجموع کارکرد دستگاه (لاگ دستگاه‌ها)' },
  { value: 'useful_pct', label: 'درصد کارکرد مفید از کل زمان' },
  { value: 'log_count', label: 'تعداد دفعات توقف ثبت‌شده' },
  { value: 'efficiency_avg', label: 'میانگین راندمان ثبت‌شده (٪)' },
]

const STAGE_COLORS = [
  '#0f2040',
  '#ea580c',
  '#0284c7',
  '#7c3aed',
  '#059669',
  '#b45309',
  '#dc2626',
  '#334155',
]

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`
}

function snap(v: number, grid = 20): number {
  return Math.round(v / grid) * grid
}

export function createEmptyFlowsheet(): FlowsheetConfigState {
  return {
    canvas: { width: 1200, height: 680, direction: 'rtl', show_grid: true, line_id: null },
    zones: [],
    nodes: [
      {
        id: 'n_1',
        label: 'سنگ‌شکن فکی',
        code: 'JAW-01',
        icon: 'jaw_crusher',
        stage: 'crushing',
        color: '#ea580c',
        x: 880,
        y: 120,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'bottom', title: 'خلاصه توقفات ماه', rows: [] },
      },
    ],
    edges: [],
  }
}

export default function FlowsheetBuilder({
  value,
  onChange,
  numericRefs,
  allFilterFields,
  metricKeys,
}: {
  value: FlowsheetConfigState
  onChange: (next: FlowsheetConfigState) => void
  numericRefs: { ref: string; label: string; group?: string }[]
  allFilterFields: FilterFieldOption[]
  metricKeys: string[]
}) {
  const { selectedFactory } = useFactory()
  const lines = selectedFactory?.lines ?? []
  const downtimeTabs = useMemo(
    () => (selectedFactory?.report_tabs ?? []).filter((t) => t.is_active && t.tab_type === 'downtime'),
    [selectedFactory?.report_tabs],
  )

  const [zoom, setZoom] = useState(0.78)
  const [snapGrid, setSnapGrid] = useState(true)
  const [connectMode, setConnectMode] = useState(false)
  const [connectFrom, setConnectFrom] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(value.nodes[0]?.id ?? null)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null)

  const [iconCategory, setIconCategory] = useState<'all' | MiningIconCategory>('all')
  const [iconQuery, setIconQuery] = useState('')
  const [iconPickerForNode, setIconPickerForNode] = useState(false)
  const [importLineId, setImportLineId] = useState<string>(lines[0] ? String(lines[0].id) : '')
  const [importWithDeviceLog, setImportWithDeviceLog] = useState(true)

  const dragRef = useRef<{
    kind: 'node' | 'zone'
    id: string
    startClientX: number
    startClientY: number
    origX: number
    origY: number
  } | null>(null)

  const latestRef = useRef(value)
  latestRef.current = value

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const dx = (ev.clientX - d.startClientX) / zoom
      const dy = (ev.clientY - d.startClientY) / zoom
      const cur = latestRef.current
      const nx = Math.max(20, snapGrid ? snap(d.origX + dx, 20) : Math.round(d.origX + dx))
      const ny = Math.max(20, snapGrid ? snap(d.origY + dy, 20) : Math.round(d.origY + dy))
      if (d.kind === 'node') {
        onChange({
          ...cur,
          nodes: cur.nodes.map((n) => (n.id === d.id ? { ...n, x: nx, y: ny } : n)),
        })
      } else {
        onChange({
          ...cur,
          zones: cur.zones.map((z) => (z.id === d.id ? { ...z, x: nx, y: ny } : z)),
        })
      }
    }
    const onUp = () => {
      dragRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [zoom, snapGrid, onChange])

  const filteredIcons = useMemo(() => {
    const q = iconQuery.trim().toLowerCase()
    return MINING_ICONS.filter((ic) => {
      if (iconCategory !== 'all' && ic.category !== iconCategory) return false
      if (!q) return true
      return ic.label.toLowerCase().includes(q) || ic.keywords.toLowerCase().includes(q) || ic.id.includes(q)
    })
  }, [iconCategory, iconQuery])

  const nodeMap = useMemo(() => new Map(value.nodes.map((n) => [n.id, n])), [value.nodes])
  const selectedNode = useMemo(
    () => value.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [value.nodes, selectedNodeId],
  )
  const selectedEdge = useMemo(
    () => value.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [value.edges, selectedEdgeId],
  )
  const selectedZone = useMemo(
    () => value.zones.find((z) => z.id === selectedZoneId) ?? null,
    [value.zones, selectedZoneId],
  )

  const addNodeWithIcon = (iconId: string) => {
    const def = getMiningIconDef(iconId)
    const count = value.nodes.length
    const col = count % 4
    const row = Math.floor(count / 4)
    const newNode: FlowsheetNodeConfig = {
      id: uid('node'),
      label: def.label.split(' (')[0],
      code: '',
      icon: def.id,
      stage: def.category,
      color: def.defaultColor,
      x: Math.max(40, value.canvas.width - 240 - col * 270),
      y: 60 + row * 280,
      device_id: null,
      filters: [],
      callout: {
        enabled: true,
        position: 'bottom',
        title: 'آمار توقفات',
        rows: [],
      },
    }
    onChange({ ...value, nodes: [...value.nodes, newNode] })
    setSelectedNodeId(newNode.id)
    setSelectedEdgeId(null)
    setSelectedZoneId(null)
  }

  const updateNode = (id: string, patch: Partial<FlowsheetNodeConfig>) => {
    onChange({
      ...value,
      nodes: value.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    })
  }

  const deleteNode = (id: string) => {
    onChange({
      ...value,
      nodes: value.nodes.filter((n) => n.id !== id),
      edges: value.edges.filter((e) => e.from !== id && e.to !== id),
    })
    if (selectedNodeId === id) setSelectedNodeId(null)
  }

  const duplicateNode = (n: FlowsheetNodeConfig) => {
    const copy: FlowsheetNodeConfig = {
      ...JSON.parse(JSON.stringify(n)),
      id: uid('node'),
      label: `${n.label} (کپی)`,
      x: Math.min(value.canvas.width - NODE_W - 20, n.x + 40),
      y: Math.min(value.canvas.height - NODE_H - 20, n.y + 40),
    }
    onChange({ ...value, nodes: [...value.nodes, copy] })
    setSelectedNodeId(copy.id)
  }

  const addZone = () => {
    const z: FlowsheetZone = {
      id: uid('zone'),
      label: `بخش ${value.zones.length + 1}`,
      x: 80,
      y: 40,
      width: 440,
      height: 300,
      color: '#ea580c',
    }
    onChange({ ...value, zones: [...value.zones, z] })
    setSelectedZoneId(z.id)
    setSelectedNodeId(null)
    setSelectedEdgeId(null)
  }

  const importFromLine = () => {
    const line = lines.find((l) => String(l.id) === importLineId)
    if (!line || !line.devices.length) return
    const sorted = [...line.devices].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const colsPerRow = 4
    const cw = Math.max(1200, Math.min(2000, colsPerRow * 300 + 120))
    const rowsNeeded = Math.ceil(sorted.length / colsPerRow)
    const ch = Math.max(680, rowsNeeded * 320 + 100)

    const newNodes: FlowsheetNodeConfig[] = sorted.map((d, idx) => {
      const r = Math.floor(idx / colsPerRow)
      const c = idx % colsPerRow
      // چیدمان زیگزاگی راست به چپ در ردیف زوج و چپ به راست در ردیف فرد
      const colVisual = r % 2 === 0 ? c : colsPerRow - 1 - c
      const x = cw - 220 - colVisual * 290
      const y = 70 + r * 300
      const iconId = guessMiningIcon(`${d.name} ${d.template_name}`)
      const def = getMiningIconDef(iconId)
      const defaultRows: FlowsheetCalloutRowConfig[] = importWithDeviceLog
        ? [
            {
              key: 'downtime_sum',
              label: 'مجموع توقفات',
              mode: 'device_log',
              dl_metric: 'downtime_sum',
              unit: '',
              format: 'hours',
              highlight: 'danger',
            },
            {
              key: 'runtime_sum',
              label: 'مجموع کارکرد',
              mode: 'device_log',
              dl_metric: 'runtime_sum',
              unit: '',
              format: 'hours',
              highlight: 'success',
            },
            {
              key: 'useful_pct',
              label: 'کارکرد مفید از کل',
              mode: 'device_log',
              dl_metric: 'useful_pct',
              unit: '%',
              format: 'percent',
              highlight: 'info',
            },
          ]
        : []

      return {
        id: `dev_${d.id}`,
        label: d.name,
        code: d.code || '',
        icon: iconId,
        stage: def.category,
        color: def.defaultColor,
        x: Math.max(40, x),
        y,
        device_id: d.id,
        filters: [],
        callout: {
          enabled: true,
          position: 'bottom',
          title: 'عملکرد و توقفات',
          rows: defaultRows,
        },
      }
    })

    const newEdges: FlowsheetEdge[] = []
    for (let i = 0; i < newNodes.length - 1; i++) {
      newEdges.push({
        id: uid('edge'),
        from: newNodes[i].id,
        to: newNodes[i + 1].id,
        style: 'solid',
        routing: 'orthogonal',
        color: '#475569',
        label: '',
        animated: false,
      })
    }

    onChange({
      canvas: { ...value.canvas, width: cw, height: ch, line_id: line.id },
      zones: [],
      nodes: newNodes,
      edges: newEdges,
    })
    setSelectedNodeId(newNodes[0]?.id ?? null)
    setSelectedEdgeId(null)
    setSelectedZoneId(null)
  }

  const loadSampleProcessingLine = () => {
    const firstField = numericRefs[0]?.ref
    const makeSampleRows = (prefix: string): FlowsheetCalloutRowConfig[] =>
      firstField
        ? [
            {
              key: 'total_stop',
              label: 'مجموع توقفات ماه',
              mode: 'agg',
              field: firstField,
              stat: 'sum',
              unit: '',
              format: 'hours',
              highlight: 'danger',
            },
            {
              key: 'own_stop',
              label: 'خرابی خود دستگاه',
              mode: 'formula',
              formula: 'total_stop * 0.6',
              unit: '',
              format: 'hours',
              highlight: 'warning',
            },
            {
              key: 'cascade_stop',
              label: 'توقف ناشی از بخش دیگر',
              mode: 'formula',
              formula: 'total_stop - own_stop',
              unit: '',
              format: 'hours',
              highlight: 'neutral',
            },
            {
              key: 'useful_pct',
              label: 'کارکرد مفید از کل',
              mode: 'formula',
              formula: 'max(0, 100 - total_stop / 7.2)',
              unit: '%',
              format: 'percent',
              highlight: 'success',
            },
          ]
        : [
            {
              key: `${prefix}_cnt`,
              label: 'تعداد وقایع ثبت‌شده',
              mode: 'count',
              unit: 'مورد',
              format: 'number',
              highlight: 'info',
            },
          ]

    const sampleNodes: FlowsheetNodeConfig[] = [
      {
        id: 'smp_hopper',
        label: 'قیف تغذیه اولیه',
        code: 'BIN-01',
        icon: 'hopper',
        stage: 'feeding',
        color: '#0284c7',
        x: 1020,
        y: 120,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'bottom', title: 'وضعیت تغذیه', rows: makeSampleRows('h') },
      },
      {
        id: 'smp_jaw',
        label: 'سنگ‌شکن فکی اولیه',
        code: 'CR-01',
        icon: 'jaw_crusher',
        stage: 'crushing',
        color: '#ea580c',
        x: 740,
        y: 120,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'bottom', title: 'آمار توقفات ماهانه', rows: makeSampleRows('j') },
      },
      {
        id: 'smp_screen',
        label: 'سرند دوطبقه',
        code: 'SCR-01',
        icon: 'multi_deck_screen',
        stage: 'screening',
        color: '#7c3aed',
        x: 440,
        y: 120,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'bottom', title: 'آمار توقفات ماهانه', rows: makeSampleRows('s') },
      },
      {
        id: 'smp_cone',
        label: 'هیدروکن ثانویه',
        code: 'CR-02',
        icon: 'cone_crusher',
        stage: 'crushing',
        color: '#ea580c',
        x: 440,
        y: 420,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'left', title: 'آمار توقفات ماهانه', rows: makeSampleRows('c') },
      },
      {
        id: 'smp_conv',
        label: 'نوار محصول نهایی',
        code: 'CV-01',
        icon: 'conveyor_belt',
        stage: 'conveying',
        color: '#059669',
        x: 120,
        y: 120,
        device_id: null,
        filters: [],
        callout: { enabled: true, position: 'bottom', title: 'آمار انتقال محصول', rows: makeSampleRows('cv') },
      },
    ]

    const sampleEdges: FlowsheetEdge[] = [
      { id: 'e1', from: 'smp_hopper', to: 'smp_jaw', from_port: 'left', to_port: 'right', style: 'solid', routing: 'orthogonal', color: '#0284c7', label: 'خوراک ROM', animated: false },
      { id: 'e2', from: 'smp_jaw', to: 'smp_screen', from_port: 'left', to_port: 'right', style: 'solid', routing: 'orthogonal', color: '#ea580c', label: 'خروجی فکی', animated: false },
      { id: 'e3', from: 'smp_screen', to: 'smp_conv', from_port: 'left', to_port: 'right', style: 'solid', routing: 'orthogonal', color: '#059669', label: 'زیرسرند (محصول)', animated: false },
      { id: 'e4', from: 'smp_screen', to: 'smp_cone', from_port: 'bottom', to_port: 'top', style: 'dashed', routing: 'orthogonal', color: '#dc2626', label: 'درشت‌دانه (برگشتی)', animated: true },
      { id: 'e5', from: 'smp_cone', to: 'smp_screen', from_port: 'right', to_port: 'bottom', style: 'dashed', routing: 'curved', color: '#7c3aed', label: 'بار گردشی', animated: true },
    ]

    const sampleZones: FlowsheetZone[] = [
      { id: 'z1', label: 'مدار خردایش اولیه و ثانویه', x: 380, y: 60, width: 820, height: 540, color: '#ea580c' },
    ]

    onChange({
      canvas: { width: 1280, height: 720, direction: 'rtl', show_grid: true, line_id: null },
      zones: sampleZones,
      nodes: sampleNodes,
      edges: sampleEdges,
    })
    setSelectedNodeId('smp_jaw')
    setSelectedEdgeId(null)
    setSelectedZoneId(null)
  }

  const autoArrangeHorizontal = () => {
    if (!value.nodes.length) return
    const cols = 4
    const cw = Math.max(1200, cols * 300 + 120)
    const ch = Math.max(680, Math.ceil(value.nodes.length / cols) * 320 + 100)
    const arranged = value.nodes.map((n, idx) => {
      const r = Math.floor(idx / cols)
      const c = idx % cols
      const colVisual = r % 2 === 0 ? c : cols - 1 - c
      return { ...n, x: Math.max(40, cw - 220 - colVisual * 290), y: 70 + r * 300 }
    })
    onChange({ ...value, canvas: { ...value.canvas, width: cw, height: ch }, nodes: arranged })
  }

  const handleNodeClick = (nodeId: string) => {
    if (connectMode) {
      if (!connectFrom) {
        setConnectFrom(nodeId)
        return
      }
      if (connectFrom !== nodeId) {
        const edge: FlowsheetEdge = {
          id: uid('edge'),
          from: connectFrom,
          to: nodeId,
          style: 'solid',
          routing: 'orthogonal',
          color: '#475569',
          label: '',
          animated: false,
        }
        onChange({ ...value, edges: [...value.edges, edge] })
        setSelectedEdgeId(edge.id)
        setSelectedNodeId(null)
      }
      setConnectFrom(null)
      setConnectMode(false)
      return
    }
    setSelectedNodeId(nodeId)
    setSelectedEdgeId(null)
    setSelectedZoneId(null)
    setIconPickerForNode(false)
  }

  const addCalloutRow = (node: FlowsheetNodeConfig, mode: FlowsheetRowMode = 'agg') => {
    const nextIdx = node.callout.rows.length + 1
    const firstRef = numericRefs[0]?.ref ?? ''
    const row: FlowsheetCalloutRowConfig = {
      key: `metric_${nextIdx}`,
      label:
        mode === 'formula'
          ? 'محاسبه ترکیبی'
          : mode === 'device_log'
          ? 'مجموع توقفات (لاگ)'
          : mode === 'count'
          ? 'تعداد رکورد'
          : 'شاخص جدید',
      mode,
      field: mode === 'agg' ? firstRef : undefined,
      stat: mode === 'agg' ? 'sum' : undefined,
      filters: [],
      formula: mode === 'formula' ? '0' : undefined,
      dl_metric: mode === 'device_log' ? 'downtime_sum' : undefined,
      text: mode === 'text' ? '—' : undefined,
      unit: mode === 'device_log' ? '' : '',
      format: mode === 'device_log' ? 'hours' : 'number',
      highlight: 'neutral',
    }
    updateNode(node.id, {
      callout: { ...node.callout, enabled: true, rows: [...node.callout.rows, row] },
    })
  }

  const updateCalloutRow = (
    node: FlowsheetNodeConfig,
    rowIdx: number,
    patch: Partial<FlowsheetCalloutRowConfig>,
  ) => {
    const rows = node.callout.rows.map((r, i) => (i === rowIdx ? { ...r, ...patch } : r))
    updateNode(node.id, { callout: { ...node.callout, rows } })
  }

  const moveCalloutRow = (node: FlowsheetNodeConfig, rowIdx: number, dir: -1 | 1) => {
    const target = rowIdx + dir
    if (target < 0 || target >= node.callout.rows.length) return
    const copy = [...node.callout.rows]
    const [item] = copy.splice(rowIdx, 1)
    copy.splice(target, 0, item)
    updateNode(node.id, { callout: { ...node.callout, rows: copy } })
  }

  return (
    <div className="mt-4 space-y-4">
      {/* راهنمای سریع */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <b>طراح فلوشیت خط فرآوری:</b> دستگاه‌ها را از نوار آیکون‌های معدنی به بوم اضافه کنید (یا مستقیم از خطوط تولید کارخانه وارد کنید)، آن‌ها را با موس بکشید و مرتب کنید، با دکمه «اتصال دستگاه‌ها» خطوط جریان را بکشید و برای هر دستگاه <b>باکس اطلاعاتی</b> (مجموع توقف، خرابی خود دستگاه، توقف تبعی سایر بخش‌ها، کارکرد مفید و...) تعریف کنید.
      </div>

      {/* نوار ابزار هوشمند و چیدمان */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xs dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          {lines.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 p-1 dark:bg-slate-800">
              <select
                className="input !h-8 w-40 !py-0 text-xs"
                value={importLineId}
                onChange={(e) => setImportLineId(e.target.value)}
              >
                {lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.devices.length} دستگاه)
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 px-1 text-[10px] text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={importWithDeviceLog}
                  onChange={(e) => setImportWithDeviceLog(e.target.checked)}
                />
                باکس لاگ توقف
              </label>
              <button
                type="button"
                onClick={importFromLine}
                className="btn-secondary !h-8 !px-2.5 text-xs font-bold flex items-center gap-1"
                title="ایجاد خودکار تجهیزات خط انتخاب‌شده روی بوم فلوشیت"
              >
                <Wand2 className="h-3.5 w-3.5 text-brand-600" />
                <span>بارگذاری از خط تولید</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={loadSampleProcessingLine}
            className="btn-ghost !h-8 !px-2.5 text-xs font-bold text-amber-700 hover:bg-amber-50 dark:text-amber-300 flex items-center gap-1"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>نمونه خط خردایش و توقفات</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {downtimeTabs.length > 0 && (
            <select
              className="input !h-8 !w-auto !py-0 text-xs"
              title="تب توقفاتی منبع برای ردیف‌های لاگ توقف دستگاه"
              value={value.canvas.downtime_tab_id ?? ''}
              onChange={(e) =>
                onChange({
                  ...value,
                  canvas: {
                    ...value.canvas,
                    downtime_tab_id: e.target.value ? Number(e.target.value) : null,
                  },
                })
              }
            >
              <option value="">منبع توقفات: همه تب‌های توقفاتی</option>
              {downtimeTabs.map((dt) => (
                <option key={dt.id} value={dt.id}>
                  منبع توقفات: {dt.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setConnectMode((m) => !m)
              setConnectFrom(null)
            }}
            className={`!h-8 !px-2.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition ${
              connectMode
                ? 'border-brand-600 bg-brand-600 text-white shadow'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{connectMode ? (connectFrom ? 'روی دستگاه مقصد کلیک کنید' : 'روی دستگاه مبدأ کلیک کنید') : 'اتصال دستگاه‌ها'}</span>
          </button>

          <button
            type="button"
            onClick={addZone}
            className="btn-ghost !h-8 !px-2.5 text-xs font-semibold flex items-center gap-1"
            title="افزودن کادر ناحیه/بخش"
          >
            <BoxSelect className="h-3.5 w-3.5" />
            <span>+ ناحیه</span>
          </button>

          <button
            type="button"
            onClick={autoArrangeHorizontal}
            className="btn-ghost !h-8 !px-2.5 text-xs font-semibold flex items-center gap-1"
            title="مرتب‌سازی خودکار چیدمان دستگاه‌ها"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>چیدمان خودکار</span>
          </button>

          <button
            type="button"
            onClick={() => setSnapGrid((s) => !s)}
            className={`!h-8 !px-2 rounded-xl border text-xs flex items-center gap-1 ${
              snapGrid
                ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40'
                : 'border-slate-200 text-slate-500 dark:border-slate-700'
            }`}
            title="تراز خودکار روی شبکه (Snap 20px)"
          >
            <Grid className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-1 dark:border-slate-700 dark:bg-slate-800">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))} className="p-1 text-slate-500">
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-bold" dir="ltr">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))} className="p-1 text-slate-500">
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* گالری کامل آیکون‌های مینیمال تجهیزات معدنی */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setIconCategory('all')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                iconCategory === 'all'
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              همه تجهیزات ({MINING_ICONS.length})
            </button>
            {MINING_ICON_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setIconCategory(cat.key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  iconCategory === cat.key
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              className="input !h-8 w-52 !pr-8 text-xs"
              placeholder="جستجوی آیکون (سرند، هیدروکن...)"
              value={iconQuery}
              onChange={(e) => setIconQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6 lg:grid-cols-9">
          {filteredIcons.map((ic) => (
            <button
              key={ic.id}
              type="button"
              onClick={() => addNodeWithIcon(ic.id)}
              title={`افزودن ${ic.label} به بوم`}
              className="group flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2 text-center transition hover:border-brand-400 hover:bg-brand-50/50 dark:border-slate-700 dark:bg-slate-800/50 dark:hover:border-brand-600"
            >
              <MiningEquipmentIcon id={ic.id} className="h-7 w-7 transition group-hover:scale-110" color={ic.defaultColor} />
              <span className="w-full truncate text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                {ic.label.split(' (')[0]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* بوم تعاملی Drag & Drop */}
      <div className="overflow-auto rounded-2xl border border-slate-300 bg-slate-100/80 p-3 dark:border-slate-700 dark:bg-slate-950/70" style={{ maxHeight: 540 }}>
        <div
          style={{ width: value.canvas.width * zoom, height: value.canvas.height * zoom }}
          className="relative mx-auto"
        >
          <div
            style={{
              width: value.canvas.width,
              height: value.canvas.height,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              backgroundImage: 'radial-gradient(circle, rgba(100,116,139,0.35) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
            className="relative rounded-2xl border border-slate-300 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900"
            dir="ltr"
            onClick={() => {
              if (!connectMode) {
                setSelectedNodeId(null)
                setSelectedEdgeId(null)
                setSelectedZoneId(null)
              }
            }}
          >
            {/* نواحی */}
            {value.zones.map((z) => {
              const zSel = selectedZoneId === z.id
              return (
                <div
                  key={z.id}
                  onPointerDown={(ev) => {
                    ev.stopPropagation()
                    setSelectedZoneId(z.id)
                    setSelectedNodeId(null)
                    setSelectedEdgeId(null)
                    dragRef.current = {
                      kind: 'zone',
                      id: z.id,
                      startClientX: ev.clientX,
                      startClientY: ev.clientY,
                      origX: z.x,
                      origY: z.y,
                    }
                  }}
                  style={{
                    left: z.x,
                    top: z.y,
                    width: z.width,
                    height: z.height,
                    borderColor: zSel ? '#ea580c' : `${z.color}80`,
                    backgroundColor: `${z.color}0d`,
                  }}
                  className={`absolute cursor-move rounded-2xl border-2 border-dashed ${zSel ? 'ring-2 ring-brand-400' : ''}`}
                >
                  <span
                    dir="rtl"
                    style={{ color: z.color }}
                    className="absolute -top-3 right-3 rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold shadow-2xs dark:bg-slate-900"
                  >
                    {z.label}
                  </span>
                </div>
              )
            })}

            {/* خطوط جریان و خطوط باکس */}
            <svg width={value.canvas.width} height={value.canvas.height} className="absolute inset-0">
              <defs>
                {value.edges.map((e, idx) => (
                  <marker key={e.id} id={`bld-arrow-${idx}`} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="strokeWidth">
                    <path d="M 1 1 L 9 5 L 1 9 z" fill={e.color || '#475569'} />
                  </marker>
                ))}
              </defs>

              {value.edges.map((e, idx) => {
                const n1 = nodeMap.get(e.from)
                const n2 = nodeMap.get(e.to)
                if (!n1 || !n2) return null
                const { d } = buildEdgePath(n1, n2, e)
                const isSel = selectedEdgeId === e.id
                const dash = e.style === 'dashed' ? '7 5' : e.style === 'dotted' ? '2.5 4' : undefined
                return (
                  <g key={e.id} className="cursor-pointer" onClick={(ev) => {
                    ev.stopPropagation()
                    setSelectedEdgeId(e.id)
                    setSelectedNodeId(null)
                    setSelectedZoneId(null)
                  }}>
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSel ? '#ea580c' : e.color || '#475569'}
                      strokeWidth={isSel ? 3.5 : 2.2}
                      strokeDasharray={dash}
                      markerEnd={`url(#bld-arrow-${idx})`}
                    />
                  </g>
                )
              })}

              {value.nodes.map((n) => {
                if (!n.callout.enabled) return null
                const lo = getCalloutLayout(n, n.callout.position, n.callout.rows.length, Boolean(n.callout.title))
                return (
                  <line
                    key={`bld-leader-${n.id}`}
                    x1={lo.lineStart.x}
                    y1={lo.lineStart.y}
                    x2={lo.lineEnd.x}
                    y2={lo.lineEnd.y}
                    stroke={n.color || '#0f2040'}
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                )
              })}
            </svg>

            {/* برچسب‌های میانی خطوط */}
            {value.edges.map((e) => {
              if (!e.label) return null
              const n1 = nodeMap.get(e.from)
              const n2 = nodeMap.get(e.to)
              if (!n1 || !n2) return null
              const { lx, ly } = buildEdgePath(n1, n2, e)
              return (
                <button
                  key={`el-${e.id}`}
                  type="button"
                  dir="rtl"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    setSelectedEdgeId(e.id)
                    setSelectedNodeId(null)
                    setSelectedZoneId(null)
                  }}
                  style={{ left: lx, top: ly, transform: 'translate(-50%, -50%)' }}
                  className="absolute rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 shadow-2xs dark:bg-slate-800 dark:text-slate-200"
                >
                  {e.label}
                </button>
              )
            })}

            {/* گره‌های تجهیزات + پیش‌نمایش باکس اطلاعاتی */}
            {value.nodes.map((n) => {
              const isSel = selectedNodeId === n.id
              const isConnStart = connectFrom === n.id
              const lo = n.callout.enabled
                ? getCalloutLayout(n, n.callout.position, n.callout.rows.length, Boolean(n.callout.title))
                : null

              return (
                <div key={n.id}>
                  <div
                    dir="rtl"
                    onPointerDown={(ev) => {
                      ev.stopPropagation()
                      if (connectMode) {
                        handleNodeClick(n.id)
                        return
                      }
                      handleNodeClick(n.id)
                      dragRef.current = {
                        kind: 'node',
                        id: n.id,
                        startClientX: ev.clientX,
                        startClientY: ev.clientY,
                        origX: n.x,
                        origY: n.y,
                      }
                    }}
                    style={{
                      left: n.x,
                      top: n.y,
                      width: NODE_W,
                      height: NODE_H,
                      borderColor: isConnStart ? '#059669' : isSel ? '#ea580c' : n.color,
                    }}
                    className={`absolute flex select-none flex-col items-center justify-center rounded-2xl border-2 bg-white px-2 pt-1.5 pb-1 text-center shadow-sm dark:bg-slate-800 ${
                      connectMode ? 'cursor-crosshair hover:ring-4 hover:ring-emerald-400/30' : 'cursor-grab active:cursor-grabbing'
                    } ${isSel ? 'ring-4 ring-brand-500/25' : ''} ${isConnStart ? 'ring-4 ring-emerald-500/40' : ''}`}
                  >
                    <span style={{ backgroundColor: n.color }} className="absolute inset-x-0 top-0 h-1.5 rounded-t-xl" />
                    <MiningEquipmentIcon id={n.icon} className="h-9 w-9 shrink-0" color={n.color} />
                    <div className="mt-1 w-full truncate text-[11px] font-extrabold text-ink-900 dark:text-white">
                      {n.label}
                    </div>
                    {n.code && (
                      <div className="w-full truncate font-mono text-[9px] text-slate-400" dir="ltr">
                        {n.code}
                      </div>
                    )}
                  </div>

                  {lo && (
                    <div
                      dir="rtl"
                      onClick={(ev) => {
                        ev.stopPropagation()
                        handleNodeClick(n.id)
                      }}
                      style={{ left: lo.boxX, top: lo.boxY, width: lo.boxW, minHeight: lo.boxH }}
                      className={`absolute cursor-pointer rounded-xl border bg-white/95 p-2 shadow-sm dark:bg-slate-900/95 ${
                        isSel ? 'border-brand-400 ring-2 ring-brand-300/40' : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {n.callout.title && (
                        <div className="mb-1 border-b border-slate-100 pb-1 text-[10px] font-bold text-ink-700 dark:border-slate-800 dark:text-slate-200">
                          {n.callout.title}
                        </div>
                      )}
                      {n.callout.rows.length === 0 ? (
                        <div className="text-[10px] text-slate-400">برای افزودن شاخص کلیک کنید...</div>
                      ) : (
                        <div className="space-y-1">
                          {n.callout.rows.map((cr, ri) => (
                            <div key={ri} className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="truncate text-slate-600 dark:text-slate-300">{cr.label}</span>
                              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {cr.mode === 'formula' ? 'fx' : cr.mode === 'device_log' ? 'log' : cr.stat ?? cr.mode}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* تنظیمات ابعاد بوم */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/40">
        <span className="font-bold text-slate-600 dark:text-slate-300">ابعاد بوم:</span>
        <label className="flex items-center gap-1">
          <span>عرض:</span>
          <input
            type="number"
            min={600}
            max={3200}
            step={40}
            className="input !h-7 w-20 text-xs"
            value={value.canvas.width}
            onChange={(e) =>
              onChange({
                ...value,
                canvas: { ...value.canvas, width: Math.max(600, Math.min(3200, Number(e.target.value) || 1200)) },
              })
            }
          />
        </label>
        <label className="flex items-center gap-1">
          <span>ارتفاع:</span>
          <input
            type="number"
            min={400}
            max={2400}
            step={40}
            className="input !h-7 w-20 text-xs"
            value={value.canvas.height}
            onChange={(e) =>
              onChange({
                ...value,
                canvas: { ...value.canvas, height: Math.max(400, Math.min(2400, Number(e.target.value) || 680)) },
              })
            }
          />
        </label>
      </div>

      {/* پنل تنظیمات خط اتصال انتخاب‌شده */}
      {selectedEdge && (
        <div className="rounded-2xl border border-brand-200 bg-white p-3.5 shadow-xs dark:border-brand-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink-800 dark:text-slate-100">
              <ArrowLeftRight className="h-4 w-4 text-brand-600" />
              تنظیمات مسیر جریان: «{nodeMap.get(selectedEdge.from)?.label}» → «{nodeMap.get(selectedEdge.to)?.label}»
            </span>
            <button
              type="button"
              onClick={() => {
                onChange({ ...value, edges: value.edges.filter((e) => e.id !== selectedEdge.id) })
                setSelectedEdgeId(null)
              }}
              className="btn-ghost !h-7 !px-2 text-xs text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" /> حذف اتصال
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="sm:col-span-2">
              <label className="label">برچسب مسیر (مثلا بار گردشی / محصول)</label>
              <input
                className="input !h-8 text-xs"
                value={selectedEdge.label}
                onChange={(e) =>
                  onChange({
                    ...value,
                    edges: value.edges.map((x) => (x.id === selectedEdge.id ? { ...x, label: e.target.value } : x)),
                  })
                }
              />
            </div>
            <div>
              <label className="label">نوع خط</label>
              <select
                className="input !h-8 !py-0 text-xs"
                value={selectedEdge.style}
                onChange={(e) =>
                  onChange({
                    ...value,
                    edges: value.edges.map((x) => (x.id === selectedEdge.id ? { ...x, style: e.target.value as FlowsheetEdge['style'] } : x)),
                  })
                }
              >
                <option value="solid">خط پیوسته (جریان اصلی)</option>
                <option value="dashed">خط‌چین (بار گردشی/برگشتی)</option>
                <option value="dotted">نقطه‌چین (مسیر فرعی/آب)</option>
              </select>
            </div>
            <div>
              <label className="label">شکل مسیر</label>
              <select
                className="input !h-8 !py-0 text-xs"
                value={selectedEdge.routing}
                onChange={(e) =>
                  onChange({
                    ...value,
                    edges: value.edges.map((x) => (x.id === selectedEdge.id ? { ...x, routing: e.target.value as FlowsheetEdge['routing'] } : x)),
                  })
                }
              >
                <option value="orthogonal">شکسته مهندسی</option>
                <option value="curved">منحنی</option>
                <option value="straight">مستقیم</option>
              </select>
            </div>
            <div>
              <label className="label">رنگ مسیر</label>
              <div className="flex flex-wrap gap-1 pt-1">
                {STAGE_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...value,
                        edges: value.edges.map((x) => (x.id === selectedEdge.id ? { ...x, color: col } : x)),
                      })
                    }
                    style={{ backgroundColor: col }}
                    className={`h-5 w-5 rounded-full border-2 ${selectedEdge.color === col ? 'border-slate-900 scale-110' : 'border-white'}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* پنل تنظیمات ناحیه انتخاب‌شده */}
      {selectedZone && (
        <div className="rounded-2xl border border-brand-200 bg-white p-3.5 shadow-xs dark:border-brand-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
            <span className="text-xs font-extrabold text-ink-800 dark:text-slate-100">
              تنظیمات ناحیه «{selectedZone.label}»
            </span>
            <button
              type="button"
              onClick={() => {
                onChange({ ...value, zones: value.zones.filter((z) => z.id !== selectedZone.id) })
                setSelectedZoneId(null)
              }}
              className="btn-ghost !h-7 !px-2 text-xs text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" /> حذف ناحیه
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="label">عنوان ناحیه</label>
              <input
                className="input !h-8 text-xs"
                value={selectedZone.label}
                onChange={(e) =>
                  onChange({
                    ...value,
                    zones: value.zones.map((z) => (z.id === selectedZone.id ? { ...z, label: e.target.value } : z)),
                  })
                }
              />
            </div>
            <div>
              <label className="label">عرض</label>
              <input
                type="number"
                className="input !h-8 text-xs"
                value={selectedZone.width}
                onChange={(e) =>
                  onChange({
                    ...value,
                    zones: value.zones.map((z) => (z.id === selectedZone.id ? { ...z, width: Math.max(120, Number(e.target.value) || 300) } : z)),
                  })
                }
              />
            </div>
            <div>
              <label className="label">ارتفاع</label>
              <input
                type="number"
                className="input !h-8 text-xs"
                value={selectedZone.height}
                onChange={(e) =>
                  onChange({
                    ...value,
                    zones: value.zones.map((z) => (z.id === selectedZone.id ? { ...z, height: Math.max(100, Number(e.target.value) || 220) } : z)),
                  })
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* پنل تنظیمات جامع دستگاه و باکس اطلاعاتی متصل به آن */}
      {selectedNode && (
        <div className="space-y-4 rounded-2xl border-2 border-brand-200 bg-white p-4 shadow-sm dark:border-brand-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIconPickerForNode((p) => !p)}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 hover:border-brand-400 dark:border-slate-700 dark:bg-slate-800"
                title="تغییر آیکون دستگاه"
              >
                <MiningEquipmentIcon id={selectedNode.icon} className="h-8 w-8" color={selectedNode.color} />
              </button>
              <div>
                <div className="text-sm font-extrabold text-ink-900 dark:text-white">
                  تنظیمات دستگاه: {selectedNode.label}
                </div>
                <div className="text-[11px] text-slate-400">
                  برای تغییر آیکون روی تصویر سمت راست کلیک کنید
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => duplicateNode(selectedNode)}
                className="btn-secondary !h-8 !px-2.5 text-xs font-bold flex items-center gap-1"
              >
                <Copy className="h-3.5 w-3.5" /> کپی دستگاه
              </button>
              <button
                type="button"
                onClick={() => deleteNode(selectedNode.id)}
                className="btn-ghost !h-8 !px-2.5 text-xs text-rose-600 flex items-center gap-1"
              >
                <Trash2 className="h-3.5 w-3.5" /> حذف
              </button>
            </div>
          </div>

          {iconPickerForNode && (
            <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-2.5 dark:border-brand-800 dark:bg-brand-950/20">
              <div className="mb-1.5 text-[11px] font-bold text-brand-800 dark:text-brand-200">انتخاب آیکون جدید برای «{selectedNode.label}»:</div>
              <div className="grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto sm:grid-cols-8">
                {MINING_ICONS.map((ic) => (
                  <button
                    key={ic.id}
                    type="button"
                    onClick={() => {
                      updateNode(selectedNode.id, { icon: ic.id, color: ic.defaultColor })
                      setIconPickerForNode(false)
                    }}
                    className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-center ${
                      selectedNode.icon === ic.id
                        ? 'border-brand-500 bg-white shadow-2xs dark:bg-slate-800'
                        : 'border-transparent hover:bg-white/80 dark:hover:bg-slate-800'
                    }`}
                  >
                    <MiningEquipmentIcon id={ic.id} className="h-6 w-6" color={ic.defaultColor} />
                    <span className="w-full truncate text-[9px]">{ic.label.split(' (')[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* مشخصات عمومی گره */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="label">نام دستگاه *</label>
              <input
                className="input !h-9 text-xs"
                value={selectedNode.label}
                onChange={(e) => updateNode(selectedNode.id, { label: e.target.value })}
              />
            </div>
            <div>
              <label className="label">کد تجهیز (اختیاری)</label>
              <input
                className="input !h-9 font-mono text-xs"
                dir="ltr"
                placeholder="مثلا CR-01"
                value={selectedNode.code}
                onChange={(e) => updateNode(selectedNode.id, { code: e.target.value })}
              />
            </div>
            <div>
              <label className="label">اتصال به دستگاه خط (برای لاگ توقف)</label>
              <select
                className="input !h-9 !py-0 text-xs"
                value={selectedNode.device_id ?? ''}
                onChange={(e) =>
                  updateNode(selectedNode.id, {
                    device_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">بدون اتصال مستقیم</option>
                {lines.map((ln) =>
                  ln.devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {ln.name} — {d.name} {d.code ? `(${d.code})` : ''}
                    </option>
                  )),
                )}
              </select>
            </div>
            <div>
              <label className="label">رنگ دستگاه</label>
              <div className="flex flex-wrap gap-1.5 pt-1.5">
                {STAGE_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => updateNode(selectedNode.id, { color: col })}
                    style={{ backgroundColor: col }}
                    className={`h-6 w-6 rounded-full border-2 ${selectedNode.color === col ? 'border-slate-900 scale-110' : 'border-white'}`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* فیلتر رکوردهای تب مخصوص این دستگاه */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="mb-1 text-xs font-bold text-ink-700 dark:text-slate-200">
              فیلتر رکوردهای تب برای این دستگاه (اختیاری)
            </div>
            <p className="mb-2 text-[11px] text-slate-500">
              اگر هر ردیف در این تب مربوط به یک دستگاه خاص است (مثلا فیلد «نام دستگاه» دارید)، شرط آن را اینجا بگذارید تا داده‌های این باکس فقط از رکوردهای همین دستگاه محاسبه شوند. اگر هر دستگاه ستون جداگانه دارد، این بخش را خالی بگذارید.
            </p>
            <FilterRuleEditor
              fields={allFilterFields}
              rules={selectedNode.filters}
              onChange={(filters) => updateNode(selectedNode.id, { filters })}
              addLabel="افزودن شرط دستگاه"
              compact
            />
          </div>

          {/* تنظیمات باکس اطلاعاتی متصل به دستگاه */}
          <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-extrabold text-ink-800 dark:text-slate-100">
                <input
                  type="checkbox"
                  checked={selectedNode.callout.enabled}
                  onChange={(e) =>
                    updateNode(selectedNode.id, {
                      callout: { ...selectedNode.callout, enabled: e.target.checked },
                    })
                  }
                />
                <span>نمایش باکس اطلاعات جامع متصل به این دستگاه</span>
              </label>

              {selectedNode.callout.enabled && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="input !h-8 w-44 text-xs"
                    placeholder="عنوان باکس (مثلا آمار توقفات)"
                    value={selectedNode.callout.title}
                    onChange={(e) =>
                      updateNode(selectedNode.id, {
                        callout: { ...selectedNode.callout, title: e.target.value },
                      })
                    }
                  />
                  <select
                    className="input !h-8 w-36 !py-0 text-xs"
                    value={selectedNode.callout.position}
                    onChange={(e) =>
                      updateNode(selectedNode.id, {
                        callout: { ...selectedNode.callout, position: e.target.value as FlowsheetCalloutPosition },
                      })
                    }
                  >
                    <option value="bottom">موقعیت باکس: پایین</option>
                    <option value="top">موقعیت باکس: بالا</option>
                    <option value="right">موقعیت باکس: راست</option>
                    <option value="left">موقعیت باکس: چپ</option>
                  </select>
                </div>
              )}
            </div>

            {selectedNode.callout.enabled && (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => addCalloutRow(selectedNode, 'agg')}
                    className="btn-secondary !h-7 !px-2.5 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> + آمار فیلد تب
                  </button>
                  <button
                    type="button"
                    onClick={() => addCalloutRow(selectedNode, 'formula')}
                    className="btn-secondary !h-7 !px-2.5 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> + فرمول ترکیبی (مثلا کارکرد مفید٪)
                  </button>
                  <button
                    type="button"
                    onClick={() => addCalloutRow(selectedNode, 'count')}
                    className="btn-ghost !h-7 !px-2.5 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> + شمارش وقایع
                  </button>
                  {selectedNode.device_id && (
                    <button
                      type="button"
                      onClick={() => addCalloutRow(selectedNode, 'device_log')}
                      className="btn-ghost !h-7 !px-2.5 text-[11px] font-semibold text-amber-700 flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" /> + از لاگ توقف دستگاه
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {selectedNode.callout.rows.map((cr, ri) => {
                    const prevKeys = selectedNode.callout.rows.slice(0, ri).map((x) => x.key).filter(Boolean)
                    return (
                      <div
                        key={ri}
                        className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/40"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            className="input !h-8 w-24 font-mono text-[11px]"
                            dir="ltr"
                            placeholder="key"
                            title="کلید انگلیسی برای استفاده در فرمول‌های بعدی"
                            value={cr.key}
                            onChange={(e) =>
                              updateCalloutRow(selectedNode, ri, {
                                key: e.target.value.replace(/[^A-Za-z0-9_]/g, '_') || `r_${ri + 1}`,
                              })
                            }
                          />
                          <input
                            className="input !h-8 min-w-[150px] flex-1 text-xs"
                            placeholder="عنوان ردیف (مثلا خرابی خود دستگاه)"
                            value={cr.label}
                            onChange={(e) => updateCalloutRow(selectedNode, ri, { label: e.target.value })}
                          />
                          <select
                            className="input !h-8 w-32 !py-0 text-xs"
                            value={cr.mode}
                            onChange={(e) => updateCalloutRow(selectedNode, ri, { mode: e.target.value as FlowsheetRowMode })}
                          >
                            <option value="agg">آمار فیلد تب</option>
                            <option value="formula">فرمول بین ردیف‌ها</option>
                            <option value="count">تعداد رکورد</option>
                            <option value="device_log">لاگ توقف دستگاه</option>
                            <option value="text">متن ثابت</option>
                          </select>

                          <select
                            className="input !h-8 w-28 !py-0 text-xs"
                            value={cr.format ?? 'number'}
                            onChange={(e) =>
                              updateCalloutRow(selectedNode, ri, { format: e.target.value as FlowsheetValueFormat })
                            }
                          >
                            <option value="number">عدد معمولی</option>
                            <option value="hours">ساعت (HH:MM)</option>
                            <option value="percent">درصد (٪ با نوار)</option>
                          </select>

                          <select
                            className="input !h-8 w-28 !py-0 text-xs"
                            value={cr.highlight ?? 'neutral'}
                            onChange={(e) =>
                              updateCalloutRow(selectedNode, ri, { highlight: e.target.value as FlowsheetHighlight })
                            }
                          >
                            <option value="neutral">رنگ: عادی</option>
                            <option value="danger">رنگ: قرمز (توقف)</option>
                            <option value="warning">رنگ: نارنجی</option>
                            <option value="success">رنگ: سبز (مفید)</option>
                            <option value="info">رنگ: آبی</option>
                          </select>

                          <input
                            className="input !h-8 w-16 text-xs"
                            placeholder="واحد"
                            value={cr.unit ?? ''}
                            onChange={(e) => updateCalloutRow(selectedNode, ri, { unit: e.target.value })}
                          />

                          <button type="button" onClick={() => moveCalloutRow(selectedNode, ri, -1)} className="p-1 text-slate-400 hover:text-slate-700">
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => moveCalloutRow(selectedNode, ri, 1)} className="p-1 text-slate-400 hover:text-slate-700">
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateNode(selectedNode.id, {
                                callout: {
                                  ...selectedNode.callout,
                                  rows: selectedNode.callout.rows.filter((_, idx) => idx !== ri),
                                },
                              })
                            }
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {cr.mode === 'agg' && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                className="input !h-8 min-w-[180px] flex-1 !py-0 text-xs"
                                value={cr.field ?? ''}
                                onChange={(e) => updateCalloutRow(selectedNode, ri, { field: e.target.value })}
                              >
                                <option value="">انتخاب فیلد عددی تب...</option>
                                {numericRefs.map((r) => (
                                  <option key={r.ref} value={r.ref}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                className="input !h-8 w-28 !py-0 text-xs"
                                value={cr.stat ?? 'sum'}
                                onChange={(e) => updateCalloutRow(selectedNode, ri, { stat: e.target.value })}
                              >
                                {AGGS.map((a) => (
                                  <option key={a.value} value={a.value}>
                                    {a.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <FilterRuleEditor
                              fields={allFilterFields}
                              rules={cr.filters ?? []}
                              onChange={(filters) => updateCalloutRow(selectedNode, ri, { filters })}
                              addLabel="شرط اختصاصی این ردیف (مثلا نوع خرابی = خود دستگاه)"
                              compact
                            />
                          </div>
                        )}

                        {cr.mode === 'count' && (
                          <FilterRuleEditor
                            fields={allFilterFields}
                            rules={cr.filters ?? []}
                            onChange={(filters) => updateCalloutRow(selectedNode, ri, { filters })}
                            addLabel="شرط شمارش"
                            compact
                          />
                        )}

                        {cr.mode === 'formula' && (
                          <div className="space-y-1.5">
                            <input
                              className="input !h-8 font-mono text-xs"
                              dir="ltr"
                              placeholder="مثلا: own_stop + cascade_stop یا useful_run / total_run * 100"
                              value={cr.formula ?? ''}
                              onChange={(e) => updateCalloutRow(selectedNode, ri, { formula: e.target.value })}
                            />
                            <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                              <span>کلیدهای قابل استفاده:</span>
                              <button
                                type="button"
                                className="chip"
                                onClick={() =>
                                  updateCalloutRow(selectedNode, ri, {
                                    formula: `${cr.formula ?? ''}${cr.formula ? ' ' : ''}node_record_count`,
                                  })
                                }
                              >
                                node_record_count
                              </button>
                              {prevKeys.map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  className="chip"
                                  onClick={() =>
                                    updateCalloutRow(selectedNode, ri, {
                                      formula: `${cr.formula ?? ''}${cr.formula ? ' ' : ''}${k}`,
                                    })
                                  }
                                >
                                  {k}
                                </button>
                              ))}
                              {metricKeys.map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  className="chip"
                                  onClick={() =>
                                    updateCalloutRow(selectedNode, ri, {
                                      formula: `${cr.formula ?? ''}${cr.formula ? ' ' : ''}${k}`,
                                    })
                                  }
                                >
                                  {k}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {cr.mode === 'device_log' && (
                          <div className="space-y-1.5">
                            <select
                              className="input !h-8 !py-0 text-xs"
                              value={cr.dl_metric ?? 'downtime_sum'}
                              onChange={(e) =>
                                updateCalloutRow(selectedNode, ri, {
                                  dl_metric: e.target.value as FlowsheetCalloutRowConfig['dl_metric'],
                                })
                              }
                            >
                              {DL_METRICS.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                            {downtimeTabs.length > 0 && (
                              <select
                                className="input !h-8 !py-0 text-xs"
                                value={cr.downtime_tab_id ?? ''}
                                onChange={(e) =>
                                  updateCalloutRow(selectedNode, ri, {
                                    downtime_tab_id: e.target.value ? Number(e.target.value) : null,
                                  })
                                }
                              >
                                <option value="">تب توقفاتی: پیش‌فرض فلوشیت</option>
                                {downtimeTabs.map((dt) => (
                                  <option key={dt.id} value={dt.id}>
                                    فقط از تب «{dt.name}»
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}

                        {cr.mode === 'text' && (
                          <input
                            className="input !h-8 text-xs"
                            placeholder="متن نمایشی..."
                            value={cr.text ?? ''}
                            onChange={(e) => updateCalloutRow(selectedNode, ri, { text: e.target.value })}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
