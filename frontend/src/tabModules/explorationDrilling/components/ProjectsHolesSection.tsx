import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Compass,
  FolderKanban,
  Pencil,
  Plus,
  Save,
  Trash2,
  Wrench,
} from 'lucide-react'
import {
  archiveExplorationProject,
  createDrillHole,
  createDrillingEquipment,
  createExplorationProject,
  deleteDrillHole,
  deleteDrillingEquipment,
  deleteExplorationProject,
  updateDrillHole,
  updateDrillingEquipment,
  updateExplorationProject,
} from '../../../api/explorationDrilling'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import type {
  DrillHole,
  DrillingEquipment,
  ExplorationBootstrap,
  ExplorationProject,
} from '../types'
import { KpiCard, StatusBadge, fmtMoney, fmtNum } from './SharedUi'

type InnerSub = 'projects' | 'holes' | 'equipment'

export default function ProjectsHolesSection({
  tabId,
  bootstrap,
  onReload,
}: {
  tabId: number
  bootstrap: ExplorationBootstrap
  onReload: () => Promise<void>
}) {
  const { notify } = useToast()
  const caps = bootstrap.capabilities
  const [sub, setSub] = useState<InnerSub>('projects')
  const [showArchived, setShowArchived] = useState(false)
  const [holeProjectFilter, setHoleProjectFilter] = useState('')
  const [holeStatusFilter, setHoleStatusFilter] = useState('')

  // ── Project Modal state ──
  const [projModal, setProjModal] = useState(false)
  const [editingProj, setEditingProj] = useState<ExplorationProject | null>(null)
  const [projForm, setProjForm] = useState({
    code: '',
    name: '',
    location: '',
    start_date: '',
    planned_end_date: '',
    planned_total_meters: '0',
    planned_budget: '0',
    currency: 'تومان',
    status: 'active',
    project_manager_name: '',
    description: '',
    notes: '',
  })

  // ── Hole Modal state ──
  const [holeModal, setHoleModal] = useState(false)
  const [editingHole, setEditingHole] = useState<DrillHole | null>(null)
  const [holeForm, setHoleForm] = useState({
    project: '',
    hole_code: '',
    planned_depth: '',
    actual_depth: '0',
    coord_x: '',
    coord_y: '',
    coord_z: '',
    azimuth: '',
    dip: '-90',
    start_date: '',
    completion_date: '',
    contractor: '',
    equipment: '',
    drilling_method: 'diamond_core',
    core_diameter: 'HQ',
    technical_specs: '',
    status: 'planned',
    notes: '',
  })

  // ── Equipment Modal state ──
  const [eqModal, setEqModal] = useState(false)
  const [editingEq, setEditingEq] = useState<DrillingEquipment | null>(null)
  const [eqForm, setEqForm] = useState({
    code: '',
    name: '',
    rig_type: 'diamond_core',
    manufacturer: '',
    model_name: '',
    serial_number: '',
    max_depth_capacity_m: '',
    contractor: '',
    linked_device: '',
    status: 'active',
    hourly_operating_cost: '0',
    notes: '',
  })

  const [saving, setSaving] = useState(false)

  // Summary metrics (Section 3A dashboard metrics)
  const summary = useMemo(() => {
    const activeProjects = bootstrap.projects.filter((p) => !p.is_archived)
    const holes = bootstrap.drill_holes.filter((h) => h.status !== 'cancelled')
    const plannedFromProjects = activeProjects.reduce((s, p) => s + Number(p.planned_total_meters || 0), 0)
    const plannedFromHoles = holes.reduce((s, h) => s + Number(h.planned_depth || 0), 0)
    const plannedMeters = Math.max(plannedFromProjects, plannedFromHoles)
    const completedMeters = holes.reduce((s, h) => s + Number(h.actual_depth || 0), 0)
    const remainingMeters = Math.max(plannedMeters - completedMeters, 0)
    const pct = plannedMeters > 0 ? (completedMeters / plannedMeters) * 100 : 0
    return {
      plannedMeters,
      completedMeters,
      remainingMeters,
      plannedHoles: holes.length,
      completedHoles: holes.filter((h) => h.status === 'completed').length,
      inProgressHoles: holes.filter((h) => h.status === 'in_progress').length,
      pct,
    }
  }, [bootstrap.projects, bootstrap.drill_holes])

  const visibleProjects = useMemo(
    () => bootstrap.projects.filter((p) => (showArchived ? p.is_archived : !p.is_archived)),
    [bootstrap.projects, showArchived],
  )

  const visibleHoles = useMemo(
    () =>
      bootstrap.drill_holes.filter((h) => {
        if (holeProjectFilter && String(h.project) !== holeProjectFilter) return false
        if (holeStatusFilter && h.status !== holeStatusFilter) return false
        return true
      }),
    [bootstrap.drill_holes, holeProjectFilter, holeStatusFilter],
  )

  // ── Project CRUD ──
  const openCreateProj = () => {
    setEditingProj(null)
    setProjForm({
      code: '',
      name: '',
      location: '',
      start_date: '',
      planned_end_date: '',
      planned_total_meters: '0',
      planned_budget: '0',
      currency: bootstrap.tab.type_config?.default_currency || 'تومان',
      status: 'active',
      project_manager_name: '',
      description: '',
      notes: '',
    })
    setProjModal(true)
  }
  const openEditProj = (p: ExplorationProject) => {
    setEditingProj(p)
    setProjForm({
      code: p.code,
      name: p.name,
      location: p.location || '',
      start_date: p.start_date || '',
      planned_end_date: p.planned_end_date || '',
      planned_total_meters: String(p.planned_total_meters ?? 0),
      planned_budget: String(p.planned_budget ?? 0),
      currency: p.currency || 'تومان',
      status: p.status,
      project_manager_name: p.project_manager_name || '',
      description: p.description || '',
      notes: p.notes || '',
    })
    setProjModal(true)
  }
  const saveProj = async () => {
    if (!projForm.code.trim() || !projForm.name.trim()) {
      notify('کد و نام پروژه الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        code: projForm.code.trim(),
        name: projForm.name.trim(),
        location: projForm.location,
        start_date: projForm.start_date || null,
        planned_end_date: projForm.planned_end_date || null,
        planned_total_meters: Number(projForm.planned_total_meters || 0),
        planned_budget: Number(projForm.planned_budget || 0),
        currency: projForm.currency || 'تومان',
        status: projForm.status,
        project_manager_name: projForm.project_manager_name,
        description: projForm.description,
        notes: projForm.notes,
      }
      if (editingProj) await updateExplorationProject(editingProj.id, payload)
      else await createExplorationProject(payload)
      notify(editingProj ? 'پروژه ویرایش شد' : 'پروژه جدید ایجاد شد')
      setProjModal(false)
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }
  const toggleArchiveProj = async (p: ExplorationProject) => {
    try {
      await archiveExplorationProject(p.id, !p.is_archived)
      notify(p.is_archived ? 'پروژه از بایگانی خارج شد' : 'پروژه بایگانی شد')
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }
  const removeProj = async (p: ExplorationProject) => {
    if (!confirm(`آیا از حذف پروژه «${p.name}» و گمانه‌های مرتبط مطمئن هستید؟`)) return
    try {
      await deleteExplorationProject(p.id)
      notify('پروژه حذف شد')
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  // ── Drill Hole CRUD ──
  const openCreateHole = () => {
    setEditingHole(null)
    const firstProj = bootstrap.projects.find((p) => !p.is_archived)
    setHoleForm({
      project: firstProj ? String(firstProj.id) : '',
      hole_code: '',
      planned_depth: '',
      actual_depth: '0',
      coord_x: '',
      coord_y: '',
      coord_z: '',
      azimuth: '',
      dip: '-90',
      start_date: '',
      completion_date: '',
      contractor: '',
      equipment: '',
      drilling_method: 'diamond_core',
      core_diameter: 'HQ',
      technical_specs: '',
      status: 'planned',
      notes: '',
    })
    setHoleModal(true)
  }
  const openEditHole = (h: DrillHole) => {
    setEditingHole(h)
    setHoleForm({
      project: String(h.project),
      hole_code: h.hole_code,
      planned_depth: String(h.planned_depth ?? ''),
      actual_depth: String(h.actual_depth ?? 0),
      coord_x: h.coord_x != null ? String(h.coord_x) : '',
      coord_y: h.coord_y != null ? String(h.coord_y) : '',
      coord_z: h.coord_z != null ? String(h.coord_z) : '',
      azimuth: h.azimuth != null ? String(h.azimuth) : '',
      dip: h.dip != null ? String(h.dip) : '',
      start_date: h.start_date || '',
      completion_date: h.completion_date || '',
      contractor: h.contractor ? String(h.contractor) : '',
      equipment: h.equipment ? String(h.equipment) : '',
      drilling_method: h.drilling_method || 'diamond_core',
      core_diameter: h.core_diameter || '',
      technical_specs: h.technical_specs || '',
      status: h.status,
      notes: h.notes || '',
    })
    setHoleModal(true)
  }
  const saveHole = async () => {
    if (!holeForm.project || !holeForm.hole_code.trim() || !holeForm.planned_depth) {
      notify('پروژه، کد گمانه و عمق برنامه‌ای الزامی هستند', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        project: Number(holeForm.project),
        hole_code: holeForm.hole_code.trim(),
        planned_depth: Number(holeForm.planned_depth),
        actual_depth: Number(holeForm.actual_depth || 0),
        coord_x: holeForm.coord_x !== '' ? Number(holeForm.coord_x) : null,
        coord_y: holeForm.coord_y !== '' ? Number(holeForm.coord_y) : null,
        coord_z: holeForm.coord_z !== '' ? Number(holeForm.coord_z) : null,
        azimuth: holeForm.azimuth !== '' ? Number(holeForm.azimuth) : null,
        dip: holeForm.dip !== '' ? Number(holeForm.dip) : null,
        start_date: holeForm.start_date || null,
        completion_date: holeForm.completion_date || null,
        contractor: holeForm.contractor ? Number(holeForm.contractor) : null,
        equipment: holeForm.equipment ? Number(holeForm.equipment) : null,
        drilling_method: holeForm.drilling_method,
        core_diameter: holeForm.core_diameter,
        technical_specs: holeForm.technical_specs,
        status: holeForm.status,
        notes: holeForm.notes,
      }
      if (editingHole) await updateDrillHole(editingHole.id, payload)
      else await createDrillHole(payload)
      notify(editingHole ? 'گمانه ویرایش شد' : 'گمانه جدید ثبت شد')
      setHoleModal(false)
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }
  const removeHole = async (h: DrillHole) => {
    if (!confirm(`آیا از حذف گمانه «${h.hole_code}» مطمئن هستید؟`)) return
    try {
      await deleteDrillHole(h.id)
      notify('گمانه حذف شد')
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  // ── Equipment CRUD ──
  const openCreateEq = () => {
    setEditingEq(null)
    setEqForm({
      code: '',
      name: '',
      rig_type: 'diamond_core',
      manufacturer: '',
      model_name: '',
      serial_number: '',
      max_depth_capacity_m: '',
      contractor: '',
      linked_device: '',
      status: 'active',
      hourly_operating_cost: '0',
      notes: '',
    })
    setEqModal(true)
  }
  const openEditEq = (eq: DrillingEquipment) => {
    setEditingEq(eq)
    setEqForm({
      code: eq.code,
      name: eq.name,
      rig_type: eq.rig_type,
      manufacturer: eq.manufacturer || '',
      model_name: eq.model_name || '',
      serial_number: eq.serial_number || '',
      max_depth_capacity_m: eq.max_depth_capacity_m != null ? String(eq.max_depth_capacity_m) : '',
      contractor: eq.contractor ? String(eq.contractor) : '',
      linked_device: eq.linked_device ? String(eq.linked_device) : '',
      status: eq.status,
      hourly_operating_cost: String(eq.hourly_operating_cost ?? 0),
      notes: eq.notes || '',
    })
    setEqModal(true)
  }
  const saveEq = async () => {
    if (!eqForm.code.trim() || !eqForm.name.trim()) {
      notify('کد و نام دستگاه حفاری الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        code: eqForm.code.trim(),
        name: eqForm.name.trim(),
        rig_type: eqForm.rig_type,
        manufacturer: eqForm.manufacturer,
        model_name: eqForm.model_name,
        serial_number: eqForm.serial_number,
        max_depth_capacity_m: eqForm.max_depth_capacity_m !== '' ? Number(eqForm.max_depth_capacity_m) : null,
        contractor: eqForm.contractor ? Number(eqForm.contractor) : null,
        linked_device: eqForm.linked_device ? Number(eqForm.linked_device) : null,
        status: eqForm.status,
        hourly_operating_cost: Number(eqForm.hourly_operating_cost || 0),
        notes: eqForm.notes,
      }
      if (editingEq) await updateDrillingEquipment(editingEq.id, payload)
      else await createDrillingEquipment(payload)
      notify(editingEq ? 'دستگاه حفاری ویرایش شد' : 'دستگاه حفاری جدید ثبت شد')
      setEqModal(false)
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }
  const removeEq = async (eq: DrillingEquipment) => {
    if (!confirm(`حذف دستگاه «${eq.code} - ${eq.name}»؟`)) return
    try {
      await deleteDrillingEquipment(eq.id)
      notify('دستگاه حذف شد')
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  return (
    <div className="space-y-5">
      {/* شاخص‌های خلاصه پروژه‌ها و گمانه‌ها */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard label="کل متراژ برنامه‌ای" value={fmtNum(summary.plannedMeters)} unit="متر" tone="amber" />
        <KpiCard label="کل متراژ انجام‌شده" value={fmtNum(summary.completedMeters)} unit="متر" tone="emerald" />
        <KpiCard label="متراژ باقی‌مانده" value={fmtNum(summary.remainingMeters)} unit="متر" tone="sky" />
        <KpiCard label="گمانه‌های برنامه‌ای" value={fmtNum(summary.plannedHoles, 0)} unit="حلقه" />
        <KpiCard label="گمانه‌های تکمیل‌شده" value={fmtNum(summary.completedHoles, 0)} unit={`فعال: ${fmtNum(summary.inProgressHoles, 0)}`} tone="emerald" />
        <KpiCard label="پیشرفت کلی پروژه" value={`${fmtNum(summary.pct)}٪`} tone="violet" />
      </div>

      {/* زیرتب‌های داخلی */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tab-pill-bar">
          <button className={`tab-pill ${sub === 'projects' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('projects')}>
            <FolderKanban className="h-4 w-4" /> پروژه‌های اکتشافی ({bootstrap.projects.length})
          </button>
          <button className={`tab-pill ${sub === 'holes' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('holes')}>
            <Compass className="h-4 w-4" /> گمانه‌ها ({bootstrap.drill_holes.length})
          </button>
          <button className={`tab-pill ${sub === 'equipment' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('equipment')}>
            <Wrench className="h-4 w-4" /> دستگاه‌های حفاری ({bootstrap.equipments.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {sub === 'projects' && (
            <>
              <button type="button" className="btn-ghost text-xs" onClick={() => setShowArchived(!showArchived)}>
                {showArchived ? 'نمایش پروژه‌های فعال' : 'مشاهده بایگانی'}
              </button>
              {caps.can_create && (
                <button type="button" className="btn-primary text-xs" onClick={openCreateProj}>
                  <Plus className="h-4 w-4" /> پروژه جدید
                </button>
              )}
            </>
          )}
          {sub === 'holes' && caps.can_create && (
            <button type="button" className="btn-primary text-xs" onClick={openCreateHole}>
              <Plus className="h-4 w-4" /> ثبت گمانه جدید
            </button>
          )}
          {sub === 'equipment' && caps.can_create && (
            <button type="button" className="btn-primary text-xs" onClick={openCreateEq}>
              <Plus className="h-4 w-4" /> ثبت دستگاه حفاری
            </button>
          )}
        </div>
      </div>

      {/* ── جدول پروژه‌ها ── */}
      {sub === 'projects' && (
        <div className="card p-4">
          {visibleProjects.length === 0 ? (
            <EmptyState
              title={showArchived ? 'پروژه بایگانی‌شده‌ای وجود ندارد' : 'هنوز پروژه حفاری اکتشافی ثبت نشده است'}
              description="با تعریف پروژه، می‌توانید گمانه‌ها، گزارش‌های روزانه، مغزه‌گیری و بودجه حفاری را به آن متصل کنید."
              action={caps.can_create && !showArchived ? <button className="btn-primary text-xs" onClick={openCreateProj}><Plus className="h-4 w-4" /> ایجاد اولین پروژه</button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-3 py-2.5">کد پروژه</th>
                    <th className="px-3 py-2.5">نام پروژه / محدوده</th>
                    <th className="px-3 py-2.5">وضعیت</th>
                    <th className="px-3 py-2.5">متراژ (واقعی / برنامه‌ای)</th>
                    <th className="px-3 py-2.5">پیشرفت</th>
                    <th className="px-3 py-2.5">گمانه‌ها</th>
                    <th className="px-3 py-2.5">بودجه برنامه‌ای</th>
                    <th className="px-3 py-2.5">تاریخ شروع</th>
                    <th className="px-3 py-2.5">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProjects.map((p) => (
                    <tr key={p.id} className="border-b border-[#e4ddd2]/60 hover:bg-[#fae8ce]/25 dark:border-slate-800/60 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5 font-mono font-bold" dir="ltr">{p.code}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-extrabold text-[#0f1821] dark:text-white">{p.name}</div>
                        {p.location && <div className="text-[11px] text-slate-500">{p.location}</div>}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={p.status} label={p.status_display} /></td>
                      <td className="px-3 py-2.5 tabular-nums">
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(p.completed_meters)}</span>
                        {' / '}
                        <span>{fmtNum(p.planned_total_meters || p.holes_planned_meters)} م</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, p.completion_pct || 0)}%` }} />
                          </div>
                          <span className="tabular-nums font-bold">{fmtNum(p.completion_pct)}٪</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {fmtNum(p.completed_holes_count, 0)} / {fmtNum(p.planned_holes_count, 0)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">{fmtMoney(p.planned_budget, p.currency)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{p.start_date_jalali || '—'}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          {caps.can_edit && (
                            <>
                              <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" title="ویرایش" onClick={() => openEditProj(p)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button className="rounded-lg p-1.5 hover:bg-amber-50 text-amber-700 dark:hover:bg-amber-950/40" title={p.is_archived ? 'خروج از بایگانی' : 'بایگانی'} onClick={() => toggleArchiveProj(p)}>
                                {p.is_archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                              </button>
                            </>
                          )}
                          {caps.can_delete && (
                            <button className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" title="حذف" onClick={() => removeProj(p)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── جدول گمانه‌ها ── */}
      {sub === 'holes' && (
        <div className="card p-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-56">
              <label className="label">فیلتر پروژه</label>
              <select className="input" value={holeProjectFilter} onChange={(e) => setHoleProjectFilter(e.target.value)}>
                <option value="">همه پروژه‌ها</option>
                {bootstrap.projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                ))}
              </select>
            </div>
            <div className="w-48">
              <label className="label">وضعیت گمانه</label>
              <select className="input" value={holeStatusFilter} onChange={(e) => setHoleStatusFilter(e.target.value)}>
                <option value="">همه وضعیت‌ها</option>
                {bootstrap.choices.hole_statuses.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
          </div>

          {visibleHoles.length === 0 ? (
            <EmptyState
              title="گمانه‌ای یافت نشد"
              description="گمانه‌های اکتشافی را ثبت کنید و مختصات، عمق برنامه‌ای، دستگاه و پیمانکار هر گمانه را مشخص نمایید."
              action={caps.can_create ? <button className="btn-primary text-xs" onClick={openCreateHole}><Plus className="h-4 w-4" /> ثبت گمانه</button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-2.5 py-2">کد گمانه</th>
                    <th className="px-2.5 py-2">پروژه</th>
                    <th className="px-2.5 py-2">وضعیت</th>
                    <th className="px-2.5 py-2">عمق (واقعی / برنامه‌ای)</th>
                    <th className="px-2.5 py-2">مختصات (X, Y, Z)</th>
                    <th className="px-2.5 py-2">روش / قطر</th>
                    <th className="px-2.5 py-2">دستگاه</th>
                    <th className="px-2.5 py-2">پیمانکار</th>
                    <th className="px-2.5 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleHoles.map((h) => (
                    <tr key={h.id} className="border-b border-[#e4ddd2]/60 hover:bg-[#fae8ce]/25 dark:border-slate-800/60 dark:hover:bg-slate-800/40">
                      <td className="px-2.5 py-2 font-mono font-extrabold" dir="ltr">{h.hole_code}</td>
                      <td className="px-2.5 py-2">{h.project_code} — {h.project_name}</td>
                      <td className="px-2.5 py-2"><StatusBadge status={h.status} label={h.status_display} /></td>
                      <td className="px-2.5 py-2 tabular-nums">
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">{fmtNum(h.actual_depth)}</span>
                        {' / '}
                        {fmtNum(h.planned_depth)} م
                        <span className="mr-1 text-[10px] text-slate-500">({fmtNum(h.progress_pct, 1)}٪)</span>
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[11px]" dir="ltr">
                        {h.coord_x != null || h.coord_y != null ? `${h.coord_x ?? '-'}, ${h.coord_y ?? '-'}, ${h.coord_z ?? '-'}` : '—'}
                      </td>
                      <td className="px-2.5 py-2">
                        {h.drilling_method_display}
                        {h.core_diameter ? ` (${h.core_diameter})` : ''}
                      </td>
                      <td className="px-2.5 py-2">{h.equipment_code ? `${h.equipment_code} - ${h.equipment_name}` : '—'}</td>
                      <td className="px-2.5 py-2">{h.contractor_name || '—'}</td>
                      <td className="px-2.5 py-2">
                        <div className="flex gap-1">
                          {caps.can_edit && (
                            <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => openEditHole(h)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {caps.can_delete && (
                            <button className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" onClick={() => removeHole(h)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── جدول دستگاه‌های حفاری ── */}
      {sub === 'equipment' && (
        <div className="card p-4">
          {bootstrap.equipments.length === 0 ? (
            <EmptyState
              title="دستگاه حفاری ثبت نشده است"
              description="دستگاه‌ها (دکل‌ها) را ثبت کنید تا در گمانه‌ها، گزارش روزانه و تحلیل توقفات قابل انتخاب باشند."
              action={caps.can_create ? <button className="btn-primary text-xs" onClick={openCreateEq}><Plus className="h-4 w-4" /> ثبت دستگاه</button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-3 py-2">کد دستگاه</th>
                    <th className="px-3 py-2">نام و مدل</th>
                    <th className="px-3 py-2">نوع حفاری</th>
                    <th className="px-3 py-2">ظرفیت عمق</th>
                    <th className="px-3 py-2">پیمانکار</th>
                    <th className="px-3 py-2">وضعیت</th>
                    <th className="px-3 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {bootstrap.equipments.map((eq) => (
                    <tr key={eq.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr">{eq.code}</td>
                      <td className="px-3 py-2">
                        <div className="font-bold">{eq.name}</div>
                        {(eq.manufacturer || eq.model_name) && <div className="text-[11px] text-slate-500">{[eq.manufacturer, eq.model_name].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td className="px-3 py-2">{eq.rig_type_display}</td>
                      <td className="px-3 py-2 tabular-nums">{eq.max_depth_capacity_m ? `${fmtNum(eq.max_depth_capacity_m)} متر` : '—'}</td>
                      <td className="px-3 py-2">{eq.contractor_name || '—'}</td>
                      <td className="px-3 py-2"><StatusBadge status={eq.status} label={eq.status_display} /></td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1">
                          {caps.can_edit && (
                            <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => openEditEq(eq)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {caps.can_delete && (
                            <button className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40" onClick={() => removeEq(eq)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── مودال پروژه ── */}
      <Modal
        open={projModal}
        onClose={() => setProjModal(false)}
        title={editingProj ? 'ویرایش پروژه حفاری اکتشافی' : 'تعریف پروژه حفاری اکتشافی جدید'}
        size="lg"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setProjModal(false)}>انصراف</button>
            <button className="btn-primary" onClick={saveProj} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? 'در حال ذخیره...' : 'ذخیره پروژه'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">کد یکتای پروژه *</label>
            <input className="input font-mono" dir="ltr" placeholder="EXP-1405-01" value={projForm.code} onChange={(e) => setProjForm({ ...projForm, code: e.target.value })} />
          </div>
          <div>
            <label className="label">نام پروژه *</label>
            <input className="input" value={projForm.name} onChange={(e) => setProjForm({ ...projForm, name: e.target.value })} />
          </div>
          <div>
            <label className="label">موقعیت / محدوده</label>
            <input className="input" value={projForm.location} onChange={(e) => setProjForm({ ...projForm, location: e.target.value })} />
          </div>
          <div>
            <label className="label">مدیر پروژه</label>
            <input className="input" value={projForm.project_manager_name} onChange={(e) => setProjForm({ ...projForm, project_manager_name: e.target.value })} />
          </div>
          <div>
            <label className="label">متراژ برنامه‌ای (متر)</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={projForm.planned_total_meters} onChange={(e) => setProjForm({ ...projForm, planned_total_meters: e.target.value })} />
          </div>
          <div>
            <label className="label">بودجه برنامه‌ای</label>
            <div className="flex gap-2">
              <input type="number" step="0.01" min="0" className="input flex-1" dir="ltr" value={projForm.planned_budget} onChange={(e) => setProjForm({ ...projForm, planned_budget: e.target.value })} />
              <input className="input w-24" value={projForm.currency} onChange={(e) => setProjForm({ ...projForm, currency: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">تاریخ شروع</label>
            <JalaliDateInput value={projForm.start_date} onChange={(iso) => setProjForm({ ...projForm, start_date: iso })} />
          </div>
          <div>
            <label className="label">تاریخ پایان برنامه‌ای</label>
            <JalaliDateInput value={projForm.planned_end_date} onChange={(iso) => setProjForm({ ...projForm, planned_end_date: iso })} />
          </div>
          <div>
            <label className="label">وضعیت پروژه</label>
            <select className="input" value={projForm.status} onChange={(e) => setProjForm({ ...projForm, status: e.target.value })}>
              {bootstrap.choices.project_statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">توضیحات</label>
            <textarea className="input min-h-[64px]" value={projForm.description} onChange={(e) => setProjForm({ ...projForm, description: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* ── مودال گمانه ── */}
      <Modal
        open={holeModal}
        onClose={() => setHoleModal(false)}
        title={editingHole ? `ویرایش گمانه ${editingHole.hole_code}` : 'ثبت گمانه اکتشافی جدید'}
        size="xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setHoleModal(false)}>انصراف</button>
            <button className="btn-primary" onClick={saveHole} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? 'در حال ذخیره...' : 'ذخیره گمانه'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="label">پروژه اکتشافی *</label>
            <select className="input" value={holeForm.project} onChange={(e) => setHoleForm({ ...holeForm, project: e.target.value })}>
              <option value="">انتخاب پروژه</option>
              {bootstrap.projects.filter((p) => !p.is_archived).map((p) => (
                <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">کد شناسه گمانه *</label>
            <input className="input font-mono" dir="ltr" placeholder="BH-01" value={holeForm.hole_code} onChange={(e) => setHoleForm({ ...holeForm, hole_code: e.target.value })} />
          </div>
          <div>
            <label className="label">وضعیت گمانه</label>
            <select className="input" value={holeForm.status} onChange={(e) => setHoleForm({ ...holeForm, status: e.target.value })}>
              {bootstrap.choices.hole_statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">عمق برنامه‌ریزی‌شده (متر) *</label>
            <input type="number" step="0.01" min="0.01" className="input" dir="ltr" value={holeForm.planned_depth} onChange={(e) => setHoleForm({ ...holeForm, planned_depth: e.target.value })} />
          </div>
          <div>
            <label className="label">عمق واقعی فعلی (متر)</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={holeForm.actual_depth} onChange={(e) => setHoleForm({ ...holeForm, actual_depth: e.target.value })} />
          </div>
          <div>
            <label className="label">روش حفاری</label>
            <select className="input" value={holeForm.drilling_method} onChange={(e) => setHoleForm({ ...holeForm, drilling_method: e.target.value })}>
              {bootstrap.choices.drilling_methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">مختصات X</label>
            <input type="number" step="0.001" className="input" dir="ltr" value={holeForm.coord_x} onChange={(e) => setHoleForm({ ...holeForm, coord_x: e.target.value })} />
          </div>
          <div>
            <label className="label">مختصات Y</label>
            <input type="number" step="0.001" className="input" dir="ltr" value={holeForm.coord_y} onChange={(e) => setHoleForm({ ...holeForm, coord_y: e.target.value })} />
          </div>
          <div>
            <label className="label">مختصات Z (ارتفاع)</label>
            <input type="number" step="0.001" className="input" dir="ltr" value={holeForm.coord_z} onChange={(e) => setHoleForm({ ...holeForm, coord_z: e.target.value })} />
          </div>
          <div>
            <label className="label">آزیموت (۰ تا ۳۶۰)</label>
            <input type="number" step="0.1" className="input" dir="ltr" value={holeForm.azimuth} onChange={(e) => setHoleForm({ ...holeForm, azimuth: e.target.value })} />
          </div>
          <div>
            <label className="label">شیب (۹۰- تا ۹۰)</label>
            <input type="number" step="0.1" className="input" dir="ltr" value={holeForm.dip} onChange={(e) => setHoleForm({ ...holeForm, dip: e.target.value })} />
          </div>
          <div>
            <label className="label">قطر مغزه (PQ/HQ/NQ/BQ)</label>
            <input className="input" dir="ltr" value={holeForm.core_diameter} onChange={(e) => setHoleForm({ ...holeForm, core_diameter: e.target.value })} />
          </div>
          <div>
            <label className="label">پیمانکار حفاری</label>
            <select className="input" value={holeForm.contractor} onChange={(e) => setHoleForm({ ...holeForm, contractor: e.target.value })}>
              <option value="">بدون پیمانکار</option>
              {bootstrap.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">دستگاه حفاری اختصاص‌یافته</label>
            <select className="input" value={holeForm.equipment} onChange={(e) => setHoleForm({ ...holeForm, equipment: e.target.value })}>
              <option value="">بدون دستگاه</option>
              {bootstrap.equipments.map((eq) => <option key={eq.id} value={eq.id}>{eq.code} — {eq.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">تاریخ شروع</label>
            <JalaliDateInput value={holeForm.start_date} onChange={(iso) => setHoleForm({ ...holeForm, start_date: iso })} />
          </div>
          <div>
            <label className="label">تاریخ تکمیل</label>
            <JalaliDateInput value={holeForm.completion_date} onChange={(iso) => setHoleForm({ ...holeForm, completion_date: iso })} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">مشخصات فنی تکمیلی</label>
            <input className="input" value={holeForm.technical_specs} onChange={(e) => setHoleForm({ ...holeForm, technical_specs: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* ── مودال دستگاه حفاری ── */}
      <Modal
        open={eqModal}
        onClose={() => setEqModal(false)}
        title={editingEq ? `ویرایش دستگاه ${editingEq.code}` : 'ثبت دستگاه حفاری جدید'}
        size="lg"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setEqModal(false)}>انصراف</button>
            <button className="btn-primary" onClick={saveEq} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? 'در حال ذخیره...' : 'ذخیره دستگاه'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">کد دستگاه *</label>
            <input className="input font-mono" dir="ltr" placeholder="RIG-01" value={eqForm.code} onChange={(e) => setEqForm({ ...eqForm, code: e.target.value })} />
          </div>
          <div>
            <label className="label">نام دستگاه *</label>
            <input className="input" value={eqForm.name} onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })} />
          </div>
          <div>
            <label className="label">نوع دستگاه / روش حفاری</label>
            <select className="input" value={eqForm.rig_type} onChange={(e) => setEqForm({ ...eqForm, rig_type: e.target.value })}>
              {bootstrap.choices.rig_types.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">وضعیت</label>
            <select className="input" value={eqForm.status} onChange={(e) => setEqForm({ ...eqForm, status: e.target.value })}>
              {bootstrap.choices.equipment_statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">سازنده</label>
            <input className="input" value={eqForm.manufacturer} onChange={(e) => setEqForm({ ...eqForm, manufacturer: e.target.value })} />
          </div>
          <div>
            <label className="label">مدل</label>
            <input className="input" value={eqForm.model_name} onChange={(e) => setEqForm({ ...eqForm, model_name: e.target.value })} />
          </div>
          <div>
            <label className="label">حداکثر ظرفیت عمق (متر)</label>
            <input type="number" step="1" min="0" className="input" dir="ltr" value={eqForm.max_depth_capacity_m} onChange={(e) => setEqForm({ ...eqForm, max_depth_capacity_m: e.target.value })} />
          </div>
          <div>
            <label className="label">پیمانکار مالک / بهره‌بردار</label>
            <select className="input" value={eqForm.contractor} onChange={(e) => setEqForm({ ...eqForm, contractor: e.target.value })}>
              <option value="">مالکیت مجموعه / بدون پیمانکار</option>
              {bootstrap.contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">اتصال به تجهیز کارخانه (اختیاری)</label>
            <select className="input" value={eqForm.linked_device} onChange={(e) => setEqForm({ ...eqForm, linked_device: e.target.value })}>
              <option value="">بدون اتصال</option>
              {bootstrap.factory_devices.map((d) => <option key={d.id} value={d.id}>{d.code ? `${d.code} - ` : ''}{d.name} ({d.line__name})</option>)}
            </select>
          </div>
          <div>
            <label className="label">هزینه ساعتی بهره‌برداری</label>
            <input type="number" step="0.01" min="0" className="input" dir="ltr" value={eqForm.hourly_operating_cost} onChange={(e) => setEqForm({ ...eqForm, hourly_operating_cost: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  )
}
