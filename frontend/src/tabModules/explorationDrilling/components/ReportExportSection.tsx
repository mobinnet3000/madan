import { useCallback, useEffect, useState } from 'react'
import { Download, FileBarChart, RefreshCw } from 'lucide-react'
import { getExplorationFlexibleReport } from '../../../api/explorationDrilling'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { FORMATS, exportData, type ExportFormat } from '../../../utils/exports'
import type { DrillingFilterState, ExplorationBootstrap } from '../types'
import { DrillingFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function ReportExportSection({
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
  const { notify } = useToast()
  const [selectedIndicators, setSelectedIndicators] = useState<string[]>(
    () => bootstrap.choices.report_indicators.map((i) => i.key),
  )
  const [reportData, setReportData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getExplorationFlexibleReport(tabId, {
        ...filters,
        indicators: selectedIndicators.join(','),
      })
      setReportData(res)
    } catch (e: any) {
      setError(e?.message || 'خطا در تولید گزارش')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters, selectedIndicators])

  useEffect(() => {
    load()
  }, [load])

  const toggleIndicator = (key: string) => {
    setSelectedIndicators((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key],
    )
  }

  const handleExport = async (format: ExportFormat) => {
    if (!reportData?.rows?.length) {
      notify('ردیفی برای خروجی گرفتن وجود ندارد', 'error')
      return
    }
    setExporting(true)
    try {
      const rows = reportData.rows.map((r: any) => {
        const out: Record<string, string | number> = {
          'تاریخ': r.date_jalali,
          'شیفت': r.shift,
          'پروژه': `${r.project_code} - ${r.project_name}`,
          'گمانه': r.hole_code,
          'دستگاه': r.equipment_code,
          'پیمانکار': r.contractor,
          'اپراتور': r.operator,
          'عمق شروع': r.start_depth,
          'عمق پایان': r.end_depth,
        }
        if (selectedIndicators.includes('drilled_meters')) out['متراژ (متر)'] = r.drilled_meters ?? ''
        if (selectedIndicators.includes('drilling_rate')) out['نرخ حفاری (م/س)'] = r.drilling_rate ?? ''
        if (selectedIndicators.includes('time_utilization_pct')) out['بهره‌وری (٪)'] = r.time_utilization_pct ?? ''
        if (selectedIndicators.includes('downtime_hours')) out['توقف (ساعت)'] = r.downtime_hours ?? ''
        if (selectedIndicators.includes('core_recovery_pct')) out['CR (%)'] = r.core_recovery_pct ?? ''
        if (selectedIndicators.includes('rqd_pct')) out['میانگین RQD گمانه (%)'] = r.rqd_pct ?? ''
        if (selectedIndicators.includes('total_cost')) out['هزینه گمانه'] = r.total_cost ?? ''
        if (selectedIndicators.includes('cost_per_meter')) out['هزینه/متر'] = r.cost_per_meter ?? ''
        out['وضعیت'] = r.status
        return out
      })

      await exportData(rows, {
        fileName: `exploration-drilling-report-${tabId}`,
        title: `گزارش تحلیلی ${bootstrap.tab.name}`,
        factoryName: bootstrap.tab.factory_name,
        dateFrom: filters.date_from || undefined,
        dateTo: filters.date_to || undefined,
        format,
      })
      notify(`خروجی ${format.toUpperCase()} با موفقیت آماده شد`)
    } catch (e: any) {
      notify(e?.message || 'خطا در خروجی گزارش', 'error')
    } finally {
      setExporting(false)
    }
  }

  const k = reportData?.kpis
  const currency = reportData?.currency || 'تومان'

  return (
    <div className="space-y-5">
      <DrillingFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity={false} />

      {/* انتخاب شاخص‌های عملکرد و دکمه‌های خروجی */}
      <div className="card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileBarChart className="h-4 w-4 text-[#c92127]" />
            <h3 className="text-sm font-extrabold">انتخاب شاخص‌های عملکرد در گزارش</h3>
          </div>
          <button type="button" className="btn-ghost text-xs" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> به‌روزرسانی گزارش
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {bootstrap.choices.report_indicators.map((ind) => {
            const active = selectedIndicators.includes(ind.key)
            return (
              <button
                key={ind.key}
                type="button"
                onClick={() => toggleIndicator(ind.key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                    : 'border border-[#e4ddd2] bg-white text-slate-600 hover:bg-[#fae8ce]/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {active ? '✓ ' : ''}{ind.label}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#e4ddd2]/80 pt-3 dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
            <Download className="h-3.5 w-3.5" /> خروجی گزارش:
          </span>
          {FORMATS.map((fmt) => (
            <button
              key={fmt.value}
              type="button"
              disabled={exporting || !reportData?.rows?.length}
              className="btn-secondary !h-8 !px-3 text-xs"
              onClick={() => handleExport(fmt.value)}
            >
              {fmt.label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !reportData ? (
        <Loading label="در حال تولید گزارش تحلیلی..." />
      ) : k ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="کل متراژ حفاری‌شده" value={fmtNum(k.total_drilled_meters)} unit="متر" tone="emerald" />
            <KpiCard label="میانگین نرخ حفاری" value={fmtNum(k.avg_drilling_rate, 3)} unit="م/س" tone="sky" />
            <KpiCard label="کل توقف" value={fmtNum(k.total_downtime_hours)} unit="ساعت" tone="rose" />
            <KpiCard label="کل هزینه" value={fmtMoney(k.total_drilling_cost, currency)} tone="amber" />
          </div>

          <div className="card p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">پیش‌نمایش جدول گزارش ({reportData.rows_count} ردیف)</h3>
            </div>
            {reportData.rows?.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ</th>
                      <th className="px-2 py-2">شیفت</th>
                      <th className="px-2 py-2">پروژه / گمانه</th>
                      <th className="px-2 py-2">دستگاه</th>
                      <th className="px-2 py-2">پیمانکار</th>
                      {selectedIndicators.includes('drilled_meters') && <th className="px-2 py-2">متراژ (م)</th>}
                      {selectedIndicators.includes('drilling_rate') && <th className="px-2 py-2">نرخ (م/س)</th>}
                      {selectedIndicators.includes('time_utilization_pct') && <th className="px-2 py-2">بهره‌وری</th>}
                      {selectedIndicators.includes('downtime_hours') && <th className="px-2 py-2">توقف (س)</th>}
                      {selectedIndicators.includes('core_recovery_pct') && <th className="px-2 py-2">CR %</th>}
                      {selectedIndicators.includes('rqd_pct') && <th className="px-2 py-2">RQD %</th>}
                      {selectedIndicators.includes('total_cost') && <th className="px-2 py-2">هزینه گمانه</th>}
                      {selectedIndicators.includes('cost_per_meter') && <th className="px-2 py-2">هزینه/متر</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.rows.map((r: any) => (
                      <tr key={r.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{r.date_jalali}</td>
                        <td className="px-2 py-2">{r.shift}</td>
                        <td className="px-2 py-2 font-mono" dir="ltr">{r.project_code} / {r.hole_code}</td>
                        <td className="px-2 py-2">{r.equipment_code}</td>
                        <td className="px-2 py-2">{r.contractor}</td>
                        {selectedIndicators.includes('drilled_meters') && <td className="px-2 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(r.drilled_meters)}</td>}
                        {selectedIndicators.includes('drilling_rate') && <td className="px-2 py-2 tabular-nums">{fmtNum(r.drilling_rate, 3)}</td>}
                        {selectedIndicators.includes('time_utilization_pct') && <td className="px-2 py-2 tabular-nums">{r.time_utilization_pct !== null ? `${fmtNum(r.time_utilization_pct)}٪` : '—'}</td>}
                        {selectedIndicators.includes('downtime_hours') && <td className="px-2 py-2 tabular-nums text-rose-600">{fmtNum(r.downtime_hours)}</td>}
                        {selectedIndicators.includes('core_recovery_pct') && <td className="px-2 py-2 tabular-nums">{r.core_recovery_pct !== null ? `${fmtNum(r.core_recovery_pct)}٪` : '—'}</td>}
                        {selectedIndicators.includes('rqd_pct') && <td className="px-2 py-2 tabular-nums">{r.rqd_pct !== null && r.rqd_pct !== undefined ? `${fmtNum(r.rqd_pct)}٪` : '—'}</td>}
                        {selectedIndicators.includes('total_cost') && <td className="px-2 py-2 tabular-nums">{r.total_cost !== null && r.total_cost !== undefined ? fmtMoney(r.total_cost, currency) : '—'}</td>}
                        {selectedIndicators.includes('cost_per_meter') && <td className="px-2 py-2 tabular-nums">{r.cost_per_meter !== null && r.cost_per_meter !== undefined ? fmtMoney(r.cost_per_meter, currency) : '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="رکوردی مطابق فیلترهای انتخابی یافت نشد" />
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}
