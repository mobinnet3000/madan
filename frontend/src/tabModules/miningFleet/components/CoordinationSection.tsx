import { useCallback, useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getFleetCoordinationAnalytics } from '../../../api/miningFleet'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import type { FleetBootstrap, FleetFilterState } from '../types'
import { FleetFilterBar, StatusPill, fmtNum } from './SharedUi'

export default function CoordinationSection({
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
      setData(await getFleetCoordinationAnalytics(tabId, { ...filters }))
    } catch (e: any) {
      setError(e?.message || 'خطا در تحلیل هماهنگی ناوگان')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="space-y-5">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity={false} showLocations={false} />
      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data ? (
        <Loading label="در حال ارزیابی هماهنگی بارگیری و حمل..." />
      ) : data ? (
        <>
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">هماهنگی تجهیزات بارگیری با دامپتراک‌های متصل و تعادل ظرفیت (Match Factor)</h3>
            {data.loaders?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2.5 py-2">تجهیز بارگیری</th>
                      <th className="px-2.5 py-2">کامیون‌های متصل</th>
                      <th className="px-2.5 py-2">تناژ جابه‌جاشده</th>
                      <th className="px-2.5 py-2">انتظار کامیون (د)</th>
                      <th className="px-2.5 py-2">بیکاری بارگیر (س)</th>
                      <th className="px-2.5 py-2">بهره‌برداری بارگیر</th>
                      <th className="px-2.5 py-2">نسبت ظرفیت (حمل/بارگیری)</th>
                      <th className="px-2.5 py-2">وضعیت تعادل</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.loaders.map((l: any) => (
                      <tr key={l.loader_id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-bold" dir="ltr">{l.code}</div>
                          <div className="text-[11px] text-slate-500">{l.name} ({l.location})</div>
                        </td>
                        <td className="px-2.5 py-2">
                          <b>{fmtNum(l.assigned_trucks_count, 0)}</b> دستگاه
                          {l.assigned_trucks?.length > 0 && (
                            <div className="text-[10px] text-slate-500">{l.assigned_trucks.map((t: any) => t.code).join('، ')}</div>
                          )}
                        </td>
                        <td className="px-2.5 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(l.transported_tonnage)} تن</td>
                        <td className="px-2.5 py-2 tabular-nums">{l.avg_truck_waiting_min != null ? `${fmtNum(l.avg_truck_waiting_min)} د` : '—'}</td>
                        <td className="px-2.5 py-2 tabular-nums text-amber-700">{fmtNum(l.loader_idle_hours)} س</td>
                        <td className="px-2.5 py-2 tabular-nums">{l.utilization_pct != null ? `${fmtNum(l.utilization_pct)}٪` : '—'}</td>
                        <td className="px-2.5 py-2 tabular-nums font-bold">{l.capacity_match_ratio != null ? fmtNum(l.capacity_match_ratio) : '—'}</td>
                        <td className="px-2.5 py-2"><StatusPill status={l.balance_status} label={l.balance_label} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="تجهیز بارگیری تعریف نشده است" description="بیل‌های مکانیکی، شاوله‌ها و لودرها را در تب «ناوگان و تجهیزات» ثبت کرده و دامپتراک‌ها را به آن‌ها متصل کنید." />
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">مقایسه بهره‌وری در محدوده‌های کاری مختلف</h3>
              {data.by_area?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.by_area}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="area" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="productivity_tph" name="بهره‌وری (تن/ساعت)" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="utilization_pct" name="بهره‌برداری (٪)" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="py-6 text-center text-xs text-slate-400">—</p>}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">مقایسه بهره‌وری بین شیفت‌ها</h3>
              {data.by_shift?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.by_shift}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="shift" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="productivity_tph" name="بهره‌وری (تن/ساعت)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="utilization_pct" name="بهره‌برداری (٪)" fill="#efa73f" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="py-6 text-center text-xs text-slate-400">—</p>}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
