import { useRef, useState, type MouseEvent } from 'react'
import {
  Cpu,
  Crosshair,
  ImagePlus,
  RefreshCw,
  Ruler,
  Trash2,
  Upload,
} from 'lucide-react'
import { createBlastAnalysis, refreshBlastModelsCatalog } from '../../../api/blastOptimization'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import { useToast } from '../../../components/ui/Toast'
import type { BlastBootstrap, FragmentationAnalysisDetail, VisionModelOption } from '../types'

function todayIso(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function mmToUnit(mm: number, unit: 'mm' | 'cm' | 'm'): string {
  if (unit === 'cm') return String(Number((mm / 10).toFixed(2)))
  if (unit === 'm') return String(Number((mm / 1000).toFixed(4)))
  return String(Number(mm.toFixed(1)))
}

export default function NewAnalysisSection({
  tabId,
  bootstrap,
  onCreated,
}: {
  tabId: number
  bootstrap: BlastBootstrap
  onCreated: (analysis: FragmentationAnalysisDetail) => void
}) {
  const { notify } = useToast()
  const defaultRef = bootstrap.reference_objects[0] || null
  const defaultCrusher = bootstrap.crusher_profiles.find((c) => c.is_default) || bootstrap.crusher_profiles[0] || null

  const [avalaiModels, setAvalaiModels] = useState<VisionModelOption[]>(bootstrap.ai_config.models_catalog || [])
  const [geminiModels, setGeminiModels] = useState<VisionModelOption[]>(bootstrap.ai_config.gemini_models_catalog || [])
  const [refreshingModels, setRefreshingModels] = useState(false)

  // فیلدهای اطلاعات تحلیل
  const [title, setTitle] = useState('')
  const [analysisDate, setAnalysisDate] = useState(todayIso())
  const [mineProject, setMineProject] = useState(bootstrap.tab.factory_name || '')
  const [bench, setBench] = useState('')
  const [blastCode, setBlastCode] = useState('')
  const [notes, setNotes] = useState('')

  // تصویر آپلودشده + کادر مرجع کنترلی (Fallback)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [manualBbox, setManualBbox] = useState<[number, number, number, number] | null>(null)
  const [drawingMode, setDrawingMode] = useState(false)
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [draftBox, setDraftBox] = useState<[number, number, number, number] | null>(null)
  const imgBoxRef = useRef<HTMLDivElement | null>(null)

  // شیء مرجع و کالیبراسیون
  const [refMode, setRefMode] = useState<'standard' | 'manual'>(defaultRef ? 'standard' : 'manual')
  const [refCatalogId, setRefCatalogId] = useState<string>(defaultRef ? String(defaultRef.id) : '')
  const [refName, setRefName] = useState(defaultRef ? defaultRef.name : '')
  const [refShape, setRefShape] = useState<'circle' | 'rectangle' | 'line'>(defaultRef ? defaultRef.shape : 'circle')
  const [refUnit, setRefUnit] = useState<'mm' | 'cm' | 'm'>(defaultRef ? defaultRef.default_unit : 'cm')
  const [refDimVal, setRefDimVal] = useState(
    defaultRef ? mmToUnit(defaultRef.width_mm, defaultRef.default_unit) : '24.2',
  )
  const [refHeightVal, setRefHeightVal] = useState(
    defaultRef?.height_mm ? mmToUnit(defaultRef.height_mm, defaultRef.default_unit) : '',
  )
  const [refNotes, setRefNotes] = useState('')

  // ارائه‌دهنده و مدل هوش مصنوعی، روش محاسبه و پروفیل سنگ‌شکن
  const [selectedProvider, setSelectedProvider] = useState<'avalai_vision' | 'gemini_direct'>(
    bootstrap.ai_config.provider === 'gemini_direct' ? 'gemini_direct' : 'avalai_vision',
  )
  const [selectedModel, setSelectedModel] = useState(
    bootstrap.ai_config.provider === 'gemini_direct'
      ? bootstrap.ai_config.gemini_direct_default_model || 'gemini-2.5-pro'
      : bootstrap.ai_config.default_model_id || 'gemini-2.5-pro',
  )
  const [customModelId, setCustomModelId] = useState('')
  const models = selectedProvider === 'gemini_direct' ? geminiModels : avalaiModels

  const handleSwitchProvider = (nextProv: 'avalai_vision' | 'gemini_direct') => {
    setSelectedProvider(nextProv)
    setCustomModelId('')
    const list = nextProv === 'gemini_direct' ? geminiModels : avalaiModels
    if (list.length > 0) {
      setSelectedModel(list[0].id)
    }
  }
  const [methodology, setMethodology] = useState<'area_weighted_2d' | 'count_weighted_2d'>(
    bootstrap.ai_config.default_methodology || 'area_weighted_2d',
  )
  const [crusherId, setCrusherId] = useState<string>(defaultCrusher ? String(defaultCrusher.id) : '')
  const [submitting, setSubmitting] = useState(false)

  const handleSelectCatalog = (idStr: string) => {
    setRefCatalogId(idStr)
    const found = bootstrap.reference_objects.find((r) => String(r.id) === idStr)
    if (found) {
      setRefName(found.name)
      setRefShape(found.shape)
      setRefUnit(found.default_unit)
      setRefDimVal(mmToUnit(found.width_mm, found.default_unit))
      setRefHeightVal(found.height_mm ? mmToUnit(found.height_mm, found.default_unit) : '')
    }
  }

  const handleFileChange = (file: File | null) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('فقط فرمت‌های JPEG، PNG و WEBP مجاز هستند.', 'error')
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      notify('حجم تصویر نباید بیشتر از ۱۲ مگابایت باشد.', 'error')
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setImageFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setManualBbox(null)
    setDraftBox(null)
    if (!title.trim()) {
      const cleanName = file.name.replace(/\.[^.]+$/, '')
      setTitle(`آنالیز خردایش — ${cleanName}`)
    }
  }

  const getRelCoords = (e: MouseEvent<HTMLDivElement>) => {
    const el = imgBoxRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    return { x, y }
  }

  const onPointerDown = (e: MouseEvent<HTMLDivElement>) => {
    if (!drawingMode) return
    const pt = getRelCoords(e)
    if (!pt) return
    setDragStart(pt)
    setDraftBox([pt.x, pt.y, pt.x, pt.y])
  }

  const onPointerMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!drawingMode || !dragStart) return
    const pt = getRelCoords(e)
    if (!pt) return
    setDraftBox([
      Math.min(dragStart.x, pt.x),
      Math.min(dragStart.y, pt.y),
      Math.max(dragStart.x, pt.x),
      Math.max(dragStart.y, pt.y),
    ])
  }

  const onPointerUp = () => {
    if (!drawingMode || !dragStart || !draftBox) return
    setDragStart(null)
    if (draftBox[2] - draftBox[0] >= 0.015 && draftBox[3] - draftBox[1] >= 0.015) {
      setManualBbox(draftBox)
      setDrawingMode(false)
      notify('کادر مرجع ثبت شد.')
    } else {
      setDraftBox(null)
    }
  }

  const handleRefreshModels = async () => {
    setRefreshingModels(true)
    try {
      const res = await refreshBlastModelsCatalog(tabId, selectedProvider)
      if (selectedProvider === 'gemini_direct') {
        setGeminiModels(res.models || [])
      } else {
        setAvalaiModels(res.models || [])
      }
      const provName = selectedProvider === 'gemini_direct' ? 'Google Gemini' : 'AvalAI'
      if (res.live_fetched) {
        notify(`فهرست مدل‌های ${provName} بروزرسانی شد (${res.models.length}).`)
      } else {
        notify(`فهرست مدل‌های ${provName} بارگذاری شد.`, 'info')
      }
    } catch (e: any) {
      notify(e?.message || 'خطا در دریافت لیست مدل‌ها', 'error')
    } finally {
      setRefreshingModels(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!imageFile) {
      notify('تصویر توده سنگ را انتخاب کنید.', 'error')
      return
    }
    if (!title.trim()) {
      notify('عنوان تحلیل الزامی است.', 'error')
      return
    }
    const dimNum = Number(refDimVal)
    if (!dimNum || dimNum <= 0) {
      notify('ابعاد واقعی شیء مرجع باید عدد مثبت معتبر باشد.', 'error')
      return
    }
    const effectiveModel = customModelId.trim() || selectedModel

    const fd = new FormData()
    fd.append('title', title.trim())
    fd.append('analysis_date', analysisDate)
    fd.append('mine_project', mineProject.trim())
    fd.append('mining_area_bench', bench.trim())
    fd.append('blast_code', blastCode.trim())
    fd.append('notes', notes.trim())
    fd.append('original_image', imageFile)
    fd.append('reference_mode', refMode)
    if (refMode === 'standard' && refCatalogId) {
      fd.append('reference_catalog', refCatalogId)
    }
    fd.append('reference_name', refName.trim() || 'شیء مرجع')
    fd.append('reference_shape', refShape)
    fd.append('reference_dimension_value', String(dimNum))
    if (refShape === 'rectangle' && refHeightVal && Number(refHeightVal) > 0) {
      fd.append('reference_height_value', String(Number(refHeightVal)))
    }
    fd.append('reference_unit', refUnit)
    fd.append('reference_notes', refNotes.trim())
    if (manualBbox) {
      fd.append('manual_reference_bbox', JSON.stringify(manualBbox))
    }
    fd.append('selected_provider', selectedProvider)
    fd.append('selected_model_id', effectiveModel)
    fd.append('methodology', methodology)
    if (crusherId) {
      fd.append('crusher_profile', crusherId)
    }

    setSubmitting(true)
    try {
      const created = await createBlastAnalysis(tabId, fd)
      notify('تحلیل ثبت شد.')
      onCreated(created)
    } catch (err: any) {
      notify(err?.message || 'خطا در ثبت و ارسال تحلیل', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const activeBox = draftBox || manualBbox

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* ستون راست: آپلود تصویر */}
        <div className="space-y-4 lg:col-span-7">
          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImagePlus className="h-5 w-5 text-[#c92127]" />
                <h2 className="text-sm font-black text-[#0f1821] dark:text-white">
                  بارگذاری تصویر
                </h2>
              </div>
              {imageFile && (
                <button
                  type="button"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl)
                    setImageFile(null)
                    setPreviewUrl(null)
                    setManualBbox(null)
                    setDraftBox(null)
                  }}
                  className="btn-ghost !h-8 !px-2.5 text-xs text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" /> حذف تصویر
                </button>
              )}
            </div>

            {!previewUrl ? (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#d9ccb9] bg-[#fae8ce]/35 p-10 text-center transition hover:border-[#efa73f] hover:bg-[#fae8ce]/60 dark:border-slate-700 dark:bg-slate-800/40">
                <Upload className="mb-3 h-10 w-10 text-[#c92127]" />
                <span className="text-sm font-extrabold text-[#0f1821] dark:text-white">
                  انتخاب تصویر توده سنگ
                </span>
                <span className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  JPG، PNG، WEBP — حداکثر ۱۲ مگابایت
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                />
              </label>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fae8ce]/60 px-3 py-2 text-xs dark:bg-slate-800/70">
                  <div className="flex items-center gap-2 font-bold text-[#0f1821] dark:text-slate-200">
                    <Crosshair className="h-4 w-4 text-sky-600" />
                    <span>تعیین دستی شیء مرجع</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawingMode((v) => !v)}
                      className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                        drawingMode
                          ? 'bg-sky-600 text-white'
                          : 'border border-[#d9ccb9] bg-white text-[#0f1821] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      {drawingMode ? 'رسم کادر...' : manualBbox ? 'رسم مجدد' : 'رسم کادر مرجع'}
                    </button>
                    {manualBbox && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualBbox(null)
                          setDraftBox(null)
                        }}
                        className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        حذف کادر
                      </button>
                    )}
                  </div>
                </div>

                <div
                  ref={imgBoxRef}
                  onMouseDown={onPointerDown}
                  onMouseMove={onPointerMove}
                  onMouseUp={onPointerUp}
                  onMouseLeave={onPointerUp}
                  className={`relative overflow-hidden rounded-2xl border border-[#e4ddd2] bg-slate-950 select-none dark:border-slate-700 ${
                    drawingMode ? 'cursor-crosshair ring-2 ring-sky-500' : ''
                  }`}
                >
                  <img
                    src={previewUrl}
                    alt="تصویر توده سنگ"
                    draggable={false}
                    className="block max-h-[430px] w-full object-contain"
                  />
                  {activeBox && (
                    <div
                      className="pointer-events-none absolute border-2 border-sky-400 bg-sky-500/20 shadow-sm"
                      style={{
                        left: `${activeBox[0] * 100}%`,
                        top: `${activeBox[1] * 100}%`,
                        width: `${(activeBox[2] - activeBox[0]) * 100}%`,
                        height: `${(activeBox[3] - activeBox[1]) * 100}%`,
                      }}
                    >
                      <span className="absolute -top-6 right-0 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white whitespace-nowrap">
                        شیء مرجع
                      </span>
                    </div>
                  )}
                </div>

              </div>
            )}
          </div>

          {/* مشخصات انفجار */}
          <div className="card p-5 space-y-4">
            <h2 className="text-sm font-black text-[#0f1821] dark:text-white">مشخصات انفجار</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label">عنوان تحلیل *</label>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label">تاریخ تحلیل</label>
                <JalaliDateInput value={analysisDate} onChange={setAnalysisDate} />
              </div>
              <div>
                <label className="label">معدن / پروژه</label>
                <input
                  className="input"
                  value={mineProject}
                  onChange={(e) => setMineProject(e.target.value)}
                />
              </div>
              <div>
                <label className="label">پله / محدوده</label>
                <input
                  className="input"
                  value={bench}
                  onChange={(e) => setBench(e.target.value)}
                />
              </div>
              <div>
                <label className="label">کد آتشباری</label>
                <input
                  className="input"
                  value={blastCode}
                  onChange={(e) => setBlastCode(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">یادداشت</label>
                <textarea
                  className="input min-h-[68px]"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ستون چپ: مدل و کالیبراسیون */}
        <div className="space-y-4 lg:col-span-5">
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-5 w-5 text-[#c92127]" />
                <h2 className="text-sm font-black text-[#0f1821] dark:text-white">
                  سرویس و مدل هوش مصنوعی
                </h2>
              </div>
              <button
                type="button"
                disabled={refreshingModels}
                onClick={handleRefreshModels}
                className="btn-ghost !h-8 !px-2.5 text-[11px]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingModels ? 'animate-spin' : ''}`} /> بروزرسانی مدل‌ها
              </button>
            </div>

            <div>
              <label className="label">سرویس‌دهنده</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchProvider('avalai_vision')}
                  className={`rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                    selectedProvider === 'avalai_vision'
                      ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                      : 'border border-[#e4ddd2] bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  AvalAI
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchProvider('gemini_direct')}
                  className={`rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                    selectedProvider === 'gemini_direct'
                      ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                      : 'border border-[#e4ddd2] bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Google Gemini
                </button>
              </div>
            </div>

            <div>
              <label className="label">مدل</label>
              <select
                className="input"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label">شناسه دلخواه مدل</label>
              <input
                className="input font-mono text-xs"
                dir="ltr"
                value={customModelId}
                onChange={(e) => setCustomModelId(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label">پروفیل سنگ‌شکن</label>
                <select className="input" value={crusherId} onChange={(e) => setCrusherId(e.target.value)}>
                  {bootstrap.crusher_profiles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (≤ {c.max_acceptance_size_mm} mm)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">روش وزن‌دهی</label>
                <select
                  className="input"
                  value={methodology}
                  onChange={(e) => setMethodology(e.target.value as 'area_weighted_2d' | 'count_weighted_2d')}
                >
                  <option value="area_weighted_2d">وزن‌دهی مساحت سطحی</option>
                  <option value="count_weighted_2d">وزن‌دهی تعدادی</option>
                </select>
              </div>
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Ruler className="h-5 w-5 text-[#c92127]" />
              <h2 className="text-sm font-black text-[#0f1821] dark:text-white">
                شیء مرجع و کالیبراسیون
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRefMode('standard')}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                  refMode === 'standard'
                    ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                    : 'border border-[#e4ddd2] bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                اشیاء مرجع استاندارد
              </button>
              <button
                type="button"
                onClick={() => setRefMode('manual')}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                  refMode === 'manual'
                    ? 'bg-[#0f1821] text-white dark:bg-[#efa73f] dark:text-[#0f1821]'
                    : 'border border-[#e4ddd2] bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                تعریف دستی
              </button>
            </div>

            {refMode === 'standard' && (
              <div>
                <label className="label">شیء مرجع استاندارد</label>
                <select
                  className="input"
                  value={refCatalogId}
                  onChange={(e) => handleSelectCatalog(e.target.value)}
                >
                  {bootstrap.reference_objects.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.width_mm / 10} cm)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label">نام شیء مرجع *</label>
                <input
                  className="input"
                  value={refName}
                  onChange={(e) => setRefName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label">قطر / عرض *</label>
                <input
                  type="number"
                  step="any"
                  min="0.5"
                  className="input"
                  dir="ltr"
                  value={refDimVal}
                  onChange={(e) => setRefDimVal(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label">واحد</label>
                <select
                  className="input"
                  value={refUnit}
                  onChange={(e) => setRefUnit(e.target.value as 'mm' | 'cm' | 'm')}
                >
                  <option value="cm">سانتی‌متر (cm)</option>
                  <option value="mm">میلی‌متر (mm)</option>
                  <option value="m">متر (m)</option>
                </select>
              </div>
              <div>
                <label className="label">شکل هندسی</label>
                <select
                  className="input"
                  value={refShape}
                  onChange={(e) => setRefShape(e.target.value as 'circle' | 'rectangle' | 'line')}
                >
                  <option value="circle">دایره / کره</option>
                  <option value="rectangle">مستطیل / تابلو</option>
                  <option value="line">میله / خطی</option>
                </select>
              </div>
              {refShape === 'rectangle' && (
                <div>
                  <label className="label">ارتفاع ({refUnit})</label>
                  <input
                    type="number"
                    step="any"
                    min="0.5"
                    className="input"
                    dir="ltr"
                    value={refHeightVal}
                    onChange={(e) => setRefHeightVal(e.target.value)}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="label">توضیحات شیء مرجع</label>
                <input
                  className="input"
                  value={refNotes}
                  onChange={(e) => setRefNotes(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !imageFile}
              className="btn-primary w-full justify-center py-3 text-sm font-black"
            >
              {submitting ? 'در حال ارسال...' : 'شروع تحلیل'}
            </button>
          </div>
        </div>
      </div>
    </form>
  )
}
