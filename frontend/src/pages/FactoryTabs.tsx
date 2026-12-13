import { Suspense, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Layers, Lock, Settings2 } from 'lucide-react'
import { useFactory } from '../store/FactoryContext'
import { useAuth } from '../store/AuthContext'
import { hasPerm, hasTabPerm } from '../constants'
import { PageLoader } from '../components/ui/States'
import { getTabModule } from '../tabModules/registry'
import type { FactoryTabBrief } from '../types'

/**
 * پوسته سبک و ماژول‌محور تب‌های بچه کارخانه (Modular Tab Dispatcher).
 *
 * این فایل هیچ منطق سنگینی از انواع مختلف تب‌ها داخل خود ندارد؛ تنها تب فعال را
 * شناسایی کرده، دسترسی پایه را بررسی می‌کند و ماژول متناظر با `tab_type` را
 * به صورت Lazy از رجیستری `src/tabModules/registry.ts` رندر می‌کند.
 */
export default function FactoryTabs() {
  const { tabId: routeTabId } = useParams<{ tabId: string }>()
  const { selectedFactory } = useFactory()
  const { user } = useAuth()

  const tabs = useMemo(
    () => (selectedFactory?.report_tabs ?? []).filter((t) => t.is_active),
    [selectedFactory],
  )
  const selectedTab: FactoryTabBrief | null = useMemo(
    () => tabs.find((t) => String(t.id) === routeTabId) ?? null,
    [tabs, routeTabId],
  )

  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const perms = user?.permissions
  const canManageTabs = Boolean(isAdmin || hasPerm(perms, 'factory-tabs.manage'))

  const canViewTab = useMemo(() => {
    if (!selectedTab) return false
    if (isAdmin) return true
    if (
      hasTabPerm(perms, selectedTab.id, 'view') ||
      hasTabPerm(perms, selectedTab.id, 'manage') ||
      hasTabPerm(perms, selectedTab.id, 'widgets') ||
      hasTabPerm(perms, selectedTab.id, 'reports')
    ) {
      return true
    }
    if (selectedTab.tab_type === 'downtime' && (hasPerm(perms, 'logs.view') || hasPerm(perms, 'logs.reports'))) {
      return true
    }
    return false
  }, [isAdmin, perms, selectedTab])

  if (!selectedTab) {
    return (
      <div className="card-glass mx-auto mt-6 max-w-xl p-8 text-center">
        <Layers className="mx-auto mb-3 h-10 w-10 text-[#efa73f]" />
        <h2 className="text-lg font-black text-[#0f1821] dark:text-white">تب مورد نظر یافت نشد</h2>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          ممکن است این تب غیرفعال یا حذف شده باشد یا متعلق به کارخانه دیگری باشد.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Link to="/" className="btn-primary text-xs">
            بازگشت به داشبورد
          </Link>
          {canManageTabs && (
            <Link to="/settings" className="btn-ghost text-xs">
              <Settings2 className="h-4 w-4" /> مدیریت تب‌ها
            </Link>
          )}
        </div>
      </div>
    )
  }

  if (!canViewTab) {
    return (
      <div className="card mx-auto mt-6 max-w-xl border border-rose-200 p-8 text-center dark:border-rose-900/50">
        <Lock className="mx-auto mb-3 h-10 w-10 text-rose-500" />
        <h2 className="text-lg font-black text-rose-600">دسترسی به تب «{selectedTab.name}» مجاز نیست</h2>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          برای مشاهده یا ثبت اطلاعات در این تب، با مدیر سیستم هماهنگ کنید.
        </p>
        <div className="mt-5 flex justify-center">
          <Link to="/" className="btn-primary text-xs">
            بازگشت به داشبورد
          </Link>
        </div>
      </div>
    )
  }

  const tabModule = getTabModule(selectedTab.tab_type)
  const ModuleComponent = tabModule.Component

  return (
    <Suspense fallback={<PageLoader />}>
      <ModuleComponent key={selectedTab.id} tab={selectedTab} />
    </Suspense>
  )
}
