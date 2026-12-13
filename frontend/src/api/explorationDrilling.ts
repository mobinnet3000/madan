import { api } from './client'
import type {
  CoreImage,
  CoreRecoveryRecord,
  DailyDrillingReport,
  DrillHole,
  DrillingDowntimeCategory,
  DrillingDowntimeRecord,
  DrillingEquipment,
  DrillingExpense,
  DrillingPlannedBudget,
  ExplorationBootstrap,
  ExplorationProject,
  RQDMeasurement,
} from '../tabModules/explorationDrilling/types'

const BASE = '/exploration-drilling'

function unwrapList<T>(data: any): T[] {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}

function cleanParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      out[k] = v
    }
  }
  return out
}

// ── Bootstrap & Analytics ────────────────────────────────────────────────

export async function getExplorationBootstrap(tabId: number): Promise<ExplorationBootstrap> {
  const { data } = await api.get(`${BASE}/bootstrap/`, { params: { tab: tabId } })
  return data
}

export async function getExplorationDashboard(tabId: number, filters: Record<string, unknown> = {}) {
  const { data } = await api.get(`${BASE}/dashboard/`, { params: cleanParams({ tab: tabId, ...filters }) })
  return data
}

export async function getExplorationDowntimeAnalytics(tabId: number, filters: Record<string, unknown> = {}) {
  const { data } = await api.get(`${BASE}/downtime-analytics/`, { params: cleanParams({ tab: tabId, ...filters }) })
  return data
}

export async function getExplorationCoreAnalytics(tabId: number, filters: Record<string, unknown> = {}) {
  const { data } = await api.get(`${BASE}/core-analytics/`, { params: cleanParams({ tab: tabId, ...filters }) })
  return data
}

export async function getExplorationCostAnalytics(tabId: number, filters: Record<string, unknown> = {}) {
  const { data } = await api.get(`${BASE}/cost-analytics/`, { params: cleanParams({ tab: tabId, ...filters }) })
  return data
}

export async function getExplorationFlexibleReport(tabId: number, filters: Record<string, unknown> = {}) {
  const { data } = await api.get(`${BASE}/report-builder/`, { params: cleanParams({ tab: tabId, ...filters }) })
  return data
}

// ── Projects ─────────────────────────────────────────────────────────────

export async function listExplorationProjects(tabId: number, params: Record<string, unknown> = {}): Promise<ExplorationProject[]> {
  const { data } = await api.get(`${BASE}/projects/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<ExplorationProject>(data)
}

export async function createExplorationProject(payload: Record<string, unknown>): Promise<ExplorationProject> {
  const { data } = await api.post(`${BASE}/projects/`, payload)
  return data
}

export async function updateExplorationProject(id: number, payload: Record<string, unknown>): Promise<ExplorationProject> {
  const { data } = await api.patch(`${BASE}/projects/${id}/`, payload)
  return data
}

export async function deleteExplorationProject(id: number): Promise<void> {
  await api.delete(`${BASE}/projects/${id}/`)
}

export async function archiveExplorationProject(id: number, archive = true): Promise<ExplorationProject> {
  const { data } = await api.post(`${BASE}/projects/${id}/${archive ? 'archive' : 'unarchive'}/`)
  return data
}

// ── Equipment ────────────────────────────────────────────────────────────

export async function listDrillingEquipments(tabId: number): Promise<DrillingEquipment[]> {
  const { data } = await api.get(`${BASE}/equipments/`, { params: { tab: tabId } })
  return unwrapList<DrillingEquipment>(data)
}

export async function createDrillingEquipment(payload: Record<string, unknown>): Promise<DrillingEquipment> {
  const { data } = await api.post(`${BASE}/equipments/`, payload)
  return data
}

export async function updateDrillingEquipment(id: number, payload: Record<string, unknown>): Promise<DrillingEquipment> {
  const { data } = await api.patch(`${BASE}/equipments/${id}/`, payload)
  return data
}

export async function deleteDrillingEquipment(id: number): Promise<void> {
  await api.delete(`${BASE}/equipments/${id}/`)
}

// ── Drill Holes ──────────────────────────────────────────────────────────

export async function listDrillHoles(tabId: number, params: Record<string, unknown> = {}): Promise<DrillHole[]> {
  const { data } = await api.get(`${BASE}/drill-holes/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<DrillHole>(data)
}

export async function createDrillHole(payload: Record<string, unknown>): Promise<DrillHole> {
  const { data } = await api.post(`${BASE}/drill-holes/`, payload)
  return data
}

export async function updateDrillHole(id: number, payload: Record<string, unknown>): Promise<DrillHole> {
  const { data } = await api.patch(`${BASE}/drill-holes/${id}/`, payload)
  return data
}

export async function deleteDrillHole(id: number): Promise<void> {
  await api.delete(`${BASE}/drill-holes/${id}/`)
}

// ── Daily Drilling Reports ───────────────────────────────────────────────

export async function listDailyDrillingReports(
  tabId: number,
  params: Record<string, unknown> = {},
): Promise<{ count: number; results: DailyDrillingReport[] }> {
  const { data } = await api.get(`${BASE}/daily-reports/`, { params: cleanParams({ tab: tabId, ...params }) })
  if (Array.isArray(data)) return { count: data.length, results: data }
  return { count: data?.count ?? 0, results: data?.results ?? [] }
}

export async function createDailyDrillingReport(payload: Record<string, unknown>): Promise<DailyDrillingReport> {
  const { data } = await api.post(`${BASE}/daily-reports/`, payload)
  return data
}

export async function updateDailyDrillingReport(id: number, payload: Record<string, unknown>): Promise<DailyDrillingReport> {
  const { data } = await api.patch(`${BASE}/daily-reports/${id}/`, payload)
  return data
}

export async function deleteDailyDrillingReport(id: number): Promise<void> {
  await api.delete(`${BASE}/daily-reports/${id}/`)
}

export async function approveDailyDrillingReport(id: number): Promise<DailyDrillingReport> {
  const { data } = await api.post(`${BASE}/daily-reports/${id}/approve/`)
  return data
}

export async function rejectDailyDrillingReport(id: number, reason: string): Promise<DailyDrillingReport> {
  const { data } = await api.post(`${BASE}/daily-reports/${id}/reject/`, { reason })
  return data
}

export async function reopenDailyDrillingReport(id: number, reason: string): Promise<DailyDrillingReport> {
  const { data } = await api.post(`${BASE}/daily-reports/${id}/reopen/`, { reason })
  return data
}

// ── Downtime Categories & Records ────────────────────────────────────────

export async function listDowntimeCategories(tabId: number): Promise<DrillingDowntimeCategory[]> {
  const { data } = await api.get(`${BASE}/downtime-categories/`, { params: { tab: tabId } })
  return unwrapList<DrillingDowntimeCategory>(data)
}

export async function createDowntimeCategory(payload: Record<string, unknown>): Promise<DrillingDowntimeCategory> {
  const { data } = await api.post(`${BASE}/downtime-categories/`, payload)
  return data
}

export async function updateDowntimeCategory(id: number, payload: Record<string, unknown>): Promise<DrillingDowntimeCategory> {
  const { data } = await api.patch(`${BASE}/downtime-categories/${id}/`, payload)
  return data
}

export async function deleteDowntimeCategory(id: number): Promise<void> {
  await api.delete(`${BASE}/downtime-categories/${id}/`)
}

export async function listDowntimeRecords(
  tabId: number,
  params: Record<string, unknown> = {},
): Promise<{ count: number; results: DrillingDowntimeRecord[] }> {
  const { data } = await api.get(`${BASE}/downtime-records/`, { params: cleanParams({ tab: tabId, ...params }) })
  if (Array.isArray(data)) return { count: data.length, results: data }
  return { count: data?.count ?? 0, results: data?.results ?? [] }
}

export async function createDowntimeRecord(payload: Record<string, unknown>): Promise<DrillingDowntimeRecord> {
  const { data } = await api.post(`${BASE}/downtime-records/`, payload)
  return data
}

export async function deleteDowntimeRecord(id: number): Promise<void> {
  await api.delete(`${BASE}/downtime-records/${id}/`)
}

// ── Core Recovery, Core Images & RQD ─────────────────────────────────────

export async function listCoreRecoveryRecords(tabId: number, params: Record<string, unknown> = {}): Promise<CoreRecoveryRecord[]> {
  const { data } = await api.get(`${BASE}/core-records/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<CoreRecoveryRecord>(data)
}

export async function createCoreRecoveryRecord(payload: Record<string, unknown>): Promise<CoreRecoveryRecord> {
  const { data } = await api.post(`${BASE}/core-records/`, payload)
  return data
}

export async function updateCoreRecoveryRecord(id: number, payload: Record<string, unknown>): Promise<CoreRecoveryRecord> {
  const { data } = await api.patch(`${BASE}/core-records/${id}/`, payload)
  return data
}

export async function reviewCoreRecoveryRecord(
  id: number,
  payload: { override_cr_pct?: number | string | null; review_notes?: string },
): Promise<CoreRecoveryRecord> {
  const { data } = await api.post(`${BASE}/core-records/${id}/review/`, payload)
  return data
}

export async function deleteCoreRecoveryRecord(id: number): Promise<void> {
  await api.delete(`${BASE}/core-records/${id}/`)
}

export async function listCoreImages(tabId: number, params: Record<string, unknown> = {}): Promise<CoreImage[]> {
  const { data } = await api.get(`${BASE}/core-images/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<CoreImage>(data)
}

export async function uploadCoreImage(formData: FormData): Promise<CoreImage> {
  const { data } = await api.post(`${BASE}/core-images/`, formData)
  return data
}

export async function deleteCoreImage(id: number): Promise<void> {
  await api.delete(`${BASE}/core-images/${id}/`)
}

export async function listRqdMeasurements(tabId: number, params: Record<string, unknown> = {}): Promise<RQDMeasurement[]> {
  const { data } = await api.get(`${BASE}/rqd-measurements/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<RQDMeasurement>(data)
}

export async function createRqdMeasurement(payload: Record<string, unknown>): Promise<RQDMeasurement> {
  const { data } = await api.post(`${BASE}/rqd-measurements/`, payload)
  return data
}

export async function reviewRqdMeasurement(
  id: number,
  payload: { override_rqd_pct?: number | string | null; review_notes?: string },
): Promise<RQDMeasurement> {
  const { data } = await api.post(`${BASE}/rqd-measurements/${id}/review/`, payload)
  return data
}

export async function deleteRqdMeasurement(id: number): Promise<void> {
  await api.delete(`${BASE}/rqd-measurements/${id}/`)
}

// ── Budgets & Expenses ───────────────────────────────────────────────────

export async function listDrillingBudgets(tabId: number, params: Record<string, unknown> = {}): Promise<DrillingPlannedBudget[]> {
  const { data } = await api.get(`${BASE}/budgets/`, { params: cleanParams({ tab: tabId, ...params }) })
  return unwrapList<DrillingPlannedBudget>(data)
}

export async function createDrillingBudget(payload: Record<string, unknown>): Promise<DrillingPlannedBudget> {
  const { data } = await api.post(`${BASE}/budgets/`, payload)
  return data
}

export async function deleteDrillingBudget(id: number): Promise<void> {
  await api.delete(`${BASE}/budgets/${id}/`)
}

export async function listDrillingExpenses(
  tabId: number,
  params: Record<string, unknown> = {},
): Promise<{ count: number; results: DrillingExpense[] }> {
  const { data } = await api.get(`${BASE}/expenses/`, { params: cleanParams({ tab: tabId, ...params }) })
  if (Array.isArray(data)) return { count: data.length, results: data }
  return { count: data?.count ?? 0, results: data?.results ?? [] }
}

export async function createDrillingExpense(payload: Record<string, unknown>): Promise<DrillingExpense> {
  const { data } = await api.post(`${BASE}/expenses/`, payload)
  return data
}

export async function updateDrillingExpense(id: number, payload: Record<string, unknown>): Promise<DrillingExpense> {
  const { data } = await api.patch(`${BASE}/expenses/${id}/`, payload)
  return data
}

export async function deleteDrillingExpense(id: number): Promise<void> {
  await api.delete(`${BASE}/expenses/${id}/`)
}
