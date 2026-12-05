import {
  formatJalaliSlash,
  gregorianToJalali,
  jalaliDaysInMonth,
  jalaliToGregorian,
  normalizePersianDigits,
  parseJalaliSlash,
} from '../../utils'
import type { FactoryTabInputSchema } from '../../types'

export type ExcelDateFormat =
  | 'jalali_slash'
  | 'jalali_dash'
  | 'jalali_compact'
  | 'jalali_dmy_slash'
  | 'jalali_dmy_dash'
  | 'gregorian_iso'
  | 'gregorian_slash'
  | 'gregorian_dmy_slash'

export type ExcelImportDateFormat = 'auto' | ExcelDateFormat

export const EXCEL_DATE_FORMAT_OPTIONS: {
  value: ExcelDateFormat
  label: string
  example: string
}[] = [
  { value: 'jalali_slash', label: 'شمسی: سال/ماه/روز', example: '1405/01/03' },
  { value: 'jalali_dash', label: 'شمسی: سال-ماه-روز', example: '1405-01-03' },
  { value: 'jalali_compact', label: 'شمسی: ۸ رقمی بدون جداکننده', example: '14050103' },
  { value: 'jalali_dmy_slash', label: 'شمسی: روز/ماه/سال', example: '03/01/1405' },
  { value: 'jalali_dmy_dash', label: 'شمسی: روز-ماه-سال', example: '03-01-1405' },
  { value: 'gregorian_iso', label: 'میلادی: سال-ماه-روز (ISO)', example: '2026-03-23' },
  { value: 'gregorian_slash', label: 'میلادی: سال/ماه/روز', example: '2026/03/23' },
  { value: 'gregorian_dmy_slash', label: 'میلادی: روز/ماه/سال', example: '23/03/2026' },
]

export const IMPORT_DATE_FORMAT_OPTIONS: {
  value: ExcelImportDateFormat
  label: string
  example: string
}[] = [
  { value: 'auto', label: 'تشخیص خودکار (شمسی / میلادی / اکسل)', example: 'همه فرمت‌ها' },
  ...EXCEL_DATE_FORMAT_OPTIONS,
]

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`)

function isValidJalali(jy: number, jm: number, jd: number): boolean {
  if (!Number.isInteger(jy) || !Number.isInteger(jm) || !Number.isInteger(jd)) return false
  if (jy < 1300 || jy > 1500) return false
  if (jm < 1 || jm > 12) return false
  return jd >= 1 && jd <= jalaliDaysInMonth(jy, jm)
}

function isValidGregorian(gy: number, gm: number, gd: number): boolean {
  if (!Number.isInteger(gy) || !Number.isInteger(gm) || !Number.isInteger(gd)) return false
  if (gy < 1900 || gy > 2100 || gm < 1 || gm > 12 || gd < 1 || gd > 31) return false
  const dt = new Date(Date.UTC(gy, gm - 1, gd))
  return (
    dt.getUTCFullYear() === gy &&
    dt.getUTCMonth() === gm - 1 &&
    dt.getUTCDate() === gd
  )
}

export function formatJalaliForExcel(
  jy: number,
  jm: number,
  jd: number,
  fmt: ExcelDateFormat,
): string {
  switch (fmt) {
    case 'jalali_slash':
      return `${jy}/${pad2(jm)}/${pad2(jd)}`
    case 'jalali_dash':
      return `${jy}-${pad2(jm)}-${pad2(jd)}`
    case 'jalali_compact':
      return `${jy}${pad2(jm)}${pad2(jd)}`
    case 'jalali_dmy_slash':
      return `${pad2(jd)}/${pad2(jm)}/${jy}`
    case 'jalali_dmy_dash':
      return `${pad2(jd)}-${pad2(jm)}-${jy}`
    case 'gregorian_iso': {
      const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd)
      return `${gy}-${pad2(gm)}-${pad2(gd)}`
    }
    case 'gregorian_slash': {
      const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd)
      return `${gy}/${pad2(gm)}/${pad2(gd)}`
    }
    case 'gregorian_dmy_slash': {
      const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd)
      return `${pad2(gd)}/${pad2(gm)}/${gy}`
    }
  }
}

export function formatJalaliSlashAs(jalaliSlashStr: string, fmt: ExcelDateFormat): string {
  const p = parseJalaliSlash(jalaliSlashStr)
  if (!p) return jalaliSlashStr
  return formatJalaliForExcel(p[0], p[1], p[2], fmt)
}

function stripInvisibleChars(s: string): string {
  return s
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
}

function excelSerialToJalali(serial: number, date1904 = false): string | null {
  // حذف بخش اعشاری با جبران خطای ممیز شناور اکسل (مثل 46103.9999999)
  const wholeDays = Math.floor(serial + 1e-6)
  const excelEpoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const jsDate = new Date(excelEpoch + wholeDays * 86400000)
  if (isNaN(jsDate.getTime())) return null
  const [jy, jm, jd] = gregorianToJalali(
    jsDate.getUTCFullYear(),
    jsDate.getUTCMonth() + 1,
    jsDate.getUTCDate(),
  )
  return formatJalaliSlash(jy, jm, jd)
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
}

/**
 * تبدیل هر تاریخ ورودی (طبق فرمت انتخاب‌شده یا تشخیص خودکار) به فرمت کانونی شمسی YYYY/MM/DD
 */
export function parseExcelDateWithFormat(
  val: unknown,
  fmt: ExcelImportDateFormat = 'auto',
  opts?: { date1904?: boolean },
): string | null {
  if (val === null || val === undefined || val === '') return null

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null
    const [jy, jm, jd] = gregorianToJalali(
      val.getFullYear(),
      val.getMonth() + 1,
      val.getDate(),
    )
    return formatJalaliSlash(jy, jm, jd)
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    // اگر عدد ۸ رقمی شبیه 14050103 یا 20260323 باشد
    if (val >= 13000101 && val <= 21001231 && Number.isInteger(val)) {
      const s = String(val)
      const y = Number(s.slice(0, 4))
      const m = Number(s.slice(4, 6))
      const d = Number(s.slice(6, 8))
      if (isValidJalali(y, m, d)) return formatJalaliSlash(y, m, d)
      if (isValidGregorian(y, m, d)) {
        const [jy, jm, jd] = gregorianToJalali(y, m, d)
        return formatJalaliSlash(jy, jm, jd)
      }
    }
    if (val > 0 && val < 200000) {
      return excelSerialToJalali(val, opts?.date1904)
    }
    return null
  }

  let str = normalizePersianDigits(stripInvisibleChars(String(val))).trim()
  if (!str) return null

  // پشتیبانی از تاریخ سریال عددی در قالب متن (مثلاً "46104" یا "46104.5")
  if (/^\d{4,5}(\.\d+)?$/.test(str)) {
    const num = Number(str)
    if (num >= 1000 && num < 200000) {
      return excelSerialToJalali(num, opts?.date1904)
    }
  }

  // حذف بخش زمان در صورت وجود (مثلاً 1405/01/03 08:30 یا 2026-03-23T00:00:00Z)
  str = str.replace(/T\d{1,2}:\d{2}.*$/, '').trim()
  // یکسان‌سازی جداکننده‌های یونیکد و حذف فاصله اطراف جداکننده (مثلاً "1405 / 01 / 03" یا "1405–01–03")
  str = str.replace(/[–—−‐‑‒؍\\]/g, '/').replace(/\s*([/\-.])\s*/g, '$1')

  // تاریخ‌های دارای نام ماه انگلیسی مثل 23-Mar-2026 یا Mar 23, 2026
  const dmyNameMatch = str.match(/(\d{1,2})[/\-\s]+([A-Za-z]{3,9})[/\-\s,]+(\d{2,4})/)
  if (dmyNameMatch) {
    const day = Number(dmyNameMatch[1])
    const mon = MONTH_NAME_MAP[dmyNameMatch[2].toLowerCase()]
    const rawY = Number(dmyNameMatch[3])
    const gy = rawY < 100 ? 2000 + rawY : rawY
    if (mon && isValidGregorian(gy, mon, day)) {
      const [jy, jm, jd] = gregorianToJalali(gy, mon, day)
      return formatJalaliSlash(jy, jm, jd)
    }
  }
  const mdyNameMatch = str.match(/([A-Za-z]{3,9})[\s\-/]+(\d{1,2})[,\s\-/]+(\d{2,4})/)
  if (mdyNameMatch) {
    const mon = MONTH_NAME_MAP[mdyNameMatch[1].toLowerCase()]
    const day = Number(mdyNameMatch[2])
    const rawY = Number(mdyNameMatch[3])
    const gy = rawY < 100 ? 2000 + rawY : rawY
    if (mon && isValidGregorian(gy, mon, day)) {
      const [jy, jm, jd] = gregorianToJalali(gy, mon, day)
      return formatJalaliSlash(jy, jm, jd)
    }
  }

  const compactMatch = str.match(/\b(\d{4})(\d{2})(\d{2})\b/)
  if (compactMatch) {
    const y = Number(compactMatch[1])
    const m = Number(compactMatch[2])
    const d = Number(compactMatch[3])
    if (fmt === 'auto' || fmt === 'jalali_compact') {
      if (isValidJalali(y, m, d)) return formatJalaliSlash(y, m, d)
    }
    if (fmt === 'auto' && isValidGregorian(y, m, d)) {
      const [jy, jm, jd] = gregorianToJalali(y, m, d)
      return formatJalaliSlash(jy, jm, jd)
    }
    if (fmt !== 'auto') return null
  }

  // استخراج الگوی تاریخ از رشته (حتی اگر پیشوند/پسوند متنی یا ساعت داشته باشد)
  const partsMatch = str.match(/(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/)
  if (!partsMatch) return null
  const a = Number(partsMatch[1])
  const b = Number(partsMatch[2])
  const c = Number(partsMatch[3])

  if (fmt === 'jalali_slash' || fmt === 'jalali_dash') {
    const jy = a < 100 ? 1400 + a : a
    return isValidJalali(jy, b, c) ? formatJalaliSlash(jy, b, c) : null
  }
  if (fmt === 'jalali_dmy_slash' || fmt === 'jalali_dmy_dash') {
    const jy = c < 100 ? 1400 + c : c
    return isValidJalali(jy, b, a) ? formatJalaliSlash(jy, b, a) : null
  }
  if (fmt === 'gregorian_iso' || fmt === 'gregorian_slash') {
    const gy = a < 100 ? 2000 + a : a
    if (!isValidGregorian(gy, b, c)) return null
    const [jy, jm, jd] = gregorianToJalali(gy, b, c)
    return formatJalaliSlash(jy, jm, jd)
  }
  if (fmt === 'gregorian_dmy_slash') {
    const gy = c < 100 ? 2000 + c : c
    if (!isValidGregorian(gy, b, a)) return null
    const [jy, jm, jd] = gregorianToJalali(gy, b, a)
    return formatJalaliSlash(jy, jm, jd)
  }

  // حالت تشخیص خودکار (auto)
  if (c >= 1300 && c <= 1500) {
    if (isValidJalali(c, b, a)) return formatJalaliSlash(c, b, a)
    if (isValidJalali(c, a, b)) return formatJalaliSlash(c, a, b)
  }
  if (c >= 1900 && c <= 2100) {
    if (isValidGregorian(c, b, a)) {
      const [jy, jm, jd] = gregorianToJalali(c, b, a)
      return formatJalaliSlash(jy, jm, jd)
    }
    if (isValidGregorian(c, a, b)) {
      const [jy, jm, jd] = gregorianToJalali(c, a, b)
      return formatJalaliSlash(jy, jm, jd)
    }
  }
  if (a >= 1900 && a <= 2100 && isValidGregorian(a, b, c)) {
    const [jy, jm, jd] = gregorianToJalali(a, b, c)
    return formatJalaliSlash(jy, jm, jd)
  }
  if (a >= 1300 && a <= 1500 && isValidJalali(a, b, c)) {
    return formatJalaliSlash(a, b, c)
  }
  const jyFront = a < 100 ? 1400 + a : a
  if (isValidJalali(jyFront, b, c)) {
    return formatJalaliSlash(jyFront, b, c)
  }
  if (c < 100 && isValidJalali(1400 + c, b, a)) {
    return formatJalaliSlash(1400 + c, b, a)
  }
  return null
}

export interface BulkColumnConfig {
  key: string
  header: string
  enabled: boolean
}

export interface BulkExcelConfig {
  templateDateFormat: ExcelDateFormat
  importDateFormat: ExcelImportDateFormat
  columns: BulkColumnConfig[]
}

export interface BulkFieldMeta {
  key: string
  label: string
  required: boolean
  kind: 'date_from' | 'date_to' | 'hour' | 'line' | 'contractor' | 'input' | 'note'
  input?: FactoryTabInputSchema
}

export function buildAvailableBulkFields(opts: {
  isDaily: boolean
  hourMode: string
  lineMode: string
  contractorMode: string
  inputs: FactoryTabInputSchema[]
}): BulkFieldMeta[] {
  const list: BulkFieldMeta[] = [
    { key: 'date_from', label: opts.isDaily ? 'تاریخ' : 'از تاریخ', required: true, kind: 'date_from' },
  ]
  if (!opts.isDaily) {
    list.push({ key: 'date_to', label: 'تا تاریخ', required: false, kind: 'date_to' })
  }
  if (opts.hourMode !== 'disabled') {
    list.push({ key: 'hour', label: 'ساعت', required: opts.hourMode === 'required', kind: 'hour' })
  }
  if (opts.lineMode !== 'disabled') {
    list.push({ key: 'line', label: 'خط تولید', required: opts.lineMode === 'required', kind: 'line' })
  }
  if (opts.contractorMode !== 'disabled') {
    list.push({
      key: 'contractor',
      label: 'پیمانکار',
      required: opts.contractorMode === 'required',
      kind: 'contractor',
    })
  }
  opts.inputs.forEach((inp) => {
    list.push({
      key: `in:${inp.key}`,
      label: inp.unit ? `${inp.name} (${inp.unit})` : inp.name,
      required: inp.required,
      kind: 'input',
      input: inp,
    })
  })
  list.push({ key: 'note', label: 'توضیحات', required: false, kind: 'note' })
  return list
}

export function buildDefaultExcelConfig(fields: BulkFieldMeta[]): BulkExcelConfig {
  return {
    templateDateFormat: 'jalali_slash',
    importDateFormat: 'auto',
    columns: fields.map((f) => ({
      key: f.key,
      header: f.input ? f.input.name : f.label,
      enabled: true,
    })),
  }
}

export function mergeExcelConfig(
  saved: Partial<BulkExcelConfig> | null | undefined,
  fields: BulkFieldMeta[],
): BulkExcelConfig {
  const def = buildDefaultExcelConfig(fields)
  if (!saved || !Array.isArray(saved.columns)) return def

  const validKeys = new Set(fields.map((f) => f.key))
  const byKey = new Map(def.columns.map((c) => [c.key, c]))
  const mergedCols: BulkColumnConfig[] = []
  const seen = new Set<string>()

  for (const col of saved.columns) {
    if (!col || !validKeys.has(col.key) || seen.has(col.key)) continue
    seen.add(col.key)
    const fallback = byKey.get(col.key)!
    mergedCols.push({
      key: col.key,
      header: String(col.header || '').trim() || fallback.header,
      enabled: typeof col.enabled === 'boolean' ? col.enabled : fallback.enabled,
    })
  }
  for (const col of def.columns) {
    if (!seen.has(col.key)) mergedCols.push(col)
  }

  const validDateFmts = new Set(EXCEL_DATE_FORMAT_OPTIONS.map((o) => o.value))
  const validImportFmts = new Set(IMPORT_DATE_FORMAT_OPTIONS.map((o) => o.value))

  return {
    templateDateFormat:
      saved.templateDateFormat && validDateFmts.has(saved.templateDateFormat)
        ? saved.templateDateFormat
        : def.templateDateFormat,
    importDateFormat:
      saved.importDateFormat && validImportFmts.has(saved.importDateFormat)
        ? saved.importDateFormat
        : def.importDateFormat,
    columns: mergedCols,
  }
}

export function loadSavedExcelConfig(tabId: number, fields: BulkFieldMeta[]): BulkExcelConfig {
  try {
    const raw = localStorage.getItem(`madan_bulk_excel_cfg_v1_${tabId}`)
    if (!raw) return buildDefaultExcelConfig(fields)
    return mergeExcelConfig(JSON.parse(raw), fields)
  } catch {
    return buildDefaultExcelConfig(fields)
  }
}

export function saveExcelConfig(tabId: number, cfg: BulkExcelConfig): void {
  try {
    localStorage.setItem(`madan_bulk_excel_cfg_v1_${tabId}`, JSON.stringify(cfg))
  } catch {
    // ignore storage quota errors
  }
}

export function clearSavedExcelConfig(tabId: number): void {
  try {
    localStorage.removeItem(`madan_bulk_excel_cfg_v1_${tabId}`)
  } catch {
    // ignore
  }
}

function normHeader(s: string): string {
  return normalizePersianDigits(stripInvisibleChars(String(s || '')))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function detectHasHeader(firstRow: (string | number)[], cfg: BulkExcelConfig, fields: BulkFieldMeta[]): boolean {
  const joined = firstRow.map((c) => normHeader(String(c))).join(' ')
  if (!joined.trim()) return false
  if (
    joined.includes('تاریخ') ||
    joined.includes('date') ||
    joined.includes('توضیحات') ||
    joined.includes('ملاحظات') ||
    joined.includes('خط') ||
    joined.includes('پیمانکار') ||
    joined.includes('ساعت')
  ) {
    return true
  }
  const customHeaders = cfg.columns.map((c) => normHeader(c.header)).filter(Boolean)
  const fieldNames = fields.map((f) => normHeader(f.input ? f.input.name : f.label)).filter(Boolean)
  const cells = firstRow.map((c) => normHeader(String(c)))
  return cells.some((cell) => cell && (customHeaders.includes(cell) || fieldNames.includes(cell)))
}

export function guessColumnMapping(
  headers: string[] | undefined,
  colCount: number,
  cfg: BulkExcelConfig,
  fields: BulkFieldMeta[],
): string[] {
  const enabledCols = cfg.columns.filter((c) => c.enabled)
  if (!headers || headers.length === 0) {
    return Array.from({ length: colCount }, (_, idx) => enabledCols[idx]?.key ?? '')
  }

  const usedTargets = new Set<string>()
  const fieldByKey = new Map(fields.map((f) => [f.key, f]))

  return headers.map((rawHeader) => {
    const h = normHeader(rawHeader)
    if (!h) return ''

    // ۱. تطبیق دقیق با سرستون سفارشی ذخیره‌شده
    const exactCfg = cfg.columns.find(
      (c) => !usedTargets.has(c.key) && normHeader(c.header) === h,
    )
    if (exactCfg) {
      usedTargets.add(exactCfg.key)
      return exactCfg.key
    }

    // ۲. تطبیق دقیق با نام یا کلید فیلدهای ورودی
    const exactInput = fields.find(
      (f) =>
        f.kind === 'input' &&
        !usedTargets.has(f.key) &&
        (normHeader(f.input!.name) === h || f.input!.key.toLowerCase() === h),
    )
    if (exactInput) {
      usedTargets.add(exactInput.key)
      return exactInput.key
    }

    // ۳. تطبیق فیلدهای پایه (تاریخ، ساعت، خط، پیمانکار، توضیحات)
    if ((h.includes('تا تاریخ') || h.includes('date_to') || h.includes('end')) && fieldByKey.has('date_to') && !usedTargets.has('date_to')) {
      usedTargets.add('date_to')
      return 'date_to'
    }
    if ((h.includes('تاریخ') || h.includes('date')) && fieldByKey.has('date_from') && !usedTargets.has('date_from')) {
      usedTargets.add('date_from')
      return 'date_from'
    }
    if ((h.includes('ساعت') || h.includes('hour') || h.includes('time')) && fieldByKey.has('hour') && !usedTargets.has('hour')) {
      usedTargets.add('hour')
      return 'hour'
    }
    if ((h.includes('خط') || h.includes('line')) && fieldByKey.has('line') && !usedTargets.has('line')) {
      usedTargets.add('line')
      return 'line'
    }
    if ((h.includes('پیمانکار') || h.includes('contractor')) && fieldByKey.has('contractor') && !usedTargets.has('contractor')) {
      usedTargets.add('contractor')
      return 'contractor'
    }
    if ((h.includes('توضیح') || h.includes('ملاحظ') || h.includes('یادداشت') || h === 'note') && fieldByKey.has('note') && !usedTargets.has('note')) {
      usedTargets.add('note')
      return 'note'
    }

    // ۴. تطبیق جزئی با نام فیلدهای ورودی (بدون تطبیق ستون‌های محاسباتی)
    const partialInput = fields.find((f) => {
      if (f.kind !== 'input' || usedTargets.has(f.key)) return false
      const fname = normHeader(f.input!.name)
      return fname.length >= 2 && (h.includes(fname) || fname.includes(h))
    })
    if (partialInput) {
      usedTargets.add(partialInput.key)
      return partialInput.key
    }

    return ''
  })
}
