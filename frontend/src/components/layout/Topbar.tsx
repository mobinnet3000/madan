import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ChevronDown,
  RefreshCw,
  LogOut,
  User as UserIcon,
  Menu,
  Home,
  FolderOpen,
  LayoutGrid,
  ShieldCheck,
  SlidersHorizontal,
  ClipboardList,
  Lock,
} from 'lucide-react'
import { useFactory } from '../../store/FactoryContext'
import { useAuth } from '../../store/AuthContext'
import { classNames } from '../../utils'
import { ROLE_BADGE, ROLE_LABELS, hasPerm } from '../../constants'
import { ThemeToggle } from '../ui/Theme'
import { getVisibleNavigation } from './navConfig'
import { tabIcon } from '../../utils/tabIcons'
import MadanTrapezoidLogo from './MadanTrapezoidLogo'

export default function Topbar({ onMenuClick }: { onMenuClick: () => void }) {
  const { factories, selectedFactory, setSelectedFactoryId, reload, loading } = useFactory()
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [parentSwitchOpen, setParentSwitchOpen] = useState(false)
  const [manageMenuOpen, setManageMenuOpen] = useState(false)

  const manageRef = useRef<HTMLDivElement | null>(null)
  const userMenuRef = useRef<HTMLDivElement | null>(null)
  const parentSwitchRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (manageMenuOpen && manageRef.current && !manageRef.current.contains(target)) {
        setManageMenuOpen(false)
      }
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false)
      }
      if (parentSwitchOpen && parentSwitchRef.current && !parentSwitchRef.current.contains(target)) {
        setParentSwitchOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setManageMenuOpen(false)
        setUserMenuOpen(false)
        setParentSwitchOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [manageMenuOpen, userMenuOpen, parentSwitchOpen])

  const {
    coreItems,
    visibleParentTabs,
    visibleChildTabs,
    childrenByParent,
    uncategorizedTabs,
    isAdmin,
  } = useMemo(() => getVisibleNavigation(user, selectedFactory), [user, selectedFactory])

  // Determine if we are currently inside a Parent Tab or a Child Tab belonging to a Parent Tab
  const activeParent = useMemo(() => {
    const parentMatch = location.pathname.match(/^\/parent-tabs\/(\d+)/)
    if (parentMatch) {
      const pid = Number(parentMatch[1])
      const found = visibleParentTabs.find((p) => p.id === pid)
      return found && found.is_active ? found : null
    }
    const childMatch = location.pathname.match(/^\/factory-tabs\/(\d+)/)
    if (childMatch) {
      const tid = Number(childMatch[1])
      const child = visibleChildTabs.find((t) => t.id === tid)
      if (child?.parent) {
        const found = visibleParentTabs.find((p) => p.id === child.parent)
        return found && found.is_active ? found : null
      }
    }
    if (location.pathname.startsWith('/logs')) {
      const found = visibleParentTabs.find((p) => p.key === 'processing' || p.name === 'فرآوری')
      return found && found.is_active ? found : null
    }
    return null
  }, [location.pathname, visibleParentTabs, visibleChildTabs])

  const activeChildId = useMemo(() => {
    const m = location.pathname.match(/^\/factory-tabs\/(\d+)/)
    return m ? Number(m[1]) : null
  }, [location.pathname])

  const activeParentChildren = useMemo(() => {
    if (!activeParent) return []
    return childrenByParent.get(activeParent.id) ?? []
  }, [activeParent, childrenByParent])

  // Split parent tabs evenly around the center logo in Mode 1 (Image 1)
  const splitIdx = Math.ceil(visibleParentTabs.length / 2)
  const rightParents = visibleParentTabs.slice(0, splitIdx)
  const leftParents = visibleParentTabs.slice(splitIdx)

  const canLogs = hasPerm(user?.permissions, 'logs.view')
  const canManageDashboard = isAdmin || hasPerm(user?.permissions, 'settings.manage')
  const canSeeManagementMenu = isAdmin || hasPerm(user?.permissions, 'management.menu')
  const managementItems = coreItems.filter((it) => it.to !== '/' && it.to !== '/logs')
  const hasManagementMenu = canSeeManagementMenu && (canManageDashboard || managementItems.length > 0 || uncategorizedTabs.length > 0)

  return (
    <header className="sticky top-0 z-30 shadow-sm">
      {/* 1. نوار ابزار بالایی (انتخاب کارخانه، دسترسی‌های سیستم، تغییر تم، رفرش، پروفایل کاربر) */}
      <div className="relative z-30 border-b border-[#e4ddd2] bg-[#f7f3ee]/95 px-3 py-1.5 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/95 sm:px-6 transition-colors duration-200">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
          {/* راست: دکمه منو موبایل + کارخانه */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={onMenuClick}
              className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-200/60 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="منو"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              {user?.role === 'admin' && factories.length > 0 ? (
                <div className="relative">
                  <select
                    value={selectedFactory?.id ?? ''}
                    onChange={(e) => setSelectedFactoryId(Number(e.target.value))}
                    className="appearance-none rounded-lg border border-[#e4ddd2] bg-white px-2.5 py-1 pl-7 text-xs font-extrabold text-[#0f1821] outline-none transition hover:border-[#efa73f] focus:border-[#efa73f] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer"
                  >
                    {factories.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                </div>
              ) : (
                <span className="truncate text-xs font-black text-[#0f1821] dark:text-slate-100">
                  {selectedFactory?.name ?? 'در حال بارگذاری...'}
                </span>
              )}

              {user?.role !== 'admin' && selectedFactory && (
                <span className="badge hidden bg-[#ede7de] text-[#0f1821] sm:inline-flex dark:bg-slate-800 dark:text-slate-300 !text-[10px] !py-0.5">
                  دسترسی محدود
                </span>
              )}
            </div>
          </div>

          {/* چپ: منوی مدیریت + تغییر تم (روز/شب) + رفرش + منوی کاربر */}
          <div className="flex items-center gap-1.5 shrink-0">
            {hasManagementMenu && (
              <div ref={manageRef} className="relative hidden lg:block">
                <button
                  onClick={() => setManageMenuOpen((v) => !v)}
                  className={classNames(
                    'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold transition cursor-pointer',
                    manageMenuOpen
                      ? 'border-[#efa73f] bg-[#faf0df] text-[#935a1a] dark:bg-slate-800 dark:text-[#efa73f]'
                      : 'border-[#e4ddd2] bg-white text-[#0f1821] hover:border-[#efa73f] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
                  )}
                  title="منوی مدیریت و ابزارهای سامانه"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#c77817] dark:text-[#efa73f]" />
                  <span>مدیریت</span>
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                </button>
                <AnimatePresence>
                  {manageMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.98 }}
                        transition={{ duration: 0.12 }}
                        className="absolute left-0 z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white p-1.5 shadow-modal backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="px-2.5 py-1.5 text-[10px] font-extrabold text-slate-400">
                          مدیریت و پیکربندی سامانه
                        </div>
                        {canManageDashboard && (
                          <Link
                            to="/?manage=1"
                            onClick={() => setManageMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold text-[#935a1a] bg-[#faf0df]/60 hover:bg-[#faf0df] dark:bg-amber-950/30 dark:text-[#efa73f] dark:hover:bg-amber-950/50 mb-1"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                            <span>مدیریت و چینش داشبورد</span>
                          </Link>
                        )}
                        {managementItems.map((item) => {
                          const Icon = item.icon
                          return (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              onClick={() => setManageMenuOpen(false)}
                              className={({ isActive }) =>
                                classNames(
                                  'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition',
                                  isActive
                                    ? 'bg-[#faf0df] text-[#935a1a] dark:bg-slate-800 dark:text-[#efa73f]'
                                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
                                )
                              }
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{item.label}</span>
                            </NavLink>
                          )
                        })}
                        {uncategorizedTabs.length > 0 && (
                          <>
                            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                            <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold text-slate-400">
                              <FolderOpen className="h-3 w-3" /> تب‌های دسته‌بندی‌نشده
                            </div>
                            {uncategorizedTabs.map((t) => {
                              const TIcon = tabIcon(t.icon)
                              return (
                                <Link
                                  key={t.id}
                                  to={`/factory-tabs/${t.id}`}
                                  onClick={() => setManageMenuOpen(false)}
                                  className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                                >
                                  <TIcon className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{t.name}</span>
                                </Link>
                              )
                            })}
                          </>
                        )}
                      </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            <ThemeToggle />
            <button
              onClick={reload}
              className="btn-ghost h-8 w-8 !px-0 rounded-lg"
              title="بارگذاری مجدد اطلاعات"
            >
              <RefreshCw className={classNames('h-3.5 w-3.5', loading && 'animate-spin')} />
            </button>

            <div ref={userMenuRef} className="relative">
              <button
                onClick={() => setUserMenuOpen((o) => !o)}
                className="flex items-center gap-1.5 rounded-lg border border-[#e4ddd2] bg-white px-2.5 py-1 transition hover:border-[#efa73f] dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#faf0df] text-[#c77817] dark:bg-slate-800 dark:text-[#efa73f]">
                  <UserIcon className="h-3.5 w-3.5" />
                </span>
                <span className="hidden text-xs font-bold text-[#0f1821] dark:text-slate-200 sm:inline">
                  {user?.first_name || user?.username}
                </span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>
              <AnimatePresence>
                {userMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.12 }}
                      className="absolute left-0 z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white p-2 shadow-modal backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="rounded-xl bg-[#f7f3ee] p-3 dark:bg-slate-800">
                        <div className="text-sm font-bold text-[#0f1821] dark:text-slate-100">
                          {user?.first_name} {user?.last_name}
                        </div>
                        <div className="text-[11px] text-slate-500">@{user?.username}</div>
                        <span className={classNames('badge mt-1.5', ROLE_BADGE[user!.role])}>
                          {ROLE_LABELS[user!.role]}
                        </span>
                        {user?.factory_name && (
                          <div className="mt-1 text-[11px] text-slate-500">کارخانه: {user.factory_name}</div>
                        )}
                      </div>
                      <button
                        onClick={() => {
                          setUserMenuOpen(false)
                          logout()
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-accent-500 transition hover:bg-accent-50 dark:hover:bg-accent-950/30 cursor-pointer"
                      >
                        <LogOut className="h-4 w-4" /> خروج از حساب
                      </button>
                    </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      {/* نوار تب‌های فرعی برای موبایل */}
      {activeParent && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#0f1821]/10 px-3 py-2 lg:hidden"
          style={{
            background: 'linear-gradient(90deg, #f59e0b 0%, #efa73f 50%, #f59e0b 100%)',
          }}
        >
          <NavLink
            to={`/parent-tabs/${activeParent.id}`}
            end
            className={({ isActive }) =>
              classNames(
                'flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-black transition whitespace-nowrap',
                isActive
                  ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                  : 'text-[#0f1821] bg-black/5 hover:bg-black/10',
              )
            }
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>{activeParent.name}</span>
          </NavLink>
          {activeParentChildren.map((child) => {
            const CIcon = tabIcon(child.icon)
            return (
              <NavLink
                key={child.id}
                to={`/factory-tabs/${child.id}`}
                className={({ isActive }) =>
                  classNames(
                    'flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition whitespace-nowrap',
                    isActive
                      ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                      : 'text-[#0f1821] bg-black/5 hover:bg-black/10',
                  )
                }
              >
                <CIcon className="h-3.5 w-3.5 shrink-0" />
                <span>{child.name}</span>
              </NavLink>
            )
          })}
          {(activeParent.key === 'processing' || activeParent.name === 'فرآوری') && canLogs && (
            <NavLink
              to="/logs"
              className={({ isActive }) =>
                classNames(
                  'flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition whitespace-nowrap',
                  isActive
                    ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                    : 'text-[#0f1821] bg-black/5 hover:bg-black/10',
                )
              }
            >
              <ClipboardList className="h-3.5 w-3.5 shrink-0" />
              <span>توقفات خط تولید</span>
            </NavLink>
          )}
        </div>
      )}

      {/* 2. نوار منوی کهربایی اصلی الهام‌گرفته از تصاویر با سایه زیر کل نوار و ذوزنقه */}
      <div
        className="relative z-20 hidden lg:block"
        style={{
          background: 'linear-gradient(90deg, #f59e0b 0%, #efa73f 50%, #f59e0b 100%)',
          filter: 'drop-shadow(0 6px 12px rgba(15, 24, 33, 0.22))',
        }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
          {!activeParent ? (
            /* ── حالت اول (تصویر ۱): لوگوی معدنکو در مرکز و تب‌های مادر در طرفین ── */
            <div className="flex h-full w-full items-center justify-between gap-4">
              {/* سمت راست لوگو */}
              <div className="flex flex-1 items-center justify-evenly">
                {rightParents.map((pt, idx) => (
                  <Fragment key={pt.id}>
                    {idx > 0 && <span className="h-5 w-px bg-[#0f1821]/25" />}
                    <Link
                      to={`/parent-tabs/${pt.id}`}
                      className={classNames(
                        'group flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[15px] font-black tracking-tight text-[#0f1821] transition hover:bg-black/10',
                        !pt.is_active && 'opacity-75',
                      )}
                      title={!pt.is_active ? 'این بخش غیرفعال است' : undefined}
                    >
                      {!pt.is_active && <Lock className="h-3.5 w-3.5 text-[#c92127]" />}
                      <span>{pt.name}</span>
                    </Link>
                  </Fragment>
                ))}
              </div>

              {/* لوگوی مرکزی ذوزنقه‌ای */}
              <MadanTrapezoidLogo className="mx-2" />

              {/* سمت چپ لوگو */}
              <div className="flex flex-1 items-center justify-evenly">
                {leftParents.map((pt, idx) => (
                  <Fragment key={pt.id}>
                    {idx > 0 && <span className="h-5 w-px bg-[#0f1821]/25" />}
                    <Link
                      to={`/parent-tabs/${pt.id}`}
                      className={classNames(
                        'group flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[15px] font-black tracking-tight text-[#0f1821] transition hover:bg-black/10',
                        !pt.is_active && 'opacity-75',
                      )}
                      title={!pt.is_active ? 'این بخش غیرفعال است' : undefined}
                    >
                      {!pt.is_active && <Lock className="h-3.5 w-3.5 text-[#c92127]" />}
                      <span>{pt.name}</span>
                    </Link>
                  </Fragment>
                ))}
              </div>
            </div>
          ) : (
            /* ── حالت دوم (تصویر ۲): لوگو در راست، تب‌های بچه در وسط، دکمه قرمز انتخاب تب مادر در چپ ── */
            <div className="flex h-full w-full items-center justify-between gap-4">
              <div className="flex h-full items-center gap-3 min-w-0 flex-1">
                <MadanTrapezoidLogo className="ml-2" />

                <div className="flex items-center gap-1 overflow-x-auto py-1">
                  <NavLink
                    to={`/parent-tabs/${activeParent.id}`}
                    end
                    className={({ isActive }) =>
                      classNames(
                        'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black transition whitespace-nowrap',
                        isActive
                          ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                          : 'text-[#0f1821] hover:bg-black/10',
                      )
                    }
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span>منوی خدمات</span>
                  </NavLink>

                  {activeParentChildren.map((child) => {
                    const CIcon = tabIcon(child.icon)
                    return (
                      <Fragment key={child.id}>
                        <span className="h-4 w-px shrink-0 bg-[#0f1821]/25" />
                        <NavLink
                          to={`/factory-tabs/${child.id}`}
                          className={({ isActive }) =>
                            classNames(
                              'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition whitespace-nowrap',
                              isActive
                                ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                                : 'text-[#0f1821] hover:bg-black/10',
                            )
                          }
                        >
                          <CIcon className="h-3.5 w-3.5 shrink-0" />
                          <span>{child.name}</span>
                        </NavLink>
                      </Fragment>
                    )
                  })}

                  {(activeParent.key === 'processing' || activeParent.name === 'فرآوری') && canLogs && (
                    <>
                      <span className="h-4 w-px shrink-0 bg-[#0f1821]/25" />
                      <NavLink
                        to="/logs"
                        className={({ isActive }) =>
                          classNames(
                            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition whitespace-nowrap',
                            isActive
                              ? 'bg-[#0f1821] text-[#efa73f] shadow-sm'
                              : 'text-[#0f1821] hover:bg-black/10',
                          )
                        }
                      >
                        <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                        <span>توقفات خط تولید</span>
                      </NavLink>
                    </>
                  )}
                </div>
              </div>

              {/* دکمه قرمز تغییر تب مادر در سمت چپ */}
              <div ref={parentSwitchRef} className="relative shrink-0">
                <button
                  onClick={() => setParentSwitchOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-full bg-[#c92127] px-4 py-1.5 text-xs font-black text-white shadow-md transition hover:bg-[#b01b20] cursor-pointer"
                >
                  <span>{activeParent.name}</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <AnimatePresence>
                  {parentSwitchOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.97 }}
                        className="absolute left-0 z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-[#e4ddd2] bg-white p-1.5 shadow-modal dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400">
                          تغییر تب مادر
                        </div>
                        {visibleParentTabs.map((pt) => {
                          const PIcon = tabIcon(pt.icon)
                          const isCur = pt.id === activeParent.id
                          return (
                            <button
                              key={pt.id}
                              onClick={() => {
                                setParentSwitchOpen(false)
                                navigate(`/parent-tabs/${pt.id}`)
                              }}
                              className={classNames(
                                'flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer',
                                isCur
                                  ? 'bg-[#c92127]/10 text-[#c92127] dark:bg-[#c92127]/20 dark:text-rose-300'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
                              )}
                            >
                              <span className="flex items-center gap-2">
                                {!pt.is_active ? <Lock className="h-3.5 w-3.5 text-[#c92127]" /> : <PIcon className="h-3.5 w-3.5" />}
                                {pt.name}
                              </span>
                              <span className="text-[10px] opacity-60">
                                {!pt.is_active ? 'غیرفعال' : (childrenByParent.get(pt.id) ?? []).length}
                              </span>
                            </button>
                          )
                        })}
                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                        <button
                          onClick={() => {
                            setParentSwitchOpen(false)
                            navigate('/')
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Home className="h-3.5 w-3.5" />
                          بازگشت به داشبورد اصلی
                        </button>
                      </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
