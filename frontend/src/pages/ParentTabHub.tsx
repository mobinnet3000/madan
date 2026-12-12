import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Calendar, ClipboardList, Layers, Lock, Plus, Settings2, Sparkles } from 'lucide-react'
import { useFactory } from '../store/FactoryContext'
import { useAuth } from '../store/AuthContext'
import { hasPerm } from '../constants'
import { getVisibleNavigation } from '../components/layout/navConfig'
import { getFactoryTabRecords } from '../api/factoryTabs'
import { formatDate, formatNumber } from '../utils'
import { tabIcon } from '../utils/tabIcons'
import type { FactoryTabBrief } from '../types'

interface ChildPreviewStat {
  count: number
  lastDate: string | null
}

export default function ParentTabHub() {
  const { parentId } = useParams<{ parentId: string }>()
  const { selectedFactory } = useFactory()
  const { user } = useAuth()
  const [stats, setStats] = useState<Record<number, ChildPreviewStat>>({})
  const [loadingStats, setLoadingStats] = useState(false)

  const { allParentTabs, childrenByParent, canManageTabs } = useMemo(
    () => getVisibleNavigation(user, selectedFactory),
    [user, selectedFactory],
  )

  const parentTab = useMemo(
    () => allParentTabs.find((p) => String(p.id) === parentId) ?? null,
    [allParentTabs, parentId],
  )

  const childTabs: FactoryTabBrief[] = useMemo(() => {
    if (!parentTab) return []
    return childrenByParent.get(parentTab.id) ?? []
  }, [parentTab, childrenByParent])

  useEffect(() => {
    if (!childTabs.length) {
      setStats({})
      return
    }
    let cancelled = false
    setLoadingStats(true)
    Promise.all(
      childTabs.map(async (t) => {
        try {
          const r = await getFactoryTabRecords({ tab: t.id }, 1, 1)
          return [t.id, { count: r.count ?? 0, lastDate: r.results[0]?.date_from ?? null }] as const
        } catch {
          return [t.id, { count: 0, lastDate: null }] as const
        }
      }),
    ).then((entries) => {
      if (cancelled) return
      const map: Record<number, ChildPreviewStat> = {}
      entries.forEach(([id, val]) => {
        map[id] = val
      })
      setStats(map)
      setLoadingStats(false)
    })
    return () => {
      cancelled = true
    }
  }, [childTabs])

  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || 'کاربر گرامی'
  const showLogsCard =
    Boolean(parentTab && (parentTab.key === 'processing' || parentTab.name === 'فرآوری') && hasPerm(user?.permissions, 'logs.view'))

  if (!parentTab) {
    return (
      <div className="card-glass mx-auto max-w-xl p-8 text-center">
        <Sparkles className="mx-auto mb-3 h-8 w-8 text-[#efa73f]" />
        <h2 className="text-lg font-black text-[#0f1821] dark:text-white">تب مادر یافت نشد</h2>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          می‌توانید از منوی بالا بخش دیگری را انتخاب کنید یا به داشبورد برگردید.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link to="/" className="btn-primary">
            بازگشت به داشبورد
          </Link>
          {canManageTabs && (
            <Link to="/settings" className="btn-ghost">
              مدیریت تب‌ها
            </Link>
          )}
        </div>
      </div>
    )
  }

  if (!parentTab.is_active) {
    const msg =
      parentTab.disabled_message?.trim() ||
      'شما دسترسی مجاز به این بخش را ندارید. جهت خرید و فعال‌سازی این بخش با پشتیبانی تماس بگیرید.'
    return (
      <div className="card mx-auto mt-6 max-w-xl border-2 border-[#c92127]/25 p-8 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#c92127]/10 text-[#c92127]">
          <Lock className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-black text-[#c92127]">
          بخش «{parentTab.name}» غیرفعال است
        </h2>
        <p className="mt-3 whitespace-pre-line text-sm font-bold leading-relaxed text-[#0f1821] dark:text-slate-200">
          {msg}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link to="/" className="btn-primary text-xs">
            بازگشت به صفحه اصلی
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8 py-2">
      {/* هدر خوش‌آمدگویی مطابق تصویر نمونه */}
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-black tracking-tight text-[#c92127] sm:text-3xl">
          {selectedFactory?.name ?? 'سامانه معدنکو'}
        </h1>
        <p className="text-sm font-bold text-[#0f1821] dark:text-slate-200 sm:text-base">
          {displayName}، خوش آمدید.
        </p>
        {parentTab.description && (
          <p className="mx-auto max-w-2xl text-xs text-slate-500 dark:text-slate-400">
            {parentTab.description}
          </p>
        )}
      </div>

      {/* کارت‌های خدمات (تب‌های بچه زیرمجموعه این تب مادر) */}
      {childTabs.length === 0 && !showLogsCard ? (
        <div className="card-glass mx-auto max-w-xl p-8 text-center">
          <Layers className="mx-auto mb-3 h-10 w-10 text-[#efa73f]" />
          <h3 className="text-base font-black text-[#0f1821] dark:text-white">
            هنوز تبی زیرمجموعه «{parentTab.name}» قرار نگرفته است
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {canManageTabs
              ? 'از بخش تنظیمات ← تب‌های کارخانه می‌توانید تب‌های فعلی را به این بخش منتقل کنید یا تب جدیدی بسازید.'
              : 'هنوز خدمتی در این بخش برای حساب کاربری شما فعال نشده است.'}
          </p>
          {canManageTabs && (
            <div className="mt-5 flex justify-center">
              <Link to="/settings" className="btn-primary text-xs">
                <Settings2 className="h-4 w-4" /> مدیریت و انتقال تب‌ها
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {showLogsCard && (
            <Link
              to="/logs"
              className="group flex flex-col overflow-hidden rounded-2xl border border-[#e4ddd2] bg-[#fdf6ec]/95 p-5 shadow-subtle transition-all duration-200 hover:-translate-y-1 hover:border-[#efa73f] hover:shadow-card dark:border-slate-800 dark:bg-slate-900/90"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b-2 border-[#0f1821]/15 dark:border-slate-700">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#c92127] text-white shadow-xs">
                    <ClipboardList className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-black text-[#0f1821] dark:text-white">
                      توقفات خط تولید
                    </h2>
                    <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      ثبت و پایش توقفات، راندمان و ساعات کارکرد خطوط
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[10px] font-bold text-[#0f1821] ring-1 ring-[#e4ddd2] transition group-hover:bg-[#efa73f] dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
                  ورود <ArrowLeft className="h-3 w-3" />
                </span>
              </div>
              <div className="mt-4 flex flex-1 items-center justify-between rounded-xl bg-[#fae8ce]/75 p-4 dark:bg-slate-800/60">
                <span className="text-xs font-extrabold text-[#935a1a] dark:text-[#efa73f]">
                  مدیریت لاگ توقفات و گزارش‌گیری خطوط تولید
                </span>
                <span className="rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#0f1821] dark:bg-slate-900 dark:text-slate-200">
                  بخش فرآوری
                </span>
              </div>
            </Link>
          )}
          {childTabs.map((tab) => {
            const Icon = tabIcon(tab.icon)
            const st = stats[tab.id]
            return (
              <Link
                key={tab.id}
                to={`/factory-tabs/${tab.id}`}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#e4ddd2] bg-[#fdf6ec]/95 p-5 shadow-subtle transition-all duration-200 hover:-translate-y-1 hover:border-[#efa73f] hover:shadow-card dark:border-slate-800 dark:bg-slate-900/90"
              >
                {/* سرستون کارت: آیکون قرمز + عنوان + شرح کوتاه */}
                <div className="flex items-center justify-between gap-3 pb-3 border-b-2 border-[#0f1821]/15 dark:border-slate-700">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#c92127] text-white shadow-xs">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-black text-[#0f1821] dark:text-white">
                        {tab.name}
                      </h2>
                      {tab.description && (
                        <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {tab.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[10px] font-bold text-[#0f1821] ring-1 ring-[#e4ddd2] transition group-hover:bg-[#efa73f] dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
                    ورود <ArrowLeft className="h-3 w-3" />
                  </span>
                </div>

                {/* باکس پیش‌نمایش خدمت مطابق تصویر ۲ */}
                <div className="mt-4 flex flex-1 flex-col justify-between rounded-xl bg-[#fae8ce]/75 p-4 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#935a1a] dark:text-[#efa73f]">
                        پیش‌نمایش وضعیت خدمت
                      </div>
                      <div className="mt-1 text-2xl font-black text-[#c92127] dark:text-rose-400">
                        {loadingStats ? '...' : formatNumber(st?.count ?? 0)}
                        <span className="mr-1.5 text-xs font-bold text-[#0f1821]/70 dark:text-slate-300">
                          رکورد ثبت‌شده
                        </span>
                      </div>
                    </div>
                    <span className="rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-[#0f1821] dark:bg-slate-900 dark:text-slate-200">
                      {tab.record_type === 'daily' ? 'ثبت روزانه' : 'بازه تاریخی'}
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ddd2]/70 pt-3 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[#c92127]" />
                      {st?.lastDate ? `آخرین ثبت: ${formatDate(st.lastDate)}` : 'هنوز رکوردی ثبت نشده'}
                    </span>
                    <span>
                      {tab.inputs?.length ?? 0} ورودی · {tab.outputs?.length ?? 0} خروجی
                    </span>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}

      {canManageTabs && childTabs.length > 0 && (
        <div className="flex justify-center pt-2">
          <Link to="/settings" className="btn-ghost text-xs">
            <Plus className="h-3.5 w-3.5" /> مدیریت تب‌ها و دسته‌بندی‌ها
          </Link>
        </div>
      )}
    </div>
  )
}
