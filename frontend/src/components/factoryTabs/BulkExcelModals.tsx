import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Download,
  Info,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from 'lucide-react'
import Modal from '../ui/Modal'
import {
  EXCEL_DATE_FORMAT_OPTIONS,
  IMPORT_DATE_FORMAT_OPTIONS,
  formatJalaliSlashAs,
  parseExcelDateWithFormat,
  type BulkExcelConfig,
  type BulkFieldMeta,
  type ExcelDateFormat,
  type ExcelImportDateFormat,
} from './bulkExcelUtils'

export function BulkTemplateManagerModal({
  open,
  onClose,
  config,
  setConfig,
  fields,
  onSave,
  onReset,
  onSaveAndDownload,
}: {
  open: boolean
  onClose: () => void
  config: BulkExcelConfig
  setConfig: React.Dispatch<React.SetStateAction<BulkExcelConfig>>
  fields: BulkFieldMeta[]
  onSave: () => void
  onReset: () => void
  onSaveAndDownload: () => void
}) {
  const fieldByKey = new Map(fields.map((f) => [f.key, f]))

  const moveCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= config.columns.length) return
    setConfig((prev) => {
      const cols = [...prev.columns]
      const [item] = cols.splice(idx, 1)
      cols.splice(target, 0, item)
      return { ...prev, columns: cols }
    })
  }

  const updateCol = (idx: number, patch: Partial<{ header: string; enabled: boolean }>) => {
    setConfig((prev) => ({
      ...prev,
      columns: prev.columns.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }))
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="مدیریت قالب اکسل پیش‌فرض و فرمت تاریخ"
      subtitle="ترتیب ستون‌ها، عنوان سرستون‌ها و فرمت تاریخ قالب دانلودی و فایل‌های آپلودی را تنظیم کنید"
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onReset}
            className="btn-ghost !h-9 !px-3 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>بازگردانی پیش‌فرض</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost !h-9 !px-3 text-xs">
              انصراف
            </button>
            <button
              type="button"
              onClick={onSave}
              className="btn-secondary !h-9 !px-3 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5" />
              <span>ذخیره تنظیمات</span>
            </button>
            <button
              type="button"
              onClick={onSaveAndDownload}
              className="btn-primary !h-9 !px-3 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              <span>ذخیره و دانلود قالب</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* تنظیم فرمت تاریخ */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-2">
          <div>
            <label className="label flex items-center gap-1.5 text-xs font-bold">
              <Calendar className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              <span>فرمت تاریخ در قالب اکسل خروجی</span>
            </label>
            <select
              className="input !h-9 text-xs"
              value={config.templateDateFormat}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  templateDateFormat: e.target.value as ExcelDateFormat,
                }))
              }
            >
              {EXCEL_DATE_FORMAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} ({o.example})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-ink-400 dark:text-slate-400">
              نمونه‌های قالب دانلودی با این فرمت ساخته می‌شوند.
            </p>
          </div>

          <div>
            <label className="label flex items-center gap-1.5 text-xs font-bold">
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>فرمت خواندن تاریخ در اکسل آپلودی</span>
            </label>
            <select
              className="input !h-9 text-xs"
              value={config.importDateFormat}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  importDateFormat: e.target.value as ExcelImportDateFormat,
                }))
              }
            >
              {IMPORT_DATE_FORMAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} ({o.example})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-ink-400 dark:text-slate-400">
              اگر فایل شما فرمت ثابتی دارد (مثلاً روز/ماه/سال)، مشخص کنید تا دقیق خوانده شود.
            </p>
          </div>
        </div>

        {/* چینش و مدیریت ستون‌ها */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-ink-700 dark:text-slate-200">
              چینش و سرستون پارامترها در اکسل
            </span>
            <span className="text-[11px] text-ink-400 dark:text-slate-400">
              {config.columns.filter((c) => c.enabled).length} ستون فعال
            </span>
          </div>

          <div className="max-h-[44vh] space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
            {config.columns.map((col, idx) => {
              const meta = fieldByKey.get(col.key)
              return (
                <div
                  key={col.key}
                  className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                    col.enabled
                      ? 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/80'
                      : 'border-dashed border-slate-200 bg-slate-50/70 opacity-65 dark:border-slate-800 dark:bg-slate-900/40'
                  }`}
                >
                  <span className="w-5 text-center font-mono text-[11px] font-bold text-slate-400">
                    {idx + 1}
                  </span>

                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={col.enabled}
                      onChange={(e) => updateCol(idx, { enabled: e.target.checked })}
                    />
                    <span className="min-w-[125px] font-bold text-ink-700 dark:text-slate-200">
                      {meta?.label ?? col.key}
                      {meta?.required && <span className="mr-0.5 text-rose-500">*</span>}
                    </span>
                  </label>

                  <input
                    className="input !h-8 flex-1 min-w-[160px] !py-0 text-xs"
                    value={col.header}
                    onChange={(e) => updateCol(idx, { header: e.target.value })}
                    placeholder="نام سرستون در اکسل..."
                    title="عنوان این ستون در فایل اکسل"
                  />

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCol(idx, -1)}
                      className="rounded-lg border border-slate-200 p-1 text-ink-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-700"
                      title="انتقال به بالا (ستون قبلی)"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.columns.length - 1}
                      onClick={() => moveCol(idx, 1)}
                      className="rounded-lg border border-slate-200 p-1 text-ink-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-700"
                      title="انتقال به پایین (ستون بعدی)"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            در زمان آپلود یا پیست اکسل، فقط ستون‌های تعریف‌شده‌ی تب خوانده می‌شوند و اگر اکسل شما ستون‌های اضافی (مانند ستون‌های محاسباتی قیمت یا فیلدهای دیگر) داشته باشد، به‌طور خودکار نادیده گرفته می‌شوند.
          </span>
        </div>
      </div>
    </Modal>
  )
}

export interface PendingExcelImport {
  sourceLabel: string
  hasHeader: boolean
  rawRows: (string | number)[][]
  mapping: string[]
  dateFormat: ExcelImportDateFormat
  saveAsDefault: boolean
  date1904?: boolean
  sheetNames?: string[]
  selectedSheet?: string
  sheetsData?: Record<string, (string | number)[][]>
}

export function BulkImportMappingModal({
  pending,
  setPending,
  onClose,
  onConfirm,
  fields,
  displayDateFormat,
  onToggleHeader,
  onSelectSheet,
}: {
  pending: PendingExcelImport | null
  setPending: React.Dispatch<React.SetStateAction<PendingExcelImport | null>>
  onClose: () => void
  onConfirm: () => void
  fields: BulkFieldMeta[]
  displayDateFormat: ExcelDateFormat
  onToggleHeader: (hasHeader: boolean) => void
  onSelectSheet?: (sheetName: string) => void
}) {
  if (!pending) return null

  const headerRow = pending.hasHeader ? pending.rawRows[0] : undefined
  const dataRows = pending.hasHeader ? pending.rawRows.slice(1) : pending.rawRows
  const sampleRow = dataRows[0] ?? []
  const colCount = Math.max(
    pending.mapping.length,
    headerRow?.length ?? 0,
    sampleRow.length,
  )

  const dateColIdx = pending.mapping.findIndex((m) => m === 'date_from')
  const firstNonEmptyDateRow =
    dateColIdx >= 0
      ? dataRows.find((r) => r[dateColIdx] !== undefined && r[dateColIdx] !== null && String(r[dateColIdx]).trim() !== '')
      : undefined
  const rawSampleDate = dateColIdx >= 0 ? firstNonEmptyDateRow?.[dateColIdx] : undefined
  const parsedSampleDate =
    rawSampleDate !== undefined
      ? parseExcelDateWithFormat(rawSampleDate, pending.dateFormat, { date1904: pending.date1904 })
      : null
  const previewSampleDate = parsedSampleDate
    ? formatJalaliSlashAs(parsedSampleDate, displayDateFormat)
    : null

  let badDateCount = 0
  if (dateColIdx >= 0) {
    for (const r of dataRows) {
      const cell = r[dateColIdx]
      if (cell === undefined || cell === null || String(cell).trim() === '') continue
      if (!parseExcelDateWithFormat(cell, pending.dateFormat, { date1904: pending.date1904 })) {
        badDateCount += 1
      }
    }
  }

  const ignoredCount = pending.mapping.filter((m) => !m).length

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="تطبیق ستون‌ها و فرمت تاریخ اکسل ورودی"
      subtitle={`${pending.sourceLabel} — ${dataRows.length} ردیف داده شناسایی شد`}
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-ink-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={pending.saveAsDefault}
              onChange={(e) =>
                setPending((p) => (p ? { ...p, saveAsDefault: e.target.checked } : null))
              }
            />
            <span>ذخیره این چینش و فرمت تاریخ به‌عنوان پیش‌فرض تب</span>
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost !h-9 !px-3 text-xs">
              انصراف
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={dataRows.length === 0}
              className="btn-primary !h-9 !px-4 text-xs font-bold disabled:opacity-50"
            >
              تایید و ورود {dataRows.length} ردیف به جدول
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {pending.sheetNames && pending.sheetNames.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50/70 p-3 dark:border-brand-900/40 dark:bg-brand-950/25">
            <span className="text-xs font-bold text-brand-900 dark:text-brand-200">
              این فایل دارای {pending.sheetNames.length} شیت است — شیت مورد نظر را انتخاب کنید:
            </span>
            <select
              className="input !h-9 w-full sm:w-64 text-xs font-bold"
              value={pending.selectedSheet || pending.sheetNames[0]}
              onChange={(e) => onSelectSheet?.(e.target.value)}
            >
              {pending.sheetNames.map((name) => {
                const total = pending.sheetsData?.[name]?.length ?? 0
                const count = Math.max(0, total - (pending.hasHeader ? 1 : 0))
                return (
                  <option key={name} value={name}>
                    {name} ({count} ردیف)
                  </option>
                )
              })}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-2">
          <div>
            <label className="label text-xs font-bold">فرمت تاریخ در فایل اکسل</label>
            <select
              className="input !h-9 text-xs"
              value={pending.dateFormat}
              onChange={(e) =>
                setPending((p) =>
                  p ? { ...p, dateFormat: e.target.value as ExcelImportDateFormat } : null,
                )
              }
            >
              {IMPORT_DATE_FORMAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} ({o.example})
                </option>
              ))}
            </select>
            {dateColIdx >= 0 && rawSampleDate !== undefined && String(rawSampleDate).trim() !== '' && (
              <p className="mt-1 text-[11px]">
                نمونه ردیف اول:{' '}
                <code className="rounded bg-white px-1 font-mono dark:bg-slate-900" dir="ltr">
                  {String(rawSampleDate)}
                </code>{' '}
                →{' '}
                {previewSampleDate ? (
                  <span className="font-bold text-emerald-700 dark:text-emerald-400" dir="ltr">
                    {previewSampleDate}
                  </span>
                ) : (
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    قابل خواندن با این فرمت نیست!
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-col justify-center gap-2">
            <label className="flex items-center gap-2 text-xs font-bold text-ink-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pending.hasHeader}
                onChange={(e) => onToggleHeader(e.target.checked)}
              />
              <span>ردیف اول اکسل عنوان ستون‌ها (سرستون) است</span>
            </label>
            {ignoredCount > 0 && (
              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                {ignoredCount} ستون اضافی در حالت «نادیده گرفتن» است و خللی در ثبت ایجاد نمی‌کند.
              </span>
            )}
          </div>
        </div>

        {dateColIdx < 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            ستون «تاریخ» در جدول زیر به هیچ ستونی از اکسل متصل نشده است! اگر ستون تاریخ دارید، آن را از ستون «نگاشت به فیلد تب» انتخاب کنید.
          </div>
        )}
        {dateColIdx >= 0 && badDateCount > 0 && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
            هشدار: تاریخ {badDateCount} ردیف از {dataRows.length} ردیف با فرمت انتخاب‌شده قابل خواندن نیست (نمونه بالا را بررسی کرده و «فرمت تاریخ در فایل اکسل» یا ستون تاریخ را اصلاح کنید).
          </div>
        )}

        <div className="max-h-[44vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="min-w-full divide-y divide-slate-200 text-right text-xs dark:divide-slate-700">
            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
              <tr>
                <th className="px-3 py-2 font-bold">ستون اکسل</th>
                <th className="px-3 py-2 font-bold">نمونه ردیف اول</th>
                <th className="px-3 py-2 font-bold">نگاشت به فیلد تب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {Array.from({ length: colCount }, (_, cIdx) => {
                const excelHead = headerRow ? String(headerRow[cIdx] ?? '').trim() : ''
                const sampleVal = sampleRow[cIdx]
                const mappedKey = pending.mapping[cIdx] ?? ''
                return (
                  <tr key={cIdx} className={!mappedKey ? 'bg-slate-50/60 opacity-75 dark:bg-slate-900/30' : ''}>
                    <td className="px-3 py-2 font-semibold text-ink-700 dark:text-slate-200">
                      {excelHead || `ستون ${cIdx + 1}`}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-ink-500 dark:text-slate-400">
                      {sampleVal !== undefined && String(sampleVal).trim() !== '' ? String(sampleVal) : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        className="input !h-8 !py-0 text-xs"
                        value={mappedKey}
                        onChange={(e) => {
                          const nextVal = e.target.value
                          setPending((prev) => {
                            if (!prev) return null
                            const nextMap = [...prev.mapping]
                            while (nextMap.length < colCount) nextMap.push('')
                            // جلوگیری از نگاشت تکراری یک فیلد به دو ستون
                            if (nextVal) {
                              for (let i = 0; i < nextMap.length; i++) {
                                if (i !== cIdx && nextMap[i] === nextVal) nextMap[i] = ''
                              }
                            }
                            nextMap[cIdx] = nextVal
                            return { ...prev, mapping: nextMap }
                          })
                        }}
                      >
                        <option value="">نادیده گرفتن (ستون اضافی / محاسباتی)</option>
                        {fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}{f.required ? ' *' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}
