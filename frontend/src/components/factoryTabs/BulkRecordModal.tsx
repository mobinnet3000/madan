import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import {
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  AlertCircle,
  Loader2,
  TableProperties,
  ClipboardPaste,
  Sparkles,
  RotateCcw,
  Layers,
  Wrench,
  Clock,
  Calendar,
  X,
  FileSpreadsheet,
  Download,
  Upload,
  Info,
  Check,
  SlidersHorizontal,
} from 'lucide-react'
import Modal from '../ui/Modal'
import { useToast } from '../ui/Toast'
import { useFactory } from '../../store/FactoryContext'
import { createFactoryTabRecordsBulk, getFactoryTabSchema } from '../../api/factoryTabs'
import type { FactoryTabBrief, FactoryTabSchema, FactoryTabRecordPayload } from '../../types'
import {
  formatDate,
  formatNumber,
  round2,
  todayJalali,
  jalaliSlashToIso,
  parseJalaliSlash,
  formatJalaliSlash,
  normalizePersianDigits,
  jalaliToGregorian,
  jalaliDaysInMonth,
  PERSIAN_MONTHS,
} from '../../utils'
import { computeRowOutputs } from '../../utils/formulaEvaluator'
import {
  buildAvailableBulkFields,
  buildDefaultExcelConfig,
  clearSavedExcelConfig,
  detectHasHeader,
  EXCEL_DATE_FORMAT_OPTIONS,
  formatJalaliSlashAs,
  guessColumnMapping,
  loadSavedExcelConfig,
  mergeExcelConfig,
  parseExcelDateWithFormat,
  saveExcelConfig,
  type BulkExcelConfig,
} from './bulkExcelUtils'
import {
  BulkImportMappingModal,
  BulkTemplateManagerModal,
  type PendingExcelImport,
} from './BulkExcelModals'

interface Props {
  open: boolean
  onClose: () => void
  tab: FactoryTabBrief
  schema: FactoryTabSchema | null
  onSuccess: () => void
}

interface BulkRow {
  id: string
  date_from: string // تاریخ شمسی با اسلش (مثال: 1403/08/30)
  date_to: string // تاریخ شمسی با اسلش (مثال: 1403/08/30)
  hour: string
  line: string
  contractor: string
  note: string
  inputs: Record<string, string | number>
  status: 'idle' | 'pending' | 'success' | 'error'
  error?: string
}

let nextId = 1
const genId = () => `row_${Date.now()}_${nextId++}`

export default function BulkRecordModal({ open, onClose, tab, schema: propSchema, onSuccess }: Props) {
  const { notify } = useToast()
  const { selectedFactory } = useFactory()
  const [loadedSchema, setLoadedSchema] = useState<FactoryTabSchema | null>(propSchema)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (propSchema) {
      setLoadedSchema(propSchema)
    } else if (open && tab?.id) {
      getFactoryTabSchema(tab.id).then(setLoadedSchema).catch(() => {})
    }
  }, [open, tab?.id, propSchema])

  const schema = loadedSchema || propSchema

  const isDaily = tab.record_type === 'daily'
  const lineMode = tab.line_mode || (tab.require_line ? 'required' : 'optional')
  const contractorMode = tab.contractor_mode || (tab.contractor_required ? 'required' : 'optional')
  const hourMode = tab.hour_mode || (isDaily ? 'optional' : 'disabled')

  const linesList = schema?.lines?.length ? schema.lines : (selectedFactory?.lines ?? [])
  const contractorsList = schema?.contractor?.options?.length ? schema.contractor.options : (selectedFactory?.contractors ?? [])
  const outputsList = (tab.outputs && tab.outputs.length > 0) ? tab.outputs : (schema?.outputs ?? [])

  const createEmptyRow = useCallback(
    (defaultDate = todayJalali(), defaultLine = '', defaultContractor = ''): BulkRow => {
      const inputsInit: Record<string, string | number> = {}
      ;(schema?.inputs ?? []).forEach((inp) => {
        inputsInit[inp.key] = ''
      })
      return {
        id: genId(),
        date_from: defaultDate,
        date_to: defaultDate,
        hour: '',
        line: defaultLine,
        contractor: defaultContractor,
        note: '',
        inputs: inputsInit,
        status: 'idle',
      }
    },
    [schema],
  )

  const [rows, setRows] = useState<BulkRow[]>(() => [
    createEmptyRow(),
    createEmptyRow(),
    createEmptyRow(),
  ])

  // همگام‌سازی کلیدهای ورودی در صورت بارگذاری اسکیما
  useEffect(() => {
    if (!schema?.inputs?.length) return
    setRows((prev) =>
      prev.map((r) => {
        let changed = false
        const nextInputs = { ...r.inputs }
        schema.inputs.forEach((inp) => {
          if (nextInputs[inp.key] === undefined) {
            nextInputs[inp.key] = ''
            changed = true
          }
        })
        return changed ? { ...r, inputs: nextInputs } : r
      }),
    )
  }, [schema])

  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState({ current: 0, total: 0 })
  const [tablePage, setTablePage] = useState(1)
  const [showOnlyErrors, setShowOnlyErrors] = useState(false)
  const TABLE_PAGE_SIZE = 100

  const errorRowsCount = useMemo(
    () => rows.filter((r) => r.status === 'error').length,
    [rows],
  )
  const filteredIndexedRows = useMemo(() => {
    const mapped = rows.map((row, rIdx) => ({ row, rIdx }))
    return showOnlyErrors ? mapped.filter((item) => item.row.status === 'error') : mapped
  }, [rows, showOnlyErrors])
  const totalTablePages = Math.max(1, Math.ceil(filteredIndexedRows.length / TABLE_PAGE_SIZE))
  const safeTablePage = Math.min(tablePage, totalTablePages)
  const visibleIndexedRows = useMemo(
    () =>
      filteredIndexedRows.slice(
        (safeTablePage - 1) * TABLE_PAGE_SIZE,
        safeTablePage * TABLE_PAGE_SIZE,
      ),
    [filteredIndexedRows, safeTablePage],
  )

  // وضعیت نوار تنظیمات سریع
  const [fillDate, setFillDate] = useState(() => todayJalali())
  const [fillLine, setFillLine] = useState('')
  const [fillContractor, setFillContractor] = useState('')
  const [fillHour, setFillHour] = useState('')

  // وضعیت مودال اکسل و تنظیمات قالب/نگاشت
  const [excelModalOpen, setExcelModalOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState<PendingExcelImport | null>(null)

  const availableFields = useMemo(
    () =>
      buildAvailableBulkFields({
        isDaily,
        hourMode,
        lineMode,
        contractorMode,
        inputs: schema?.inputs ?? [],
      }),
    [isDaily, hourMode, lineMode, contractorMode, schema?.inputs],
  )

  const [excelConfig, setExcelConfig] = useState<BulkExcelConfig>(() =>
    loadSavedExcelConfig(tab.id, availableFields),
  )

  useEffect(() => {
    setExcelConfig(loadSavedExcelConfig(tab.id, availableFields))
  }, [tab.id, availableFields])

  // وضعیت باز شدن تقویم برای یک ردیف خاص
  const [rowCalendarTarget, setRowCalendarTarget] = useState<{
    rowIdx: number
    field: 'date_from' | 'date_to'
    jy: number
    jm: number
    jd: number
  } | null>(null)

  // افزودن ردیف‌های جدید
  const addRows = (count: number) => {
    const last = rows[rows.length - 1]
    const defDate = last ? last.date_from : todayJalali()
    const defLine = last ? last.line : ''
    const defContractor = last ? last.contractor : ''
    const newRows: BulkRow[] = []
    for (let i = 0; i < count; i++) {
      newRows.push(createEmptyRow(defDate, defLine, defContractor))
    }
    setRows((prev) => [...prev, ...newRows])
  }

  // کپی / تکثیر ردیف
  const duplicateRow = (idx: number) => {
    const target = rows[idx]
    if (!target) return
    const duplicated: BulkRow = {
      ...target,
      id: genId(),
      inputs: { ...target.inputs },
      status: 'idle',
      error: undefined,
    }
    setRows((prev) => {
      const copy = [...prev]
      copy.splice(idx + 1, 0, duplicated)
      return copy
    })
  }

  // حذف ردیف
  const removeRow = (idx: number) => {
    if (rows.length <= 1) {
      setRows([createEmptyRow()])
      return
    }
    setRows((prev) => prev.filter((_, i) => i !== idx))
  }

  // به‌روزرسانی فیلد ردیف
  const updateRow = (idx: number, patch: Partial<BulkRow>) => {
    setRows((prev) => {
      const copy = [...prev]
      copy[idx] = { ...copy[idx], ...patch }
      return copy
    })
  }

  // به‌روزرسانی ورودی خاص در یک ردیف
  const updateRowInput = (idx: number, key: string, val: string | number) => {
    setRows((prev) => {
      const copy = [...prev]
      copy[idx] = {
        ...copy[idx],
        inputs: { ...copy[idx].inputs, [key]: val },
      }
      return copy
    })
  }

  // اعمال تاریخ به همه ردیف‌ها
  const applyDateToAll = () => {
    if (!fillDate.trim()) {
      notify('لطفاً ابتدا تاریخ شمسی را وارد کنید', 'error')
      return
    }
    const parsed = parseExcelDateWithFormat(fillDate, excelConfig.importDateFormat)
    if (!parsed) {
      notify('فرمت تاریخ نامعتبر است. نمونه معتبر: 1405/01/03 یا 1405-01-03', 'error')
      return
    }
    setFillDate(parsed)
    setRows((prev) => prev.map((r) => ({ ...r, date_from: parsed, date_to: parsed })))
    notify(`تاریخ «${parsed}» برای تمام ردیف‌ها اعمال شد`)
  }

  // اعمال خط تولید به همه ردیف‌ها
  const applyLineToAll = () => {
    if (!fillLine) return
    setRows((prev) => prev.map((r) => ({ ...r, line: fillLine })))
    notify('خط تولید برای تمام ردیف‌ها اعمال شد')
  }

  // اعمال پیمانکار به همه ردیف‌ها
  const applyContractorToAll = () => {
    if (!fillContractor) return
    setRows((prev) => prev.map((r) => ({ ...r, contractor: fillContractor })))
    notify('پیمانکار برای تمام ردیف‌ها اعمال شد')
  }

  // اعمال ساعت به همه ردیف‌ها
  const applyHourToAll = () => {
    if (!fillHour) return
    setRows((prev) => prev.map((r) => ({ ...r, hour: fillHour })))
    notify('ساعت برای تمام ردیف‌ها اعمال شد')
  }

  // ۱. دانلود قالب اکسل پیش‌فرض بر اساس چینش و فرمت تاریخ تنظیم‌شده
  const handleDownloadTemplate = async (cfgOverride?: BulkExcelConfig) => {
    const activeCfg = cfgOverride ?? excelConfig
    const enabledCols = activeCfg.columns.filter((c) => c.enabled)
    if (enabledCols.length === 0) {
      notify('حداقل یک ستون باید در تنظیمات قالب فعال باشد', 'error')
      return
    }
    try {
      const XLSX = await import('xlsx')
      const headers = enabledCols.map((c) => c.header)
      const fmt = activeCfg.templateDateFormat
      const sampleDates = [todayJalali(), '1405/01/03', '1405/01/08']
      const sampleHours = ['08:00', '14:30', '20:00']
      const sampleNotes = ['نمونه ردیف ۱', 'نمونه ردیف ۲', 'نمونه ردیف ۳']
      const inputDefs = schema?.inputs ?? []

      const buildSampleCell = (key: string, rowIdx: number): string | number => {
        if (key === 'date_from' || key === 'date_to') {
          return formatJalaliSlashAs(sampleDates[rowIdx], fmt)
        }
        if (key === 'hour') return sampleHours[rowIdx]
        if (key === 'line') return linesList[rowIdx % Math.max(1, linesList.length)]?.name || 'خط ۱'
        if (key === 'contractor') return contractorsList[0]?.name || 'پیمانکار ۱'
        if (key === 'note') return sampleNotes[rowIdx]
        if (key.startsWith('in:')) {
          const inpKey = key.slice(3)
          const inpIdx = inputDefs.findIndex((i) => i.key === inpKey)
          const inp = inputDefs[inpIdx]
          if (!inp) return ''
          if (inp.type === 'number') return 100 + rowIdx * 50 + Math.max(0, inpIdx) * 15
          return inp.options?.[0] || 'نمونه'
        }
        return ''
      }

      const sampleRows: (string | number)[][] = [
        headers,
        ...[0, 1, 2].map((rIdx) => enabledCols.map((c) => buildSampleCell(c.key, rIdx))),
      ]

      const ws = XLSX.utils.aoa_to_sheet(sampleRows)
      ws['!cols'] = headers.map(() => ({ wch: 24 }))

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'ورود داده‌ها')
      XLSX.writeFile(wb, `قالب_ورود_گروهی_${tab.name}.xlsx`)
      notify('قالب اکسل پیش‌فرض با موفقیت دانلود شد')
    } catch (e: any) {
      notify(`خطا در ایجاد قالب اکسل: ${e.message}`, 'error')
    }
  }

  // ۲. اعمال سطرهای اکسل بر اساس نگاشت ستون‌ها (ستون‌های اضافی با نگاشت خالی نادیده گرفته می‌شوند)
  const applyMappedExcelRows = (
    dataRows: (string | number)[][],
    mapping: string[],
    dateFormat: BulkExcelConfig['importDateFormat'],
    date1904 = false,
  ) => {
    if (!dataRows || dataRows.length === 0) {
      notify('سطر داده‌ای برای پردازش یافت نشد', 'error')
      return
    }

    const inputByKey = new Map((schema?.inputs ?? []).map((i) => [i.key, i]))
    const hasDateFromCol = mapping.includes('date_from')
    const parsedRows: BulkRow[] = []
    let badDateRows = 0

    dataRows.forEach((rowCells) => {
      if (rowCells.every((c) => String(c ?? '').trim() === '')) return

      const r = createEmptyRow(hasDateFromCol ? '' : todayJalali())
      let hasDateTo = false
      let rowDateErr: string | undefined

      mapping.forEach((targetKey, colIdx) => {
        if (!targetKey) return // ستون اضافی/محاسباتی نادیده گرفته می‌شود
        const cellVal = rowCells[colIdx]
        const isEmptyCell = cellVal === undefined || cellVal === null || String(cellVal).trim() === ''

        if (targetKey === 'date_from') {
          if (isEmptyCell) {
            rowDateErr = 'تاریخ در اکسل خالی است'
            return
          }
          const parsed = parseExcelDateWithFormat(cellVal, dateFormat, { date1904 })
          if (parsed) {
            r.date_from = parsed
            if (!hasDateTo) r.date_to = parsed
          } else {
            r.date_from = String(cellVal).trim()
            rowDateErr = `تاریخ «${r.date_from}» قابل خواندن نیست`
          }
          return
        }

        if (isEmptyCell) return

        if (targetKey === 'date_to') {
          const parsed = parseExcelDateWithFormat(cellVal, dateFormat, { date1904 })
          if (parsed) {
            r.date_to = parsed
            hasDateTo = true
          }
        } else if (targetKey === 'hour') {
          const rawH = normalizePersianDigits(String(cellVal)).trim()
          if (/^\d{1,2}:\d{2}/.test(rawH)) {
            const [hh, mm] = rawH.split(':')
            r.hour = `${hh.padStart(2, '0')}:${mm.slice(0, 2).padStart(2, '0')}`
          } else if (/^\d{1,2}$/.test(rawH)) {
            const numH = Number(rawH)
            if (numH >= 0 && numH <= 23) {
              r.hour = `${numH < 10 ? '0' : ''}${numH}:00`
            }
          }
        } else if (targetKey === 'line') {
          const cellLine = String(cellVal).trim()
          const matchedLine = linesList.find(
            (l) => l.name.trim() === cellLine || String(l.id) === cellLine || cellLine.includes(l.name),
          )
          if (matchedLine) r.line = String(matchedLine.id)
        } else if (targetKey === 'contractor') {
          const cellContractor = String(cellVal).trim()
          const matchedContractor = contractorsList.find(
            (c) =>
              c.name.trim() === cellContractor ||
              String(c.id) === cellContractor ||
              cellContractor.includes(c.name),
          )
          if (matchedContractor) r.contractor = String(matchedContractor.id)
        } else if (targetKey === 'note') {
          r.note = String(cellVal).trim()
        } else if (targetKey.startsWith('in:')) {
          const inpKey = targetKey.slice(3)
          const inp = inputByKey.get(inpKey)
          if (!inp) return
          const rawStr = normalizePersianDigits(String(cellVal)).trim()
          if (inp.type === 'number') {
            const cleanedNum = rawStr.replace(/[,،\s]/g, '')
            r.inputs[inp.key] = cleanedNum !== '' && !isNaN(Number(cleanedNum)) ? Number(cleanedNum) : rawStr
          } else {
            r.inputs[inp.key] = rawStr
          }
        }
      })

      if (rowDateErr) {
        r.status = 'error'
        r.error = rowDateErr
        badDateRows += 1
      }
      parsedRows.push(r)
    })

    if (parsedRows.length > 0) {
      setRows(parsedRows)
      setTablePage(1)
      setShowOnlyErrors(false)
      setPendingImport(null)
      setExcelModalOpen(false)
      setPasteText('')
      if (badDateRows > 0) {
        notify(`${parsedRows.length} ردیف وارد شد، اما تاریخ ${badDateRows} ردیف نامعتبر یا خالی بود (با رنگ قرمز مشخص شده است)`, 'error')
      } else {
        notify(`${parsedRows.length} ردیف با موفقیت وارد جدول شد`)
      }
    } else {
      notify('هیچ ردیف معتبری شناسایی نشد', 'error')
    }
  }

  const prepareSheetForImport = (rawRows: (string | number)[][]) => {
    let nonEmpty = rawRows.filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
    if (
      nonEmpty.length >= 2 &&
      !detectHasHeader(nonEmpty[0], excelConfig, availableFields) &&
      detectHasHeader(nonEmpty[1], excelConfig, availableFields)
    ) {
      nonEmpty = nonEmpty.slice(1)
    }
    const maxCols = nonEmpty.reduce((m, r) => Math.max(m, r.length), 0)
    const hasHeader = nonEmpty.length > 0 ? detectHasHeader(nonEmpty[0], excelConfig, availableFields) : false
    const headers = hasHeader ? nonEmpty[0].map((h) => String(h ?? '').trim()) : undefined
    const mapping = guessColumnMapping(headers, maxCols, excelConfig, availableFields)
    return { nonEmpty, hasHeader, mapping }
  }

  const openImportMapper = (
    sourceLabel: string,
    rawRows: (string | number)[][],
    date1904 = false,
    sheetMeta?: { sheetNames: string[]; selectedSheet: string; sheetsData: Record<string, (string | number)[][]> },
  ) => {
    const { nonEmpty, hasHeader, mapping } = prepareSheetForImport(rawRows)
    if (nonEmpty.length === 0) {
      notify('سطر داده‌ای در فایل/متن یافت نشد', 'error')
      return
    }

    setPendingImport({
      sourceLabel,
      hasHeader,
      rawRows: nonEmpty,
      mapping,
      dateFormat: excelConfig.importDateFormat,
      saveAsDefault: false,
      date1904,
      ...(sheetMeta || {}),
    })
  }

  // ۳. بارگذاری فایل اکسل (.xlsx / .xls / .csv)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      const XLSX = await import('xlsx')
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      if (!wb.SheetNames.length) {
        notify('شیت قابل خواندنی در فایل اکسل یافت نشد', 'error')
        return
      }
      const date1904 = Boolean(
        (wb.Workbook?.WBProps as { date1904?: boolean } | undefined)?.date1904,
      )

      const sheetsData: Record<string, (string | number)[][]> = {}
      const nonEmptySheetNames: string[] = []
      for (const sName of wb.SheetNames) {
        const sheet = wb.Sheets[sName]
        if (!sheet) continue
        const rawJson: (string | number)[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
        const nonEmpty = rawJson.filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
        if (nonEmpty.length > 0) {
          sheetsData[sName] = nonEmpty
          nonEmptySheetNames.push(sName)
        }
      }

      if (nonEmptySheetNames.length === 0) {
        notify('فایل اکسل خالی است', 'error')
        return
      }

      const initialSheet = nonEmptySheetNames[0]
      openImportMapper(
        `فایل «${file.name}»`,
        sheetsData[initialSheet],
        date1904,
        {
          sheetNames: nonEmptySheetNames,
          selectedSheet: initialSheet,
          sheetsData,
        },
      )
    } catch (err: any) {
      notify(`خطا در خواندن فایل اکسل: ${err.message}`, 'error')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // ۴. پردازش متن کپی‌شده از اکسل (Paste Text)
  const handlePasteSubmit = () => {
    if (!pasteText.trim()) return
    const lines = pasteText
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)

    if (lines.length === 0) return

    const rowsArray = lines.map((line) => (line.includes('\t') ? line.split('\t') : line.split(',')))
    setExcelModalOpen(false)
    openImportMapper('متن چسبانده‌شده از اکسل', rowsArray)
  }

  // بررسی شرط خط تولید برای فیلد
  const isInputConditionDisabled = (inp: { conditions?: { lines?: number[] } }, rowLine: string) => {
    const condLines = inp.conditions?.lines
    if (!condLines || condLines.length === 0) return false
    const lineId = Number(rowLine)
    if (!lineId || !condLines.includes(lineId)) return true
    return false
  }

  // اعتبارسنجی یک ردیف قبل از ارسال
  const validateRow = (row: BulkRow, index: number): string | null => {
    if (!row.date_from || !row.date_from.trim()) {
      return `ردیف ${index + 1}: وارد کردن تاریخ شمسی الزامی است.`
    }
    const isoFrom = jalaliSlashToIso(row.date_from)
    if (!isoFrom) {
      return `ردیف ${index + 1}: تاریخ شمسی وارد شده «${row.date_from}» نامعتبر است. فرمت معتبر: سال/ماه/روز (مثال: 1403/08/30)`
    }

    if (!isDaily && row.date_to) {
      const isoTo = jalaliSlashToIso(row.date_to)
      if (!isoTo) {
        return `ردیف ${index + 1}: فیلد «تا تاریخ» نامعتبر است (مثال معتبر: 1403/08/30)`
      }
    }

    if (lineMode === 'required' && !row.line) {
      return `ردیف ${index + 1}: انتخاب خط تولید الزامی است.`
    }
    if (contractorMode === 'required' && !row.contractor) {
      return `ردیف ${index + 1}: انتخاب پیمانکار الزامی است.`
    }
    if (hourMode === 'required' && !row.hour) {
      return `ردیف ${index + 1}: وارد کردن ساعت ثبت الزامی است.`
    }

    for (const inp of schema?.inputs ?? []) {
      const isCondDisabled = isInputConditionDisabled(inp, row.line)
      if (inp.required && !isCondDisabled) {
        const v = row.inputs[inp.key]
        if (v === '' || v === null || v === undefined) {
          return `ردیف ${index + 1}: ورودی «${inp.name}» الزامی است.`
        }
      }
    }
    return null
  }

  // ثبت دسته‌ای ردیف‌ها در بک‌اند (یک یا چند درخواست گروهی سریع)
  const handleSubmitAll = async () => {
    const pendingEntries: { rowIdx: number; payload: Omit<FactoryTabRecordPayload, 'tab'> }[] = []

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (row.status === 'success') continue
      const err = validateRow(row, i)
      if (err) {
        notify(err, 'error')
        updateRow(i, { status: 'error', error: err })
        return
      }

      const cleanedInputs: Record<string, any> = {}
      for (const inp of schema?.inputs ?? []) {
        const isCondDisabled = isInputConditionDisabled(inp, row.line)
        if (isCondDisabled) {
          cleanedInputs[inp.key] = 0
        } else {
          const raw = row.inputs[inp.key]
          if (raw === '' || raw === null || raw === undefined) {
            if (inp.required) cleanedInputs[inp.key] = inp.type === 'number' ? 0 : ''
          } else if (inp.type === 'number') {
            cleanedInputs[inp.key] = Number(raw) || 0
          } else {
            cleanedInputs[inp.key] = raw
          }
        }
      }

      const isoFrom = jalaliSlashToIso(row.date_from)!
      const isoTo = isDaily ? isoFrom : (jalaliSlashToIso(row.date_to) || isoFrom)

      const payload: Omit<FactoryTabRecordPayload, 'tab'> = {
        line_id: lineMode !== 'disabled' && row.line ? Number(row.line) : null,
        contractor_id: contractorMode !== 'disabled' && row.contractor ? Number(row.contractor) : null,
        date_from: isoFrom,
        date_to: isoTo,
        inputs: cleanedInputs,
      }
      if (hourMode !== 'disabled' && row.hour) {
        payload.hour = row.hour
      }
      if (row.note && row.note.trim()) {
        payload.note = row.note.trim()
      }
      pendingEntries.push({ rowIdx: i, payload })
    }

    if (pendingEntries.length === 0) {
      onClose()
      return
    }

    setSubmitting(true)
    setProgress({ current: 0, total: pendingEntries.length })

    let successCount = 0
    let failCount = 0
    const CHUNK_SIZE = 500

    for (let start = 0; start < pendingEntries.length; start += CHUNK_SIZE) {
      const chunk = pendingEntries.slice(start, start + CHUNK_SIZE)
      setRows((prev) =>
        prev.map((r, idx) =>
          chunk.some((c) => c.rowIdx === idx) ? { ...r, status: 'pending', error: undefined } : r,
        ),
      )

      try {
        const res = await createFactoryTabRecordsBulk(
          tab.id,
          chunk.map((c) => c.payload),
        )
        const byLocalIdx = new Map(res.results.map((item) => [item.index, item]))
        setRows((prev) =>
          prev.map((r, idx) => {
            const localPos = chunk.findIndex((c) => c.rowIdx === idx)
            if (localPos < 0) return r
            const outcome = byLocalIdx.get(localPos)
            if (outcome?.ok) {
              return { ...r, status: 'success', error: undefined }
            }
            return { ...r, status: 'error', error: outcome?.error || 'خطا در ثبت' }
          }),
        )
        successCount += res.created_count
        failCount += res.failed_count
      } catch (e: any) {
        failCount += chunk.length
        const errMsg = e instanceof Error ? e.message : 'خطا در ثبت گروهی'
        setRows((prev) =>
          prev.map((r, idx) =>
            chunk.some((c) => c.rowIdx === idx) ? { ...r, status: 'error', error: errMsg } : r,
          ),
        )
      }

      setProgress({
        current: Math.min(start + chunk.length, pendingEntries.length),
        total: pendingEntries.length,
      })
    }

    setSubmitting(false)

    if (failCount === 0) {
      notify(`تمام ${successCount} رکورد با موفقیت در دیتابیس ثبت شدند`)
      onSuccess()
      onClose()
    } else {
      notify(
        `${successCount} رکورد با موفقیت ثبت شد، ولی ${failCount} رکورد با خطا مواجه شد. ردیف‌های خطا را بررسی کنید.`,
        'error',
      )
      if (successCount > 0) onSuccess()
    }
  }

  // انتخاب تاریخ از تقویم شناور ردیف
  const pickCalendarDate = (jy: number, jm: number, jd: number) => {
    if (!rowCalendarTarget) return
    const formatted = formatJalaliSlash(jy, jm, jd)
    const { rowIdx, field } = rowCalendarTarget
    if (field === 'date_from') {
      updateRow(rowIdx, {
        date_from: formatted,
        date_to: isDaily ? formatted : rows[rowIdx]?.date_to,
      })
    } else {
      updateRow(rowIdx, { date_to: formatted })
    }
    setRowCalendarTarget(null)
  }

  const openRowCalendar = (rowIdx: number, field: 'date_from' | 'date_to') => {
    const curVal = rows[rowIdx]?.[field] || todayJalali()
    const p = parseJalaliSlash(curVal) || [1403, 8, 30]
    setRowCalendarTarget({
      rowIdx,
      field,
      jy: p[0],
      jm: p[1],
      jd: p[2],
    })
  }

  return (
    <>
      <Modal
        open={open}
        onClose={submitting ? () => {} : onClose}
        title="ورود گروهی رکوردها (مدیریت ارشد)"
        subtitle={`ثبت چندگانه رکورد با تاریخ شمسی اسلش‌دار (/) برای تب «${tab.name}»`}
        size="full"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                <TableProperties className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                {formatNumber(rows.length)} ردیف آماده ثبت
              </span>
              {submitting && (
                <span className="flex items-center gap-2 font-bold text-brand-600 dark:text-brand-400 animate-pulse">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  در حال ثبت رکورد {progress.current} از {progress.total}...
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button className="btn-ghost !h-10 !px-4 text-sm" onClick={onClose} disabled={submitting}>
                انصراف
              </button>
              <button
                className="btn-primary !h-10 !px-5 text-sm font-bold shadow-md hover:shadow-lg disabled:opacity-50"
                onClick={handleSubmitAll}
                disabled={submitting || rows.length === 0}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>در حال ذخیره در دیتابیس...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>ثبت نهایی {formatNumber(rows.length)} رکورد</span>
                  </>
                )}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* نوار ابزار تنظیمات سریع همگانی و ابزارهای اکسل */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60 lg:grid-cols-12 lg:items-center">
            {/* بخش تنظیم سریع فیلدهای مشترک */}
            <div className="flex flex-wrap items-center gap-2.5 lg:col-span-7">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">تنظیم همگانی:</span>

              {/* تاریخ شمسی مشترک */}
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-700 dark:bg-slate-800">
                <span className="px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">تاریخ:</span>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="1403/08/30"
                  className="input !h-8 !w-28 !px-2 !py-0 text-center font-mono text-xs font-bold text-slate-800 dark:text-slate-100"
                  value={fillDate}
                  onChange={(e) => setFillDate(normalizePersianDigits(e.target.value))}
                />
                <button
                  type="button"
                  onClick={() => setFillDate(todayJalali())}
                  className="btn-ghost !h-8 !px-2 text-[11px] font-bold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  title="تنظیم به تاریخ امروز"
                >
                  امروز
                </button>
                <button
                  type="button"
                  onClick={applyDateToAll}
                  className="btn-primary !h-8 !px-2.5 text-xs font-bold"
                  title="اعمال این تاریخ به تمام ردیف‌ها"
                >
                  اعمال به همه
                </button>
              </div>

              {/* خط تولید مشترک */}
              {lineMode !== 'disabled' && (
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-700 dark:bg-slate-800">
                  <span className="px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">خط:</span>
                  <select
                    className="input !h-8 !w-28 !px-1.5 !py-0 text-xs font-medium"
                    value={fillLine}
                    onChange={(e) => setFillLine(e.target.value)}
                  >
                    <option value="">انتخاب خط...</option>
                    {linesList.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={applyLineToAll}
                    disabled={!fillLine}
                    className="btn-ghost !h-8 !px-2 text-xs font-bold text-brand-600 hover:bg-brand-50 disabled:opacity-40 dark:text-brand-400"
                  >
                    اعمال
                  </button>
                </div>
              )}

              {/* پیمانکار مشترک */}
              {contractorMode !== 'disabled' && (
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-700 dark:bg-slate-800">
                  <span className="px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">پیمانکار:</span>
                  <select
                    className="input !h-8 !w-28 !px-1.5 !py-0 text-xs font-medium"
                    value={fillContractor}
                    onChange={(e) => setFillContractor(e.target.value)}
                  >
                    <option value="">انتخاب...</option>
                    {contractorsList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={applyContractorToAll}
                    disabled={!fillContractor}
                    className="btn-ghost !h-8 !px-2 text-xs font-bold text-brand-600 hover:bg-brand-50 disabled:opacity-40 dark:text-brand-400"
                  >
                    اعمال
                  </button>
                </div>
              )}

              {/* ساعت مشترک */}
              {hourMode !== 'disabled' && (
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-700 dark:bg-slate-800">
                  <span className="px-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">ساعت:</span>
                  <input
                    type="time"
                    className="input !h-8 !w-20 !px-1 !py-0 text-center font-mono text-xs font-bold"
                    value={fillHour}
                    onChange={(e) => setFillHour(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={applyHourToAll}
                    disabled={!fillHour}
                    className="btn-ghost !h-8 !px-2 text-xs font-bold text-brand-600 hover:bg-brand-50 disabled:opacity-40 dark:text-brand-400"
                  >
                    اعمال
                  </button>
                </div>
              )}
            </div>

            {/* بخش امکانات اکسل و کنترل ردیف‌ها */}
            <div className="flex flex-wrap items-center justify-end gap-1.5 lg:col-span-5">
              {/* کلید دانلود قالب اکسل پیش‌فرض */}
              <button
                type="button"
                onClick={() => handleDownloadTemplate()}
                className="btn-ghost !h-8.5 !px-2.5 text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                title="دانلود قالب اکسل نمونه با چینش و فرمت تاریخ تنظیم‌شده"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>قالب اکسل پیش‌فرض</span>
              </button>

              {/* کلید مدیریت قالب اکسل و فرمت تاریخ */}
              <button
                type="button"
                onClick={() => setTemplateModalOpen(true)}
                className="btn-ghost !h-8.5 !px-2.5 text-xs font-bold border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
                title="مدیریت چینش ستون‌ها، عنوان سرستون‌ها و فرمت تاریخ اکسل"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>مدیریت قالب و تاریخ</span>
              </button>

              {/* ورودی مخفی فایل اکسل */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                className="hidden"
                onChange={handleFileUpload}
              />

              {/* کلید آپلود مستقیم فایل اکسل */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-ghost !h-8.5 !px-2.5 text-xs font-bold border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-300 dark:hover:bg-sky-900/50"
                title="بارگذاری مستقیم فایل اکسل (.xlsx / .xls)"
              >
                <Upload className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>بارگذاری فایل اکسل</span>
              </button>

              {/* کلید باز کردن مودال پیست از اکسل */}
              <button
                type="button"
                onClick={() => setExcelModalOpen(true)}
                className="btn-secondary !h-8.5 !px-2.5 text-xs font-bold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-slate-800"
                title="چسباندن متن کپی‌شده از سلول‌های اکسل"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                <span>پیست از اکسل</span>
              </button>

              <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" />

              <button
                type="button"
                onClick={() => addRows(1)}
                className="btn-ghost !h-8.5 !px-2 text-xs font-bold border border-slate-200 bg-white hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                title="افزودن ۱ ردیف جدید"
              >
                <Plus className="h-3.5 w-3.5" /> ۱+
              </button>
              <button
                type="button"
                onClick={() => addRows(5)}
                className="btn-ghost !h-8.5 !px-2 text-xs font-bold border border-slate-200 bg-white hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                title="افزودن ۵ ردیف جدید"
              >
                <Plus className="h-3.5 w-3.5" /> ۵+
              </button>
              <button
                type="button"
                onClick={() => setRows([createEmptyRow()])}
                className="btn-ghost !h-8.5 !px-2 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                title="پاک‌سازی همه ردیف‌ها و شروع مجدد"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* راهنمای تاریخ و قالب اکسل */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/60">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>ورود گروهی با اکسل:</strong> از بخش «مدیریت قالب و تاریخ» می‌توانید ترتیب ستون‌ها و فرمت تاریخ را تنظیم کنید. ستون‌های اضافی فایل اکسل در زمان ثبت نادیده گرفته می‌شوند.
              </span>
            </div>
            <span className="rounded-lg bg-white/80 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-slate-900/60 dark:text-amber-200">
              فرمت قالب: {EXCEL_DATE_FORMAT_OPTIONS.find((o) => o.value === excelConfig.templateDateFormat)?.example}
            </span>
          </div>

          {/* جدول اصلی ورود داده‌ها */}
          <div className="max-h-[64vh] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-right text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100/95 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-850/95">
                <tr>
                  {/* شماره ردیف و وضعیت */}
                  <th className="w-12 px-2 py-3 text-center font-extrabold text-slate-600 dark:text-slate-300">#</th>

                  {/* ستون تاریخ شمسی */}
                  <th className="min-w-[155px] px-3 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                      <span>تاریخ شمسی (با /) *</span>
                    </div>
                  </th>

                  {/* تا تاریخ */}
                  {!isDaily && (
                    <th className="min-w-[155px] px-3 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                      <span>تا تاریخ شمسی</span>
                    </th>
                  )}

                  {/* ساعت */}
                  {hourMode !== 'disabled' && (
                    <th className="min-w-[100px] px-2.5 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                      <div className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-500" />
                        <span>ساعت {hourMode === 'required' ? '*' : ''}</span>
                      </div>
                    </th>
                  )}

                  {/* خط تولید */}
                  {lineMode !== 'disabled' && (
                    <th className="min-w-[160px] px-3 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                      <div className="flex items-center gap-1">
                        <Layers className="h-3.5 w-3.5 text-slate-500" />
                        <span>خط تولید {lineMode === 'required' ? '*' : ''}</span>
                      </div>
                    </th>
                  )}

                  {/* پیمانکار */}
                  {contractorMode !== 'disabled' && (
                    <th className="min-w-[160px] px-3 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                      <div className="flex items-center gap-1">
                        <Wrench className="h-3.5 w-3.5 text-slate-500" />
                        <span>پیمانکار {contractorMode === 'required' ? '*' : ''}</span>
                      </div>
                    </th>
                  )}

                  {/* ستون‌های ورودی‌های تعریف‌شده (آبی) */}
                  {(schema?.inputs ?? []).map((inp) => (
                    <th
                      key={inp.key}
                      className="min-w-[140px] px-3 py-3 font-extrabold text-sky-900 bg-sky-50/70 border-x border-sky-100 dark:bg-sky-950/30 dark:text-sky-200 dark:border-sky-900/40"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate" title={inp.name}>{inp.name}</span>
                        {inp.required && <span className="text-rose-500 font-bold">*</span>}
                        {inp.unit && (
                          <span className="rounded bg-sky-100 px-1 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                            {inp.unit}
                          </span>
                        )}
                      </div>
                    </th>
                  ))}

                  {/* توضیحات */}
                  <th className="min-w-[150px] px-3 py-3 font-extrabold text-slate-700 dark:text-slate-200">
                    <span>توضیحات</span>
                  </th>

                  {/* ستون‌های خروجی‌های محاسبه‌شده زنده (سبز زمردی) */}
                  {outputsList.map((out) => (
                    <th
                      key={out.key}
                      className="min-w-[130px] px-3 py-3 font-extrabold text-emerald-900 bg-emerald-50/80 border-x border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900/40"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 truncate">
                          <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate" title={out.name}>{out.name}</span>
                        </div>
                        {out.unit && (
                          <span className="rounded bg-emerald-100 px-1 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                            {out.unit}
                          </span>
                        )}
                      </div>
                    </th>
                  ))}

                  {/* عملیات */}
                  <th className="w-20 px-2 py-3 text-center font-extrabold text-slate-600 dark:text-slate-300">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-medium">
                {visibleIndexedRows.map(({ row, rIdx }) => {
                  const rowLineId = row.line ? Number(row.line) : null
                  const computedOutputs = computeRowOutputs(outputsList, row.inputs, rowLineId)
                  const isDateValid = Boolean(jalaliSlashToIso(row.date_from))

                  return (
                    <tr
                      key={row.id}
                      className={`transition ${
                        row.status === 'success'
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/30'
                          : row.status === 'error'
                          ? 'bg-rose-50/60 dark:bg-rose-950/30'
                          : rIdx % 2 === 1
                          ? 'bg-slate-50/40 dark:bg-slate-850/40'
                          : 'bg-white dark:bg-slate-900'
                      } hover:bg-brand-50/40 dark:hover:bg-slate-800/50`}
                    >
                      {/* ستون شماره و وضعیت */}
                      <td className="px-2 py-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {row.status === 'pending' ? (
                            <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
                          ) : row.status === 'success' ? (
                            <span title="با موفقیت در دیتابیس ثبت شد">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            </span>
                          ) : row.status === 'error' ? (
                            <span title={row.error || 'خطا در ثبت رکورد'}>
                              <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                            </span>
                          ) : (
                            <span className="font-mono text-xs font-bold text-slate-400 dark:text-slate-500">
                              {rIdx + 1}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* تاریخ شمسی با اسلش */}
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            dir="ltr"
                            placeholder="1403/08/30"
                            className={`w-full h-9 rounded-lg border px-2 text-center font-mono text-xs font-bold transition focus:ring-2 ${
                              !isDateValid
                                ? 'border-rose-300 bg-rose-50/40 text-rose-800 focus:border-rose-500 focus:ring-rose-200 dark:border-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
                                : 'border-slate-300 bg-white text-slate-800 focus:border-brand-500 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                            }`}
                            value={row.date_from}
                            onChange={(e) => {
                              const val = normalizePersianDigits(e.target.value)
                              updateRow(rIdx, {
                                date_from: val,
                                date_to: isDaily ? val : row.date_to,
                              })
                            }}
                            onBlur={() => {
                              const formatted = parseExcelDateWithFormat(row.date_from, excelConfig.importDateFormat)
                              if (formatted) {
                                updateRow(rIdx, {
                                  date_from: formatted,
                                  date_to: isDaily ? formatted : row.date_to,
                                })
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => openRowCalendar(rIdx, 'date_from')}
                            className="btn-ghost !h-9 !w-8 !min-w-[32px] !p-0 text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"
                            title="انتخاب روز از تقویم"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>

                      {/* تا تاریخ شمسی (برای تب‌های بازه‌ای) */}
                      {!isDaily && (
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              dir="ltr"
                              placeholder="1403/08/30"
                              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center font-mono text-xs font-bold text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              value={row.date_to}
                              onChange={(e) => {
                                const val = normalizePersianDigits(e.target.value)
                                updateRow(rIdx, { date_to: val })
                              }}
                              onBlur={() => {
                                const formatted = parseExcelDateWithFormat(row.date_to, excelConfig.importDateFormat)
                                if (formatted) {
                                  updateRow(rIdx, { date_to: formatted })
                                }
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => openRowCalendar(rIdx, 'date_to')}
                              className="btn-ghost !h-9 !w-8 !min-w-[32px] !p-0 text-slate-400 hover:text-brand-600 dark:hover:text-brand-400"
                              title="انتخاب روز از تقویم"
                            >
                              <Calendar className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}

                      {/* ساعت */}
                      {hourMode !== 'disabled' && (
                        <td className="px-2 py-2">
                          <input
                            type="time"
                            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-1.5 text-center font-mono text-xs font-bold text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            value={row.hour}
                            onChange={(e) => updateRow(rIdx, { hour: e.target.value })}
                          />
                        </td>
                      )}

                      {/* خط تولید */}
                      {lineMode !== 'disabled' && (
                        <td className="px-2 py-2">
                          <select
                            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            value={row.line}
                            onChange={(e) => updateRow(rIdx, { line: e.target.value })}
                          >
                            <option value="">{lineMode === 'required' ? 'انتخاب خط...' : 'بدون خط'}</option>
                            {linesList.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}

                      {/* پیمانکار */}
                      {contractorMode !== 'disabled' && (
                        <td className="px-2 py-2">
                          <select
                            className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            value={row.contractor}
                            onChange={(e) => updateRow(rIdx, { contractor: e.target.value })}
                          >
                            <option value="">{contractorMode === 'required' ? 'انتخاب پیمانکار...' : 'بدون پیمانکار'}</option>
                            {contractorsList.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}

                      {/* ورودی‌های داینامیک */}
                      {(schema?.inputs ?? []).map((inp) => {
                        const isCondDisabled = isInputConditionDisabled(inp, row.line)
                        const val = isCondDisabled ? 0 : row.inputs[inp.key] ?? ''

                        return (
                          <td key={inp.key} className="px-2 py-2 bg-sky-50/20 dark:bg-sky-950/10">
                            {isCondDisabled ? (
                              <div
                                className="flex h-9 w-full items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-100 text-xs font-semibold text-slate-400 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-500"
                                title="این ورودی برای خط تولید انتخابی غیرفعال است و مقدار صفر ثبت خواهد شد"
                              >
                                غیرفعال (۰)
                              </div>
                            ) : inp.type === 'select' ? (
                              <select
                                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                value={String(val)}
                                onChange={(e) => updateRowInput(rIdx, inp.key, e.target.value)}
                              >
                                <option value="">انتخاب...</option>
                                {(inp.options ?? []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={inp.type === 'number' ? 'number' : 'text'}
                                step="any"
                                placeholder={inp.unit ? `مقدار (${inp.unit})` : 'مقدار'}
                                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-left font-mono text-xs font-medium text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                                value={val}
                                onChange={(e) => updateRowInput(rIdx, inp.key, e.target.value)}
                              />
                            )}
                          </td>
                        )
                      })}

                      {/* توضیحات */}
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          placeholder="توضیحات (اختیاری)"
                          className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          value={row.note}
                          onChange={(e) => updateRow(rIdx, { note: e.target.value })}
                        />
                      </td>

                      {/* خروجی‌های داینامیک محاسبه‌شده زنده */}
                      {outputsList.map((out) => {
                        const outVal = computedOutputs[out.key]
                        const isCondDisabled = isInputConditionDisabled(out, row.line)

                        return (
                          <td key={out.key} className="px-2 py-2 bg-emerald-50/30 dark:bg-emerald-950/20">
                            <div className="flex h-9 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 font-mono text-xs font-extrabold text-emerald-800 shadow-2xs dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                              <span>
                                {isCondDisabled
                                  ? '۰'
                                  : typeof outVal === 'string'
                                  ? outVal
                                  : outVal !== null && outVal !== undefined
                                  ? formatNumber(outVal, 2)
                                  : '—'}
                              </span>
                              {out.unit && <span className="mr-1 text-[10px] font-normal opacity-75">{out.unit}</span>}
                            </div>
                          </td>
                        )
                      })}

                      {/* کلیدهای عملیات ردیف */}
                      <td className="px-2 py-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => duplicateRow(rIdx)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-800"
                            title="تکثیر این ردیف"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRow(rIdx)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            title="حذف این ردیف"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {(rows.length > TABLE_PAGE_SIZE || errorRowsCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  نمایش ردیف {(safeTablePage - 1) * TABLE_PAGE_SIZE + 1} تا{' '}
                  {Math.min(safeTablePage * TABLE_PAGE_SIZE, filteredIndexedRows.length)} از{' '}
                  {formatNumber(filteredIndexedRows.length)} ردیف
                </span>
                {errorRowsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowOnlyErrors((v) => !v)
                      setTablePage(1)
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      showOnlyErrors
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300'
                    }`}
                  >
                    {showOnlyErrors
                      ? 'نمایش همه ردیف‌ها'
                      : `فقط ردیف‌های خطادار (${formatNumber(errorRowsCount)})`}
                  </button>
                )}
              </div>
              {totalTablePages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeTablePage <= 1}
                    onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                    className="btn-secondary !h-7 !px-2.5 text-xs font-bold disabled:opacity-40"
                  >
                    صفحه قبل
                  </button>
                  <span className="px-2 font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    صفحه {safeTablePage} / {totalTablePages}
                  </span>
                  <button
                    type="button"
                    disabled={safeTablePage >= totalTablePages}
                    onClick={() => setTablePage((p) => Math.min(totalTablePages, p + 1))}
                    className="btn-secondary !h-7 !px-2.5 text-xs font-bold disabled:opacity-40"
                  >
                    صفحه بعد
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* مودال تقویم شناور برای انتخاب تاریخ یک ردیف */}
      {rowCalendarTarget && (
        <Modal
          open={true}
          onClose={() => setRowCalendarTarget(null)}
          title="انتخاب تاریخ شمسی"
          subtitle={`ردیف ${rowCalendarTarget.rowIdx + 1} — فرمت ذخیره: سال/ماه/روز`}
          size="md"
        >
          <div className="space-y-3 p-1">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {PERSIAN_MONTHS[rowCalendarTarget.jm - 1]} {rowCalendarTarget.jy}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn-ghost !h-7 !px-2 text-xs"
                  onClick={() => {
                    let nextM = rowCalendarTarget.jm - 1
                    let nextY = rowCalendarTarget.jy
                    if (nextM < 1) {
                      nextM = 12
                      nextY--
                    }
                    setRowCalendarTarget((prev) => (prev ? { ...prev, jy: nextY, jm: nextM } : null))
                  }}
                >
                  ماه قبل
                </button>
                <button
                  type="button"
                  className="btn-ghost !h-7 !px-2 text-xs"
                  onClick={() => {
                    let nextM = rowCalendarTarget.jm + 1
                    let nextY = rowCalendarTarget.jy
                    if (nextM > 12) {
                      nextM = 1
                      nextY++
                    }
                    setRowCalendarTarget((prev) => (prev ? { ...prev, jy: nextY, jm: nextM } : null))
                  }}
                >
                  ماه بعد
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center font-mono text-xs">
              {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((w) => (
                <div key={w} className="py-1 font-bold text-slate-400">
                  {w}
                </div>
              ))}
              {(() => {
                const [gy, gm, gd] = jalaliToGregorian(rowCalendarTarget.jy, rowCalendarTarget.jm, 1)
                const dow = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay()
                const offset = dow === 6 ? 0 : dow + 1
                const daysInMonth = jalaliDaysInMonth(rowCalendarTarget.jy, rowCalendarTarget.jm)
                const cells = []
                for (let i = 0; i < offset; i++) cells.push(<div key={`empty-${i}`} />)
                for (let d = 1; d <= daysInMonth; d++) {
                  const isSel = d === rowCalendarTarget.jd
                  cells.push(
                    <button
                      key={d}
                      type="button"
                      onClick={() => pickCalendarDate(rowCalendarTarget.jy, rowCalendarTarget.jm, d)}
                      className={`h-8 rounded-lg font-bold transition ${
                        isSel
                          ? 'bg-brand-600 text-white'
                          : 'hover:bg-slate-100 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {d}
                    </button>,
                  )
                }
                return cells
              })()}
            </div>

            <div className="flex items-center justify-between border-t pt-2 text-xs">
              <button
                type="button"
                className="btn-ghost !h-7 !px-2 text-brand-600 font-bold"
                onClick={() => {
                  const p = parseJalaliSlash(todayJalali()) || [1403, 8, 30]
                  pickCalendarDate(p[0], p[1], p[2])
                }}
              >
                امروز
              </button>
              <button
                type="button"
                className="btn-ghost !h-7 !px-2 text-slate-500"
                onClick={() => setRowCalendarTarget(null)}
              >
                بستن
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* مودال چسباندن و بارگذاری اکسل */}
      <Modal
        open={excelModalOpen}
        onClose={() => setExcelModalOpen(false)}
        title="چسباندن داده‌ها از اکسل یا بارگذاری فایل"
        subtitle="متن کپی‌شده از سلول‌های اکسل را اینجا پیست کنید یا فایل اکسل خود را انتخاب نمایید"
        size="lg"
        footer={
          <div className="flex w-full items-center justify-between">
            <span className="text-xs text-slate-500">
              {pasteText.trim().split(/\r?\n/).filter(Boolean).length} خط آماده پردازش
            </span>
            <div className="flex items-center gap-2">
              <button className="btn-ghost" onClick={() => setExcelModalOpen(false)}>
                انصراف
              </button>
              <button className="btn-primary" onClick={handlePasteSubmit} disabled={!pasteText.trim()}>
                درون‌ریزی متن به جدول
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/60">
            <div>
              <span className="font-bold">پیشنهاد:</span> از دکمه «دانلود قالب اکسل پیش‌فرض» استفاده کنید تا سرستون‌ها و فرمت تاریخ شمسی با اسلش دقیقاً منطبق باشد.
            </div>
            <button
              type="button"
              onClick={() => handleDownloadTemplate()}
              className="btn-secondary !h-7.5 !px-2.5 text-xs font-bold border-emerald-400 bg-white text-emerald-800 hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" /> دانلود قالب اکسل نمونه
            </button>
          </div>

          <div>
            <label className="label mb-1">چسباندن متن سلول‌های اکسل (Ctrl+V):</label>
            <textarea
              className="input h-48 w-full font-mono text-xs leading-relaxed"
              dir="ltr"
              placeholder={'1403/08/30\t08:00\t150\t24.5\n1403/08/30\t14:00\t180\t28.0'}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <BulkTemplateManagerModal
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        config={excelConfig}
        setConfig={setExcelConfig}
        fields={availableFields}
        onSave={() => {
          saveExcelConfig(tab.id, excelConfig)
          setTemplateModalOpen(false)
          notify('تنظیمات قالب اکسل و فرمت تاریخ ذخیره شد')
        }}
        onReset={() => {
          clearSavedExcelConfig(tab.id)
          const def = buildDefaultExcelConfig(availableFields)
          setExcelConfig(def)
          notify('قالب اکسل به حالت پیش‌فرض بازگردانی شد')
        }}
        onSaveAndDownload={() => {
          saveExcelConfig(tab.id, excelConfig)
          setTemplateModalOpen(false)
          handleDownloadTemplate(excelConfig)
        }}
      />

      <BulkImportMappingModal
        pending={pendingImport}
        setPending={setPendingImport}
        onClose={() => setPendingImport(null)}
        fields={availableFields}
        displayDateFormat={excelConfig.templateDateFormat}
        onToggleHeader={(hasHeader) => {
          setPendingImport((prev) => {
            if (!prev) return null
            const maxCols = prev.rawRows.reduce((m, r) => Math.max(m, r.length), 0)
            const headers = hasHeader ? prev.rawRows[0]?.map((h) => String(h ?? '').trim()) : undefined
            const mapping = guessColumnMapping(headers, maxCols, excelConfig, availableFields)
            return { ...prev, hasHeader, mapping }
          })
        }}
        onSelectSheet={(sheetName) => {
          setPendingImport((prev) => {
            if (!prev || !prev.sheetsData?.[sheetName]) return prev
            const { nonEmpty, hasHeader, mapping } = prepareSheetForImport(prev.sheetsData[sheetName])
            return {
              ...prev,
              selectedSheet: sheetName,
              rawRows: nonEmpty,
              hasHeader,
              mapping,
            }
          })
        }}
        onConfirm={() => {
          if (!pendingImport) return
          const dataRows = pendingImport.hasHeader
            ? pendingImport.rawRows.slice(1)
            : pendingImport.rawRows
          if (pendingImport.saveAsDefault) {
            const headerRow = pendingImport.hasHeader ? pendingImport.rawRows[0] : undefined
            const mappedOrder = pendingImport.mapping.filter(Boolean)
            const newCols = mappedOrder.map((key) => {
              const colIdx = pendingImport.mapping.indexOf(key)
              const existing = excelConfig.columns.find((c) => c.key === key)
              const hText = headerRow ? String(headerRow[colIdx] ?? '').trim() : ''
              return {
                key,
                header: hText || existing?.header || key,
                enabled: true,
              }
            })
            const nextCfg = mergeExcelConfig(
              {
                ...excelConfig,
                importDateFormat: pendingImport.dateFormat,
                columns: [
                  ...newCols,
                  ...excelConfig.columns
                    .filter((c) => !mappedOrder.includes(c.key))
                    .map((c) => ({ ...c, enabled: false })),
                ],
              },
              availableFields,
            )
            setExcelConfig(nextCfg)
            saveExcelConfig(tab.id, nextCfg)
          }
          applyMappedExcelRows(dataRows, pendingImport.mapping, pendingImport.dateFormat, pendingImport.date1904)
        }}
      />
    </>
  )
}
