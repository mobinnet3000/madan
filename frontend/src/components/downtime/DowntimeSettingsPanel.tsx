import { useEffect, useState } from 'react'
import { Pencil, Plus, RotateCcw, Save, SlidersHorizontal, Trash2, Wrench, X } from 'lucide-react'
import { api } from '../../api/client'
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { useToast } from '../ui/Toast'
import { hasPerm } from '../../constants'
import type { FailureReason } from '../../types'

export default function DowntimeSettingsPanel({
  onOpenViewSettings,
  onResetViewSettings,
}: {
  onOpenViewSettings: () => void
  onResetViewSettings: () => void
}) {
  const { selectedFactory, reload } = useFactory()
  const { user } = useAuth()
  const { notify } = useToast()
  const canManageReasons = Boolean(
    user?.is_superuser || user?.role === 'admin' || hasPerm(user?.permissions, 'settings.manage')
  )

  const [reasons, setReasons] = useState<FailureReason[]>(selectedFactory?.failure_reasons ?? [])
  const [newTitle, setNewTitle] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setReasons(selectedFactory?.failure_reasons ?? [])
  }, [selectedFactory?.failure_reasons])

  const refreshReasons = async () => {
    try {
      const data = await api.get('/failure-reasons/').then((r) => r.data)
      setReasons(Array.isArray(data) ? data : data.results ?? [])
      reload()
    } catch {
      /* ignore */
    }
  }

  const addReason = async () => {
    if (!newTitle.trim()) {
      notify('عنوان علت خرابی الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await api.post('/failure-reasons/', { title: newTitle.trim() })
      setNewTitle('')
      notify('علت خرابی اضافه شد')
      await refreshReasons()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در افزودن علت خرابی', 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveEdit = async (id: number) => {
    if (!editTitle.trim()) return
    setSaving(true)
    try {
      await api.patch(`/failure-reasons/${id}/`, { title: editTitle.trim() })
      setEditingId(null)
      notify('علت خرابی ویرایش شد')
      await refreshReasons()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در ویرایش', 'error')
    } finally {
      setSaving(false)
    }
  }

  const deleteReason = async (r: FailureReason) => {
    if (!window.confirm(`علت خرابی «${r.title}» حذف شود؟`)) return
    setSaving(true)
    try {
      await api.delete(`/failure-reasons/${r.id}/`)
      notify('علت خرابی حذف شد')
      await refreshReasons()
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'خطا در حذف', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* تنظیمات نمایش و خلاصه */}
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-brand-600" />
            <div>
              <h3 className="text-sm font-bold text-ink-800 dark:text-slate-100">
                تنظیمات نمایش جدول و نوار خلاصه توقفات
              </h3>
              <p className="text-xs text-ink-400 dark:text-slate-400">
                تعیین حالت پیش‌فرض (روزانه/جدول کامل)، ستون‌های قابل نمایش، کارت‌های خلاصه و مرتب‌سازی برای {selectedFactory?.name ?? 'کارخانه'}.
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

      {/* مدیریت لیست علل خرابی مرجع */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-ink-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-rose-600" />
            <div>
              <h3 className="text-sm font-bold text-ink-800 dark:text-slate-100">
                فهرست علل خرابی مرجع ({reasons.length} مورد)
              </h3>
              <p className="text-[11px] text-ink-400 dark:text-slate-400">
                علل خرابی قابل انتخاب در فرم ثبت توقف، فیلترها و ویجت‌های گزارش‌ساز
              </p>
            </div>
          </div>
        </div>

        {canManageReasons && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input !h-9 max-w-sm flex-1 text-xs"
              placeholder="عنوان علت خرابی جدید (مثلا: خرابی گیربکس، قطع برق، کمبود خوراک)..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addReason()
                }
              }}
            />
            <button type="button" className="btn-primary !h-9 text-xs font-bold" onClick={addReason} disabled={saving}>
              <Plus className="h-4 w-4" /> افزودن علت خرابی
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {reasons.map((r) => (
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
                      if (e.key === 'Enter') saveEdit(r.id)
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                  />
                  <button type="button" onClick={() => saveEdit(r.id)} className="rounded p-1 text-emerald-600 hover:bg-emerald-50">
                    <Save className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => setEditingId(null)} className="rounded p-1 text-slate-400 hover:bg-slate-200">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="truncate text-xs font-semibold text-ink-800 dark:text-slate-200">{r.title}</span>
                  {canManageReasons && (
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
          ))}
        </div>
      </div>
    </div>
  )
}
