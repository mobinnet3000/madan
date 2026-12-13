import { useCallback, useEffect, useState } from 'react'
import { Coins, Plus, Save, Trash2, TrendingUp, Wallet } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  createDrillingBudget,
  createDrillingExpense,
  deleteDrillingBudget,
  deleteDrillingExpense,
  getExplorationCostAnalytics,
  listDrillingBudgets,
  listDrillingExpenses,
} from '../../../api/explorationDrilling'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type {
  DrillingExpense,
  DrillingFilterState,
  DrillingPlannedBudget,
  ExplorationBootstrap,
} from '../types'
import { DrillingFilterBar, KpiCard, fmtMoney, fmtNum } from './SharedUi'

export default function CostManagementSection({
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
  const caps = bootstrap.capabilities

  const [analytics, setAnalytics] = useState<any>(null)
  const [expenses, setExpenses] = useState<DrillingExpense[]>([])
  const [budgets, setBudgets] = useState<DrillingPlannedBudget[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [expModal, setExpModal] = useState(false)
  const [expForm, setExpForm] = useState({
    project: '',
    drill_hole: '',
    equipment: '',
    contractor: '',
    date: todayISO(),
    category: 'contractor',
    amount: '',
    quantity: '',
    unit: '',
    unit_cost: '',
    invoice_number: '',
    description: '',
  })

  const [budModal, setBudModal] = useState(false)
  const [budForm, setBudForm] = useState({
    project: '',
    drill_hole: '',
    category: 'total',
    planned_amount: '',
    planned_cost_per_meter: '',
    notes: '',
  })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [ana, exps, buds] = await Promise.all([
        getExplorationCostAnalytics(tabId, { ...filters }),
        listDrillingExpenses(tabId, { ...filters }),
        listDrillingBudgets(tabId, { project: filters.project, drill_hole: filters.drill_hole }),
      ])
      setAnalytics(ana)
      setExpenses(exps.results)
      setBudgets(buds)
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری داده‌های هزینه و بودجه')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters])

  useEffect(() => {
    load()
  }, [load])

  const saveExpense = async () => {
    if (!expForm.project || (!expForm.amount && !(expForm.quantity && expForm.unit_cost))) {
      notify('پروژه و مبلغ هزینه (یا مقدار و نرخ واحد) الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createDrillingExpense({
        tab: tabId,
        project: Number(expForm.project),
        drill_hole: expForm.drill_hole ? Number(expForm.drill_hole) : null,
        equipment: expForm.equipment ? Number(expForm.equipment) : null,
        contractor: expForm.contractor ? Number(expForm.contractor) : null,
        date: expForm.date,
        category: expForm.category,
        amount: expForm.amount ? Number(expForm.amount) : 0,
        quantity: expForm.quantity ? Number(expForm.quantity) : null,
        unit: expForm.unit,
        unit_cost: expForm.unit_cost ? Number(expForm.unit_cost) : null,
        invoice_number: expForm.invoice_number,
        description: expForm.description,
      })
      notify('هزینه حفاری ثبت شد')
      setExpModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveBudget = async () => {
    if (!budForm.project || !budForm.planned_amount) {
      notify('پروژه و مبلغ بودجه برنامه‌ای الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createDrillingBudget({
        tab: tabId,
        project: Number(budForm.project),
        drill_hole: budForm.drill_hole ? Number(budForm.drill_hole) : null,
        category: budForm.category,
        planned_amount: Number(budForm.planned_amount),
        planned_cost_per_meter: budForm.planned_cost_per_meter ? Number(budForm.planned_cost_per_meter) : null,
        notes: budForm.notes,
      })
      notify('بودجه برنامه‌ای ثبت شد')
      setBudModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const sum = analytics?.summary
  const currency = analytics?.currency || 'تومان'
  const projHoles = expForm.project ? bootstrap.drill_holes.filter((h) => String(h.project) === expForm.project) : bootstrap.drill_holes

  return (
    <div className="space-y-5">
      <DrillingFilterBar bootstrap={bootstrap} filters={filters} onChange={onFiltersChange} showShift={false} />

      <div className="flex flex-wrap items-center justify-end gap-2">
        {caps.can_manage_costs && (
          <>
            <button
              type="button"
              className="btn-ghost text-xs"
              disabled={bootstrap.projects.length === 0}
              onClick={() => {
                setBudForm((p) => ({ ...p, project: p.project || String(bootstrap.projects[0]?.id || '') }))
                setBudModal(true)
              }}
            >
              <Wallet className="h-4 w-4" /> ثبت بودجه برنامه‌ای
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={bootstrap.projects.length === 0}
              onClick={() => {
                setExpForm((p) => ({ ...p, project: p.project || String(bootstrap.projects[0]?.id || '') }))
                setExpModal(true)
              }}
            >
              <Plus className="h-4 w-4" /> ثبت هزینه حفاری
            </button>
          </>
        )}
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? (
        <Loading label="در حال محاسبه هزینه‌ها و انحراف بودجه..." />
      ) : sum ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard label="کل هزینه واقعی حفاری" value={fmtMoney(sum.total_actual_cost, currency)} sub={`${fmtNum(sum.expenses_count, 0)} سند هزینه`} tone="amber" icon={<Coins className="h-5 w-5" />} />
            <KpiCard label="کل بودجه برنامه‌ای" value={fmtMoney(sum.total_planned_cost, currency)} sub={sum.budget_utilization_pct !== null ? `مصرف بودجه: ${fmtNum(sum.budget_utilization_pct)}٪` : ''} tone="sky" icon={<Wallet className="h-5 w-5" />} />
            <KpiCard
              label="انحراف بودجه (واقعی − برنامه‌ای)"
              value={sum.budget_variance !== null ? fmtMoney(sum.budget_variance, currency) : '—'}
              tone={sum.budget_variance !== null && sum.budget_variance > 0 ? 'rose' : 'emerald'}
              icon={<TrendingUp className="h-5 w-5" />}
            />
            <KpiCard label="هزینه هر متر حفاری" value={sum.cost_per_meter !== null ? fmtMoney(sum.cost_per_meter, currency) : '—'} sub={`مبنای متراژ: ${fmtNum(sum.total_drilled_meters)} متر`} tone="emerald" />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">مقایسه هزینه برنامه‌ای در برابر واقعی پروژه‌ها</h3>
              {analytics.by_project?.length ? (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.by_project}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="project_code" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="planned_cost" name="بودجه برنامه‌ای" fill="#efa73f" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="actual_cost" name="هزینه واقعی" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="داده‌ای برای مقایسه هزینه پروژه‌ها وجود ندارد" />
              )}
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">روند هزینه‌های حفاری در طول زمان</h3>
              {analytics.trends?.length ? (
                <div className="h-72 w-full" dir="ltr">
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
              ) : (
                <EmptyState title="روند هزینه‌ای ثبت نشده است" />
              )}
            </div>
          </div>

          {/* تفکیک هزینه بر اساس سرفصل، گمانه، دستگاه و پیمانکار */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="card p-4">
              <h4 className="mb-3 text-xs font-extrabold">هزینه به تفکیک سرفصل</h4>
              {analytics.by_category?.length ? (
                <div className="space-y-2">
                  {analytics.by_category.map((c: any) => (
                    <div key={c.category} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 px-3 py-2 text-xs dark:bg-slate-800/60">
                      <span className="font-bold">{c.label}</span>
                      <span className="tabular-nums font-extrabold">{fmtMoney(c.actual_cost, currency)} <span className="text-slate-400">({fmtNum(c.share_pct)}٪)</span></span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>

            <div className="card p-4">
              <h4 className="mb-3 text-xs font-extrabold">هزینه به تفکیک گمانه (Cost per Drill Hole)</h4>
              {analytics.by_drill_hole?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                        <th className="px-2 py-1.5">گمانه</th>
                        <th className="px-2 py-1.5">هزینه واقعی</th>
                        <th className="px-2 py-1.5">متراژ</th>
                        <th className="px-2 py-1.5">هزینه/متر</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.by_drill_hole.map((h: any) => (
                        <tr key={h.drill_hole_id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                          <td className="px-2 py-1.5 font-mono font-bold" dir="ltr">{h.hole_code}</td>
                          <td className="px-2 py-1.5 tabular-nums font-bold">{fmtMoney(h.actual_cost, currency)}</td>
                          <td className="px-2 py-1.5 tabular-nums">{fmtNum(h.drilled_meters)} م</td>
                          <td className="px-2 py-1.5 tabular-nums">{h.cost_per_meter !== null ? fmtMoney(h.cost_per_meter, currency) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="card p-4">
              <h4 className="mb-3 text-xs font-extrabold">هزینه به تفکیک دستگاه حفاری</h4>
              {analytics.by_equipment?.length ? (
                <div className="space-y-2">
                  {analytics.by_equipment.map((e: any) => (
                    <div key={e.equipment_id} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 px-3 py-2 text-xs dark:bg-slate-800/60">
                      <span className="font-bold">{e.code} — {e.name}</span>
                      <span className="tabular-nums font-extrabold">{fmtMoney(e.actual_cost, currency)}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>

            <div className="card p-4">
              <h4 className="mb-3 text-xs font-extrabold">هزینه به تفکیک پیمانکار</h4>
              {analytics.by_contractor?.length ? (
                <div className="space-y-2">
                  {analytics.by_contractor.map((c: any) => (
                    <div key={c.contractor_id} className="flex items-center justify-between rounded-xl bg-[#fae8ce]/35 px-3 py-2 text-xs dark:bg-slate-800/60">
                      <span className="font-bold">{c.name}</span>
                      <span className="tabular-nums font-extrabold">{fmtMoney(c.actual_cost, currency)}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="py-4 text-center text-xs text-slate-400">—</p>}
            </div>
          </div>

          {/* جدول هزینه‌های ثبت‌شده */}
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">فهرست هزینه‌های ثبت‌شده ({expenses.length})</h3>
            {expenses.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">هزینه‌ای ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                      <th className="px-2.5 py-2">تاریخ</th>
                      <th className="px-2.5 py-2">سرفصل</th>
                      <th className="px-2.5 py-2">پروژه / گمانه</th>
                      <th className="px-2.5 py-2">دستگاه / پیمانکار</th>
                      <th className="px-2.5 py-2">مبلغ</th>
                      <th className="px-2.5 py-2">سند / شرح</th>
                      <th className="px-2.5 py-2">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                        <td className="px-2.5 py-2 tabular-nums">{e.date_jalali}</td>
                        <td className="px-2.5 py-2 font-bold">{e.category_display}</td>
                        <td className="px-2.5 py-2">{e.project_code} {e.drill_hole_code ? `· ${e.drill_hole_code}` : ''}</td>
                        <td className="px-2.5 py-2">{[e.equipment_code, e.contractor_name].filter(Boolean).join(' · ') || '—'}</td>
                        <td className="px-2.5 py-2 tabular-nums font-extrabold text-amber-700 dark:text-amber-400">{fmtMoney(e.amount, currency)}</td>
                        <td className="px-2.5 py-2 text-slate-500">{[e.invoice_number, e.description].filter(Boolean).join(' — ') || '—'}</td>
                        <td className="px-2.5 py-2">
                          {caps.can_delete && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف این هزینه؟')) return; await deleteDrillingExpense(e.id); load() }}>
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

          {budgets.length > 0 && (
            <div className="card p-4">
              <h4 className="mb-2.5 text-xs font-extrabold">ردیف‌های بودجه برنامه‌ای ({budgets.length})</h4>
              <div className="space-y-1.5">
                {budgets.map((b) => (
                  <div key={b.id} className="flex items-center justify-between rounded-xl border border-[#e4ddd2]/70 px-3 py-2 text-xs dark:border-slate-800">
                    <span><b>{b.project_code}</b> {b.drill_hole_code ? `· ${b.drill_hole_code}` : ''} — {b.category_display}</span>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-bold">{fmtMoney(b.planned_amount, currency)}</span>
                      {caps.can_delete && (
                        <button className="text-rose-600" onClick={async () => { if (!confirm('حذف بودجه؟')) return; await deleteDrillingBudget(b.id); load() }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* مودال ثبت هزینه */}
      <Modal
        open={expModal}
        onClose={() => setExpModal(false)}
        title="ثبت هزینه حفاری اکتشافی"
        size="lg"
        footer={<><button className="btn-ghost" onClick={() => setExpModal(false)}>انصراف</button><button className="btn-primary" onClick={saveExpense} disabled={saving}><Save className="h-4 w-4" /> ثبت هزینه</button></>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">پروژه *</label>
            <select className="input" value={expForm.project} onChange={(e) => setExpForm({ ...expForm, project: e.target.value, drill_hole: '' })}>
              <option value="">انتخاب پروژه</option>
              {bootstrap.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">سرفصل هزینه *</label>
            <select className="input" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
              {bootstrap.choices.expense_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">تاریخ هزینه *</label>
            <JalaliDateInput value={expForm.date} onChange={(iso) => setExpForm({ ...expForm, date: iso })} />
          </div>
          <div>
            <label className="label">مبلغ کل هزینه *</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
          </div>
          <div>
            <label className="label">گمانه (اختیاری)</label>
            <select className="input" value={expForm.drill_hole} onChange={(e) => setExpForm({ ...expForm, drill_hole: e.target.value })}>
              <option value="">سطح پروژه</option>
              {projHoles.map((h) => <option key={h.id} value={h.id}>{h.hole_code}</option>)}
            </select>
          </div>
          <div>
            <label className="label">دستگاه حفاری (اختیاری)</label>
            <select className="input" value={expForm.equipment} onChange={(e) => setExpForm({ ...expForm, equipment: e.target.value })}>
              <option value="">—</option>
              {bootstrap.equipments.map((eq) => <option key={eq.id} value={eq.id}>{eq.code} — {eq.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">پیمانکار (اختیاری)</label>
            <select className="input" value={expForm.contractor} onChange={(e) => setExpForm({ ...expForm, contractor: e.target.value })}>
              <option value="">—</option>
              {bootstrap.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">شماره فاکتور / سند</label>
            <input className="input" value={expForm.invoice_number} onChange={(e) => setExpForm({ ...expForm, invoice_number: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">شرح هزینه</label>
            <textarea className="input min-h-[60px]" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* مودال ثبت بودجه */}
      <Modal
        open={budModal}
        onClose={() => setBudModal(false)}
        title="ثبت بودجه برنامه‌ای حفاری"
        footer={<><button className="btn-ghost" onClick={() => setBudModal(false)}>انصراف</button><button className="btn-primary" onClick={saveBudget} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}
      >
        <div className="space-y-3">
          <div>
            <label className="label">پروژه *</label>
            <select className="input" value={budForm.project} onChange={(e) => setBudForm({ ...budForm, project: e.target.value })}>
              <option value="">انتخاب پروژه</option>
              {bootstrap.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">سرفصل بودجه</label>
            <select className="input" value={budForm.category} onChange={(e) => setBudForm({ ...budForm, category: e.target.value })}>
              <option value="total">کل بودجه پروژه / گمانه</option>
              {bootstrap.choices.expense_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">مبلغ بودجه برنامه‌ای *</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={budForm.planned_amount} onChange={(e) => setBudForm({ ...budForm, planned_amount: e.target.value })} />
          </div>
          <div>
            <label className="label">هزینه برنامه‌ای هر متر (اختیاری)</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={budForm.planned_cost_per_meter} onChange={(e) => setBudForm({ ...budForm, planned_cost_per_meter: e.target.value })} />
          </div>
          <div>
            <label className="label">توضیحات</label>
            <textarea className="input" value={budForm.notes} onChange={(e) => setBudForm({ ...budForm, notes: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  )
}
