import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  ClipboardList,
  Coins,
  FileBarChart,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  RefreshCw,
} from 'lucide-react'
import { getExplorationBootstrap } from '../../api/explorationDrilling'
import { ErrorBanner, Loading } from '../../components/ui/States'
import { tabColorBg, tabIcon } from '../../utils/tabIcons'
import type { TabModuleProps } from '../types'
import CostManagementSection from './components/CostManagementSection'
import CoreRqdSection from './components/CoreRqdSection'
import DailyOperationsSection from './components/DailyOperationsSection'
import DashboardSection from './components/DashboardSection'
import DowntimeAnalysisSection from './components/DowntimeAnalysisSection'
import ProjectsHolesSection from './components/ProjectsHolesSection'
import ReportExportSection from './components/ReportExportSection'
import { EMPTY_FILTERS, type DrillingFilterState, type ExplorationBootstrap } from './types'

type SectionKey =
  | 'dashboard'
  | 'projects'
  | 'daily'
  | 'downtime'
  | 'core'
  | 'costs'
  | 'reports'

const SECTIONS: { key: SectionKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'داشبورد مدیریت', icon: LayoutDashboard },
  { key: 'projects', label: 'پروژه‌ها و گمانه‌ها', icon: FolderKanban },
  { key: 'daily', label: 'عملیات روزانه حفاری', icon: ClipboardList },
  { key: 'downtime', label: 'توقفات و تجهیزات', icon: Activity },
  { key: 'core', label: 'مغزه‌گیری و RQD', icon: FlaskConical },
  { key: 'costs', label: 'مدیریت هزینه‌ها', icon: Coins },
  { key: 'reports', label: 'گزارش‌ساز و خروجی', icon: FileBarChart },
]

export default function ExplorationDrillingTabPage({ tab }: TabModuleProps) {
  const [section, setSection] = useState<SectionKey>('dashboard')
  const [bootstrap, setBootstrap] = useState<ExplorationBootstrap | null>(null)
  const [filters, setFilters] = useState<DrillingFilterState>({ ...EMPTY_FILTERS })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadBootstrap = useCallback(async () => {
    setError(null)
    try {
      const data = await getExplorationBootstrap(tab.id)
      setBootstrap(data)
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری ماژول مدیریت حفاری اکتشافی')
    } finally {
      setLoading(false)
    }
  }, [tab.id])

  useEffect(() => {
    setLoading(true)
    loadBootstrap()
  }, [loadBootstrap])

  const Icon = tabIcon(tab.icon || 'target')
  const iconBg = tabColorBg(tab.color || 'emerald')

  return (
    <div className="animate-fade-in space-y-5">
      {/* هدر یکپارچه مطابق سیستم طراحی معدنکو */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${iconBg}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black text-[#0f1821] dark:text-white">{tab.name}</h1>
                <span className="badge bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
                  مدیریت حفاری اکتشافی
                </span>
                {bootstrap?.tab.factory_name && (
                  <span className="chip">{bootstrap.tab.factory_name}</span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {tab.description ||
                  'پایش یکپارچه پروژه‌ها و گمانه‌های اکتشافی، گزارش روزانه حفاری، تحلیل توقفات و تجهیزات، مغزه‌گیری و RQD، مدیریت هزینه‌ها و گزارش‌گیری مدیریتی'}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => {
              setLoading(true)
              loadBootstrap()
            }}
            title="بروزرسانی اطلاعات"
          >
            <RefreshCw className="h-4 w-4" /> بروزرسانی
          </button>
        </div>

        {/* نوار زیرتب‌های ماژول (استاندارد tab-pill-bar سامانه) */}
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
        <Loading label="در حال آماده‌سازی ماژول مدیریت حفاری اکتشافی..." />
      ) : bootstrap ? (
        <>
          {section === 'dashboard' && (
            <DashboardSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
            />
          )}
          {section === 'projects' && (
            <ProjectsHolesSection
              tabId={tab.id}
              bootstrap={bootstrap}
              onReload={loadBootstrap}
            />
          )}
          {section === 'daily' && (
            <DailyOperationsSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
              onBootstrapReload={loadBootstrap}
            />
          )}
          {section === 'downtime' && (
            <DowntimeAnalysisSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
              onBootstrapReload={loadBootstrap}
            />
          )}
          {section === 'core' && (
            <CoreRqdSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
            />
          )}
          {section === 'costs' && (
            <CostManagementSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
            />
          )}
          {section === 'reports' && (
            <ReportExportSection
              tabId={tab.id}
              bootstrap={bootstrap}
              filters={filters}
              onFiltersChange={setFilters}
            />
          )}
        </>
      ) : null}
    </div>
  )
}
