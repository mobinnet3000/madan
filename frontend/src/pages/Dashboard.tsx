import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Calendar,
  LayoutDashboard,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Save,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useFactory } from '../store/FactoryContext'
import { useAuth } from '../store/AuthContext'
import { ROLE_LABELS, hasPerm } from '../constants'
import { useToast } from '../components/ui/Toast'
import { EmptyState, Loading } from '../components/ui/States'
import Modal from '../components/ui/Modal'
import JalaliDateInput from '../components/ui/JalaliDateInput'
import TabReportPanel from '../components/factoryTabs/TabReportPanel'
import {
  createDashboardItem,
  deleteDashboardItem,
  getDashboardItems,
  getFactoryTabReports,
  runAllDashboardItems,
  updateDashboardItem,
} from '../api/factoryTabs'
import { getUsersPage } from '../api/users'
import { formatDate } from '../utils'
import { tabIcon } from '../utils/tabIcons'
import { getVisibleNavigation } from '../components/layout/navConfig'
import type {
  DashboardColSpan,
  DashboardDateRangeMode,
  FactoryDashboardItem,
  FactoryDashboardItemRun,
  FactoryTabReport,
  ManagedUser,
  Role,
} from '../types'

const DATE_RANGE_LABELS: Record<DashboardDateRangeMode, string> = {
  today: 'امروز',
  '7d': '۷ روز اخیر',
  '30d': '۳۰ روز اخیر',
  jalali_month: 'ماه جاری شمسی',
  custom: 'بازه دلخواه',
  all: 'همه تاریخ‌ها',
}

const COL_SPAN_LABELS: Record<DashboardColSpan, string> = {
  half: 'نصف عرض (۱/۲)',
  full: 'تمام عرض (۱/۱)',
  third: 'یک‌سوم عرض (۱/۳)',
}

const ROLES: Role[] = ['admin', 'manager', 'operator', 'viewer']

function colSpanClass(col: DashboardColSpan): string {
  if (col === 'full') return 'lg:col-span-12'
  if (col === 'third') return 'lg:col-span-4'
  return 'lg:col-span-6'
}

export default function Dashboard() {
  const { selectedFactory, loading: fLoading } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const canManage = isAdmin || hasPerm(user?.permissions, 'settings.manage')

  const [manageOpen, setManageOpen] = useState(() => searchParams.get('manage') === '1')
  const [items, setItems] = useState<FactoryDashboardItem[]>([])
  const [runs, setRuns] = useState<Record<number, FactoryDashboardItemRun>>({})
  const [loading, setLoading] = useState(true)

  // Builder data (for admin)
  const [reports, setReports] = useState<FactoryTabReport[]>([])
  const [factoryUsers, setFactoryUsers] = useState<ManagedUser[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<FactoryDashboardItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<{
    title: string
    report: string
    widget: string
    date_range_mode: DashboardDateRangeMode
    date_from: string
    date_to: string
    col_span: DashboardColSpan
    target_roles: Role[]
    target_users: number[]
    order: number
    is_active: boolean
  }>({
    title: '',
    report: '',
    widget: '',
    date_range_mode: '30d',
    date_from: '',
    date_to: '',
    col_span: 'half',
    target_roles: [],
    target_users: [],
    order: 0,
    is_active: true,
  })

  useEffect(() => {
    if (searchParams.get('manage') === '1' && canManage) {
      setManageOpen(true)
    }
  }, [searchParams, canManage])

  const { visibleParentTabs } = useMemo(
    () => getVisibleNavigation(user, selectedFactory),
    [user, selectedFactory],
  )

  const dashAbortRef = useRef<AbortController | null>(null)

  const loadDashboard = useCallback(async () => {
    if (!selectedFactory) return
    dashAbortRef.current?.abort()
    const ctrl = new AbortController()
    dashAbortRef.current = ctrl
    setLoading(true)
    try {
      if (canManage && manageOpen) {
        const list = await getDashboardItems({ factory: selectedFactory.id, manage: 1 })
        if (ctrl.signal.aborted) return
        setItems(list)
        setRuns({})
      } else {
        const res = await runAllDashboardItems({ factory: selectedFactory.id }, ctrl.signal)
        if (ctrl.signal.aborted) return
        setItems(res.items ?? [])
        const map: Record<number, FactoryDashboardItemRun> = {}
        Object.entries(res.runs ?? {}).forEach(([k, v]) => {
          map[Number(k)] = v
        })
        setRuns(map)
      }
    } catch (e: any) {
      if (ctrl.signal.aborted || e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
      notify(e.message || 'خطا در بارگذاری داشبورد', 'error')
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }, [selectedFactory, canManage, manageOpen, notify])

  useEffect(() => {
    loadDashboard()
    return () => { dashAbortRef.current?.abort() }
  }, [loadDashboard])

  const loadBuilderSources = useCallback(async () => {
    if (!selectedFactory || !canManage) return
    try {
      const [reps, usersPage] = await Promise.all([
        getFactoryTabReports({ factory: selectedFactory.id }),
        getUsersPage(1, 200).catch(() => ({ results: [] as ManagedUser[] })),
      ])
      setReports(reps)
      setFactoryUsers(
        (usersPage.results ?? []).filter(
          (u) => !u.factory || u.factory === selectedFactory.id || u.role === 'admin',
        ),
      )
    } catch {
      // ignore
    }
  }, [selectedFactory, canManage])

  useEffect(() => {
    if (manageOpen || modalOpen) {
      loadBuilderSources()
    }
  }, [manageOpen, modalOpen, loadBuilderSources])

  const selectedReportObj = useMemo(
    () => reports.find((r) => String(r.id) === form.report) ?? null,
    [reports, form.report],
  )

  const openCreateModal = () => {
    setEditing(null)
    const firstReport = reports[0]
    setForm({
      title: '',
      report: firstReport ? String(firstReport.id) : '',
      widget: firstReport?.widgets?.[0] ? String(firstReport.widgets[0].id) : '',
      date_range_mode: '30d',
      date_from: '',
      date_to: '',
      col_span: 'half',
      target_roles: [],
      target_users: [],
      order: items.length,
      is_active: true,
    })
    setModalOpen(true)
  }

  const openEditModal = (it: FactoryDashboardItem) => {
    setEditing(it)
    setForm({
      title: it.title || '',
      report: String(it.report),
      widget: it.widget ? String(it.widget) : '',
      date_range_mode: it.date_range_mode,
      date_from: it.date_from || '',
      date_to: it.date_to || '',
      col_span: it.col_span,
      target_roles: [...(it.target_roles ?? [])],
      target_users: [...(it.target_users ?? [])],
      order: it.order,
      is_active: it.is_active,
    })
    setModalOpen(true)
  }

  const submitItem = async () => {
    if (!selectedFactory) return
    if (!form.report) {
      notify('انتخاب گزارش منبع الزامی است', 'error')
      return
    }
    if (form.date_range_mode === 'custom' && (!form.date_from || !form.date_to)) {
      notify('در حالت بازه دلخواه، تاریخ شروع و پایان الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        factory: selectedFactory.id,
        title: form.title.trim(),
        report: Number(form.report),
        widget: form.widget ? Number(form.widget) : null,
        date_range_mode: form.date_range_mode,
        date_from: form.date_range_mode === 'custom' ? form.date_from : null,
        date_to: form.date_range_mode === 'custom' ? form.date_to : null,
        col_span: form.col_span,
        target_roles: form.target_roles,
        target_users: form.target_users,
        order: Number(form.order) || 0,
        is_active: form.is_active,
      }
      if (editing) {
        await updateDashboardItem(editing.id, payload)
        notify('آیتم داشبورد ویرایش شد')
      } else {
        await createDashboardItem(payload)
        notify('آیتم جدید به داشبورد اضافه شد')
      }
      setModalOpen(false)
      loadDashboard()
    } catch (e: any) {
      notify(e.message || 'خطا در ذخیره', 'error')
    } finally {
      setSaving(false)
    }
  }

  const toggleItemActive = async (it: FactoryDashboardItem) => {
    try {
      await updateDashboardItem(it.id, { is_active: !it.is_active })
      notify(it.is_active ? 'آیتم غیرفعال شد' : 'آیتم فعال شد')
      loadDashboard()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const removeItem = async (it: FactoryDashboardItem) => {
    if (!confirm('این آیتم از داشبورد حذف شود؟')) return
    try {
      await deleteDashboardItem(it.id)
      notify('آیتم از داشبورد حذف شد')
      loadDashboard()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const toggleRole = (r: Role) =>
    setForm((f) => ({
      ...f,
      target_roles: f.target_roles.includes(r)
        ? f.target_roles.filter((x) => x !== r)
        : [...f.target_roles, r],
    }))

  const toggleTargetUser = (uid: number) =>
    setForm((f) => ({
      ...f,
      target_users: f.target_users.includes(uid)
        ? f.target_users.filter((x) => x !== uid)
        : [...f.target_users, uid],
    }))

  const closeManage = () => {
    setManageOpen(false)
    if (searchParams.has('manage')) {
      searchParams.delete('manage')
      setSearchParams(searchParams, { replace: true })
    }
  }

  if (fLoading) return <Loading />
  if (!selectedFactory) return <EmptyState title="کارخانه‌ای انتخاب نشده" description="از نوار بالا کارخانه مورد نظر را انتخاب کنید." />

  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || 'کاربر گرامی'
  const activeItems = items.filter((it) => it.is_active)

  return (
    <div className="space-y-6 py-2">
      {/* هدر خوش‌آمدگویی مطابق تصویر ۱ */}
      <div className="relative text-center space-y-1.5">
        <h1 className="text-2xl font-black tracking-tight text-[#c92127] sm:text-3xl">
          {selectedFactory.name}
        </h1>
        <p className="text-sm font-bold text-[#0f1821] dark:text-slate-200 sm:text-base">
          {displayName}، خوش آمدید.
        </p>

        {canManage && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => (manageOpen ? closeManage() : setManageOpen(true))}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                manageOpen
                  ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                  : 'border border-[#e4ddd2] bg-white/90 text-[#0f1821] hover:border-[#efa73f] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {manageOpen ? 'بستن پنل مدیریت داشبورد' : 'مدیریت و چینش داشبورد'}
            </button>
          </div>
        )}
      </div>

      {/* پنل مدیریت داشبورد توسط ادمین */}
      {canManage && manageOpen && (
        <div className="card-glass p-4 space-y-4 border-2 border-[#efa73f]/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-black text-[#0f1821] dark:text-white">
                <LayoutDashboard className="h-4 w-4 text-[#efa73f]" />
                تنظیم ویجت‌های داشبورد «{selectedFactory.name}»
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                نمودارها و جداول طراحی‌شده در بخش گزارش‌ساز تب‌ها را انتخاب و با بازه تاریخی و سطح دسترسی اکانت‌ها روی صفحه اصلی بچینید.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={openCreateModal} className="btn-primary text-xs">
                <Plus className="h-4 w-4" /> افزودن نمودار / جدول
              </button>
              <button type="button" onClick={closeManage} className="btn-ghost !px-2 text-xs">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
              هنوز هیچ نمودار یا جدولی به داشبورد این کارخانه اضافه نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {items.map((it) => (
                <div
                  key={it.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                    it.is_active
                      ? 'border-[#e4ddd2] bg-white dark:border-slate-700 dark:bg-slate-900'
                      : 'border-dashed border-slate-300 bg-slate-50 opacity-70 dark:border-slate-700 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-black text-[#0f1821] dark:text-white">
                        {it.title || it.widget_title || it.report_name}
                      </span>
                      <span className="chip !text-[10px]">{DATE_RANGE_LABELS[it.date_range_mode]}</span>
                      <span className="chip !text-[10px]">{COL_SPAN_LABELS[it.col_span]}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {[it.parent_tab_name, it.tab_name || (it.report_scope === 'downtime' ? 'توقفات' : null), it.report_name]
                        .filter(Boolean)
                        .join(' ← ')}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                      <Users className="h-3 w-3" />
                      {it.target_roles?.length
                        ? `نقش‌ها: ${it.target_roles.map((r) => ROLE_LABELS[r]).join('، ')}`
                        : 'همه نقش‌ها'}
                      {it.target_users?.length ? ` · ${it.target_users.length} اکانت خاص` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleItemActive(it)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={it.is_active ? 'غیرفعال کردن' : 'فعال کردن'}
                    >
                      {it.is_active ? <PowerOff className="h-4 w-4 text-amber-600" /> : <Power className="h-4 w-4 text-emerald-600" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(it)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title="ویرایش"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(it)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* نمایش ویجت‌های داشبورد ساخته‌شده توسط ادمین */}
      {loading ? (
        <Loading />
      ) : activeItems.length === 0 ? (
        <div className="space-y-6">
          <div className="card-glass mx-auto max-w-2xl p-8 text-center">
            <LayoutDashboard className="mx-auto mb-3 h-10 w-10 text-[#efa73f]" />
            <h2 className="text-base font-black text-[#0f1821] dark:text-white">
              داشبورد اختصاصی این کارخانه هنوز چیدمان نشده است
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {canManage
                ? 'از دکمه «مدیریت و چینش داشبورد» می‌توانید نمودارها و جداول گزارش‌ساز بخش‌های مختلف را برای اکانت‌های این کارخانه روی صفحه اصلی قرار دهید.'
                : 'می‌توانید از منوی بالا وارد بخش‌های عملیاتی زیر شوید.'}
            </p>
            {canManage && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setManageOpen(true)
                    loadBuilderSources().then(() => openCreateModal())
                  }}
                  className="btn-primary text-xs"
                >
                  <Plus className="h-4 w-4" /> افزودن اولین نمودار / جدول به داشبورد
                </button>
              </div>
            )}
          </div>

          {visibleParentTabs.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {visibleParentTabs.map((pt) => {
                const PIcon = tabIcon(pt.icon)
                return (
                  <Link
                    key={pt.id}
                    to={`/parent-tabs/${pt.id}`}
                    className="group rounded-2xl border border-[#e4ddd2] bg-[#fdf6ec]/95 p-5 text-center shadow-subtle transition hover:-translate-y-1 hover:border-[#efa73f] dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#efa73f]/20 text-[#935a1a] dark:text-[#efa73f]">
                      <PIcon className="h-5 w-5" />
                    </div>
                    <div className="text-base font-black text-[#0f1821] dark:text-white">{pt.name}</div>
                    {pt.description && (
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{pt.description}</div>
                    )}
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {activeItems.map((it) => {
            const runData = runs[it.id]
            const meta = runData?.run?.meta as { date_from?: string; date_to?: string } | undefined
            return (
              <div
                key={it.id}
                className={`${colSpanClass(it.col_span)} flex flex-col overflow-hidden rounded-2xl border border-[#e4ddd2] bg-[#fdf6ec]/95 p-4 shadow-subtle dark:border-slate-800 dark:bg-slate-900/95`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#e4ddd2]/80 pb-2.5 dark:border-slate-800">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-black text-[#0f1821] dark:text-white">
                      {it.title || it.widget_title || it.report_name}
                    </h3>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {[it.parent_tab_name, it.tab_name || (it.report_scope === 'downtime' ? 'توقفات خط تولید' : null)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    <Calendar className="h-3.5 w-3.5 text-[#c92127]" />
                    <span>{DATE_RANGE_LABELS[it.date_range_mode]}</span>
                    {meta?.date_from && meta?.date_to && (
                      <span className="hidden sm:inline">
                        ({formatDate(meta.date_from)} تا {formatDate(meta.date_to)})
                      </span>
                    )}
                  </div>
                </div>

                {runData ? (
                  <TabReportPanel run={runData.run} tab={runData.tab} />
                ) : (
                  <div className="py-8 text-center text-xs text-slate-400">در حال بارگذاری یا خطا در اجرای گزارش...</div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* مودال افزودن / ویرایش آیتم داشبورد */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'ویرایش آیتم داشبورد' : 'افزودن نمودار / جدول به داشبورد'}
        subtitle={`کارخانه ${selectedFactory.name}`}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setModalOpen(false)}>انصراف</button>
            <button className="btn-primary" onClick={submitItem} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? '...' : 'ذخیره در داشبورد'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="label">۱. گزارش منبع (از بخش‌های مختلف کارخانه) *</label>
            <select
              className="input"
              value={form.report}
              onChange={(e) => {
                const repId = e.target.value
                const rep = reports.find((r) => String(r.id) === repId)
                setForm({
                  ...form,
                  report: repId,
                  widget: rep?.widgets?.[0] ? String(rep.widgets[0].id) : '',
                })
              }}
            >
              <option value="">— انتخاب گزارش —</option>
              {reports.map((r) => {
                const tabObj = (selectedFactory?.report_tabs ?? []).find((t) => t.id === r.tab)
                const tabLabel = tabObj
                  ? `${tabObj.name}${tabObj.tab_type_badge ? ` (${tabObj.tab_type_badge})` : ''}`
                  : r.scope === 'downtime'
                    ? 'توقفات خط تولید'
                    : `تب #${r.tab}`
                return (
                  <option key={r.id} value={r.id}>
                    {tabLabel} — {r.name} ({r.widgets?.length ?? 0} ویجت)
                  </option>
                )
              })}
            </select>
            {reports.length === 0 && (
              <p className="mt-1 text-[11px] text-amber-600">
                هنوز گزارشی در تب‌ها یا توقفات طراحی نشده است. ابتدا در یکی از تب‌ها وارد «گزارش‌ساز» شوید و یک ویجت بسازید.
              </p>
            )}
          </div>

          <div>
            <label className="label">۲. ویجت مورد نظر (نمودار / جدول / شاخص)</label>
            <select
              className="input"
              value={form.widget}
              onChange={(e) => setForm({ ...form, widget: e.target.value })}
              disabled={!selectedReportObj}
            >
              <option value="">همه ویجت‌های این گزارش</option>
              {(selectedReportObj?.widgets ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} ({w.widget_type})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">عنوان نمایشی (اختیاری)</label>
              <input
                className="input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="پیش‌فرض: عنوان خود ویجت"
              />
            </div>
            <div>
              <label className="label">عرض کارت در داشبورد</label>
              <select
                className="input"
                value={form.col_span}
                onChange={(e) => setForm({ ...form, col_span: e.target.value as DashboardColSpan })}
              >
                {Object.entries(COL_SPAN_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">۳. بازه تاریخی</label>
              <select
                className="input"
                value={form.date_range_mode}
                onChange={(e) => setForm({ ...form, date_range_mode: e.target.value as DashboardDateRangeMode })}
              >
                {Object.entries(DATE_RANGE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">ترتیب نمایش</label>
              <input
                type="number"
                min={0}
                className="input"
                value={form.order}
                onChange={(e) => setForm({ ...form, order: Number(e.target.value) })}
              />
            </div>
          </div>

          {form.date_range_mode === 'custom' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">از تاریخ *</label>
                <JalaliDateInput value={form.date_from} onChange={(v) => setForm({ ...form, date_from: v })} />
              </div>
              <div>
                <label className="label">تا تاریخ *</label>
                <JalaliDateInput value={form.date_to} onChange={(v) => setForm({ ...form, date_to: v })} />
              </div>
            </div>
          )}

          {/* فیلتر نقش‌ها و اکانت‌های کارخانه */}
          <div className="rounded-xl border border-slate-200 p-3 space-y-2.5 dark:border-slate-700">
            <div className="text-xs font-extrabold text-[#0f1821] dark:text-slate-200">
              ۴. نمایش برای نقش‌ها و اکانت‌های کارخانه (در صورت خالی بودن، برای همه نمایش داده می‌شود)
            </div>
            <div className="flex flex-wrap gap-2">
              {ROLES.map((r) => (
                <label key={r} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold cursor-pointer dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={form.target_roles.includes(r)}
                    onChange={() => toggleRole(r)}
                  />
                  {ROLE_LABELS[r]}
                </label>
              ))}
            </div>
            {factoryUsers.length > 0 && (
              <div className="pt-1">
                <div className="mb-1 text-[11px] font-bold text-slate-500">محدود کردن به اکانت‌های خاص (اختیاری):</div>
                <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                  {factoryUsers.map((u) => (
                    <label key={u.id} className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-[11px] font-semibold cursor-pointer dark:bg-slate-800">
                      <input
                        type="checkbox"
                        checked={form.target_users.includes(u.id)}
                        onChange={() => toggleTargetUser(u.id)}
                      />
                      {u.first_name || u.username} (@{u.username})
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            این آیتم در داشبورد فعال باشد
          </label>
        </div>
      </Modal>
    </div>
  )
}
