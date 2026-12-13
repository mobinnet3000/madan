import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Settings as SettingsIcon, Building2, Workflow, Clock, Users, Wrench, Layers, Plus, Pencil, Trash2, Save, ShieldCheck, Settings2, FolderTree, Power, PowerOff, FileText, Download, Upload } from 'lucide-react'
import { useFactory } from '../store/FactoryContext'
import { useAuth } from '../store/AuthContext'
import { hasPerm } from '../constants'
import { useToast } from '../components/ui/Toast'
import { EmptyState, Loading } from '../components/ui/States'
import Modal from '../components/ui/Modal'
import { api } from '../api/client'
import { getShifts, createShift, updateShift, deleteShift } from '../api/shifts'
import {
  createFactoryTab,
  createParentTab,
  createPdfTemplate,
  deleteParentTab,
  deletePdfTemplate,
  exportFactoryTabJson,
  getFactoryTabTypes,
  getFactoryTabs,
  getParentTabs,
  getPdfTemplates,
  importFactoryTabJson,
  updateFactoryTab,
  updateParentTab,
  updatePdfTemplate,
} from '../api/factoryTabs'
import { TabIconBadge } from '../components/factoryTabs/TabSettingsPanel'
import { getTabTypeBadge, listRegisteredTabModules } from '../tabModules/registry'
import { FACTORY_TAB_ICONS, type FactoryTabFull, type FactoryTabIcon, type FactoryTabTypeMeta, type ParentTabFull, type PdfReportTemplate } from '../types'

type Tab = 'factories' | 'lines' | 'shifts' | 'org' | 'attrs' | 'tabs' | 'pdf'
type FactoryRow = { id: number; name: string; address: string }
type LineRow = { id: number; factory: number; name: string; description: string; line_type: string; template: number }
type ContractorRow = { id: number; factory: number; name: string; contact_name: string; phone: string; is_active: boolean }
type FailureRow = { id: number; title: string }
type AttrRow = { id: number; name: string; unit: string }
type TplRow = { id: number; name: string; description: string }

export default function Settings() {
  const { selectedFactory, factories, reload } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()
  const canView = hasPerm(user?.permissions, 'settings.view') || user?.is_superuser || user?.role === 'admin'
  const canManage = hasPerm(user?.permissions, 'settings.manage') || user?.is_superuser || user?.role === 'admin'
  const canContractor = hasPerm(user?.permissions, 'contractor.manage') || canManage
  const [tab, setTab] = useState<Tab>('factories')
  if (!canView) return <EmptyState icon={<ShieldCheck className="h-10 w-10" />} title="دسترسی غیرمجاز" description="برای مشاهده تنظیمات نیاز به دسترسی settings.view دارید — از مدیریت کاربران فعال کنید." />

  return (
    <div className="animate-fade-in space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex gap-3">
          <div className="hidden h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 sm:flex"><SettingsIcon className="h-5 w-5" /></div>
          <div>
            <h1 className="text-[17px] font-extrabold text-slate-900 dark:text-white">تنظیمات کارخانه و خطوط</h1>
            <p className="mt-1 text-sm text-slate-500">مدیریت کامل کارخانه‌ها، خطوط، شیفت‌های هر خط، پیمانکاران، علل خرابی، ویژگی‌ها و الگوها — پرمیشن <b>settings.view / settings.manage</b> از تب نقش‌ها قابل کنترل است.</p>
          </div>
        </div>
        <div className="tab-pill-bar mt-4">
          {([
            ['factories', 'کارخانه‌ها', Building2],
            ['lines', 'خطوط تولید', Workflow],
            ['shifts', 'شیفت هر خط', Clock],
            ['org', 'پیمانکار / علت خرابی', Users],
            ['attrs', 'ویژگی و الگو', Wrench],
            ['tabs', 'تب‌ها و گزارش‌ها', Layers],
            ['pdf', 'قالب‌های گزارش PDF', FileText],
          ] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k as Tab)} className={`tab-pill ${tab === k ? 'tab-pill-active' : 'tab-pill-idle'}`}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'factories' && <FactoriesTab factories={factories} canManage={canManage} reload={reload} notify={notify} />}
      {tab === 'lines' && <LinesTab factories={factories} canManage={canManage} reload={reload} notify={notify} />}
      {tab === 'shifts' && <ShiftsTab factories={factories} canManage={canManage} notify={notify} />}
      {tab === 'org' && <OrgTab factories={factories} canManage={canContractor} canManageSettings={canManage} notify={notify} selectedFactory={selectedFactory} />}
      {tab === 'attrs' && <AttrsTab canManage={canManage} notify={notify} />}
      {tab === 'tabs' && <TabsSettingsTab notify={notify} reload={reload} />}
      {tab === 'pdf' && <PdfTemplatesTab notify={notify} canManage={canManage} />}
    </div>
  )
}

function FactoriesTab({ factories, canManage, reload, notify }: any) {
  const [rows, setRows] = useState<FactoryRow[]>(factories)
  useEffect(() => setRows(factories), [factories])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<FactoryRow | null>(null)
  const [form, setForm] = useState({ name: '', address: '' })
  const [saving, setSaving] = useState(false)
  const openCreate = () => { setEditing(null); setForm({ name: '', address: '' }); setOpen(true) }
  const openEdit = (r: FactoryRow) => { setEditing(r); setForm({ name: r.name, address: r.address }); setOpen(true) }
  const submit = async () => {
    if (!form.name.trim()) { notify('نام کارخانه الزامی است', 'error'); return }
    setSaving(true)
    try {
      if (editing) await api.patch(`/factories/${editing.id}/`, { name: form.name.trim(), address: form.address })
      else await api.post('/factories/', { name: form.name.trim(), address: form.address })
      notify(editing ? 'کارخانه ویرایش شد' : 'کارخانه ساخته شد'); setOpen(false); reload()
    } catch (e: any) { notify(e.message, 'error') } finally { setSaving(false) }
  }
  const del = async (r: FactoryRow) => {
    if (!confirm(`حذف کارخانه ${r.name}؟`)) return
    try { await api.delete(`/factories/${r.id}/`); notify('حذف شد'); reload() } catch (e: any) { notify(e.message, 'error') }
  }
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">کارخانه‌ها ({rows.length})</h3>{canManage && <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> کارخانه جدید</button>}</div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500"><th className="px-3 py-2">نام</th><th className="px-3 py-2">آدرس</th><th className="px-3 py-2">عملیات</th></tr></thead><tbody>{rows.map(r => <tr key={r.id} className="border-b"><td className="px-3 py-2 font-bold">{r.name}</td><td className="px-3 py-2 text-xs text-slate-500">{r.address || '—'}</td><td className="px-3 py-2"><div className="flex gap-1">{canManage && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => del(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}</tbody></table></div>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'ویرایش کارخانه' : 'کارخانه جدید'} footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit} disabled={saving}><Save className="h-4 w-4" /> {saving ? '...' : 'ذخیره'}</button></>}>
        <div className="space-y-3"><div><label className="label">نام *</label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div><div><label className="label">آدرس</label><textarea className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></div></div>
      </Modal>
    </div>
  )
}

function LinesTab({ factories, canManage, reload, notify }: any) {
  const [rows, setRows] = useState<LineRow[]>([])
  const [tpls, setTpls] = useState<TplRow[]>([])
  const [loading, setLoading] = useState(true)
  const load = async () => { setLoading(true); try { const [a, b] = await Promise.all([api.get('/production-lines/').then(r => r.data), api.get('/production-line-templates/').then(r => r.data).catch(() => [])]); setRows(Array.isArray(a) ? a : a.results ?? []); setTpls(Array.isArray(b) ? b : b.results ?? []) } catch { } finally { setLoading(false) } }
  useEffect(() => { load() }, [])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<LineRow | null>(null)
  const [form, setForm] = useState({ factory: '', name: '', description: '', line_type: 'crushing', template: '' })
  const openCreate = () => { setEditing(null); setForm({ factory: String(factories[0]?.id ?? ''), name: '', description: '', line_type: 'crushing', template: String(tpls[0]?.id ?? '') }); setOpen(true) }
  const openEdit = (r: any) => { setEditing(r); setForm({ factory: String(r.factory), name: r.name, description: r.description ?? '', line_type: r.line_type, template: '' }); setOpen(true) }
  const submit = async () => {
    if (!form.name.trim()) { notify('نام خط الزامی است', 'error'); return }
    if (!editing && !form.template) { notify('قالب خط الزامی است', 'error'); return }
    if (!editing && !form.factory) { notify('کارخانه الزامی است', 'error'); return }
    try {
      if (editing) { const p: any = { name: form.name.trim(), description: form.description, line_type: form.line_type }; if (form.template) p.template = Number(form.template); await api.patch(`/production-lines/${editing.id}/`, p) }
      else await api.post('/production-lines/', { factory: Number(form.factory), name: form.name.trim(), description: form.description, line_type: form.line_type, template: Number(form.template) })
      notify('ذخیره شد'); setOpen(false); load(); reload()
    } catch (e: any) { notify(e.message, 'error') }
  }
  const del = async (r: any) => { if (!confirm(`حذف خط ${r.name}؟`)) return; try { await api.delete(`/production-lines/${r.id}/`); notify('حذف شد'); load(); reload() } catch (e: any) { notify(e.message, 'error') } }
  if (loading) return <Loading />
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">خطوط تولید ({rows.length})</h3>{canManage && <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> خط جدید</button>}</div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500"><th className="px-3 py-2">نام</th><th className="px-3 py-2">کارخانه</th><th className="px-3 py-2">نوع</th><th className="px-3 py-2">قالب</th><th className="px-3 py-2">عملیات</th></tr></thead><tbody>{rows.map((r: any) => <tr key={r.id} className="border-b"><td className="px-3 py-2 font-bold">{r.name}</td><td className="px-3 py-2 text-xs">{factories.find((f: any) => f.id === r.factory)?.name ?? r.factory}</td><td className="px-3 py-2 text-xs">{r.line_type}</td><td className="px-3 py-2 text-xs">{r.template}</td><td className="px-3 py-2"><div className="flex gap-1">{canManage && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => del(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}</tbody></table></div>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'ویرایش خط' : 'خط جدید'} footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="space-y-3">
          {!editing && <div><label className="label">کارخانه *</label><select className="input" value={form.factory} onChange={e => setForm({ ...form, factory: e.target.value })}><option value="">—</option>{factories.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>}
          <div><label className="label">نام خط *</label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3"><div><label className="label">نوع</label><select className="input" value={form.line_type} onChange={e => setForm({ ...form, line_type: e.target.value })}><option value="crushing">خردایش</option><option value="processing">عملیات و تولید</option><option value="conveying">انتقال</option><option value="other">سایر</option></select></div><div><label className="label">قالب {editing ? '(خالی=بدون تغییر)' : '*'}</label><select className="input" value={form.template} onChange={e => setForm({ ...form, template: e.target.value })}><option value="">—</option>{tpls.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div></div>
          <div><label className="label">توضیحات</label><textarea className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  )
}

function ShiftsTab({ factories, canManage, notify }: any) {
  const [lines, setLines] = useState<any[]>([])
  const [lineId, setLineId] = useState<string>('')
  const [rows, setRows] = useState<any[]>([])
  const loadLines = async () => { const d = await api.get('/production-lines/').then(r => r.data); const arr = Array.isArray(d) ? d : d.results ?? []; setLines(arr); if (arr[0] && !lineId) setLineId(String(arr[0].id)) }
  const loadShifts = async () => { if (!lineId) { setRows([]); return } const d = await getShifts(Number(lineId)); setRows(d) }
  useEffect(() => { loadLines() }, [])
  useEffect(() => { loadShifts() }, [lineId])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<any | null>(null)
  const [form, setForm] = useState({ name: '', start_time: '06:00', end_time: '14:00', is_active: true })
  const openCreate = () => { if (!lineId) { notify('ابتدا خط را انتخاب کنید', 'error'); return } setEditing(null); setForm({ name: '', start_time: '06:00', end_time: '14:00', is_active: true }); setOpen(true) }
  const openEdit = (r: any) => { setEditing(r); setForm({ name: r.name, start_time: r.start_time.slice(0, 5), end_time: r.end_time.slice(0, 5), is_active: r.is_active }); setOpen(true) }
  const submit = async () => {
    if (!form.name.trim()) { notify('نام شیفت الزامی است', 'error'); return }
    try {
      if (editing) await updateShift(editing.id, { name: form.name.trim(), start_time: form.start_time, end_time: form.end_time, is_active: form.is_active })
      else await createShift({ line: Number(lineId), name: form.name.trim(), start_time: form.start_time, end_time: form.end_time, is_active: form.is_active })
      notify('ذخیره شد'); setOpen(false); loadShifts()
    } catch (e: any) { notify(e.message, 'error') }
  }
  const del = async (r: any) => { if (!confirm(`حذف شیفت ${r.name}؟`)) return; try { await deleteShift(r.id); notify('حذف شد'); loadShifts() } catch (e: any) { notify(e.message, 'error') } }
  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2"><h3 className="font-bold">شیفت‌های هر خط</h3><select className="input !h-9 !w-[220px]" value={lineId} onChange={e => setLineId(e.target.value)}><option value="">— انتخاب خط —</option>{lines.map((l: any) => <option key={l.id} value={l.id}>{l.name} · {factories.find((f: any) => f.id === l.factory)?.name ?? ''}</option>)}</select><span className="text-xs text-slate-400">هر خط شیفت‌های مستقل دارد (خط‌محور)</span><div className="mr-auto">{canManage && <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> شیفت جدید</button>}</div></div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500"><th className="px-3 py-2">نام</th><th className="px-3 py-2">شروع</th><th className="px-3 py-2">پایان</th><th className="px-3 py-2">فعال</th><th className="px-3 py-2">عملیات</th></tr></thead><tbody>{rows.length === 0 ? <tr><td colSpan={5} className="px-3 py-6 text-center text-sm text-slate-400">شیفتی یافت نشد — یک شیفت برای این خط بسازید.</td></tr> : rows.map(r => <tr key={r.id} className="border-b"><td className="px-3 py-2 font-bold">{r.name}</td><td className="px-3 py-2" dir="ltr">{r.start_time.slice(0, 5)}</td><td className="px-3 py-2" dir="ltr">{r.end_time.slice(0, 5)}</td><td className="px-3 py-2">{r.is_active ? '✓' : '—'}</td><td className="px-3 py-2"><div className="flex gap-1">{canManage && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => del(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}</tbody></table></div>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'ویرایش شیفت' : 'شیفت جدید برای خط'} footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="grid grid-cols-2 gap-3"><div className="col-span-2"><label className="label">نام شیفت *</label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="صبح / عصر / شب" /></div><div><label className="label">شروع (HH:MM)</label><input className="input" dir="ltr" value={form.start_time} onChange={e => setForm({ ...form, start_time: e.target.value })} /></div><div><label className="label">پایان (HH:MM)</label><input className="input" dir="ltr" value={form.end_time} onChange={e => setForm({ ...form, end_time: e.target.value })} /></div><div className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} /><span className="text-sm">فعال</span></div></div>
      </Modal>
    </div>
  )
}

function OrgTab({ factories, canManage, canManageSettings, notify, selectedFactory }: any) {
  const [contractors, setContractors] = useState<ContractorRow[]>([])
  const [failures, setFailures] = useState<FailureRow[]>([])
  const factoryId = selectedFactory?.id ?? factories[0]?.id
  const load = async () => {
    try { const c = await api.get('/contractors/', { params: factoryId ? { factory: factoryId } : {} }).then(r => r.data); setContractors(Array.isArray(c) ? c : c.results ?? []) } catch { }
    try { const f = await api.get('/failure-reasons/').then(r => r.data); setFailures(Array.isArray(f) ? f : f.results ?? []) } catch { }
  }
  useEffect(() => { load() }, [factoryId])
  const [openC, setOpenC] = useState(false); const [editC, setEditC] = useState<any>(null); const [formC, setFormC] = useState({ name: '', contact_name: '', phone: '', is_active: true, factory: '' })
  const openCreateC = () => { setEditC(null); setFormC({ name: '', contact_name: '', phone: '', is_active: true, factory: String(factoryId ?? '') }); setOpenC(true) }
  const openEditC = (r: any) => { setEditC(r); setFormC({ name: r.name, contact_name: r.contact_name ?? '', phone: r.phone ?? '', is_active: r.is_active, factory: String(r.factory) }); setOpenC(true) }
  const submitC = async () => { if (!formC.name.trim()) { notify('نام پیمانکار الزامی است', 'error'); return } try { if (editC) await api.patch(`/contractors/${editC.id}/`, { name: formC.name.trim(), contact_name: formC.contact_name, phone: formC.phone, is_active: formC.is_active, factory: Number(formC.factory) || undefined }); else await api.post('/contractors/', { name: formC.name.trim(), contact_name: formC.contact_name, phone: formC.phone, is_active: formC.is_active, factory: Number(formC.factory) || factoryId }); notify('ذخیره شد'); setOpenC(false); load() } catch (e: any) { notify(e.message, 'error') } }
  const delC = async (r: any) => { if (!confirm(`حذف پیمانکار ${r.name}؟`)) return; try { await api.delete(`/contractors/${r.id}/`); notify('حذف شد'); load() } catch (e: any) { notify(e.message, 'error') } }

  const [openF, setOpenF] = useState(false); const [editF, setEditF] = useState<any>(null); const [formF, setFormF] = useState({ title: '' })
  const openCreateF = () => { setEditF(null); setFormF({ title: '' }); setOpenF(true) }
  const openEditF = (r: any) => { setEditF(r); setFormF({ title: r.title }); setOpenF(true) }
  const submitF = async () => { if (!formF.title.trim()) { notify('عنوان الزامی است', 'error'); return } try { if (editF) await api.patch(`/failure-reasons/${editF.id}/`, { title: formF.title.trim() }); else await api.post('/failure-reasons/', { title: formF.title.trim() }); notify('ذخیره شد'); setOpenF(false); load() } catch (e: any) { notify(e.message, 'error') } }
  const delF = async (r: any) => { if (!confirm(`حذف علت ${r.title}؟`)) return; try { await api.delete(`/failure-reasons/${r.id}/`); notify('حذف شد'); load() } catch (e: any) { notify(e.message, 'error') } }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">پیمانکاران</h3>{canManage && <button className="btn-primary" onClick={openCreateC}><Plus className="h-4 w-4" /> جدید</button>}</div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500"><th className="px-2 py-2">نام</th><th className="px-2 py-2">مسئول</th><th className="px-2 py-2">تلفن</th><th className="px-2 py-2">عملیات</th></tr></thead><tbody>{contractors.map(r => <tr key={r.id} className="border-b"><td className="px-2 py-2 font-bold">{r.name}</td><td className="px-2 py-2 text-xs">{r.contact_name || '—'}</td><td className="px-2 py-2 text-xs" dir="ltr">{r.phone || '—'}</td><td className="px-2 py-2"><div className="flex gap-1">{canManage && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEditC(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => delC(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}{contractors.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-sm text-slate-400">موردی نیست</td></tr>}</tbody></table></div>
        <Modal open={openC} onClose={() => setOpenC(false)} title={editC ? 'ویرایش پیمانکار' : 'پیمانکار جدید'} footer={<><button className="btn-ghost" onClick={() => setOpenC(false)}>انصراف</button><button className="btn-primary" onClick={submitC}><Save className="h-4 w-4" /> ذخیره</button></>}>
          <div className="space-y-3"><div><label className="label">کارخانه</label><select className="input" value={formC.factory} onChange={e => setFormC({ ...formC, factory: e.target.value })}><option value="">—</option>{factories.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div><div><label className="label">نام *</label><input className="input" value={formC.name} onChange={e => setFormC({ ...formC, name: e.target.value })} /></div><div className="grid grid-cols-2 gap-3"><div><label className="label">مسئول</label><input className="input" value={formC.contact_name} onChange={e => setFormC({ ...formC, contact_name: e.target.value })} /></div><div><label className="label">تلفن</label><input className="input" dir="ltr" value={formC.phone} onChange={e => setFormC({ ...formC, phone: e.target.value })} /></div></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={formC.is_active} onChange={e => setFormC({ ...formC, is_active: e.target.checked })} /> فعال</label></div>
        </Modal>
      </div>
      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">علل خرابی مرجع</h3>{canManageSettings && <button className="btn-primary" onClick={openCreateF}><Plus className="h-4 w-4" /> جدید</button>}</div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500"><th className="px-2 py-2">عنوان</th><th className="px-2 py-2">عملیات</th></tr></thead><tbody>{failures.map(r => <tr key={r.id} className="border-b"><td className="px-2 py-2 font-bold">{r.title}</td><td className="px-2 py-2"><div className="flex gap-1">{canManageSettings && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEditF(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => delF(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}{failures.length === 0 && <tr><td colSpan={2} className="py-6 text-center text-sm text-slate-400">موردی نیست</td></tr>}</tbody></table></div>
        <Modal open={openF} onClose={() => setOpenF(false)} title={editF ? 'ویرایش علت' : 'علت جدید'} footer={<><button className="btn-ghost" onClick={() => setOpenF(false)}>انصراف</button><button className="btn-primary" onClick={submitF}><Save className="h-4 w-4" /> ذخیره</button></>}>
          <div><label className="label">عنوان *</label><input className="input" value={formF.title} onChange={e => setFormF({ ...formF, title: e.target.value })} /></div>
        </Modal>
      </div>
    </div>
  )
}

function AttrsTab({ canManage, notify }: any) {
  const [tab2, setTab2] = useState<'plattr' | 'attr' | 'dtpl' | 'ltpl'>('plattr')
  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap gap-1.5">
        {([['plattr', 'ویژگی خط'], ['attr', 'ویژگی دستگاه'], ['dtpl', 'الگوی دستگاه'], ['ltpl', 'الگوی خط']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab2(k)} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${tab2 === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{l}</button>
        ))}
      </div>
      {tab2 === 'plattr' && <SimpleCrud url="/production-line-attributes/" canManage={canManage} notify={notify} cols={[{ k: 'name', label: 'نام' }, { k: 'unit', label: 'واحد' }]} />}
      {tab2 === 'attr' && <SimpleCrud url="/attributes/" canManage={canManage} notify={notify} cols={[{ k: 'name', label: 'نام' }, { k: 'unit', label: 'واحد' }]} />}
      {tab2 === 'dtpl' && <SimpleCrud url="/device-templates/" canManage={canManage} notify={notify} cols={[{ k: 'name', label: 'نام' }, { k: 'description', label: 'توضیحات' }]} />}
      {tab2 === 'ltpl' && <SimpleCrud url="/production-line-templates/" canManage={canManage} notify={notify} cols={[{ k: 'name', label: 'نام' }, { k: 'description', label: 'توضیحات' }]} />}
      <p className="mt-3 text-xs text-slate-400">تخصیص ویژگی‌ها به الگوها از بخش مدیریت سامانه قابل تنظیم است.</p>
    </div>
  )
}

function TabsSettingsTab({ notify, reload }: any) {
  const { selectedFactory } = useFactory()
  const { user, refreshUser } = useAuth()
  const [parentTabs, setParentTabs] = useState<ParentTabFull[]>([])
  const [childTabs, setChildTabs] = useState<FactoryTabFull[]>([])
  const [tabTypes, setTabTypes] = useState<FactoryTabTypeMeta[]>(() =>
    listRegisteredTabModules().map((m, idx) => ({
      key: m.key,
      label: m.label,
      badge_label: m.badgeLabel,
      description: m.description,
      default_icon: m.key === 'downtime' ? 'clipboard-list' : 'layers',
      default_color: m.key === 'downtime' ? 'rose' : 'slate',
      order: idx * 10,
      capabilities: {},
      default_type_config: {},
    })),
  )
  const [loadingTabs, setLoadingTabs] = useState(false)

  // Child tab modal
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<{ name: string; key: string; description: string; parent: string; tab_type: string }>({
    name: '',
    key: '',
    description: '',
    parent: '',
    tab_type: 'simple',
  })

  // Parent tab modal
  const [parentModalOpen, setParentModalOpen] = useState(false)
  const [editingParent, setEditingParent] = useState<ParentTabFull | null>(null)
  const [parentForm, setParentForm] = useState<{
    name: string
    key: string
    description: string
    icon: FactoryTabIcon
    order: number
    is_active: boolean
    disabled_message: string
  }>({ name: '', key: '', description: '', icon: 'layers', order: 0, is_active: true, disabled_message: '' })

  // JSON Import (copy/paste tab structure) modal
  const [importOpen, setImportOpen] = useState(false)
  const [importJsonText, setImportJsonText] = useState('')
  const [importName, setImportName] = useState('')
  const [importKey, setImportKey] = useState('')
  const [importParent, setImportParent] = useState('auto')
  const [importAutoRename, setImportAutoRename] = useState(true)

  const canManage = user?.is_superuser || user?.role === 'admin' || hasPerm(user?.permissions, 'factory-tabs.manage')

  const loadAll = useCallback(async () => {
    if (!selectedFactory) return
    setLoadingTabs(true)
    try {
      const [pts, cts, typesRes] = await Promise.all([
        getParentTabs({ factory: selectedFactory.id }),
        getFactoryTabs({ factory: selectedFactory.id }),
        getFactoryTabTypes().catch(() => null),
      ])
      setParentTabs(pts)
      setChildTabs(cts)
      if (typesRes && typesRes.length > 0) {
        setTabTypes(typesRes)
      }
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setLoadingTabs(false)
    }
  }, [selectedFactory, notify])

  useEffect(() => { loadAll() }, [loadAll])

  if (!selectedFactory) {
    return <div className="card p-6 text-center text-sm text-slate-400">ابتدا یک کارخانه را از نوار بالا انتخاب کنید.</div>
  }

  const openCreateParent = () => {
    setEditingParent(null)
    setParentForm({
      name: '',
      key: '',
      description: '',
      icon: 'layers',
      order: parentTabs.length,
      is_active: true,
      disabled_message: '',
    })
    setParentModalOpen(true)
  }

  const openEditParent = (pt: ParentTabFull) => {
    setEditingParent(pt)
    setParentForm({
      name: pt.name,
      key: pt.key,
      description: pt.description || '',
      icon: pt.icon,
      order: pt.order,
      is_active: pt.is_active,
      disabled_message: pt.disabled_message || '',
    })
    setParentModalOpen(true)
  }

  const submitParent = async () => {
    if (!parentForm.name.trim()) { notify('نام تب مادر الزامی است', 'error'); return }
    if (!parentForm.key.trim()) { notify('کلید تب مادر الزامی است', 'error'); return }
    setSaving(true)
    try {
      const payload = {
        factory: selectedFactory.id,
        name: parentForm.name.trim(),
        key: parentForm.key.trim(),
        description: parentForm.description,
        icon: parentForm.icon,
        order: Number(parentForm.order) || 0,
        is_active: parentForm.is_active,
        disabled_message: parentForm.disabled_message.trim(),
      }
      if (editingParent) {
        await updateParentTab(editingParent.id, payload)
        notify('تب مادر ویرایش شد')
      } else {
        await createParentTab(payload)
        notify('تب مادر ساخته شد')
      }
      setParentModalOpen(false)
      await loadAll()
      reload()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const toggleParentActive = async (pt: ParentTabFull) => {
    try {
      await updateParentTab(pt.id, { is_active: !pt.is_active })
      notify(pt.is_active ? `تب مادر «${pt.name}» غیرفعال شد` : `تب مادر «${pt.name}» فعال شد`)
      await loadAll()
      reload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const removeParent = async (pt: ParentTabFull) => {
    if (!confirm(`حذف تب مادر «${pt.name}»؟ تب‌های بچه زیرمجموعه آن حذف نمی‌شوند و به بخش «دسته‌بندی‌نشده» منتقل می‌شوند.`)) return
    try {
      await deleteParentTab(pt.id)
      notify('تب مادر حذف شد')
      await loadAll()
      reload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const handleExportTabJson = async (t: FactoryTabFull) => {
    try {
      const data = await exportFactoryTabJson(t.id)
      const jsonStr = JSON.stringify(data, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${t.key || 'tab'}.tab.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      try { await navigator.clipboard.writeText(jsonStr) } catch {}
      notify(`ساختار تب «${t.name}» (بدون رکوردها) دانلود و کپی شد`)
    } catch (e: any) {
      notify(e.message || 'خطا در خروجی JSON', 'error')
    }
  }

  const parsedImportPreview = useMemo(() => {
    if (!importJsonText.trim()) return null
    try {
      const obj = JSON.parse(importJsonText)
      if (!obj || typeof obj !== 'object' || !obj.tab) return { error: 'ساختار JSON معتبر نیست (بخش tab یافت نشد)' }
      const reps = Array.isArray(obj.reports) ? obj.reports : []
      const widgetCount = reps.reduce((acc: number, r: any) => acc + (Array.isArray(r?.widgets) ? r.widgets.length : 0), 0)
      return {
        data: obj,
        tabName: String(obj.tab.name || ''),
        tabKey: String(obj.tab.key || ''),
        inputsCount: Array.isArray(obj.inputs) ? obj.inputs.length : 0,
        outputsCount: Array.isArray(obj.outputs) ? obj.outputs.length : 0,
        reportsCount: reps.length,
        widgetsCount: widgetCount,
      }
    } catch {
      return { error: 'متن JSON معتبر نیست' }
    }
  }, [importJsonText])

  const handleImportFile = (file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const txt = String(reader.result || '')
      setImportJsonText(txt)
      try {
        const obj = JSON.parse(txt)
        if (obj?.tab?.name) setImportName(String(obj.tab.name))
        if (obj?.tab?.key) setImportKey(String(obj.tab.key))
      } catch {}
    }
    reader.readAsText(file, 'utf-8')
  }

  const submitImportJson = async () => {
    if (!parsedImportPreview || 'error' in parsedImportPreview) {
      notify(parsedImportPreview?.error || 'فایل یا متن JSON را وارد کنید', 'error')
      return
    }
    setSaving(true)
    try {
      await importFactoryTabJson({
        factory: selectedFactory.id,
        parent: importParent === 'auto' ? 'auto' : importParent ? Number(importParent) : null,
        name: importName.trim() || undefined,
        key: importKey.trim() || undefined,
        auto_rename: importAutoRename,
        payload: parsedImportPreview.data,
      })
      notify('تب با تمام فیلدها، فرمول‌ها، گزارش‌ها و ویجت‌ها در این کارخانه ساخته شد')
      setImportOpen(false)
      setImportJsonText('')
      setImportName('')
      setImportKey('')
      await loadAll()
      reload()
      refreshUser()
    } catch (e: any) {
      notify(e.message || 'خطا در ایمپورت تب', 'error')
    } finally {
      setSaving(false)
    }
  }

  const moveChildToParent = async (child: FactoryTabFull, parentIdStr: string) => {
    const newParentId = parentIdStr ? Number(parentIdStr) : null
    try {
      await updateFactoryTab(child.id, { parent: newParentId })
      notify(`تب «${child.name}» منتقل شد`)
      await loadAll()
      reload()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  const submitChild = async () => {
    if (!form.name.trim()) { notify('نام تب الزامی است', 'error'); return }
    if (!form.key.trim()) { notify('کلید تب الزامی است', 'error'); return }
    const selectedTypeMeta = tabTypes.find((tt) => tt.key === form.tab_type)
    const isDowntime = form.tab_type === 'downtime'
    setSaving(true)
    try {
      await createFactoryTab({
        factory: selectedFactory.id,
        parent: form.parent ? Number(form.parent) : null,
        tab_type: form.tab_type || 'simple',
        type_config: selectedTypeMeta?.default_type_config ?? {},
        icon: selectedTypeMeta?.default_icon ?? (isDowntime ? 'clipboard-list' : 'layers'),
        color: selectedTypeMeta?.default_color ?? (isDowntime ? 'rose' : 'slate'),
        key: form.key.trim(),
        name: form.name.trim(),
        description: form.description,
        record_type: isDowntime ? 'daily' : 'range',
        line_mode: 'required',
        contractor_mode: isDowntime ? 'disabled' : 'optional',
        hour_mode: 'disabled',
        require_line: true,
        contractor_required: false,
        order: childTabs.length,
        is_active: true,
        ...(isDowntime ? {} : { inputs: [], outputs: [] }),
      })
      notify('تب بچه ساخته شد؛ تنظیمات آن را از صفحه خود تب انجام دهید')
      setOpen(false)
      setForm({ name: '', key: '', description: '', parent: '', tab_type: 'simple' })
      await loadAll()
      reload()
      refreshUser()
    } catch (e: any) { notify(e.message, 'error') }
    finally { setSaving(false) }
  }

  const uncategorized = childTabs.filter((t) => !t.parent)

  return (
    <div className="space-y-6">
      {/* بخش ۱: مدیریت تب‌های مادر */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-black text-ink-800 dark:text-slate-100">
              <FolderTree className="h-4 w-4 text-[#efa73f]" />
              تب‌های مادر (دسته‌بندی منوی اصلی) — کارخانه «{selectedFactory.name}»
            </div>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-slate-400">
              تب‌های مادر در نوار منوی بالای سایت نمایش داده می‌شوند. می‌توانید آن‌ها را بسازید، ویرایش کنید یا فعال/غیرفعال نمایید.
            </p>
          </div>
          {canManage && (
            <button className="btn-primary text-xs" onClick={openCreateParent}>
              <Plus className="h-4 w-4" /> افزودن تب مادر جدید
            </button>
          )}
        </div>

        {loadingTabs ? (
          <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {parentTabs.map((pt) => {
              const count = childTabs.filter((c) => c.parent === pt.id).length
              return (
                <div
                  key={pt.id}
                  className={`rounded-xl border p-3 transition ${
                    pt.is_active
                      ? 'border-[#e4ddd2] bg-white dark:border-slate-700 dark:bg-slate-900'
                      : 'border-dashed border-slate-300 bg-slate-50/70 opacity-75 dark:border-slate-700 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <TabIconBadge icon={pt.icon} color={pt.color} className="h-4 w-4" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-black text-ink-800 dark:text-white">{pt.name}</div>
                        <div className="text-[10px] font-mono text-slate-400" dir="ltr">{pt.key}</div>
                      </div>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${pt.is_active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
                      {pt.is_active ? 'فعال' : 'غیرفعال'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{count} تب بچه</span>
                    <span>ترتیب: {pt.order}</span>
                  </div>
                  {canManage && (
                    <div className="mt-3 flex items-center justify-end gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => toggleParentActive(pt)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                          pt.is_active
                            ? 'text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/30'
                            : 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30'
                        }`}
                        title={pt.is_active ? 'غیرفعال کردن تب مادر' : 'فعال کردن تب مادر'}
                      >
                        {pt.is_active ? <span className="flex items-center gap-1"><PowerOff className="h-3.5 w-3.5" /> غیرفعال</span> : <span className="flex items-center gap-1"><Power className="h-3.5 w-3.5" /> فعال</span>}
                      </button>
                      <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer" onClick={() => openEditParent(pt)} title="ویرایش">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer" onClick={() => removeParent(pt)} title="حذف">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
            {parentTabs.length === 0 && (
              <span className="col-span-full text-xs text-slate-400">هنوز تب مادری تعریف نشده است.</span>
            )}
          </div>
        )}
      </div>

      {/* بخش ۲: مدیریت تب‌های بچه و انتقال به زیرمجموعه تب‌های مادر */}
      <div className="card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-black text-ink-800 dark:text-slate-100">
              تب‌های بچه (زیرمجموعه‌ها) و دسته‌بندی آن‌ها
            </div>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-slate-400">
              هر تب را می‌توانید مستقیماً به زیرمجموعه یکی از تب‌های مادر منتقل کنید. سطح دسترسی اکانت‌ها همچنان فقط روی تب‌های بچه اعمال می‌شود.
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-outline text-xs" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> ایمپورت تب از JSON
              </button>
              <button className="btn-primary text-xs" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4" /> افزودن تب بچه جدید
              </button>
            </div>
          )}
        </div>

        {/* تب‌های دسته‌بندی‌نشده */}
        {uncategorized.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/40 dark:bg-amber-950/20">
            <div className="mb-2 text-xs font-black text-amber-800 dark:text-amber-300">
              تب‌های دسته‌بندی‌نشده ({uncategorized.length}) — برای انتقال، تب مادر را انتخاب کنید:
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {uncategorized.map((t) => {
                const badge = getTabTypeBadge(t.tab_type)
                return (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  <Link to={`/factory-tabs/${t.id}`} className="flex items-center gap-2 min-w-0 font-bold text-xs text-ink-800 hover:text-brand-600 dark:text-slate-200">
                    <TabIconBadge icon={t.icon} color={t.color} className="h-3.5 w-3.5" />
                    <span className="truncate">{t.name}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                      {t.tab_type_badge || badge.label}
                    </span>
                  </Link>
                  {canManage && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleExportTabJson(t)}
                        className="rounded-lg border border-[#e4ddd2] bg-white p-1.5 text-slate-600 hover:border-[#efa73f] hover:text-[#935a1a] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                        title="کپی / دانلود ساختار JSON این تب (بدون رکوردها)"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <select
                        className="input !h-8 !w-44 !py-0 text-xs"
                        value={t.parent ?? ''}
                        onChange={(e) => moveChildToParent(t, e.target.value)}
                      >
                        <option value="">— بدون تب مادر —</option>
                        {parentTabs.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.name}{!pt.is_active ? ' (غیرفعال)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                )
              })}
            </div>
          </div>
        )}

        {/* لیست تب‌های بچه به تفکیک هر تب مادر */}
        <div className="space-y-3">
          {parentTabs.map((pt) => {
            const children = childTabs.filter((c) => c.parent === pt.id)
            return (
              <div key={pt.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-black text-ink-800 dark:text-slate-200">
                    <TabIconBadge icon={pt.icon} color={pt.color} className="h-3.5 w-3.5" />
                    <span>{pt.name}</span>
                    <span className="text-[10px] font-medium text-slate-400">({children.length} تب)</span>
                  </div>
                </div>
                {children.length === 0 ? (
                  <div className="text-[11px] text-slate-400">تبی در این دسته قرار ندارد.</div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {children.map((t) => {
                      const badge = getTabTypeBadge(t.tab_type)
                      return (
                      <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50">
                        <Link to={`/factory-tabs/${t.id}`} className="flex items-center gap-2 min-w-0 text-xs font-bold text-ink-700 hover:text-brand-600 dark:text-slate-200">
                          <TabIconBadge icon={t.icon} color={t.color} className="h-3.5 w-3.5" />
                          <span className="truncate">{t.name}</span>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                            {t.tab_type_badge || badge.label}
                          </span>
                          <Settings2 className="h-3 w-3 shrink-0 opacity-50" />
                        </Link>
                        {canManage && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleExportTabJson(t)}
                              className="rounded-lg border border-[#e4ddd2] bg-white p-1.5 text-slate-600 hover:border-[#efa73f] hover:text-[#935a1a] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                              title="کپی / دانلود ساختار JSON این تب (بدون رکوردها)"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <select
                              className="input !h-8 !w-44 !py-0 text-xs"
                              value={t.parent ?? ''}
                              onChange={(e) => moveChildToParent(t, e.target.value)}
                            >
                              <option value="">— بدون تب مادر —</option>
                              {parentTabs.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}{!p.is_active ? ' (غیرفعال)' : ''}
                                </option>
                              ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* مودال ساخت تب بچه جدید */}
      <Modal open={open} onClose={() => setOpen(false)} title="افزودن تب بچه جدید" subtitle={`کارخانه ${selectedFactory.name}`}
        footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button><button className="btn-primary" onClick={submitChild} disabled={saving}><Save className="h-4 w-4" /> {saving ? '...' : 'ساخت تب'}</button></>}>
        <div className="space-y-3">
          <div>
            <label className="label">نوع تب بچه (ماژول) *</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {tabTypes.map((tt) => {
                const selected = form.tab_type === tt.key
                const badge = getTabTypeBadge(tt.key)
                return (
                  <button
                    key={tt.key}
                    type="button"
                    onClick={() => setForm({ ...form, tab_type: tt.key })}
                    className={`flex flex-col items-start rounded-xl border p-3 text-right transition cursor-pointer ${
                      selected
                        ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-500 dark:border-brand-500 dark:bg-brand-950/30'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-black text-ink-800 dark:text-white">{tt.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                        {tt.badge_label}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-500 dark:text-slate-400">
                      {tt.description}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <label className="label">تب مادر (دسته‌بندی)</label>
            <select className="input" value={form.parent} onChange={e => setForm({ ...form, parent: e.target.value })}>
              <option value="">— بدون تب مادر (دسته‌بندی‌نشده) —</option>
              {parentTabs.map((pt) => (
                <option key={pt.id} value={pt.id}>{pt.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">نام تب *</label>
            <input
              className="input"
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
              placeholder={form.tab_type === 'downtime' ? 'مثلا: توقفات سنگ‌شکن' : 'مثلا: تناژ تحویلی روزانه'}
            />
          </div>
          <div>
            <label className="label">کلید (key) *</label>
            <input
              className="input font-mono"
              dir="ltr"
              value={form.key}
              onChange={e => setForm({ ...form, key: e.target.value.replace(/\s+/g, '-') })}
              placeholder={form.tab_type === 'downtime' ? 'crusher-downtime' : 'tonnage-delivery'}
            />
          </div>
          <div><label className="label">توضیحات</label><textarea className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-[11px] text-ink-500 dark:bg-slate-800/60 dark:text-slate-400">
            {form.tab_type === 'downtime'
              ? 'بعد از ساخت، وارد صفحه تب شوید ← زبانه «تنظیمات توقفات و علل خرابی»: محدودسازی خطوط تولید، علل خرابی اختصاصی/عمومی و طراحی گزارش‌ها و ویجت‌ها.'
              : 'بعد از ساخت، وارد صفحه تب شوید ← زبانه «تنظیمات تب»: ورودی‌ها، خروجی‌ها/فرمول‌ها، آیکون و رنگ، سپس گزارش و ویجت‌ها.'}
          </p>
        </div>
      </Modal>

      {/* مودال ساخت/ویرایش تب مادر */}
      <Modal
        open={parentModalOpen}
        onClose={() => setParentModalOpen(false)}
        title={editingParent ? `ویرایش تب مادر «${editingParent.name}»` : 'افزودن تب مادر جدید'}
        subtitle={`کارخانه ${selectedFactory.name}`}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setParentModalOpen(false)}>انصراف</button>
            <button className="btn-primary" onClick={submitParent} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? '...' : 'ذخیره'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">نام تب مادر *</label>
            <input className="input" value={parentForm.name} onChange={(e) => setParentForm({ ...parentForm, name: e.target.value })} placeholder="مثلا: استخراج" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">کلید (key) *</label>
              <input className="input font-mono" dir="ltr" value={parentForm.key} onChange={(e) => setParentForm({ ...parentForm, key: e.target.value.replace(/\s+/g, '-') })} placeholder="extraction" />
            </div>
            <div>
              <label className="label">ترتیب نمایش</label>
              <input type="number" min={0} className="input" value={parentForm.order} onChange={(e) => setParentForm({ ...parentForm, order: Number(e.target.value) })} />
            </div>
          </div>
          <div>
            <label className="label">آیکون</label>
            <select className="input" value={parentForm.icon} onChange={(e) => setParentForm({ ...parentForm, icon: e.target.value as FactoryTabIcon })}>
              {FACTORY_TAB_ICONS.map((ic) => (
                <option key={ic} value={ic}>{ic}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">توضیحات</label>
            <textarea className="input" value={parentForm.description} onChange={(e) => setParentForm({ ...parentForm, description: e.target.value })} />
          </div>
          <div>
            <label className="label">پیام خطای سفارشی هنگام غیرفعال بودن تب مادر</label>
            <textarea
              rows={2}
              className="input text-xs"
              value={parentForm.disabled_message}
              onChange={(e) => setParentForm({ ...parentForm, disabled_message: e.target.value })}
              placeholder="متن پیام در زمان غیرفعال بودن بخش"
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-ink-700 dark:text-slate-200 cursor-pointer">
            <input type="checkbox" checked={parentForm.is_active} onChange={(e) => setParentForm({ ...parentForm, is_active: e.target.checked })} />
            تب مادر فعال باشد
          </label>
        </div>
      </Modal>

      {/* مودال ایمپورت تب از فایل/متن JSON */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="ایمپورت تب از فایل یا متن JSON (کپی ساختار بدون رکوردها)"
        subtitle={`مقصد: کارخانه ${selectedFactory.name}`}
        size="lg"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setImportOpen(false)}>انصراف</button>
            <button
              className="btn-primary"
              onClick={submitImportJson}
              disabled={saving || !parsedImportPreview || 'error' in parsedImportPreview}
            >
              <Upload className="h-4 w-4" /> {saving ? '...' : 'ایجاد تب در این کارخانه'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">آپلود فایل JSON تب (.json)</label>
            <input
              type="file"
              accept=".json,application/json"
              className="input !py-2 text-xs"
              onChange={(e) => handleImportFile(e.target.files?.[0])}
            />
          </div>
          <div>
            <label className="label">یا متن JSON کپی‌شده را اینجا پیست کنید:</label>
            <textarea
              dir="ltr"
              rows={5}
              className="input font-mono text-[11px]"
              value={importJsonText}
              onChange={(e) => {
                const txt = e.target.value
                setImportJsonText(txt)
                try {
                  const obj = JSON.parse(txt)
                  if (obj?.tab?.name && !importName) setImportName(String(obj.tab.name))
                  if (obj?.tab?.key && !importKey) setImportKey(String(obj.tab.key))
                } catch {}
              }}
              placeholder='{"schema": "madan.factory_tab.v1", "tab": {...}, ...}'
            />
          </div>

          {parsedImportPreview && (
            'error' in parsedImportPreview ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                {parsedImportPreview.error}
              </div>
            ) : (
              <div className="surface-warm p-3 text-xs space-y-1">
                <div className="font-black text-[#0f1821] dark:text-white">
                  پیش‌نمایش ساختار آماده ایمپورت (بدون رکوردها): «{parsedImportPreview.tabName}»
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="chip">{parsedImportPreview.inputsCount} ورودی</span>
                  <span className="chip">{parsedImportPreview.outputsCount} خروجی و فرمول</span>
                  <span className="chip">{parsedImportPreview.reportsCount} گزارش</span>
                  <span className="chip">{parsedImportPreview.widgetsCount} ویجت</span>
                </div>
              </div>
            )
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label">نام تب در مقصد (اختیاری)</label>
              <input className="input text-xs" value={importName} onChange={(e) => setImportName(e.target.value)} placeholder="پیش‌فرض از فایل JSON" />
            </div>
            <div>
              <label className="label">کلید (key) در مقصد (اختیاری)</label>
              <input className="input font-mono text-xs" dir="ltr" value={importKey} onChange={(e) => setImportKey(e.target.value.replace(/\s+/g, '-'))} placeholder="پیش‌فرض از فایل JSON" />
            </div>
            <div>
              <label className="label">تب مادر مقصد</label>
              <select className="input text-xs" value={importParent} onChange={(e) => setImportParent(e.target.value)}>
                <option value="auto">تشخیص خودکار بر اساس نام/کلید</option>
                <option value="">— بدون تب مادر —</option>
                {parentTabs.map((pt) => (
                  <option key={pt.id} value={pt.id}>{pt.name}</option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input type="checkbox" checked={importAutoRename} onChange={(e) => setImportAutoRename(e.target.checked)} />
            اگر کلید تب در این کارخانه تکراری بود، به‌صورت خودکار پسوند اضافه شود
          </label>
        </div>
      </Modal>
    </div>
  )
}

function PdfTemplatesTab({ notify, canManage }: { notify: (m: string, t?: any) => void; canManage: boolean }) {
  const { selectedFactory } = useFactory()
  const [rows, setRows] = useState<PdfReportTemplate[]>([])
  const [tabs, setTabs] = useState<FactoryTabFull[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<PdfReportTemplate | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<{
    scope: 'all' | 'tab' | 'downtime'
    tab: string
    title: string
    subtitle: string
    include_raw_table: boolean
    include_charts: boolean
    is_default: boolean
    is_active: boolean
  }>({
    scope: 'tab',
    tab: '',
    title: '',
    subtitle: '',
    include_raw_table: true,
    include_charts: true,
    is_default: true,
    is_active: true,
  })

  const load = useCallback(async () => {
    if (!selectedFactory) return
    try {
      const [tpls, cts] = await Promise.all([
        getPdfTemplates({ factory: selectedFactory.id }),
        getFactoryTabs({ factory: selectedFactory.id }),
      ])
      setRows(tpls)
      setTabs(cts)
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }, [selectedFactory, notify])

  useEffect(() => { load() }, [load])

  if (!selectedFactory) {
    return <div className="card p-6 text-center text-sm text-slate-400">ابتدا یک کارخانه را از نوار بالا انتخاب کنید.</div>
  }

  const openCreate = () => {
    setEditing(null)
    setForm({
      scope: 'tab',
      tab: tabs[0] ? String(tabs[0].id) : '',
      title: '',
      subtitle: '',
      include_raw_table: true,
      include_charts: true,
      is_default: true,
      is_active: true,
    })
    setOpen(true)
  }

  const openEdit = (r: PdfReportTemplate) => {
    setEditing(r)
    setForm({
      scope: r.scope,
      tab: r.tab ? String(r.tab) : '',
      title: r.title,
      subtitle: r.subtitle || '',
      include_raw_table: r.include_raw_table,
      include_charts: r.include_charts,
      is_default: r.is_default,
      is_active: r.is_active,
    })
    setOpen(true)
  }

  const submit = async () => {
    if (!form.title.trim()) { notify('عنوان گزارش الزامی است', 'error'); return }
    setSaving(true)
    try {
      const payload = {
        factory: selectedFactory.id,
        scope: form.scope,
        tab: form.scope === 'tab' && form.tab ? Number(form.tab) : null,
        title: form.title.trim(),
        subtitle: form.subtitle.trim(),
        include_raw_table: form.include_raw_table,
        include_charts: form.include_charts,
        is_default: form.is_default,
        is_active: form.is_active,
      }
      if (editing) {
        await updatePdfTemplate(editing.id, payload)
        notify('قالب گزارش PDF ویرایش شد')
      } else {
        await createPdfTemplate(payload)
        notify('قالب گزارش PDF ساخته شد')
      }
      setOpen(false)
      load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (r: PdfReportTemplate) => {
    if (!confirm(`حذف قالب «${r.title}»؟`)) return
    try {
      await deletePdfTemplate(r.id)
      notify('قالب حذف شد')
      load()
    } catch (e: any) {
      notify(e.message, 'error')
    }
  }

  return (
    <div className="card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-black text-[#0f1821] dark:text-white">
            قالب‌های گزارش رسمی PDF — کارخانه «{selectedFactory.name}»
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            عناوین پیش‌فرض هدر PDF و تنظیمات خروجی را برای هر تب (مثلاً خروجی از انبار) یا کل منوها تعریف کنید.
          </p>
        </div>
        {canManage && (
          <button className="btn-primary text-xs" onClick={openCreate}>
            <Plus className="h-4 w-4" /> افزودن قالب گزارش PDF
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
          هنوز قالبی تعریف نشده است.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#e4ddd2] bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-black text-[#0f1821] dark:text-white">{r.title}</span>
                  {r.is_default && <span className="chip !bg-[#fae8ce] !text-[#935a1a] !text-[10px]">پیش‌فرض</span>}
                  {!r.is_active && <span className="chip !text-[10px]">غیرفعال</span>}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {r.scope === 'all' ? 'همه منوها و تب‌ها' : r.scope === 'downtime' ? 'توقفات خط تولید' : `تب: ${r.tab_name || `#${r.tab}`}`}
                </div>
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-1">
                  <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer" onClick={() => openEdit(r)}>
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer" onClick={() => remove(r)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'ویرایش قالب گزارش PDF' : 'افزودن قالب گزارش PDF'}
        subtitle={`کارخانه ${selectedFactory.name}`}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button>
            <button className="btn-primary" onClick={submit} disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? '...' : 'ذخیره'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label">عنوان گزارش در هدر PDF *</label>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="عنوان قالب گزارش" />
          </div>
          <div>
            <label className="label">زیرعنوان (اختیاری)</label>
            <input className="input" value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">محدوده منو</label>
              <select className="input" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as any })}>
                <option value="tab">تب مشخص کارخانه</option>
                <option value="all">همه منوها و تب‌ها</option>
                <option value="downtime">توقفات خط تولید</option>
              </select>
            </div>
            {form.scope === 'tab' && (
              <div>
                <label className="label">انتخاب تب</label>
                <select className="input" value={form.tab} onChange={(e) => setForm({ ...form, tab: e.target.value })}>
                  {tabs.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-4 pt-1 text-xs font-bold">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={form.include_charts} onChange={(e) => setForm({ ...form, include_charts: e.target.checked })} />
              شامل نمودارها
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={form.include_raw_table} onChange={(e) => setForm({ ...form, include_raw_table: e.target.checked })} />
              شامل جدول رکوردها
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
              پیش‌فرض
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
              فعال
            </label>
          </div>
        </div>
      </Modal>
    </div>
  )
}

function SimpleCrud({ url, canManage, notify, cols }: any) {
  const [rows, setRows] = useState<any[]>([])
  const load = async () => { const d = await api.get(url).then(r => r.data); setRows(Array.isArray(d) ? d : d.results ?? []) }
  useEffect(() => { load() }, [url])
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState<Record<string, string>>({})
  const openCreate = () => { setEditing(null); const f: any = {}; cols.forEach((c: any) => f[c.k] = ''); setForm(f); setOpen(true) }
  const openEdit = (r: any) => { setEditing(r); const f: any = {}; cols.forEach((c: any) => f[c.k] = r[c.k] ?? ''); setForm(f); setOpen(true) }
  const submit = async () => { const payload: any = {}; cols.forEach((c: any) => payload[c.k] = form[c.k]); if (!payload[cols[0].k]?.trim()) { notify(`${cols[0].label} الزامی است`, 'error'); return } try { if (editing) await api.patch(`${url}${editing.id}/`, payload); else await api.post(url, payload); notify('ذخیره شد'); setOpen(false); load() } catch (e: any) { notify(e.message, 'error') } }
  const del = async (r: any) => { if (!confirm(`حذف ${r[cols[0].k]}؟`)) return; try { await api.delete(`${url}${r.id}/`); notify('حذف شد'); load() } catch (e: any) { notify(e.message, 'error') } }
  return (
    <div>
      <div className="mb-2 flex justify-end">{canManage && <button className="btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> جدید</button>}</div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b bg-slate-50 text-right text-xs text-slate-500">{cols.map((c: any) => <th key={c.k} className="px-2 py-2">{c.label}</th>)}<th className="px-2 py-2">عملیات</th></tr></thead><tbody>{rows.map(r => <tr key={r.id} className="border-b">{cols.map((c: any) => <td key={c.k} className="px-2 py-2">{r[c.k] || '—'}</td>)}<td className="px-2 py-2"><div className="flex gap-1">{canManage && <><button className="rounded p-1 hover:bg-slate-100" onClick={() => openEdit(r)}><Pencil className="h-4 w-4" /></button><button className="rounded p-1 hover:bg-rose-50 text-rose-600" onClick={() => del(r)}><Trash2 className="h-4 w-4" /></button></>}</div></td></tr>)}{rows.length === 0 && <tr><td colSpan={cols.length + 1} className="py-6 text-center text-sm text-slate-400">موردی نیست</td></tr>}</tbody></table></div>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'ویرایش' : 'جدید'} footer={<><button className="btn-ghost" onClick={() => setOpen(false)}>انصراف</button><button className="btn-primary" onClick={submit}><Save className="h-4 w-4" /> ذخیره</button></>}>
        <div className="space-y-3">{cols.map((c: any) => <div key={c.k}><label className="label">{c.label} {c.k === cols[0].k ? '*' : ''}</label><input className="input" value={form[c.k] ?? ''} onChange={e => setForm({ ...form, [c.k]: e.target.value })} /></div>)}</div>
      </Modal>
    </div>
  )
}
