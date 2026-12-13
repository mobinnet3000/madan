import { useCallback, useEffect, useState } from 'react'
import { Download, FileBarChart, RefreshCw } from 'lucide-react'
import { getFleetFlexibleReport } from '../../../api/miningFleet'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { FORMATS, exportData, type ExportFormat } from '../../../utils/exports'
import type { FleetBootstrap, FleetFilterState } from '../types'
import { FleetFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function FleetReportSection({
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
  const { notify } = useToast()
  const [indicators, setIndicators] = useState<string[]>(() => bootstrap.choices.report_indicators.map((i) => i.key))
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await getFleetFlexibleReport(tabId, { ...filters, indicators: indicators.join(',') }))
    } catch (e: any) {
      setError(e?.message || 'خطا در تولید گزارش')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters, indicators])

  useEffect(() => {
    load()
  }, [load])

  const toggle = (k: string) =>
    setIndicators((prev) => (prev.includes(k) ? (prev.length > 1 ? prev.filter((x) => x !== k) : prev) : [...prev, k]))

  const doExport = async (format: ExportFormat) => {
    if (!data?.rows?.length) {
      notify('ردیفی برای خروجی گرفتن وجود ندارد', 'error')
      return
    }
    setExporting(true)
    try {
      const rows = data.rows.map((r: any) => {
        const out: Record<string, string | number> = {
          'تاریخ': r.date_jalali,
          'شیفت': r.shift,
          'تجهیز': `${r.equipment_code} - ${r.equipment_name}`,
          'دسته': r.equipment_category,
          'اپراتور': r.operator,
          'بارگیری': r.loading_point,
          'تخلیه': r.dumping_point,
          'ماده': r.material,
        }
        if (indicators.includes('transported_tonnage')) out['تناژ (تن)'] = r.transported_tonnage ?? ''
        if (indicators.includes('cycles_count')) out['سیکل'] = r.cycles_count ?? ''
        if (indicators.includes('avg_payload_ton')) out['میانگین بار'] = r.avg_payload_ton ?? ''
        if (indicators.includes('productivity_tph')) out['بهره‌وری (t/h)'] = r.productivity_tph ?? ''
        if (indicators.includes('availability_pct')) out['Availability (%)'] = r.availability_pct ?? ''
        if (indicators.includes('utilization_pct')) out['Utilization (%)'] = r.utilization_pct ?? ''
        if (indicators.includes('total_downtime_hours')) out['توقف (س)'] = r.total_downtime_hours ?? ''
        if (indicators.includes('fuel_consumption_liters')) out['سوخت (لیتر)'] = r.fuel_consumption_liters ?? ''
        if (indicators.includes('fuel_per_ton')) out['سوخت/تن'] = r.fuel_per_ton ?? ''
        out['منبع'] = r.data_source
        out['وضعیت'] = r.status
        return out
      })
      await exportData(rows, {
        fileName: `mining-fleet-report-${tabId}`,
        title: `گزارش تحلیلی ${bootstrap.tab.name}`,
        factoryName: bootstrap.tab.factory_name,
        dateFrom: filters.date_from || undefined,
        dateTo: filters.date_to || undefined,
        format,
      })
      notify(`خروجی ${format.toUpperCase()} آماده شد`)
    } catch (e: any) {
      notify(e?.message || 'خطا در خروجی', 'error')
    } finally {
      setExporting(false)
    }
  }

  const k = data?.kpis
  const currency = data?.currency || 'تومان'

  return (
    <div className="space-y-5">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity={false} />

      <div className="card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><FileBarChart className="h-4 w-4 text-[#c92127]" /><h3 className="text-sm font-extrabold">انتخاب شاخص‌های KPI در گزارش</h3></div>
          <button type="button" className="btn-ghost text-xs" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> بروزرسانی</button>
        </div>

        <div className="flex flex-wrap gap-2">
          {bootstrap.choices.report_indicators.map((ind) => {
            const on = indicators.includes(ind.key)
            return (
              <button
                key={ind.key}
                type="button"
                onClick={() => toggle(ind.key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  on ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]' : 'border border-[#e4ddd2] bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {on ? '✓ ' : ''}{ind.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#e4ddd2]/80 pt-3 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500"><Download className="h-3.5 w-3.5" /> خروجی گزارش:</span>
          {FORMATS.map((f) => (
            <button key={f.value} type="button" disabled={exporting || !data?.rows?.length} className="btn-secondary !h-8 !px-3 text-xs" onClick={() => doExport(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !data ? <Loading label="در حال تولید گزارش..." /> : k ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="کل جابه‌جایی" value={fmtNum(k.total_material_moved)} unit="تن" tone="emerald" />
            <KpiCard label="Availability / Utilization" value={`${fmtNum(k.fleet_availability_pct)}٪ / ${fmtNum(k.fleet_utilization_pct)}٪`} tone="sky" />
            <KpiCard label="میانگین چرخه حمل" value={k.avg_haulage_cycle_min != null ? `${fmtNum(k.avg_haulage_cycle_min)} د` : '—'} tone="violet" />
            <KpiCard label="هزینه هر تن" value={k.mining_cost_per_ton != null ? fmtMoney(k.mining_cost_per_ton, currency) : '—'} tone="amber" />
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">جدول گزارش ({data.rows_count} ردیف)</h3>
            {data.rows?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ</th>
                      <th className="px-2 py-2">شیفت</th>
                      <th className="px-2 py-2">تجهیز</th>
                      <th className="px-2 py-2">ماده</th>
                      {indicators.includes('transported_tonnage') && <th className="px-2 py-2">تناژ</th>}
                      {indicators.includes('cycles_count') && <th className="px-2 py-2">سیکل</th>}
                      {indicators.includes('productivity_tph') && <th className="px-2 py-2">t/h</th>}
                      {indicators.includes('availability_pct') && <th className="px-2 py-2">Avail %</th>}
                      {indicators.includes('utilization_pct') && <th className="px-2 py-2">Util %</th>}
                      {indicators.includes('total_downtime_hours') && <th className="px-2 py-2">توقف</th>}
                      {indicators.includes('fuel_consumption_liters') && <th className="px-2 py-2">سوخت</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r: any) => (
                      <tr key={r.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{r.date_jalali}</td>
                        <td className="px-2 py-2">{r.shift}</td>
                        <td className="px-2 py-2 font-mono" dir="ltr">{r.equipment_code}</td>
                        <td className="px-2 py-2">{r.material}</td>
                        {indicators.includes('transported_tonnage') && <td className="px-2 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(r.transported_tonnage)}</td>}
                        {indicators.includes('cycles_count') && <td className="px-2 py-2 tabular-nums">{fmtNum(r.cycles_count, 0)}</td>}
                        {indicators.includes('productivity_tph') && <td className="px-2 py-2 tabular-nums">{fmtNum(r.productivity_tph)}</td>}
                        {indicators.includes('availability_pct') && <td className="px-2 py-2 tabular-nums">{r.availability_pct != null ? `${fmtNum(r.availability_pct)}٪` : '—'}</td>}
                        {indicators.includes('utilization_pct') && <td className="px-2 py-2 tabular-nums">{r.utilization_pct != null ? `${fmtNum(r.utilization_pct)}٪` : '—'}</td>}
                        {indicators.includes('total_downtime_hours') && <td className="px-2 py-2 tabular-nums text-rose-600">{fmtNum(r.total_downtime_hours)}</td>}
                        {indicators.includes('fuel_consumption_liters') && <td className="px-2 py-2 tabular-nums">{fmtNum(r.fuel_consumption_liters)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title="رکوردی مطابق فیلترها یافت نشد" />}
          </div>
        </>
      ) : null}
    </div>
  )
}
