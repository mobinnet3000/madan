import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  X,
} from 'lucide-react'
import { saveAs } from 'file-saver'
import { formatNumber } from '../../utils'
import { MiningEquipmentIcon } from './miningIcons'
import {
  NODE_H,
  NODE_W,
  buildEdgePath,
  buildFlowsheetSvg,
  formatFlowsheetValue,
  getCalloutLayout,
} from './flowsheetGeometry'
import type {
  FlowsheetCalloutItem,
  FlowsheetCanvas,
  FlowsheetEdge,
  FlowsheetNodeResult,
  FlowsheetZone,
  ReportWidgetData,
} from '../../types'

const HIGHLIGHT_CLASSES: Record<string, string> = {
  danger: 'text-rose-600 dark:text-rose-400',
  warning: 'text-amber-600 dark:text-amber-400',
  success: 'text-emerald-600 dark:text-emerald-400',
  info: 'text-sky-600 dark:text-sky-400',
  neutral: 'text-ink-800 dark:text-slate-100',
}

function itemTextClass(item: FlowsheetCalloutItem): string {
  if (item.status === 'danger') return HIGHLIGHT_CLASSES.danger
  if (item.status === 'warning') return HIGHLIGHT_CLASSES.warning
  return HIGHLIGHT_CLASSES[item.highlight] ?? HIGHLIGHT_CLASSES.neutral
}

function itemBarColor(item: FlowsheetCalloutItem): string {
  if (item.status === 'danger' || item.highlight === 'danger') return '#dc2626'
  if (item.status === 'warning' || item.highlight === 'warning') return '#d97706'
  if (item.highlight === 'success') return '#059669'
  if (item.highlight === 'info') return '#0284c7'
  return '#0f2040'
}

export default function FlowsheetWidget({
  title,
  data,
}: {
  title: string
  data: ReportWidgetData
}) {
  const canvas: FlowsheetCanvas = data.canvas ?? {
    width: 1200,
    height: 680,
    direction: 'rtl',
    show_grid: true,
  }
  const zones = useMemo(() => (data.zones ?? []) as FlowsheetZone[], [data.zones])
  const nodes = useMemo(() => (data.nodes ?? []) as FlowsheetNodeResult[], [data.nodes])
  const edges = useMemo(() => (data.edges ?? []) as FlowsheetEdge[], [data.edges])
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const [zoom, setZoom] = useState(0.95)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null),
    [selectedNodeId, nodeMap],
  )

  const connectedEdges = useMemo(() => {
    if (!selectedNodeId) return new Set<string>()
    return new Set(edges.filter((e) => e.from === selectedNodeId || e.to === selectedNodeId).map((e) => e.id))
  }, [edges, selectedNodeId])

  const downloadSvg = () => {
    const svg = buildFlowsheetSvg({ canvas, zones, nodes, edges, title })
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    saveAs(blob, `${title || 'flowsheet'}.svg`)
  }

  const downloadPng = () => {
    const svg = buildFlowsheetSvg({ canvas, zones, nodes, edges, title })
    const img = new window.Image()
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
    img.onload = () => {
      const scale = 2
      const c = document.createElement('canvas')
      c.width = canvas.width * scale
      c.height = canvas.height * scale
      const ctx = c.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, c.width, c.height)
        ctx.scale(scale, scale)
        ctx.drawImage(img, 0, 0)
        c.toBlob((blob) => {
          if (blob) saveAs(blob, `${title || 'flowsheet'}.png`)
          URL.revokeObjectURL(url)
        }, 'image/png')
      } else {
        URL.revokeObjectURL(url)
      }
    }
    img.src = url
  }

  return (
    <div
      className={`card overflow-hidden ${
        fullscreen ? 'fixed inset-4 z-50 flex flex-col shadow-2xl' : ''
      }`}
    >
      {/* نوار ابزار بالای فلوشیت */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 dark:border-slate-700">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-ink-800 dark:text-slate-100">{title}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {formatNumber(nodes.length)} تجهیز · {formatNumber(edges.length)} مسیر جریان
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-1 py-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800 dark:hover:bg-slate-700"
              title="کوچک‌نمایی"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-[11px] font-bold text-slate-600 dark:text-slate-300" dir="ltr">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.1).toFixed(2))))}
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800 dark:hover:bg-slate-700"
              title="بزرگ‌نمایی"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800 dark:hover:bg-slate-700"
              title="اندازه واقعی ۱۰۰٪"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={downloadPng}
            className="btn-secondary !h-8 !px-2.5 text-xs font-bold flex items-center gap-1"
            title="دانلود تصویر PNG فلوشیت"
          >
            <ImageIcon className="h-3.5 w-3.5 text-brand-600" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="btn-ghost !h-8 !px-2.5 text-xs font-semibold flex items-center gap-1"
            title="دانلود فایل برداری SVG"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="btn-ghost !h-8 !px-2 text-xs"
            title={fullscreen ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه'}
          >
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* بوم گرافیکی فلوشیت */}
      <div
        className={`relative overflow-auto bg-slate-50/80 p-4 dark:bg-slate-950/60 ${
          fullscreen ? 'flex-1' : 'max-h-[760px]'
        }`}
      >
        <div
          style={{
            width: canvas.width * zoom,
            height: canvas.height * zoom,
          }}
          className="relative mx-auto"
        >
          <div
            style={{
              width: canvas.width,
              height: canvas.height,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              backgroundImage: canvas.show_grid
                ? 'radial-gradient(circle, rgba(148,163,184,0.35) 1px, transparent 1px)'
                : undefined,
              backgroundSize: canvas.show_grid ? '20px 20px' : undefined,
            }}
            className="relative rounded-2xl border border-slate-200 bg-white shadow-inner dark:border-slate-800 dark:bg-slate-900"
            dir="ltr"
            onClick={() => setSelectedNodeId(null)}
          >
            {/* نواحی / بخش‌های خط */}
            {zones.map((z) => (
              <div
                key={z.id}
                style={{
                  left: z.x,
                  top: z.y,
                  width: z.width,
                  height: z.height,
                  borderColor: `${z.color || '#64748b'}70`,
                  backgroundColor: `${z.color || '#64748b'}0d`,
                }}
                className="pointer-events-none absolute rounded-2xl border-2 border-dashed"
              >
                <span
                  dir="rtl"
                  style={{ color: z.color || '#475569', borderColor: `${z.color || '#64748b'}50` }}
                  className="absolute -top-3 right-3 rounded-lg border bg-white px-2.5 py-0.5 text-[11px] font-bold shadow-2xs dark:bg-slate-900"
                >
                  {z.label}
                </span>
              </div>
            ))}

            {/* لایه SVG خطوط جریان و خطوط اتصال باکس اطلاعات */}
            <svg
              width={canvas.width}
              height={canvas.height}
              className="pointer-events-none absolute inset-0"
            >
              <defs>
                {edges.map((e, idx) => (
                  <marker
                    key={e.id}
                    id={`viewer-arrow-${idx}`}
                    markerWidth="10"
                    markerHeight="10"
                    refX="8"
                    refY="5"
                    orient="auto"
                    markerUnits="strokeWidth"
                  >
                    <path d="M 1 1 L 9 5 L 1 9 z" fill={e.color || '#475569'} />
                  </marker>
                ))}
              </defs>

              {edges.map((e, idx) => {
                const n1 = nodeMap.get(e.from)
                const n2 = nodeMap.get(e.to)
                if (!n1 || !n2) return null
                const { d } = buildEdgePath(n1, n2, e)
                const isHl = connectedEdges.has(e.id)
                const dash =
                  e.style === 'dashed' ? '7 5' : e.style === 'dotted' ? '2.5 4' : e.animated ? '8 5' : undefined
                return (
                  <path
                    key={e.id}
                    d={d}
                    fill="none"
                    stroke={e.color || '#475569'}
                    strokeWidth={isHl ? 3.2 : 2.1}
                    strokeOpacity={selectedNodeId && !isHl ? 0.35 : 0.95}
                    strokeDasharray={dash}
                    markerEnd={`url(#viewer-arrow-${idx})`}
                  />
                )
              })}

              {/* خطوط رابط بین هر دستگاه و باکس اطلاعاتی آن */}
              {nodes.map((n) => {
                if (!n.callout?.enabled) return null
                const items = n.callout.items ?? []
                const lo = getCalloutLayout(n, n.callout.position, items.length, Boolean(n.callout.title))
                const accent = n.color || '#0f2040'
                return (
                  <g key={`leader-${n.id}`}>
                    <line
                      x1={lo.lineStart.x}
                      y1={lo.lineStart.y}
                      x2={lo.lineEnd.x}
                      y2={lo.lineEnd.y}
                      stroke={accent}
                      strokeWidth="1.6"
                      strokeDasharray="4 3"
                    />
                    <circle cx={lo.lineStart.x} cy={lo.lineStart.y} r="3.5" fill={accent} />
                    <circle cx={lo.lineEnd.x} cy={lo.lineEnd.y} r="3.5" fill={accent} />
                  </g>
                )
              })}
            </svg>

            {/* برچسب‌های میانی خطوط جریان */}
            {edges.map((e) => {
              if (!e.label) return null
              const n1 = nodeMap.get(e.from)
              const n2 = nodeMap.get(e.to)
              if (!n1 || !n2) return null
              const { lx, ly } = buildEdgePath(n1, n2, e)
              return (
                <div
                  key={`elbl-${e.id}`}
                  dir="rtl"
                  style={{ left: lx, top: ly, transform: 'translate(-50%, -50%)', borderColor: `${e.color || '#64748b'}50` }}
                  className="pointer-events-none absolute rounded-md border bg-white/95 px-2 py-0.5 text-[10px] font-bold text-slate-700 shadow-2xs dark:bg-slate-800 dark:text-slate-200"
                >
                  {e.label}
                </div>
              )
            })}

            {/* تجهیزات + باکس‌های اطلاعاتی */}
            {nodes.map((n) => {
              const isSelected = selectedNodeId === n.id
              const accent = n.color || '#0f2040'
              const items = n.callout?.items ?? []
              const hasDanger = items.some((it) => it.status === 'danger')
              const hasWarning = !hasDanger && items.some((it) => it.status === 'warning')
              const lo = n.callout?.enabled
                ? getCalloutLayout(n, n.callout.position, items.length, Boolean(n.callout.title))
                : null

              return (
                <div key={n.id}>
                  {/* کارت خود دستگاه */}
                  <button
                    type="button"
                    dir="rtl"
                    onClick={(ev) => {
                      ev.stopPropagation()
                      setSelectedNodeId(isSelected ? null : n.id)
                    }}
                    style={{
                      left: n.x,
                      top: n.y,
                      width: NODE_W,
                      height: NODE_H,
                      borderColor: isSelected ? '#ea580c' : accent,
                    }}
                    className={`absolute flex flex-col items-center justify-center rounded-2xl border-2 bg-white px-2 pt-1.5 pb-1 text-center shadow-sm transition hover:shadow-md dark:bg-slate-800 ${
                      isSelected ? 'ring-4 ring-brand-500/25' : ''
                    }`}
                  >
                    <span
                      style={{ backgroundColor: accent }}
                      className="absolute inset-x-0 top-0 h-1.5 rounded-t-xl"
                    />
                    {hasDanger && (
                      <span className="absolute -top-2 -left-2 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow">
                        <AlertTriangle className="h-3 w-3" />
                      </span>
                    )}
                    {hasWarning && (
                      <span className="absolute -top-2 -left-2 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white shadow">
                        <AlertTriangle className="h-3 w-3" />
                      </span>
                    )}
                    <MiningEquipmentIcon id={n.icon} className="h-9 w-9 shrink-0" color={accent} />
                    <div className="mt-1 w-full truncate text-[11px] font-extrabold text-ink-900 dark:text-white" title={n.label}>
                      {n.label}
                    </div>
                    {n.code && (
                      <div className="w-full truncate font-mono text-[9px] text-slate-400" dir="ltr">
                        {n.code}
                      </div>
                    )}
                  </button>

                  {/* باکس اطلاعات جامع توقفات و کارکرد متصل به دستگاه */}
                  {lo && (
                    <div
                      dir="rtl"
                      style={{
                        left: lo.boxX,
                        top: lo.boxY,
                        width: lo.boxW,
                        minHeight: lo.boxH,
                      }}
                      className="absolute overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-md backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95"
                    >
                      {n.callout.title && (
                        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/90 px-2.5 py-1 text-[10px] font-bold text-ink-700 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-200">
                          <span className="truncate">{n.callout.title}</span>
                          <span className="text-[9px] font-normal text-slate-400">
                            {formatNumber(n.matched_records)} رکورد
                          </span>
                        </div>
                      )}
                      <div className="divide-y divide-slate-100 px-2.5 py-1 dark:divide-slate-800">
                        {items.length === 0 ? (
                          <div className="py-1.5 text-center text-[10px] text-slate-400">
                            آیتم آماری تعریف نشده
                          </div>
                        ) : (
                          items.map((it) => (
                            <div key={it.key} className="py-1">
                              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                <span className="truncate text-slate-600 dark:text-slate-300" title={it.label}>
                                  {it.label}
                                </span>
                                <span className={`shrink-0 font-extrabold ${itemTextClass(it)}`} dir="ltr">
                                  {formatFlowsheetValue(it.value, it.format, it.unit)}
                                </span>
                              </div>
                              {it.format === 'percent' && typeof it.value === 'number' && (
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${Math.max(0, Math.min(100, it.value))}%`,
                                      backgroundColor: itemBarColor(it),
                                    }}
                                  />
                                </div>
                              )}
                              {it.error && (
                                <div className="mt-0.5 text-[9px] text-rose-500">{it.error}</div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* پنل جزئیات دستگاه انتخاب‌شده */}
      {selectedNode && (
        <div className="border-t border-ink-100 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <MiningEquipmentIcon id={selectedNode.icon} className="h-7 w-7" color={selectedNode.color} />
              <div>
                <div className="text-xs font-extrabold text-ink-900 dark:text-white">
                  {selectedNode.label} {selectedNode.code ? `(${selectedNode.code})` : ''}
                </div>
                <div className="text-[11px] text-slate-500">
                  تعداد رکورد منطبق با این تجهیز در بازه انتخابی: {formatNumber(selectedNode.matched_records)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {selectedNode.callout?.items?.length > 0 && (
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {selectedNode.callout.items.map((it) => (
                <div
                  key={it.key}
                  className="rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span className="truncate">{it.label}</span>
                    {it.status === 'danger' ? (
                      <AlertTriangle className="h-3 w-3 text-rose-500" />
                    ) : it.highlight === 'success' ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    ) : null}
                  </div>
                  <div className={`mt-1 text-sm font-extrabold ${itemTextClass(it)}`} dir="ltr">
                    {formatFlowsheetValue(it.value, it.format, it.unit)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
