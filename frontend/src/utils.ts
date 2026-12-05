// ── تبدیل تاریخ میلادی به شمسی (Jalali) ─────────────────────────────
const div = (a: number, b: number) => Math.floor(a / b)
const mod = (a: number, b: number) => a - Math.floor(a / b) * b

export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
  const gy2 = gm > 2 ? gy + 1 : gy
  let days = 355666 + 365 * gy + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) + gd + g_d_m[gm - 1]
  let jy = -1595 + 33 * div(days, 12053)
  days = mod(days, 12053)
  jy += 4 * div(days, 1461)
  days = mod(days, 1461)
  if (days > 365) {
    jy += div(days - 1, 365)
    days = mod(days - 1, 365)
  }
  let jm: number, jd: number
  if (days < 186) {
    jm = 1 + div(days, 31)
    jd = mod(days, 31) + 1
  } else {
    jm = 7 + div(days - 186, 30)
    jd = mod(days - 186, 30) + 1
  }
  return [jy, jm, jd]
}

// معکوس: شمسی -> میلادی (جستجو از روز شروعِ سال شمسی؛ همیشه دقیقاً معکوس gregorianToJalali)
export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  // سال شمسی تقریباً از اواخر اسفندِ میلادیِ (jy+621) شروع می‌شود
  const start = new Date(Date.UTC(jy + 621, 2, 19))
  for (let k = 0; k < 400; k++) {
    const dt = new Date(start.getTime() + k * 86400000)
    const c = gregorianToJalali(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
    if (c[0] === jy && c[1] === jm && c[2] === jd) {
      return [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()]
    }
  }
  return [jy + 621, 3, 20]
}

export function isJalaliLeap(jy: number): boolean {
  return mod(((mod((jy > 0 ? jy - 474 : jy - 473), 2820) + 474) * 682), 2816) < 682
}

export function jalaliDaysInMonth(jy: number, jm: number): number {
  if (jm <= 6) return 31
  if (jm <= 11) return 30
  return isJalaliLeap(jy) ? 30 : 29
}

export const PERSIAN_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']

// شاخص `new Date().getDay()` (۰=یکشنبه ... ۶=شنبه)
export const PERSIAN_WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']

function parseISO(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('T')[0].split('-').map(Number)
  return { y, m, d }
}

export function toJalali(iso: string): [number, number, number] | null {
  if (!iso) return null
  const { y, m, d } = parseISO(iso)
  if (!y || !m || !d) return null
  return gregorianToJalali(y, m, d)
}

export interface JalaliParts {
  jy: number
  jm: number
  jd: number
}

export function isoToJalaliParts(iso: string): JalaliParts | null {
  const j = toJalali(iso)
  if (!j) return null
  return { jy: j[0], jm: j[1], jd: j[2] }
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  if (!jy || !jm || !jd) return ''
  if (jm < 1 || jm > 12) return ''
  if (jd < 1 || jd > jalaliDaysInMonth(jy, jm)) return ''
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd)
  return `${gy}-${pad(gm)}-${pad(gd)}`
}

export function normalizePersianDigits(s: string): string {
  if (!s) return ''
  return s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
}

export function parseJalaliSlash(str: string): [number, number, number] | null {
  if (!str) return null
  const cleaned = normalizePersianDigits(str).trim().replace(/[.\-_]/g, '/')
  const parts = cleaned.split('/').filter(Boolean).map((p) => parseInt(p, 10))
  if (parts.length !== 3) return null
  let [jy, jm, jd] = parts
  if (isNaN(jy) || isNaN(jm) || isNaN(jd)) return null
  if (jy < 100) jy = 1400 + jy
  if (jy < 1300 || jy > 1500) return null
  if (jm < 1 || jm > 12) return null
  if (jd < 1 || jd > 31) return null
  if (jm > 6 && jd > 30) return null
  if (jm === 12 && jd > (isJalaliLeap(jy) ? 30 : 29)) return null
  return [jy, jm, jd]
}

export function jalaliSlashToIso(jalaliStr: string): string | null {
  if (!jalaliStr) return null
  const trimmed = normalizePersianDigits(jalaliStr).trim()
  if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed
  }
  const parts = parseJalaliSlash(trimmed)
  if (!parts) return null
  return jalaliToIso(parts[0], parts[1], parts[2])
}

export function formatJalaliSlash(jy: number, jm: number, jd: number): string {
  return `${jy}/${pad(jm)}/${pad(jd)}`
}

export function todayJalali(): string {
  return formatDate(todayISO())
}

export function weekdayFa(iso: string): string {
  const { y, m, d } = parseISO(iso)
  if (!y || !m || !d) return ''
  return PERSIAN_WEEKDAYS[new Date(y, m - 1, d).getDay()]
}

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`)

export function formatDate(iso: string): string {
  if (!iso) return '-'
  const j = toJalali(iso)
  if (!j) return iso
  return `${j[0]}/${pad(j[1])}/${pad(j[2])}`
}

export function formatDateFull(iso: string): string {
  if (!iso) return '-'
  const j = toJalali(iso)
  if (!j) return iso
  const { y, m, d } = parseISO(iso)
  const wd = PERSIAN_WEEKDAYS[new Date(y, m - 1, d).getDay()]
  return `${wd} ${j[2]} ${PERSIAN_MONTHS[j[1] - 1]} ${j[0]}`
}

export function formatDateWithWeekday(iso: string): string {
  if (!iso) return '-'
  const j = toJalali(iso)
  if (!j) return iso
  const { y, m, d } = parseISO(iso)
  const wd = PERSIAN_WEEKDAYS[new Date(y, m - 1, d).getDay()]
  return `${wd} · ${j[0]}/${pad(j[1])}/${pad(j[2])}`
}

export function shiftHours(hhmmStart: string | undefined, hhmmEnd: string | undefined): number {
  if (!hhmmStart || !hhmmEnd) return 0
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  let mins = toMin(hhmmEnd) - toMin(hhmmStart)
  if (mins < 0) mins += 24 * 60
  return mins / 60
}

export function formatHours(h: number | null | undefined): string {
  if (h === null || h === undefined || isNaN(h as number)) return '-'
  const v = h as number
  if (v === 0) return '0:00'
  const sign = v < 0 ? '-' : ''
  const abs = Math.abs(v)
  let hh = Math.floor(abs)
  let mm = Math.round((abs - hh) * 60)
  if (mm === 60) { hh += 1; mm = 0 }
  return `${sign}${hh}:${String(mm).padStart(2, '0')}`
}

export function parseHoursHM(s: string): number {
  if (!s) return 0
  const t = s.trim().replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  if (t.includes(':')) {
    const [hs, ms] = t.split(':')
    const h = Number(hs) || 0
    const m = Number(ms) || 0
    return h + m / 60
  }
  return Number(t) || 0
}

export function round2(n: number | null | undefined): number {
  if (n === null || n === undefined || isNaN(n)) return 0
  return Math.round(((n as number) + Number.EPSILON) * 100) / 100
}

export function formatNumber(n: number | null | undefined, maxDecimals: number = 2): string {
  if (n === null || n === undefined || isNaN(n)) return '-'
  return new Intl.NumberFormat('fa-IR', { maximumFractionDigits: maxDecimals }).format(n)
}

export function formatPercent(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return '-'
  return `${formatNumber(round2(n), 2)}٪`
}

export function classNames(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

export function todayISO(): string {
  const d = new Date()
  const off = d.getTimezoneOffset()
  const local = new Date(d.getTime() - off * 60000)
  return local.toISOString().split('T')[0]
}

export const JALALI_QUARTER_LABELS = [
  'سه‌ماهه اول (بهار)',
  'سه‌ماهه دوم (تابستان)',
  'سه‌ماهه سوم (پاییز)',
  'سه‌ماهه چهارم (زمستان)',
] as const

export function toFaDigits(v: string | number): string {
  return String(v).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
}

export function currentJalaliYM(): { jy: number; jm: number } {
  const j = toJalali(todayISO())
  return j ? { jy: j[0], jm: j[1] } : { jy: 1404, jm: 1 }
}

export function shiftJalaliMonth(jy: number, jm: number, delta: number): { jy: number; jm: number } {
  const total = jy * 12 + (jm - 1) + delta
  const nextY = Math.floor(total / 12)
  const nextM = ((total % 12) + 12) % 12 + 1
  return { jy: nextY, jm: nextM }
}

/** بازه ۱ تا آخرین روز ماه شمسی مشخص */
export function jalaliMonthRange(jy: number, jm: number): { date_from: string; date_to: string } {
  const lastDay = jalaliDaysInMonth(jy, jm)
  return {
    date_from: jalaliToIso(jy, jm, 1),
    date_to: jalaliToIso(jy, jm, lastDay),
  }
}

/** بازه ۱ تا آخرین روز (۳۰/۳۱/۲۹) ماه شمسی جاری به فرمت ISO میلادی */
export function currentJalaliMonthRange(): { date_from: string; date_to: string } {
  const { jy, jm } = currentJalaliYM()
  return jalaliMonthRange(jy, jm)
}

/** بازه فصل سه‌ماهه شمسی (q از 1 تا 4) */
export function jalaliQuarterRange(jy: number, q: 1 | 2 | 3 | 4): { date_from: string; date_to: string } {
  const startM = (q - 1) * 3 + 1
  const endM = q * 3
  return {
    date_from: jalaliToIso(jy, startM, 1),
    date_to: jalaliToIso(jy, endM, jalaliDaysInMonth(jy, endM)),
  }
}

export function shiftJalaliQuarter(jy: number, q: 1 | 2 | 3 | 4, delta: number): { jy: number; q: 1 | 2 | 3 | 4 } {
  const total = jy * 4 + (q - 1) + delta
  const nextY = Math.floor(total / 4)
  const nextQ = (((total % 4) + 4) % 4 + 1) as 1 | 2 | 3 | 4
  return { jy: nextY, q: nextQ }
}

export function rollingJalaliMonthsRange(monthsCount: number): { date_from: string; date_to: string } {
  const cur = currentJalaliYM()
  const start = shiftJalaliMonth(cur.jy, cur.jm, -(monthsCount - 1))
  return {
    date_from: jalaliToIso(start.jy, start.jm, 1),
    date_to: jalaliToIso(cur.jy, cur.jm, jalaliDaysInMonth(cur.jy, cur.jm)),
  }
}

export function jalaliYearRange(jy: number): { date_from: string; date_to: string } {
  return {
    date_from: jalaliToIso(jy, 1, 1),
    date_to: jalaliToIso(jy, 12, jalaliDaysInMonth(jy, 12)),
  }
}

export type DetectedJalaliPeriod =
  | { kind: 'all' }
  | { kind: 'month'; jy: number; jm: number; isCurrent: boolean; isPrev: boolean; label: string }
  | { kind: 'quarter'; jy: number; q: 1 | 2 | 3 | 4; isCurrent: boolean; isPrev: boolean; label: string }
  | { kind: 'rolling3'; label: string }
  | { kind: 'year'; jy: number; isCurrent: boolean; label: string }
  | { kind: 'custom' }

export function detectJalaliPeriod(dateFrom?: string, dateTo?: string): DetectedJalaliPeriod {
  if (!dateFrom && !dateTo) return { kind: 'all' }
  const cur = currentJalaliYM()
  const prevM = shiftJalaliMonth(cur.jy, cur.jm, -1)
  const curQ = (Math.floor((cur.jm - 1) / 3) + 1) as 1 | 2 | 3 | 4
  const prevQ = shiftJalaliQuarter(cur.jy, curQ, -1)

  if (dateFrom && dateTo) {
    const jf = toJalali(dateFrom)
    const jt = toJalali(dateTo)
    if (jf && jt && jf[2] === 1 && jt[2] === jalaliDaysInMonth(jt[0], jt[1])) {
      // یک ماه کامل شمسی
      if (jf[0] === jt[0] && jf[1] === jt[1]) {
        const jy = jf[0]
        const jm = jf[1]
        return {
          kind: 'month',
          jy,
          jm,
          isCurrent: jy === cur.jy && jm === cur.jm,
          isPrev: jy === prevM.jy && jm === prevM.jm,
          label: `${PERSIAN_MONTHS[jm - 1]} ${toFaDigits(jy)}`,
        }
      }
      // یک فصل سه‌ماهه شمسی
      if (jf[0] === jt[0] && jf[1] % 3 === 1 && jt[1] === jf[1] + 2) {
        const jy = jf[0]
        const q = ((jf[1] - 1) / 3 + 1) as 1 | 2 | 3 | 4
        return {
          kind: 'quarter',
          jy,
          q,
          isCurrent: jy === cur.jy && q === curQ,
          isPrev: jy === prevQ.jy && q === prevQ.q,
          label: `${JALALI_QUARTER_LABELS[q - 1]} ${toFaDigits(jy)}`,
        }
      }
      // یک سال کامل شمسی
      if (jf[0] === jt[0] && jf[1] === 1 && jt[1] === 12) {
        return {
          kind: 'year',
          jy: jf[0],
          isCurrent: jf[0] === cur.jy,
          label: `کل سال ${toFaDigits(jf[0])}`,
        }
      }
      // ۳ ماه اخیر منتهی به این ماه
      const r3 = rollingJalaliMonthsRange(3)
      if (dateFrom === r3.date_from && dateTo === r3.date_to) {
        return { kind: 'rolling3', label: '۳ ماه اخیر' }
      }
    }
  }
  return { kind: 'custom' }
}

export type ReportRange = 'daily' | 'weekly' | 'monthly' | 'custom'

export function rangeBounds(
  range: ReportRange,
  customFrom?: string,
  customTo?: string,
): { from: string; to: string; groupBy: 'day' | 'isoWeek' | 'month' } {
  const today = new Date()
  const to = todayISO()
  if (range === 'daily') {
    const from = new Date(today)
    from.setDate(today.getDate() - 29)
    return { from: from.toISOString().split('T')[0], to, groupBy: 'day' }
  }
  if (range === 'weekly') {
    const from = new Date(today)
    from.setDate(today.getDate() - 83)
    return { from: from.toISOString().split('T')[0], to, groupBy: 'isoWeek' }
  }
  if (range === 'monthly') {
    const from = new Date(today)
    from.setMonth(today.getMonth() - 11)
    return { from: from.toISOString().split('T')[0], to, groupBy: 'month' }
  }
  return { from: customFrom || to, to: customTo || to, groupBy: 'day' }
}

const EXCEL_COL_WIDTHS = [
  { wch: 18 }, { wch: 22 }, { wch: 10 }, { wch: 16 },
  { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
  { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 },
]

export async function exportToExcel(
  rows: Record<string, string | number>[],
  fileName: string,
): Promise<void> {
  const XLSX = await import('xlsx')
  const ws = XLSX.utils.json_to_sheet(rows)

  ws['!cols'] = EXCEL_COL_WIDTHS

  const headerRange = XLSX.utils.decode_range(ws['!ref'] || 'A1')
  for (let c = headerRange.s.c; c <= headerRange.e.c; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c })
    const cell = ws[addr]
    if (cell) {
      cell.font = { bold: true, sz: 11, name: 'B Nazanin' }
      cell.alignment = { horizontal: 'center', vertical: 'center' }
      cell.fill = { fgColor: { rgb: '1E3A5F' }, patternType: 'solid' }
      cell.font.color = { rgb: 'FFFFFF' }
    }
  }

  for (let r = headerRange.s.r + 1; r <= headerRange.e.r; r++) {
    for (let c = headerRange.s.c; c <= headerRange.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      const cell = ws[addr]
      if (cell) {
        cell.alignment = { horizontal: 'center', vertical: 'center' }
        cell.font = { sz: 10, name: 'B Nazanin' }
      }
    }
  }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'گزارش')
  XLSX.writeFile(wb, `${fileName}.xlsx`)
}

function htmlToPdf(
  html: string,
  fileName: string,
): void {
  // Create a hidden iframe
  const iframe = document.createElement('iframe')
  iframe.style.position = 'absolute'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = 'none'
  document.body.appendChild(iframe)

  // Write the HTML content
  const iframeDoc = iframe.contentWindow?.document
  if (!iframeDoc) {
    // Fallback: open in new window
    const win = window.open('', '_blank')
    win?.document.write(html)
    win?.document.close()
    win?.focus()
    win?.print()
    return
  }

  iframeDoc.open()
  iframeDoc.write(html)
  iframeDoc.close()

  // Wait for fonts to load, then print
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()

    // Clean up after print dialog closes
    setTimeout(() => {
      document.body.removeChild(iframe)
    }, 1000)
  }, 500)
}

export async function exportToPdf(
  rows: Record<string, string | number>[],
  fileName: string,
  title: string,
): Promise<void> {
  const headers = Object.keys(rows[0] || {}).map(k => k)
  const today = new Date().toLocaleDateString('fa-IR')
  const dateStr = `${today}`

  function esc(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  // Build HTML table
  const headerRow = headers.map(h => `<th style="padding:6px 10px;background:#1e3a5f;color:#fff;font-weight:700;font-size:10px;text-align:center;border:1px solid #334155;">${esc(h)}</th>`).join('')

  const bodyRows = rows.map(r =>
    '<tr>' + headers.map(h => {
      const v = r[h]
      const val = v !== null && v !== undefined && v !== '' && v !== '\u2014' ? String(v) : ''
      return `<td style="padding:4px 8px;font-size:9px;text-align:center;border:1px solid #cbd5e1;">${esc(val)}</td>`
    }).join('') + '</tr>'
  ).join('')

  const html = `<!DOCTYPE html>
<html dir="rtl" lang="fa">
<head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>
  @font-face {
    font-family: 'Vazirmatn';
    src: url('/fonts/Vazirmatn-FD-Regular.ttf') format('truetype');
    font-weight: normal;
  }
  @font-face {
    font-family: 'Vazirmatn';
    src: url('/fonts/Vazirmatn-FD-Bold.ttf') format('truetype');
    font-weight: bold;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Vazirmatn', Tahoma, sans-serif;
    direction: rtl;
    padding: 20px;
    color: #1e293b;
  }
  .header {
    text-align: center;
    margin-bottom: 16px;
    padding-bottom: 12px;
    border-bottom: 2px solid #1e3a5f;
  }
  .header h1 { font-size: 18px; color: #1e3a5f; margin-bottom: 4px; }
  .header .meta { font-size: 10px; color: #64748b; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
  }
  th { background: #1e3a5f; color: #fff; font-weight: bold; font-size: 10px; }
  td { font-size: 9px; }
  tr:nth-child(even) { background: #f8fafc; }
  tr:nth-child(odd) { background: #fff; }
  .footer {
    text-align: center;
    margin-top: 20px;
    padding-top: 10px;
    border-top: 1px solid #cbd5e1;
    font-size: 8px;
    color: #94a3b8;
  }
  @media print {
    body { padding: 10px; }
    .no-print { display: none; }
    @page { margin: 15mm; }
  }
</style>
</head>
<body>
<div class="header">
  <h1>${esc(title)}</h1>
  <div class="meta">${esc(dateStr)}</div>
</div>
<table>
<thead><tr>${headerRow}</tr></thead>
<tbody>${bodyRows}</tbody>
</table>
<div class="footer">
  ${esc(title)} — تاریخ چاپ: ${esc(dateStr)}
</div>
</body>
</html>`

  htmlToPdf(html, fileName)
}
