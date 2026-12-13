import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, FolderTree, MapPin, Pencil, Plus, Save, Search, Trash2, Truck } from 'lucide-react'
import {
  archiveMiningEquipment,
  createEquipmentGroup,
  createFleetLocation,
  createMiningEquipment,
  deleteEquipmentGroup,
  deleteFleetLocation,
  deleteMiningEquipment,
  updateMiningEquipment,
} from '../../../api/miningFleet'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import type { FleetBootstrap, MiningEquipment } from '../types'
import { StatusPill, fmtNum } from './SharedUi'

type InnerSub = 'equipment' | 'locations' | 'groups'

export default function FleetRegistrySection({
  tabId,
  bootstrap,
  onReload,
}: {
  tabId: number
  bootstrap: FleetBootstrap
  onReload: () => Promise<void>
}) {
  const { notify } = useToast()
  const caps = bootstrap.capabilities

  const [sub, setSub] = useState<InnerSub>('equipment')
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [showArchived, setShowArchived] = useState(false)

  const [eqModal, setEqModal] = useState(false)
  const [editingEq, setEditingEq] = useState<MiningEquipment | null>(null)
  const [eqForm, setEqForm] = useState({
    equipment_code: '',
    name: '',
    category: 'haul_truck',
    manufacturer: '',
    model_name: '',
    serial_number: '',
    rated_capacity: '',
    capacity_unit: 'تن',
    max_payload_limit_ton: '',
    nominal_hourly_capacity_tph: '',
    operating_location: '',
    equipment_group: '',
    assigned_loader: '',
    assigned_shift: '',
    assigned_operator: '',
    acquisition_date: '',
    status: 'active',
    technical_specs: '',
    maintenance_notes: '',
    asset_cost_center_code: '',
    external_telemetry_id: '',
  })

  const [locModal, setLocModal] = useState(false)
  const [locForm, setLocForm] = useState({ code: '', name: '', location_type: 'loading_point', nominal_distance_km: '', elevation_m: '', notes: '' })

  const [grpModal, setGrpModal] = useState(false)
  const [grpForm, setGrpForm] = useState({ name: '', operating_location: '', description: '' })

  const [saving, setSaving] = useState(false)

  const loaders = useMemo(() => bootstrap.equipments.filter((e) => !e.is_archived && e.is_loader), [bootstrap.equipments])

  const filteredEq = useMemo(
    () =>
      bootstrap.equipments.filter((e) => {
        if (showArchived ? !e.is_archived : e.is_archived) return false
        if (catFilter && e.category !== catFilter) return false
        if (statusFilter && e.status !== statusFilter) return false
        if (search.trim()) {
          const s = search.trim().toLowerCase()
          const hay = `${e.equipment_code} ${e.name} ${e.model_name} ${e.assigned_operator}`.toLowerCase()
          if (!hay.includes(s)) return false
        }
        return true
      }),
    [bootstrap.equipments, showArchived, catFilter, statusFilter, search],
  )

  const openCreateEq = () => {
    setEditingEq(null)
    setEqForm({
      equipment_code: '',
      name: '',
      category: 'haul_truck',
      manufacturer: '',
      model_name: '',
      serial_number: '',
      rated_capacity: '',
      capacity_unit: 'تن',
      max_payload_limit_ton: '',
      nominal_hourly_capacity_tph: '',
      operating_location: '',
      equipment_group: '',
      assigned_loader: '',
      assigned_shift: '',
      assigned_operator: '',
      acquisition_date: '',
      status: 'active',
      technical_specs: '',
      maintenance_notes: '',
      asset_cost_center_code: '',
      external_telemetry_id: '',
    })
    setEqModal(true)
  }

  const openEditEq = (e: MiningEquipment) => {
    setEditingEq(e)
    setEqForm({
      equipment_code: e.equipment_code,
      name: e.name,
      category: e.category,
      manufacturer: e.manufacturer || '',
      model_name: e.model_name || '',
      serial_number: e.serial_number || '',
      rated_capacity: e.rated_capacity != null ? String(e.rated_capacity) : '',
      capacity_unit: e.capacity_unit || 'تن',
      max_payload_limit_ton: e.max_payload_limit_ton != null ? String(e.max_payload_limit_ton) : '',
      nominal_hourly_capacity_tph: e.nominal_hourly_capacity_tph != null ? String(e.nominal_hourly_capacity_tph) : '',
      operating_location: e.operating_location ? String(e.operating_location) : '',
      equipment_group: e.equipment_group ? String(e.equipment_group) : '',
      assigned_loader: e.assigned_loader ? String(e.assigned_loader) : '',
      assigned_shift: e.assigned_shift || '',
      assigned_operator: e.assigned_operator || '',
      acquisition_date: e.acquisition_date || '',
      status: e.status,
      technical_specs: e.technical_specs || '',
      maintenance_notes: e.maintenance_notes || '',
      asset_cost_center_code: e.asset_cost_center_code || '',
      external_telemetry_id: e.external_telemetry_id || '',
    })
    setEqModal(true)
  }

  const saveEq = async () => {
    if (!eqForm.equipment_code.trim() || !eqForm.name.trim()) {
      notify('شناسه و نام تجهیز الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        tab: tabId,
        equipment_code: eqForm.equipment_code.trim(),
        name: eqForm.name.trim(),
        category: eqForm.category,
        manufacturer: eqForm.manufacturer,
        model_name: eqForm.model_name,
        serial_number: eqForm.serial_number,
        rated_capacity: eqForm.rated_capacity !== '' ? Number(eqForm.rated_capacity) : null,
        capacity_unit: eqForm.capacity_unit || 'تن',
        max_payload_limit_ton: eqForm.max_payload_limit_ton !== '' ? Number(eqForm.max_payload_limit_ton) : null,
        nominal_hourly_capacity_tph: eqForm.nominal_hourly_capacity_tph !== '' ? Number(eqForm.nominal_hourly_capacity_tph) : null,
        operating_location: eqForm.operating_location ? Number(eqForm.operating_location) : null,
        equipment_group: eqForm.equipment_group ? Number(eqForm.equipment_group) : null,
        assigned_loader: eqForm.assigned_loader ? Number(eqForm.assigned_loader) : null,
        assigned_shift: eqForm.assigned_shift,
        assigned_operator: eqForm.assigned_operator,
        acquisition_date: eqForm.acquisition_date || null,
        status: eqForm.status,
        technical_specs: eqForm.technical_specs,
        maintenance_notes: eqForm.maintenance_notes,
        asset_cost_center_code: eqForm.asset_cost_center_code,
        external_telemetry_id: eqForm.external_telemetry_id,
      }
      if (editingEq) await updateMiningEquipment(editingEq.id, payload)
      else await createMiningEquipment(payload)
      notify(editingEq ? 'تجهیز ویرایش شد' : 'تجهیز جدید در ناوگان ثبت شد')
      setEqModal(false)
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveLoc = async () => {
    if (!locForm.code.trim() || !locForm.name.trim()) {
      notify('کد و نام موقعیت الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createFleetLocation({
        tab: tabId,
        code: locForm.code.trim(),
        name: locForm.name.trim(),
        location_type: locForm.location_type,
        nominal_distance_km: locForm.nominal_distance_km !== '' ? Number(locForm.nominal_distance_km) : null,
        elevation_m: locForm.elevation_m !== '' ? Number(locForm.elevation_m) : null,
        notes: locForm.notes,
      })
      notify('موقعیت عملیاتی ثبت شد')
      setLocModal(false)
      setLocForm({ code: '', name: '', location_type: 'loading_point', nominal_distance_km: '', elevation_m: '', notes: '' })
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveGroup = async () => {
    if (!grpForm.name.trim()) {
      notify('نام گروه ناوگان الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createEquipmentGroup({
        tab: tabId,
        name: grpForm.name.trim(),
        operating_location: grpForm.operating_location ? Number(grpForm.operating_location) : null,
        description: grpForm.description,
      })
      notify('گروه ناوگان ایجاد شد')
      setGrpModal(false)
      setGrpForm({ name: '', operating_location: '', description: '' })
      await onReload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tab-pill-bar">
          <button className={`tab-pill ${sub === 'equipment' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('equipment')}>
            <Truck className="h-4 w-4" /> ناوگان و ماشین‌آلات ({bootstrap.equipments.length})
          </button>
          <button className={`tab-pill ${sub === 'locations' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('locations')}>
            <MapPin className="h-4 w-4" /> نقاط بارگیری / تخلیه / جبهه‌ها ({bootstrap.locations.length})
          </button>
          <button className={`tab-pill ${sub === 'groups' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('groups')}>
            <FolderTree className="h-4 w-4" /> گروه‌های ناوگان ({bootstrap.equipment_groups.length})
          </button>
        </div>

        <div className="flex gap-2">
          {sub === 'equipment' && (
            <>
              <button type="button" className="btn-ghost text-xs" onClick={() => setShowArchived(!showArchived)}>
                {showArchived ? 'تجهیزات فعال' : 'مشاهده بایگانی'}
              </button>
              {caps.can_create && (
                <button type="button" className="btn-primary text-xs" onClick={openCreateEq}>
                  <Plus className="h-4 w-4" /> افزودن تجهیز جدید
                </button>
              )}
            </>
          )}
          {sub === 'locations' && caps.can_create && (
            <button type="button" className="btn-primary text-xs" onClick={() => setLocModal(true)}>
              <Plus className="h-4 w-4" /> تعریف موقعیت / نقطه جدید
            </button>
          )}
          {sub === 'groups' && caps.can_create && (
            <button type="button" className="btn-primary text-xs" onClick={() => setGrpModal(true)}>
              <Plus className="h-4 w-4" /> گروه ناوگان جدید
            </button>
          )}
        </div>
      </div>

      {/* ── رجیستری تجهیزات ── */}
      {sub === 'equipment' && (
        <div className="card p-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input className="input pr-9" placeholder="جستجوی کد، نام، مدل یا اپراتور..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="input" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="">همه دسته‌های ماشین‌آلات</option>
              {bootstrap.choices.equipment_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">همه وضعیت‌ها</option>
              {bootstrap.choices.equipment_statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>

          {filteredEq.length === 0 ? (
            <EmptyState
              title="تجهیزی در ناوگان ثبت نشده است"
              description="دامپتراک‌ها، بیل‌های مکانیکی، شاوله‌ها، لودرها و سایر ماشین‌آلات معدنی را ثبت کنید."
              action={caps.can_create && !showArchived ? <button className="btn-primary text-xs" onClick={openCreateEq}><Plus className="h-4 w-4" /> ثبت اولین تجهیز</button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-2.5 py-2">کد / نام تجهیز</th>
                    <th className="px-2.5 py-2">دسته</th>
                    <th className="px-2.5 py-2">ظرفیت / حد بار</th>
                    <th className="px-2.5 py-2">موقعیت / گروه</th>
                    <th className="px-2.5 py-2">بارگیر متصل / اپراتور</th>
                    <th className="px-2.5 py-2">وضعیت</th>
                    <th className="px-2.5 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEq.map((e) => (
                    <tr key={e.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                      <td className="px-2.5 py-2">
                        <div className="font-mono font-extrabold" dir="ltr">{e.equipment_code}</div>
                        <div className="font-bold">{e.name}</div>
                        {(e.manufacturer || e.model_name) && <div className="text-[10px] text-slate-400">{[e.manufacturer, e.model_name].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td className="px-2.5 py-2">{e.category_display}</td>
                      <td className="px-2.5 py-2 tabular-nums">
                        {e.rated_capacity ? `${fmtNum(e.rated_capacity)} ${e.capacity_unit}` : '—'}
                        {e.max_payload_limit_ton && <div className="text-[10px] text-slate-500">سقف بار: {fmtNum(e.max_payload_limit_ton)} تن</div>}
                      </td>
                      <td className="px-2.5 py-2">
                        <div>{e.operating_location_name || '—'}</div>
                        {e.equipment_group_name && <div className="text-[10px] text-slate-500">{e.equipment_group_name}</div>}
                      </td>
                      <td className="px-2.5 py-2">
                        {e.assigned_loader_code && <div className="font-bold text-sky-700 dark:text-sky-400">بارگیر: {e.assigned_loader_code}</div>}
                        <div className="text-[11px] text-slate-500">{e.assigned_operator || '—'} {e.assigned_shift ? `(${e.assigned_shift})` : ''}</div>
                      </td>
                      <td className="px-2.5 py-2"><StatusPill status={e.status} label={e.status_display} /></td>
                      <td className="px-2.5 py-2">
                        <div className="flex gap-1">
                          {caps.can_edit && (
                            <>
                              <button className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => openEditEq(e)} title="ویرایش"><Pencil className="h-3.5 w-3.5" /></button>
                              <button className="rounded p-1 text-amber-700 hover:bg-amber-50" onClick={async () => { await archiveMiningEquipment(e.id, !e.is_archived); notify(e.is_archived ? 'از بایگانی خارج شد' : 'بایگانی شد'); onReload() }} title={e.is_archived ? 'بازگردانی' : 'بایگانی'}>
                                {e.is_archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                              </button>
                            </>
                          )}
                          {caps.can_delete && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm(`حذف تجهیز ${e.equipment_code}؟`)) return; try { await deleteMiningEquipment(e.id); notify('حذف شد'); onReload() } catch (err: any) { notify(err.message, 'error') } }}><Trash2 className="h-3.5 w-3.5" /></button>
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

      {/* ── موقعیت‌ها و نقاط بارگیری/تخلیه ── */}
      {sub === 'locations' && (
        <div className="card p-4">
          {bootstrap.locations.length === 0 ? (
            <EmptyState title="موقعیت عملیاتی تعریف نشده است" description="نقاط بارگیری، نقاط تخلیه، جبهه‌های کاری، دپوها و سنگ‌شکن را تعریف کنید." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-2.5 py-2">کد</th>
                    <th className="px-2.5 py-2">نام موقعیت</th>
                    <th className="px-2.5 py-2">نوع</th>
                    <th className="px-2.5 py-2">مسافت اسمی (km)</th>
                    <th className="px-2.5 py-2">ارتفاع (m)</th>
                    <th className="px-2.5 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {bootstrap.locations.map((l) => (
                    <tr key={l.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                      <td className="px-2.5 py-2 font-mono font-bold" dir="ltr">{l.code}</td>
                      <td className="px-2.5 py-2 font-bold">{l.name}</td>
                      <td className="px-2.5 py-2">{l.location_type_display}</td>
                      <td className="px-2.5 py-2 tabular-nums">{l.nominal_distance_km != null ? fmtNum(l.nominal_distance_km, 3) : '—'}</td>
                      <td className="px-2.5 py-2 tabular-nums">{l.elevation_m != null ? fmtNum(l.elevation_m) : '—'}</td>
                      <td className="px-2.5 py-2">
                        {caps.can_delete && (
                          <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف موقعیت؟')) return; await deleteFleetLocation(l.id); onReload() }}><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── گروه‌های ناوگان ── */}
      {sub === 'groups' && (
        <div className="card p-4">
          {bootstrap.equipment_groups.length === 0 ? (
            <EmptyState title="گروه ناوگانی تعریف نشده است" description="تجهیزات را بر اساس جبهه کاری یا ناوگان گروه‌بندی کنید." />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {bootstrap.equipment_groups.map((g) => (
                <div key={g.id} className="surface-warm p-3.5 flex items-start justify-between">
                  <div>
                    <div className="font-extrabold text-sm">{g.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{g.operating_location_name || 'کل معدن'} · {fmtNum(g.equipment_count, 0)} تجهیز</div>
                    {g.description && <p className="text-[11px] text-slate-500 mt-1">{g.description}</p>}
                  </div>
                  {caps.can_delete && (
                    <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف گروه؟')) return; await deleteEquipmentGroup(g.id); onReload() }}><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── مودال تجهیز ── */}
      <Modal
        open={eqModal}
        onClose={() => setEqModal(false)}
        title={editingEq ? `ویرایش تجهیز ${editingEq.equipment_code}` : 'ثبت تجهیز جدید در ناوگان معدنی'}
        size="xl"
        footer={<><button className="btn-ghost" onClick={() => setEqModal(false)}>انصراف</button><button className="btn-primary" onClick={saveEq} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div><label className="label">شناسه / کد تجهیز *</label><input className="input font-mono" dir="ltr" placeholder="DT-01" value={eqForm.equipment_code} onChange={(e) => setEqForm({ ...eqForm, equipment_code: e.target.value })} /></div>
          <div><label className="label">نام تجهیز *</label><input className="input" value={eqForm.name} onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })} /></div>
          <div>
            <label className="label">دسته تجهیز *</label>
            <select className="input" value={eqForm.category} onChange={(e) => setEqForm({ ...eqForm, category: e.target.value })}>
              {bootstrap.choices.equipment_categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div><label className="label">سازنده</label><input className="input" value={eqForm.manufacturer} onChange={(e) => setEqForm({ ...eqForm, manufacturer: e.target.value })} /></div>
          <div><label className="label">مدل</label><input className="input" value={eqForm.model_name} onChange={(e) => setEqForm({ ...eqForm, model_name: e.target.value })} /></div>
          <div><label className="label">شماره سریال</label><input className="input font-mono" dir="ltr" value={eqForm.serial_number} onChange={(e) => setEqForm({ ...eqForm, serial_number: e.target.value })} /></div>
          <div><label className="label">ظرفیت اسمی</label><div className="flex gap-1.5"><input type="number" step="0.1" min="0" className="input flex-1" dir="ltr" value={eqForm.rated_capacity} onChange={(e) => setEqForm({ ...eqForm, rated_capacity: e.target.value })} /><input className="input w-16" value={eqForm.capacity_unit} onChange={(e) => setEqForm({ ...eqForm, capacity_unit: e.target.value })} /></div></div>
          <div><label className="label">حد مجاز بار (تن)</label><input type="number" step="0.1" min="0" className="input" dir="ltr" value={eqForm.max_payload_limit_ton} onChange={(e) => setEqForm({ ...eqForm, max_payload_limit_ton: e.target.value })} /></div>
          <div><label className="label">ظرفیت ساعتی اسمی (تن/ساعت)</label><input type="number" step="1" min="0" className="input" dir="ltr" value={eqForm.nominal_hourly_capacity_tph} onChange={(e) => setEqForm({ ...eqForm, nominal_hourly_capacity_tph: e.target.value })} /></div>
          <div>
            <label className="label">موقعیت عملیاتی</label>
            <select className="input" value={eqForm.operating_location} onChange={(e) => setEqForm({ ...eqForm, operating_location: e.target.value })}>
              <option value="">—</option>
              {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">گروه ناوگان</label>
            <select className="input" value={eqForm.equipment_group} onChange={(e) => setEqForm({ ...eqForm, equipment_group: e.target.value })}>
              <option value="">—</option>
              {bootstrap.equipment_groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">تجهیز بارگیری متصل (برای دامپتراک)</label>
            <select className="input" value={eqForm.assigned_loader} onChange={(e) => setEqForm({ ...eqForm, assigned_loader: e.target.value })}>
              <option value="">بدون تخصیص</option>
              {loaders.map((l) => <option key={l.id} value={l.id}>{l.equipment_code} — {l.name}</option>)}
            </select>
          </div>
          <div><label className="label">اپراتور تخصیصی</label><input className="input" value={eqForm.assigned_operator} onChange={(e) => setEqForm({ ...eqForm, assigned_operator: e.target.value })} /></div>
          <div><label className="label">شیفت تخصیصی</label><input className="input" value={eqForm.assigned_shift} onChange={(e) => setEqForm({ ...eqForm, assigned_shift: e.target.value })} /></div>
          <div>
            <label className="label">وضعیت عملیاتی</label>
            <select className="input" value={eqForm.status} onChange={(e) => setEqForm({ ...eqForm, status: e.target.value })}>
              {bootstrap.choices.equipment_statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div><label className="label">تاریخ خرید / بهره‌برداری</label><JalaliDateInput value={eqForm.acquisition_date} onChange={(iso) => setEqForm({ ...eqForm, acquisition_date: iso })} /></div>
          <div><label className="label">کد محل مصرف در مدیریت دارایی‌ها</label><input className="input font-mono" dir="ltr" value={eqForm.asset_cost_center_code} onChange={(e) => setEqForm({ ...eqForm, asset_cost_center_code: e.target.value })} placeholder="برای اتصال به خروجی انبار" /></div>
          <div><label className="label">شناسه GPS / FMS (آماده آینده)</label><input className="input font-mono" dir="ltr" value={eqForm.external_telemetry_id} onChange={(e) => setEqForm({ ...eqForm, external_telemetry_id: e.target.value })} /></div>
          <div className="sm:col-span-3"><label className="label">مشخصات فنی / سوابق تعمیراتی</label><textarea className="input min-h-[56px]" value={eqForm.technical_specs} onChange={(e) => setEqForm({ ...eqForm, technical_specs: e.target.value })} /></div>
        </div>
      </Modal>

      {/* مودال موقعیت */}
      <Modal open={locModal} onClose={() => setLocModal(false)} title="تعریف موقعیت / نقطه بارگیری و تخلیه" footer={<><button className="btn-ghost" onClick={() => setLocModal(false)}>انصراف</button><button className="btn-primary" onClick={saveLoc} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">کد موقعیت *</label><input className="input font-mono" dir="ltr" placeholder="LP-01" value={locForm.code} onChange={(e) => setLocForm({ ...locForm, code: e.target.value })} /></div>
            <div><label className="label">نام *</label><input className="input" value={locForm.name} onChange={(e) => setLocForm({ ...locForm, name: e.target.value })} /></div>
          </div>
          <div>
            <label className="label">نوع موقعیت</label>
            <select className="input" value={locForm.location_type} onChange={(e) => setLocForm({ ...locForm, location_type: e.target.value })}>
              {bootstrap.choices.location_types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">مسافت اسمی حمل (km)</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={locForm.nominal_distance_km} onChange={(e) => setLocForm({ ...locForm, nominal_distance_km: e.target.value })} /></div>
            <div><label className="label">تراز ارتفاعی (m)</label><input type="number" step="0.1" className="input" dir="ltr" value={locForm.elevation_m} onChange={(e) => setLocForm({ ...locForm, elevation_m: e.target.value })} /></div>
          </div>
        </div>
      </Modal>

      {/* مودال گروه */}
      <Modal open={grpModal} onClose={() => setGrpModal(false)} title="ایجاد گروه ناوگان" footer={<><button className="btn-ghost" onClick={() => setGrpModal(false)}>انصراف</button><button className="btn-primary" onClick={saveGroup} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="space-y-3">
          <div><label className="label">نام گروه *</label><input className="input" value={grpForm.name} onChange={(e) => setGrpForm({ ...grpForm, name: e.target.value })} /></div>
          <div>
            <label className="label">محدوده عملیاتی</label>
            <select className="input" value={grpForm.operating_location} onChange={(e) => setGrpForm({ ...grpForm, operating_location: e.target.value })}>
              <option value="">کل معدن</option>
              {bootstrap.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div><label className="label">توضیحات</label><textarea className="input" value={grpForm.description} onChange={(e) => setGrpForm({ ...grpForm, description: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  )
}
