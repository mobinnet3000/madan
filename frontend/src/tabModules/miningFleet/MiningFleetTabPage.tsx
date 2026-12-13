import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  ClipboardList,
  Coins,
  FileBarChart,
  GitCompareArrows,
  Layers,
  LayoutDashboard,
  RefreshCw,
  Timer,
  Truck,
} from 'lucide-react'
import { getFleetBootstrap } from '../../api/miningFleet'
import { ErrorBanner, Loading } from '../../components/ui/States'
import { tabColorBg, tabIcon } from '../../utils/tabIcons'
import type { TabModuleProps } from '../types'
import CoordinationSection from './components/CoordinationSection'
import DailyPerformanceSection from './components/DailyPerformanceSection'
import FleetCostSection from './components/FleetCostSection'
import FleetDashboardSection from './components/FleetDashboardSection'
import FleetDowntimeSection from './components/FleetDowntimeSection'
import FleetRegistrySection from './components/FleetRegistrySection'
import FleetReportSection from './components/FleetReportSection'
import HaulageCycleSection from './components/HaulageCycleSection'
import MaterialMovementSection from './components/MaterialMovementSection'
import { EMPTY_FLEET_FILTERS, type FleetBootstrap, type FleetFilterState } from './types'

type SectionKey =
  | 'dashboard'
  | 'fleet'
  | 'daily'
  | 'cycles'
  | 'coordination'
  | 'downtime'
  | 'material'
  | 'costs'
  | 'reports'

const SECTIONS: { key: SectionKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'داشبورد مدیریت', icon: LayoutDashboard },
  { key: 'fleet', label: 'ناوگان و تجهیزات', icon: Truck },
  { key: 'daily', label: 'عملکرد روزانه', icon: ClipboardList },
  { key: 'cycles', label: 'چرخه حمل (۶ مرحله)', icon: Timer },
  { key: 'coordination', label: 'هماهنگی بارگیری و حمل', icon: GitCompareArrows },
  { key: 'downtime', label: 'تحلیل توقفات', icon: Activity },
  { key: 'material', label: 'جابه‌جایی مواد', icon: Layers },
  { key: 'costs', label: 'هزینه‌های استخراج', icon: Coins },
  { key: 'reports', label: 'گزارش‌ساز و خروجی', icon: FileBarChart },
]

export default function MiningFleetTabPage({ tab }: TabModuleProps) {
  const [section, setSection] = useState<SectionKey>('dashboard')
  const [bootstrap, setBootstrap] = useState<FleetBootstrap | null>(null)
  const [filters, setFilters] = useState<FleetFilterState>({ ...EMPTY_FLEET_FILTERS })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadBootstrap = useCallback(async () => {
    setError(null)
    try {
      setBootstrap(await getFleetBootstrap(tab.id))
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری ماژول ناوگان و چرخه بارگیری و حمل')
    } finally {
      setLoading(false)
    }
  }, [tab.id])

  useEffect(() => {
    setLoading(true)
    loadBootstrap()
  }, [loadBootstrap])

  const Icon = tabIcon(tab.icon || 'truck')
  const iconBg = tabColorBg(tab.color || 'orange')

  return (
    <div className="animate-fade-in space-y-5">
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${iconBg}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black text-[#0f1821] dark:text-white">{tab.name}</h1>
                <span className="badge bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900">
                  مدیریت ناوگان و چرخه حمل
                </span>
                {bootstrap?.tab.factory_name && <span className="chip">{bootstrap.tab.factory_name}</span>}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {tab.description ||
                  'پایش یکپارچه ناوگان معدنی، عملکرد روزانه، تحلیل ۶ مرحله‌ای چرخه بارگیری و حمل، هماهنگی تجهیزات، توقفات، جابه‌جایی مواد و هزینه‌های استخراج'}
              </p>
            </div>
          </div>

          <button type="button" className="btn-ghost text-xs" onClick={() => { setLoading(true); loadBootstrap() }}>
            <RefreshCw className="h-4 w-4" /> بروزرسانی
          </button>
        </div>

        <div className="tab-pill-bar mt-4 w-full">
          {SECTIONS.map((s) => {
            const SIcon = s.icon
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setSection(s.key)}
                className={`tab-pill ${section === s.key ? 'tab-pill-active' : 'tab-pill-idle'}`}
              >
                <SIcon className="h-4 w-4" /> {s.label}
              </button>
            )
          })}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadBootstrap} />}

      {loading && !bootstrap ? (
        <Loading label="در حال آماده‌سازی ماژول ناوگان معدنی و چرخه حمل..." />
      ) : bootstrap ? (
        <>
          {section === 'dashboard' && <FleetDashboardSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
          {section === 'fleet' && <FleetRegistrySection tabId={tab.id} bootstrap={bootstrap} onReload={loadBootstrap} />}
          {section === 'daily' && <DailyPerformanceSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
          {section === 'cycles' && <HaulageCycleSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
          {section === 'coordination' && <CoordinationSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
          {section === 'downtime' && <FleetDowntimeSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} onBootstrapReload={loadBootstrap} />}
          {section === 'material' && <MaterialMovementSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} onBootstrapReload={loadBootstrap} />}
          {section === 'costs' && <FleetCostSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
          {section === 'reports' && <FleetReportSection tabId={tab.id} bootstrap={bootstrap} filters={filters} onFiltersChange={setFilters} />}
        </>
      ) : null}
    </div>
  )
}
