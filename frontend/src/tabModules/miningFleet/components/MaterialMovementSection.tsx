import { useCallback, useEffect, useState } from 'react'
import { Layers, Plus, Save, Target, Trash2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  createMaterialCategory,
  createMaterialMovement,
  createProductionTarget,
  deleteMaterialMovement,
  deleteProductionTarget,
  getFleetMaterialAnalytics,
  listMaterialMovements,
  listProductionTargets,
} from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type { FleetBootstrap, FleetFilterState, MaterialMovementRecord, MiningProductionTarget } from '../types'
import { FleetFilterBar, KpiCard, fmtNum } from './SharedUi'

export default function MaterialMovementSection({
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
  const [movements, setMovements] = useState<MaterialMovementRecord[]>([])
  const [targets, setTargets] = useState<MiningProductionTarget[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [movModal, setMovModal] = useState(false)
  const [tgtModal, setTgtModal] = useState(false)
  const [matModal, setMatModal] = useState(false)
  const [saving, setSaving] = useState(false)

  const [movForm, setMovForm] = useState({
    date: todayISO(),
    shift_name: 'شیفت روز',
    equipment: '',
    loader: '',
    loading_location: '',
    dumping_location: '',
    destination: '',
    material_category: '',
    tonnage: '',
    cycles_count: '0',
    grade_pct: '',
    notes: '',
  })
  const [tgtForm, setTgtForm] = useState({
    title: '',
    period_from: todayISO(),
    period_to: todayISO(),
    material_category: '',
    planned_tonnage: '',
    planned_stripping_ratio: '',
    planned_cost: '0',
  })
  const [matForm, setMatForm] = useState({ name: '', classification: 'other', color: '#0ea5e9' })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, list, tgts] = await Promise.all([
        getFleetMaterialAnalytics(tabId, { ...filters }),
        listMaterialMovements(tabId, { ...filters }),
        listProductionTargets(tabId),
      ])
      setAnalytics(ana)
      setMovements(list.results)
      setTargets(tgts)
    } catch (e: any) {
      setError(e?.message || 'خطا در تحلیل جابه‌جایی مواد')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const saveMovement = async () => {
    if (!movForm.equipment || !movForm.material_category || !movForm.tonnage) {
      notify('تجهیز، نوع ماده و تناژ الزامی هستند', 'error')
      return
    }
    setSaving(true)
    try {
      await createMaterialMovement({
        tab: tabId,
        date: movForm.date,
        shift_name: movForm.shift_name,
        equipment: Number(movForm.equipment),
        loader: movForm.loader ? Number(movForm.loader) : null,
        loading_location: movForm.loading_location ? Number(movForm.loading_location) : null,
        dumping_location: movForm.dumping_location ? Number(movForm.dumping_location) : null,
        destination: movForm.destination,
        material_category: Number(movForm.material_category),
        tonnage: Number(movForm.tonnage),
        cycles_count: Number(movForm.cycles_count || 0),
        grade_pct: movForm.grade_pct !== '' ? Number(movForm.grade_pct) : null,
        notes: movForm.notes,
      })
      notify('رکورد جابه‌جایی ماده ثبت شد')
      setMovModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveTarget = async () => {
    if (!tgtForm.planned_tonnage) {
      notify('تناژ هدف برنامه‌ای الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createProductionTarget({
        tab: tabId,
        title: tgtForm.title,
        period_from: tgtForm.period_from,
        period_to: tgtForm.period_to,
        material_category: tgtForm.material_category ? Number(tgtForm.material_category) : null,
        planned_tonnage: Number(tgtForm.planned_tonnage),
        planned_stripping_ratio: tgtForm.planned_stripping_ratio !== '' ? Number(tgtForm.planned_stripping_ratio) : null,
        planned_cost: Number(tgtForm.planned_cost || 0),
      })
      notify('هدف تولید ثبت شد')
      setTgtModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveMatCat = async () => {
    if (!matForm.name.trim()) return
    setSaving(true)
    try {
      await createMaterialCategory({ tab: tabId, ...matForm, name: matForm.name.trim() })
      notify('دسته ماده جدید اضافه شد')
      setMatModal(false)
      setMatForm({ name: '', classification: 'other', color: '#0ea5e9' })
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
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showGranularity={false} showOperator={false} />

      <div className="flex flex-wrap justify-end gap-2">
        {caps.can_edit && (
          <>
            <button type="button" className="btn-ghost text-xs" onClick={() => setMatModal(true)}><Layers className="h-4 w-4" /> افزودن دسته ماده</button>
            <button type="button" className="btn-ghost text-xs" onClick={() => setTgtModal(true)}><Target className="h-4 w-4" /> تعریف هدف تولید</button>
          </>
        )}
        {caps.can_create && (
          <button
            type="button"
            className="btn-primary text-xs"
            disabled={bootstrap.equipments.length === 0}
            onClick={() => {
              setMovForm((p) => ({
                ...p,
                equipment: p.equipment || String(bootstrap.equipments[0]?.id || ''),
                material_category: p.material_category || String(bootstrap.material_categories[0]?.id || ''),
              }))
              setMovModal(true)
            }}
          >
            <Plus className="h-4 w-4" /> ثبت جابه‌جایی مواد
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال محاسبه آمار جابه‌جایی مواد و نسبت باطله‌برداری..." />
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <KpiCard label="کل تناژ جابه‌جاشده" value={fmtNum(s.total_tonnage)} unit="تن" tone="emerald" />
            <KpiCard label="ماده معدنی (Ore)" value={fmtNum(s.ore_tonnage)} unit="تن" tone="sky" />
            <KpiCard label="باطله (Waste)" value={fmtNum(s.waste_tonnage)} unit="تن" />
            <KpiCard label="سنگ کم‌عیار" value={fmtNum(s.low_grade_ore_tonnage)} unit="تن" tone="amber" />
            <KpiCard label="نسبت باطله‌برداری (SR)" value={s.stripping_ratio != null ? fmtNum(s.stripping_ratio, 3) : '—'} sub="Waste / Ore" tone="violet" />
            <KpiCard label="تحقق برنامه تولید" value={s.plan_achievement_pct != null ? `${fmtNum(s.plan_achievement_pct)}٪` : '—'} sub={`هدف: ${fmtNum(s.planned_tonnage)} تن`} tone="emerald" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">تناژ جابه‌جاشده به تفکیک نقطه بارگیری</h3>
              {analytics.by_loading_location?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.by_loading_location}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="tonnage" name="تناژ (تن)" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="داده‌ای ثبت نشده است" />}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">تناژ جابه‌جاشده به تفکیک مقصد / نقطه تخلیه</h3>
              {analytics.by_destination?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.by_destination}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="tonnage" name="تناژ (تن)" fill="#efa73f" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="داده‌ای ثبت نشده است" />}
            </div>
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">رکوردهای جابه‌جایی مواد ({movements.length})</h3>
            {movements.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">رکورد مستقیمی ثبت نشده است (در صورت نبود، آمار بالا از گزارش‌های عملکرد روزانه محاسبه می‌شود).</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ / شیفت</th>
                      <th className="px-2 py-2">تجهیز</th>
                      <th className="px-2 py-2">نوع ماده</th>
                      <th className="px-2 py-2">بارگیری ← مقصد</th>
                      <th className="px-2 py-2">تناژ (تن)</th>
                      <th className="px-2 py-2">سیکل / عیار</th>
                      <th className="px-2 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((m) => (
                      <tr key={m.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{m.date_jalali} · {m.shift_name}</td>
                        <td className="px-2 py-2 font-mono font-bold" dir="ltr">{m.equipment_code}</td>
                        <td className="px-2 py-2 font-bold">{m.material_name}</td>
                        <td className="px-2 py-2">{m.loading_location_name || '—'} ← {m.destination || m.dumping_location_name || '—'}</td>
                        <td className="px-2 py-2 tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">{fmtNum(m.tonnage)}</td>
                        <td className="px-2 py-2 tabular-nums">{m.cycles_count} سیکل {m.grade_pct != null ? `· عیار ${fmtNum(m.grade_pct)}٪` : ''}</td>
                        <td className="px-2 py-2">
                          {caps.can_delete && <button className="text-rose-600" onClick={async () => { if (!confirm('حذف؟')) return; await deleteMaterialMovement(m.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {targets.length > 0 && (
            <div className="card p-4">
              <h4 className="mb-2 text-xs font-extrabold">برنامه‌ها و اهداف تولید ثبت‌شده ({targets.length})</h4>
              <div className="space-y-1.5">
                {targets.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-[#e4ddd2]/70 px-3 py-2 text-xs dark:border-slate-800">
                    <span><b>{t.title || t.material_name}</b> ({t.period_from_jalali} تا {t.period_to_jalali})</span>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-bold">هدف: {fmtNum(t.planned_tonnage)} تن</span>
                      {caps.can_delete && <button className="text-rose-600" onClick={async () => { await deleteProductionTarget(t.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* مودال جابه‌جایی */}
      <Modal open={movModal} onClose={() => setMovModal(false)} title="ثبت رکورد جابه‌جایی مواد معدنی" size="lg" footer={<><button className="btn-ghost" onClick={() => setMovModal(false)}>انصراف</button><button className="btn-primary" onClick={saveMovement} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label">تاریخ *</label><JalaliDateInput value={movForm.date} onChange={(iso) => setMovForm({ ...movForm, date: iso })} /></div>
          <div><label className="label">شیفت *</label><input className="input" value={movForm.shift_name} onChange={(e) => setMovForm({ ...movForm, shift_name: e.target.value })} /></div>
          <div>
            <label className="label">تجهیز *</label>
            <select className="input" value={movForm.equipment} onChange={(e) => setMovForm({ ...movForm, equipment: e.target.value })}>
              {bootstrap.equipments.filter((e) => !e.is_archived).map((e) => <option key={e.id} value={e.id}>{e.equipment_code} — {e.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">نوع ماده معدنی *</label>
            <select className="input" value={movForm.material_category} onChange={(e) => setMovForm({ ...movForm, material_category: e.target.value })}>
              {bootstrap.material_categories.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">نقطه بارگیری</label>
            <select className="input" value={movForm.loading_location} onChange={(e) => setMovForm({ ...movForm, loading_location: e.target.value })}>
              <option value="">—</option>
              {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">نقطه تخلیه</label>
            <select className="input" value={movForm.dumping_location} onChange={(e) => setMovForm({ ...movForm, dumping_location: e.target.value })}>
              <option value="">—</option>
              {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div><label className="label">مقصد (دپو / کارخانه فرآوری)</label><input className="input" value={movForm.destination} onChange={(e) => setMovForm({ ...movForm, destination: e.target.value })} /></div>
          <div><label className="label">تناژ (تن) *</label><input type="number" step="0.1" min="0.01" className="input" dir="ltr" value={movForm.tonnage} onChange={(e) => setMovForm({ ...movForm, tonnage: e.target.value })} /></div>
          <div><label className="label">تعداد سیکل</label><input type="number" min="0" className="input" dir="ltr" value={movForm.cycles_count} onChange={(e) => setMovForm({ ...movForm, cycles_count: e.target.value })} /></div>
          <div><label className="label">عیار (٪ — اختیاری)</label><input type="number" step="0.01" min="0" max="100" className="input" dir="ltr" value={movForm.grade_pct} onChange={(e) => setMovForm({ ...movForm, grade_pct: e.target.value })} /></div>
        </div>
      </Modal>

      {/* مودال هدف تولید */}
      <Modal open={tgtModal} onClose={() => setTgtModal(false)} title="تعریف هدف برنامه‌ای تولید و هزینه" footer={<><button className="btn-ghost" onClick={() => setTgtModal(false)}>انصراف</button><button className="btn-primary" onClick={saveTarget} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="space-y-3">
          <div><label className="label">عنوان برنامه</label><input className="input" placeholder="برنامه ماهانه جبهه ۱" value={tgtForm.title} onChange={(e) => setTgtForm({ ...tgtForm, title: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">از تاریخ</label><JalaliDateInput value={tgtForm.period_from} onChange={(iso) => setTgtForm({ ...tgtForm, period_from: iso })} /></div>
            <div><label className="label">تا تاریخ</label><JalaliDateInput value={tgtForm.period_to} onChange={(iso) => setTgtForm({ ...tgtForm, period_to: iso })} /></div>
          </div>
          <div><label className="label">تناژ هدف (تن) *</label><input type="number" step="1" className="input" dir="ltr" value={tgtForm.planned_tonnage} onChange={(e) => setTgtForm({ ...tgtForm, planned_tonnage: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">نسبت باطله‌برداری هدف</label><input type="number" step="0.01" className="input" dir="ltr" value={tgtForm.planned_stripping_ratio} onChange={(e) => setTgtForm({ ...tgtForm, planned_stripping_ratio: e.target.value })} /></div>
            <div><label className="label">بودجه هزینه برنامه‌ای</label><input type="number" step="1" className="input" dir="ltr" value={tgtForm.planned_cost} onChange={(e) => setTgtForm({ ...tgtForm, planned_cost: e.target.value })} /></div>
          </div>
        </div>
      </Modal>

      {/* مودال دسته ماده */}
      <Modal open={matModal} onClose={() => setMatModal(false)} title="افزودن دسته ماده معدنی" footer={<><button className="btn-ghost" onClick={() => setMatModal(false)}>انصراف</button><button className="btn-primary" onClick={saveMatCat} disabled={saving}>ذخیره</button></>}>
        <div className="space-y-3">
          <div><label className="label">نام دسته ماده *</label><input className="input" value={matForm.name} onChange={(e) => setMatForm({ ...matForm, name: e.target.value })} /></div>
          <div>
            <label className="label">طبقه‌بندی استاندارد</label>
            <select className="input" value={matForm.classification} onChange={(e) => setMatForm({ ...matForm, classification: e.target.value })}>
              {bootstrap.choices.material_classes.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
        </div>
      </Modal>
    </div>
  )
}
