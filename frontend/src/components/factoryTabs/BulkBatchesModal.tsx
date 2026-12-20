import { useCallback, useEffect, useState } from 'react'
import { FileSpreadsheet, History, Loader2, TableProperties, Trash2 } from 'lucide-react'
import Modal from '../ui/Modal'
import { EmptyState, ErrorBanner } from '../ui/States'
import { useToast } from '../ui/Toast'
import {
  deleteFactoryTabBulkBatch,
  listFactoryTabBulkBatches,
  type FactoryTabBulkBatchItem,
} from '../../api/factoryTabs'
import { formatNumber } from '../../utils'

interface Props {
  open: boolean
  onClose: () => void
  tabId: number
  tabName: string
  canDelete: boolean
  onDeleted: () => void
}

export default function BulkBatchesModal({
  open,
  onClose,
  tabId,
  tabName,
  canDelete,
  onDeleted,
}: Props) {
  const { notify } = useToast()
  const [items, setItems] = useState<FactoryTabBulkBatchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmBatch, setConfirmBatch] = useState<FactoryTabBulkBatchItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listFactoryTabBulkBatches(tabId)
      setItems(res.results || [])
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'خطا در دریافت اطلاعات')
    } finally {
      setLoading(false)
    }
  }, [tabId])

  useEffect(() => {
    if (open) {
      setConfirmBatch(null)
      load()
    }
  }, [open, load])

  const handleConfirmDelete = async () => {
    if (!confirmBatch) return
    setDeleting(true)
    try {
      const res = await deleteFactoryTabBulkBatch(tabId, confirmBatch.id)
      notify(`${formatNumber(res.deleted_count)} رکورد حذف شد`)
      setConfirmBatch(null)
      await load()
      onDeleted()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در حذف', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const latest = items[0] || null

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!deleting) onClose()
      }}
      title="سوابق ورود گروهی"
      subtitle={tabName}
      size="lg"
      footer={
        <button type="button" className="btn-ghost" disabled={deleting} onClick={onClose}>
          بستن
        </button>
      }
    >
      <div className="space-y-4">
        {canDelete && latest && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 dark:border-rose-900/50 dark:bg-rose-950/30">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-900 dark:text-rose-200">
              <History className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <span>
                آخرین ورود گروهی: {latest.created_at_jalali}
                {latest.created_time ? ` — ${latest.created_time}` : ''} ({formatNumber(latest.remaining_count)} رکورد)
              </span>
            </div>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmBatch(latest)}
              className="btn-danger !h-8 !px-3 !text-xs font-bold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف آخرین ورود گروهی
            </button>
          </div>
        )}

        {confirmBatch && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs dark:border-rose-800 dark:bg-rose-950/50">
            <span className="font-bold text-rose-900 dark:text-rose-100">
              آیا از حذف {formatNumber(confirmBatch.remaining_count)} رکورد ثبت‌شده در تاریخ{' '}
              {confirmBatch.created_at_jalali} اطمینان دارید؟
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmBatch(null)}
                className="btn-ghost !h-7 !px-2.5 !text-xs"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="btn-danger !h-7 !px-3 !text-xs font-bold"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                حذف قطعی
              </button>
            </div>
          </div>
        )}

        {error && <ErrorBanner message={error} onRetry={load} />}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500">
            <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-brand-600" />
            در حال بارگذاری...
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={<History className="h-9 w-9" />} title="سابقه ورود گروهی ثبت نشده است" />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                  <th className="px-3 py-2.5">زمان ثبت</th>
                  <th className="px-3 py-2.5">بازه تاریخ رکوردها</th>
                  <th className="px-3 py-2.5">تعداد رکورد</th>
                  <th className="px-3 py-2.5">منبع</th>
                  <th className="px-3 py-2.5">ثبت‌کننده</th>
                  {canDelete && <th className="px-3 py-2.5 text-center">عملیات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {items.map((b, idx) => {
                  const dateRange =
                    b.date_from_jalali && b.date_to_jalali
                      ? b.date_from_jalali === b.date_to_jalali
                        ? b.date_from_jalali
                        : `${b.date_from_jalali} تا ${b.date_to_jalali}`
                      : '—'
                  return (
                    <tr
                      key={b.id}
                      className="bg-white hover:bg-slate-50/70 dark:bg-slate-900/50 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono font-bold text-slate-800 dark:text-slate-100" dir="ltr">
                          <span>{b.created_at_jalali}</span>
                          {b.created_time && <span className="text-slate-400">{b.created_time}</span>}
                        </div>
                        {idx === 0 && (
                          <span className="mt-0.5 inline-block rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
                            آخرین ثبت
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap" dir="ltr">
                        {dateRange}
                      </td>
                      <td className="px-3 py-2.5 font-black tabular-nums">
                        {formatNumber(b.remaining_count)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                          {b.source === 'excel' ? (
                            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <TableProperties className="h-3.5 w-3.5 text-sky-600" />
                          )}
                          {b.source === 'excel' ? 'اکسل' : 'دستی'}
                        </span>
                        {b.label && (
                          <div className="max-w-[180px] truncate text-[10px] text-slate-400" title={b.label}>
                            {b.label}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                        {b.created_by_name || '—'}
                      </td>
                      {canDelete && (
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => setConfirmBatch(b)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}
