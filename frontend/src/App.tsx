import { Component, lazy, Suspense, useState, type ErrorInfo, type ReactNode } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { AuthProvider, useAuth } from './store/AuthContext'
import { FactoryProvider } from './store/FactoryContext'
import { ToastProvider } from './components/ui/Toast'
import { ThemeProvider } from './components/ui/Theme'
import { PageLoader } from './components/ui/States'
import { GlobalMiningRequestLoader } from './components/ui/MiningLoader'
import Sidebar from './components/layout/Sidebar'
import Topbar from './components/layout/Topbar'
import MobileBottomNav from './components/layout/MobileBottomNav'
import Login from './components/layout/Login'
import { COPYRIGHT_TEXT } from './constants'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Lines = lazy(() => import('./pages/Lines'))
const Logs = lazy(() => import('./pages/Logs'))
const ParentTabHub = lazy(() => import('./pages/ParentTabHub'))
const FactoryTabs = lazy(() => import('./pages/FactoryTabs'))
const Reports = lazy(() => import('./pages/Reports'))
const Settings = lazy(() => import('./pages/Settings'))
const UsersPage = lazy(() => import('./pages/UsersPage'))
const ActivityLog = lazy(() => import('./pages/ActivityLog'))

function Page({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  )
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-grid p-4">
          <div className="card-glass max-w-md p-8 text-center dark:border-slate-700 dark:bg-slate-900/80">
            <h1 className="mb-3 text-xl font-bold text-rose-600">خطا در بارگذاری صفحه</h1>
            <p className="mb-3 text-sm text-ink-600 dark:text-slate-300">مشکلی غیرمنتظره رخ داده است.</p>
            <p className="mb-6 rounded-xl bg-rose-50 px-3 py-2 font-mono text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300" dir="ltr">
              {this.state.error.message}
            </p>
            <div className="flex items-center justify-center gap-2">
              <button className="btn-primary" onClick={() => this.setState({ error: null })}>تلاش مجدد</button>
              <button className="btn-ghost" onClick={() => { this.setState({ error: null }); window.location.assign('#/') }}>بازگشت به داشبورد</button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function AppInner() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  if (loading) return <PageLoader />
  if (!user) return <Login />

  return (
    <FactoryProvider>
      <div className="flex h-screen flex-col overflow-hidden bg-topo">
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <Topbar onMenuClick={() => setSidebarOpen(true)} />
        <main className="flex flex-1 flex-col overflow-y-auto pb-16 lg:pb-0">
          <div className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
            <AnimatePresence>
              <Suspense fallback={<PageLoader />}>
                <Routes location={location} key={location.pathname}>
                  <Route path="/" element={<Page><Dashboard /></Page>} />
                  <Route path="/lines" element={<Page><Lines /></Page>} />
                  <Route path="/logs" element={<Page><Logs /></Page>} />
                  <Route path="/parent-tabs/:parentId" element={<Page><ParentTabHub /></Page>} />
                  <Route path="/factory-tabs/:tabId" element={<Page><FactoryTabs /></Page>} />
                  <Route path="/reports" element={<Page><Reports /></Page>} />
                  <Route path="/settings" element={<Page><Settings /></Page>} />
                  <Route path="/users" element={<Page><UsersPage /></Page>} />
                  <Route path="/activity" element={<Page><ActivityLog /></Page>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </AnimatePresence>
          </div>
          <footer className="border-t border-[#e4ddd2]/80 bg-white/50 px-4 py-3 text-center text-[11px] font-medium text-ink-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
            {COPYRIGHT_TEXT}
          </footer>
        </main>
        <MobileBottomNav onMenuClick={() => setSidebarOpen(true)} />
      </div>
    </FactoryProvider>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <AppInner />
            <GlobalMiningRequestLoader />
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
