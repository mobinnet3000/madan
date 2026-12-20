import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Eye,
  GitCompareArrows,
  Save,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  createBlastComparison,
  deleteBlastAnalysis,
  deleteBlastComparison,
  getBlastTrends,
  listBlastAnalyses,
  listBlastComparisons,
} from '../../../api/blastOptimization'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import type {
  BlastBootstrap,
  FragmentationAnalysisBrief,
  FragmentationComparisonItem,
  HistoricalTrendPoint,
} from '../types'
import { StatusBadge, fmtNum } from './SharedUi'

export default function HistoryComparisonSection({
  tabId,
  bootstrap,
  onSelectAnalysis,
}: {
  tabId: number
  bootstrap: BlastBootstrap
  onSelectAnalysis: (analysisId: number) => void
}) {
  const { notify } = useToast()
  const [analyses, setAnalyses] = useState<FragmentationAnalysisBrief[]>([])
  const [trends, setTrends] = useState<HistoricalTrendPoint[]>([])
  const [comparisons, setComparisons] = useState<FragmentationComparisonItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // فیلترها و جستجو
  const [search, setSearch] = useState('')
  const [bench, setBench] = useState('')
  const [qualityFilter, setQualityFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [sort, setSort] = useState('-analysis_date')

  // انتخاب چندتحلیلی برای مقایسه
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [compTitle, setCompTitle] = useState('')
  const [compNotes, setCompNotes] = useState('')
  const [savingComp, setSavingComp] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [page, tr, comps] = await Promise.all([
        listBlastAnalyses(tabId, {
          search,
          bench,
          quality_status: qualityFilter,
          date_from: dateFrom,
          date_to: dateTo,
          sort,
        }),
        getBlastTrends(tabId, { bench, date_from: dateFrom, date_to: dateTo }),
        listBlastComparisons(tabId),
      ])
      setAnalyses(page.results)
      setTrends(tr.points)
      setComparisons(comps)
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری آرشیو و روندهای تاریخی')
    } finally {
      setLoading(false)
    }
  }, [tabId, search, bench, qualityFilter, dateFrom, dateTo, sort])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const comparedAnalyses = useMemo(
    () => analyses.filter((a) => selectedIds.includes(a.id)),
    [analyses, selectedIds],
  )

  const handleSaveComparison = async () => {
    if (selectedIds.length < 2) {
      notify('برای ذخیره مقایسه حداقل ۲ تحلیل را انتخاب کنید.', 'error')
      return
    }
    if (!compTitle.trim()) {
      notify('عنوان مقایسه الزامی است.', 'error')
      return
    }
    setSavingComp(true)
    try {
      await createBlastComparison(tabId, {
        title: compTitle.trim(),
        notes: compNotes.trim(),
        analyses: selectedIds,
      })
      setCompTitle('')
      setCompNotes('')
      notify('مقایسه تاریخی با موفقیت ذخیره شد.')
      loadAll()
    } catch (e: any) {
      notify(e?.message || 'خطا در ذخیره مقایسه', 'error')
    } finally {
      setSavingComp(false)
    }
  }

  const handleDeleteAnalysis = async (id: number, title: string) => {
    if (!window.confirm(`آیا از حذف تحلیل «${title}» مطمئن هستید؟`)) return
    try {
      await deleteBlastAnalysis(id)
      setSelectedIds((prev) => prev.filter((x) => x !== id))
      notify('تحلیل حذف شد.')
      loadAll()
    } catch (e: any) {
      notify(e?.message || 'خطا در حذف تحلیل', 'error')
    }
  }

  return (
    <div className="space-y-5">
      {/* نوار فیلترها و جستجو */}
      <div className="card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="label">جستجو</label>
            <div className="relative">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                className="input !pr-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو..."
              />
            </div>
          </div>
          <div>
            <label className="label">پله / محدوده</label>
            <input
              className="input"
              value={bench}
              onChange={(e) => setBench(e.target.value)}
            />
          </div>
          <div>
            <label className="label">کیفیت تحلیل</label>
            <select className="input" value={qualityFilter} onChange={(e) => setQualityFilter(e.target.value)}>
              <option value="">همه وضعیت‌ها</option>
              {bootstrap.choices.quality_statuses.map((q) => (
                <option key={q.value} value={q.value}>{q.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">از تاریخ</label>
            <JalaliDateInput value={dateFrom} onChange={setDateFrom} />
          </div>
          <div>
            <label className="label">تا تاریخ</label>
            <JalaliDateInput value={dateTo} onChange={setDateTo} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ddd2]/70 pt-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-bold text-slate-500">مرتب‌سازی:</span>
            <select className="input !h-8 !w-auto text-xs" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="-analysis_date">جدیدترین تاریخ</option>
              <option value="analysis_date">قدیمی‌ترین تاریخ</option>
              <option value="-d80_mm">بیشترین D80</option>
              <option value="d80_mm">کمترین D80</option>
              <option value="-quality_score">بالاترین کیفیت تحلیل</option>
              <option value="-fragment_count">بیشترین تعداد قطعات</option>
            </select>
          </div>
          {(search || bench || qualityFilter || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setBench('')
                setQualityFilter('')
                setDateFrom('')
                setDateTo('')
              }}
              className="btn-ghost !h-8 text-xs"
            >
              پاک کردن فیلترها
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAll} />}

      {/* نمودارهای روند تاریخی (D80, D50, D90, Coarse %, Quality) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="card p-4">
          <div className="mb-3 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#c92127]" />
            <h3 className="text-sm font-extrabold">روند شاخص‌های D50، D80 و D90</h3>
          </div>
          {trends.length ? (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trends}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="date_jalali" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} unit=" mm" />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="d90_mm" name="D90 (mm)" stroke="#e11d48" strokeWidth={2} />
                  <Line type="monotone" dataKey="d80_mm" name="D80 (mm)" stroke="#f59e0b" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="d50_mm" name="D50 (mm)" stroke="#10b981" strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="داده‌ای ثبت نشده است" />
          )}
        </div>

        <div className="card p-4">
          <div className="mb-3 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-sky-600" />
            <h3 className="text-sm font-extrabold">روند درشت‌دانه و کیفیت</h3>
          </div>
          {trends.length ? (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trends}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="date_jalali" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="coarse_pct" name="درشت‌دانه (%)" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Line type="monotone" dataKey="quality_score" name="کیفیت (0-100)" stroke="#0ea5e9" strokeWidth={2.5} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="داده‌ای ثبت نشده است" />
          )}
        </div>
      </div>

      {/* پنل مقایسه چندتحلیلی انتخاب‌شده */}
      {comparedAnalyses.length >= 2 && (
        <div className="card border-[#efa73f] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitCompareArrows className="h-5 w-5 text-[#c92127]" />
              <h3 className="text-sm font-black">مقایسه {comparedAnalyses.length} تحلیل انتخاب‌شده</h3>
            </div>
            <button type="button" className="btn-ghost !h-8 text-xs" onClick={() => setSelectedIds([])}>
              لغو انتخاب‌ها
            </button>
          </div>

          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparedAnalyses}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="title" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} unit=" mm" />
                <Tooltip />
                <Legend />
                <Bar dataKey="d50_mm" name="D50 (mm)" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="d80_mm" name="D80 (mm)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="d90_mm" name="D90 (mm)" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700">
                  <th className="px-3 py-2">عنوان تحلیل</th>
                  <th className="px-3 py-2">تاریخ</th>
                  <th className="px-3 py-2">پله</th>
                  <th className="px-3 py-2">مدل</th>
                  <th className="px-3 py-2">D50 (mm)</th>
                  <th className="px-3 py-2">D80 (mm)</th>
                  <th className="px-3 py-2">D90 (mm)</th>
                  <th className="px-3 py-2">درشت‌دانه %</th>
                  <th className="px-3 py-2">کیفیت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
                {comparedAnalyses.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 font-bold">{a.title}</td>
                    <td className="px-3 py-2">{a.date_jalali}</td>
                    <td className="px-3 py-2">{a.mining_area_bench || '—'}</td>
                    <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">{a.selected_model_id}</td>
                    <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(a.d50_mm)}</td>
                    <td className="px-3 py-2 font-black tabular-nums" dir="ltr">{fmtNum(a.d80_mm)}</td>
                    <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(a.d90_mm)}</td>
                    <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(a.coarse_pct)}%</td>
                    <td className="px-3 py-2"><StatusBadge status={a.quality_status} label={fmtNum(a.quality_score, 0)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-[#e4ddd2]/80 pt-3 sm:grid-cols-3 dark:border-slate-800">
            <input
              className="input text-xs"
              placeholder="عنوان مقایسه"
              value={compTitle}
              onChange={(e) => setCompTitle(e.target.value)}
            />
            <input
              className="input text-xs"
              placeholder="یادداشت"
              value={compNotes}
              onChange={(e) => setCompNotes(e.target.value)}
            />
            <button type="button" disabled={savingComp} className="btn-primary justify-center text-xs" onClick={handleSaveComparison}>
              <Save className="h-3.5 w-3.5" /> ذخیره مقایسه
            </button>
          </div>
        </div>
      )}

      {/* جدول آرشیو تمام تحلیل‌ها */}
      <div className="card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black">آرشیو تحلیل‌ها ({fmtNum(analyses.length, 0)})</h3>
        </div>

        {loading && !analyses.length ? (
          <Loading label="در حال بارگذاری..." />
        ) : !analyses.length ? (
          <EmptyState title="تحلیلی ثبت نشده است" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700">
                  <th className="px-2 py-2 text-center">مقایسه</th>
                  <th className="px-3 py-2">عنوان تحلیل</th>
                  <th className="px-3 py-2">تاریخ</th>
                  <th className="px-3 py-2">پله / کد انفجار</th>
                  <th className="px-3 py-2">شیء مرجع</th>
                  <th className="px-3 py-2">مدل AI</th>
                  <th className="px-3 py-2">D50 / D80 (mm)</th>
                  <th className="px-3 py-2">قطعات</th>
                  <th className="px-3 py-2">وضعیت / کیفیت</th>
                  <th className="px-3 py-2">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
                {analyses.map((a) => (
                  <tr key={a.id} className="hover:bg-[#fae8ce]/25 dark:hover:bg-slate-800/40">
                    <td className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(a.id)}
                        onChange={() => toggleSelect(a.id)}
                        className="h-4 w-4 rounded accent-[#c92127]"
                      />
                    </td>
                    <td className="px-3 py-2 font-bold text-[#0f1821] dark:text-white">{a.title}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{a.date_jalali}</td>
                    <td className="px-3 py-2">
                      <div>{a.mining_area_bench || '—'}</div>
                      {a.blast_code && <div className="text-[10px] text-slate-400">{a.blast_code}</div>}
                    </td>
                    <td className="px-3 py-2 text-[11px]">{a.reference_name}</td>
                    <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">{a.selected_model_id}</td>
                    <td className="px-3 py-2 font-bold tabular-nums whitespace-nowrap" dir="ltr">
                      {fmtNum(a.d50_mm)} / <span className="text-amber-700 dark:text-amber-400">{fmtNum(a.d80_mm)}</span>
                    </td>
                    <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(a.fragment_count, 0)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge status={a.processing_status} label={a.processing_status_label} />
                        {a.processing_status === 'completed' && (
                          <StatusBadge status={a.quality_status} label={`${fmtNum(a.quality_score, 0)}/۱۰۰`} />
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectAnalysis(a.id)}
                          className="btn-ghost !h-7 !px-2 text-[11px]"
                        >
                          <Eye className="h-3.5 w-3.5" /> مشاهده
                        </button>
                        {bootstrap.capabilities.can_delete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAnalysis(a.id, a.title)}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* مقایسه‌های ذخیره‌شده قبلی */}
      {comparisons.length > 0 && (
        <div className="card p-5 space-y-3">
          <h3 className="text-sm font-black">مقایسه‌های ذخیره‌شده ({comparisons.length})</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {comparisons.map((c) => (
              <div key={c.id} className="rounded-xl border border-[#e4ddd2] p-3.5 dark:border-slate-700">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold">{c.title}</div>
                    {c.notes && <p className="mt-1 text-[11px] text-slate-500">{c.notes}</p>}
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(c.analyses)}
                      className="btn-ghost !h-7 !px-2 text-[11px]"
                    >
                      بارگذاری
                    </button>
                    {bootstrap.capabilities.can_delete && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteBlastComparison(c.id)
                          loadAll()
                        }}
                        className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.analyses_summary.map((a) => (
                    <span key={a.id} className="chip text-[10px]">
                      {a.title} (D80: {fmtNum(a.d80_mm)} mm)
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
