import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Lock, Pencil, Plus, RotateCcw, Save, Trash2, XCircle } from 'lucide-react'
import {
  approveFleetDailyReport,
  createFleetDailyReport,
  deleteFleetDailyReport,
  listFleetDailyReports,
  rejectFleetDailyReport,
  reopenFleetDailyReport,
  updateFleetDailyReport,
} from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import Pagination from '../../../components/ui/Pagination'
import { EmptyState, ErrorBanner, TableSkeleton } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type { DailyEquipmentReport, FleetBootstrap, FleetFilterState } from '../types'
import { FleetFilterBar, StatusPill, fmtNum } from './SharedUi'

interface DtDraft {
  category: string
  duration_hours: string
  description: string
}

export default function DailyPerformanceSection({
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
  const caps = bootstrap.capabilities

  const [reports, setReports] = useState<DailyEquipmentReport[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DailyEquipmentReport | null>(null)
  const [saving, setSaving] = useState(false)
  const [dtRows, setDtRows] = useState<DtDraft[]>([])

  const [form, setForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    equipment: '',
    assigned_loader: '',
    operator_name: '',
    operating_location: '',
    loading_location: '',
    dumping_location: '',
    material_category: '',
    scheduled_hours: '12',
    actual_working_hours: '10',
    effective_operating_hours: '8.5',
    planned_maintenance_hours: '0.5',
    unplanned_downtime_hours: '1.5',
    downtime_reasons_summary: '',
    transported_tonnage: '0',
    cycles_count: '0',
    fuel_consumption_liters: '0',
    avg_loading_time_min: '',
    avg_truck_waiting_time_min: '',
    avg_loaded_haul_min: '',
    avg_empty_return_min: '',
    avg_queueing_min: '',
    avg_dumping_min: '',
    operational_notes: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listFleetDailyReports(tabId, { ...filters, page })
      setReports(res.results)
      setTotalCount(res.count)
    } catch (e: any) {
      setError(e?.message || 'خطا در دریافت گزارش‌های روزانه تجهیزات')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters, page])

  useEffect(() => {
    load()
  }, [load])

  const selectedEq = useMemo(
    () => bootstrap.equipments.find((e) => String(e.id) === form.equipment) || null,
    [bootstrap.equipments, form.equipment],
  )

  const live = useMemo(() => {
    const sched = Number(form.scheduled_hours) || 0
    const actual = Number(form.actual_working_hours) || 0
    const eff = Number(form.effective_operating_hours) || 0
    const pm = Number(form.planned_maintenance_hours) || 0
    const udt = Number(form.unplanned_downtime_hours) || 0
    const tons = Number(form.transported_tonnage) || 0
    const cyc = Number(form.cycles_count) || 0
    const fuel = Number(form.fuel_consumption_liters) || 0
    const totalDt = pm + udt
    const availability = sched > 0 ? Math.max(0, ((sched - totalDt) / sched) * 100) : null
    const utilization = sched > 0 ? (eff / sched) * 100 : null
    const avgPayload = cyc > 0 ? tons / cyc : null
    const prod = eff > 0 && tons > 0 ? tons / eff : null
    const fuelPerTon = tons > 0 && fuel > 0 ? fuel / tons : null

    const issues: string[] = []
    if (sched <= 0 || sched > 24) issues.push('ساعات برنامه‌ای باید بین ۰.۰۱ تا ۲۴ باشد.')
    if (eff > actual) issues.push('ساعات بهره‌برداری مفید نمی‌تواند بیشتر از ساعات کارکرد واقعی باشد.')
    if (actual + totalDt > sched + 0.01) issues.push('مجموع ساعات کارکرد واقعی و توقف از ساعات برنامه‌ای بیشتر است.')
    if (tons > 0 && !form.material_category) issues.push('برای تناژ مثبت، انتخاب نوع ماده معدنی الزامی است.')
    return { totalDt, availability, utilization, avgPayload, prod, fuelPerTon, issues }
  }, [form])

  const openCreate = () => {
    setEditing(null)
    const first = bootstrap.equipments.find((e) => !e.is_archived)
    setForm({
      date: todayISO(),
      shift_name: bootstrap.shift_options[0] || 'شیفت روز',
      equipment: first ? String(first.id) : '',
      assigned_loader: first?.assigned_loader ? String(first.assigned_loader) : '',
      operator_name: first?.assigned_operator || '',
      operating_location: first?.operating_location ? String(first.operating_location) : '',
      loading_location: '',
      dumping_location: '',
      material_category: bootstrap.material_categories[0] ? String(bootstrap.material_categories[0].id) : '',
      scheduled_hours: '12',
      actual_working_hours: '10',
      effective_operating_hours: '8.5',
      planned_maintenance_hours: '0',
      unplanned_downtime_hours: '2',
      downtime_reasons_summary: '',
      transported_tonnage: '0',
      cycles_count: '0',
      fuel_consumption_liters: '0',
      avg_loading_time_min: '',
      avg_truck_waiting_time_min: '',
      avg_loaded_haul_min: '',
      avg_empty_return_min: '',
      avg_queueing_min: '',
      avg_dumping_min: '',
      operational_notes: '',
    })
    setDtRows([])
    setModalOpen(true)
  }

  const openEdit = (r: DailyEquipmentReport) => {
    setEditing(r)
    setForm({
      date: r.date,
      shift_name: r.shift_name,
      equipment: String(r.equipment),
      assigned_loader: r.assigned_loader ? String(r.assigned_loader) : '',
      operator_name: r.operator_name,
      operating_location: r.operating_location ? String(r.operating_location) : '',
      loading_location: r.loading_location ? String(r.loading_location) : '',
      dumping_location: r.dumping_location ? String(r.dumping_location) : '',
      material_category: r.material_category ? String(r.material_category) : '',
      scheduled_hours: String(r.scheduled_hours),
      actual_working_hours: String(r.actual_working_hours),
      effective_operating_hours: String(r.effective_operating_hours),
      planned_maintenance_hours: String(r.planned_maintenance_hours),
      unplanned_downtime_hours: String(r.unplanned_downtime_hours),
      downtime_reasons_summary: r.downtime_reasons_summary || '',
      transported_tonnage: String(r.transported_tonnage),
      cycles_count: String(r.cycles_count),
      fuel_consumption_liters: String(r.fuel_consumption_liters),
      avg_loading_time_min: r.avg_loading_time_min != null ? String(r.avg_loading_time_min) : '',
      avg_truck_waiting_time_min: r.avg_truck_waiting_time_min != null ? String(r.avg_truck_waiting_time_min) : '',
      avg_loaded_haul_min: r.avg_loaded_haul_min != null ? String(r.avg_loaded_haul_min) : '',
      avg_empty_return_min: r.avg_empty_return_min != null ? String(r.avg_empty_return_min) : '',
      avg_queueing_min: r.avg_queueing_min != null ? String(r.avg_queueing_min) : '',
      avg_dumping_min: r.avg_dumping_min != null ? String(r.avg_dumping_min) : '',
      operational_notes: r.operational_notes || '',
    })
    setDtRows((r.downtime_items || []).map((i) => ({ category: String(i.category), duration_hours: String(i.duration_hours), description: i.description || '' })))
    setModalOpen(true)
  }

  const saveReport = async () => {
    if (!form.equipment || !form.operator_name.trim() || !form.shift_name.trim()) {
      notify('تجهیز، شیفت و نام اپراتور الزامی هستند', 'error')
      return
    }
    if (live.issues.length > 0) {
      notify(live.issues[0], 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        date: form.date,
        shift_name: form.shift_name.trim(),
        equipment: Number(form.equipment),
        assigned_loader: form.assigned_loader ? Number(form.assigned_loader) : null,
        operator_name: form.operator_name.trim(),
        operating_location: form.operating_location ? Number(form.operating_location) : null,
        loading_location: form.loading_location ? Number(form.loading_location) : null,
        dumping_location: form.dumping_location ? Number(form.dumping_location) : null,
        material_category: form.material_category ? Number(form.material_category) : null,
        scheduled_hours: Number(form.scheduled_hours),
        actual_working_hours: Number(form.actual_working_hours),
        effective_operating_hours: Number(form.effective_operating_hours),
        planned_maintenance_hours: Number(form.planned_maintenance_hours || 0),
        unplanned_downtime_hours: Number(form.unplanned_downtime_hours || 0),
        downtime_reasons_summary: form.downtime_reasons_summary,
        transported_tonnage: Number(form.transported_tonnage || 0),
        cycles_count: Number(form.cycles_count || 0),
        fuel_consumption_liters: Number(form.fuel_consumption_liters || 0),
        avg_loading_time_min: form.avg_loading_time_min !== '' ? Number(form.avg_loading_time_min) : null,
        avg_truck_waiting_time_min: form.avg_truck_waiting_time_min !== '' ? Number(form.avg_truck_waiting_time_min) : null,
        avg_loaded_haul_min: form.avg_loaded_haul_min !== '' ? Number(form.avg_loaded_haul_min) : null,
        avg_empty_return_min: form.avg_empty_return_min !== '' ? Number(form.avg_empty_return_min) : null,
        avg_queueing_min: form.avg_queueing_min !== '' ? Number(form.avg_queueing_min) : null,
        avg_dumping_min: form.avg_dumping_min !== '' ? Number(form.avg_dumping_min) : null,
        operational_notes: form.operational_notes,
        data_source: 'manual',
        downtime_entries: dtRows
          .filter((d) => d.category && Number(d.duration_hours) > 0)
          .map((d) => ({ category: Number(d.category), duration_hours: Number(d.duration_hours), description: d.description })),
      }
      if (editing) await updateFleetDailyReport(editing.id, payload)
      else await createFleetDailyReport(payload)
      notify(editing ? 'گزارش ویرایش شد' : 'گزارش عملکرد تجهیز ثبت شد')
      setModalOpen(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={(f) => { setPage(1); onFiltersChange(f) }} showGranularity={false} />

      <div className="flex items-center justify-between">
        <span className="chip">{fmtNum(totalCount, 0)} گزارش ثبت‌شده</span>
        {caps.can_create && (
          <button type="button" className="btn-primary text-xs" onClick={openCreate} disabled={bootstrap.equipments.length === 0}>
            <Plus className="h-4 w-4" /> ثبت گزارش عملکرد روزانه / شیفتی
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading ? (
        <TableSkeleton rows={6} columns={9} />
      ) : reports.length === 0 ? (
        <EmptyState title="گزارش عملکردی ثبت نشده است" description="برای هر تجهیز ناوگان گزارش روزانه و شیفتی شامل ساعات کارکرد، توقف، تناژ، سیکل و مصرف سوخت ثبت کنید." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#e4ddd2] bg-[#fae8ce]/40 text-right text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <th className="px-2.5 py-2.5">تاریخ / شیفت</th>
                  <th className="px-2.5 py-2.5">تجهیز / اپراتور</th>
                  <th className="px-2.5 py-2.5">تناژ / سیکل</th>
                  <th className="px-2.5 py-2.5">بهره‌وری (t/h)</th>
                  <th className="px-2.5 py-2.5">Availability</th>
                  <th className="px-2.5 py-2.5">Utilization</th>
                  <th className="px-2.5 py-2.5">توقف (س)</th>
                  <th className="px-2.5 py-2.5">سوخت (لیتر)</th>
                  <th className="px-2.5 py-2.5">وضعیت</th>
                  <th className="px-2.5 py-2.5">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                    <td className="px-2.5 py-2"><div className="font-bold tabular-nums">{r.date_jalali}</div><div className="text-[10px] text-slate-500">{r.shift_name}</div></td>
                    <td className="px-2.5 py-2"><div className="font-mono font-bold" dir="ltr">{r.equipment_code}</div><div className="text-[11px] text-slate-500">{r.operator_name}</div></td>
                    <td className="px-2.5 py-2 tabular-nums"><span className="font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(r.transported_tonnage)} ت</span> · {fmtNum(r.cycles_count, 0)} سیکل</td>
                    <td className="px-2.5 py-2 tabular-nums">{fmtNum(r.computed?.productivity_tph)}</td>
                    <td className="px-2.5 py-2 tabular-nums font-bold text-sky-700 dark:text-sky-400">{r.computed?.availability_pct != null ? `${fmtNum(r.computed.availability_pct)}٪` : '—'}</td>
                    <td className="px-2.5 py-2 tabular-nums font-bold text-violet-700 dark:text-violet-400">{r.computed?.utilization_pct != null ? `${fmtNum(r.computed.utilization_pct)}٪` : '—'}</td>
                    <td className="px-2.5 py-2 tabular-nums text-rose-600">{fmtNum(r.computed?.total_downtime_hours)}</td>
                    <td className="px-2.5 py-2 tabular-nums">{fmtNum(r.fuel_consumption_liters)}</td>
                    <td className="px-2.5 py-2"><StatusPill status={r.status} label={r.status_display} /></td>
                    <td className="px-2.5 py-2">
                      <div className="flex items-center gap-1">
                        {r.status !== 'approved' && caps.can_approve_reports && (
                          <>
                            <button className="rounded p-1 text-emerald-600 hover:bg-emerald-50" title="تأیید" onClick={async () => { await approveFleetDailyReport(r.id); notify('تأیید شد'); load() }}><CheckCircle2 className="h-4 w-4" /></button>
                            {r.status !== 'rejected' && (
                              <button className="rounded p-1 text-rose-600 hover:bg-rose-50" title="رد" onClick={async () => { const reason = prompt('علت رد گزارش:'); if (!reason?.trim()) return; await rejectFleetDailyReport(r.id, reason.trim()); load() }}><XCircle className="h-4 w-4" /></button>
                            )}
                          </>
                        )}
                        {r.status === 'approved' ? (
                          caps.can_approve_reports ? (
                            <button className="rounded p-1 text-amber-600 hover:bg-amber-50" title="بازگشایی" onClick={async () => { const reason = prompt('علت بازگشایی:'); if (!reason?.trim()) return; await reopenFleetDailyReport(r.id, reason.trim()); load() }}><RotateCcw className="h-3.5 w-3.5" /></button>
                          ) : <Lock className="h-3.5 w-3.5 text-slate-400" />
                        ) : (
                          <>
                            {caps.can_edit && <button className="rounded p-1 hover:bg-slate-100" onClick={() => openEdit(r)}><Pencil className="h-3.5 w-3.5" /></button>}
                            {caps.can_delete && <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف گزارش؟')) return; await deleteFleetDailyReport(r.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="p-3">
            <Pagination currentPage={page} totalPages={Math.max(1, Math.ceil(totalCount / 50))} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* مودال ثبت/ویرایش */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'ویرایش گزارش عملکرد تجهیز' : 'ثبت گزارش عملکرد روزانه / شیفتی تجهیز'}
        size="xl"
        footer={<><button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button><button className="btn-primary" onClick={saveReport} disabled={saving || live.issues.length > 0}><Save className="h-4 w-4" /> ثبت گزارش</button></>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><label className="label">تاریخ *</label><JalaliDateInput value={form.date} onChange={(iso) => setForm({ ...form, date: iso })} /></div>
            <div><label className="label">شیفت *</label><input className="input" value={form.shift_name} onChange={(e) => setForm({ ...form, shift_name: e.target.value })} /></div>
            <div><label className="label">نام اپراتور *</label><input className="input" value={form.operator_name} onChange={(e) => setForm({ ...form, operator_name: e.target.value })} /></div>
            <div>
              <label className="label">تجهیز *</label>
              <select className="input" value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })}>
                <option value="">انتخاب تجهیز</option>
                {bootstrap.equipments.filter((e) => !e.is_archived).map((e) => <option key={e.id} value={e.id}>{e.equipment_code} — {e.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">نوع ماده معدنی</label>
              <select className="input" value={form.material_category} onChange={(e) => setForm({ ...form, material_category: e.target.value })}>
                <option value="">—</option>
                {bootstrap.material_categories.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">محدوده عملیاتی</label>
              <select className="input" value={form.operating_location} onChange={(e) => setForm({ ...form, operating_location: e.target.value })}>
                <option value="">—</option>
                {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">نقطه بارگیری</label>
              <select className="input" value={form.loading_location} onChange={(e) => setForm({ ...form, loading_location: e.target.value })}>
                <option value="">—</option>
                {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">نقطه تخلیه</label>
              <select className="input" value={form.dumping_location} onChange={(e) => setForm({ ...form, dumping_location: e.target.value })}>
                <option value="">—</option>
                {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            {selectedEq?.is_hauler && (
              <div>
                <label className="label">تجهیز بارگیری همکار</label>
                <select className="input" value={form.assigned_loader} onChange={(e) => setForm({ ...form, assigned_loader: e.target.value })}>
                  <option value="">—</option>
                  {bootstrap.equipments.filter((e) => e.is_loader).map((l) => <option key={l.id} value={l.id}>{l.equipment_code} — {l.name}</option>)}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><label className="label">ساعات برنامه‌ای *</label><input type="number" step="0.25" className="input" dir="ltr" value={form.scheduled_hours} onChange={(e) => setForm({ ...form, scheduled_hours: e.target.value })} /></div>
            <div><label className="label">ساعات کارکرد واقعی *</label><input type="number" step="0.25" className="input" dir="ltr" value={form.actual_working_hours} onChange={(e) => setForm({ ...form, actual_working_hours: e.target.value })} /></div>
            <div><label className="label">بهره‌برداری مفید (ساعت) *</label><input type="number" step="0.25" className="input" dir="ltr" value={form.effective_operating_hours} onChange={(e) => setForm({ ...form, effective_operating_hours: e.target.value })} /></div>
            <div><label className="label">تعمیرات برنامه‌ای (س)</label><input type="number" step="0.25" className="input" dir="ltr" value={form.planned_maintenance_hours} onChange={(e) => setForm({ ...form, planned_maintenance_hours: e.target.value })} /></div>
            <div><label className="label">توقف غیربرنامه‌ای (س)</label><input type="number" step="0.25" className="input" dir="ltr" value={form.unplanned_downtime_hours} onChange={(e) => setForm({ ...form, unplanned_downtime_hours: e.target.value })} /></div>
            <div><label className="label">تناژ جابه‌جاشده (تن)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.transported_tonnage} onChange={(e) => setForm({ ...form, transported_tonnage: e.target.value })} /></div>
            <div><label className="label">تعداد سیکل</label><input type="number" min="0" className="input" dir="ltr" value={form.cycles_count} onChange={(e) => setForm({ ...form, cycles_count: e.target.value })} /></div>
            <div><label className="label">مصرف سوخت (لیتر)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.fuel_consumption_liters} onChange={(e) => setForm({ ...form, fuel_consumption_liters: e.target.value })} /></div>
          </div>

          {/* فیلدهای اختصاصی بارگیر یا دامپتراک */}
          {selectedEq?.is_loader && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#e4ddd2] p-3 dark:border-slate-700">
              <div><label className="label">میانگین زمان بارگیری (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_loading_time_min} onChange={(e) => setForm({ ...form, avg_loading_time_min: e.target.value })} /></div>
              <div><label className="label">میانگین انتظار کامیون (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_truck_waiting_time_min} onChange={(e) => setForm({ ...form, avg_truck_waiting_time_min: e.target.value })} /></div>
            </div>
          )}
          {selectedEq?.is_hauler && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-[#e4ddd2] p-3 dark:border-slate-700">
              <div><label className="label">صف بارگیری (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_queueing_min} onChange={(e) => setForm({ ...form, avg_queueing_min: e.target.value })} /></div>
              <div><label className="label">حمل پر (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_loaded_haul_min} onChange={(e) => setForm({ ...form, avg_loaded_haul_min: e.target.value })} /></div>
              <div><label className="label">تخلیه (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_dumping_min} onChange={(e) => setForm({ ...form, avg_dumping_min: e.target.value })} /></div>
              <div><label className="label">بازگشت خالی (دقیقه)</label><input type="number" step="0.1" className="input" dir="ltr" value={form.avg_empty_return_min} onChange={(e) => setForm({ ...form, avg_empty_return_min: e.target.value })} /></div>
            </div>
          )}

          {/* تفکیک توقف‌ها */}
          <div className="rounded-xl border border-[#e4ddd2] p-3 dark:border-slate-700 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold">تفکیک علل توقف شیفت</span>
              <button type="button" className="btn-ghost !h-8 text-xs" onClick={() => setDtRows([...dtRows, { category: String(bootstrap.downtime_categories[0]?.id || ''), duration_hours: '1', description: '' }])}>
                <Plus className="h-3.5 w-3.5" /> افزودن علت توقف
              </button>
            </div>
            {dtRows.map((d, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 items-center">
                <select className="input col-span-5" value={d.category} onChange={(e) => setDtRows(dtRows.map((x, idx) => (idx === i ? { ...x, category: e.target.value } : x)))}>
                  {bootstrap.downtime_categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input type="number" step="0.25" className="input col-span-2" dir="ltr" value={d.duration_hours} onChange={(e) => setDtRows(dtRows.map((x, idx) => (idx === i ? { ...x, duration_hours: e.target.value } : x)))} />
                <input className="input col-span-4" placeholder="توضیح..." value={d.description} onChange={(e) => setDtRows(dtRows.map((x, idx) => (idx === i ? { ...x, description: e.target.value } : x)))} />
                <button type="button" className="col-span-1 text-rose-600" onClick={() => setDtRows(dtRows.filter((_, idx) => idx !== i))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>

          <div className="surface-warm p-3.5 space-y-2 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div><span className="text-slate-500 block">Availability</span><b className="text-sky-700 text-sm">{live.availability != null ? `${fmtNum(live.availability)}٪` : '—'}</b></div>
              <div><span className="text-slate-500 block">Utilization</span><b className="text-violet-700 text-sm">{live.utilization != null ? `${fmtNum(live.utilization)}٪` : '—'}</b></div>
              <div><span className="text-slate-500 block">میانگین بار (تن)</span><b className="text-sm">{live.avgPayload != null ? fmtNum(live.avgPayload) : '—'}</b></div>
              <div><span className="text-slate-500 block">بهره‌وری (t/h)</span><b className="text-emerald-700 text-sm">{live.prod != null ? fmtNum(live.prod) : '—'}</b></div>
              <div><span className="text-slate-500 block">سوخت/تن</span><b className="text-amber-700 text-sm">{live.fuelPerTon != null ? fmtNum(live.fuelPerTon, 3) : '—'}</b></div>
            </div>
            {live.issues.length > 0 && (
              <div className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700 font-bold">
                {live.issues.map((m, idx) => <div key={idx}>• {m}</div>)}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  )
}
