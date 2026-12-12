import {
  LayoutDashboard,
  Workflow,
  ClipboardList,
  FileBarChart,
  History,
  Users,
  Settings,
} from 'lucide-react'
import { hasPerm, hasTabPerm } from '../../constants'
import type { Factory, FactoryTabBrief, ParentTabBrief, UserProfile } from '../../types'

export interface CoreNavItem {
  to: string
  label: string
  shortLabel: string
  icon: any
  end: boolean
  perm?: string
}

export const CORE_NAV_ITEMS: CoreNavItem[] = [
  { to: '/', label: 'داشبورد', shortLabel: 'داشبورد', icon: LayoutDashboard, end: true, perm: 'dashboard.view' },
  { to: '/lines', label: 'مدل‌سازی خطوط و تجهیزات', shortLabel: 'خطوط و تجهیزات', icon: Workflow, end: false, perm: 'lines.view' },
  { to: '/logs', label: 'توقفات خط تولید', shortLabel: 'توقفات', icon: ClipboardList, end: false, perm: 'logs.view' },
  { to: '/reports', label: 'گزارش‌ها و خروجی', shortLabel: 'گزارش‌ها', icon: FileBarChart, end: false, perm: 'reports.view' },
  { to: '/settings', label: 'تنظیمات کارخانه و خط', shortLabel: 'تنظیمات', icon: Settings, end: false, perm: 'settings.view' },
  { to: '/users', label: 'مدیریت کاربران و دسترسی‌ها', shortLabel: 'کاربران', icon: Users, end: false, perm: 'users.view' },
  { to: '/activity', label: 'لاگ فعالیت‌ها', shortLabel: 'لاگ فعالیت', icon: History, end: false, perm: 'activity.view' },
]

export function getVisibleNavigation(
  user: UserProfile | null | undefined,
  factory: Factory | null | undefined,
) {
  const perms = user?.permissions
  const isAdmin = Boolean(user?.is_superuser || user?.role === 'admin')
  const canManageTabs = isAdmin || hasPerm(perms, 'factory-tabs.manage')

  const coreItems = CORE_NAV_ITEMS.filter((it) => !it.perm || hasPerm(perms, it.perm))

  const allActiveChildTabs: FactoryTabBrief[] = (factory?.report_tabs ?? []).filter(
    (t) =>
      t.is_active &&
      (isAdmin ||
        hasTabPerm(perms, t.id, 'view') ||
        hasTabPerm(perms, t.id, 'manage') ||
        hasTabPerm(perms, t.id, 'widgets') ||
        hasTabPerm(perms, t.id, 'reports')),
  )

  const canFactoryTabs = isAdmin || hasPerm(perms, 'factory-tabs.view') || allActiveChildTabs.length > 0
  const visibleChildTabs = canFactoryTabs ? allActiveChildTabs : []

  const allParentTabs: ParentTabBrief[] = factory?.parent_tabs ?? []
  const activeParentTabs: ParentTabBrief[] = allParentTabs.filter((pt) => pt.is_active)

  const childrenByParent = new Map<number, FactoryTabBrief[]>()
  const uncategorizedTabs: FactoryTabBrief[] = []
  const activeParentIds = new Set(activeParentTabs.map((p) => p.id))

  for (const child of visibleChildTabs) {
    if (child.parent && activeParentIds.has(child.parent)) {
      const list = childrenByParent.get(child.parent) ?? []
      list.push(child)
      childrenByParent.set(child.parent, list)
    } else if (!child.parent) {
      uncategorizedTabs.push(child)
    }
  }

  // Show all inactive parent tabs (so clicking them shows the locked/purchase message)
  // and show active parent tabs if user can manage OR has >= 1 accessible child (or processing with logs)
  const canLogs = hasPerm(perms, 'logs.view')
  const visibleParentTabs = allParentTabs.filter(
    (pt) =>
      !pt.is_active ||
      canManageTabs ||
      (childrenByParent.get(pt.id)?.length ?? 0) > 0 ||
      (canLogs && (pt.key === 'processing' || pt.name === 'فرآوری')),
  )

  return {
    coreItems,
    allParentTabs,
    visibleParentTabs,
    visibleChildTabs,
    childrenByParent,
    uncategorizedTabs,
    canManageTabs,
    isAdmin,
  }
}
