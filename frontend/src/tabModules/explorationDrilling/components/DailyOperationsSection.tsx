import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react'
import {
  approveDailyDrillingReport,
  createDailyDrillingReport,
  deleteDailyDrillingReport,
  listDailyDrillingReports,
  rejectDailyDrillingReport,
  reopenDailyDrillingReport,
  updateDailyDrillingReport,
} from '../../../api/explorationDrilling'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import Pagination from '../../../components/ui/Pagination'
import { EmptyState, ErrorBanner, TableSkeleton } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type {
  DailyDrillingReport,
  DrillingFilterState,
  ExplorationBootstrap,
} from '../types'
import { DataOriginTag, DrillingFilterBar, StatusBadge, fmtNum } from './SharedUi'

interface DowntimeDraftRow {
  category: string
  duration_hours: string
  description: string
}

export default function DailyOperationsSection({
  tabId,
  bootstrap,
  filters,
  onFiltersChange,
  onBootstrapReload,
}: {
  tabId: number
  bootstrap: ExplorationBootstrap
  filters: DrillingFilterState
  onFiltersChange: (next: DrillingFilterState) => void
  onBootstrapReload: () => Promise<void>
}) {
  const { notify } = useToast()
  const caps = bootstrap.capabilities

  const [reports, setReports] = useState<DailyDrillingReport[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<DailyDrillingReport | null>(null)
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    equipment: '',
    drill_hole: '',
    contractor: '',
    operator_name: '',
    start_depth: '0',
    end_depth: '0',
    scheduled_hours: '12',
    actual_operating_hours: '10',
    effective_drilling_hours: '8',
    setup_hours: '1',
    downtime_hours: '2',
    downtime_reasons_summary: '',
    recovered_core_length: '0',
    operational_notes: '',
  })
  const [downtimeRows, setDowntimeRows] = useState<DowntimeDraftRow[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await listDailyDrillingReports(tabId, {
        ...filters,
        status: statusFilter || undefined,
        page,
      })
      setReports(res.results)
      setTotalCount(res.count)
    } catch (e: any) {
      setError(e?.message || 'خطا در دریافت گزارش‌های روزانه حفاری')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters, statusFilter, page])

  useEffect(() => {
    load()
  }, [load])

  // محاسبه زنده و شفاف مقادیر خودکار در فرم
  const liveCalc = useMemo(() => {
    const s = Number(form.start_depth) || 0
    const e = Number(form.end_depth) || 0
    const sched = Number(form.scheduled_hours) || 0
    const op = Number(form.actual_operating_hours) || 0
    const eff = Number(form.effective_drilling_hours) || 0
    const setup = Number(form.setup_hours) || 0
    const dt = Number(form.downtime_hours) || 0
    const rec = Number(form.recovered_core_length) || 0
    const dtRowsSum = downtimeRows.reduce((acc, r) => acc + (Number(r.duration_hours) || 0), 0)

    const drilledMeters = e - s
    const rate = eff > 0 && drilledMeters >= 0 ? drilledMeters / eff : null
    const util = sched > 0 ? (eff / sched) * 100 : null
    const cr = drilledMeters > 0 ? (rec / drilledMeters) * 100 : null

    const issues: string[] = []
    if (s < 0 || e < 0 || sched <= 0 || op < 0 || eff < 0 || setup < 0 || dt < 0 || rec < 0) {
      issues.push('مقادیر منفی مجاز نیستند و ساعات برنامه‌ای باید مثبت باشد.')
    }
    if (e < s) issues.push('عمق پایان نمی‌تواند کمتر از عمق شروع باشد.')
    if (eff > op) issues.push('ساعات حفاری مفید نمی‌تواند بیشتر از ساعات کارکرد واقعی باشد.')
    if (eff + setup > op + 0.01) issues.push('مجموع ساعات حفاری مفید و آماده‌سازی از ساعات کارکرد واقعی بیشتر است.')
    if (op + dt > sched + 0.01) issues.push('مجموع ساعات کارکرد واقعی و توقف از ساعات برنامه‌ای بیشتر است.')
    if (dtRowsSum > dt + 0.01) issues.push(`مجموع ردیف‌های توقف (${dtRowsSum.toFixed(2)} ساعت) از کل ساعات توقف (${dt} ساعت) بیشتر است.`)
    if (drilledMeters === 0 && rec > 0) issues.push('وقتی متراژ حفاری صفر است، طول مغزه بازیابی‌شده نمی‌تواند مثبت باشد.')
    if (drilledMeters > 0 && rec > drilledMeters * 1.2) issues.push('طول مغزه بازیابی‌شده بیش از ۱۲۰٪ متراژ حفاری است.')

    return { drilledMeters, rate, util, cr, dtRowsSum, issues }
  }, [form, downtimeRows])

  const openCreate = () => {
    setEditing(null)
    const defaultHole = bootstrap.drill_holes[0]
    const startDepth = defaultHole ? String(defaultHole.actual_depth ?? 0) : '0'
    setForm({
      date: todayISO(),
      shift_name: bootstrap.shift_options[0] || 'شیفت روز',
      equipment: defaultHole?.equipment ? String(defaultHole.equipment) : bootstrap.equipments[0] ? String(bootstrap.equipments[0].id) : '',
      drill_hole: defaultHole ? String(defaultHole.id) : '',
      contractor: defaultHole?.contractor ? String(defaultHole.contractor) : '',
      operator_name: '',
      start_depth: startDepth,
      end_depth: startDepth,
      scheduled_hours: '12',
      actual_operating_hours: '10',
      effective_drilling_hours: '8',
      setup_hours: '1',
      downtime_hours: '2',
      downtime_reasons_summary: '',
      recovered_core_length: '0',
      operational_notes: '',
    })
    setDowntimeRows([])
    setModalOpen(true)
  }

  const openEdit = (r: DailyDrillingReport) => {
    setEditing(r)
    setForm({
      date: r.date,
      shift_name: r.shift_name,
      equipment: String(r.equipment),
      drill_hole: String(r.drill_hole),
      contractor: r.contractor ? String(r.contractor) : '',
      operator_name: r.operator_name,
      start_depth: String(r.start_depth),
      end_depth: String(r.end_depth),
      scheduled_hours: String(r.scheduled_hours),
      actual_operating_hours: String(r.actual_operating_hours),
      effective_drilling_hours: String(r.effective_drilling_hours),
      setup_hours: String(r.setup_hours),
      downtime_hours: String(r.downtime_hours),
      downtime_reasons_summary: r.downtime_reasons_summary || '',
      recovered_core_length: String(r.recovered_core_length),
      operational_notes: r.operational_notes || '',
    })
    setDowntimeRows(
      (r.downtime_items || []).map((it) => ({
        category: String(it.category),
        duration_hours: String(it.duration_hours),
        description: it.description || '',
      })),
    )
    setModalOpen(true)
  }

  const handleHoleChange = (holeId: string) => {
    const hole = bootstrap.drill_holes.find((h) => String(h.id) === holeId)
    setForm((prev) => ({
      ...prev,
      drill_hole: holeId,
      equipment: hole?.equipment ? String(hole.equipment) : prev.equipment,
      contractor: hole?.contractor ? String(hole.contractor) : prev.contractor,
      start_depth: !editing && hole ? String(hole.actual_depth ?? 0) : prev.start_depth,
      end_depth: !editing && hole ? String(hole.actual_depth ?? 0) : prev.end_depth,
    }))
  }

  const saveReport = async () => {
    if (!form.date || !form.shift_name.trim() || !form.equipment || !form.drill_hole || !form.operator_name.trim()) {
      notify('تاریخ، شیفت، دستگاه، گمانه و نام اپراتور الزامی هستند', 'error')
      return
    }
    if (liveCalc.issues.length > 0) {
      notify(liveCalc.issues[0], 'error')
      return
    }
    const validDt = downtimeRows
      .filter((r) => r.category && Number(r.duration_hours) > 0)
      .map((r) => ({
        category: Number(r.category),
        duration_hours: Number(r.duration_hours),
        description: r.description,
      }))

    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        date: form.date,
        shift_name: form.shift_name.trim(),
        equipment: Number(form.equipment),
        drill_hole: Number(form.drill_hole),
        contractor: form.contractor ? Number(form.contractor) : null,
        operator_name: form.operator_name.trim(),
        start_depth: Number(form.start_depth),
        end_depth: Number(form.end_depth),
        scheduled_hours: Number(form.scheduled_hours),
        actual_operating_hours: Number(form.actual_operating_hours),
        effective_drilling_hours: Number(form.effective_drilling_hours),
        setup_hours: Number(form.setup_hours),
        downtime_hours: Number(form.downtime_hours),
        downtime_reasons_summary: form.downtime_reasons_summary,
        recovered_core_length: Number(form.recovered_core_length),
        operational_notes: form.operational_notes,
        downtime_entries: validDt,
      }
      if (editing) await updateDailyDrillingReport(editing.id, payload)
      else await createDailyDrillingReport(payload)
      notify(editing ? 'گزارش روزانه ویرایش شد' : 'گزارش روزانه حفاری ثبت شد')
      setModalOpen(false)
      await Promise.all([load(), onBootstrapReload()])
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const doApprove = async (r: DailyDrillingReport) => {
    try {
      await approveDailyDrillingReport(r.id)
      notify('گزارش روزانه تأیید و قفل شد')
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const doReject = async (r: DailyDrillingReport) => {
    const reason = prompt('لطفاً علت رد گزارش را وارد کنید:')
    if (!reason || !reason.trim()) return
    try {
      await rejectDailyDrillingReport(r.id, reason.trim())
      notify('گزارش رد شد')
      await Promise.all([load(), onBootstrapReload()])
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const doReopen = async (r: DailyDrillingReport) => {
    const reason = prompt('برای بازگشایی گزارش تأییدشده، ذکر علت الزامی است:')
    if (!reason || !reason.trim()) return
    try {
      await reopenDailyDrillingReport(r.id, reason.trim())
      notify('گزارش با ثبت علت در ممیزی بازگشایی شد')
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const doDelete = async (r: DailyDrillingReport) => {
    if (!confirm(`آیا از حذف گزارش روزانه ${r.date_jalali} (${r.drill_hole_code}) مطمئن هستید؟`)) return
    try {
      await deleteDailyDrillingReport(r.id)
      notify('گزارش حذف شد')
      await Promise.all([load(), onBootstrapReload()])
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  return (
    <div className="space-y-4">
      <DrillingFilterBar
        bootstrap={bootstrap}
        filters={filters}
        onChange={(f) => {
          setPage(1)
          onFiltersChange(f)
        }}
        showGranularity={false}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <select className="input w-48" value={statusFilter} onChange={(e) => { setPage(1); setStatusFilter(e.target.value) }}>
            <option value="">همه وضعیت‌های تأیید</option>
            <option value="submitted">در انتظار تأیید</option>
            <option value="approved">تأیید شده</option>
            <option value="rejected">رد شده</option>
            <option value="draft">پیش‌نویس</option>
          </select>
          <span className="chip">{fmtNum(totalCount, 0)} گزارش</span>
        </div>

        {caps.can_create && (
          <button
            type="button"
            className="btn-primary text-xs"
            onClick={openCreate}
            disabled={bootstrap.drill_holes.length === 0 || bootstrap.equipments.length === 0}
            title={
              bootstrap.drill_holes.length === 0 || bootstrap.equipments.length === 0
                ? 'ابتدا حداقل یک گمانه و یک دستگاه حفاری تعریف کنید'
                : ''
            }
          >
            <Plus className="h-4 w-4" /> ثبت گزارش روزانه حفاری
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading ? (
        <TableSkeleton rows={6} columns={8} />
      ) : reports.length === 0 ? (
        <EmptyState
          title="گزارش روزانه حفاری ثبت نشده است"
          description={
            bootstrap.drill_holes.length === 0 || bootstrap.equipments.length === 0
              ? 'ابتدا در تب «پروژه‌ها و گمانه‌ها» حداقل یک پروژه، یک گمانه و یک دستگاه حفاری ثبت کنید.'
              : 'گزارش عملیات روزانه هر دستگاه و گمانه را با محاسبه خودکار متراژ، نرخ حفاری، بهره‌وری و درصد مغزه‌گیری ثبت کنید.'
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#e4ddd2] bg-[#fae8ce]/40 text-right text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <th className="px-2.5 py-2.5">تاریخ / شیفت</th>
                  <th className="px-2.5 py-2.5">گمانه / دستگاه</th>
                  <th className="px-2.5 py-2.5">اپراتور</th>
                  <th className="px-2.5 py-2.5">بازه عمقی (دستی)</th>
                  <th className="px-2.5 py-2.5">متراژ (خودکار)</th>
                  <th className="px-2.5 py-2.5">نرخ حفاری</th>
                  <th className="px-2.5 py-2.5">بهره‌وری</th>
                  <th className="px-2.5 py-2.5">توقف (ساعت)</th>
                  <th className="px-2.5 py-2.5">مغزه‌گیری (CR)</th>
                  <th className="px-2.5 py-2.5">وضعیت</th>
                  <th className="px-2.5 py-2.5">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id} className="border-b border-[#e4ddd2]/60 hover:bg-[#fae8ce]/20 dark:border-slate-800/60 dark:hover:bg-slate-800/40">
                    <td className="px-2.5 py-2">
                      <div className="font-bold tabular-nums">{r.date_jalali}</div>
                      <div className="text-[11px] text-slate-500">{r.shift_name}</div>
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="font-mono font-bold" dir="ltr">{r.drill_hole_code}</div>
                      <div className="text-[11px] text-slate-500">{r.equipment_code} — {r.equipment_name}</div>
                    </td>
                    <td className="px-2.5 py-2">
                      <div>{r.operator_name}</div>
                      <div className="text-[10px] text-slate-400">ثبت: {r.submitted_by_name}</div>
                    </td>
                    <td className="px-2.5 py-2 tabular-nums" dir="ltr">
                      {fmtNum(r.start_depth)} → {fmtNum(r.end_depth)} m
                    </td>
                    <td className="px-2.5 py-2 tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                      {fmtNum(r.computed?.drilled_meters)} م
                    </td>
                    <td className="px-2.5 py-2 tabular-nums">
                      {r.computed?.drilling_rate !== null ? `${fmtNum(r.computed.drilling_rate, 3)} م/س` : '—'}
                    </td>
                    <td className="px-2.5 py-2 tabular-nums">
                      {r.computed?.time_utilization_pct !== null ? `${fmtNum(r.computed.time_utilization_pct)}٪` : '—'}
                    </td>
                    <td className="px-2.5 py-2 tabular-nums text-rose-600 font-bold">
                      {fmtNum(r.downtime_hours)}
                    </td>
                    <td className="px-2.5 py-2 tabular-nums">
                      {r.computed?.core_recovery_pct !== null ? `${fmtNum(r.computed.core_recovery_pct)}٪` : '—'}
                    </td>
                    <td className="px-2.5 py-2">
                      <StatusBadge status={r.status} label={r.status_display} />
                      {r.approved_by_name && <div className="mt-0.5 text-[10px] text-slate-400">{r.approved_by_name}</div>}
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="flex items-center gap-1">
                        {r.status !== 'approved' && caps.can_approve_reports && (
                          <>
                            <button className="rounded-lg p-1 text-emerald-600 hover:bg-emerald-50" title="تأیید گزارش" onClick={() => doApprove(r)}>
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                            {r.status !== 'rejected' && (
                              <button className="rounded-lg p-1 text-rose-600 hover:bg-rose-50" title="رد گزارش" onClick={() => doReject(r)}>
                                <XCircle className="h-4 w-4" />
                              </button>
                            )}
                          </>
                        )}
                        {r.status === 'approved' ? (
                          caps.can_approve_reports ? (
                            <button className="rounded-lg p-1 text-amber-600 hover:bg-amber-50" title="بازگشایی گزارش تأییدشده" onClick={() => doReopen(r)}>
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <span title="گزارش تأیید و قفل شده"><Lock className="h-3.5 w-3.5 text-slate-400" /></span>
                          )
                        ) : (
                          <>
                            {caps.can_edit && (
                              <button className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800" title="ویرایش" onClick={() => openEdit(r)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {caps.can_delete && (
                              <button className="rounded-lg p-1 text-rose-600 hover:bg-rose-50" title="حذف" onClick={() => doDelete(r)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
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

      {/* ── مودال ثبت/ویرایش گزارش روزانه ── */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'ویرایش گزارش روزانه حفاری' : 'ثبت گزارش عملیات روزانه حفاری'}
        size="xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button>
            <button className="btn-primary" onClick={saveReport} disabled={saving || liveCalc.issues.length > 0}>
              <Save className="h-4 w-4" /> {saving ? 'در حال ذخیره...' : 'ثبت گزارش روزانه'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {/* بخش ورودی‌های دستی */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-[#0f1821] dark:text-white">اطلاعات پایه و ورودی‌های عملیاتی</h4>
              <DataOriginTag kind="manual" />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="label">تاریخ گزارش *</label>
                <JalaliDateInput value={form.date} onChange={(iso) => setForm({ ...form, date: iso })} />
              </div>
              <div>
                <label className="label">شیفت کاری *</label>
                <input list="ed-shifts-list" className="input" value={form.shift_name} onChange={(e) => setForm({ ...form, shift_name: e.target.value })} />
                <datalist id="ed-shifts-list">
                  {bootstrap.shift_options.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div>
                <label className="label">نام اپراتور *</label>
                <input className="input" value={form.operator_name} onChange={(e) => setForm({ ...form, operator_name: e.target.value })} />
              </div>
              <div>
                <label className="label">گمانه اکتشافی *</label>
                <select className="input" value={form.drill_hole} onChange={(e) => handleHoleChange(e.target.value)}>
                  <option value="">انتخاب گمانه</option>
                  {bootstrap.drill_holes.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.hole_code} — {h.project_code} (عمق فعلی: {fmtNum(h.actual_depth)}م)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">دستگاه حفاری *</label>
                <select className="input" value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })}>
                  <option value="">انتخاب دستگاه</option>
                  {bootstrap.equipments.map((eq) => (
                    <option key={eq.id} value={eq.id}>{eq.code} — {eq.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">پیمانکار</label>
                <select className="input" value={form.contractor} onChange={(e) => setForm({ ...form, contractor: e.target.value })}>
                  <option value="">بر اساس گمانه / دستگاه</option>
                  {bootstrap.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="label">عمق شروع (متر) *</label>
                <input type="number" step="0.01" min="0" className="input" dir="ltr" value={form.start_depth} onChange={(e) => setForm({ ...form, start_depth: e.target.value })} />
              </div>
              <div>
                <label className="label">عمق پایان (متر) *</label>
                <input type="number" step="0.01" min="0" className="input" dir="ltr" value={form.end_depth} onChange={(e) => setForm({ ...form, end_depth: e.target.value })} />
              </div>
              <div>
                <label className="label">طول مغزه بازیابی‌شده (متر)</label>
                <input type="number" step="0.01" min="0" className="input" dir="ltr" value={form.recovered_core_length} onChange={(e) => setForm({ ...form, recovered_core_length: e.target.value })} />
              </div>
              <div>
                <label className="label">ساعات برنامه‌ای *</label>
                <input type="number" step="0.25" min="0.01" max="24" className="input" dir="ltr" value={form.scheduled_hours} onChange={(e) => setForm({ ...form, scheduled_hours: e.target.value })} />
              </div>
              <div>
                <label className="label">ساعات کارکرد واقعی *</label>
                <input type="number" step="0.25" min="0" max="24" className="input" dir="ltr" value={form.actual_operating_hours} onChange={(e) => setForm({ ...form, actual_operating_hours: e.target.value })} />
              </div>
              <div>
                <label className="label">ساعات حفاری مفید *</label>
                <input type="number" step="0.25" min="0" max="24" className="input" dir="ltr" value={form.effective_drilling_hours} onChange={(e) => setForm({ ...form, effective_drilling_hours: e.target.value })} />
              </div>
              <div>
                <label className="label">ساعات آماده‌سازی/راه‌اندازی</label>
                <input type="number" step="0.25" min="0" max="24" className="input" dir="ltr" value={form.setup_hours} onChange={(e) => setForm({ ...form, setup_hours: e.target.value })} />
              </div>
              <div>
                <label className="label">کل ساعات توقف</label>
                <input type="number" step="0.25" min="0" max="24" className="input" dir="ltr" value={form.downtime_hours} onChange={(e) => setForm({ ...form, downtime_hours: e.target.value })} />
              </div>
            </div>
          </div>

          {/* تفکیک علل توقف ساختاریافته */}
          <div className="rounded-xl border border-[#e4ddd2] p-3 dark:border-slate-700 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold">تفکیک علل توقف این شیفت (برای تحلیل توقفات)</span>
              <button
                type="button"
                className="btn-ghost !h-8 !px-2.5 text-xs"
                onClick={() =>
                  setDowntimeRows([
                    ...downtimeRows,
                    { category: String(bootstrap.downtime_categories[0]?.id || ''), duration_hours: '1', description: '' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> افزودن علت توقف
              </button>
            </div>
            {downtimeRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-center">
                <div className="sm:col-span-4">
                  <select
                    className="input"
                    value={row.category}
                    onChange={(e) => setDowntimeRows(downtimeRows.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))}
                  >
                    {bootstrap.downtime_categories.filter((c) => c.is_active).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <input
                    type="number"
                    step="0.25"
                    min="0.01"
                    className="input"
                    dir="ltr"
                    placeholder="ساعت"
                    value={row.duration_hours}
                    onChange={(e) => setDowntimeRows(downtimeRows.map((r, i) => (i === idx ? { ...r, duration_hours: e.target.value } : r)))}
                  />
                </div>
                <div className="sm:col-span-5">
                  <input
                    className="input"
                    placeholder="شرح کوتاه علت توقف..."
                    value={row.description}
                    onChange={(e) => setDowntimeRows(downtimeRows.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))}
                  />
                </div>
                <div className="sm:col-span-1 text-left">
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                    onClick={() => setDowntimeRows(downtimeRows.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">خلاصه علل توقف</label>
              <input className="input" value={form.downtime_reasons_summary} onChange={(e) => setForm({ ...form, downtime_reasons_summary: e.target.value })} />
            </div>
            <div>
              <label className="label">یادداشت‌های عملیاتی</label>
              <input className="input" value={form.operational_notes} onChange={(e) => setForm({ ...form, operational_notes: e.target.value })} />
            </div>
          </div>

          {/* پنل مقادیر محاسبه‌شده خودکار */}
          <div className="surface-warm p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#0f1821] dark:text-slate-100">پیش‌نمایش شاخص‌های محاسبه‌شده خودکار</span>
              <DataOriginTag kind="calculated" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-slate-500">متراژ حفاری‌شده</div>
                <div className="text-base font-black tabular-nums text-emerald-700 dark:text-emerald-400" dir="ltr">
                  {fmtNum(liveCalc.drilledMeters)} m
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">نرخ حفاری (متر/ساعت)</div>
                <div className="text-base font-black tabular-nums" dir="ltr">
                  {liveCalc.rate !== null ? fmtNum(liveCalc.rate, 3) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">بهره‌وری زمانی (٪)</div>
                <div className="text-base font-black tabular-nums text-sky-700 dark:text-sky-400" dir="ltr">
                  {liveCalc.util !== null ? `${fmtNum(liveCalc.util)}%` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">درصد مغزه‌گیری (CR %)</div>
                <div className="text-base font-black tabular-nums text-violet-700 dark:text-violet-400" dir="ltr">
                  {liveCalc.cr !== null ? `${fmtNum(liveCalc.cr)}%` : '—'}
                </div>
              </div>
            </div>
            {liveCalc.issues.length > 0 && (
              <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 space-y-1">
                {liveCalc.issues.map((msg, i) => <div key={i}>• {msg}</div>)}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  )
}
