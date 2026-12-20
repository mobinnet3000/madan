import { useCallback, useEffect, useState } from 'react'
import {
  History,
  ImagePlus,
  LayoutDashboard,
  RefreshCw,
  Settings2,
} from 'lucide-react'
import { getBlastAnalysis, getBlastBootstrap, listBlastAnalyses } from '../../api/blastOptimization'
import { ErrorBanner, Loading } from '../../components/ui/States'
import { tabColorBg, tabIcon } from '../../utils/tabIcons'
import type { TabModuleProps } from '../types'
import HistoryComparisonSection from './components/HistoryComparisonSection'
import NewAnalysisSection from './components/NewAnalysisSection'
import ResultsDashboardSection from './components/ResultsDashboardSection'
import SettingsLearningSection from './components/SettingsLearningSection'
import type { BlastBootstrap, FragmentationAnalysisBrief, FragmentationAnalysisDetail } from './types'

type SectionKey = 'dashboard' | 'new' | 'history' | 'settings'

const SECTIONS: { key: SectionKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'dashboard', label: 'نتایج و گزارش', icon: LayoutDashboard },
  { key: 'new', label: 'تحلیل جدید', icon: ImagePlus },
  { key: 'history', label: 'آرشیو و مقایسه', icon: History },
  { key: 'settings', label: 'تنظیمات', icon: Settings2 },
]

export default function BlastOptimizationTabPage({ tab }: TabModuleProps) {
  const [section, setSection] = useState<SectionKey>('new')
  const [bootstrap, setBootstrap] = useState<BlastBootstrap | null>(null)
  const [recentList, setRecentList] = useState<FragmentationAnalysisBrief[]>([])
  const [activeAnalysis, setActiveAnalysis] = useState<FragmentationAnalysisDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const openAnalysisById = useCallback(async (id: number) => {
    try {
      const detail = await getBlastAnalysis(id)
      setActiveAnalysis(detail)
      setSection('dashboard')
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری جزئیات تحلیل')
    }
  }, [])

  const loadBootstrap = useCallback(
    async (keepSection = false) => {
      setError(null)
      try {
        const [boot, page] = await Promise.all([
          getBlastBootstrap(tab.id),
          listBlastAnalyses(tab.id, { sort: '-created_at' }),
        ])
        setBootstrap(boot)
        setRecentList(page.results)
        if (!keepSection) {
          if (page.results.length > 0) {
            const first = await getBlastAnalysis(page.results[0].id)
            setActiveAnalysis(first)
            setSection('dashboard')
          } else {
            setSection('new')
          }
        }
      } catch (e: any) {
        setError(e?.message || 'خطا در بارگذاری اطلاعات')
      } finally {
        setLoading(false)
      }
    },
    [tab.id],
  )

  useEffect(() => {
    setLoading(true)
    loadBootstrap(false)
  }, [loadBootstrap])

  const Icon = tabIcon(tab.icon || 'target')
  const iconBg = tabColorBg(tab.color || 'amber')

  return (
    <div className="animate-fade-in space-y-5">
      {/* هدر یکپارچه ماژول درون تب موجود «بهینه سازی انفجار» */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm ${iconBg}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-black text-[#0f1821] dark:text-white">{tab.name}</h1>
                {bootstrap?.tab.factory_name && <span className="chip">{bootstrap.tab.factory_name}</span>}
              </div>
              {tab.description && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {tab.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {recentList.length > 0 && section === 'dashboard' && (
              <select
                className="input !h-9 !w-auto max-w-[240px] text-xs"
                value={activeAnalysis?.id || ''}
                onChange={(e) => e.target.value && openAnalysisById(Number(e.target.value))}
              >
                {recentList.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.date_jalali})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => {
                setLoading(true)
                loadBootstrap(true)
              }}
            >
              <RefreshCw className="h-4 w-4" /> بروزرسانی
            </button>
          </div>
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

      {error && <ErrorBanner message={error} onRetry={() => loadBootstrap(true)} />}

      {loading && !bootstrap ? (
        <Loading label="در حال بارگذاری..." />
      ) : bootstrap ? (
        <>
          {section === 'dashboard' && (
            <ResultsDashboardSection
              bootstrap={bootstrap}
              analysis={activeAnalysis}
              onAnalysisUpdated={(next) => {
                setActiveAnalysis(next)
                setRecentList((prev) => {
                  const exists = prev.some((x) => x.id === next.id)
                  return exists ? prev.map((x) => (x.id === next.id ? { ...x, ...next } : x)) : [next, ...prev]
                })
              }}
              onGoNew={() => setSection('new')}
            />
          )}
          {section === 'new' && (
            <NewAnalysisSection
              tabId={tab.id}
              bootstrap={bootstrap}
              onCreated={(created) => {
                setActiveAnalysis(created)
                setRecentList((prev) => [created, ...prev])
                setSection('dashboard')
              }}
            />
          )}
          {section === 'history' && (
            <HistoryComparisonSection
              tabId={tab.id}
              bootstrap={bootstrap}
              onSelectAnalysis={openAnalysisById}
            />
          )}
          {section === 'settings' && (
            <SettingsLearningSection
              tabId={tab.id}
              bootstrap={bootstrap}
              onReload={() => loadBootstrap(true)}
            />
          )}
        </>
      ) : null}
    </div>
  )
}
