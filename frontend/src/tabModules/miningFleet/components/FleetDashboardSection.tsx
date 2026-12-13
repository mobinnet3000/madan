import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Clock,
  Coins,
  Fuel,
  Gauge,
  Layers,
  Scale,
  Timer,
  Truck,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getFleetDashboard } from '../../../api/miningFleet'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import type { FleetBootstrap, FleetFilterState } from '../types'
import { FleetFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function FleetDashboardSection({
  tabId,
  bootstrap,
  filters,
  onFiltersChange,
}: {
  tabId: number
  bootstrap: FleetBootstrap
  filters: FleetFilterState
  onFiltersChange: (next: FleetFilterState) => void
}) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await getFleetDashboard(tabId, { ...filters }))
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری داشبورد مدیریت ناوگان')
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
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} />

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data ? (
        <Loading label="در حال محاسبه شاخص‌های ناوگان و چرخه حمل..." />
      ) : k ? (
        <>
          {/* ردیف ۱: جابه‌جایی مواد و نسبت باطله‌برداری */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="کل مواد جابه‌جاشده" value={fmtNum(k.total_material_moved)} unit="تن" sub={k.planned_tonnage > 0 ? `تحقق برنامه: ${fmtNum(k.plan_achievement_pct)}٪` : undefined} tone="emerald" icon={<Layers className="h-5 w-5" />} />
            <KpiCard label="تناژ ماده معدنی (Ore)" value={fmtNum(k.total_ore_tonnage)} unit="تن" sub={`کم‌عیار: ${fmtNum(k.low_grade_ore_tonnage)} تن`} tone="sky" icon={<Scale className="h-5 w-5" />} />
            <KpiCard label="تناژ باطله (Waste)" value={fmtNum(k.total_waste_tonnage)} unit="تن" tone="default" />
            <KpiCard label="نسبت باطله‌برداری (Stripping Ratio)" value={k.stripping_ratio !== null ? fmtNum(k.stripping_ratio, 3) : '—'} sub="باطله ÷ ماده معدنی" tone="amber" />
          </div>

          {/* ردیف ۲: وضعیت ناوگان، Availability، Utilization و توقفات */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="تجهیزات فعال ناوگان" value={`${fmtNum(k.active_equipment_units, 0)} / ${fmtNum(k.total_equipment_units, 0)}`} unit="دستگاه" tone="emerald" icon={<Truck className="h-5 w-5" />} />
            <KpiCard label="دسترس‌پذیری ناوگان (Availability)" value={k.fleet_availability_pct !== null ? `${fmtNum(k.fleet_availability_pct)}٪` : '—'} sub="(برنامه‌ای − توقف) ÷ برنامه‌ای" tone="sky" icon={<Gauge className="h-5 w-5" />} />
            <KpiCard label="بهره‌برداری مفید (Utilization)" value={k.fleet_utilization_pct !== null ? `${fmtNum(k.fleet_utilization_pct)}٪` : '—'} sub="کارکرد مفید ÷ برنامه‌ای (جدا از Availability)" tone="violet" icon={<Activity className="h-5 w-5" />} />
            <KpiCard label="مجموع توقف ناوگان" value={fmtNum(k.total_equipment_downtime)} unit="ساعت" tone="rose" icon={<Clock className="h-5 w-5" />} />
          </div>

          {/* ردیف ۳: چرخه حمل، بار، سوخت و هزینه */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="میانگین زمان چرخه حمل" value={k.avg_haulage_cycle_min !== null ? fmtNum(k.avg_haulage_cycle_min) : '—'} unit="دقیقه" tone="sky" icon={<Timer className="h-5 w-5" />} />
            <KpiCard label="میانگین بار هر سیکل (Payload)" value={k.avg_payload_ton !== null ? fmtNum(k.avg_payload_ton) : '—'} unit="تن" tone="emerald" />
            <KpiCard label="تعداد کل سیکل‌های حمل" value={fmtNum(k.total_hauling_cycles, 0)} unit="سیکل" />
            <KpiCard label="مصرف سوخت به ازای هر تن" value={k.fuel_per_ton !== null ? fmtNum(k.fuel_per_ton, 3) : '—'} unit="لیتر/تن" tone="amber" icon={<Fuel className="h-5 w-5" />} />
            <KpiCard label="هزینه استخراج هر تن" value={k.mining_cost_per_ton !== null ? fmtMoney(k.mining_cost_per_ton, currency) : '—'} sub={`کل هزینه: ${fmtMoney(k.total_operational_cost, currency)}`} tone="amber" icon={<Coins className="h-5 w-5" />} />
          </div>

          {/* هشدار گلوگاه‌های شناسایی‌شده */}
          {data.bottlenecks?.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 dark:border-rose-900/60 dark:bg-rose-950/30 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4" /> گلوگاه‌های عملیاتی شناسایی‌شده در چرخه حمل:
              </div>
              {data.bottlenecks.map((b: any, i: number) => (
                <div key={i} className="text-xs text-rose-900 dark:text-rose-200">
                  <b>{b.title}:</b> {b.detail}
                </div>
              ))}
            </div>
          )}

          {/* نمودارهای تعاملی */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">روند تاریخی تناژ جابه‌جاشده و ساعات توقف</h3>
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
                      <Bar yAxisId="left" dataKey="tonnage" name="تناژ (تن)" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="downtime_hours" name="توقف (ساعت)" stroke="#e11d48" strokeWidth={2.5} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="داده‌ای در بازه انتخابی ثبت نشده است" description="با ثبت گزارش‌های روزانه تجهیزات و چرخه‌های حمل، نمودارها به‌صورت خودکار رسم می‌شوند." />
              )}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">توزیع زمان مراحل ۶گانه چرخه بارگیری و حمل</h3>
              {data.stage_distribution?.some((s: any) => s.total_min > 0) ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.stage_distribution.filter((s: any) => s.total_min > 0)} dataKey="avg_min" nameKey="label" outerRadius={95} label={(e) => `${e.label} (${e.share_pct}%)`}>
                        {data.stage_distribution.filter((s: any) => s.total_min > 0).map((s: any, i: number) => (
                          <Cell key={i} fill={s.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="چرخه حملی ثبت نشده است" description="در تب «تحلیل چرخه حمل»، چرخه‌های ۶ مرحله‌ای را ثبت کنید." />
              )}
            </div>
          </div>

          {/* روند مقایسه‌ای Availability در برابر Utilization */}
          {data.trends?.length > 0 && (
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">مقایسه روند Availability (دسترس‌پذیری) در برابر Utilization (بهره‌برداری)</h3>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.trends}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="availability_pct" name="Availability (%)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="utilization_pct" name="Utilization (%)" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}
