import { useCallback, useEffect, useState } from 'react'
import {
  BrainCircuit,
  Cpu,
  Database,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Save,
  Sliders,
  Trash2,
} from 'lucide-react'
import {
  createCrusherProfile,
  createDatasetVersion,
  createReferenceObject,
  deleteCrusherProfile,
  deleteReferenceObject,
  deployModelVersion,
  listTrainingSamples,
  refreshBlastModelsCatalog,
  reviewTrainingSample,
  rollbackModelVersion,
  updateBlastAiSettings,
  updateLearningPolicy,
} from '../../../api/blastOptimization'
import { EmptyState } from '../../../components/ui/States'
import { useToast } from '../../../components/ui/Toast'
import type { BlastBootstrap, TrainingSampleRecord, VisionModelOption } from '../types'
import { StatusBadge, fmtNum } from './SharedUi'

export default function SettingsLearningSection({
  tabId,
  bootstrap,
  onReload,
}: {
  tabId: number
  bootstrap: BlastBootstrap
  onReload: () => void
}) {
  const { notify } = useToast()
  const canManage = bootstrap.capabilities.can_manage

  // ۱) تنظیمات هوش مصنوعی و مدل پیش‌فرض
  const [models, setModels] = useState<VisionModelOption[]>(bootstrap.ai_config.models_catalog || [])
  const [defaultModel, setDefaultModel] = useState(bootstrap.ai_config.default_model_id || 'gpt-4o-mini')
  const [aiProvider, setAiProvider] = useState(bootstrap.ai_config.provider || 'avalai_vision')
  const [defaultMethod, setDefaultMethod] = useState(bootstrap.ai_config.default_methodology || 'area_weighted_2d')
  const [extEndpoint, setExtEndpoint] = useState(bootstrap.ai_config.external_cv_endpoint || '')
  const [savingAi, setSavingAi] = useState(false)

  // ۲) فرم افزودن شیء مرجع
  const [refForm, setRefForm] = useState({
    code: '',
    name: '',
    shape: 'circle',
    width_mm: '250',
    height_mm: '',
    default_unit: 'cm',
    visual_cues: '',
  })

  // ۳) فرم افزودن پروفیل سنگ‌شکن
  const [crusherForm, setCrusherForm] = useState({
    name: '',
    crusher_type: 'سنگ‌شکن فکی اولیه (Primary Jaw Crusher)',
    max_acceptance_size_mm: '500',
    optimal_min_mm: '100',
    optimal_max_mm: '350',
    fine_threshold_mm: '100',
    coarse_threshold_mm: '400',
    max_oversize_pct: '10',
    is_default: false,
  })

  // ۴) سیاست یادگیری مشترک + صف نمونه‌های آموزشی + دیتاست
  const [policy, setPolicy] = useState(bootstrap.learning_policy)
  const [samples, setSamples] = useState<TrainingSampleRecord[]>([])
  const [dsForm, setDsForm] = useState({ version_code: '', name: '', description: '' })

  const loadSamples = useCallback(async () => {
    try {
      setSamples(await listTrainingSamples(tabId))
    } catch {
      // ignore
    }
  }, [tabId])

  useEffect(() => {
    setPolicy(bootstrap.learning_policy)
    loadSamples()
  }, [bootstrap.learning_policy, loadSamples])

  const handleSaveAi = async () => {
    setSavingAi(true)
    try {
      await updateBlastAiSettings(tabId, {
        default_model_id: defaultModel,
        ai_provider: aiProvider,
        default_methodology: defaultMethod,
        external_cv_endpoint: extEndpoint,
      })
      notify('تنظیمات مدل هوش مصنوعی ذخیره شد.')
      onReload()
    } catch (e: any) {
      notify(e?.message || 'خطا در ذخیره تنظیمات AI', 'error')
    } finally {
      setSavingAi(false)
    }
  }

  const handleAddRef = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await createReferenceObject(tabId, {
        code: refForm.code.trim() || `ref_${Date.now()}`,
        name: refForm.name.trim(),
        shape: refForm.shape,
        width_mm: Number(refForm.width_mm),
        height_mm: refForm.height_mm ? Number(refForm.height_mm) : null,
        default_unit: refForm.default_unit,
        visual_cues: refForm.visual_cues.trim(),
      })
      setRefForm({ code: '', name: '', shape: 'circle', width_mm: '250', height_mm: '', default_unit: 'cm', visual_cues: '' })
      notify('شیء مرجع جدید به کاتالوگ اضافه شد.')
      onReload()
    } catch (err: any) {
      notify(err?.message || 'خطا در افزودن شیء مرجع', 'error')
    }
  }

  const handleAddCrusher = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await createCrusherProfile(tabId, {
        name: crusherForm.name.trim(),
        crusher_type: crusherForm.crusher_type.trim(),
        max_acceptance_size_mm: Number(crusherForm.max_acceptance_size_mm),
        optimal_min_mm: Number(crusherForm.optimal_min_mm),
        optimal_max_mm: Number(crusherForm.optimal_max_mm),
        fine_threshold_mm: Number(crusherForm.fine_threshold_mm),
        coarse_threshold_mm: Number(crusherForm.coarse_threshold_mm),
        max_oversize_pct: Number(crusherForm.max_oversize_pct),
        is_default: crusherForm.is_default,
      })
      setCrusherForm({
        name: '',
        crusher_type: 'سنگ‌شکن فکی اولیه (Primary Jaw Crusher)',
        max_acceptance_size_mm: '500',
        optimal_min_mm: '100',
        optimal_max_mm: '350',
        fine_threshold_mm: '100',
        coarse_threshold_mm: '400',
        max_oversize_pct: '10',
        is_default: false,
      })
      notify('پروفیل سنگ‌شکن با موفقیت ذخیره شد.')
      onReload()
    } catch (err: any) {
      notify(err?.message || 'خطا در ثبت پروفیل سنگ‌شکن', 'error')
    }
  }

  const handleSavePolicy = async () => {
    try {
      const next = await updateLearningPolicy(tabId, {
        participate_in_shared_training: policy.participate_in_shared_training,
        auto_select_useful_samples: policy.auto_select_useful_samples,
        require_expert_validation_before_training: policy.require_expert_validation_before_training,
        contract_reference: policy.contract_reference,
        opt_out_reason: policy.opt_out_reason,
      })
      setPolicy(next)
      notify('سیاست مشارکت داده در یادگیری مشترک ذخیره شد.')
      loadSamples()
    } catch (e: any) {
      notify(e?.message || 'خطا در ذخیره سیاست داده', 'error')
    }
  }

  const handleCreateDataset = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await createDatasetVersion(tabId, dsForm)
      setDsForm({ version_code: '', name: '', description: '' })
      notify('نسخه جدید دیتاست آموزشی ثبت شد.')
      onReload()
    } catch (err: any) {
      notify(err?.message || 'خطا در ایجاد نسخه دیتاست', 'error')
    }
  }

  return (
    <div className="space-y-6">
      {/* ── ۱. پیکربندی هوش مصنوعی AvalAI و انتخاب مدل پیش‌فرض ── */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-5 w-5 text-[#c92127]" />
            <h2 className="text-sm font-black">تنظیمات مدل هوش مصنوعی</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={bootstrap.ai_config.avalai_configured ? 'active' : 'analysis_unavailable'}
              label={bootstrap.ai_config.avalai_configured ? 'AvalAI متصل' : 'AvalAI غیرفعال'}
            />
            <StatusBadge
              status={bootstrap.ai_config.gemini_direct_configured ? 'active' : 'analysis_unavailable'}
              label={bootstrap.ai_config.gemini_direct_configured ? 'Gemini متصل' : 'Gemini غیرفعال'}
            />
            <button
              type="button"
              onClick={async () => {
                const prov = aiProvider === 'gemini_direct' ? 'gemini_direct' : 'avalai_vision'
                const res = await refreshBlastModelsCatalog(tabId, prov)
                setModels(res.models || [])
                notify(`فهرست مدل‌ها بروزرسانی شد (${res.models.length}).`)
              }}
              className="btn-ghost !h-8 !px-2.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> بروزرسانی مدل‌ها
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">سرویس‌دهنده پیش‌فرض</label>
            <select
              className="input"
              disabled={!canManage}
              value={aiProvider}
              onChange={(e) => {
                const nextP = e.target.value
                setAiProvider(nextP)
                const nextList =
                  nextP === 'gemini_direct'
                    ? bootstrap.ai_config.gemini_models_catalog || []
                    : bootstrap.ai_config.models_catalog || []
                setModels(nextList)
                if (nextList.length) setDefaultModel(nextList[0].id)
              }}
            >
              <option value="avalai_vision">AvalAI</option>
              <option value="gemini_direct">Google Gemini</option>
              <option value="external_cv_service">سرویس CV اختصاصی</option>
            </select>
          </div>
          <div>
            <label className="label">مدل پیش‌فرض</label>
            <select className="input" disabled={!canManage} value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">روش وزن‌دهی پیش‌فرض</label>
            <select
              className="input"
              disabled={!canManage}
              value={defaultMethod}
              onChange={(e) => setDefaultMethod(e.target.value as any)}
            >
              <option value="area_weighted_2d">وزن‌دهی مساحت سطحی</option>
              <option value="count_weighted_2d">وزن‌دهی تعدادی</option>
            </select>
          </div>
          <div>
            <label className="label">آدرس سرویس CV اختصاصی</label>
            <input
              className="input font-mono text-xs"
              dir="ltr"
              disabled={!canManage}
              value={extEndpoint}
              onChange={(e) => setExtEndpoint(e.target.value)}
            />
          </div>
        </div>

        {canManage && (
          <div className="flex justify-end">
            <button type="button" disabled={savingAi} onClick={handleSaveAi} className="btn-primary text-xs">
              <Save className="h-3.5 w-3.5" /> ذخیره
            </button>
          </div>
        )}
      </div>

      {/* اشیاء مرجع */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Ruler className="h-5 w-5 text-[#c92127]" />
          <h2 className="text-sm font-black">اشیاء مرجع کالیبراسیون</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700">
                <th className="px-3 py-2">نام شیء مرجع</th>
                <th className="px-3 py-2">شکل</th>
                <th className="px-3 py-2">قطر / عرض (mm)</th>
                <th className="px-3 py-2">ارتفاع (mm)</th>
                <th className="px-3 py-2">نشانه بصری</th>
                {canManage && <th className="px-3 py-2">حذف</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
              {bootstrap.reference_objects.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-bold">{r.name}</td>
                  <td className="px-3 py-2">{r.shape_label}</td>
                  <td className="px-3 py-2 tabular-nums" dir="ltr">{fmtNum(r.width_mm, 1)} mm</td>
                  <td className="px-3 py-2 tabular-nums" dir="ltr">{r.height_mm ? `${fmtNum(r.height_mm, 1)} mm` : '—'}</td>
                  <td className="px-3 py-2 text-[11px] text-slate-500">{r.visual_cues || '—'}</td>
                  {canManage && (
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteReferenceObject(r.id)
                          notify('شیء مرجع حذف شد.')
                          onReload()
                        }}
                        className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canManage && (
          <form onSubmit={handleAddRef} className="grid grid-cols-1 gap-3 border-t border-[#e4ddd2]/70 pt-4 sm:grid-cols-6 dark:border-slate-800">
            <input
              className="input text-xs sm:col-span-2"
              placeholder="نام شیء مرجع *"
              value={refForm.name}
              onChange={(e) => setRefForm({ ...refForm, name: e.target.value })}
              required
            />
            <select
              className="input text-xs"
              value={refForm.shape}
              onChange={(e) => setRefForm({ ...refForm, shape: e.target.value })}
            >
              <option value="circle">دایره / کره</option>
              <option value="rectangle">مستطیل / تابلو</option>
              <option value="line">خطی / میله</option>
            </select>
            <input
              type="number"
              className="input text-xs"
              dir="ltr"
              placeholder="عرض/قطر (mm) *"
              value={refForm.width_mm}
              onChange={(e) => setRefForm({ ...refForm, width_mm: e.target.value })}
              required
            />
            <input
              className="input text-xs"
              placeholder="نشانه بصری (رنگ/الگو)"
              value={refForm.visual_cues}
              onChange={(e) => setRefForm({ ...refForm, visual_cues: e.target.value })}
            />
            <button type="submit" className="btn-secondary justify-center text-xs">
              <Plus className="h-3.5 w-3.5" /> افزودن
            </button>
          </form>
        )}
      </div>

      {/* پارامترهای سنگ‌شکن */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-5 w-5 text-[#c92127]" />
          <h2 className="text-sm font-black">پارامترهای سنگ‌شکن</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {bootstrap.crusher_profiles.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#e4ddd2] p-4 dark:border-slate-700">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black">{c.name}</span>
                    {c.is_default && <StatusBadge status="active" label="پیش‌فرض" />}
                  </div>
                  <div className="text-[11px] text-slate-500">{c.crusher_type}</div>
                </div>
                {canManage && !c.is_default && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteCrusherProfile(c.id)
                      notify('پروفیل حذف شد.')
                      onReload()
                    }}
                    className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div>حداکثر پذیرش: <b dir="ltr">{c.max_acceptance_size_mm} mm</b></div>
                <div>بازه هدف: <b dir="ltr">{c.optimal_min_mm}–{c.optimal_max_mm} mm</b></div>
                <div>آستانه ریزدانه / درشت‌دانه: <b dir="ltr">{c.fine_threshold_mm} / {c.coarse_threshold_mm} mm</b></div>
                <div>سقف Oversize: <b dir="ltr">{c.max_oversize_pct}%</b></div>
              </div>
            </div>
          ))}
        </div>

        {canManage && (
          <form onSubmit={handleAddCrusher} className="grid grid-cols-1 gap-3 border-t border-[#e4ddd2]/70 pt-4 sm:grid-cols-4 dark:border-slate-800">
            <input
              className="input text-xs sm:col-span-2"
              placeholder="نام پروفیل سنگ‌شکن جدید *"
              value={crusherForm.name}
              onChange={(e) => setCrusherForm({ ...crusherForm, name: e.target.value })}
              required
            />
            <input
              type="number"
              className="input text-xs"
              dir="ltr"
              placeholder="حداکثر پذیرش (mm)"
              value={crusherForm.max_acceptance_size_mm}
              onChange={(e) => setCrusherForm({ ...crusherForm, max_acceptance_size_mm: e.target.value })}
            />
            <input
              type="number"
              className="input text-xs"
              dir="ltr"
              placeholder="سقف Oversize (%)"
              value={crusherForm.max_oversize_pct}
              onChange={(e) => setCrusherForm({ ...crusherForm, max_oversize_pct: e.target.value })}
            />
            <input
              type="number"
              className="input text-xs"
              dir="ltr"
              placeholder="حد پایین مطلوب (mm)"
              value={crusherForm.optimal_min_mm}
              onChange={(e) => setCrusherForm({ ...crusherForm, optimal_min_mm: e.target.value })}
            />
            <input
              type="number"
              className="input text-xs"
              dir="ltr"
              placeholder="حد بالای مطلوب (mm)"
              value={crusherForm.optimal_max_mm}
              onChange={(e) => setCrusherForm({ ...crusherForm, optimal_max_mm: e.target.value })}
            />
            <label className="flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={crusherForm.is_default}
                onChange={(e) => setCrusherForm({ ...crusherForm, is_default: e.target.checked })}
              />
              تنظیم به‌عنوان پیش‌فرض
            </label>
            <button type="submit" className="btn-secondary justify-center text-xs">
              <Plus className="h-3.5 w-3.5" /> ثبت پروفیل سنگ‌شکن
            </button>
          </form>
        )}
      </div>

      {/* مدیریت مدل و داده‌های آموزشی */}
      <div className="card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-5 w-5 text-[#c92127]" />
            <h2 className="text-sm font-black">مدیریت مدل و داده‌های آموزشی</h2>
          </div>
          <StatusBadge
            status={policy.participate_in_shared_training ? 'active' : 'opted_out'}
            label={policy.participate_in_shared_training ? 'مشارکت فعال' : 'غیرفعال'}
          />
        </div>

        <div className="rounded-xl border border-[#e4ddd2] p-4 space-y-3 dark:border-slate-700">
          <h3 className="text-xs font-black">سیاست مشارکت داده</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={policy.participate_in_shared_training}
                onChange={(e) => setPolicy({ ...policy, participate_in_shared_training: e.target.checked })}
              />
              مشارکت در آموزش مدل مشترک
            </label>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={policy.auto_select_useful_samples}
                onChange={(e) => setPolicy({ ...policy, auto_select_useful_samples: e.target.checked })}
              />
              انتخاب خودکار نمونه‌ها
            </label>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={policy.require_expert_validation_before_training}
                onChange={(e) => setPolicy({ ...policy, require_expert_validation_before_training: e.target.checked })}
              />
              الزام تایید پیش از آموزش
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              className="input text-xs"
              disabled={!canManage}
              placeholder="شماره قرارداد"
              value={policy.contract_reference || ''}
              onChange={(e) => setPolicy({ ...policy, contract_reference: e.target.value })}
            />
            <input
              className="input text-xs"
              disabled={!canManage}
              placeholder="دلیل عدم مشارکت"
              value={policy.opt_out_reason || ''}
              onChange={(e) => setPolicy({ ...policy, opt_out_reason: e.target.value })}
            />
          </div>
          {canManage && (
            <div className="flex justify-end">
              <button type="button" onClick={handleSavePolicy} className="btn-primary text-xs">
                <Save className="h-3.5 w-3.5" /> ذخیره
              </button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-black">نسخه‌های مدل</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700">
                  <th className="px-3 py-2">کد نسخه</th>
                  <th className="px-3 py-2">نام مدل</th>
                  <th className="px-3 py-2">ارائه‌دهنده</th>
                  <th className="px-3 py-2">شناسه مدل</th>
                  <th className="px-3 py-2">وضعیت</th>
                  {canManage && <th className="px-3 py-2">عملیات</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
                {bootstrap.model_versions.map((mv) => (
                  <tr key={mv.id}>
                    <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">{mv.version_code}</td>
                    <td className="px-3 py-2 font-bold">{mv.name}</td>
                    <td className="px-3 py-2 text-[11px]">{mv.provider_label}</td>
                    <td className="px-3 py-2 font-mono text-[11px]" dir="ltr">{mv.model_identifier}</td>
                    <td className="px-3 py-2"><StatusBadge status={mv.status} label={mv.status_label} /></td>
                    {canManage && (
                      <td className="px-3 py-2">
                        {mv.status !== 'active' && mv.supports_vision_segmentation ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await deployModelVersion(mv.id, tabId)
                                notify(`مدل «${mv.model_identifier}» به‌عنوان نسخه فعال مستقر شد.`)
                                onReload()
                              }}
                              className="btn-primary !h-7 !px-2 text-[11px]"
                            >
                              تایید و فعال‌سازی
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await rollbackModelVersion(mv.id, tabId)
                                notify(`نسخه «${mv.version_code}» فعال شد.`)
                                onReload()
                              }}
                              className="btn-ghost !h-7 !px-2 text-[11px]"
                            >
                              <RotateCcw className="h-3 w-3" /> بازگشت
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {mv.status === 'active' ? 'فعال' : 'غیرفعال'}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black">
              نمونه‌های آموزشی ({samples.length})
            </h3>
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Database className="h-3.5 w-3.5" /> دیتاست‌ها: <b>{bootstrap.dataset_versions.length}</b>
            </div>
          </div>

          {!samples.length ? (
            <EmptyState title="نمونه‌ای ثبت نشده است" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#e4ddd2] text-[11px] font-extrabold text-slate-500 dark:border-slate-700">
                    <th className="px-3 py-2">تحلیل مبدا</th>
                    <th className="px-3 py-2">امتیاز</th>
                    <th className="px-3 py-2">وضعیت</th>
                    <th className="px-3 py-2">تاییدیه</th>
                    <th className="px-3 py-2">دلایل</th>
                    {canManage && <th className="px-3 py-2">عملیات</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e4ddd2]/60 dark:divide-slate-800">
                  {samples.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-bold">
                        {s.analysis_title}
                        <div className="text-[10px] text-slate-400 font-mono" dir="ltr">{s.selected_model_id}</div>
                      </td>
                      <td className="px-3 py-2 font-black tabular-nums" dir="ltr">{fmtNum(s.selection_score, 0)} / 100</td>
                      <td className="px-3 py-2"><StatusBadge status={s.eligibility_status} label={s.eligibility_label} /></td>
                      <td className="px-3 py-2"><StatusBadge status={s.ground_truth_status} label={s.ground_truth_label} /></td>
                      <td className="px-3 py-2 text-[11px] text-slate-500 max-w-xs">
                        {(s.selection_reasons || []).join(' · ') || '—'}
                      </td>
                      {canManage && (
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await reviewTrainingSample(s.id, {
                                  decision: 'validate',
                                  dataset_version: bootstrap.dataset_versions[0]?.id || null,
                                })
                                notify('نمونه تایید شد.')
                                loadSamples()
                                onReload()
                              }}
                              className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                            >
                              تایید
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await reviewTrainingSample(s.id, { decision: 'reject' })
                                notify('نمونه رد شد.')
                                loadSamples()
                              }}
                              className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                            >
                              رد
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canManage && (
            <form onSubmit={handleCreateDataset} className="grid grid-cols-1 gap-3 border-t border-[#e4ddd2]/70 pt-3 sm:grid-cols-4 dark:border-slate-800">
              <input
                className="input font-mono text-xs"
                dir="ltr"
                placeholder="کد نسخه"
                value={dsForm.version_code}
                onChange={(e) => setDsForm({ ...dsForm, version_code: e.target.value })}
                required
              />
              <input
                className="input text-xs"
                placeholder="عنوان دیتاست *"
                value={dsForm.name}
                onChange={(e) => setDsForm({ ...dsForm, name: e.target.value })}
                required
              />
              <input
                className="input text-xs"
                placeholder="توضیحات"
                value={dsForm.description}
                onChange={(e) => setDsForm({ ...dsForm, description: e.target.value })}
              />
              <button type="submit" className="btn-secondary justify-center text-xs">
                <Plus className="h-3.5 w-3.5" /> ایجاد نسخه
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
