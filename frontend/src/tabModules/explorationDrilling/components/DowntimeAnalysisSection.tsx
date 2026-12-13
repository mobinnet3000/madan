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
  createDowntimeCategory,
  createDowntimeRecord,
  deleteDowntimeCategory,
  deleteDowntimeRecord,
  getExplorationDowntimeAnalytics,
  listDowntimeRecords,
  updateDowntimeCategory,
} from '../../../api/explorationDrilling'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type {
  DrillingDowntimeRecord,
  DrillingFilterState,
  ExplorationBootstrap,
} from '../types'
import { DrillingFilterBar, KpiCard, fmtNum } from './SharedUi'

export default function DowntimeAnalysisSection({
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

  const [analytics, setAnalytics] = useState<any>(null)
  const [records, setRecords] = useState<DrillingDowntimeRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [catModal, setCatModal] = useState(false)
  const [catForm, setCatForm] = useState({ name: '', code: '', description: '', color: '#d97706', is_planned: false })
  const [recModal, setRecModal] = useState(false)
  const [recForm, setRecForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    equipment: '',
    drill_hole: '',
    contractor: '',
    category: '',
    duration_hours: '1',
    description: '',
    corrective_action: '',
  })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, recs] = await Promise.all([
        getExplorationDowntimeAnalytics(tabId, { ...filters }),
        listDowntimeRecords(tabId, { ...filters }),
      ])
      setAnalytics(ana)
      setRecords(recs.results)
    } catch (e: any) {
      setError(e?.message || 'خطا در دریافت تحلیل توقفات')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const openRecModal = () => {
    setRecForm({
      date: todayISO(),
      shift_name: bootstrap.shift_options[0] || 'شیفت روز',
      equipment: bootstrap.equipments[0] ? String(bootstrap.equipments[0].id) : '',
      drill_hole: bootstrap.drill_holes[0] ? String(bootstrap.drill_holes[0].id) : '',
      contractor: '',
      category: bootstrap.downtime_categories[0] ? String(bootstrap.downtime_categories[0].id) : '',
      duration_hours: '1',
      description: '',
      corrective_action: '',
    })
    setRecModal(true)
  }

  const saveRec = async () => {
    if (!recForm.equipment || !recForm.category || !recForm.duration_hours) {
      notify('دستگاه، دسته توقف و مدت توقف الزامی هستند', 'error')
      return
    }
    setSaving(true)
    try {
      await createDowntimeRecord({
        tab: tabId,
        date: recForm.date,
        shift_name: recForm.shift_name,
        equipment: Number(recForm.equipment),
        drill_hole: recForm.drill_hole ? Number(recForm.drill_hole) : null,
        contractor: recForm.contractor ? Number(recForm.contractor) : null,
        category: Number(recForm.category),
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

  const removeRec = async (r: DrillingDowntimeRecord) => {
    if (!confirm('حذف این رکورد توقف؟')) return
    try {
      await deleteDowntimeRecord(r.id)
      notify('حذف شد')
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const addCategory = async () => {
    if (!catForm.name.trim()) {
      notify('عنوان دسته الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createDowntimeCategory({
        tab: tabId,
        name: catForm.name.trim(),
        code: catForm.code.trim() || undefined,
        description: catForm.description,
        color: catForm.color,
        is_planned: catForm.is_planned,
      })
      notify('دسته توقف جدید افزوده شد')
      setCatForm({ name: '', code: '', description: '', color: '#d97706', is_planned: false })
      await onBootstrapReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const toggleCatActive = async (id: number, isActive: boolean) => {
    try {
      await updateDowntimeCategory(id, { is_active: !isActive })
      await onBootstrapReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const removeCategory = async (id: number) => {
    if (!confirm('حذف این دسته توقف؟')) return
    try {
      await deleteDowntimeCategory(id)
      notify('دسته حذف شد')
      await onBootstrapReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const sum = analytics?.summary

  return (
    <div className="space-y-5">
      <DrillingFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity />

      <div className="flex flex-wrap items-center justify-end gap-2">
        {caps.can_edit && (
          <button type="button" className="btn-ghost text-xs" onClick={() => setCatModal(true)}>
            <Settings2 className="h-4 w-4" /> مدیریت دسته‌های توقف ({bootstrap.downtime_categories.length})
          </button>
        )}
        {caps.can_create && (
          <button type="button" className="btn-primary text-xs" onClick={openRecModal} disabled={bootstrap.equipments.length === 0}>
            <Plus className="h-4 w-4" /> ثبت رکورد توقف
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال تحلیل توقفات و عملکرد دستگاه‌ها..." />
      ) : sum ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="مجموع توقفات تفکیک‌شده" value={fmtNum(sum.categorized_downtime_hours)} unit="ساعت" sub={`تعداد رخداد: ${fmtNum(sum.incidents_count, 0)}`} tone="rose" icon={<Clock className="h-5 w-5" />} />
            <KpiCard label="توقفات برنامه‌ریزی‌نشده" value={fmtNum(sum.unplanned_downtime_hours)} unit="ساعت" tone="amber" icon={<AlertTriangle className="h-5 w-5" />} />
            <KpiCard label="تعمیرات برنامه‌ریزی‌شده" value={fmtNum(sum.planned_downtime_hours)} unit="ساعت" tone="emerald" />
            <KpiCard label="کل توقفات گزارش روزانه" value={fmtNum(sum.report_total_downtime_hours)} unit="ساعت" tone="default" />
          </div>

          {/* نمودارها: توقف بر اساس دسته + روند توقف در زمان */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">توقفات به تفکیک دسته‌بندی</h3>
              {analytics.by_category?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={analytics.by_category} dataKey="hours" nameKey="name" outerRadius={95} label={(e) => `${e.name} (${e.share_pct}%)`}>
                        {analytics.by_category.map((entry: any, i: number) => (
                          <Cell key={i} fill={entry.color || '#64748b'} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="رکورد توقف دسته‌بندی‌شده ثبت نشده است" />
              )}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">روند توقفات در طول زمان</h3>
              {analytics.trend?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.trend}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="unplanned_hours" name="توقف غیربرنامه‌ای (ساعت)" stroke="#e11d48" strokeWidth={2.5} />
                      <Line type="monotone" dataKey="planned_hours" name="تعمیرات برنامه‌ای (ساعت)" stroke="#16a34a" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="داده‌ای برای نمودار روند توقف وجود ندارد" />
              )}
            </div>
          </div>

          {/* مقایسه بهره‌وری، نرخ حفاری و عملکرد برنامه‌ای در برابر واقعی تجهیزات */}
          <div className="card p-4 space-y-4">
            <h3 className="text-sm font-extrabold">مقایسه عملکرد تجهیزات (نرخ حفاری، بهره‌وری و تحقق برنامه)</h3>
            {analytics.equipment_performance?.length ? (
              <>
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.equipment_performance}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="utilization_pct" name="بهره‌وری زمانی (٪)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="availability_pct" name="در دسترس بودن (٪)" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                        <th className="px-2.5 py-2">دستگاه</th>
                        <th className="px-2.5 py-2">متراژ برنامه‌ای</th>
                        <th className="px-2.5 py-2">متراژ واقعی</th>
                        <th className="px-2.5 py-2">تحقق برنامه</th>
                        <th className="px-2.5 py-2">میانگین نرخ (م/س)</th>
                        <th className="px-2.5 py-2">بهره‌وری (٪)</th>
                        <th className="px-2.5 py-2">توقف (ساعت)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.equipment_performance.map((eq: any) => (
                        <tr key={eq.equipment_id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                          <td className="px-2.5 py-2 font-bold">{eq.code} — {eq.name}</td>
                          <td className="px-2.5 py-2 tabular-nums">{fmtNum(eq.planned_meters)}</td>
                          <td className="px-2.5 py-2 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(eq.drilled_meters)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{fmtNum(eq.plan_achievement_pct)}٪</td>
                          <td className="px-2.5 py-2 tabular-nums">{fmtNum(eq.avg_drilling_rate, 3)}</td>
                          <td className="px-2.5 py-2 tabular-nums">{fmtNum(eq.utilization_pct)}٪</td>
                          <td className="px-2.5 py-2 tabular-nums text-rose-600 font-bold">{fmtNum(eq.downtime_hours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="py-6 text-center text-xs text-slate-400">داده‌ای برای مقایسه عملکرد تجهیزات ثبت نشده است.</p>
            )}
          </div>

          {/* تفکیک توقف بر اساس پروژه، پیمانکار و شیفت */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {[
              { title: 'توقف به تفکیک پروژه', rows: analytics.by_project || [], keyName: 'name' },
              { title: 'توقف به تفکیک پیمانکار', rows: analytics.by_contractor || [], keyName: 'name' },
              { title: 'توقف به تفکیک شیفت', rows: analytics.by_shift || [], keyName: 'shift' },
            ].map((blk) => (
              <div key={blk.title} className="card p-4">
                <h4 className="mb-2.5 text-xs font-extrabold">{blk.title}</h4>
                {blk.rows.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">—</p>
                ) : (
                  <div className="space-y-2">
                    {blk.rows.map((item: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 px-3 py-2 text-xs dark:bg-slate-800/60">
                        <span className="font-bold">{item[blk.keyName]}</span>
                        <span className="tabular-nums font-extrabold text-rose-600">{fmtNum(item.hours)} ساعت ({fmtNum(item.count, 0)})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* جدول رکوردهای توقف */}
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">فهرست رکوردهای توقف ({records.length})</h3>
            {records.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">رکورد توقفی در این بازه ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2.5 py-2">تاریخ / شیفت</th>
                      <th className="px-2.5 py-2">دسته توقف</th>
                      <th className="px-2.5 py-2">دستگاه / گمانه</th>
                      <th className="px-2.5 py-2">مدت (ساعت)</th>
                      <th className="px-2.5 py-2">شرح / اقدام اصلاحی</th>
                      <th className="px-2.5 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2.5 py-2 tabular-nums">{r.date_jalali} · {r.shift_name || '—'}</td>
                        <td className="px-2.5 py-2">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.category_color }} />
                            {r.category_name}
                          </span>
                        </td>
                        <td className="px-2.5 py-2">{r.equipment_code} {r.drill_hole_code ? `· ${r.drill_hole_code}` : ''}</td>
                        <td className="px-2.5 py-2 tabular-nums font-extrabold text-rose-600">{fmtNum(r.duration_hours)}</td>
                        <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300">{r.description || '—'}</td>
                        <td className="px-2.5 py-2">
                          {caps.can_delete && !r.daily_report && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={() => removeRec(r)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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

      {/* مودال ثبت رکورد توقف */}
      <Modal
        open={recModal}
        onClose={() => setRecModal(false)}
        title="ثبت رکورد توقف حفاری"
        size="lg"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setRecModal(false)}>انصراف</button>
            <button className="btn-primary" onClick={saveRec} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">تاریخ *</label>
            <JalaliDateInput value={recForm.date} onChange={(iso) => setRecForm({ ...recForm, date: iso })} />
          </div>
          <div>
            <label className="label">شیفت</label>
            <input className="input" value={recForm.shift_name} onChange={(e) => setRecForm({ ...recForm, shift_name: e.target.value })} />
          </div>
          <div>
            <label className="label">دستگاه حفاری *</label>
            <select className="input" value={recForm.equipment} onChange={(e) => setRecForm({ ...recForm, equipment: e.target.value })}>
              <option value="">انتخاب دستگاه</option>
              {bootstrap.equipments.map((eq) => <option key={eq.id} value={eq.id}>{eq.code} — {eq.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">دسته توقف *</label>
            <select className="input" value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value })}>
              {bootstrap.downtime_categories.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">گمانه (اختیاری)</label>
            <select className="input" value={recForm.drill_hole} onChange={(e) => setRecForm({ ...recForm, drill_hole: e.target.value })}>
              <option value="">بدون گمانه</option>
              {bootstrap.drill_holes.map((h) => <option key={h.id} value={h.id}>{h.hole_code}</option>)}
            </select>
          </div>
          <div>
            <label className="label">مدت توقف (ساعت) *</label>
            <input type="number" step="0.25" min="0.01" max="24" className="input" dir="ltr" value={recForm.duration_hours} onChange={(e) => setRecForm({ ...recForm, duration_hours: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">شرح علت توقف</label>
            <textarea className="input min-h-[60px]" value={recForm.description} onChange={(e) => setRecForm({ ...recForm, description: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">اقدام اصلاحی</label>
            <textarea className="input min-h-[54px]" value={recForm.corrective_action} onChange={(e) => setRecForm({ ...recForm, corrective_action: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* مودال مدیریت دسته‌های توقف */}
      <Modal open={catModal} onClose={() => setCatModal(false)} title="مدیریت دسته‌بندی توقفات حفاری" size="lg">
        <div className="space-y-4">
          <div className="surface-warm p-3 grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
            <div className="sm:col-span-4">
              <label className="label">عنوان دسته جدید *</label>
              <input className="input" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
            </div>
            <div className="sm:col-span-3">
              <label className="label">رنگ</label>
              <input type="color" className="input h-10 p-1" value={catForm.color} onChange={(e) => setCatForm({ ...catForm, color: e.target.value })} />
            </div>
            <div className="sm:col-span-3 flex items-center gap-2 pb-2">
              <input type="checkbox" id="ed-cat-planned" checked={catForm.is_planned} onChange={(e) => setCatForm({ ...catForm, is_planned: e.target.checked })} />
              <label htmlFor="ed-cat-planned" className="text-xs font-bold">برنامه‌ریزی‌شده</label>
            </div>
            <div className="sm:col-span-2">
              <button type="button" className="btn-primary w-full text-xs" onClick={addCategory} disabled={saving}>افزودن</button>
            </div>
          </div>

          <div className="divide-y divide-[#e4ddd2]/70 dark:divide-slate-800">
            {bootstrap.downtime_categories.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: cat.color }} />
                  <div>
                    <div className="font-bold">{cat.name} {cat.is_planned && <span className="chip mr-1">برنامه‌ای</span>}</div>
                    {cat.description && <div className="text-[11px] text-slate-500">{cat.description}</div>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-ghost !h-7 !px-2 text-[11px]" onClick={() => toggleCatActive(cat.id, cat.is_active)}>
                    {cat.is_active ? 'فعال' : 'غیرفعال'}
                  </button>
                  {!cat.is_system && caps.can_delete && (
                    <button type="button" className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={() => removeCategory(cat.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  )
}
