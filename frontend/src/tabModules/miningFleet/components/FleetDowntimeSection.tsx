import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Clock, Plus, Save, Settings2, Trash2 } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  createFleetDowntimeCategory,
  createFleetDowntimeRecord,
  deleteFleetDowntimeCategory,
  deleteFleetDowntimeRecord,
  getFleetDowntimeAnalytics,
  listFleetDowntimeRecords,
  updateFleetDowntimeCategory,
} from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type { FleetBootstrap, FleetDowntimeRecord, FleetFilterState } from '../types'
import { FleetFilterBar, KpiCard, fmtNum } from './SharedUi'

export default function FleetDowntimeSection({
  tabId,
  bootstrap,
  filters,
  onFiltersChange,
  onBootstrapReload,
}: {
  tabId: number
  bootstrap: FleetBootstrap
  filters: FleetFilterState
  onFiltersChange: (next: FleetFilterState) => void
  onBootstrapReload: () => Promise<void>
}) {
  const { notify } = useToast()
  const caps = bootstrap.capabilities

  const [analytics, setAnalytics] = useState<any>(null)
  const [records, setRecords] = useState<FleetDowntimeRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [recModal, setRecModal] = useState(false)
  const [catModal, setCatModal] = useState(false)
  const [saving, setSaving] = useState(false)

  const [recForm, setRecForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    equipment: '',
    category: '',
    operating_location: '',
    operator_name: '',
    duration_hours: '1',
    description: '',
    corrective_action: '',
  })
  const [catForm, setCatForm] = useState({ name: '', color: '#d97706', is_planned: false, description: '' })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, list] = await Promise.all([
        getFleetDowntimeAnalytics(tabId, { ...filters }),
        listFleetDowntimeRecords(tabId, { ...filters }),
      ])
      setAnalytics(ana)
      setRecords(list.results)
    } catch (e: any) {
      setError(e?.message || 'خطا در تحلیل توقفات ناوگان')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const saveRec = async () => {
    if (!recForm.equipment || !recForm.category || !recForm.duration_hours) {
      notify('تجهیز، علت توقف و مدت الزامی هستند', 'error')
      return
    }
    setSaving(true)
    try {
      await createFleetDowntimeRecord({
        tab: tabId,
        date: recForm.date,
        shift_name: recForm.shift_name,
        equipment: Number(recForm.equipment),
        category: Number(recForm.category),
        operating_location: recForm.operating_location ? Number(recForm.operating_location) : null,
        operator_name: recForm.operator_name,
        duration_hours: Number(recForm.duration_hours),
        description: recForm.description,
        corrective_action: recForm.corrective_action,
      })
      notify('رکورد توقف ثبت شد')
      setRecModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const addCat = async () => {
    if (!catForm.name.trim()) {
      notify('عنوان دسته الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createFleetDowntimeCategory({ tab: tabId, ...catForm, name: catForm.name.trim() })
      notify('دسته جدید افزوده شد')
      setCatForm({ name: '', color: '#d97706', is_planned: false, description: '' })
      await onBootstrapReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const s = analytics?.summary

  return (
    <div className="space-y-5">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showMaterial={false} />

      <div className="flex flex-wrap justify-end gap-2">
        {caps.can_edit && (
          <button type="button" className="btn-ghost text-xs" onClick={() => setCatModal(true)}>
            <Settings2 className="h-4 w-4" /> مدیریت دسته‌های توقف ({bootstrap.downtime_categories.length})
          </button>
        )}
        {caps.can_create && (
          <button
            type="button"
            className="btn-primary text-xs"
            disabled={bootstrap.equipments.length === 0}
            onClick={() => {
              setRecForm((p) => ({
                ...p,
                equipment: p.equipment || String(bootstrap.equipments[0]?.id || ''),
                category: p.category || String(bootstrap.downtime_categories[0]?.id || ''),
              }))
              setRecModal(true)
            }}
          >
            <Plus className="h-4 w-4" /> ثبت توقف تجهیز
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال تحلیل توقفات و شاخص‌های Availability و Utilization..." />
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="کل توقفات تفکیک‌شده" value={fmtNum(s.categorized_downtime_hours)} unit="ساعت" sub={`${fmtNum(s.incidents_count, 0)} رخداد`} tone="rose" icon={<Clock className="h-5 w-5" />} />
            <KpiCard label="توقف غیربرنامه‌ای" value={fmtNum(s.unplanned_downtime_hours)} unit="ساعت" tone="amber" icon={<AlertTriangle className="h-5 w-5" />} />
            <KpiCard label="تعمیرات برنامه‌ریزی‌شده" value={fmtNum(s.planned_downtime_hours)} unit="ساعت" tone="emerald" />
            <KpiCard label="Availability ناوگان" value={s.fleet_availability_pct != null ? `${fmtNum(s.fleet_availability_pct)}٪` : '—'} sub="شاخص مستقل دسترس‌پذیری" tone="sky" />
            <KpiCard label="Utilization ناوگان" value={s.fleet_utilization_pct != null ? `${fmtNum(s.fleet_utilization_pct)}٪` : '—'} sub="شاخص مستقل بهره‌برداری" tone="violet" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">توقفات به تفکیک علت (Planned vs Unplanned)</h3>
              {analytics.by_reason?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={analytics.by_reason} dataKey="hours" nameKey="name" outerRadius={95} label={(e) => `${e.name} (${e.share_pct}%)`}>
                        {analytics.by_reason.map((x: any, i: number) => <Cell key={i} fill={x.color || '#64748b'} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="رکورد توقفی ثبت نشده است" />}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">روند توقفات برنامه‌ای و غیربرنامه‌ای در زمان</h3>
              {analytics.trend?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.trend}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="unplanned_hours" name="توقف غیربرنامه‌ای" stroke="#e11d48" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="planned_hours" name="تعمیرات برنامه‌ای" stroke="#16a34a" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="داده‌ای برای روند توقف وجود ندارد" />}
            </div>
          </div>

          {/* مقایسه Availability در برابر Utilization به ازای هر تجهیز */}
          {analytics.equipment_availability_utilization?.length > 0 && (
            <div className="card p-4 space-y-3">
              <h3 className="text-sm font-extrabold">مقایسه مستقل Availability (دسترس‌پذیری) و Utilization (بهره‌برداری) تجهیزات</h3>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.equipment_availability_utilization}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="code" tick={{ fontSize: 11 }} />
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

          {/* تفکیک توقف بر اساس دسته تجهیز، شیفت، اپراتور، موقعیت و پرتکرارترین خرابی‌ها */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
            {[
              { title: 'پرتکرارترین علل خرابی', rows: analytics.most_frequent_failures || [], labelKey: 'name' },
              { title: 'توقف بر اساس دسته تجهیز', rows: analytics.by_equipment_category || [], labelKey: 'label' },
              { title: 'توقف بر اساس شیفت', rows: analytics.by_shift || [], labelKey: 'shift' },
              { title: 'توقف بر اساس موقعیت / اپراتور', rows: (analytics.by_location || []).length ? analytics.by_location : (analytics.by_operator || []), labelKey: (analytics.by_location || []).length ? 'location' : 'operator' },
            ].map((blk) => (
              <div key={blk.title} className="card p-4">
                <h4 className="mb-2.5 text-xs font-extrabold">{blk.title}</h4>
                {blk.rows.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">—</p> : (
                  <div className="space-y-1.5">
                    {blk.rows.map((r: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 px-2.5 py-1.5 text-xs dark:bg-slate-800/60">
                        <span className="font-bold truncate">{r[blk.labelKey]}</span>
                        <span className="tabular-nums font-extrabold text-rose-600 shrink-0">{fmtNum(r.hours)} س ({r.count})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">فهرست رکوردهای توقف ({records.length})</h3>
            {records.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">رکوردی ثبت نشده است.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ / شیفت</th>
                      <th className="px-2 py-2">تجهیز</th>
                      <th className="px-2 py-2">دسته توقف</th>
                      <th className="px-2 py-2">مدت (ساعت)</th>
                      <th className="px-2 py-2">شرح / اقدام اصلاحی</th>
                      <th className="px-2 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{r.date_jalali} · {r.shift_name || '—'}</td>
                        <td className="px-2 py-2 font-mono font-bold" dir="ltr">{r.equipment_code}</td>
                        <td className="px-2 py-2 font-bold">{r.category_name}</td>
                        <td className="px-2 py-2 tabular-nums font-extrabold text-rose-600">{fmtNum(r.duration_hours)}</td>
                        <td className="px-2 py-2 text-slate-500">{r.description || '—'}</td>
                        <td className="px-2 py-2">
                          {caps.can_delete && !r.daily_report && (
                            <button className="text-rose-600" onClick={async () => { if (!confirm('حذف؟')) return; await deleteFleetDowntimeRecord(r.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* مودال ثبت توقف */}
      <Modal open={recModal} onClose={() => setRecModal(false)} title="ثبت رکورد توقف تجهیز" size="lg" footer={<><button className="btn-ghost" onClick={() => setRecModal(false)}>انصراف</button><button className="btn-primary" onClick={saveRec} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label">تاریخ *</label><JalaliDateInput value={recForm.date} onChange={(iso) => setRecForm({ ...recForm, date: iso })} /></div>
          <div><label className="label">شیفت</label><input className="input" value={recForm.shift_name} onChange={(e) => setRecForm({ ...recForm, shift_name: e.target.value })} /></div>
          <div>
            <label className="label">تجهیز *</label>
            <select className="input" value={recForm.equipment} onChange={(e) => setRecForm({ ...recForm, equipment: e.target.value })}>
              {bootstrap.equipments.filter((e) => !e.is_archived).map((e) => <option key={e.id} value={e.id}>{e.equipment_code} — {e.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">علت توقف *</label>
            <select className="input" value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value })}>
              {bootstrap.downtime_categories.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div><label className="label">مدت توقف (ساعت) *</label><input type="number" step="0.25" min="0.01" max="24" className="input" dir="ltr" value={recForm.duration_hours} onChange={(e) => setRecForm({ ...recForm, duration_hours: e.target.value })} /></div>
          <div><label className="label">نام اپراتور</label><input className="input" value={recForm.operator_name} onChange={(e) => setRecForm({ ...recForm, operator_name: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">شرح علت خرابی / توقف</label><textarea className="input min-h-[56px]" value={recForm.description} onChange={(e) => setRecForm({ ...recForm, description: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">اقدام اصلاحی</label><textarea className="input min-h-[52px]" value={recForm.corrective_action} onChange={(e) => setRecForm({ ...recForm, corrective_action: e.target.value })} /></div>
        </div>
      </Modal>

      {/* مودال دسته‌های توقف */}
      <Modal open={catModal} onClose={() => setCatModal(false)} title="مدیریت دسته‌بندی توقفات ناوگان" size="lg">
        <div className="space-y-4">
          <div className="surface-warm p-3 grid grid-cols-12 gap-2 items-end">
            <div className="col-span-5"><label className="label">عنوان دسته جدید *</label><input className="input" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} /></div>
            <div className="col-span-2"><label className="label">رنگ</label><input type="color" className="input h-10 p-1" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} /></div>
            <div className="col-span-3 pb-2"><label className="flex items-center gap-1.5 text-xs font-bold"><input type="checkbox" checked={catForm.is_planned} onChange={(e) => setCatForm({ ...catForm, is_planned: e.target.checked })} /> برنامه‌ای</label></div>
            <div className="col-span-2"><button type="button" className="btn-primary w-full text-xs" onClick={addCat} disabled={saving}>افزودن</button></div>
          </div>
          <div className="divide-y divide-[#e4ddd2]/70 dark:divide-slate-800">
            {bootstrap.downtime_categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2 text-xs">
                <span className="flex items-center gap-2 font-bold"><span className="h-3 w-3 rounded-full" style={{ background: c.color }} />{c.name} {c.is_planned && <span className="chip">برنامه‌ای</span>}</span>
                <div className="flex gap-2">
                  <button className="btn-ghost !h-7 !px-2 text-[11px]" onClick={async () => { await updateFleetDowntimeCategory(c.id, { is_active: !c.is_active }); onBootstrapReload() }}>{c.is_active ? 'فعال' : 'غیرفعال'}</button>
                  {!c.is_system && caps.can_delete && <button className="text-rose-600" onClick={async () => { await deleteFleetDowntimeCategory(c.id); onBootstrapReload() }}><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  )
}
