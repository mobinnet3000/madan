import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileSpreadsheet,
  Filter,
  Search,
  X,
} from 'lucide-react'
import { formatNumber } from '../../utils'
import { exportData } from '../../utils/exports'
import Pagination from '../ui/Pagination'
import type {
  FilterRule,
  FilteredListColumn,
  FilteredListRow,
  ReportWidgetData,
} from '../../types'

type ColumnFilterState = {
  selectedValues: string[] | null // null = all selected
  op?: string
  value?: string
  value2?: string
}

const OP_LABELS: Record<string, string> = {
  eq: 'مساوی با',
  neq: 'مخالف با',
  in: 'جزو مقادیر',
  not_in: 'به جز مقادیر',
  contains: 'شامل',
  not_contains: 'شامل نباشد',
  starts_with: 'شروع با',
  ends_with: 'پایان با',
  gt: 'بزرگتر از',
  gte: 'بزرگتر یا مساوی',
  lt: 'کوچکتر از',
  lte: 'کوچکتر یا مساوی',
  between: 'بین دو مقدار',
  is_empty: 'خالی باشد',
  not_empty: 'خالی نباشد',
}

const DIGIT_MAP: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
}

function normStr(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v)
    .replace(/[۰-۹٠-٩]/g, (d) => DIGIT_MAP[d] ?? d)
    .trim()
    .toLowerCase()
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = normStr(v).replace(/,/g, '')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function displayCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'number') return formatNumber(v)
  return String(v)
}

function rawKey(v: unknown): string {
  if (v === null || v === undefined || v === '') return ''
  return String(v)
}

function matchCondition(rawVal: unknown, op: string, v1 = '', v2 = ''): boolean {
  const isBlank = rawVal === null || rawVal === undefined || String(rawVal).trim() === '' || rawVal === '—'
  if (op === 'is_empty') return isBlank
  if (op === 'not_empty') return !isBlank
  if (isBlank && ['gt', 'gte', 'lt', 'lte', 'between'].includes(op)) return false

  const nVal = toNum(rawVal)
  const n1 = toNum(v1)
  const n2 = toNum(v2)
  const sVal = normStr(rawVal).replace(/-/g, '/')
  const s1 = normStr(v1).replace(/-/g, '/')
  const s2 = normStr(v2).replace(/-/g, '/')

  switch (op) {
    case 'eq':
      return nVal !== null && n1 !== null ? nVal === n1 : normStr(rawVal) === normStr(v1)
    case 'neq':
      return nVal !== null && n1 !== null ? nVal !== n1 : normStr(rawVal) !== normStr(v1)
    case 'contains':
      return normStr(rawVal).includes(normStr(v1))
    case 'not_contains':
      return !normStr(rawVal).includes(normStr(v1))
    case 'starts_with':
      return normStr(rawVal).startsWith(normStr(v1))
    case 'ends_with':
      return normStr(rawVal).endsWith(normStr(v1))
    case 'gt':
      return nVal !== null && n1 !== null ? nVal > n1 : sVal > s1
    case 'gte':
      return nVal !== null && n1 !== null ? nVal >= n1 : sVal >= s1
    case 'lt':
      return nVal !== null && n1 !== null ? nVal < n1 : sVal < s1
    case 'lte':
      return nVal !== null && n1 !== null ? nVal <= n1 : sVal <= s1
    case 'between': {
      const okLow = !v1.trim() ? true : nVal !== null && n1 !== null ? nVal >= n1 : sVal >= s1
      const okHigh = !v2.trim() ? true : nVal !== null && n2 !== null ? nVal <= n2 : sVal <= s2
      return okLow && okHigh
    }
    default:
      return true
  }
}

export default function FilteredListWidget({
  title,
  data,
}: {
  title: string
  data: ReportWidgetData
}) {
  const columns = useMemo(
    () => (data.columns ?? []) as unknown as FilteredListColumn[],
    [data.columns],
  )
  const baseRows = useMemo(
    () => (data.rows ?? []) as unknown as FilteredListRow[],
    [data.rows],
  )
  const presetRules = useMemo(
    () => (data.rules ?? []) as FilterRule[],
    [data.rules],
  )

  const [globalSearch, setGlobalSearch] = useState('')
  const [colFilters, setColFilters] = useState<Record<string, ColumnFilterState>>({})
  const [sortBy, setSortBy] = useState<string>(data.sort_by || '')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(data.sort_dir || 'desc')
  const [openMenuCol, setOpenMenuCol] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [exporting, setExporting] = useState(false)

  // وضعیت موقت داخل پاپ‌آپ فیلتر اکسل
  const [draftSearch, setDraftSearch] = useState('')
  const [draftSelected, setDraftSelected] = useState<Set<string>>(new Set())
  const [draftOp, setDraftOp] = useState<string>('')
  const [draftVal, setDraftVal] = useState<string>('')
  const [draftVal2, setDraftVal2] = useState<string>('')

  const colDistinctValues = useMemo(() => {
    const map = new Map<string, { value: string; label: string; count: number }[]>()
    for (const col of columns) {
      const counts = new Map<string, number>()
      for (const r of baseRows) {
        const k = rawKey(r.cells[col.key])
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
      const list = [...counts.entries()]
        .map(([value, count]) => ({
          value,
          label: value === '' ? '(خالی)' : displayCell(value),
          count,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'fa'))
      map.set(col.key, list)
    }
    return map
  }, [columns, baseRows])

  const openColumnMenu = (colKey: string) => {
    if (openMenuCol === colKey) {
      setOpenMenuCol(null)
      return
    }
    const existing = colFilters[colKey]
    const allVals = (colDistinctValues.get(colKey) ?? []).map((x) => x.value)
    setDraftSearch('')
    setDraftSelected(new Set(existing?.selectedValues ?? allVals))
    setDraftOp(existing?.op ?? '')
    setDraftVal(existing?.value ?? '')
    setDraftVal2(existing?.value2 ?? '')
    setOpenMenuCol(colKey)
  }

  const applyColumnFilter = (colKey: string) => {
    const allVals = (colDistinctValues.get(colKey) ?? []).map((x) => x.value)
    const isAllSelected = draftSelected.size >= allVals.length && allVals.every((v) => draftSelected.has(v))
    const hasCond = Boolean(draftOp)

    setColFilters((prev) => {
      const next = { ...prev }
      if (isAllSelected && !hasCond) {
        delete next[colKey]
      } else {
        next[colKey] = {
          selectedValues: isAllSelected ? null : [...draftSelected],
          op: hasCond ? draftOp : undefined,
          value: hasCond ? draftVal : undefined,
          value2: hasCond ? draftVal2 : undefined,
        }
      }
      return next
    })
    setPage(1)
    setOpenMenuCol(null)
  }

  const clearColumnFilter = (colKey: string) => {
    setColFilters((prev) => {
      const next = { ...prev }
      delete next[colKey]
      return next
    })
    setPage(1)
    setOpenMenuCol(null)
  }

  const filteredRows = useMemo(() => {
    const q = normStr(globalSearch)
    const activeEntries = Object.entries(colFilters)

    const out = baseRows.filter((r) => {
      for (const [colKey, cf] of activeEntries) {
        const val = r.cells[colKey]
        if (cf.selectedValues !== null) {
          const k = rawKey(val)
          if (!cf.selectedValues.includes(k)) return false
        }
        if (cf.op && !matchCondition(val, cf.op, cf.value ?? '', cf.value2 ?? '')) {
          return false
        }
      }
      if (q) {
        const hay = columns.map((c) => normStr(r.cells[c.key])).join(' ')
        if (!hay.includes(q)) return false
      }
      return true
    })

    if (sortBy) {
      const dir = sortDir === 'asc' ? 1 : -1
      out.sort((a, b) => {
        const va = a.cells[sortBy]
        const vb = b.cells[sortBy]
        const na = toNum(va)
        const nb = toNum(vb)
        if (na !== null && nb !== null) return (na - nb) * dir
        return normStr(va).localeCompare(normStr(vb), 'fa') * dir
      })
    }

    return out
  }, [baseRows, colFilters, globalSearch, columns, sortBy, sortDir])

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(
    () => filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRows, safePage, pageSize],
  )

  const liveSummary = useMemo(() => {
    const sums: Record<string, { sum: number; avg: number; count: number }> = {}
    for (const col of columns) {
      if (col.type !== 'number') continue
      let sum = 0
      let count = 0
      for (const r of filteredRows) {
        const n = toNum(r.cells[col.key])
        if (n !== null) {
          sum += n
          count += 1
        }
      }
      sums[col.key] = { sum, avg: count ? sum / count : 0, count }
    }
    return sums
  }, [columns, filteredRows])

  const activeFilterCount = Object.keys(colFilters).length + (globalSearch.trim() ? 1 : 0)

  const handleExportFiltered = async (fmt: 'xlsx' | 'csv') => {
    if (!filteredRows.length) return
    setExporting(true)
    try {
      const exportRows = filteredRows.map((r) => {
        const obj: Record<string, string | number> = {}
        for (const c of columns) {
          const val = r.cells[c.key]
          obj[c.unit ? `${c.label} (${c.unit})` : c.label] =
            val === null || val === undefined ? '' : val
        }
        return obj
      })
      await exportData(exportRows, {
        fileName: `${title || 'filtered_list'}_${filteredRows.length}`,
        title,
        format: fmt,
      })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="card overflow-visible">
      {/* هدر ویجت + نوار جستجو و خروجی اکسلی */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-4 py-3 dark:border-slate-700">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-ink-800 dark:text-slate-100">{title}</span>
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">
              {formatNumber(filteredRows.length)} از {formatNumber(data.total_matched ?? baseRows.length)} ردیف
            </span>
            {data.truncated && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                نمایش تا سقف {formatNumber(baseRows.length)} ردیف
              </span>
            )}
          </div>
          {presetRules.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-500 dark:text-slate-400">
              <span className="font-semibold">شرط‌های ذخیره شده ({data.match === 'any' ? 'حداقل یکی' : 'همه'}):</span>
              {presetRules.map((r, i) => {
                const colLabel = columns.find((c) => c.key === r.field)?.label ?? r.field
                const valTxt = r.values?.length
                  ? r.values.slice(0, 3).join('، ') + (r.values.length > 3 ? '…' : '')
                  : r.op === 'between'
                  ? `${r.value ?? ''} تا ${r.value2 ?? ''}`
                  : r.value ?? ''
                return (
                  <span
                    key={i}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {colLabel} {OP_LABELS[r.op] ?? r.op} {valTxt}
                  </span>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              className="input !h-8 w-52 !pr-8 !pl-7 text-xs"
              placeholder="جستجو در کل ستون‌ها..."
              value={globalSearch}
              onChange={(e) => {
                setGlobalSearch(e.target.value)
                setPage(1)
              }}
            />
            {globalSearch && (
              <button
                type="button"
                className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                onClick={() => {
                  setGlobalSearch('')
                  setPage(1)
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              className="btn-ghost !h-8 !px-2.5 text-xs text-rose-600"
              onClick={() => {
                setColFilters({})
                setGlobalSearch('')
                setPage(1)
              }}
            >
              <X className="h-3.5 w-3.5" /> پاک کردن فیلتر ({activeFilterCount})
            </button>
          )}

          <button
            type="button"
            disabled={exporting || !filteredRows.length}
            onClick={() => handleExportFiltered('xlsx')}
            className="btn-secondary !h-8 !px-2.5 text-xs font-bold flex items-center gap-1"
            title="خروجی اکسل ردیف‌های فیلترشده"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>اکسل</span>
          </button>
          <button
            type="button"
            disabled={exporting || !filteredRows.length}
            onClick={() => handleExportFiltered('csv')}
            className="btn-ghost !h-8 !px-2 text-xs font-semibold flex items-center gap-1"
            title="خروجی CSV"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* نوار چیپ فیلترهای فعال ستونی */}
      {Object.keys(colFilters).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-100 bg-brand-50/40 px-4 py-2 text-[11px] dark:border-slate-700 dark:bg-brand-950/20">
          <span className="font-bold text-brand-700 dark:text-brand-300">فیلترهای فعال ستون‌ها:</span>
          {Object.entries(colFilters).map(([ck, cf]) => {
            const cLabel = columns.find((c) => c.key === ck)?.label ?? ck
            return (
              <span
                key={ck}
                className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-white px-2.5 py-0.5 font-semibold text-brand-800 dark:border-brand-800 dark:bg-slate-900 dark:text-brand-200"
              >
                <span>{cLabel}</span>
                {cf.selectedValues !== null && (
                  <span className="text-[10px] text-slate-500">({cf.selectedValues.length} مورد)</span>
                )}
                {cf.op && (
                  <span className="text-[10px] text-slate-500">
                    [{OP_LABELS[cf.op] ?? cf.op} {cf.value ?? ''}]
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => clearColumnFilter(ck)}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )
          })}
        </div>
      )}

      {/* جدول با هدر فیلتر اکسلی */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-100 bg-ink-50/70 text-right text-xs text-ink-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
              <th className="w-10 px-3 py-2.5 text-center font-semibold">#</th>
              {columns.map((col) => {
                const isFiltered = Boolean(colFilters[col.key])
                const isSorted = sortBy === col.key
                const distinct = colDistinctValues.get(col.key) ?? []
                const qDraft = normStr(draftSearch)
                const visibleDistinct = qDraft
                  ? distinct.filter((d) => normStr(d.label).includes(qDraft))
                  : distinct

                return (
                  <th key={col.key} className="relative px-3 py-2.5 font-semibold whitespace-nowrap">
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        className="flex items-center gap-1 hover:text-brand-600"
                        onClick={() => {
                          if (sortBy === col.key) {
                            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                          } else {
                            setSortBy(col.key)
                            setSortDir('asc')
                          }
                        }}
                        title="مرتب‌سازی"
                      >
                        <span>
                          {col.label}
                          {col.unit ? <span className="text-[10px] font-normal text-slate-400"> ({col.unit})</span> : null}
                        </span>
                        {isSorted && (sortDir === 'asc' ? <ArrowUp className="h-3 w-3 text-brand-600" /> : <ArrowDown className="h-3 w-3 text-brand-600" />)}
                      </button>

                      <button
                        type="button"
                        onClick={() => openColumnMenu(col.key)}
                        className={`rounded p-1 transition ${
                          isFiltered
                            ? 'bg-brand-600 text-white shadow-2xs'
                            : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200'
                        }`}
                        title="فیلتر و جستجو (سبک اکسل)"
                      >
                        <Filter className="h-3 w-3" />
                      </button>
                    </div>

                    {/* پاپ‌آپ فیلتر اکسلی ستون */}
                    {openMenuCol === col.key && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setOpenMenuCol(null)} />
                        <div
                          className="absolute right-0 top-full z-40 mt-1 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-3 text-right font-normal shadow-xl dark:border-slate-700 dark:bg-slate-900"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                            <span className="text-xs font-bold text-ink-800 dark:text-slate-100">
                              فیلتر ستون «{col.label}»
                            </span>
                            <button
                              type="button"
                              onClick={() => setOpenMenuCol(null)}
                              className="text-slate-400 hover:text-slate-600"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {/* مرتب‌سازی سریع */}
                          <div className="mb-2 grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSortBy(col.key)
                                setSortDir('asc')
                                setOpenMenuCol(null)
                              }}
                              className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <ArrowUp className="h-3 w-3" /> صعودی
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSortBy(col.key)
                                setSortDir('desc')
                                setOpenMenuCol(null)
                              }}
                              className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <ArrowDown className="h-3 w-3" /> نزولی
                            </button>
                          </div>

                          {/* فیلتر شرطی */}
                          <div className="mb-2 space-y-1.5 rounded-xl bg-slate-50 p-2 dark:bg-slate-800/60">
                            <div className="text-[10px] font-bold text-slate-500">فیلتر شرطی (اختیاری)</div>
                            <select
                              className="input !h-8 !py-0 text-xs"
                              value={draftOp}
                              onChange={(e) => setDraftOp(e.target.value)}
                            >
                              <option value="">بدون شرط اضافی</option>
                              <option value="contains">شامل متن</option>
                              <option value="not_contains">شامل نباشد</option>
                              <option value="eq">مساوی با</option>
                              <option value="neq">مخالف با</option>
                              <option value="starts_with">شروع با</option>
                              <option value="gt">بزرگتر از</option>
                              <option value="gte">بزرگتر یا مساوی</option>
                              <option value="lt">کوچکتر از</option>
                              <option value="lte">کوچکتر یا مساوی</option>
                              <option value="between">بین دو مقدار</option>
                              <option value="is_empty">خالی باشد</option>
                              <option value="not_empty">خالی نباشد</option>
                            </select>
                            {draftOp && !['is_empty', 'not_empty'].includes(draftOp) && (
                              <div className="flex gap-1.5">
                                <input
                                  className="input !h-8 flex-1 text-xs"
                                  placeholder={draftOp === 'between' ? 'از مقدار...' : 'مقدار...'}
                                  value={draftVal}
                                  onChange={(e) => setDraftVal(e.target.value)}
                                />
                                {draftOp === 'between' && (
                                  <input
                                    className="input !h-8 flex-1 text-xs"
                                    placeholder="تا مقدار..."
                                    value={draftVal2}
                                    onChange={(e) => setDraftVal2(e.target.value)}
                                  />
                                )}
                              </div>
                            )}
                          </div>

                          {/* جستجو در مقادیر یکتا */}
                          <div className="relative mb-1.5">
                            <Search className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                            <input
                              className="input !h-8 !pr-7 text-xs"
                              placeholder="جستجو در مقادیر..."
                              value={draftSearch}
                              onChange={(e) => setDraftSearch(e.target.value)}
                            />
                          </div>

                          {/* انتخاب همه + لیست چک‌باکس‌ها */}
                          <div className="mb-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200 p-1.5 dark:border-slate-700">
                            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">
                              <input
                                type="checkbox"
                                checked={visibleDistinct.length > 0 && visibleDistinct.every((d) => draftSelected.has(d.value))}
                                onChange={(e) => {
                                  const next = new Set(draftSelected)
                                  if (e.target.checked) {
                                    visibleDistinct.forEach((d) => next.add(d.value))
                                  } else {
                                    visibleDistinct.forEach((d) => next.delete(d.value))
                                  }
                                  setDraftSelected(next)
                                }}
                              />
                              <span>(انتخاب همه)</span>
                            </label>
                            {visibleDistinct.map((d) => (
                              <label
                                key={d.value || '__empty__'}
                                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <input
                                    type="checkbox"
                                    checked={draftSelected.has(d.value)}
                                    onChange={(e) => {
                                      const next = new Set(draftSelected)
                                      if (e.target.checked) next.add(d.value)
                                      else next.delete(d.value)
                                      setDraftSelected(next)
                                    }}
                                  />
                                  <span className="truncate">{d.label}</span>
                                </span>
                                <span className="shrink-0 text-[10px] text-slate-400">({d.count})</span>
                              </label>
                            ))}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              className="btn-ghost !h-8 !px-2 text-xs text-rose-600"
                              onClick={() => clearColumnFilter(col.key)}
                            >
                              پاک کردن
                            </button>
                            <button
                              type="button"
                              className="btn-primary !h-8 !px-3 text-xs font-bold"
                              onClick={() => applyColumnFilter(col.key)}
                            >
                              اعمال فیلتر
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-4 py-8 text-center text-xs text-ink-400 dark:text-slate-400">
                  ردیفی با این فیلترها یافت نشد.
                </td>
              </tr>
            ) : (
              pageRows.map((r, idx) => (
                <tr key={`${r.id}-${idx}`} className="transition hover:bg-ink-50/50 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-2 text-center text-xs text-slate-400">
                    {(safePage - 1) * pageSize + idx + 1}
                  </td>
                  {columns.map((col) => (
                    <td key={col.key} className="px-3 py-2 text-xs text-ink-700 dark:text-slate-200 whitespace-nowrap">
                      {displayCell(r.cells[col.key])}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>

          {/* ردیف خلاصه (جمع و میانگین ردیف‌های فیلترشده) */}
          {data.show_summary !== false && filteredRows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-ink-200 bg-ink-50/80 text-xs font-bold dark:border-slate-600 dark:bg-slate-800/80">
                <td className="px-3 py-2 text-center text-ink-600 dark:text-slate-300">جمع</td>
                {columns.map((col, ci) => {
                  if (col.type !== 'number') {
                    return (
                      <td key={col.key} className="px-3 py-2 text-ink-600 dark:text-slate-300">
                        {ci === 0 ? `${formatNumber(filteredRows.length)} ردیف` : ''}
                      </td>
                    )
                  }
                  const st = liveSummary[col.key]
                  return (
                    <td key={col.key} className="px-3 py-2 text-brand-700 dark:text-brand-300 whitespace-nowrap">
                      <div>{st && st.count > 0 ? formatNumber(st.sum, 2) : '—'}</div>
                      {st && st.count > 1 && (
                        <div className="text-[10px] font-normal text-slate-500">
                          میانگین: {formatNumber(st.avg, 2)}
                        </div>
                      )}
                    </td>
                  )
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* صفحه‌بندی پایین جدول */}
      {filteredRows.length > 15 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-2.5 dark:border-slate-700">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>تعداد در صفحه:</span>
            <select
              className="input !h-7 w-20 !py-0 text-xs"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value))
                setPage(1)
              }}
            >
              {[15, 25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
          <Pagination currentPage={safePage} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
    </div>
  )
}
