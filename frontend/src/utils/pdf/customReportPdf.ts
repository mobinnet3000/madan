import { formatDate, formatNumber } from '../../utils'
import { htmlToPdf } from './printer'
import type { FilteredListColumn, FilteredListRow, ReportWidgetData, ReportWidgetResult } from '../../types'

export interface CustomPdfChartSpec {
  id: string
  title: string
  subtitle?: string
  type: 'bar' | 'line' | 'pie'
  labels: string[]
  series: { name: string; values: number[]; color?: string }[]
  isMagic?: boolean
}

export type PdfSectionKind = 'widgets' | 'charts' | 'raw_table'

export interface CustomPdfBuildInput {
  reportTitle: string
  subtitle?: string
  factoryName: string
  tabName?: string
  userFullName: string
  dateFrom: string
  dateTo: string
  generatedDateJalali: string
  generatedDateFileSlug: string
  widgets: { reportName: string; widget: ReportWidgetResult }[]
  includeWidgetCharts?: boolean
  customCharts?: CustomPdfChartSpec[]
  rawColumns?: string[]
  rawRows?: Record<string, string | number>[]
  fieldLabelMap?: Record<string, string>
  maxRawRows?: number
  totalRawCount?: number
  sectionOrder?: PdfSectionKind[]
}

const CHART_PALETTE = ['#c92127', '#efa73f', '#0f1821', '#059669', '#0284c7', '#7c3aed', '#d97706']

const STAT_FA: Record<string, string> = {
  sum: 'مجموع',
  avg: 'میانگین',
  min: 'کمینه',
  max: 'بیشینه',
  count: 'تعداد',
  last: 'آخرین',
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'number') {
    return Number.isFinite(v) ? formatNumber(v) : '—'
  }
  if (typeof v === 'boolean') return v ? 'بله' : 'خیر'
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>
    if ('label' in obj || 'name' in obj || 'value' in obj) {
      return fmtCell(obj.label ?? obj.name ?? obj.value)
    }
    return '—'
  }
  const s = String(v).trim()
  if (!s) return '—'
  // Numeric string formatting (keeping codes or dates untouched if non-numeric)
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const num = Number(s)
    if (Number.isFinite(num)) return formatNumber(num)
  }
  return esc(s)
}

function aggColLabel(key: string, fieldLabelMap?: Record<string, string>): string {
  if (key === 'label') return 'عنوان'
  if (key === 'count') return 'تعداد رکورد'
  if (key === 'field') return 'فیلد'
  if (STAT_FA[key]) return STAT_FA[key]
  const sepIdx = key.lastIndexOf('__')
  if (sepIdx > 0) {
    const ref = key.slice(0, sepIdx)
    const stat = key.slice(sepIdx + 2)
    const normalizedRef = ref.replace(/^outputs\./, 'out.').replace(/^inputs\./, 'in.')
    const fieldName = fieldLabelMap?.[ref] || fieldLabelMap?.[normalizedRef] || ref
    const statLabel = STAT_FA[stat] || stat
    return `${fieldName} (${statLabel})`
  }
  const normalized = key.replace(/^outputs\./, 'out.').replace(/^inputs\./, 'in.')
  return fieldLabelMap?.[key] || fieldLabelMap?.[normalized] || key
}

function tableClassFor(dataColCount: number): string {
  const totalCols = dataColCount + 1
  if (totalCols > 10) return 'data-table dense'
  if (totalCols > 6) return 'data-table compact'
  return 'data-table'
}

function isObjectColumnList(cols: unknown): cols is FilteredListColumn[] {
  return Array.isArray(cols) && cols.length > 0 && typeof cols[0] === 'object' && cols[0] !== null && 'key' in (cols[0] as object)
}

function isFilteredListRowArray(rows: unknown): rows is FilteredListRow[] {
  return Array.isArray(rows) && rows.length > 0 && typeof rows[0] === 'object' && rows[0] !== null && 'cells' in (rows[0] as object)
}

function renderSvgChart(spec: CustomPdfChartSpec): string {
  const labels = spec.labels.slice(0, 14)
  if (!labels.length || !spec.series.length) return ''

  const W = 660
  const H = 195

  if (spec.type === 'pie') {
    const vals = spec.series[0]?.values.slice(0, labels.length) ?? []
    const total = vals.reduce((a, b) => a + Math.max(0, b), 0)
    if (total <= 0) return ''
    const cx = 125
    const cy = 98
    const r = 74
    let angle = -Math.PI / 2
    const slices: string[] = []
    const legend: string[] = []

    vals.forEach((v, idx) => {
      const val = Math.max(0, v)
      const frac = val / total
      const sweep = frac * Math.PI * 2
      const x1 = cx + r * Math.cos(angle)
      const y1 = cy + r * Math.sin(angle)
      const x2 = cx + r * Math.cos(angle + sweep)
      const y2 = cy + r * Math.sin(angle + sweep)
      const large = sweep > Math.PI ? 1 : 0
      const col = CHART_PALETTE[idx % CHART_PALETTE.length]
      if (frac > 0.999) {
        slices.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" />`)
      } else if (val > 0) {
        slices.push(
          `<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${col}" stroke="#ffffff" stroke-width="1" />`,
        )
      }
      angle += sweep
      if (idx < 9) {
        const ly = 22 + idx * 19
        legend.push(
          `<rect x="255" y="${ly - 9}" width="9" height="9" fill="${col}" />` +
            `<text x="270" y="${ly}" font-size="9" font-weight="700" fill="#0f1821">${esc(labels[idx].slice(0, 20))}</text>` +
            `<text x="645" y="${ly}" text-anchor="end" font-size="9" font-weight="700" fill="#774719">${formatNumber(val)} (${Math.round(frac * 100)}٪)</text>`,
        )
      }
    })

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="display:block;width:100%;max-width:100%;height:auto;max-height:185px;font-family:'IRANYekan',Tahoma,sans-serif">` +
      `<rect width="${W}" height="${H}" fill="#fdf8f0" stroke="#e4ddd2" />` +
      slices.join('') +
      `<circle cx="${cx}" cy="${cy}" r="28" fill="#fdf8f0" />` +
      `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="#0f1821">${formatNumber(total)}</text>` +
      legend.join('') +
      `</svg>`
  }

  const padL = 48
  const padR = 16
  const padT = 22
  const padB = 38
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const allVals = spec.series.flatMap((s) => s.values.slice(0, labels.length))
  const maxVal = Math.max(1, ...allVals.map((v) => (Number.isFinite(v) ? v : 0)))

  const gridLines = [0, 0.5, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f)
      const val = Math.round(maxVal * f * 10) / 10
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#e4ddd2" stroke-dasharray="3 3" /><text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#64748b">${formatNumber(val)}</text>`
    })
    .join('')

  const xStep = plotW / Math.max(1, labels.length)
  const xLabels = labels
    .map((lbl, i) => {
      const x = padL + xStep * (i + 0.5)
      const short = lbl.length > 10 ? `${lbl.slice(0, 9)}…` : lbl
      return `<text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="8.5" fill="#0f1821">${esc(short)}</text>`
    })
    .join('')

  let shapes = ''
  if (spec.type === 'bar') {
    const sCount = Math.max(1, spec.series.length)
    const groupW = Math.min(40, xStep * 0.72)
    const barW = Math.max(5, groupW / sCount - 2)
    shapes = spec.series
      .map((s, si) => {
        const col = s.color || CHART_PALETTE[si % CHART_PALETTE.length]
        return labels
          .map((_, i) => {
            const v = Math.max(0, s.values[i] ?? 0)
            const bh = (v / maxVal) * plotH
            const x = padL + xStep * (i + 0.5) - groupW / 2 + si * (barW + 2)
            const y = padT + plotH - bh
            return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}" />`
          })
          .join('')
      })
      .join('')
  } else {
    shapes = spec.series
      .map((s, si) => {
        const col = s.color || CHART_PALETTE[si % CHART_PALETTE.length]
        const pts = labels.map((_, i) => {
          const v = Math.max(0, s.values[i] ?? 0)
          const x = padL + xStep * (i + 0.5)
          const y = padT + plotH - (v / maxVal) * plotH
          return `${x.toFixed(1)},${y.toFixed(1)}`
        })
        const dots = labels
          .map((_, i) => {
            const v = Math.max(0, s.values[i] ?? 0)
            const x = padL + xStep * (i + 0.5)
            const y = padT + plotH - (v / maxVal) * plotH
            return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8" fill="${col}" />`
          })
          .join('')
        return `<polyline fill="none" stroke="${col}" stroke-width="2" points="${pts.join(' ')}" />${dots}`
      })
      .join('')
  }

  const legend = spec.series
    .slice(0, 4)
    .map((s, si) => {
      const col = s.color || CHART_PALETTE[si % CHART_PALETTE.length]
      const lx = padL + si * 145
      return `<rect x="${lx}" y="6" width="8" height="8" fill="${col}" /><text x="${lx + 12}" y="14" font-size="8.5" font-weight="700" fill="#0f1821">${esc(s.name.slice(0, 18))}</text>`
    })
    .join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="display:block;width:100%;max-width:100%;height:auto;max-height:185px;font-family:'IRANYekan',Tahoma,sans-serif">` +
    `<rect width="${W}" height="${H}" fill="#fdf8f0" stroke="#e4ddd2" />` +
    legend + gridLines + shapes + xLabels + `</svg>`
}

function formatFlowsheetValue(val: unknown, fmt?: string): string {
  if (val === null || val === undefined || val === '') return '—'
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '—'
    const numStr = formatNumber(val)
    if (fmt === 'percent') return `${numStr}٪`
    return numStr
  }
  return esc(val)
}

function renderFilteredListHtml(d: ReportWidgetData): string {
  const rawRows: unknown[] = Array.isArray(d.rows) ? (d.rows as unknown[]) : []
  const rawColsUnknown: unknown = d.columns
  const colDefs: FilteredListColumn[] = isObjectColumnList(rawColsUnknown)
    ? rawColsUnknown
    : isFilteredListRowArray(rawRows)
      ? Object.keys(rawRows[0].cells ?? {}).map((k) => ({ key: k, label: k, type: 'text' as const }))
      : []

  if (!colDefs.length || !rawRows.length) {
    return `<div class="empty-note">رکوردی با شرایط فیلترشده یافت نشد.</div>`
  }

  const MAX_WIDGET_ROWS = 250
  const sliced = rawRows.slice(0, MAX_WIDGET_ROWS)
  const truncatedNote =
    rawRows.length > sliced.length || d.truncated
      ? `<div class="trunc-note">نمایش ${formatNumber(sliced.length)} از ${formatNumber(d.total_matched ?? rawRows.length)} رکورد در PDF</div>`
      : ''

  const bodyHtml = sliced
    .map((rawRow, idx) => {
      const cellsMap: Record<string, string | number | null> =
        rawRow && typeof rawRow === 'object' && 'cells' in (rawRow as object)
          ? ((rawRow as FilteredListRow).cells ?? {})
          : ((rawRow as Record<string, string | number | null>) ?? {})
      const tds = colDefs
        .map((col) => {
          const val = cellsMap[col.key]
          const isNum = typeof val === 'number' || col.type === 'number'
          return `<td class="${isNum ? 'num' : ''}">${fmtCell(val)}</td>`
        })
        .join('')
      return `<tr><td class="col-idx num">${formatNumber(idx + 1)}</td>${tds}</tr>`
    })
    .join('')

  let summaryRow = ''
  if (d.show_summary && d.summary && Object.keys(d.summary).length > 0) {
    const sumCells = colDefs
      .map((col, ci) => {
        if (ci === 0) return `<td>جمع / میانگین</td>`
        const st = d.summary?.[col.key]
        if (!st) return `<td>—</td>`
        return `<td class="num">${fmtCell(st.sum)} <span class="muted">(${fmtCell(st.avg)})</span></td>`
      })
      .join('')
    summaryRow = `<tr class="total-row"><td class="col-idx num">Σ</td>${sumCells}</tr>`
  }

  return `${truncatedNote}<table class="${tableClassFor(colDefs.length)}"><thead><tr><th class="col-idx">#</th>${colDefs
    .map((c) => `<th>${esc(c.label)}${c.unit ? ` (${esc(c.unit)})` : ''}</th>`)
    .join('')}</tr></thead><tbody>${bodyHtml}${summaryRow}</tbody></table>`
}

function widgetToTableHtml(
  widget: ReportWidgetResult,
  includeCharts: boolean,
  fieldLabelMap?: Record<string, string>,
): string {
  const d = widget.data
  if (!d) return ''

  // 1. KPI cards
  if (widget.type === 'kpi' && d.cards?.length) {
    const cards = d.cards.filter((c) => !c.hidden)
    return `<table class="data-table"><thead><tr><th>شاخص</th><th>مقدار</th><th>واحد</th><th>جزئیات آماری</th></tr></thead><tbody>${cards
      .map((c) => {
        const sub = Object.entries(c.sub ?? {})
          .map(([k, v]) => `${esc(STAT_FA[k] ?? k)}: ${fmtCell(v)}`)
          .join(' · ')
        return `<tr><td><strong>${esc(c.label)}</strong></td><td class="num">${fmtCell(c.value)}</td><td>${esc(c.unit || '—')}</td><td>${sub || '—'}</td></tr>`
      })
      .join('')}</tbody></table>`
  }

  // 2. Filtered List (backend sends columns as {key,label,type,unit}[] and rows as {id,cells}[])
  if (widget.type === 'filtered_list' || isObjectColumnList(d.columns as unknown[] | undefined) || isFilteredListRowArray(d.rows as unknown[] | undefined)) {
    return renderFilteredListHtml(d)
  }

  // 3. Stat table or Group table or generic flat rows
  if (d.rows?.length) {
    const flatRows = d.rows as Record<string, unknown>[]
    const rawCols = (d.columns?.length ? d.columns : Object.keys(flatRows[0])) as string[]
    // In stat_table hide raw technical "field" ref column if human "label" column is already present
    const cols =
      widget.type === 'stat_table' && rawCols.includes('label')
        ? rawCols.filter((c) => c !== 'field')
        : rawCols
    const sliced = flatRows.slice(0, 250)
    const totalObj = d.total && typeof d.total === 'object' ? (d.total as Record<string, unknown>) : null
    const totalRowHtml = totalObj
      ? `<tr class="total-row"><td class="col-idx num">Σ</td>${cols
          .map((c) => `<td class="${typeof totalObj[c] === 'number' ? 'num' : ''}">${fmtCell(totalObj[c])}</td>`)
          .join('')}</tr>`
      : ''

    return `<table class="${tableClassFor(cols.length)}"><thead><tr><th class="col-idx">#</th>${cols
      .map((c) => `<th>${esc(aggColLabel(String(c), fieldLabelMap))}</th>`)
      .join('')}</tr></thead><tbody>${sliced
      .map(
        (r, idx) =>
          `<tr><td class="col-idx num">${formatNumber(idx + 1)}</td>${cols
            .map((c) => `<td class="${typeof r[c] === 'number' ? 'num' : ''}">${fmtCell(r[c])}</td>`)
            .join('')}</tr>`,
      )
      .join('')}${totalRowHtml}</tbody></table>`
  }

  // 4. Chart (points + optional SVG)
  if (d.points?.length) {
    const valLabel = d.value_label || widget.title || 'مقدار'
    const cType: 'bar' | 'line' | 'pie' = d.chart === 'pie' ? 'pie' : d.chart === 'line' ? 'line' : 'bar'
    const totalVal = d.points.reduce((acc, p) => acc + Math.max(0, Number(p.value ?? 0)), 0)
    const tableHtml = `<table class="data-table"><thead><tr><th>#</th><th>دسته‌بندی / تاریخ</th><th>${esc(valLabel)}</th>${
      cType === 'pie' ? '<th>سهم (٪)</th>' : ''
    }</tr></thead><tbody>${d.points
      .map((pt, i) => {
        const v = Number(pt.value ?? 0)
        const pct = totalVal > 0 ? Math.round((v / totalVal) * 1000) / 10 : 0
        return `<tr><td class="num">${formatNumber(i + 1)}</td><td><strong>${esc(pt.label || pt.x)}</strong></td><td class="num">${fmtCell(pt.value)}</td>${
          cType === 'pie' ? `<td class="num">${formatNumber(pct)}٪</td>` : ''
        }</tr>`
      })
      .join('')}</tbody></table>`
    const chartHtml = includeCharts
      ? `<div class="chart-wrap">${renderSvgChart({
          id: `w-${widget.id}`,
          title: widget.title,
          type: cType,
          labels: d.points.map((p) => p.label || p.x),
          series: [{ name: valLabel, values: d.points.map((p) => Number(p.value ?? 0)) }],
        })}</div>`
      : ''
    return `${chartHtml}${tableHtml}`
  }

  // 5. Flowsheet -> structured node & KPI table
  if (widget.type === 'flowsheet' && d.nodes?.length) {
    return `<table class="data-table"><thead><tr><th>#</th><th>تجهیز / بخش</th><th>کد</th><th>تعداد رکورد</th><th>شاخص‌ها و مقادیر</th></tr></thead><tbody>${d.nodes
      .map((n, idx) => {
        const metrics = (n.callout?.items ?? [])
          .map((it) => `${esc(it.label)}: ${formatFlowsheetValue(it.value, it.format)}${it.unit ? ` ${esc(it.unit)}` : ''}`)
          .join(' · ')
        return `<tr><td class="num">${formatNumber(idx + 1)}</td><td><strong>${esc(n.label)}</strong></td><td>${esc(n.code || '—')}</td><td class="num">${fmtCell(n.matched_records ?? 0)}</td><td>${metrics || '—'}</td></tr>`
      })
      .join('')}</tbody></table>`
  }

  return `<div class="empty-note">داده‌ای برای نمایش در این بخش وجود ندارد.</div>`
}

export function printCustomMadancoPdf(input: CustomPdfBuildInput): void {
  const {
    reportTitle,
    subtitle,
    factoryName,
    tabName,
    userFullName,
    dateFrom,
    dateTo,
    generatedDateJalali,
    generatedDateFileSlug,
    widgets,
    includeWidgetCharts = true,
    customCharts = [],
    rawColumns = [],
    rawRows = [],
    fieldLabelMap,
    maxRawRows = 250,
    totalRawCount,
    sectionOrder = ['widgets', 'charts', 'raw_table'],
  } = input

  const rangeText =
    dateFrom || dateTo
      ? `${dateFrom ? formatDate(dateFrom) : 'ابتدا'} تا ${dateTo ? formatDate(dateTo) : 'اکنون'}`
      : 'همه تاریخ‌ها'

  const fileTitle = `${reportTitle}_${generatedDateFileSlug}`

  const widgetSections = widgets
    .map(({ reportName, widget }) => {
      const body = widgetToTableHtml(widget, includeWidgetCharts, fieldLabelMap)
      if (!body) return ''
      return `<section class="section-block"><div class="section-title-bar"><span class="section-dot"></span><div><div class="section-title">${esc(
        widget.title,
      )}</div><div class="section-sub">منبع: ${esc(reportName)}</div></div></div>${body}</section>`
    })
    .join('')

  const customChartSections = customCharts
    .map(
      (ch) =>
        `<section class="section-block"><div class="section-title-bar"><span class="section-dot" style="background:#efa73f"></span><div><div class="section-title">${
          ch.isMagic ? '★ ' : ''
        }${esc(ch.title)}</div>${
          ch.subtitle ? `<div class="section-sub">${esc(ch.subtitle)}</div>` : ''
        }</div></div><div class="chart-wrap">${renderSvgChart(ch)}</div></section>`,
    )
    .join('')

  const cappedRaw = rawRows.slice(0, maxRawRows)
  const actualTotalRaw = totalRawCount && totalRawCount > rawRows.length ? totalRawCount : rawRows.length
  const rawTruncNote =
    actualTotalRaw > cappedRaw.length
      ? `<div class="trunc-note">نمایش ${formatNumber(cappedRaw.length)} رکورد اول از مجموع ${formatNumber(actualTotalRaw)} رکورد برای سرعت و حجم بهینه PDF</div>`
      : ''

  const rawTableSection =
    rawColumns.length > 0 && cappedRaw.length > 0
      ? `<section class="section-block"><div class="section-title-bar"><span class="section-dot"></span><div><div class="section-title">جدول رکوردهای ثبت‌شده (${formatNumber(
          actualTotalRaw,
        )} رکورد)</div><div class="section-sub">${esc(
          tabName || '',
        )}</div></div></div>${rawTruncNote}<table class="${tableClassFor(rawColumns.length)}"><thead><tr><th class="col-idx">#</th>${rawColumns
          .map((c) => `<th>${esc(c)}</th>`)
          .join('')}</tr></thead><tbody>${cappedRaw
          .map(
            (r, idx) =>
              `<tr><td class="col-idx num">${formatNumber(idx + 1)}</td>${rawColumns
                .map((c) => `<td class="${typeof r[c] === 'number' ? 'num' : ''}">${fmtCell(r[c])}</td>`)
                .join('')}</tr>`,
          )
          .join('')}</tbody></table></section>`
      : ''

  const orderedKinds: PdfSectionKind[] = Array.from(new Set<PdfSectionKind>([...sectionOrder, 'widgets', 'charts', 'raw_table']))
  const sectionMap: Record<PdfSectionKind, string> = {
    widgets: widgetSections,
    charts: customChartSections,
    raw_table: rawTableSection,
  }
  const orderedBodyHtml = orderedKinds.map((k) => sectionMap[k]).join('')

  const html = `<!DOCTYPE html>
<html dir="rtl" lang="fa">
<head>
<meta charset="UTF-8" />
<title>${esc(fileTitle)}</title>
<style>
  @font-face {
    font-family: 'IRANYekan';
    src: url('/fonts/IRANYekan-Regular.ttf') format('truetype');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'IRANYekan';
    src: url('/fonts/IRANYekan-Bold.ttf') format('truetype');
    font-weight: 700;
    font-style: normal;
  }

  @page {
    size: A4 portrait;
    margin: 9mm 9mm 11mm 9mm;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    font-family: 'IRANYekan', Tahoma, sans-serif;
    font-weight: 400;
    color: #0f1821;
    background: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .print-shell {
    width: 100%;
    max-width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }
  .print-shell > thead { display: table-header-group; }
  .print-shell > tfoot { display: table-footer-group; }
  .print-shell > tbody > tr > td { max-width: 100%; overflow-wrap: anywhere; }

  .pdf-header {
    border-bottom: 2.5px solid #efa73f;
    background: #fdf6ec;
    padding: 8px 12px;
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    max-width: 100%;
  }
  .header-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .header-logo {
    height: 32px;
    width: auto;
    object-fit: contain;
    background: #ffffff;
    padding: 2px 5px;
    border: 1px solid #e4ddd2;
    flex-shrink: 0;
  }
  .company-name {
    font-size: 10.5px;
    font-weight: 700;
    color: #0f1821;
    word-break: break-word;
  }
  .report-title-head {
    font-size: 12px;
    font-weight: 700;
    color: #c92127;
    margin-top: 2px;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .header-date {
    text-align: left;
    font-size: 9.5px;
    font-weight: 700;
    color: #774719;
    background: #fae8ce;
    padding: 4px 8px;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .page1-meta {
    background: #fae8ce;
    border: 1px solid #e4ddd2;
    border-right: 4px solid #c92127;
    padding: 8px 12px;
    margin-bottom: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 10px;
    break-inside: avoid;
    page-break-inside: avoid;
    max-width: 100%;
  }
  .meta-item { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
  .meta-label { font-weight: 700; color: #774719; }
  .meta-val { font-weight: 700; color: #0f1821; }

  .section-block {
    margin-bottom: 12px;
    max-width: 100%;
  }
  .section-title-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 6px;
    padding-bottom: 3px;
    border-bottom: 1.5px solid #e4ddd2;
    break-after: avoid;
    page-break-after: avoid;
    min-width: 0;
  }
  .section-dot {
    width: 8px;
    height: 8px;
    background: #c92127;
    flex-shrink: 0;
  }
  .section-title { font-size: 11px; font-weight: 700; color: #0f1821; word-break: break-word; overflow-wrap: anywhere; }
  .section-sub { font-size: 9px; color: #64748b; word-break: break-word; }

  .chart-wrap {
    margin-bottom: 8px;
    width: 100%;
    max-width: 100%;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .trunc-note {
    font-size: 8.5px;
    color: #774719;
    background: #fdf6ec;
    border-right: 3px solid #efa73f;
    padding: 3px 7px;
    margin-bottom: 4px;
  }

  .data-table {
    width: 100%;
    max-width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 9px;
    border: 1px solid #d9cfc1;
  }
  .data-table.compact { font-size: 8px; }
  .data-table.dense { font-size: 7px; }
  .data-table thead { display: table-header-group; }
  .data-table tr { break-inside: avoid; page-break-inside: avoid; }
  .data-table th.col-idx,
  .data-table td.col-idx {
    width: 24px;
    text-align: center;
    padding-left: 2px;
    padding-right: 2px;
  }
  .data-table thead th {
    background: #0f1821;
    color: #efa73f;
    font-weight: 700;
    padding: 5px 5px;
    text-align: right;
    border-bottom: 2px solid #efa73f;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .data-table.compact thead th { padding: 4px 3.5px; }
  .data-table.dense thead th { padding: 3px 2.5px; }
  .data-table tbody td {
    padding: 4px 5px;
    border-bottom: 1px solid #e4ddd2;
    color: #0f1821;
    word-break: break-word;
    overflow-wrap: anywhere;
    vertical-align: middle;
  }
  .data-table.compact tbody td { padding: 3px 3.5px; }
  .data-table.dense tbody td { padding: 2.5px 2.5px; }
  .data-table tbody tr:nth-child(even) { background: #fdf6ec; }
  .data-table tbody tr.total-row td {
    background: #fae8ce;
    font-weight: 700;
    border-top: 1.5px solid #c92127;
  }
  .data-table .num {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .muted { font-weight: 400; color: #64748b; font-size: 8px; }

  .empty-note {
    font-size: 9.5px;
    color: #64748b;
    padding: 6px;
    background: #fdf6ec;
  }

  .pdf-footer {
    border-top: 2px solid #efa73f;
    background: #fdf6ec;
    padding: 6px 12px;
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 9.5px;
    font-weight: 700;
    color: #0f1821;
  }
  .footer-slogan { color: #c92127; font-weight: 700; }
  .footer-url { font-family: monospace; color: #774719; }
</style>
</head>
<body>
  <table class="print-shell">
    <thead>
      <tr>
        <td>
          <div class="pdf-header">
            <div class="header-brand">
              <img src="/madanco-logo.png" alt="معدنکو" class="header-logo" />
              <div>
                <div class="company-name">محاسبات عملیات داده ارزیابی نوین (معدنکو)</div>
                <div class="report-title-head">${esc(reportTitle)}</div>
              </div>
            </div>
            <div class="header-date">تاریخ گزارش‌گیری: ${esc(generatedDateJalali)}</div>
          </div>
        </td>
      </tr>
    </thead>
    <tfoot>
      <tr>
        <td>
          <div class="pdf-footer">
            <span class="footer-slogan">فناوری در خدمت معدن</span>
            <span class="footer-url" dir="ltr">madan.co.ir</span>
          </div>
        </td>
      </tr>
    </tfoot>
    <tbody>
      <tr>
        <td>
          <div class="page1-meta">
            <div class="meta-item">
              <span class="meta-label">کارخانه / بخش:</span>
              <span class="meta-val">${esc(factoryName)}${tabName ? ` — ${esc(tabName)}` : ''}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">بازه تاریخی گزارش:</span>
              <span class="meta-val">${esc(rangeText)}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">تهیه‌کننده گزارش:</span>
              <span class="meta-val">${esc(userFullName)}</span>
            </div>
            ${subtitle ? `<div class="meta-item" style="width:100%"><span class="meta-label">توضیحات:</span><span class="meta-val">${esc(subtitle)}</span></div>` : ''}
          </div>
          ${orderedBodyHtml}
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`

  htmlToPdf(html, fileTitle, { title: fileTitle })
}
