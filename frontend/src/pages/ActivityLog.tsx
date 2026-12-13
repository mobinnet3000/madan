import { Fragment, useCallback, useEffect, useState } from 'react'
import {
  ScrollText,
  Search,
  ShieldCheck,
  X,
  RefreshCw,
  Download,
  ChevronDown,
  Clock,
  Monitor,
  Globe,
  ArrowLeft,
} from 'lucide-react'
import { useAuth } from '../store/AuthContext'
import { api } from '../api/client'
import type { ActivityLogEntry } from '../types'
import { Loading, EmptyState, ErrorBanner } from '../components/ui/States'
import Pagination from '../components/ui/Pagination'
import JalaliDateInput from '../components/ui/JalaliDateInput'
import { ROLE_BADGE, ROLE_LABELS, hasPerm } from '../constants'
import { formatNumber } from '../utils'

const ACTION_LABELS: Record<string, string> = {
  login: 'ورود',
  logout: 'خروج',
  create: 'ایجاد',
  update: 'ویرایش',
  delete: 'حذف',
}

const ACTION_STYLE: Record<string, string> = {
  login: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  logout: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  create: 'bg-brand-100 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300',
  update: 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  delete: 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
}

type RoleKey = keyof typeof ROLE_BADGE

const PAGE_SIZE = 50

function formatTehranClockFallback(iso: string): { date: string; time: string } {
  try {
    const d = new Date(iso)
    const date = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d)
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d)
    return { date, time }
  } catch {
    return { date: iso, time: '' }
  }
}

function relativeTimeFa(iso: string): string {
  try {
    const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
    if (diffSec < 60) return 'لحظاتی پیش'
    const mins = Math.floor(diffSec / 60)
    if (mins < 60) return `${formatNumber(mins)} دقیقه پیش`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${formatNumber(hrs)} ساعت پیش`
    const days = Math.floor(hrs / 24)
    if (days < 30) return `${formatNumber(days)} روز پیش`
    return ''
  } catch {
    return ''
  }
}

function renderVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export default function ActivityLog() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.is_superuser
  const canView = Boolean(isAdmin || hasPerm(user?.permissions, 'activity.view'))

  const [logs, setLogs] = useState<ActivityLogEntry[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [action, setAction] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [expandedId, setExpandedId] = useState<number | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q.trim())
      setPage(1)
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  const load = useCallback(() => {
    if (!canView) return
    setLoading(true)
    const params: Record<string, string | number> = { page, page_size: PAGE_SIZE }
    if (action) params.action = action
    if (debouncedQ) params.search = debouncedQ
    if (dateFrom) params.date_from = dateFrom
    if (dateTo) params.date_to = dateTo

    api
      .get('/activity-logs/', { params })
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : (res.data?.results ?? [])
        setLogs(list)
        setTotalCount(typeof res.data?.count === 'number' ? res.data.count : list.length)
        setError(null)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [canView, page, action, debouncedQ, dateFrom, dateTo])

  useEffect(() => {
    if (canView) load()
  }, [canView, load])

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  const resetFilters = () => {
    setQ('')
    setDebouncedQ('')
    setAction('')
    setDateFrom('')
    setDateTo('')
    setPage(1)
  }

  const exportCsv = () => {
    const headers = ['تاریخ', 'ساعت (تهران)', 'کاربر', 'نام کامل', 'نقش', 'عملیات', 'بخش', 'مورد', 'شرح', 'کارخانه', 'آی‌پی', 'دستگاه']
    const rows = logs.map((l) => {
      const fb = formatTehranClockFallback(l.timestamp)
      return [
        l.date_jalali || fb.date,
        l.time_tehran || fb.time,
        l.username || '',
        l.full_name || '',
        ROLE_LABELS[(l.role as RoleKey) || 'operator'] || l.role || '',
        ACTION_LABELS[l.action] || l.action,
        l.model_name || '',
        l.object_repr || '',
        l.description || '',
        l.factory_name || 'همه',
        l.ip || '',
        l.device_label || '',
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',')
    })
    const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `activity_logs_page_${page}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!canView) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-10 w-10" />}
        title="دسترسی غیرمجاز"
        description="شما مجوز مشاهده لاگ فعالیت‌های سامانه را ندارید."
      />
    )
  }

  return (
    <div className="animate-fade-in space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink-900 dark:text-slate-100">لاگ فعالیت کاربران</h1>
          <p className="text-xs text-ink-500 dark:text-slate-400">
            ثبت دقیق عملیات، تغییرات فیلدها، آی‌پی و دستگاه به وقت تهران ({formatNumber(totalCount)} رویداد)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="btn-secondary !h-9 !px-3 text-xs font-bold inline-flex items-center gap-1.5"
            title="بروزرسانی لیست"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>بروزرسانی</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!logs.length}
            className="btn-ghost !h-9 !px-3 text-xs font-bold inline-flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            title="دانلود صفحه فعلی به صورت CSV"
          >
            <Download className="h-3.5 w-3.5" />
            <span>خروجی CSV</span>
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <label className="label">جستجو</label>
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              className="input pr-9"
              placeholder="نام کاربری، شرح، بخش، آی‌پی..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>
        <div className="lg:col-span-2">
          <label className="label">نوع عملیات</label>
          <select
            className="input"
            value={action}
            onChange={(e) => {
              setAction(e.target.value)
              setPage(1)
            }}
          >
            <option value="">همه</option>
            <option value="create">ایجاد</option>
            <option value="update">ویرایش</option>
            <option value="delete">حذف</option>
            <option value="login">ورود</option>
            <option value="logout">خروج</option>
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="label">از تاریخ</label>
          <JalaliDateInput
            value={dateFrom}
            onChange={(iso) => {
              setDateFrom(iso)
              setPage(1)
            }}
          />
        </div>
        <div className="lg:col-span-2">
          <label className="label">تا تاریخ</label>
          <JalaliDateInput
            value={dateTo}
            onChange={(iso) => {
              setDateTo(iso)
              setPage(1)
            }}
          />
        </div>
        <div className="flex items-end lg:col-span-2">
          <button type="button" className="btn-ghost w-full justify-center" onClick={resetFilters}>
            <X className="h-4 w-4" /> پاک کردن فیلترها
          </button>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-10 w-10" />}
          title="رویدادی یافت نشد"
          description="هنوز فعالیتی ثبت نشده یا با فیلترهای انتخابی هم‌خوانی ندارد."
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/60 text-right text-xs text-ink-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="w-8 px-2 py-3" />
                  <th className="whitespace-nowrap px-3 py-3 font-semibold">تاریخ و ساعت (تهران)</th>
                  <th className="px-3 py-3 font-semibold">کاربر</th>
                  <th className="px-3 py-3 font-semibold">عملیات</th>
                  <th className="px-3 py-3 font-semibold">بخش</th>
                  <th className="px-3 py-3 font-semibold">شرح رویداد</th>
                  <th className="px-3 py-3 font-semibold">آی‌پی / دستگاه</th>
                  <th className="px-3 py-3 font-semibold">کارخانه</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 dark:divide-slate-700">
                {logs.map((l) => {
                  const fb = formatTehranClockFallback(l.timestamp)
                  const dateTxt = l.date_jalali || fb.date
                  const timeTxt = l.time_tehran || fb.time
                  const rel = relativeTimeFa(l.timestamp)
                  const isOpen = expandedId === l.id
                  const changes = Array.isArray(l.details?.changes) ? l.details!.changes! : []
                  const inputsObj = l.details?.inputs && typeof l.details.inputs === 'object' ? l.details.inputs : null
                  const hasRichDetails =
                    changes.length > 0 ||
                    Boolean(inputsObj && Object.keys(inputsObj).length > 0) ||
                    Boolean(l.description) ||
                    Boolean(l.ip) ||
                    Boolean(l.device_label)

                  return (
                    <Fragment key={l.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : l.id)}
                        className={`cursor-pointer transition ${
                          isOpen
                            ? 'bg-brand-50/50 dark:bg-brand-950/20'
                            : 'hover:bg-ink-50/50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="px-2 py-3 text-center text-slate-400">
                          {hasRichDetails && (
                            <ChevronDown
                              className={`mx-auto h-3.5 w-3.5 transition ${isOpen ? 'rotate-180 text-brand-600' : ''}`}
                            />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex items-center gap-1.5 font-mono text-xs font-extrabold text-ink-900 dark:text-slate-100" dir="ltr">
                            <Clock className="h-3 w-3 text-brand-600 dark:text-brand-400" />
                            <span>{timeTxt}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-500 dark:text-slate-400">
                            {dateTxt}
                            {l.weekday_fa ? ` · ${l.weekday_fa}` : ''}
                            {rel ? <span className="mr-1.5 text-[10px] text-slate-400">({rel})</span> : null}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-ink-800 dark:text-slate-100">
                            {l.full_name || l.username || 'نامشخص'}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            {l.full_name && l.username && (
                              <span className="font-mono text-[10px] text-slate-400">{l.username}</span>
                            )}
                            <span className={`badge !px-1.5 !py-0 text-[10px] ${ROLE_BADGE[(l.role as RoleKey) || 'operator']}`}>
                              {ROLE_LABELS[(l.role as RoleKey) || 'operator']}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <span className={`badge ${ACTION_STYLE[l.action] || 'bg-ink-100 text-ink-600'}`}>
                            {ACTION_LABELS[l.action] || l.action}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="font-semibold text-ink-700 dark:text-slate-200">{l.model_name || '—'}</div>
                          {l.object_repr && (
                            <div className="max-w-[160px] truncate text-[11px] text-slate-400" title={l.object_repr}>
                              {l.object_repr}
                            </div>
                          )}
                        </td>
                        <td className="max-w-[320px] px-3 py-3 text-xs text-ink-700 dark:text-slate-300">
                          <div className="line-clamp-2">{l.description || l.object_repr || '—'}</div>
                          {changes.length > 0 && (
                            <span className="mt-1 inline-block rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                              {formatNumber(changes.length)} تغییر ثبت‌شده
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-[11px] text-ink-500 dark:text-slate-400">
                          <div className="font-mono font-semibold text-ink-700 dark:text-slate-300" dir="ltr">
                            {l.ip || '—'}
                          </div>
                          {l.device_label && (
                            <div className="mt-0.5 text-[10px] text-slate-400">{l.device_label}</div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-ink-500 dark:text-slate-400">
                          {l.factory_name || 'همه'}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/80 dark:bg-slate-900/60">
                          <td colSpan={8} className="px-4 py-3">
                            <div className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                                <div className="font-bold text-ink-900 dark:text-slate-100">
                                  {l.description || l.object_repr || 'جزئیات رویداد'}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                  {l.timestamp_jalali && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                                      <Clock className="h-3 w-3" /> {l.timestamp_jalali}
                                    </span>
                                  )}
                                  {l.ip && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono dark:bg-slate-800" dir="ltr">
                                      <Globe className="h-3 w-3" /> {l.ip}
                                    </span>
                                  )}
                                  {l.device_label && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                                      <Monitor className="h-3 w-3" /> {l.device_label}
                                    </span>
                                  )}
                                  {l.details?.method && l.details?.path && (
                                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] dark:bg-slate-800" dir="ltr">
                                      {l.details.method} {l.details.path}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {changes.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-extrabold text-ink-700 dark:text-slate-300">
                                    تغییرات اعمال‌شده:
                                  </div>
                                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                                    <table className="w-full text-right text-xs">
                                      <thead className="bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                        <tr>
                                          <th className="px-3 py-1.5 font-bold">فیلد</th>
                                          <th className="px-3 py-1.5 font-bold">مقدار قبلی</th>
                                          <th className="w-6 px-1 py-1.5" />
                                          <th className="px-3 py-1.5 font-bold">مقدار جدید</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {changes.map((c, idx) => (
                                          <tr key={idx}>
                                            <td className="px-3 py-1.5 font-bold text-ink-800 dark:text-slate-200">{c.field}</td>
                                            <td className="px-3 py-1.5 text-rose-600 line-through dark:text-rose-400">{renderVal(c.old)}</td>
                                            <td className="px-1 py-1.5 text-center text-slate-400">
                                              <ArrowLeft className="mx-auto h-3 w-3" />
                                            </td>
                                            <td className="px-3 py-1.5 font-bold text-emerald-700 dark:text-emerald-300">{renderVal(c.new)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {inputsObj && Object.keys(inputsObj).length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-extrabold text-ink-700 dark:text-slate-300">
                                    مقادیر ثبت‌شده:
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {Object.entries(inputsObj).map(([k, v]) => (
                                      <span
                                        key={k}
                                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                                      >
                                        <span className="text-slate-500 dark:text-slate-400">{k}: </span>
                                        <span className="font-bold text-ink-900 dark:text-slate-100">{renderVal(v)}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
              <span className="text-xs text-slate-500">
                نمایش {formatNumber((page - 1) * PAGE_SIZE + 1)} تا {formatNumber(Math.min(page * PAGE_SIZE, totalCount))} از{' '}
                {formatNumber(totalCount)} رویداد
              </span>
              <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
