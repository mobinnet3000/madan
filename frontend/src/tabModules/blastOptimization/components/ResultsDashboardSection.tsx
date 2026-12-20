import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Cpu,
  Crosshair,
  Download,
  FileSpreadsheet,
  FileText,
  Gauge,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  RefreshCw,
  Ruler,
  Search,
  ShieldAlert,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  downloadBlastExcelReport,
  downloadBlastOverlaySvg,
  downloadBlastPdfReport,
  downloadBlastProcessedImage,
  fetchAuthorizedImageBlobUrl,
  getBlastAnalysis,
  reanalyzeBlastAnalysis,
} from '../../../api/blastOptimization'
import { EmptyState } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import type { BlastBootstrap, DetectedFragment, FragmentationAnalysisDetail } from '../types'
import { KpiCard, StatusBadge, fmtNum, riskLabelFa } from './SharedUi'

const SVG_CLASS_STYLE: Record<string, { fill: string; stroke: string }> = {
  fine: { fill: 'rgba(14,165,233,0.22)', stroke: '#0ea5e9' },
  medium: { fill: 'rgba(16,185,129,0.22)', stroke: '#10b981' },
  coarse: { fill: 'rgba(245,158,11,0.26)', stroke: '#f59e0b' },
  oversize: { fill: 'rgba(225,29,72,0.30)', stroke: '#e11d48' },
}

export default function ResultsDashboardSection({
  bootstrap,
  analysis,
  onAnalysisUpdated,
  onGoNew,
}: {
  bootstrap: BlastBootstrap
  analysis: FragmentationAnalysisDetail | null
  onAnalysisUpdated: (next: FragmentationAnalysisDetail) => void
  onGoNew: () => void
}) {
  const { notify } = useToast()
  const [origUrl, setOrigUrl] = useState<string | null>(null)
  const [procUrl, setProcUrl] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<{ src: string; title: string; zoom: number } | null>(null)
  const [exportBusy, setExportBusy] = useState<string | null>(null)
  const [overlayMode, setOverlayMode] = useState<'wipfrag' | 'classes' | 'png'>('wipfrag')
  const [showSvgLabels, setShowSvgLabels] = useState(false)
  const [showSvgRef, setShowSvgRef] = useState(true)
  const [showSvgExcl, setShowSvgExcl] = useState(true)
  const [hoveredFrag, setHoveredFrag] = useState<DetectedFragment | null>(null)

  // جدول قطعات (فیلتر و مرتب‌سازی فقط‌خواندنی)
  const [fragSearch, setFragSearch] = useState('')
  const [fragClassFilter, setFragClassFilter] = useState('')
  const [fragSort, setFragSort] = useState<'index' | 'size_desc' | 'size_asc' | 'conf_desc'>('size_desc')

  // اجرای مجدد با مدل دیگر یا Fallback کادر مرجع کنترلی
  const [showReanalyze, setShowReanalyze] = useState(false)
  const [reProvider, setReProvider] = useState<'avalai_vision' | 'gemini_direct'>('avalai_vision')
  const [reModel, setReModel] = useState('')
  const [reMethod, setReMethod] = useState<'area_weighted_2d' | 'count_weighted_2d'>('area_weighted_2d')
  const [reCrusher, setReCrusher] = useState('')
  const [reManualBox, setReManualBox] = useState<[number, number, number, number] | null>(null)
  const [reDrawing, setReDrawing] = useState(false)
  const [reDragStart, setReDragStart] = useState<{ x: number; y: number } | null>(null)
  const [reDraftBox, setReDraftBox] = useState<[number, number, number, number] | null>(null)
  const [reBusy, setReBusy] = useState(false)
  const reImgRef = useRef<HTMLDivElement | null>(null)

  // همگام‌سازی مقادیر پیش‌فرض مودال اجرای مجدد
  useEffect(() => {
    if (!analysis) return
    setReProvider(analysis.selected_provider === 'gemini_direct' ? 'gemini_direct' : 'avalai_vision')
    setReModel(analysis.selected_model_id || bootstrap.ai_config.default_model_id)
    setReMethod(analysis.methodology || 'area_weighted_2d')
    setReCrusher(analysis.crusher_profile ? String(analysis.crusher_profile) : '')
    setReManualBox(
      analysis.manual_reference_bbox && analysis.manual_reference_bbox.length === 4
        ? (analysis.manual_reference_bbox as [number, number, number, number])
        : null,
    )
  }, [analysis?.id])

  // پایش خودکار وضعیت هنگام پردازش پس‌زمینه (queued / processing)
  useEffect(() => {
    if (!analysis) return
    if (analysis.processing_status !== 'queued' && analysis.processing_status !== 'processing') return
    const timer = window.setInterval(async () => {
      try {
        const fresh = await getBlastAnalysis(analysis.id, true)
        onAnalysisUpdated(fresh)
      } catch {
        // خطای موقت شبکه نادیده گرفته می‌شود تا چرخه بعدی
      }
    }, 2500)
    return () => window.clearInterval(timer)
  }, [analysis?.id, analysis?.processing_status, onAnalysisUpdated])

  // بارگذاری امن تصاویر از طریق اندپوینت احراز هویت‌شده (Token Auth -> Blob URL)
  useEffect(() => {
    let alive = true
    let localOrig: string | null = null
    let localProc: string | null = null

    setOrigUrl(null)
    setProcUrl(null)

    if (!analysis) return
    ;(async () => {
      try {
        localOrig = await fetchAuthorizedImageBlobUrl(analysis.id, 'original')
        if (alive) setOrigUrl(localOrig)
      } catch {
        // تصویر اصلی در دسترس نبود
      }
      if (analysis.has_processed_image) {
        try {
          localProc = await fetchAuthorizedImageBlobUrl(analysis.id, 'processed')
          if (alive) setProcUrl(localProc)
        } catch {
          // تصویر پردازش‌شده در دسترس نبود
        }
      }
    })()

    return () => {
      alive = false
      if (localOrig) URL.revokeObjectURL(localOrig)
      if (localProc) URL.revokeObjectURL(localProc)
    }
  }, [analysis?.id, analysis?.has_processed_image, analysis?.updated_at])

  const filteredFragments = useMemo(() => {
    if (!analysis?.fragments) return []
    let list = [...analysis.fragments]
    if (fragClassFilter) {
      list = list.filter((f) => f.size_class === fragClassFilter)
    }
    if (fragSearch.trim()) {
      const q = fragSearch.trim().toLowerCase()
      list = list.filter(
        (f) =>
          String(f.fragment_index).includes(q) ||
          (f.label_note || '').toLowerCase().includes(q) ||
          (f.size_class_label || '').toLowerCase().includes(q),
      )
    }
    if (fragSort === 'size_desc') list.sort((a, b) => b.equivalent_diameter_mm - a.equivalent_diameter_mm)
    else if (fragSort === 'size_asc') list.sort((a, b) => a.equivalent_diameter_mm - b.equivalent_diameter_mm)
    else if (fragSort === 'conf_desc') list.sort((a, b) => b.confidence - a.confidence)
    else list.sort((a, b) => a.fragment_index - b.fragment_index)
    return list
  }, [analysis?.fragments, fragClassFilter, fragSearch, fragSort])

  if (!analysis) {
    return (
      <div className="card p-8 text-center">
        <EmptyState title="تحلیلی ثبت نشده است" />
        {bootstrap.capabilities.can_create && (
          <div className="mt-4 flex justify-center">
            <button type="button" className="btn-primary text-xs" onClick={onGoNew}>
              تحلیل جدید
            </button>
          </div>
        )}
      </div>
    )
  }

  const isRunning = analysis.processing_status === 'queued' || analysis.processing_status === 'processing'
  const isCompleted = analysis.processing_status === 'completed'
  const isUnavailable = analysis.processing_status === 'analysis_unavailable' || analysis.processing_status === 'failed'
  const cal = analysis.calibration_result
  const qm = analysis.quality_metrics
  const cr = analysis.crusher_assessment
  const dist = analysis.size_distribution || {}

  const handleExport = async (kind: 'pdf' | 'excel' | 'image' | 'svg') => {
    setExportBusy(kind)
    try {
      if (kind === 'pdf') await downloadBlastPdfReport(analysis.id)
      else if (kind === 'excel') await downloadBlastExcelReport(analysis.id)
      else if (kind === 'svg') await downloadBlastOverlaySvg(analysis.id)
      else await downloadBlastProcessedImage(analysis.id)
      notify('فایل خروجی با موفقیت آماده و دانلود شد.')
    } catch (e: any) {
      notify(e?.message || 'خطا در تولید و دانلود خروجی', 'error')
    } finally {
      setExportBusy(null)
    }
  }

  const handleReanalyze = async () => {
    setReBusy(true)
    try {
      const updated = await reanalyzeBlastAnalysis(analysis.id, {
        selected_provider: reProvider,
        selected_model_id: reModel,
        methodology: reMethod,
        crusher_profile: reCrusher ? Number(reCrusher) : undefined,
        manual_reference_bbox: reManualBox,
      })
      onAnalysisUpdated(updated)
      setShowReanalyze(false)
      notify(`تحلیل مجدد با مدل «${reModel}» آغاز شد.`)
    } catch (e: any) {
      notify(e?.message || 'خطا در اجرای مجدد تحلیل', 'error')
    } finally {
      setReBusy(false)
    }
  }

  const getReCoords = (e: MouseEvent<HTMLDivElement>) => {
    const el = reImgRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    }
  }

  const activeReBox = reDraftBox || reManualBox

  return (
    <div className="space-y-5">
      {/* نوار عنوان تحلیل انتخاب‌شده + دکمه‌های صادرات و اجرای مجدد */}
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-black text-[#0f1821] dark:text-white">{analysis.title}</h2>
              {!isCompleted && (
                <StatusBadge status={analysis.processing_status} label={analysis.processing_status_label} />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>تاریخ: <b>{analysis.date_jalali}</b></span>
              {analysis.mining_area_bench && <span>پله / محدوده: <b>{analysis.mining_area_bench}</b></span>}
              {analysis.blast_code && <span>کد آتشباری: <b>{analysis.blast_code}</b></span>}
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3.5 w-3.5 text-[#c92127]" />
                <b className="font-mono" dir="ltr">{analysis.selected_model_id}</b>
              </span>
              {analysis.processing_duration_ms ? (
                <span>زمان پردازش: <b>{(analysis.processing_duration_ms / 1000).toFixed(1)} ثانیه</b></span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {bootstrap.capabilities.can_create && (
              <button
                type="button"
                onClick={() => setShowReanalyze((v) => !v)}
                className="btn-ghost !h-9 !px-3 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> تحلیل مجدد
              </button>
            )}
            <button
              type="button"
              disabled={!isCompleted || exportBusy !== null}
              onClick={() => handleExport('pdf')}
              className="btn-primary !h-9 !px-3 text-xs"
            >
              <FileText className="h-3.5 w-3.5" />
              {exportBusy === 'pdf' ? 'در حال ساخت PDF...' : 'گزارش PDF'}
            </button>
            <button
              type="button"
              disabled={!isCompleted || exportBusy !== null}
              onClick={() => handleExport('excel')}
              className="btn-secondary !h-9 !px-3 text-xs"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {exportBusy === 'excel' ? 'در حال ساخت اکسل...' : 'خروجی اکسل'}
            </button>
            <button
              type="button"
              disabled={!analysis.has_processed_image || exportBusy !== null}
              onClick={() => handleExport('image')}
              className="btn-ghost !h-9 !px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" /> دانلود تصویر
            </button>
          </div>
        </div>

        {/* پنل تاشو تحلیل مجدد */}
        {showReanalyze && (
          <div className="mt-4 rounded-2xl border border-[#e4ddd2] bg-[#fae8ce]/40 p-4 space-y-3 dark:border-slate-700 dark:bg-slate-800/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-[#0f1821] dark:text-white">
                تحلیل مجدد
              </span>
              <button type="button" onClick={() => setShowReanalyze(false)} className="text-slate-500 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="label">سرویس‌دهنده</label>
                <select
                  className="input"
                  value={reProvider}
                  onChange={(e) => {
                    const nextProv = e.target.value as 'avalai_vision' | 'gemini_direct'
                    setReProvider(nextProv)
                    const list =
                      nextProv === 'gemini_direct'
                        ? bootstrap.ai_config.gemini_models_catalog || []
                        : bootstrap.ai_config.models_catalog || []
                    if (list.length) setReModel(list[0].id)
                  }}
                >
                  <option value="avalai_vision">AvalAI</option>
                  <option value="gemini_direct">Google Gemini</option>
                </select>
              </div>
              <div>
                <label className="label">مدل</label>
                <select className="input" value={reModel} onChange={(e) => setReModel(e.target.value)}>
                  {(reProvider === 'gemini_direct'
                    ? bootstrap.ai_config.gemini_models_catalog || []
                    : bootstrap.ai_config.models_catalog || []
                  ).map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">روش وزن‌دهی</label>
                <select
                  className="input"
                  value={reMethod}
                  onChange={(e) => setReMethod(e.target.value as 'area_weighted_2d' | 'count_weighted_2d')}
                >
                  <option value="area_weighted_2d">وزن‌دهی مساحت سطحی</option>
                  <option value="count_weighted_2d">وزن‌دهی تعدادی</option>
                </select>
              </div>
              <div>
                <label className="label">پروفیل سنگ‌شکن</label>
                <select className="input" value={reCrusher} onChange={(e) => setReCrusher(e.target.value)}>
                  {bootstrap.crusher_profiles.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {origUrl && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-slate-600 dark:text-slate-300">
                    کادر دستی شیء مرجع
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setReDrawing((v) => !v)}
                      className={`rounded-lg px-2.5 py-1 font-bold ${reDrawing ? 'bg-sky-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300 dark:bg-slate-900 dark:text-slate-200'}`}
                    >
                      <Crosshair className="ml-1 inline h-3.5 w-3.5" />
                      {reDrawing ? 'در حال رسم...' : 'تعیین دستی مرجع'}
                    </button>
                    {reManualBox && (
                      <button
                        type="button"
                        onClick={() => { setReManualBox(null); setReDraftBox(null) }}
                        className="rounded-lg bg-rose-50 px-2.5 py-1 font-bold text-rose-700"
                      >
                        حذف کادر
                      </button>
                    )}
                  </div>
                </div>
                {reDrawing && (
                  <div
                    ref={reImgRef}
                    onMouseDown={(e) => {
                      const pt = getReCoords(e)
                      if (!pt) return
                      setReDragStart(pt)
                      setReDraftBox([pt.x, pt.y, pt.x, pt.y])
                    }}
                    onMouseMove={(e) => {
                      if (!reDragStart) return
                      const pt = getReCoords(e)
                      if (!pt) return
                      setReDraftBox([
                        Math.min(reDragStart.x, pt.x),
                        Math.min(reDragStart.y, pt.y),
                        Math.max(reDragStart.x, pt.x),
                        Math.max(reDragStart.y, pt.y),
                      ])
                    }}
                    onMouseUp={() => {
                      if (!reDragStart || !reDraftBox) return
                      setReDragStart(null)
                      if (reDraftBox[2] - reDraftBox[0] >= 0.015 && reDraftBox[3] - reDraftBox[1] >= 0.015) {
                        setReManualBox(reDraftBox)
                        setReDrawing(false)
                      }
                    }}
                    className="relative max-w-lg cursor-crosshair overflow-hidden rounded-xl border-2 border-sky-500 bg-slate-950 select-none"
                  >
                    <img src={origUrl} alt="تصویر اصلی" draggable={false} className="block max-h-72 w-full object-contain" />
                    {activeReBox && (
                      <div
                        className="pointer-events-none absolute border-2 border-sky-400 bg-sky-500/20"
                        style={{
                          left: `${activeReBox[0] * 100}%`,
                          top: `${activeReBox[1] * 100}%`,
                          width: `${(activeReBox[2] - activeReBox[0]) * 100}%`,
                          height: `${(activeReBox[3] - activeReBox[1]) * 100}%`,
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost text-xs" onClick={() => setShowReanalyze(false)}>انصراف</button>
              <button type="button" disabled={reBusy} className="btn-primary text-xs" onClick={handleReanalyze}>
                {reBusy ? 'در حال ارسال...' : 'اجرای مجدد تحلیل'}
              </button>
            </div>
          </div>
        )}
      </div>

      {isRunning && (
        <div className="card border-sky-200 bg-sky-50/70 p-6 text-center dark:border-sky-900/60 dark:bg-sky-950/30">
          <Loader2 className="mx-auto mb-3 h-9 w-9 animate-spin text-sky-600" />
          <h3 className="text-sm font-black text-sky-900 dark:text-sky-200">
            در حال پردازش تصویر...
          </h3>
          <p className="mt-1 text-xs text-sky-700 dark:text-sky-300">{analysis.status_message}</p>
        </div>
      )}

      {isUnavailable && (
        <div className="card border-rose-200 bg-rose-50/80 p-5 space-y-2 dark:border-rose-900/60 dark:bg-rose-950/30">
          <div className="flex items-center gap-2 text-sm font-black text-rose-700 dark:text-rose-300">
            <ShieldAlert className="h-5 w-5" />
            تحلیل انجام نشد
          </div>
          {analysis.status_message && (
            <p className="text-xs leading-6 text-rose-900 dark:text-rose-200">{analysis.status_message}</p>
          )}
          <div className="pt-1">
            <button type="button" className="btn-primary text-xs" onClick={() => setShowReanalyze(true)}>
              <RefreshCw className="h-3.5 w-3.5" /> تحلیل مجدد
            </button>
          </div>
        </div>
      )}

      {isCompleted && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="D80"
              value={fmtNum(analysis.d80_mm)}
              unit="mm"
              tone="amber"
              icon={<Gauge className="h-5 w-5" />}
            />
            <KpiCard
              label="D50"
              value={fmtNum(analysis.d50_mm)}
              unit="mm"
              tone="emerald"
              icon={<BarChart3 className="h-5 w-5" />}
            />
            <KpiCard
              label="D90"
              value={fmtNum(analysis.d90_mm)}
              unit="mm"
              sub={`Dmax: ${fmtNum(analysis.dmax_mm)} mm`}
              tone="sky"
              icon={<Layers className="h-5 w-5" />}
            />
            <KpiCard
              label="تعداد قطعات"
              value={fmtNum(analysis.fragment_count, 0)}
              unit="قطعه"
              sub={`میانگین: ${fmtNum(analysis.mean_size_mm)} mm`}
              tone="default"
            />
            <KpiCard
              label="کیفیت تحلیل"
              value={analysis.quality_score !== null ? `${fmtNum(analysis.quality_score, 0)} / ۱۰۰` : '—'}
              tone={
                analysis.quality_status === 'high_confidence'
                  ? 'emerald'
                  : analysis.quality_status === 'medium_confidence'
                    ? 'amber'
                    : 'rose'
              }
              icon={<Award className="h-5 w-5" />}
            />
            <KpiCard
              label="درصد درشت‌دانه"
              value={analysis.coarse_pct !== null ? `${fmtNum(analysis.coarse_pct)}٪` : '—'}
              sub={`ریزدانه: ${fmtNum(analysis.fine_pct)}٪ | متوسط: ${fmtNum(analysis.medium_pct)}٪`}
              tone={(analysis.coarse_pct ?? 0) > 35 ? 'rose' : 'violet'}
            />
          </div>

          <div className="card p-3.5">
            <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4 lg:grid-cols-8">
              {[
                { k: 'D20', v: `${fmtNum(analysis.d20_mm)} mm` },
                { k: 'Dmax', v: `${fmtNum(analysis.dmax_mm)} mm` },
                { k: 'کمینه', v: `${fmtNum(analysis.min_size_mm)} mm` },
                { k: 'میانگین', v: `${fmtNum(analysis.mean_size_mm)} mm` },
                { k: 'میانه', v: `${fmtNum(analysis.median_size_mm)} mm` },
                { k: 'انحراف معیار', v: `${fmtNum(analysis.std_dev_mm)} mm` },
                { k: 'ضریب یکنواختی Cu', v: fmtNum(analysis.statistics_detail?.uniformity_coefficient_cu, 2) },
                { k: 'نسبت D80/D20', v: fmtNum(analysis.statistics_detail?.spread_ratio_d80_d20, 2) },
              ].map((item) => (
                <div key={item.k} className="rounded-xl bg-[#fae8ce]/45 px-2.5 py-2 dark:bg-slate-800/60">
                  <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{item.k}</div>
                  <div className="mt-0.5 text-xs font-black tabular-nums text-[#0f1821] dark:text-white" dir="ltr">
                    {item.v}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5 text-[#c92127]" />
                <h3 className="text-sm font-black text-[#0f1821] dark:text-white">
                  تصویر اصلی و نتیجه پردازش
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>تصویر اصلی</span>
                  {origUrl && (
                    <button
                      type="button"
                      onClick={() => setLightbox({ src: origUrl, title: 'تصویر اصلی', zoom: 1 })}
                      className="btn-ghost !h-7 !px-2 text-[11px]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" /> بزرگ‌نمایی
                    </button>
                  )}
                </div>
                <div className="overflow-hidden rounded-2xl border border-[#e4ddd2] bg-slate-950 dark:border-slate-700">
                  {origUrl ? (
                    <img
                      src={origUrl}
                      alt="تصویر اصلی"
                      onClick={() => setLightbox({ src: origUrl, title: 'تصویر اصلی', zoom: 1 })}
                      className="h-[340px] w-full cursor-zoom-in object-contain"
                    />
                  ) : (
                    <div className="flex h-[340px] items-center justify-center text-xs text-slate-400">
                      در حال بارگذاری...
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span>تصویر پردازش‌شده:</span>
                    <button
                      type="button"
                      onClick={() => setOverlayMode('wipfrag')}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                        overlayMode === 'wipfrag'
                          ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      شبکه مرزی
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverlayMode('classes')}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                        overlayMode === 'classes'
                          ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      کلاس ابعادی
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverlayMode('png')}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                        overlayMode === 'png'
                          ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      PNG
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {overlayMode !== 'png' && (
                      <>
                        <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-slate-500">
                          <input type="checkbox" checked={showSvgLabels} onChange={(e) => setShowSvgLabels(e.target.checked)} />
                          شناسه
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-slate-500">
                          <input type="checkbox" checked={showSvgRef} onChange={(e) => setShowSvgRef(e.target.checked)} />
                          مرجع
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-slate-500">
                          <input type="checkbox" checked={showSvgExcl} onChange={(e) => setShowSvgExcl(e.target.checked)} />
                          پس‌زمینه
                        </label>
                      </>
                    )}
                    {procUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({ src: procUrl, title: 'تصویر پردازش‌شده', zoom: 1 })
                        }
                        className="btn-ghost !h-7 !px-2 text-[11px]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" /> بزرگ‌نمایی
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!analysis.statistics_detail?.overlay_svg}
                      onClick={() => handleExport('svg')}
                      className="btn-ghost !h-7 !px-2 text-[11px]"
                    >
                      <Download className="h-3.5 w-3.5" /> SVG
                    </button>
                    <button
                      type="button"
                      disabled={!analysis.has_processed_image}
                      onClick={() => handleExport('image')}
                      className="btn-ghost !h-7 !px-2 text-[11px]"
                    >
                      <Download className="h-3.5 w-3.5" /> PNG
                    </button>
                  </div>
                </div>

                <div className="relative flex h-[340px] items-center justify-center overflow-hidden rounded-2xl border-2 border-[#efa73f]/70 bg-slate-950">
                  {overlayMode !== 'png' && origUrl && analysis.fragments?.length ? (
                    <div className="relative inline-block max-h-[340px] max-w-full">
                      <img
                        src={origUrl}
                        alt="تصویر اصلی با لایه برداری SVG"
                        className="block max-h-[340px] max-w-full object-contain select-none"
                        draggable={false}
                      />
                      <svg
                        viewBox="0 0 1000 1000"
                        preserveAspectRatio="none"
                        className="absolute inset-0 h-full w-full"
                      >
                        {/* لایه نواحی غیرسنگ حذف‌شده (بیرون از ROI توده سنگ + نواحی حذف صریح — قرمز و تیره) */}
                        {showSvgExcl && (() => {
                          const roi = (analysis.statistics_detail?.muckpile_roi_norm as number[][] | undefined) || []
                          if (!Array.isArray(roi) || roi.length < 3) return null
                          const roiD =
                            roi
                              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p[0] * 1000).toFixed(1)},${(p[1] * 1000).toFixed(1)}`)
                              .join(' ') + ' Z'
                          const d = `M 0,0 L 1000,0 L 1000,1000 L 0,1000 Z ${roiD}`
                          return (
                            <path
                              d={d}
                              fill="rgba(15,23,35,0.48)"
                              fillRule="evenodd"
                              stroke="#dc2626"
                              strokeWidth={2.6}
                              strokeLinejoin="round"
                              vectorEffect="non-scaling-stroke"
                            />
                          )
                        })()}
                        {showSvgExcl &&
                          ((analysis.statistics_detail?.exclusion_zones_norm as number[][][] | undefined) || []).map(
                            (poly, zi) => {
                              if (!Array.isArray(poly) || poly.length < 3) return null
                              const pts = poly
                                .map((p) => `${(p[0] * 1000).toFixed(1)},${(p[1] * 1000).toFixed(1)}`)
                                .join(' ')
                              return (
                                <polygon
                                  key={`excl-${zi}`}
                                  points={pts}
                                  fill="rgba(15,23,35,0.48)"
                                  stroke="#dc2626"
                                  strokeWidth={2.4}
                                  strokeLinejoin="round"
                                  vectorEffect="non-scaling-stroke"
                                />
                              )
                            },
                          )}

                        {/* لایه قطعات سنگ (سبک فیروزه‌ای WipFrag یا رنگ‌بندی کلاس ابعادی) */}
                        {analysis.fragments.map((f) => {
                          if (!f.polygon_norm || f.polygon_norm.length < 3) return null
                          const pts = f.polygon_norm.map((p) => `${(p[0] * 1000).toFixed(1)},${(p[1] * 1000).toFixed(1)}`).join(' ')
                          const isWip = overlayMode === 'wipfrag'
                          const st = isWip
                            ? { fill: 'rgba(0,229,255,0.06)', stroke: '#00e5ff' }
                            : SVG_CLASS_STYLE[f.size_class] || SVG_CLASS_STYLE.medium
                          const active = hoveredFrag?.id === f.id
                          return (
                            <polygon
                              key={f.id}
                              points={pts}
                              fill={active ? st.stroke : st.fill}
                              fillOpacity={active ? 0.35 : 1}
                              stroke={st.stroke}
                              strokeWidth={active ? 3.2 : isWip ? 1.35 : 2.2}
                              strokeLinejoin="round"
                              vectorEffect="non-scaling-stroke"
                              className="cursor-pointer transition-opacity"
                              onMouseEnter={() => setHoveredFrag(f)}
                              onMouseLeave={() => setHoveredFrag(null)}
                            />
                          )
                        })}

                        {/* لایه حلقه‌های سبز روشن اشیاء مرجع کالیبراسیون (یک یا چند توپ/شیء) */}
                        {showSvgRef &&
                          (
                            cal?.reference_objects?.length
                              ? cal.reference_objects
                              : cal?.bbox_norm?.length === 4
                                ? [{ bbox_norm: cal.bbox_norm, shape: cal.reference_shape }]
                                : []
                          ).map((rObj, rIdx) => {
                            if (!rObj.bbox_norm || rObj.bbox_norm.length !== 4) return null
                            const [x1, y1, x2, y2] = rObj.bbox_norm.map((v) => v * 1000)
                            const rw = Math.max(4, x2 - x1)
                            const rh = Math.max(4, y2 - y1)
                            const shape = rObj.shape || cal?.reference_shape || 'circle'
                            if (shape === 'circle') {
                              return (
                                <ellipse
                                  key={`ref-${rIdx}`}
                                  cx={x1 + rw / 2}
                                  cy={y1 + rh / 2}
                                  rx={rw / 2}
                                  ry={rh / 2}
                                  fill="rgba(34,230,65,0.08)"
                                  stroke="#22e641"
                                  strokeWidth={3.2}
                                  vectorEffect="non-scaling-stroke"
                                />
                              )
                            }
                            if (shape === 'line') {
                              return (
                                <line
                                  key={`ref-${rIdx}`}
                                  x1={x1}
                                  y1={y1}
                                  x2={x2}
                                  y2={y2}
                                  stroke="#22e641"
                                  strokeWidth={3.8}
                                  vectorEffect="non-scaling-stroke"
                                />
                              )
                            }
                            return (
                              <rect
                                key={`ref-${rIdx}`}
                                x={x1}
                                y={y1}
                                width={rw}
                                height={rh}
                                fill="rgba(34,230,65,0.08)"
                                stroke="#22e641"
                                strokeWidth={3.2}
                                vectorEffect="non-scaling-stroke"
                              />
                            )
                          })}

                        {showSvgLabels &&
                          analysis.fragments.slice(0, 120).map((f) => {
                            if (!f.centroid_norm || f.centroid_norm.length < 2) return null
                            const cx = f.centroid_norm[0] * 1000
                            const cy = f.centroid_norm[1] * 1000
                            return (
                              <g key={`lbl-${f.id}`} className="pointer-events-none">
                                <rect
                                  x={cx - 16}
                                  y={cy - 10}
                                  width={32}
                                  height={20}
                                  rx={4}
                                  fill="rgba(15,24,33,0.82)"
                                />
                                <text
                                  x={cx}
                                  y={cy + 4}
                                  textAnchor="middle"
                                  fill="#ffffff"
                                  fontSize={12}
                                  fontWeight={700}
                                >
                                  #{f.fragment_index}
                                </text>
                              </g>
                            )
                          })}
                      </svg>
                    </div>
                  ) : procUrl ? (
                    <img
                      src={procUrl}
                      alt="تصویر پردازش‌شده"
                      onClick={() =>
                        setLightbox({ src: procUrl, title: 'تصویر پردازش‌شده', zoom: 1 })
                      }
                      className="h-[340px] w-full cursor-zoom-in object-contain"
                    />
                  ) : (
                    <div className="flex h-[340px] items-center justify-center text-xs text-slate-400">
                      در حال بارگذاری...
                    </div>
                  )}

                  {hoveredFrag && overlayMode !== 'png' && (
                    <div className="pointer-events-none absolute bottom-2 right-2 rounded-xl border border-[#00e5ff]/80 bg-[#0f1821]/92 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg">
                      قطعه <span dir="ltr" className="font-mono text-[#00e5ff]">#{hoveredFrag.fragment_index}</span> · قطر معادل:{' '}
                      <span dir="ltr">{fmtNum(hoveredFrag.equivalent_diameter_mm)} mm</span> · ابعاد:{' '}
                      <span dir="ltr">{fmtNum(hoveredFrag.major_axis_mm, 0)}×{fmtNum(hoveredFrag.minor_axis_mm, 0)} mm</span> · کلاس:{' '}
                      <span>{hoveredFrag.size_class_label}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-[#00e5ff]" /> مرز قطعات</span>
                  <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-[#22e641]" /> شیء مرجع</span>
                  <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-red-600" /> ناحیه حذف‌شده</span>
                  {cal?.depth_scale_model && (
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400">کالیبراسیون دو‌عمقی</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">هیستوگرام توزیع ابعاد</h3>
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dist.histogram || []}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} angle={-18} textAnchor="end" height={50} />
                    <YAxis tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip
                      formatter={(val: any, name: string) => [
                        `${val}${name.includes('%') ? '%' : ''}`,
                        name,
                      ]}
                    />
                    <Legend />
                    <Bar dataKey="weighted_pct" name="سهم وزنی سطحی (%)" fill="#efa73f" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="frequency_pct" name="فراوانی تعدادی (%)" fill="#0f1821" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">منحنی گذرنده تجمعی</h3>
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dist.cumulative_passing || []}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis
                      dataKey="size_mm"
                      type="number"
                      domain={[0, 'dataMax']}
                      tick={{ fontSize: 11 }}
                      unit=" mm"
                    />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip formatter={(val: any) => [`${val}%`, 'گذرنده تجمعی']} labelFormatter={(l) => `ابعاد: ${l} mm`} />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="passing_pct"
                      name="گذرنده تجمعی برآوردی (%)"
                      stroke="#c92127"
                      fill="#c92127"
                      fillOpacity={0.14}
                      strokeWidth={2.5}
                    />
                    {dist.cumulative_markers?.d20_mm != null && (
                      <ReferenceLine
                        x={dist.cumulative_markers.d20_mm}
                        stroke="#0ea5e9"
                        strokeDasharray="4 4"
                        label={{ value: `D20=${dist.cumulative_markers.d20_mm}`, fill: '#0ea5e9', fontSize: 10, position: 'insideTopRight' }}
                      />
                    )}
                    {dist.cumulative_markers?.d50_mm != null && (
                      <ReferenceLine
                        x={dist.cumulative_markers.d50_mm}
                        stroke="#10b981"
                        strokeDasharray="4 4"
                        label={{ value: `D50=${dist.cumulative_markers.d50_mm}`, fill: '#10b981', fontSize: 10, position: 'insideTop' }}
                      />
                    )}
                    {dist.cumulative_markers?.d80_mm != null && (
                      <ReferenceLine
                        x={dist.cumulative_markers.d80_mm}
                        stroke="#f59e0b"
                        strokeDasharray="4 4"
                        label={{ value: `D80=${dist.cumulative_markers.d80_mm}`, fill: '#d97706', fontSize: 10, position: 'insideTopLeft' }}
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">فراوانی ابعاد قطعات</h3>
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dist.frequency_distribution || []}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="range_label" tick={{ fontSize: 10 }} angle={-15} textAnchor="end" height={46} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="count" name="تعداد قطعات" fill="#0284c7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card p-4">
              <h3 className="mb-3 text-sm font-extrabold">توزیع کلاس‌های ابعادی</h3>
              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                <div className="h-64 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={dist.size_class_distribution || []}
                        dataKey="pct"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={82}
                        paddingAngle={3}
                      >
                        {(dist.size_class_distribution || []).map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => [`${val}%`, 'سهم برآوردی']} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2.5">
                  {(dist.size_class_distribution || []).map((c) => (
                    <div key={c.key} className="rounded-xl bg-[#fae8ce]/40 p-2.5 dark:bg-slate-800/60">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="flex items-center gap-2">
                          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />
                          {c.label}
                        </span>
                        <span className="tabular-nums" dir="ltr">{fmtNum(c.pct)}%</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        تعداد قطعات: <b>{fmtNum(c.count, 0)}</b>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-[#0f1821] dark:text-white">
                  ارزیابی خوراک سنگ‌شکن
                </h3>
                {cr?.status && <StatusBadge status={cr.status} label={cr.status_label} />}
              </div>

              {cr && cr.status !== 'unavailable' ? (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl bg-[#fae8ce]/50 p-3 dark:bg-slate-800/60">
                      <div className="text-[10px] font-bold text-slate-500">بیش‌ازحد مجاز</div>
                      <div className="mt-1 text-lg font-black text-rose-600 tabular-nums" dir="ltr">
                        {fmtNum(cr.estimated_exceeding_pct)}%
                      </div>
                      <div className="text-[10px] text-slate-500">سقف مجاز: {fmtNum(cr.max_oversize_pct)}%</div>
                    </div>
                    <div className="rounded-xl bg-[#fae8ce]/50 p-3 dark:bg-slate-800/60">
                      <div className="text-[10px] font-bold text-slate-500">D80</div>
                      <div className="mt-1 text-lg font-black text-[#0f1821] dark:text-white tabular-nums" dir="ltr">
                        {fmtNum(cr.estimated_d80_mm)} mm
                      </div>
                      <div className="text-[10px] text-slate-500" dir="ltr">
                        {cr.optimal_min_mm}–{cr.optimal_max_mm} mm
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#fae8ce]/50 p-3 dark:bg-slate-800/60">
                      <div className="text-[10px] font-bold text-slate-500">حد پذیرش</div>
                      <div className="mt-1 text-lg font-black text-amber-700 dark:text-amber-400 tabular-nums" dir="ltr">
                        {fmtNum(cr.max_acceptance_size_mm, 0)} mm
                      </div>
                      <div className="truncate text-[10px] text-slate-500">{cr.profile_name}</div>
                    </div>
                  </div>

                  {cr.recommendations?.length ? (
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                      {cr.recommendations.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#c92127]" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="text-xs text-slate-500">داده‌ای ثبت نشده است.</p>
              )}
            </div>

            <div className="card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Ruler className="h-4 w-4 text-[#c92127]" />
                  <h3 className="text-sm font-black text-[#0f1821] dark:text-white">
                    کیفیت تحلیل و کالیبراسیون
                  </h3>
                </div>
                <span className="text-xs font-black text-[#0f1821] dark:text-[#efa73f]" dir="ltr">
                  {fmtNum(analysis.quality_score, 1)} / 100
                </span>
              </div>

              <div className="space-y-2.5">
                {(qm?.components || []).map((comp) => (
                  <div key={comp.key}>
                    <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                      <span>{comp.label}</span>
                      <span dir="ltr">{fmtNum(comp.score, 1)} / 100</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          comp.score >= 75 ? 'bg-emerald-500' : comp.score >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, comp.score))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {cal && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#fae8ce]/40 p-3 text-[11px] dark:bg-slate-800/60">
                  <div>شیء مرجع: <b>{cal.reference_name}</b></div>
                  <div>مقیاس: <b dir="ltr">{cal.mm_per_pixel ? `${cal.mm_per_pixel.toFixed(3)} mm/px` : '—'}</b></div>
                  <div>تشخیص مرجع: <b>{cal.detection_method === 'auto_ai' ? 'خودکار' : cal.detection_method === 'manual_fallback' ? 'دستی' : 'ناموفق'}</b></div>
                  <div>پهنای مرجع: <b dir="ltr">{fmtNum(cal.pixel_span, 0)} px</b></div>
                  <div>اعوجاج پرسپکتیو: <b className={riskLabelFa(cal.perspective_distortion_risk).cls}>{riskLabelFa(cal.perspective_distortion_risk).text}</b></div>
                  <div>اختلاف عمق: <b className={riskLabelFa(cal.depth_difference_risk).cls}>{riskLabelFa(cal.depth_difference_risk).text}</b></div>
                </div>
              )}

              {qm?.warnings?.length ? (
                <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  <div className="flex items-center gap-1.5 font-extrabold">
                    <AlertTriangle className="h-4 w-4 text-amber-600" /> هشدارهای کالیبراسیون
                  </div>
                  {qm.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-black text-[#0f1821] dark:text-white">
                قطعات شناسایی‌شده ({fmtNum(filteredFragments.length, 0)})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    className="input !h-8 !pr-8 text-xs"
                    placeholder="جستجو..."
                    value={fragSearch}
                    onChange={(e) => setFragSearch(e.target.value)}
                  />
                </div>
                <select
                  className="input !h-8 !w-auto text-xs"
                  value={fragClassFilter}
                  onChange={(e) => setFragClassFilter(e.target.value)}
                >
                  <option value="">همه کلاس‌ها</option>
                  <option value="oversize">بیش‌ازحد مجاز</option>
                  <option value="coarse">درشت‌دانه</option>
                  <option value="medium">متوسط</option>
                  <option value="fine">ریزدانه</option>
                </select>
                <select
                  className="input !h-8 !w-auto text-xs"
                  value={fragSort}
                  onChange={(e) => setFragSort(e.target.value as any)}
                >
                  <option value="size_desc">بزرگ‌ترین قطر</option>
                  <option value="size_asc">کوچک‌ترین قطر</option>
                  <option value="index">شماره قطعه</option>
                  <option value="conf_desc">بیشترین دقت</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="px-3 py-2">شناسه</th>
                    <th className="px-3 py-2">قطر معادل (mm)</th>
                    <th className="px-3 py-2">محور بزرگ (mm)</th>
                    <th className="px-3 py-2">محور کوچک (mm)</th>
                    <th className="px-3 py-2">مساحت (cm²)</th>
                    <th className="px-3 py-2">کلاس ابعادی</th>
                    <th className="px-3 py-2">دقت</th>
                    <th className="px-3 py-2">وضعیت هندسی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
                  {filteredFragments.slice(0, 120).map((f) => (
                    <tr key={f.id} className="hover:bg-[#fae8ce]/25 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono font-bold" dir="ltr">#{f.fragment_index}</td>
                      <td className="px-3 py-2 font-black tabular-nums" dir="ltr">{fmtNum(f.equivalent_diameter_mm)}</td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(f.major_axis_mm)}</td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(f.minor_axis_mm)}</td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(f.area_cm2)}</td>
                      <td className="px-3 py-2"><StatusBadge status={f.size_class} label={f.size_class_label} /></td>
                      <td className="px-3 py-2 tabular-nums" dir="ltr">{Math.round(f.confidence * 100)}%</td>
                      <td className="px-3 py-2 text-[11px] text-slate-500">
                        {f.is_partially_occluded ? 'انسداد جزئی' : 'کامل'}
                        {f.touches_border ? ' · لبه کادر' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* مودال بزرگ‌نمایی فقط‌خواندنی (Read-Only Lightbox با زوم) */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 text-white">
              <span className="text-xs font-extrabold">{lightbox.title}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLightbox((prev) => prev && { ...prev, zoom: Math.max(0.5, prev.zoom - 0.25) })}
                  className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="w-12 text-center font-mono text-xs">{Math.round(lightbox.zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setLightbox((prev) => prev && { ...prev, zoom: Math.min(3, prev.zoom + 0.25) })}
                  className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setLightbox(null)} className="rounded-lg bg-rose-600 p-1.5 hover:bg-rose-500">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 text-center">
              <img
                src={lightbox.src}
                alt={lightbox.title}
                style={{ transform: `scale(${lightbox.zoom})`, transformOrigin: 'top center' }}
                className="mx-auto max-w-full transition-transform"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
