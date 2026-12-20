import { api } from './client'
import type {
  BlastBootstrap,
  CrusherAcceptanceProfile,
  FragmentationAnalysisBrief,
  FragmentationAnalysisDetail,
  FragmentationComparisonItem,
  FragmentationModelVersion,
  HistoricalTrendPoint,
  ReferenceObjectItem,
  SharedLearningPolicy,
  TrainingDatasetVersion,
  TrainingSampleRecord,
  VisionModelOption,
} from '../tabModules/blastOptimization/types'

const BASE = '/blast-optimization'

function clean(params: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') out[k] = v
  }
  return out
}

function unwrapPage<T>(data: any): { count: number; results: T[] } {
  if (Array.isArray(data)) return { count: data.length, results: data }
  return { count: data?.count ?? 0, results: data?.results ?? [] }
}

// ── Bootstrap & AI Model Catalog ──
export const getBlastBootstrap = (tabId: number): Promise<BlastBootstrap> =>
  api.get(`${BASE}/bootstrap/`, { params: { tab: tabId } }).then((r) => r.data)

export const refreshBlastModelsCatalog = (
  tabId: number,
  provider: 'avalai_vision' | 'gemini_direct' = 'avalai_vision',
): Promise<{
  configured: boolean
  base_url?: string
  key_type?: string
  default_model: string
  live_fetched: boolean
  live_total_count: number
  live_error: string
  models: VisionModelOption[]
}> => api.get(`${BASE}/models-catalog/`, { params: { tab: tabId, provider, refresh: '1' } }).then((r) => r.data)

export const updateBlastAiSettings = (tabId: number, payload: Record<string, unknown>) =>
  api.patch(`${BASE}/ai-settings/`, payload, { params: { tab: tabId } }).then((r) => r.data)

// ── Analyses CRUD & Execution ──
export const listBlastAnalyses = (tabId: number, params: Record<string, unknown> = {}) =>
  api
    .get(`${BASE}/analyses/`, { params: clean({ tab: tabId, ...params }) })
    .then((r) => unwrapPage<FragmentationAnalysisBrief>(r.data))

export const getBlastAnalysis = (id: number, silent = false): Promise<FragmentationAnalysisDetail> =>
  api
    .get(`${BASE}/analyses/${id}/`, {
      headers: silent ? { 'X-Silent-Loader': '1' } : undefined,
    })
    .then((r) => r.data)

export const createBlastAnalysis = (tabId: number, formData: FormData): Promise<FragmentationAnalysisDetail> =>
  api
    .post(`${BASE}/analyses/`, formData, {
      params: { tab: tabId },
      timeout: 120000,
    })
    .then((r) => r.data)

export const reanalyzeBlastAnalysis = (
  id: number,
  payload: Record<string, unknown>,
): Promise<FragmentationAnalysisDetail> =>
  api.post(`${BASE}/analyses/${id}/reanalyze/`, payload, { timeout: 120000 }).then((r) => r.data)

export const deleteBlastAnalysis = (id: number) => api.delete(`${BASE}/analyses/${id}/`)

// ── Authenticated Read-Only Image & Report Downloads ──
export async function fetchAuthorizedImageBlobUrl(analysisId: number, kind: 'original' | 'processed'): Promise<string> {
  const endpoint =
    kind === 'processed'
      ? `${BASE}/analyses/${analysisId}/processed-image/`
      : `${BASE}/analyses/${analysisId}/original-image/`
  const resp = await api.get(endpoint, {
    responseType: 'blob',
    headers: { 'X-Silent-Loader': '1' },
  })
  return URL.createObjectURL(resp.data)
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadBlastPdfReport(analysisId: number) {
  const resp = await api.get(`${BASE}/analyses/${analysisId}/export-pdf/`, {
    responseType: 'blob',
    timeout: 90000,
  })
  triggerBlobDownload(resp.data, `blast-fragmentation-report-${analysisId}.pdf`)
}

export async function downloadBlastExcelReport(analysisId: number) {
  const resp = await api.get(`${BASE}/analyses/${analysisId}/export-excel/`, {
    responseType: 'blob',
    timeout: 60000,
  })
  triggerBlobDownload(resp.data, `blast-fragmentation-data-${analysisId}.xlsx`)
}

export async function downloadBlastProcessedImage(analysisId: number) {
  const resp = await api.get(`${BASE}/analyses/${analysisId}/processed-image/`, {
    params: { download: '1' },
    responseType: 'blob',
  })
  triggerBlobDownload(resp.data, `blast-segmented-${analysisId}.png`)
}

export async function downloadBlastOverlaySvg(analysisId: number) {
  const resp = await api.get(`${BASE}/analyses/${analysisId}/overlay-svg/`, {
    params: { download: '1' },
    responseType: 'blob',
  })
  triggerBlobDownload(resp.data, `blast-vector-overlay-${analysisId}.svg`)
}

// ── Historical Trends & Comparisons ──
export const getBlastTrends = (
  tabId: number,
  params: Record<string, unknown> = {},
): Promise<{ count: number; benches: string[]; points: HistoricalTrendPoint[] }> =>
  api.get(`${BASE}/trends/`, { params: clean({ tab: tabId, ...params }) }).then((r) => r.data)

export const listBlastComparisons = (tabId: number): Promise<FragmentationComparisonItem[]> =>
  api.get(`${BASE}/comparisons/`, { params: { tab: tabId } }).then((r) => r.data)

export const createBlastComparison = (
  tabId: number,
  payload: { title: string; notes?: string; analyses: number[] },
): Promise<FragmentationComparisonItem> =>
  api.post(`${BASE}/comparisons/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const deleteBlastComparison = (id: number) => api.delete(`${BASE}/comparisons/${id}/`)

// ── Reference Objects Catalog ──
export const createReferenceObject = (tabId: number, payload: Record<string, unknown>): Promise<ReferenceObjectItem> =>
  api.post(`${BASE}/reference-objects/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const updateReferenceObject = (id: number, payload: Record<string, unknown>): Promise<ReferenceObjectItem> =>
  api.patch(`${BASE}/reference-objects/${id}/`, payload).then((r) => r.data)

export const deleteReferenceObject = (id: number) => api.delete(`${BASE}/reference-objects/${id}/`)

// ── Crusher Acceptance Profiles ──
export const createCrusherProfile = (
  tabId: number,
  payload: Record<string, unknown>,
): Promise<CrusherAcceptanceProfile> =>
  api.post(`${BASE}/crusher-profiles/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const updateCrusherProfile = (
  id: number,
  payload: Record<string, unknown>,
): Promise<CrusherAcceptanceProfile> =>
  api.patch(`${BASE}/crusher-profiles/${id}/`, payload).then((r) => r.data)

export const deleteCrusherProfile = (id: number) => api.delete(`${BASE}/crusher-profiles/${id}/`)

// ── Shared AI Learning Governance ──
export const updateLearningPolicy = (
  tabId: number,
  payload: Partial<SharedLearningPolicy>,
): Promise<SharedLearningPolicy> =>
  api.patch(`${BASE}/learning-policy/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const listTrainingSamples = (tabId: number): Promise<TrainingSampleRecord[]> =>
  api.get(`${BASE}/training-samples/`, { params: { tab: tabId } }).then((r) => r.data)

export const reviewTrainingSample = (
  id: number,
  payload: { decision: 'validate' | 'pending_label' | 'reject'; review_notes?: string; dataset_version?: number | null },
): Promise<TrainingSampleRecord> =>
  api.post(`${BASE}/training-samples/${id}/review/`, payload).then((r) => r.data)

export const createDatasetVersion = (
  tabId: number,
  payload: { version_code: string; name: string; description?: string },
): Promise<TrainingDatasetVersion> =>
  api.post(`${BASE}/dataset-versions/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const createModelVersion = (
  tabId: number,
  payload: Record<string, unknown>,
): Promise<FragmentationModelVersion> =>
  api.post(`${BASE}/model-versions/`, payload, { params: { tab: tabId } }).then((r) => r.data)

export const deployModelVersion = (id: number, tabId: number): Promise<FragmentationModelVersion> =>
  api.post(`${BASE}/model-versions/${id}/deploy/`, {}, { params: { tab: tabId } }).then((r) => r.data)

export const rollbackModelVersion = (id: number, tabId: number): Promise<FragmentationModelVersion> =>
  api.post(`${BASE}/model-versions/${id}/rollback/`, {}, { params: { tab: tabId } }).then((r) => r.data)
