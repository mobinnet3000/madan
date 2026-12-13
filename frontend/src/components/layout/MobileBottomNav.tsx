import { useMemo } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useFactory } from '../../store/FactoryContext'
import { getVisibleNavigation } from './navConfig'
import { tabIcon } from '../../utils/tabIcons'
import { classNames } from '../../utils'

export default function MobileBottomNav() {
  const { user } = useAuth()
  const { selectedFactory } = useFactory()
  const location = useLocation()

  const { visibleParentTabs, visibleChildTabs } = useMemo(
    () => getVisibleNavigation(user, selectedFactory),
    [user, selectedFactory],
  )

  const activeParentId = useMemo(() => {
    const pm = location.pathname.match(/^\/parent-tabs\/(\d+)/)
    if (pm) return Number(pm[1])
    const cm = location.pathname.match(/^\/factory-tabs\/(\d+)/)
    if (cm) {
      const child = visibleChildTabs.find((t) => t.id === Number(cm[1]))
      if (child?.parent) return child.parent
    }
    if (location.pathname.startsWith('/logs')) {
      const p = visibleParentTabs.find((pt) => pt.key === 'processing' || pt.name === 'فرآوری')
      if (p) return p.id
    }
    return null
  }, [location.pathname, visibleChildTabs, visibleParentTabs])

  if (visibleParentTabs.length === 0) return null

  return (
    <nav
      aria-label="بخش‌های اصلی"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e4ddd2] bg-[#f7f3ee]/95 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/95 lg:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex h-[60px] max-w-lg items-center justify-around px-1.5">
        {visibleParentTabs.map((pt) => {
          const Icon = tabIcon(pt.icon)
          const isActive = activeParentId === pt.id
          return (
            <NavLink
              key={pt.id}
              to={`/parent-tabs/${pt.id}`}
              className={classNames(
                'flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-extrabold transition min-w-0',
                isActive
                  ? 'text-[#935a1a] dark:text-[#efa73f]'
                  : 'text-slate-600 hover:text-[#0f1821] dark:text-slate-400 dark:hover:text-slate-200',
                !pt.is_active && 'opacity-60',
              )}
            >
              <span
                className={classNames(
                  'relative flex h-7 w-12 items-center justify-center rounded-full transition-colors',
                  isActive ? 'bg-[#efa73f]/25 text-[#935a1a] dark:bg-[#efa73f]/20 dark:text-[#efa73f]' : '',
                )}
              >
                <Icon className="h-[19px] w-[19px]" />
                {!pt.is_active && <Lock className="absolute top-0.5 left-2 h-2.5 w-2.5 text-[#c92127]" />}
              </span>
              <span className="max-w-full truncate px-0.5">{pt.name}</span>
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
