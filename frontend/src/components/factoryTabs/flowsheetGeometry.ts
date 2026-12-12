import { formatHours, formatNumber } from '../../utils'
import { miningIconSvgMarkup } from './miningIcons'
import type {
  FlowsheetCalloutItem,
  FlowsheetCalloutPosition,
  FlowsheetCanvas,
  FlowsheetEdge,
  FlowsheetNodeResult,
  FlowsheetValueFormat,
  FlowsheetZone,
} from '../../types'

export const NODE_W = 148
export const NODE_H = 88
export const CALLOUT_W = 224
export const CALLOUT_HEADER_H = 26
export const CALLOUT_ROW_H = 24
export const CALLOUT_PAD = 12
export const CALLOUT_GAP = 22

export type PortSide = 'top' | 'bottom' | 'left' | 'right'

export interface Point {
  x: number
  y: number
}

export function getPortPoint(node: { x: number; y: number }, port: PortSide = 'left'): Point {
  switch (port) {
    case 'top':
      return { x: node.x + NODE_W / 2, y: node.y }
    case 'bottom':
      return { x: node.x + NODE_W / 2, y: node.y + NODE_H }
    case 'right':
      return { x: node.x + NODE_W, y: node.y + NODE_H / 2 }
    case 'left':
    default:
      return { x: node.x, y: node.y + NODE_H / 2 }
  }
}

export function pickBestPorts(
  from: { x: number; y: number },
  to: { x: number; y: number },
): { from_port: PortSide; to_port: PortSide } {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { from_port: 'right', to_port: 'left' }
      : { from_port: 'left', to_port: 'right' }
  }
  return dy >= 0
    ? { from_port: 'bottom', to_port: 'top' }
    : { from_port: 'top', to_port: 'bottom' }
}

export function buildEdgePath(
  fromNode: { x: number; y: number },
  toNode: { x: number; y: number },
  edge: Pick<FlowsheetEdge, 'from_port' | 'to_port' | 'routing'>,
): { d: string; lx: number; ly: number; p1: Point; p2: Point } {
  const auto = pickBestPorts(fromNode, toNode)
  const fp = edge.from_port ?? auto.from_port
  const tp = edge.to_port ?? auto.to_port
  const p1 = getPortPoint(fromNode, fp)
  const p2 = getPortPoint(toNode, tp)

  if (edge.routing === 'straight') {
    return {
      d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
      lx: (p1.x + p2.x) / 2,
      ly: (p1.y + p2.y) / 2,
      p1,
      p2,
    }
  }

  if (edge.routing === 'curved') {
    const horiz = fp === 'left' || fp === 'right'
    const dx = Math.abs(p2.x - p1.x) * 0.55
    const dy = Math.abs(p2.y - p1.y) * 0.55
    const c1 = horiz
      ? { x: p1.x + (fp === 'right' ? Math.max(40, dx) : -Math.max(40, dx)), y: p1.y }
      : { x: p1.x, y: p1.y + (fp === 'bottom' ? Math.max(40, dy) : -Math.max(40, dy)) }
    const c2 =
      tp === 'left' || tp === 'right'
        ? { x: p2.x + (tp === 'right' ? Math.max(40, dx) : -Math.max(40, dx)), y: p2.y }
        : { x: p2.x, y: p2.y + (tp === 'bottom' ? Math.max(40, dy) : -Math.max(40, dy)) }
    return {
      d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
      lx: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8,
      ly: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8,
      p1,
      p2,
    }
  }

  // orthogonal (مهندسی شکسته)
  const horiz = fp === 'left' || fp === 'right'
  if (horiz) {
    const mx = (p1.x + p2.x) / 2
    return {
      d: `M ${p1.x} ${p1.y} L ${mx} ${p1.y} L ${mx} ${p2.y} L ${p2.x} ${p2.y}`,
      lx: mx,
      ly: (p1.y + p2.y) / 2,
      p1,
      p2,
    }
  }
  const my = (p1.y + p2.y) / 2
  return {
    d: `M ${p1.x} ${p1.y} L ${p1.x} ${my} L ${p2.x} ${my} L ${p2.x} ${p2.y}`,
    lx: (p1.x + p2.x) / 2,
    ly: my,
    p1,
    p2,
  }
}

export function getCalloutHeight(rowCount: number, hasTitle: boolean): number {
  const count = Math.max(1, rowCount)
  return (hasTitle ? CALLOUT_HEADER_H : 6) + count * CALLOUT_ROW_H + CALLOUT_PAD
}

export function getCalloutLayout(
  node: { x: number; y: number },
  position: FlowsheetCalloutPosition,
  rowCount: number,
  hasTitle: boolean,
): { boxX: number; boxY: number; boxW: number; boxH: number; lineStart: Point; lineEnd: Point } {
  const boxW = CALLOUT_W
  const boxH = getCalloutHeight(rowCount, hasTitle)
  let boxX = node.x + (NODE_W - boxW) / 2
  let boxY = node.y + NODE_H + CALLOUT_GAP
  let lineStart: Point = { x: node.x + NODE_W / 2, y: node.y + NODE_H }
  let lineEnd: Point = { x: boxX + boxW / 2, y: boxY }

  if (position === 'top') {
    boxY = node.y - boxH - CALLOUT_GAP
    lineStart = { x: node.x + NODE_W / 2, y: node.y }
    lineEnd = { x: boxX + boxW / 2, y: boxY + boxH }
  } else if (position === 'left') {
    boxX = node.x - boxW - CALLOUT_GAP
    boxY = node.y + (NODE_H - boxH) / 2
    lineStart = { x: node.x, y: node.y + NODE_H / 2 }
    lineEnd = { x: boxX + boxW, y: boxY + boxH / 2 }
  } else if (position === 'right') {
    boxX = node.x + NODE_W + CALLOUT_GAP
    boxY = node.y + (NODE_H - boxH) / 2
    lineStart = { x: node.x + NODE_W, y: node.y + NODE_H / 2 }
    lineEnd = { x: boxX, y: boxY + boxH / 2 }
  }

  return { boxX, boxY, boxW, boxH, lineStart, lineEnd }
}

export function formatFlowsheetValue(
  value: string | number | null | undefined,
  format: FlowsheetValueFormat = 'number',
  unit = '',
): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') return unit ? `${value} ${unit}` : value
  if (format === 'hours') {
    return `${formatHours(value)}${unit ? ` (${unit})` : ''}`
  }
  if (format === 'percent') {
    return `${formatNumber(value, 1)}٪`
  }
  return `${formatNumber(value, 2)}${unit ? ` ${unit}` : ''}`
}

function escSvg(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function itemColor(item: FlowsheetCalloutItem): string {
  if (item.status === 'danger' || item.highlight === 'danger') return '#dc2626'
  if (item.status === 'warning' || item.highlight === 'warning') return '#d97706'
  if (item.highlight === 'success') return '#059669'
  if (item.highlight === 'info') return '#0284c7'
  return '#0f172a'
}

/** تولید SVG مستقل و باکیفیت از کل فلوشیت (مشترک بین دانلود SVG/PNG و خروجی PDF) */
export function buildFlowsheetSvg(data: {
  canvas: FlowsheetCanvas
  zones: FlowsheetZone[]
  nodes: FlowsheetNodeResult[]
  edges: FlowsheetEdge[]
  title?: string
}): string {
  const { canvas, zones, nodes, edges } = data
  const w = canvas.width || 1200
  const h = canvas.height || 680
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))

  const markerDefs = edges
    .map((e, idx) => {
      const col = escSvg(e.color || '#475569')
      return `<marker id="fs-arrow-${idx}" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto" markerUnits="strokeWidth"><path d="M 1 1 L 9 5 L 1 9 z" fill="${col}" /></marker>`
    })
    .join('')

  const zonesSvg = zones
    .map((z) => {
      const col = escSvg(z.color || '#64748b')
      return `<g>
        <rect x="${z.x}" y="${z.y}" width="${z.width}" height="${z.height}" rx="14" fill="${col}" fill-opacity="0.06" stroke="${col}" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="6 4"/>
        <rect x="${z.x + 12}" y="${z.y - 11}" width="${Math.min(z.width - 24, Math.max(96, z.label.length * 8 + 20))}" height="22" rx="8" fill="#ffffff" stroke="${col}" stroke-opacity="0.45" stroke-width="1"/>
        <text x="${z.x + 22}" y="${z.y + 4}" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="11" font-weight="700" fill="${col}">${escSvg(z.label)}</text>
      </g>`
    })
    .join('')

  const edgesSvg = edges
    .map((e, idx) => {
      const n1 = nodeMap.get(e.from)
      const n2 = nodeMap.get(e.to)
      if (!n1 || !n2) return ''
      const { d, lx, ly } = buildEdgePath(n1, n2, e)
      const dash =
        e.style === 'dashed' ? 'stroke-dasharray="7 5"' : e.style === 'dotted' ? 'stroke-dasharray="2.5 4"' : ''
      const col = escSvg(e.color || '#475569')
      const lbl = e.label
        ? `<g transform="translate(${lx}, ${ly})">
             <rect x="-46" y="-10" width="92" height="20" rx="6" fill="#ffffff" stroke="${col}" stroke-opacity="0.35" stroke-width="1"/>
             <text x="0" y="4" text-anchor="middle" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="10" font-weight="600" fill="#334155">${escSvg(e.label)}</text>
           </g>`
        : ''
      return `<g><path d="${d}" fill="none" stroke="${col}" stroke-width="2" ${dash} marker-end="url(#fs-arrow-${idx})" />${lbl}</g>`
    })
    .join('')

  const nodesSvg = nodes
    .map((n) => {
      const accent = escSvg(n.color || '#0f2040')
      const iconRaw = miningIconSvgMarkup(n.icon, accent, 38)
      const iconPlaced = `<g transform="translate(${n.x + NODE_W / 2 - 19}, ${n.y + 8})">${iconRaw}</g>`
      const labelShort = n.label.length > 20 ? `${n.label.slice(0, 19)}…` : n.label
      let calloutSvg = ''
      if (n.callout?.enabled) {
        const items = n.callout.items ?? []
        const hasTitle = Boolean(n.callout.title)
        const lo = getCalloutLayout(n, n.callout.position, items.length, hasTitle)
        const rowsSvg = items.length
          ? items
              .map((it, ri) => {
                const ry = lo.boxY + (hasTitle ? CALLOUT_HEADER_H : 6) + ri * CALLOUT_ROW_H
                const valTxt = formatFlowsheetValue(it.value, it.format, it.unit)
                const c = itemColor(it)
                const pctBar =
                  it.format === 'percent' && typeof it.value === 'number'
                    ? `<rect x="${lo.boxX + 10}" y="${ry + 18}" width="${lo.boxW - 20}" height="3" rx="1.5" fill="#e2e8f0"/>
                       <rect x="${lo.boxX + 10}" y="${ry + 18}" width="${Math.max(0, Math.min(100, it.value)) * ((lo.boxW - 20) / 100)}" height="3" rx="1.5" fill="${c}"/>`
                    : ''
                return `<g>
                  <text x="${lo.boxX + lo.boxW - 10}" y="${ry + 14}" text-anchor="end" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="10" fill="#475569">${escSvg(it.label)}</text>
                  <text x="${lo.boxX + 10}" y="${ry + 14}" text-anchor="start" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="10.5" font-weight="700" fill="${c}">${escSvg(valTxt)}</text>
                  ${pctBar}
                </g>`
              })
              .join('')
          : `<text x="${lo.boxX + lo.boxW / 2}" y="${lo.boxY + 22}" text-anchor="middle" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="10" fill="#94a3b8">بدون آیتم آماری</text>`

        const titleSvg = hasTitle
          ? `<rect x="${lo.boxX}" y="${lo.boxY}" width="${lo.boxW}" height="${CALLOUT_HEADER_H}" rx="10" fill="#f8fafc"/>
             <line x1="${lo.boxX}" y1="${lo.boxY + CALLOUT_HEADER_H}" x2="${lo.boxX + lo.boxW}" y2="${lo.boxY + CALLOUT_HEADER_H}" stroke="#e2e8f0" stroke-width="1"/>
             <text x="${lo.boxX + lo.boxW - 10}" y="${lo.boxY + 17}" text-anchor="end" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">${escSvg(n.callout.title)}</text>`
          : ''

        calloutSvg = `<g>
          <line x1="${lo.lineStart.x}" y1="${lo.lineStart.y}" x2="${lo.lineEnd.x}" y2="${lo.lineEnd.y}" stroke="${accent}" stroke-width="1.6" stroke-dasharray="4 3"/>
          <circle cx="${lo.lineStart.x}" cy="${lo.lineStart.y}" r="3" fill="${accent}"/>
          <circle cx="${lo.lineEnd.x}" cy="${lo.lineEnd.y}" r="3" fill="${accent}"/>
          <rect x="${lo.boxX}" y="${lo.boxY}" width="${lo.boxW}" height="${lo.boxH}" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.3"/>
          ${titleSvg}
          ${rowsSvg}
        </g>`
      }

      return `<g>
        ${calloutSvg}
        <rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="${NODE_H}" rx="14" fill="#ffffff" stroke="${accent}" stroke-width="1.8"/>
        <rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="5" rx="3" fill="${accent}"/>
        ${iconPlaced}
        <text x="${n.x + NODE_W / 2}" y="${n.y + 62}" text-anchor="middle" font-family="YekanBakhFaNum, IRANYekan, Tahoma, sans-serif" font-size="11.5" font-weight="700" fill="#0f172a">${escSvg(labelShort)}</text>
        ${n.code ? `<text x="${n.x + NODE_W / 2}" y="${n.y + 77}" text-anchor="middle" font-family="monospace" font-size="9.5" fill="#64748b">${escSvg(n.code)}</text>` : ''}
      </g>`
    })
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="background:#ffffff;font-family:YekanBakhFaNum,IRANYekan,Tahoma,sans-serif">
    <defs>${markerDefs}</defs>
    ${zonesSvg}
    ${edgesSvg}
    ${nodesSvg}
  </svg>`
}
