import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Info, Plus, Save, Timer, Trash2 } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { createHaulageCycle, deleteHaulageCycle, getFleetCycleAnalytics, listHaulageCycles } from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type { FleetBootstrap, FleetFilterState, HaulageCycleRecord } from '../types'
import { FleetFilterBar, KpiCard, StatusPill, fmtNum } from './SharedUi'

export default function HaulageCycleSection({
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

  const [analytics, setAnalytics] = useState<any>(null)
  const [cycles, setCycles] = useState<HaulageCycleRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    truck: '',
    loader: '',
    operator_name: '',
    loading_location: '',
    dumping_location: '',
    material_category: '',
    payload_tonnage: '',
    haul_distance_km: '',
    queueing_min: '3',
    loading_min: '4',
    loaded_haul_min: '12',
    dumping_min: '2',
    empty_return_min: '9',
    next_cycle_wait_min: '1',
    notes: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, list] = await Promise.all([
        getFleetCycleAnalytics(tabId, { ...filters }),
        listHaulageCycles(tabId, { ...filters }),
      ])
      setAnalytics(ana)
      setCycles(list.results)
    } catch (e: any) {
      setError(e?.message || 'خطا در تحلیل چرخه بارگیری و حمل')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const trucks = useMemo(() => bootstrap.equipments.filter((e) => !e.is_archived && !e.is_loader), [bootstrap.equipments])
  const loaders = useMemo(() => bootstrap.equipments.filter((e) => !e.is_archived && e.is_loader), [bootstrap.equipments])

  const liveTotal = useMemo(() => {
    const base =
      (Number(form.queueing_min) || 0) +
      (Number(form.loading_min) || 0) +
      (Number(form.loaded_haul_min) || 0) +
      (Number(form.dumping_min) || 0) +
      (Number(form.empty_return_min) || 0)
    return { base, withWait: base + (Number(form.next_cycle_wait_min) || 0) }
  }, [form])

  const openModal = () => {
    setForm((p) => ({
      ...p,
      truck: p.truck || (trucks[0] ? String(trucks[0].id) : ''),
      loader: p.loader || (loaders[0] ? String(loaders[0].id) : ''),
      material_category: p.material_category || (bootstrap.material_categories[0] ? String(bootstrap.material_categories[0].id) : ''),
    }))
    setModalOpen(true)
  }

  const saveCycle = async () => {
    if (!form.truck || !form.material_category || !form.payload_tonnage) {
      notify('کامیون، نوع ماده و وزن بار الزامی هستند', 'error')
      return
    }
    setSaving(true)
    try {
      await createHaulageCycle({
        tab: tabId,
        date: form.date,
        shift_name: form.shift_name,
        truck: Number(form.truck),
        loader: form.loader ? Number(form.loader) : null,
        operator_name: form.operator_name,
        loading_location: form.loading_location ? Number(form.loading_location) : null,
        dumping_location: form.dumping_location ? Number(form.dumping_location) : null,
        material_category: Number(form.material_category),
        payload_tonnage: Number(form.payload_tonnage),
        haul_distance_km: form.haul_distance_km !== '' ? Number(form.haul_distance_km) : null,
        queueing_min: Number(form.queueing_min || 0),
        loading_min: Number(form.loading_min || 0),
        loaded_haul_min: Number(form.loaded_haul_min || 0),
        dumping_min: Number(form.dumping_min || 0),
        empty_return_min: Number(form.empty_return_min || 0),
        next_cycle_wait_min: Number(form.next_cycle_wait_min || 0),
        data_source: 'manual',
        notes: form.notes,
      })
      notify('سیکل حمل ۶ مرحله‌ای ثبت شد')
      setModalOpen(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const s = analytics?.summary

  return (
    <div className="space-y-5">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity={false} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
          <Info className="h-4 w-4 shrink-0 text-sky-600" />
          <span>تمامی رکوردهای دستی با برچسب <b>«ثبت دستی (Manual)»</b> از داده‌های آینده GPS / FMS / باسکول تفکیک می‌شوند.</span>
        </div>
        {caps.can_create && (
          <button type="button" className="btn-primary text-xs" onClick={openModal} disabled={trucks.length === 0}>
            <Plus className="h-4 w-4" /> ثبت سیکل حمل ۶ مرحله‌ای
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال تحلیل مراحل ۶گانه چرخه بارگیری و حمل..." />
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="میانگین کل چرخه" value={s.avg_cycle_min != null ? fmtNum(s.avg_cycle_min) : '—'} unit="دقیقه" sub={`سیکل معتبر: ${fmtNum(s.valid_cycles, 0)}`} tone="sky" icon={<Timer className="h-5 w-5" />} />
            <KpiCard label="میانگین بار (Payload)" value={s.avg_payload_ton != null ? fmtNum(s.avg_payload_ton) : '—'} unit="تن" tone="emerald" />
            <KpiCard label="کل تناژ سیکل‌ها" value={fmtNum(s.total_tonnage)} unit="تن" tone="amber" />
            <KpiCard label="بهره‌وری حمل" value={s.hauling_productivity_tph != null ? fmtNum(s.hauling_productivity_tph) : '—'} unit="تن/ساعت" tone="violet" />
            <KpiCard label="منبع داده (دستی / تله‌متری)" value={`${fmtNum(s.manual_cycles_count, 0)} / ${fmtNum(s.telemetry_cycles_count, 0)}`} sub="بدون شبیه‌سازی GPS" />
          </div>

          {analytics.bottlenecks?.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 dark:border-rose-900/60 dark:bg-rose-950/30 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4" /> تحلیل گلوگاه‌های چرخه:
              </div>
              {analytics.bottlenecks.map((b: any, i: number) => (
                <div key={i} className="text-xs text-rose-900 dark:text-rose-200"><b>{b.title}:</b> {b.detail}</div>
              ))}
            </div>
          )}

          {/* نمودار توزیع ۶ مرحله + مقایسه حمل پر و بازگشت خالی کامیون‌ها */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">میانگین زمان هر مرحله از چرخه حمل (دقیقه)</h3>
              {analytics.stage_distribution?.some((x: any) => x.avg_min > 0) ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.stage_distribution} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis dataKey="label" type="category" width={135} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="avg_min" name="میانگین (دقیقه)" radius={[0, 6, 6, 0]}>
                        {analytics.stage_distribution.map((st: any, i: number) => <Cell key={i} fill={st.color} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="سیکل حملی ثبت نشده است" />}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">مقایسه زمان حمل پر، بازگشت خالی و صف کامیون‌ها</h3>
              {analytics.by_truck?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.by_truck}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="avg_loaded_min" name="حمل پر (دقیقه)" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="avg_empty_min" name="بازگشت خالی (دقیقه)" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="avg_queue_min" name="صف بارگیری (دقیقه)" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="داده‌ای برای مقایسه کامیون‌ها وجود ندارد" />}
            </div>
          </div>

          {/* جداول تحلیلی: مسیر، بارگیر، شیفت */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="card p-4">
              <h4 className="mb-2.5 text-xs font-extrabold">میانگین چرخه به تفکیک مسیر</h4>
              {analytics.by_route?.length ? (
                <div className="space-y-2">
                  {analytics.by_route.map((rt: any, idx: number) => (
                    <div key={idx} className="rounded-xl bg-[#fae8ce]/35 p-2.5 text-xs dark:bg-slate-800/60">
                      <div className="font-bold">{rt.route}</div>
                      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                        <span>{fmtNum(rt.cycles, 0)} سیکل · {fmtNum(rt.tonnage)} تن</span>
                        <b className="text-sky-700 dark:text-sky-400">{fmtNum(rt.avg_cycle_min)} دقیقه</b>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>

            <div className="card p-4">
              <h4 className="mb-2.5 text-xs font-extrabold">عملکرد تجهیزات بارگیری (زمان بارگیری و صف)</h4>
              {analytics.by_loader?.length ? (
                <div className="space-y-2">
                  {analytics.by_loader.map((ld: any) => (
                    <div key={ld.equipment_id} className="rounded-xl bg-[#fae8ce]/35 p-2.5 text-xs dark:bg-slate-800/60">
                      <div className="font-bold">{ld.code} — {ld.name}</div>
                      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                        <span>بارگیری: <b>{fmtNum(ld.avg_loading_min)} د</b></span>
                        <span>صف: <b className="text-rose-600">{fmtNum(ld.avg_queue_min)} د</b></span>
                        <span>{fmtNum(ld.tonnage)} تن</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>

            <div className="card p-4">
              <h4 className="mb-2.5 text-xs font-extrabold">تعداد سیکل و میانگین چرخه به تفکیک شیفت</h4>
              {analytics.by_shift?.length ? (
                <div className="space-y-2">
                  {analytics.by_shift.map((sh: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 p-2.5 text-xs dark:bg-slate-800/60">
                      <span className="font-bold">{sh.shift}</span>
                      <span className="tabular-nums">{fmtNum(sh.cycles, 0)} سیکل · <b>{fmtNum(sh.avg_cycle_min)} د</b></span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>
          </div>

          {/* جدول سیکل‌های ثبت‌شده */}
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">فهرست سیکل‌های ثبت‌شده ({cycles.length})</h3>
            {cycles.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">سیکلی ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ / شیفت</th>
                      <th className="px-2 py-2">کامیون / بارگیر</th>
                      <th className="px-2 py-2">ماده / بار (تن)</th>
                      <th className="px-2 py-2">صف / بارگیری / پر / تخلیه / خالی</th>
                      <th className="px-2 py-2">کل چرخه</th>
                      <th className="px-2 py-2">منبع</th>
                      <th className="px-2 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cycles.map((c) => (
                      <tr key={c.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{c.date_jalali} · {c.shift_name}</td>
                        <td className="px-2 py-2 font-mono font-bold" dir="ltr">{c.truck_code} {c.loader_code ? `← ${c.loader_code}` : ''}</td>
                        <td className="px-2 py-2">{c.material_name} · <b>{fmtNum(c.payload_tonnage)} ت</b></td>
                        <td className="px-2 py-2 tabular-nums font-mono text-[11px]" dir="ltr">
                          {c.queueing_min} / {c.loading_min} / {c.loaded_haul_min} / {c.dumping_min} / {c.empty_return_min}
                        </td>
                        <td className="px-2 py-2 tabular-nums font-extrabold text-sky-700 dark:text-sky-400">{fmtNum(c.total_cycle_min)} د</td>
                        <td className="px-2 py-2"><StatusPill status={c.data_source} label={c.data_source_display} /></td>
                        <td className="px-2 py-2">
                          {caps.can_delete && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف این سیکل؟')) return; await deleteHaulageCycle(c.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>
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

      {/* مودال ثبت سیکل ۶ مرحله‌ای */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="ثبت رکورد چرخه بارگیری و حمل (۶ مرحله‌ای)"
        size="xl"
        footer={<><button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button><button className="btn-primary" onClick={saveCycle} disabled={saving}><Save className="h-4 w-4" /> ثبت سیکل</button></>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><label className="label">تاریخ *</label><JalaliDateInput value={form.date} onChange={(iso) => setForm({ ...form, date: iso })} /></div>
            <div><label className="label">شیفت *</label><input className="input" value={form.shift_name} onChange={(e) => setForm({ ...form, shift_name: e.target.value })} /></div>
            <div><label className="label">اپراتور</label><input className="input" value={form.operator_name} onChange={(e) => setForm({ ...form, operator_name: e.target.value })} /></div>
            <div>
              <label className="label">دامپتراک / کامیون حمل *</label>
              <select className="input" value={form.truck} onChange={(e) => setForm({ ...form, truck: e.target.value })}>
                <option value="">انتخاب کامیون</option>
                {trucks.map((t) => <option key={t.id} value={t.id}>{t.equipment_code} — {t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">تجهیز بارگیری (بیل/شاوله/لودر)</label>
              <select className="input" value={form.loader} onChange={(e) => setForm({ ...form, loader: e.target.value })}>
                <option value="">—</option>
                {loaders.map((l) => <option key={l.id} value={l.id}>{l.equipment_code} — {l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">نوع ماده معدنی *</label>
              <select className="input" value={form.material_category} onChange={(e) => setForm({ ...form, material_category: e.target.value })}>
                {bootstrap.material_categories.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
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
            <div><label className="label">وزن بار (تن) *</label><input type="number" step="0.1" min="0.1" className="input" dir="ltr" value={form.payload_tonnage} onChange={(e) => setForm({ ...form, payload_tonnage: e.target.value })} /></div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div><label className="label">۱. صف بارگیری (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.queueing_min} onChange={(e) => setForm({ ...form, queueing_min: e.target.value })} /></div>
            <div><label className="label">۲. زمان بارگیری (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.loading_min} onChange={(e) => setForm({ ...form, loading_min: e.target.value })} /></div>
            <div><label className="label">۳. حمل پر (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.loaded_haul_min} onChange={(e) => setForm({ ...form, loaded_haul_min: e.target.value })} /></div>
            <div><label className="label">۴. زمان تخلیه (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.dumping_min} onChange={(e) => setForm({ ...form, dumping_min: e.target.value })} /></div>
            <div><label className="label">۵. بازگشت خالی (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.empty_return_min} onChange={(e) => setForm({ ...form, empty_return_min: e.target.value })} /></div>
            <div><label className="label">۶. انتظار سیکل بعدی (دقیقه)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.next_cycle_wait_min} onChange={(e) => setForm({ ...form, next_cycle_wait_min: e.target.value })} /></div>
          </div>

          <div className="surface-warm p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>مدت چرخه استاندارد (مراحل ۱ تا ۵): <b className="text-sky-700 text-sm">{fmtNum(liveTotal.base)} دقیقه</b></span>
            <span>مدت کل با انتظار بعدی: <b>{fmtNum(liveTotal.withWait)} دقیقه</b></span>
          </div>
        </div>
      </Modal>
    </div>
  )
}
