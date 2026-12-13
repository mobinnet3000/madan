import { useMemo } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ClipboardList, Settings2 } from 'lucide-react'
import { useFactory } from '../store/FactoryContext'
import { useAuth } from '../store/AuthContext'
import { hasPerm } from '../constants'
import { PageLoader } from '../components/ui/States'

/**
 * مسیر سازگار با نسخه‌های قبلی (`/logs`):
 * به صورت خودکار کاربر را به اولین تب «توقفاتی» فعال کارخانه فعلی هدایت می‌کند.
 */
export default function Logs() {
  const { selectedFactory, loading } = useFactory()
  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const canManageTabs = Boolean(isAdmin || hasPerm(user?.permissions, 'factory-tabs.manage'))

  const firstDowntimeTab = useMemo(
    () => (selectedFactory?.report_tabs ?? []).find((t) => t.is_active && t.tab_type === 'downtime') ?? null,
    [selectedFactory?.report_tabs],
  )

  if (loading && !selectedFactory) {
    return <PageLoader />
  }

  if (firstDowntimeTab) {
    return <Navigate to={`/factory-tabs/${firstDowntimeTab.id}`} replace />
  }

  return (
    <div className="card-glass mx-auto mt-8 max-w-xl p-8 text-center">
      <ClipboardList className="mx-auto mb-3 h-10 w-10 text-rose-500" />
      <h2 className="text-lg font-black text-[#0f1821] dark:text-white">
        هنوز تب توقفاتی برای این کارخانه ساخته نشده است
      </h2>
      <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        بخش توقفات خط تولید اکنون به صورت ماژول «تب توقفاتی» پیاده‌سازی شده است و می‌توانید یک یا چند تب توقفاتی مستقل در بخش مدیریت تب‌ها ایجاد کنید.
      </p>
      <div className="mt-5 flex justify-center gap-2">
        <Link to="/" className="btn-ghost text-xs">
          بازگشت به داشبورد
        </Link>
        {canManageTabs && (
          <Link to="/settings" className="btn-primary text-xs">
            <Settings2 className="h-4 w-4" /> ساخت تب توقفاتی در تنظیمات
          </Link>
        )}
      </div>
    </div>
  )
}
