import { useMemo } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Home, Menu, Lock } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useFactory } from '../../store/FactoryContext'
import { getVisibleNavigation } from './navConfig'
import { tabIcon } from '../../utils/tabIcons'
import { classNames } from '../../utils'

export default function MobileBottomNav({ onMenuClick }: { onMenuClick: () => void }) {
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

  const quickParents = visibleParentTabs.slice(0, 3)

  return (
    <nav
      aria-label="ناوبری موبایل"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e4ddd2] bg-[#f7f3ee]/95 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/95 lg:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex h-14 max-w-lg items-stretch justify-around px-1">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            classNames(
              'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition',
              isActive
                ? 'text-[#c77817] dark:text-[#efa73f]'
                : 'text-slate-500 hover:text-[#0f1821] dark:text-slate-400 dark:hover:text-slate-200',
            )
          }
        >
          <Home className="h-5 w-5" />
          <span className="truncate">داشبورد</span>
        </NavLink>

        {quickParents.map((pt) => {
          const Icon = tabIcon(pt.icon)
          const isActive = activeParentId === pt.id
          return (
            <NavLink
              key={pt.id}
              to={`/parent-tabs/${pt.id}`}
              className={classNames(
                'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition min-w-0',
                isActive
                  ? 'text-[#c77817] dark:text-[#efa73f]'
                  : 'text-slate-500 hover:text-[#0f1821] dark:text-slate-400 dark:hover:text-slate-200',
                !pt.is_active && 'opacity-65',
              )}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {!pt.is_active && <Lock className="absolute -top-1 -left-1.5 h-3 w-3 text-[#c92127]" />}
              </div>
              <span className="max-w-full truncate">{pt.name}</span>
            </NavLink>
          )
        })}

        <button
          type="button"
          onClick={onMenuClick}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold text-slate-500 transition hover:text-[#0f1821] dark:text-slate-400 dark:hover:text-slate-200"
        >
          <Menu className="h-5 w-5" />
          <span>منو</span>
        </button>
      </div>
    </nav>
  )
}
