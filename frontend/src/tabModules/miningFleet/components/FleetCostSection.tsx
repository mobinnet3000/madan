import { useCallback, useEffect, useState } from 'react'
import { Coins, Fuel, Info, Plus, Save, Trash2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createFleetExpense, deleteFleetExpense, getFleetCostAnalytics, listFleetExpenses } from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type { FleetBootstrap, FleetFilterState, FleetOperationalExpense } from '../types'
import { FleetFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function FleetCostSection({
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
  const [expenses, setExpenses] = useState<FleetOperationalExpense[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    date: todayISO(),
    shift_name: '',
    category: 'fuel',
    equipment: '',
    operating_location: '',
    material_category: '',
    amount: '',
    fuel_liters: '',
    allocation_rule: 'direct_equipment',
    already_in_asset_management: false,
    invoice_number: '',
    description: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, list] = await Promise.all([
        getFleetCostAnalytics(tabId, { ...filters }),
        listFleetExpenses(tabId, { ...filters }),
      ])
      setAnalytics(ana)
      setExpenses(list.results)
    } catch (e: any) {
      setError(e?.message || 'خطا در دریافت تحلیل هزینه‌های استخراج')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const saveExpense = async () => {
    if (!form.amount) {
      notify('مبلغ هزینه الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createFleetExpense({
        tab: tabId,
        date: form.date,
        shift_name: form.shift_name,
        category: form.category,
        equipment: form.equipment ? Number(form.equipment) : null,
        operating_location: form.operating_location ? Number(form.operating_location) : null,
        material_category: form.material_category ? Number(form.material_category) : null,
        amount: Number(form.amount),
        fuel_liters: form.fuel_liters !== '' ? Number(form.fuel_liters) : null,
        allocation_rule: form.allocation_rule,
        already_in_asset_management: form.already_in_asset_management,
        invoice_number: form.invoice_number,
        description: form.description,
      })
      notify('هزینه عملیاتی ثبت شد')
      setModalOpen(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const s = analytics?.summary
  const currency = analytics?.currency || 'تومان'
  const assetRef = analytics?.asset_management_reference

  return (
    <div className="space-y-5">
      <FleetFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showOperator={false} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {assetRef && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <b>اتصال به مدیریت دارایی‌ها (بدون شمارش مضاعف):</b>{' '}
              {assetRef.connected_tabs?.length
                ? `${assetRef.matched_records_count} رکورد منطبق با کد تجهیز/محل مصرف در تب‌های مدیریت دارایی‌ها به مبلغ ${fmtMoney(assetRef.matched_total_amount, currency)} شناسایی شد.`
                : 'تب فعال مدیریت دارایی‌ها در این کارخانه یافت نشد.'}{' '}
              هزینه‌هایی که قبلاً در انبار/دارایی ثبت شده‌اند با تیک عدم شمارش مضاعف از جمع خالص جدا می‌مانند.
            </div>
          </div>
        )}
        {caps.can_manage_costs && (
          <button type="button" className="btn-primary text-xs" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> ثبت هزینه عملیاتی
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال تحلیل هزینه‌های عملیاتی ناوگان..." />
      ) : s ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="کل هزینه عملیاتی خالص" value={fmtMoney(s.total_applicable_cost, currency)} sub={s.excluded_asset_duplicate_cost > 0 ? `تکراری حذف‌شده: ${fmtMoney(s.excluded_asset_duplicate_cost, currency)}` : undefined} tone="amber" icon={<Coins className="h-5 w-5" />} />
            <KpiCard label="هزینه هر تن جابه‌جایی" value={s.cost_per_ton != null ? fmtMoney(s.cost_per_ton, currency) : '—'} sub={`مبنا: ${fmtNum(s.total_tonnage)} تن`} tone="emerald" />
            <KpiCard label="هزینه هر تن ماده معدنی (Ore)" value={s.cost_per_ore_ton != null ? fmtMoney(s.cost_per_ore_ton, currency) : '—'} sub={`ماده معدنی: ${fmtNum(s.ore_tonnage)} تن`} tone="sky" />
            <KpiCard label="سوخت به ازای هر تن" value={s.fuel_per_ton != null ? fmtNum(s.fuel_per_ton, 3) : '—'} unit="لیتر/تن" sub={`کل سوخت: ${fmtNum(s.total_fuel_liters)} لیتر`} tone="violet" icon={<Fuel className="h-5 w-5" />} />
            <KpiCard label="انحراف بودجه (واقعی−برنامه)" value={s.budget_variance != null ? fmtMoney(s.budget_variance, currency) : '—'} sub={`برنامه: ${fmtMoney(s.planned_cost, currency)}`} tone={s.budget_variance != null && s.budget_variance > 0 ? 'rose' : 'emerald'} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">هزینه‌ها به تفکیک سرفصل</h3>
              {analytics.by_category?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.by_category}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="amount" name="مبلغ" fill="#efa73f" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="هزینه‌ای ثبت نشده است" />}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">روند هزینه‌های استخراج در طول زمان</h3>
              {analytics.trends?.length ? (
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.trends}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="amount" name="هزینه" stroke="#c92127" strokeWidth={2.5} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="روند هزینه‌ای ثبت نشده است" />}
            </div>
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">فهرست هزینه‌های ثبت‌شده ({expenses.length})</h3>
            {expenses.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">هزینه‌ای ثبت نشده است.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2 py-2">تاریخ</th>
                      <th className="px-2 py-2">سرفصل</th>
                      <th className="px-2 py-2">تجهیز / موقعیت</th>
                      <th className="px-2 py-2">قاعده تخصیص</th>
                      <th className="px-2 py-2">مبلغ</th>
                      <th className="px-2 py-2">وضعیت دارایی‌ها</th>
                      <th className="px-2 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2 py-2 tabular-nums">{e.date_jalali}</td>
                        <td className="px-2 py-2 font-bold">{e.category_display}</td>
                        <td className="px-2 py-2">{e.equipment_code || e.operating_location_name || 'عمومی ناوگان'}</td>
                        <td className="px-2 py-2">{e.allocation_rule_display}</td>
                        <td className="px-2 py-2 tabular-nums font-extrabold">{fmtMoney(e.amount, currency)}</td>
                        <td className="px-2 py-2">{e.already_in_asset_management ? <span className="chip text-amber-700">ثبت‌شده در دارایی (بدون جمع مجدد)</span> : 'خالص استخراج'}</td>
                        <td className="px-2 py-2">
                          {caps.can_delete && <button className="text-rose-600" onClick={async () => { if (!confirm('حذف؟')) return; await deleteFleetExpense(e.id); load() }}><Trash2 className="h-3.5 w-3.5" /></button>}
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="ثبت هزینه عملیاتی استخراج و ناوگان" size="lg" footer={<><button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button><button className="btn-primary" onClick={saveExpense} disabled={saving}><Save className="h-4 w-4" /> ثبت هزینه</button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label">تاریخ *</label><JalaliDateInput value={form.date} onChange={(iso) => setForm({ ...form, date: iso })} /></div>
          <div>
            <label className="label">سرفصل هزینه *</label>
            <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {bootstrap.choices.expense_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div><label className="label">مبلغ هزینه *</label><input type="number" step="1" min="0" className="input" dir="ltr" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
          <div>
            <label className="label">قاعده تخصیص هزینه</label>
            <select className="input" value={form.allocation_rule} onChange={(e) => setForm({ ...form, allocation_rule: e.target.value })}>
              {bootstrap.choices.allocation_rules.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">تجهیز (اختیاری)</label>
            <select className="input" value={form.equipment} onChange={(e) => setForm({ ...form, equipment: e.target.value })}>
              <option value="">هزینه مشترک ناوگان</option>
              {bootstrap.equipments.filter((e) => !e.is_archived).map((e) => <option key={e.id} value={e.id}>{e.equipment_code} — {e.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">موقعیت عملیاتی</label>
            <select className="input" value={form.operating_location} onChange={(e) => setForm({ ...form, operating_location: e.target.value })}>
              <option value="">کل معدن</option>
              {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div><label className="label">لیتر سوخت (در صورت هزینه سوخت)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={form.fuel_liters} onChange={(e) => setForm({ ...form, fuel_liters: e.target.value })} /></div>
          <div><label className="label">شماره فاکتور / سند</label><input className="input" value={form.invoice_number} onChange={(e) => setForm({ ...form, invoice_number: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={form.already_in_asset_management} onChange={(e) => setForm({ ...form, already_in_asset_management: e.target.checked })} />
              این هزینه قبلاً در ماژول «مدیریت دارایی‌ها / خروجی انبار» ثبت شده است (جهت جلوگیری از شمارش مضاعف)
            </label>
          </div>
          <div className="sm:col-span-2"><label className="label">شرح</label><textarea className="input min-h-[54px]" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  )
}
