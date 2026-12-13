import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  BarChart3,
  Clock,
  Coins,
  Compass,
  Gauge,
  Layers,
  Target,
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
import { getExplorationDashboard } from '../../../api/explorationDrilling'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import type { DrillingFilterState, ExplorationBootstrap } from '../types'
import { DrillingFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function DashboardSection({
  tabId,
  bootstrap,
  filters,
  onFiltersChange,
}: {
  tabId: number
  bootstrap: ExplorationBootstrap
  filters: DrillingFilterState
  onFiltersChange: (next: DrillingFilterState) => void
}) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getExplorationDashboard(tabId, { ...filters })
      setData(res)
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری داشبورد مدیریت اکتشاف')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const k = data?.kpis
  const currency = data?.currency || 'تومان'

  return (
    <div className="space-y-5">
      <DrillingFilterBar
        bootstrap={bootstrap}
        filters={filters}
        onChange={onFiltersChange}
        showGranularity
        showHole
        showShift
        showDateRange
      />

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data ? (
        <Loading label="در حال محاسبه شاخص‌های مدیریتی حفاری اکتشافی..." />
      ) : k ? (
        <>
          {/* ردیف اول KPI — متراژ، پیشرفت و گمانه‌ها */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="کل متراژ حفاری‌شده"
              value={fmtNum(k.total_drilled_meters)}
              unit="متر"
              sub={`باقی‌مانده: ${fmtNum(k.remaining_drilling_meters)} متر`}
              tone="emerald"
              icon={<Target className="h-5 w-5" />}
            />
            <KpiCard
              label="متراژ برنامه‌ریزی‌شده"
              value={fmtNum(k.planned_drilling_meters)}
              unit="متر"
              sub={`پیشرفت کل: ${fmtNum(k.drilling_progress_pct)}٪`}
              tone="amber"
              icon={<Compass className="h-5 w-5" />}
            />
            <KpiCard
              label="درصد پیشرفت حفاری"
              value={`${fmtNum(k.drilling_progress_pct)}٪`}
              sub={`${fmtNum(k.completed_drill_holes, 0)} تکمیل‌شده از ${fmtNum(k.planned_drill_holes, 0)} گمانه`}
              tone={Number(k.drilling_progress_pct) >= 75 ? 'emerald' : 'sky'}
              icon={<TrendingUp className="h-5 w-5" />}
            />
            <KpiCard
              label="تعداد گمانه‌های فعال"
              value={fmtNum(k.active_drill_holes, 0)}
              unit="گمانه"
              sub={`پروژه‌ها: ${fmtNum(k.total_projects, 0)} · در انتظار تأیید: ${fmtNum(k.pending_approval_count, 0)}`}
              tone="sky"
              icon={<Layers className="h-5 w-5" />}
            />
          </div>

          {/* ردیف دوم KPI — عملکرد ماشین‌آلات و توقفات */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="میانگین نرخ حفاری"
              value={fmtNum(k.avg_drilling_rate, 3)}
              unit="متر/ساعت"
              sub={`ساعات حفاری مفید: ${fmtNum(k.total_effective_hours)} ساعت`}
              tone="emerald"
              icon={<Gauge className="h-5 w-5" />}
            />
            <KpiCard
              label="بهره‌وری تجهیزات (Utilization)"
              value={k.equipment_utilization_pct !== null ? `${fmtNum(k.equipment_utilization_pct)}٪` : '—'}
              sub={`از ${fmtNum(k.total_scheduled_hours)} ساعت برنامه‌ای`}
              tone="violet"
              icon={<Activity className="h-5 w-5" />}
            />
            <KpiCard
              label="مجموع ساعات توقف"
              value={fmtNum(k.total_downtime_hours)}
              unit="ساعت"
              sub={`تعداد گزارش‌ها: ${fmtNum(k.reports_count, 0)}`}
              tone="rose"
              icon={<Clock className="h-5 w-5" />}
            />
            <KpiCard
              label="میانگین CR / RQD"
              value={`${k.avg_core_recovery_pct !== null ? fmtNum(k.avg_core_recovery_pct) + '٪' : '—'} / ${k.avg_rqd_pct !== null ? fmtNum(k.avg_rqd_pct) + '٪' : '—'}`}
              sub={`کیفیت RQD: ${k.avg_rqd_quality_class || 'نامشخص'}`}
              tone="sky"
              icon={<BarChart3 className="h-5 w-5" />}
            />
          </div>

          {/* ردیف سوم KPI — هزینه‌ها و انحراف بودجه */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <KpiCard
              label="کل هزینه حفاری"
              value={fmtMoney(k.total_drilling_cost, currency)}
              sub={`بودجه برنامه‌ای: ${fmtMoney(k.planned_budget, currency)}`}
              tone="amber"
              icon={<Coins className="h-5 w-5" />}
            />
            <KpiCard
              label="میانگین هزینه هر متر حفاری"
              value={k.avg_cost_per_meter !== null ? fmtMoney(k.avg_cost_per_meter, currency) : '—'}
              sub="مجموع هزینه واقعی تقسیم بر متراژ حفاری‌شده"
              tone="default"
              icon={<Coins className="h-5 w-5" />}
            />
            <KpiCard
              label="انحراف بودجه (واقعی − برنامه‌ای)"
              value={k.budget_variance !== null ? fmtMoney(k.budget_variance, currency) : '—'}
              sub={
                k.budget_variance === null
                  ? 'بودجه برنامه‌ای ثبت نشده است'
                  : k.budget_variance > 0
                    ? 'افزایش هزینه نسبت به بودجه'
                    : 'صرفه‌جویی نسبت به بودجه'
              }
              tone={k.budget_variance !== null && k.budget_variance > 0 ? 'rose' : 'emerald'}
              icon={<TrendingUp className="h-5 w-5" />}
            />
          </div>

          {/* نمودارهای تعاملی */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* روند متراژ و ساعات توقف در طول زمان */}
            <div className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#0f1821] dark:text-white">
                  روند تاریخی متراژ حفاری و ساعات توقف
                </h3>
                <span className="chip">{data.trends?.length ?? 0} دوره</span>
              </div>
              {data.trends?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.trends}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar yAxisId="left" dataKey="drilled_meters" name="متراژ حفاری (متر)" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="downtime_hours" name="توقف (ساعت)" stroke="#e11d48" strokeWidth={2.5} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="داده روندی در این بازه وجود ندارد" description="با ثبت گزارش‌های روزانه حفاری، نمودار روند تاریخی به‌صورت خودکار رسم می‌شود." />
              )}
            </div>

            {/* مقایسه برنامه‌ای در برابر واقعی پروژه‌ها */}
            <div className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#0f1821] dark:text-white">
                  مقایسه متراژ برنامه‌ای در برابر واقعی (پروژه‌ها)
                </h3>
                <span className="chip">{data.by_project?.length ?? 0} پروژه</span>
              </div>
              {data.by_project?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.by_project}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="project_code" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="planned_meters" name="برنامه‌ای (متر)" fill="#efa73f" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="actual_meters" name="واقعی (متر)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="پروژه‌ای ثبت نشده است" description="ابتدا در تب «پروژه‌ها و گمانه‌ها» پروژه اکتشافی تعریف کنید." />
              )}
            </div>
          </div>

          {/* جدول پیشرفت به تفکیک پیمانکار و دستگاه */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold text-[#0f1821] dark:text-white">
                پیشرفت حفاری به تفکیک پیمانکار
              </h3>
              {data.by_contractor?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                        <th className="px-2 py-2">پیمانکار</th>
                        <th className="px-2 py-2">گمانه‌ها</th>
                        <th className="px-2 py-2">برنامه‌ای (متر)</th>
                        <th className="px-2 py-2">انجام‌شده (متر)</th>
                        <th className="px-2 py-2">پیشرفت</th>
                        <th className="px-2 py-2">توقف (ساعت)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.by_contractor.map((c: any, idx: number) => (
                        <tr key={idx} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                          <td className="px-2 py-2 font-bold">{c.name}</td>
                          <td className="px-2 py-2 tabular-nums">{fmtNum(c.holes_count, 0)}</td>
                          <td className="px-2 py-2 tabular-nums">{fmtNum(c.planned_meters)}</td>
                          <td className="px-2 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(c.actual_meters)}</td>
                          <td className="px-2 py-2 tabular-nums">{fmtNum(c.completion_pct)}٪</td>
                          <td className="px-2 py-2 tabular-nums text-rose-600">{fmtNum(c.downtime_hours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-slate-400">داده‌ای ثبت نشده است.</p>
              )}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold text-[#0f1821] dark:text-white">
                عملکرد و پیشرفت به تفکیک دستگاه حفاری
              </h3>
              {data.by_equipment?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                        <th className="px-2 py-2">دستگاه</th>
                        <th className="px-2 py-2">متراژ (متر)</th>
                        <th className="px-2 py-2">نرخ (متر/ساعت)</th>
                        <th className="px-2 py-2">بهره‌وری</th>
                        <th className="px-2 py-2">توقف (ساعت)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.by_equipment.map((eq: any) => (
                        <tr key={eq.equipment_id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                          <td className="px-2 py-2 font-bold">{eq.code} — {eq.name}</td>
                          <td className="px-2 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(eq.drilled_meters)}</td>
                          <td className="px-2 py-2 tabular-nums">{fmtNum(eq.avg_drilling_rate, 3)}</td>
                          <td className="px-2 py-2 tabular-nums">{eq.utilization_pct !== null ? `${fmtNum(eq.utilization_pct)}٪` : '—'}</td>
                          <td className="px-2 py-2 tabular-nums text-rose-600">{fmtNum(eq.downtime_hours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-slate-400">داده‌ای ثبت نشده است.</p>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
