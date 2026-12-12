import { useMemo, useState } from 'react'
import { NavLink, Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, ChevronDown, FolderOpen, ClipboardList, Lock } from 'lucide-react'
import { classNames } from '../../utils'
import { useAuth } from '../../store/AuthContext'
import { useFactory } from '../../store/FactoryContext'
import {
  BRAND_NAME_EN,
  BRAND_NAME_FA,
  COMPANY_FULL_NAME,
  PLATFORM_TITLE,
  ROLE_BADGE,
  ROLE_LABELS,
  hasPerm,
} from '../../constants'
import { tabIcon } from '../../utils/tabIcons'
import { getVisibleNavigation } from './navConfig'

export default function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const { factories, selectedFactory, setSelectedFactoryId } = useFactory()
  const [expandedParents, setExpandedParents] = useState<Record<number, boolean>>({})

  const {
    coreItems,
    visibleParentTabs,
    childrenByParent,
    uncategorizedTabs,
  } = useMemo(() => getVisibleNavigation(user, selectedFactory), [user, selectedFactory])

  const toggleParent = (id: number) =>
    setExpandedParents((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className="absolute right-0 top-0 z-10 h-full w-[82vw] max-w-72"
          >
            <aside
              className="flex h-full w-full flex-col border-l border-[#080d12]/50 shadow-2xl"
              style={{ background: 'linear-gradient(180deg, #0f1821 0%, #080d12 100%)' }}
            >
              {/* هدر */}
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white px-1.5 shadow-brand-glow ring-1 ring-[#efa73f]/50">
                    <img
                      src="/madanco-logo.png"
                      alt="معدنکو | MADANCO"
                      className="h-8 w-full scale-125 object-contain"
                    />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-white tracking-tight">{BRAND_NAME_FA}</span>
                      <span dir="ltr" className="text-[9px] font-extrabold tracking-widest text-[#efa73f] uppercase">
                        {BRAND_NAME_EN}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[10px] font-medium text-slate-300">
                      {PLATFORM_TITLE}
                    </div>
                  </div>
                </div>
                <button
                  onClick={onClose}
                  className="rounded-lg p-1.5 text-slate-400 hover:text-white"
                  aria-label="بستن"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* انتخاب کارخانه در موبایل برای ادمین */}
              {user?.role === 'admin' && factories.length > 0 && (
                <div className="border-b border-white/10 px-4 py-2.5">
                  <label className="mb-1 block text-[10px] font-bold text-slate-400">کارخانه فعال</label>
                  <select
                    value={selectedFactory?.id ?? ''}
                    onChange={(e) => setSelectedFactoryId(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white outline-none"
                  >
                    {factories.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
                {/* تب‌های مادر و تب‌های بچه */}
                {visibleParentTabs.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="px-2 text-[10px] font-extrabold tracking-wider text-[#efa73f]/80 uppercase">
                      بخش‌های عملیاتی
                    </div>
                    {visibleParentTabs.map((pt) => {
                      const PIcon = tabIcon(pt.icon)
                      const children = childrenByParent.get(pt.id) ?? []
                      const isExpanded = expandedParents[pt.id] ?? true
                      return (
                        <div key={pt.id} className="rounded-xl bg-white/[0.03] p-1">
                          <div className="flex items-center justify-between gap-1">
                            <Link
                              to={`/parent-tabs/${pt.id}`}
                              onClick={onClose}
                              className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-black text-slate-100 hover:bg-white/5"
                            >
                              <PIcon className="h-4 w-4 text-[#efa73f]" />
                              <span className="flex-1">{pt.name}</span>
                              {!pt.is_active && <Lock className="h-3.5 w-3.5 text-rose-400" />}
                            </Link>
                            {pt.is_active && children.length > 0 && (
                              <button
                                onClick={() => toggleParent(pt.id)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
                              >
                                <ChevronDown
                                  className={classNames(
                                    'h-3.5 w-3.5 transition-transform',
                                    isExpanded ? 'rotate-180' : '',
                                  )}
                                />
                              </button>
                            )}
                          </div>
                          {pt.is_active && isExpanded && (children.length > 0 || ((pt.key === 'processing' || pt.name === 'فرآوری') && hasPerm(user?.permissions, 'logs.view'))) && (
                            <div className="mt-0.5 space-y-0.5 pr-4 pb-1">
                              {(pt.key === 'processing' || pt.name === 'فرآوری') && hasPerm(user?.permissions, 'logs.view') && (
                                <NavLink
                                  to="/logs"
                                  onClick={onClose}
                                  className={({ isActive }) =>
                                    classNames(
                                      'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition',
                                      isActive
                                        ? 'bg-[#efa73f]/20 text-[#efa73f]'
                                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                                    )
                                  }
                                >
                                  <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">توقفات خط تولید</span>
                                </NavLink>
                              )}
                              {children.map((child) => {
                                const CIcon = tabIcon(child.icon)
                                return (
                                  <NavLink
                                    key={child.id}
                                    to={`/factory-tabs/${child.id}`}
                                    onClick={onClose}
                                    className={({ isActive }) =>
                                      classNames(
                                        'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition',
                                        isActive
                                          ? 'bg-[#efa73f]/20 text-[#efa73f]'
                                          : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                                      )
                                    }
                                  >
                                    <CIcon className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">{child.name}</span>
                                  </NavLink>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* تب‌های دسته‌بندی‌نشده */}
                {uncategorizedTabs.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 px-2 text-[10px] font-extrabold text-slate-400">
                      <FolderOpen className="h-3 w-3" /> سایر تب‌ها
                    </div>
                    {uncategorizedTabs.map((t) => {
                      const TIcon = tabIcon(t.icon)
                      return (
                        <NavLink
                          key={t.id}
                          to={`/factory-tabs/${t.id}`}
                          onClick={onClose}
                          className={({ isActive }) =>
                            classNames(
                              'flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold transition',
                              isActive
                                ? 'bg-[#efa73f]/20 text-[#efa73f]'
                                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                            )
                          }
                        >
                          <TIcon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{t.name}</span>
                        </NavLink>
                      )
                    })}
                  </div>
                )}

                {/* منوی ثابت سامانه */}
                <div className="space-y-1">
                  <div className="px-2 text-[10px] font-extrabold tracking-wider text-slate-400 uppercase">
                    مدیریت سامانه
                  </div>
                  {coreItems.filter((item) => item.to !== '/logs').map((item) => {
                    const Icon = item.icon
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={onClose}
                        className={({ isActive }) =>
                          classNames(
                            'flex items-center gap-3 rounded-xl px-3 py-2 text-xs font-bold transition',
                            isActive
                              ? 'bg-[#efa73f]/20 text-[#efa73f]'
                              : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </NavLink>
                    )
                  })}
                </div>
              </nav>

              <div className="border-t border-white/5 bg-black/20 px-5 py-3.5">
                {user && (
                  <span className={classNames('badge !px-2.5 !py-0.5 !text-[11px] font-bold', ROLE_BADGE[user.role])}>
                    {ROLE_LABELS[user.role]}
                  </span>
                )}
                <div className="mt-2 text-[10px] font-semibold leading-relaxed text-slate-300">
                  {COMPANY_FULL_NAME}
                </div>
              </div>
            </aside>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
