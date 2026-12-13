import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FlaskConical,
  Info,
  Layers,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  createCoreRecoveryRecord,
  createRqdMeasurement,
  deleteCoreImage,
  deleteCoreRecoveryRecord,
  deleteRqdMeasurement,
  getExplorationCoreAnalytics,
  listCoreImages,
  listCoreRecoveryRecords,
  listRqdMeasurements,
  reviewCoreRecoveryRecord,
  reviewRqdMeasurement,
  uploadCoreImage,
} from '../../../api/explorationDrilling'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import Modal from '../../../components/ui/Modal'
import { EmptyState, ErrorBanner, Loading } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import { todayISO } from '../../../utils'
import type {
  CoreImage,
  CoreRecoveryRecord,
  DrillingFilterState,
  ExplorationBootstrap,
  RQDMeasurement,
} from '../types'
import { DataOriginTag, DrillingFilterBar, KpiCard, StatusBadge, fmtNum } from './SharedUi'

type CoreSub = 'cr' | 'rqd' | 'images' | 'charts'

export default function CoreRqdSection({
  tabId,
  bootstrap,
  filters,
  onFiltersChange,
}: {
  tabId: number
  bootstrap: ExplorationBootstrap
  filters: DrillingFilterState
  onFiltersChange: (next: DrillingFilterState) => void
}) {
  const { notify } = useToast()
  const caps = bootstrap.capabilities

  const [sub, setSub] = useState<CoreSub>('cr')
  const [analytics, setAnalytics] = useState<any>(null)
  const [crList, setCrList] = useState<CoreRecoveryRecord[]>([])
  const [rqdList, setRqdList] = useState<RQDMeasurement[]>([])
  const [images, setImages] = useState<CoreImage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [crModal, setCrModal] = useState(false)
  const [crForm, setCrForm] = useState({
    drill_hole: '',
    run_number: '',
    box_number: '',
    depth_from: '0',
    depth_to: '3',
    recovered_core_length: '2.7',
    lithology: '',
    alteration_notes: '',
  })

  const [rqdModal, setRqdModal] = useState(false)
  const [rqdForm, setRqdForm] = useState({
    drill_hole: '',
    depth_from: '0',
    depth_to: '3',
    total_run_length: '3',
    pieces_csv: '18, 25, 12, 7, 34, 15',
    qualifying_pieces_sum_m: '',
    natural_fracture_count: '',
    drilling_induced_fracture_count: '',
    measurement_method: 'manual_tape',
    review_notes: '',
  })

  const [imgModal, setImgModal] = useState(false)
  const [imgFile, setImgFile] = useState<File | null>(null)
  const [imgForm, setImgForm] = useState({
    drill_hole: '',
    box_number: '',
    depth_from: '0',
    depth_to: '3',
    captured_at: todayISO(),
    scale_reference_present: false,
    scale_mm_per_pixel: '',
    core_arrangement: 'standard_rows',
    image_quality: 'good',
    fracture_distinction_verified: false,
    notes: '',
  })

  const [reviewModal, setReviewModal] = useState<{ kind: 'cr' | 'rqd'; id: number; current: number } | null>(null)
  const [reviewOverride, setReviewOverride] = useState('')
  const [reviewNotes, setReviewNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const f = { project: filters.project, drill_hole: filters.drill_hole }
      const [ana, crs, rqds, imgs] = await Promise.all([
        getExplorationCoreAnalytics(tabId, f),
        listCoreRecoveryRecords(tabId, f),
        listRqdMeasurements(tabId, f),
        listCoreImages(tabId, f),
      ])
      setAnalytics(ana)
      setCrList(crs)
      setRqdList(rqds)
      setImages(imgs)
    } catch (e: any) {
      setError(e?.message || 'خطا در بارگذاری داده‌های مغزه‌گیری و RQD')
    } finally {
      setLoading(false)
    }
  }, [tabId, filters.project, filters.drill_hole])

  useEffect(() => {
    load()
  }, [load])

  // پیش‌نمایش زنده محاسبه CR
  const liveCr = useMemo(() => {
    const interval = (Number(crForm.depth_to) || 0) - (Number(crForm.depth_from) || 0)
    const rec = Number(crForm.recovered_core_length) || 0
    return {
      interval: Math.max(0, interval),
      pct: interval > 0 ? (rec / interval) * 100 : 0,
    }
  }, [crForm])

  // پیش‌نمایش زنده محاسبه RQD از قطعات >= 10 سانتی‌متر
  const liveRqd = useMemo(() => {
    const parsed = rqdForm.pieces_csv
      .split(/[,،\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n > 0)
    const qualifying = parsed.filter((n) => n >= 10)
    const sumM = parsed.length > 0 ? qualifying.reduce((a, b) => a + b, 0) / 100 : Number(rqdForm.qualifying_pieces_sum_m) || 0
    const runLen = Number(rqdForm.total_run_length) || 0
    const pct = runLen > 0 ? Math.min(100, (sumM / runLen) * 100) : 0
    return { parsed, qualifyingCount: qualifying.length, sumM, pct }
  }, [rqdForm])

  const saveCr = async () => {
    if (!crForm.drill_hole) {
      notify('انتخاب گمانه الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createCoreRecoveryRecord({
        tab: tabId,
        drill_hole: Number(crForm.drill_hole),
        run_number: crForm.run_number,
        box_number: crForm.box_number,
        depth_from: Number(crForm.depth_from),
        depth_to: Number(crForm.depth_to),
        recovered_core_length: Number(crForm.recovered_core_length),
        lithology: crForm.lithology,
        alteration_notes: crForm.alteration_notes,
      })
      notify('رکورد مغزه‌گیری ثبت شد')
      setCrModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveRqd = async () => {
    if (!rqdForm.drill_hole) {
      notify('انتخاب گمانه الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      await createRqdMeasurement({
        tab: tabId,
        drill_hole: Number(rqdForm.drill_hole),
        depth_from: Number(rqdForm.depth_from),
        depth_to: Number(rqdForm.depth_to),
        total_run_length: Number(rqdForm.total_run_length),
        intact_pieces_cm: liveRqd.parsed,
        qualifying_pieces_sum_m: Number(liveRqd.sumM.toFixed(3)),
        natural_fracture_count: rqdForm.natural_fracture_count !== '' ? Number(rqdForm.natural_fracture_count) : null,
        drilling_induced_fracture_count: rqdForm.drilling_induced_fracture_count !== '' ? Number(rqdForm.drilling_induced_fracture_count) : null,
        measurement_method: rqdForm.measurement_method,
        review_notes: rqdForm.review_notes,
      })
      notify('اندازه‌گیری RQD ثبت شد')
      setRqdModal(false)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const saveImage = async () => {
    if (!imgForm.drill_hole || !imgFile) {
      notify('انتخاب گمانه و فایل تصویر مغزه الزامی است', 'error')
      return
    }
    setSaving(true)
    try {
      const fd = new FormData()
      fd.append('tab', String(tabId))
      fd.append('drill_hole', imgForm.drill_hole)
      fd.append('image', imgFile)
      fd.append('box_number', imgForm.box_number)
      fd.append('depth_from', imgForm.depth_from)
      fd.append('depth_to', imgForm.depth_to)
      if (imgForm.captured_at) fd.append('captured_at', imgForm.captured_at)
      fd.append('scale_reference_present', String(imgForm.scale_reference_present))
      if (imgForm.scale_mm_per_pixel) fd.append('scale_mm_per_pixel', imgForm.scale_mm_per_pixel)
      fd.append('core_arrangement', imgForm.core_arrangement)
      fd.append('image_quality', imgForm.image_quality)
      fd.append('fracture_distinction_verified', String(imgForm.fracture_distinction_verified))
      fd.append('notes', imgForm.notes)
      await uploadCoreImage(fd)
      notify('تصویر مغزه بارگذاری شد')
      setImgModal(false)
      setImgFile(null)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const submitReview = async () => {
    if (!reviewModal) return
    setSaving(true)
    try {
      if (reviewModal.kind === 'cr') {
        await reviewCoreRecoveryRecord(reviewModal.id, {
          override_cr_pct: reviewOverride !== '' ? Number(reviewOverride) : null,
          review_notes: reviewNotes,
        })
      } else {
        await reviewRqdMeasurement(reviewModal.id, {
          override_rqd_pct: reviewOverride !== '' ? Number(reviewOverride) : null,
          review_notes: reviewNotes,
        })
      }
      notify('بازبینی مهندسی ثبت شد')
      setReviewModal(null)
      await load()
    } catch (e: any) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const sum = analytics?.summary

  return (
    <div className="space-y-5">
      <DrillingFilterBar
        bootstrap={bootstrap}
        filters={filters}
        onChange={onFiltersChange}
        showGranularity={false}
        showShift={false}
        showDateRange={false}
      />

      {/* یادداشت شفاف مهندسی درباره پردازش تصویر خودکار RQD */}
      <div className="flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50/80 p-3.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
        <div>
          <span className="font-extrabold">یادداشت فنی پردازش تصویر مغزه و RQD: </span>
          الگوریتم بینایی ماشین (CV) تشخیص خودکار شکستگی‌های طبیعی از شکستگی‌های ناشی از حفاری در این نسخه نصب نیست؛ بنابراین هیچ عدد RQD خودکار/جعلی از روی عکس ساده تولید نمی‌شود.
          آپلود و آرشیو تصاویر جعبه‌مغزه، ثبت کالیبراسیون مقیاس، ارزیابی کیفیت تصویر، ثبت دقیق CR و اندازه‌گیری قطعه‌به‌قطعه RQD (قطعات ۱۰ سانتی‌متر و بزرگ‌تر) و بازبینی/اصلاح مهندسی به‌طور کامل فعال است.
        </div>
      </div>

      {sum && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <KpiCard label="میانگین وزنی CR" value={sum.avg_cr_pct !== null ? `${fmtNum(sum.avg_cr_pct)}٪` : '—'} tone="emerald" />
          <KpiCard label="میانگین وزنی RQD" value={sum.avg_rqd_pct !== null ? `${fmtNum(sum.avg_rqd_pct)}٪` : '—'} sub={sum.rqd_quality_class} tone="sky" />
          <KpiCard label="رکوردهای CR" value={fmtNum(sum.cr_records_count, 0)} />
          <KpiCard label="اندازه‌گیری‌های RQD" value={fmtNum(sum.rqd_measurements_count, 0)} />
          <KpiCard label="تصاویر مغزه" value={fmtNum(sum.core_images_count, 0)} sub={`در انتظار بازبینی: ${fmtNum(sum.pending_review_count, 0)}`} tone="violet" />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tab-pill-bar">
          <button className={`tab-pill ${sub === 'cr' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('cr')}>
            <Layers className="h-4 w-4" /> بازیابی مغزه CR ({crList.length})
          </button>
          <button className={`tab-pill ${sub === 'rqd' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('rqd')}>
            <FlaskConical className="h-4 w-4" /> شاخص RQD ({rqdList.length})
          </button>
          <button className={`tab-pill ${sub === 'images' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('images')}>
            <Camera className="h-4 w-4" /> تصاویر جعبه‌مغزه ({images.length})
          </button>
          <button className={`tab-pill ${sub === 'charts' ? 'tab-pill-active' : 'tab-pill-idle'}`} onClick={() => setSub('charts')}>
            نمودار عمقی و مقایسه گمانه‌ها
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {caps.can_create && (
            <>
              <button
                type="button"
                className="btn-primary text-xs"
                disabled={bootstrap.drill_holes.length === 0}
                onClick={() => {
                  setCrForm((p) => ({ ...p, drill_hole: p.drill_hole || String(bootstrap.drill_holes[0]?.id || '') }))
                  setCrModal(true)
                }}
              >
                <Plus className="h-4 w-4" /> ثبت CR
              </button>
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={bootstrap.drill_holes.length === 0}
                onClick={() => {
                  setRqdForm((p) => ({ ...p, drill_hole: p.drill_hole || String(bootstrap.drill_holes[0]?.id || '') }))
                  setRqdModal(true)
                }}
              >
                <Plus className="h-4 w-4" /> ثبت RQD
              </button>
              <button
                type="button"
                className="btn-ghost text-xs"
                disabled={bootstrap.drill_holes.length === 0}
                onClick={() => {
                  setImgForm((p) => ({ ...p, drill_hole: p.drill_hole || String(bootstrap.drill_holes[0]?.id || '') }))
                  setImgModal(true)
                }}
              >
                <Upload className="h-4 w-4" /> بارگذاری عکس مغزه
              </button>
            </>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading && !analytics ? <Loading label="در حال بارگذاری داده‌های مغزه..." /> : null}

      {/* ── جدول CR ── */}
      {sub === 'cr' && (
        <div className="card p-4">
          {crList.length === 0 ? (
            <EmptyState title="رکورد مغزه‌گیری (CR) ثبت نشده است" description="برای هر بازه عمقی گمانه، طول حفاری‌شده و طول مغزه بازیابی‌شده را ثبت کنید." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-2.5 py-2">گمانه / ران</th>
                    <th className="px-2.5 py-2">بازه عمقی (متر)</th>
                    <th className="px-2.5 py-2">طول بازه</th>
                    <th className="px-2.5 py-2">مغزه بازیابی‌شده</th>
                    <th className="px-2.5 py-2">CR مؤثر</th>
                    <th className="px-2.5 py-2">سنگ‌شناسی</th>
                    <th className="px-2.5 py-2">بازبینی</th>
                    <th className="px-2.5 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {crList.map((c) => (
                    <tr key={c.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                      <td className="px-2.5 py-2 font-mono font-bold" dir="ltr">
                        {c.drill_hole_code} {c.box_number ? `· Box ${c.box_number}` : ''}
                      </td>
                      <td className="px-2.5 py-2 tabular-nums" dir="ltr">{fmtNum(c.depth_from)} - {fmtNum(c.depth_to)}</td>
                      <td className="px-2.5 py-2 tabular-nums">{fmtNum(c.drilled_interval_length)} م</td>
                      <td className="px-2.5 py-2 tabular-nums">{fmtNum(c.recovered_core_length)} م</td>
                      <td className="px-2.5 py-2 tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                        {fmtNum(c.effective_cr_pct)}٪
                        {c.override_cr_pct != null && <span className="mr-1 text-[10px] text-violet-600">(اصلاح‌شده)</span>}
                      </td>
                      <td className="px-2.5 py-2">{c.lithology || '—'}</td>
                      <td className="px-2.5 py-2"><StatusBadge status={c.review_status} label={c.review_status_display} /></td>
                      <td className="px-2.5 py-2">
                        <div className="flex gap-1">
                          {caps.can_review_core && (
                            <button
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              title="بازبینی / اصلاح کارشناسی"
                              onClick={() => {
                                setReviewModal({ kind: 'cr', id: c.id, current: c.effective_cr_pct })
                                setReviewOverride(c.override_cr_pct != null ? String(c.override_cr_pct) : '')
                                setReviewNotes(c.review_notes || '')
                              }}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                          )}
                          {caps.can_delete && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف؟')) return; await deleteCoreRecoveryRecord(c.id); load() }}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── جدول RQD ── */}
      {sub === 'rqd' && (
        <div className="card p-4">
          {rqdList.length === 0 ? (
            <EmptyState title="اندازه‌گیری RQD ثبت نشده است" description="طول قطعات سالم (۱۰ سانتی‌متر و بیشتر) را ثبت کنید تا RQD و کلاس کیفی سنگ محاسبه شود." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-right text-slate-500 dark:border-slate-800">
                    <th className="px-2.5 py-2">گمانه</th>
                    <th className="px-2.5 py-2">بازه عمقی</th>
                    <th className="px-2.5 py-2">طول ران</th>
                    <th className="px-2.5 py-2">جمع قطعات ≥۱۰cm</th>
                    <th className="px-2.5 py-2">RQD مؤثر</th>
                    <th className="px-2.5 py-2">کلاس کیفی</th>
                    <th className="px-2.5 py-2">شکستگی (طبیعی / حفاری)</th>
                    <th className="px-2.5 py-2">بازبینی</th>
                    <th className="px-2.5 py-2">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {rqdList.map((m) => (
                    <tr key={m.id} className="border-b border-[#e4ddd2]/60 dark:border-slate-800/60">
                      <td className="px-2.5 py-2 font-mono font-bold" dir="ltr">{m.drill_hole_code}</td>
                      <td className="px-2.5 py-2 tabular-nums" dir="ltr">{fmtNum(m.depth_from)} - {fmtNum(m.depth_to)} m</td>
                      <td className="px-2.5 py-2 tabular-nums">{fmtNum(m.total_run_length)} م</td>
                      <td className="px-2.5 py-2 tabular-nums">{fmtNum(m.qualifying_pieces_sum_m, 3)} م ({m.qualifying_pieces_count} قطعه)</td>
                      <td className="px-2.5 py-2 tabular-nums font-extrabold text-sky-700 dark:text-sky-400">{fmtNum(m.effective_rqd_pct)}٪</td>
                      <td className="px-2.5 py-2 font-bold">{m.quality_class}</td>
                      <td className="px-2.5 py-2 tabular-nums">{m.natural_fracture_count ?? '—'} / {m.drilling_induced_fracture_count ?? '—'}</td>
                      <td className="px-2.5 py-2"><StatusBadge status={m.review_status} label={m.review_status_display} /></td>
                      <td className="px-2.5 py-2">
                        <div className="flex gap-1">
                          {caps.can_review_core && (
                            <button
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              title="بازبینی / اصلاح RQD"
                              onClick={() => {
                                setReviewModal({ kind: 'rqd', id: m.id, current: m.effective_rqd_pct })
                                setReviewOverride(m.override_rqd_pct != null ? String(m.override_rqd_pct) : '')
                                setReviewNotes(m.review_notes || '')
                              }}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                          )}
                          {caps.can_delete && (
                            <button className="rounded p-1 text-rose-600 hover:bg-rose-50" onClick={async () => { if (!confirm('حذف؟')) return; await deleteRqdMeasurement(m.id); load() }}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── گالری تصاویر مغزه ── */}
      {sub === 'images' && (
        <div>
          {images.length === 0 ? (
            <EmptyState title="تصویر مغزه‌ای بارگذاری نشده است" description="تصاویر جعبه‌مغزه را همراه با گمانه، بازه عمقی و اطلاعات کالیبراسیون مقیاس بارگذاری کنید." />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {images.map((im) => (
                <div key={im.id} className="card overflow-hidden flex flex-col">
                  {im.image_url && (
                    <a href={im.image_url} target="_blank" rel="noreferrer" className="block h-44 bg-slate-900 overflow-hidden">
                      <img src={im.image_url} alt={im.drill_hole_code} className="h-full w-full object-cover transition hover:scale-105" />
                    </a>
                  )}
                  <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-extrabold" dir="ltr">{im.drill_hole_code} · [{fmtNum(im.depth_from)}-{fmtNum(im.depth_to)}m]</span>
                        {im.box_number && <span className="chip">جعبه {im.box_number}</span>}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        کیفیت: <b>{im.image_quality_display}</b> · آرایش: <b>{im.core_arrangement_display}</b>
                      </div>
                      {im.image_width_px && im.image_height_px && (
                        <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                          {im.image_width_px}×{im.image_height_px} px {im.scale_mm_per_pixel ? `· ${im.scale_mm_per_pixel} mm/px` : ''}
                        </div>
                      )}
                      <div className="text-[11px] text-sky-700 dark:text-sky-300 font-bold">{im.cv_analysis_status_display}</div>
                      {im.rqd_readiness_warnings?.length > 0 && (
                        <div className="mt-1.5 rounded-lg bg-amber-50 p-2 text-[10px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-0.5">
                          <div className="flex items-center gap-1 font-bold"><AlertTriangle className="h-3 w-3" /> نکات پیش‌نیاز تحلیل تصویر:</div>
                          {im.rqd_readiness_warnings.map((w, i) => <div key={i}>• {w}</div>)}
                        </div>
                      )}
                    </div>
                    {caps.can_delete && (
                      <div className="pt-2 text-left">
                        <button className="text-rose-600 text-[11px] font-bold hover:underline" onClick={async () => { if (!confirm('حذف تصویر؟')) return; await deleteCoreImage(im.id); load() }}>
                          حذف تصویر
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── نمودارهای عمقی و مقایسه گمانه‌ها ── */}
      {sub === 'charts' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">تغییرات CR و RQD در امتداد عمق گمانه</h3>
            {analytics?.depth_profile?.length ? (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.depth_profile}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="depth_label" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 110]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="cr_pct" name="CR (%)" stroke="#10b981" strokeWidth={2.5} connectNulls />
                    <Line type="monotone" dataKey="rqd_pct" name="RQD (%)" stroke="#0ea5e9" strokeWidth={2.5} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState title="داده‌ای برای نمودار عمقی وجود ندارد" />
            )}
          </div>

          <div className="card p-4">
            <h3 className="mb-3 text-sm font-extrabold">مقایسه کیفیت مغزه بین گمانه‌ها</h3>
            {analytics?.hole_comparison?.length ? (
              <div className="h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.hole_comparison}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="hole_code" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 110]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="avg_cr_pct" name="میانگین CR (%)" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="avg_rqd_pct" name="میانگین RQD (%)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState title="داده‌ای برای مقایسه گمانه‌ها وجود ندارد" />
            )}
          </div>
        </div>
      )}

      {/* مودال ثبت CR */}
      <Modal
        open={crModal}
        onClose={() => setCrModal(false)}
        title="ثبت رکورد مغزه‌گیری (Core Recovery)"
        size="lg"
        footer={<><button className="btn-ghost" onClick={() => setCrModal(false)}>انصراف</button><button className="btn-primary" onClick={saveCr} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="label">گمانه *</label>
              <select className="input" value={crForm.drill_hole} onChange={(e) => setCrForm({ ...crForm, drill_hole: e.target.value })}>
                <option value="">انتخاب گمانه</option>
                {bootstrap.drill_holes.map((h) => <option key={h.id} value={h.id}>{h.hole_code}</option>)}
              </select>
            </div>
            <div><label className="label">شماره ران</label><input className="input" value={crForm.run_number} onChange={(e) => setCrForm({ ...crForm, run_number: e.target.value })} /></div>
            <div><label className="label">شماره جعبه</label><input className="input" value={crForm.box_number} onChange={(e) => setCrForm({ ...crForm, box_number: e.target.value })} /></div>
            <div><label className="label">از عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={crForm.depth_from} onChange={(e) => setCrForm({ ...crForm, depth_from: e.target.value })} /></div>
            <div><label className="label">تا عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={crForm.depth_to} onChange={(e) => setCrForm({ ...crForm, depth_to: e.target.value })} /></div>
            <div><label className="label">طول مغزه بازیابی‌شده (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={crForm.recovered_core_length} onChange={(e) => setCrForm({ ...crForm, recovered_core_length: e.target.value })} /></div>
            <div className="sm:col-span-3"><label className="label">سنگ‌شناسی (Lithology)</label><input className="input" value={crForm.lithology} onChange={(e) => setCrForm({ ...crForm, lithology: e.target.value })} /></div>
          </div>
          <div className="surface-warm p-3 flex items-center justify-between text-xs">
            <DataOriginTag kind="calculated" />
            <span>طول بازه: <b>{fmtNum(liveCr.interval)} م</b> · CR محاسبه‌شده: <b className="text-emerald-700 text-sm">{fmtNum(liveCr.pct)}٪</b></span>
          </div>
        </div>
      </Modal>

      {/* مودال ثبت RQD */}
      <Modal
        open={rqdModal}
        onClose={() => setRqdModal(false)}
        title="ثبت اندازه‌گیری RQD (قطعات سالم ≥ ۱۰ سانتی‌متر)"
        size="lg"
        footer={<><button className="btn-ghost" onClick={() => setRqdModal(false)}>انصراف</button><button className="btn-primary" onClick={saveRqd} disabled={saving}><Save className="h-4 w-4" /> ذخیره</button></>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">گمانه *</label>
              <select className="input" value={rqdForm.drill_hole} onChange={(e) => setRqdForm({ ...rqdForm, drill_hole: e.target.value })}>
                <option value="">انتخاب گمانه</option>
                {bootstrap.drill_holes.map((h) => <option key={h.id} value={h.id}>{h.hole_code}</option>)}
              </select>
            </div>
            <div>
              <label className="label">روش اندازه‌گیری</label>
              <select className="input" value={rqdForm.measurement_method} onChange={(e) => setRqdForm({ ...rqdForm, measurement_method: e.target.value })}>
                {bootstrap.choices.rqd_methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div><label className="label">از عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={rqdForm.depth_from} onChange={(e) => setRqdForm({ ...rqdForm, depth_from: e.target.value })} /></div>
            <div><label className="label">تا عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={rqdForm.depth_to} onChange={(e) => setRqdForm({ ...rqdForm, depth_to: e.target.value })} /></div>
            <div><label className="label">طول کل ران (متر) *</label><input type="number" step="0.01" min="0.01" className="input" dir="ltr" value={rqdForm.total_run_length} onChange={(e) => setRqdForm({ ...rqdForm, total_run_length: e.target.value })} /></div>
            <div><label className="label">یا جمع مستقیم قطعات ≥۱۰cm (متر)</label><input type="number" step="0.001" min="0" className="input" dir="ltr" value={rqdForm.qualifying_pieces_sum_m} onChange={(e) => setRqdForm({ ...rqdForm, qualifying_pieces_sum_m: e.target.value })} placeholder="در صورت خالی بودن لیست قطعات" /></div>
            <div className="sm:col-span-2">
              <label className="label">طول قطعات مغزه به سانتی‌متر (جداشده با کاما — قطعات زیر ۱۰cm خودکار حذف می‌شوند)</label>
              <input className="input font-mono" dir="ltr" value={rqdForm.pieces_csv} onChange={(e) => setRqdForm({ ...rqdForm, pieces_csv: e.target.value })} placeholder="18, 25, 12, 7, 34" />
            </div>
            <div><label className="label">تعداد شکستگی طبیعی</label><input type="number" min="0" className="input" dir="ltr" value={rqdForm.natural_fracture_count} onChange={(e) => setRqdForm({ ...rqdForm, natural_fracture_count: e.target.value })} /></div>
            <div><label className="label">تعداد شکستگی ناشی از حفاری</label><input type="number" min="0" className="input" dir="ltr" value={rqdForm.drilling_induced_fracture_count} onChange={(e) => setRqdForm({ ...rqdForm, drilling_induced_fracture_count: e.target.value })} /></div>
          </div>
          <div className="surface-warm p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <DataOriginTag kind="calculated" />
            <span>قطعات واجد شرایط (≥۱۰cm): <b>{liveRqd.qualifyingCount}</b> · مجموع: <b>{fmtNum(liveRqd.sumM, 3)} م</b> · RQD: <b className="text-sky-700 text-sm">{fmtNum(liveRqd.pct)}٪</b></span>
          </div>
        </div>
      </Modal>

      {/* مودال بارگذاری تصویر مغزه */}
      <Modal
        open={imgModal}
        onClose={() => setImgModal(false)}
        title="بارگذاری تصویر جعبه‌مغزه و متادیتای فنی"
        size="lg"
        footer={<><button className="btn-ghost" onClick={() => setImgModal(false)}>انصراف</button><button className="btn-primary" onClick={saveImage} disabled={saving}><Upload className="h-4 w-4" /> بارگذاری</button></>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">گمانه *</label>
            <select className="input" value={imgForm.drill_hole} onChange={(e) => setImgForm({ ...imgForm, drill_hole: e.target.value })}>
              <option value="">انتخاب گمانه</option>
              {bootstrap.drill_holes.map((h) => <option key={h.id} value={h.id}>{h.hole_code}</option>)}
            </select>
          </div>
          <div>
            <label className="label">فایل تصویر مغزه *</label>
            <input type="file" accept="image/*" className="input pt-1.5" onChange={(e) => setImgFile(e.target.files?.[0] || null)} />
          </div>
          <div><label className="label">از عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={imgForm.depth_from} onChange={(e) => setImgForm({ ...imgForm, depth_from: e.target.value })} /></div>
          <div><label className="label">تا عمق (متر) *</label><input type="number" step="0.01" min="0" className="input" dir="ltr" value={imgForm.depth_to} onChange={(e) => setImgForm({ ...imgForm, depth_to: e.target.value })} /></div>
          <div><label className="label">شماره جعبه</label><input className="input" value={imgForm.box_number} onChange={(e) => setImgForm({ ...imgForm, box_number: e.target.value })} /></div>
          <div><label className="label">تاریخ عکسبرداری</label><JalaliDateInput value={imgForm.captured_at} onChange={(iso) => setImgForm({ ...imgForm, captured_at: iso })} /></div>
          <div>
            <label className="label">آرایش مغزه در تصویر</label>
            <select className="input" value={imgForm.core_arrangement} onChange={(e) => setImgForm({ ...imgForm, core_arrangement: e.target.value })}>
              {bootstrap.choices.core_arrangements.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">کیفیت فنی تصویر</label>
            <select className="input" value={imgForm.image_quality} onChange={(e) => setImgForm({ ...imgForm, image_quality: e.target.value })}>
              {bootstrap.choices.image_qualities.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">مقیاس کالیبره‌شده (mm/pixel — اختیاری)</label>
            <input type="number" step="0.0001" min="0" className="input" dir="ltr" value={imgForm.scale_mm_per_pixel} onChange={(e) => setImgForm({ ...imgForm, scale_mm_per_pixel: e.target.value })} />
          </div>
          <div className="space-y-2 pt-4">
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={imgForm.scale_reference_present} onChange={(e) => setImgForm({ ...imgForm, scale_reference_present: e.target.checked })} /> خط‌کش / مقیاس مرجع در تصویر وجود دارد</label>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={imgForm.fracture_distinction_verified} onChange={(e) => setImgForm({ ...imgForm, fracture_distinction_verified: e.target.checked })} /> تفکیک شکستگی طبیعی از حفاری بررسی شده</label>
          </div>
        </div>
      </Modal>

      {/* مودال بازبینی و اصلاح CR / RQD */}
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={reviewModal?.kind === 'cr' ? 'بازبینی و اصلاح کارشناسی CR' : 'بازبینی و اصلاح کارشناسی RQD'}
        footer={<><button className="btn-ghost" onClick={() => setReviewModal(null)}>انصراف</button><button className="btn-primary" onClick={submitReview} disabled={saving}><Save className="h-4 w-4" /> ثبت بازبینی</button></>}
      >
        <div className="space-y-3">
          <div className="text-xs text-slate-500">مقدار فعلی: <b className="text-slate-900 dark:text-white">{fmtNum(reviewModal?.current)}٪</b></div>
          <div>
            <label className="label">مقدار اصلاح‌شده (٪) — خالی بگذارید اگر صرفاً تأیید می‌کنید</label>
            <input type="number" step="0.01" min="0" max={reviewModal?.kind === 'cr' ? 120 : 100} className="input" dir="ltr" value={reviewOverride} onChange={(e) => setReviewOverride(e.target.value)} />
          </div>
          <div>
            <label className="label">یادداشت کارشناسی</label>
            <textarea className="input min-h-[70px]" value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  )
}
