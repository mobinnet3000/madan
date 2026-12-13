import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CheckSquare,
  Download,
  FolderTree,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react'
import { api } from '../../api/client'
import {
  deleteFactoryTab,
  exportFactoryTabJson,
  getParentTabs,
  updateFactoryTab,
} from '../../api/factoryTabs'
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../../components/ui/Toast'
import { hasPerm, hasTabPerm } from '../../constants'
import {
  FACTORY_TAB_COLORS,
  FACTORY_TAB_ICONS,
  type DowntimeTabTypeConfig,
  type FactoryTabBrief,
  type FactoryTabColor,
  type FactoryTabIcon,
  type FailureReason,
  type ParentTabFull,
} from '../../types'
import { TAB_COLOR_BG, tabIcon } from '../../utils/tabIcons'

interface Props {
  tab: FactoryTabBrief
  onOpenViewSettings: () => void
  onResetViewSettings: () => void
  onReasonsChanged?: () => void
  onTabUpdated?: () => void
}

export default function DowntimeTabSettings({
  tab,
  onOpenViewSettings,
  onResetViewSettings,
  onReasonsChanged,
  onTabUpdated,
}: Props) {
  const navigate = useNavigate()
  const { selectedFactory, reload } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()

  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const canManageTab = Boolean(isAdmin || hasTabPerm(user?.permissions, tab.id, 'manage'))
  const canManageSharedReasons = Boolean(isAdmin || hasPerm(user?.permissions, 'settings.manage'))

  const typeCfg = (tab.type_config ?? {}) as DowntimeTabTypeConfig
  const [name, setName] = useState(tab.name)
  const [keyVal, setKeyVal] = useState(tab.key)
  const [description, setDescription] = useState(tab.description || '')
  const [parentId, setParentId] = useState<string>(tab.parent ? String(tab.parent) : '')
  const [icon, setIcon] = useState<FactoryTabIcon>(tab.icon || 'clipboard-list')
  const [color, setColor] = useState<FactoryTabColor>(tab.color || 'rose')
  const [order, setOrder] = useState<number>(tab.order ?? 0)
  const [isActive, setIsActive] = useState<boolean>(tab.is_active)
  const [allowedLineIds, setAllowedLineIds] = useState<number[]>(
    Array.isArray(typeCfg.allowed_line_ids) ? typeCfg.allowed_line_ids : [],
  )
  const [reasonScope, setReasonScope] = useState<'shared_and_own' | 'own_only'>(
    typeCfg.failure_reason_scope === 'own_only' ? 'own_only' : 'shared_and_own',
  )
  const [parentTabs, setParentTabs] = useState<ParentTabFull[]>([])
  const [savingMeta, setSavingMeta] = useState(false)

  // علل خرابی
  const [reasons, setReasons] = useState<FailureReason[]>([])
  const [newTitle, setNewTitle] = useState('')
  const [newIsShared, setNewIsShared] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [savingReason, setSavingReason] = useState(false)

  useEffect(() => {
    const cfg = (tab.type_config ?? {}) as DowntimeTabTypeConfig
    setName(tab.name)
    setKeyVal(tab.key)
    setDescription(tab.description || '')
    setParentId(tab.parent ? String(tab.parent) : '')
    setIcon(tab.icon || 'clipboard-list')
    setColor(tab.color || 'rose')
    setOrder(tab.order ?? 0)
    setIsActive(tab.is_active)
    setAllowedLineIds(Array.isArray(cfg.allowed_line_ids) ? cfg.allowed_line_ids : [])
    setReasonScope(cfg.failure_reason_scope === 'own_only' ? 'own_only' : 'shared_and_own')
  }, [tab])

  useEffect(() => {
    if (!selectedFactory?.id) return
    getParentTabs({ factory: selectedFactory.id }).then(setParentTabs).catch(() => setParentTabs([]))
  }, [selectedFactory?.id])

  const loadReasons = useCallback(async () => {
    try {
      const data = await api.get<FailureReason[]>('/failure-reasons/', { params: { tab: tab.id } }).then((r) => r.data)
      setReasons(Array.isArray(data) ? data : [])
    } catch {
      setReasons([])
    }
  }, [tab.id])

  useEffect(() => {
    loadReasons()
  }, [loadReasons, reasonScope])

  const factoryLines = useMemo(() => selectedFactory?.lines ?? [], [selectedFactory?.lines])

  const toggleLine = (lid: number) => {
    setAllowedLineIds((prev) => (prev.includes(lid) ? prev.filter((x) => x !== lid) : [...prev, lid]))
  }

  const saveTabSettings = async () => {
    if (!name.trim() || !keyVal.trim()) {
      notify('نام و کلید تب الزامی است', 'error')
      return
    }
    setSavingMeta(true)
    try {
      await updateFactoryTab(tab.id, {
        name: name.trim(),
        key: keyVal.trim().replace(/\s+/g, '-'),
        description,
        parent: parentId ? Number(parentId) : null,
        icon,
        color,
        order: Number(order) || 0,
        is_active: isActive,
        type_config: {
          allowed_line_ids: allowedLineIds,
          failure_reason_scope: reasonScope,
        },
      })
      notify('تنظیمات تب توقفاتی ذخیره شد')
      await reload()
      await loadReasons()
      onTabUpdated?.()
      onReasonsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ذخیره تنظیمات تب', 'error')
    } finally {
      setSavingMeta(false)
    }
  }

  const handleExportJson = async () => {
    try {
      const data = await exportFactoryTabJson(tab.id)
      const jsonStr = JSON.stringify(data, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${tab.key || 'downtime-tab'}.tab.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      try {
        await navigator.clipboard.writeText(jsonStr)
      } catch {}
      notify('ساختار تب توقفاتی (بدون رکوردها) دانلود و کپی شد')
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در خروجی JSON', 'error')
    }
  }

  const handleDeleteTab = async () => {
    if (
      !window.confirm(
        `آیا از حذف تب توقفاتی «${tab.name}» اطمینان دارید؟ تمام رکوردها، علل خرابی اختصاصی و گزارش‌های این تب حذف می‌شوند.`,
      )
    ) {
      return
    }
    setSavingMeta(true)
    try {
      await deleteFactoryTab(tab.id)
      notify(`تب «${tab.name}» حذف شد`)
      await reload()
      navigate('/settings')
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در حذف تب', 'error')
    } finally {
      setSavingMeta(false)
    }
  }

  const addReason = async () => {
    if (!newTitle.trim()) {
      notify('عنوان علت خرابی الزامی است', 'error')
      return
    }
    setSavingReason(true)
    try {
      await api.post('/failure-reasons/', {
        title: newTitle.trim(),
        tab: newIsShared && canManageSharedReasons ? null : tab.id,
      })
      setNewTitle('')
      notify(newIsShared ? 'علت خرابی عمومی کارخانه اضافه شد' : 'علت خرابی اختصاصی این تب اضافه شد')
      await loadReasons()
      reload()
      onReasonsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در افزودن علت خرابی', 'error')
    } finally {
      setSavingReason(false)
    }
  }

  const saveEditReason = async (id: number) => {
    if (!editTitle.trim()) return
    setSavingReason(true)
    try {
      await api.patch(`/failure-reasons/${id}/`, { title: editTitle.trim() })
      setEditingId(null)
      notify('علت خرابی ویرایش شد')
      await loadReasons()
      reload()
      onReasonsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ویرایش', 'error')
    } finally {
      setSavingReason(false)
    }
  }

  const deleteReason = async (r: FailureReason) => {
    if (!window.confirm(`علت خرابی «${r.title}» حذف شود؟`)) return
    setSavingReason(true)
    try {
      await api.delete(`/failure-reasons/${r.id}/`)
      notify('علت خرابی حذف شد')
      await loadReasons()
      reload()
      onReasonsChanged?.()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در حذف', 'error')
    } finally {
      setSavingReason(false)
    }
  }

  const ownReasons = reasons.filter((r) => r.tab === tab.id)
  const sharedReasons = reasons.filter((r) => !r.tab)

  return (
    <div className="space-y-4">
      {/* ۱. شناسنامه، تب مادر، محدودیت خطوط و حالت علل خرابی */}
      {canManageTab && (
        <div className="card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-rose-600" />
              <div>
                <h3 className="text-sm font-black text-ink-800 dark:text-slate-100">
                  تنظیمات تب توقفاتی «{tab.name}»
                </h3>
                <p className="text-[11px] text-ink-400 dark:text-slate-400">
                  مشخصات ظاهری، دسته‌بندی زیر تب مادر، محدودسازی خطوط تولید و سیاست علل خرابی این تب
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ghost !h-8 text-xs" onClick={handleExportJson}>
                <Download className="h-3.5 w-3.5" /> خروجی JSON ساختار
              </button>
              <button
                type="button"
                className="btn-primary !h-8 text-xs font-bold"
                onClick={saveTabSettings}
                disabled={savingMeta}
              >
                <Save className="h-3.5 w-3.5" /> {savingMeta ? 'در حال ذخیره...' : 'ذخیره تنظیمات تب'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label">نام تب *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="label">کلید (key) *</label>
              <input
                className="input font-mono"
                dir="ltr"
                value={keyVal}
                onChange={(e) => setKeyVal(e.target.value.replace(/\s+/g, '-'))}
              />
            </div>
            <div>
              <label className="label">تب مادر (دسته‌بندی)</label>
              <select className="input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value="">— بدون تب مادر —</option>
                {parentTabs.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.name}
                    {!pt.is_active ? ' (غیرفعال)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">ترتیب نمایش</label>
              <input
                type="number"
                min={0}
                className="input"
                value={order}
                onChange={(e) => setOrder(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">توضیحات</label>
              <input
                className="input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیح کوتاه برای کارت تب..."
              />
            </div>
            <div className="flex items-end gap-4">
              <label className="flex items-center gap-2 text-xs font-bold text-ink-700 dark:text-slate-200 cursor-pointer pb-2">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                تب فعال باشد
              </label>
            </div>
          </div>

          {/* آیکون و رنگ */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <label className="label">آیکون</label>
              <div className="flex flex-wrap gap-1.5">
                {FACTORY_TAB_ICONS.map((ic) => {
                  const IcComp = tabIcon(ic)
                  const sel = icon === ic
                  return (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => setIcon(ic)}
                      className={`rounded-lg border p-1.5 transition cursor-pointer ${
                        sel
                          ? 'border-brand-600 bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300'
                          : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900'
                      }`}
                      title={ic}
                    >
                      <IcComp className="h-3.5 w-3.5" />
                    </button>
                  )
                })}
              </div>
            </div>
            <div>
              <label className="label">رنگ</label>
              <div className="flex flex-wrap gap-1.5">
                {FACTORY_TAB_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      TAB_COLOR_BG[c]
                    } ${color === c ? 'ring-2 ring-offset-1 ring-ink-900 dark:ring-white' : 'opacity-70 hover:opacity-100'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* محدودسازی خطوط تولید */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-black text-ink-800 dark:text-slate-100">
                  محدودسازی خطوط تولید این تب
                </div>
                <p className="text-[11px] text-ink-500 dark:text-slate-400">
                  اگر هیچ خطی انتخاب نشود، این تب به <b>همه خطوط کارخانه</b> دسترسی دارد. با انتخاب یک یا چند خط، ثبت و گزارش این تب فقط به همان خطوط محدود می‌شود.
                </p>
              </div>
              {allowedLineIds.length > 0 && (
                <button
                  type="button"
                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                  onClick={() => setAllowedLineIds([])}
                >
                  پاک کردن محدودیت (همه خطوط)
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {factoryLines.map((l) => {
                const checked = allowedLineIds.includes(l.id)
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => toggleLine(l.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      checked
                        ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {checked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-50" />}
                    <span>{l.name}</span>
                  </button>
                )
              })}
              {factoryLines.length === 0 && (
                <span className="text-xs text-slate-400">خطی در این کارخانه تعریف نشده است.</span>
              )}
            </div>
          </div>

          {/* سیاست علل خرابی */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40 space-y-2">
            <div className="text-xs font-black text-ink-800 dark:text-slate-100">
              منبع علل خرابی این تب
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name={`reason_scope_${tab.id}`}
                  checked={reasonScope === 'shared_and_own'}
                  onChange={() => setReasonScope('shared_and_own')}
                />
                علل خرابی عمومی کارخانه + اختصاصی این تب
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name={`reason_scope_${tab.id}`}
                  checked={reasonScope === 'own_only'}
                  onChange={() => setReasonScope('own_only')}
                />
                فقط علل خرابی اختصاصی این تب
              </label>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={handleDeleteTab}
              disabled={savingMeta}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> حذف این تب توقفاتی
            </button>
          </div>
        </div>
      )}

      {/* ۲. تنظیمات نمایش و خلاصه */}
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-brand-600" />
            <div>
              <h3 className="text-sm font-bold text-ink-800 dark:text-slate-100">
                تنظیمات نمایش جدول و نوار خلاصه
              </h3>
              <p className="text-xs text-ink-400 dark:text-slate-400">
                تعیین حالت پیش‌فرض (گروه‌بندی شیفت / جدول کامل)، ستون‌های قابل نمایش و مرتب‌سازی اختصاصی تب «{tab.name}»
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary !h-9 text-xs font-bold" onClick={onOpenViewSettings}>
              <SlidersHorizontal className="h-4 w-4" /> باز کردن تنظیمات نمایش
            </button>
            <button type="button" className="btn-ghost !h-9 text-xs !text-rose-600" onClick={onResetViewSettings}>
              <RotateCcw className="h-3.5 w-3.5" /> بازنشانی پیش‌فرض
            </button>
          </div>
        </div>
      </div>

      {/* ۳. مدیریت لیست علل خرابی (اختصاصی تب + عمومی) */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-ink-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-ink-800 dark:text-slate-100">
                فهرست علل خرابی این تب ({reasons.length} مورد)
              </h3>
              <p className="text-[11px] text-ink-400 dark:text-slate-400">
                {ownReasons.length} اختصاصی این تب · {sharedReasons.length} عمومی کارخانه
              </p>
            </div>
          </div>
        </div>

        {(canManageTab || canManageSharedReasons) && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input !h-9 max-w-sm flex-1 text-xs"
              placeholder="عنوان علت خرابی جدید (مثلا: خرابی گیربکس، قطع برق)..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addReason()
                }
              }}
            />
            {canManageSharedReasons && (
              <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsShared}
                  onChange={(e) => setNewIsShared(e.target.checked)}
                />
                عمومی (مشترک در همه تب‌های توقفاتی)
              </label>
            )}
            <button type="button" className="btn-primary !h-9 text-xs font-bold" onClick={addReason} disabled={savingReason}>
              <Plus className="h-4 w-4" /> افزودن علت خرابی
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {reasons.map((r) => {
            const isOwn = r.tab === tab.id
            const canEditThis = isOwn ? canManageTab : canManageSharedReasons
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50"
              >
                {editingId === r.id ? (
                  <div className="flex flex-1 items-center gap-1.5">
                    <input
                      className="input !h-7 flex-1 text-xs"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEditReason(r.id)
                        if (e.key === 'Escape') setEditingId(null)
                      }}
                    />
                    <button type="button" onClick={() => saveEditReason(r.id)} className="rounded p-1 text-emerald-600 hover:bg-emerald-50">
                      <Save className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="rounded p-1 text-slate-400 hover:bg-slate-200">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-xs font-semibold text-ink-800 dark:text-slate-200">{r.title}</span>
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-bold ${
                          isOwn
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {isOwn ? 'اختصاصی' : 'عمومی'}
                      </span>
                    </div>
                    {canEditThis && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(r.id)
                            setEditTitle(r.title)
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-brand-600 dark:hover:bg-slate-700"
                          title="ویرایش"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteReason(r)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          title="حذف"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
          {reasons.length === 0 && (
            <div className="col-span-full py-4 text-center text-xs text-slate-400">
              هنوز علت خرابی برای این تب ثبت نشده است.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
