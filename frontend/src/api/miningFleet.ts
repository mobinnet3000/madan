import { api } from './client'
import type {
  DailyEquipmentReport,
  FleetBootstrap,
  FleetDowntimeCategory,
  FleetDowntimeRecord,
  FleetEquipmentGroup,
  FleetOperationalExpense,
  HaulageCycleRecord,
  MaterialCategory,
  MaterialMovementRecord,
  MiningEquipment,
  MiningProductionTarget,
  OperationalLocation,
} from '../tabModules/miningFleet/types'

const BASE = '/mining-fleet'

function clean(params: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') out[k] = v
  }
  return out
}

function unwrapList<T>(data: any): T[] {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}

function unwrapPage<T>(data: any): { count: number; results: T[] } {
  if (Array.isArray(data)) return { count: data.length, results: data }
  return { count: data?.count ?? 0, results: data?.results ?? [] }
}

// ── Bootstrap & Analytics ──
export const getFleetBootstrap = (tabId: number): Promise<FleetBootstrap> =>
  api.get(`${BASE}/bootstrap/`, { params: { tab: tabId } }).then((r) => r.data)

export const getFleetDashboard = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/dashboard/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetCycleAnalytics = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/cycle-analytics/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetCoordinationAnalytics = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/coordination-analytics/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetDowntimeAnalytics = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/downtime-analytics/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetMaterialAnalytics = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/material-analytics/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetCostAnalytics = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/cost-analytics/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

export const getFleetFlexibleReport = (tabId: number, filters: Record<string, unknown> = {}) =>
  api.get(`${BASE}/report-builder/`, { params: clean({ tab: tabId, ...filters }) }).then((r) => r.data)

// ── Locations, Material Categories, Equipment Groups ──
export const createFleetLocation = (payload: Record<string, unknown>): Promise<OperationalLocation> =>
  api.post(`${BASE}/locations/`, payload).then((r) => r.data)
export const deleteFleetLocation = (id: number) => api.delete(`${BASE}/locations/${id}/`)

export const createMaterialCategory = (payload: Record<string, unknown>): Promise<MaterialCategory> =>
  api.post(`${BASE}/material-categories/`, payload).then((r) => r.data)
export const deleteMaterialCategory = (id: number) => api.delete(`${BASE}/material-categories/${id}/`)

export const createEquipmentGroup = (payload: Record<string, unknown>): Promise<FleetEquipmentGroup> =>
  api.post(`${BASE}/equipment-groups/`, payload).then((r) => r.data)
export const deleteEquipmentGroup = (id: number) => api.delete(`${BASE}/equipment-groups/${id}/`)

// ── Mining Equipment ──
export const createMiningEquipment = (payload: Record<string, unknown>): Promise<MiningEquipment> =>
  api.post(`${BASE}/equipments/`, payload).then((r) => r.data)
export const updateMiningEquipment = (id: number, payload: Record<string, unknown>): Promise<MiningEquipment> =>
  api.patch(`${BASE}/equipments/${id}/`, payload).then((r) => r.data)
export const archiveMiningEquipment = (id: number, archive = true): Promise<MiningEquipment> =>
  api.post(`${BASE}/equipments/${id}/${archive ? 'archive' : 'unarchive'}/`).then((r) => r.data)
export const deleteMiningEquipment = (id: number) => api.delete(`${BASE}/equipments/${id}/`)

// ── Daily Performance Reports ──
export const listFleetDailyReports = (tabId: number, params: Record<string, unknown> = {}) =>
  api.get(`${BASE}/daily-reports/`, { params: clean({ tab: tabId, ...params }) }).then((r) => unwrapPage<DailyEquipmentReport>(r.data))
export const createFleetDailyReport = (payload: Record<string, unknown>): Promise<DailyEquipmentReport> =>
  api.post(`${BASE}/daily-reports/`, payload).then((r) => r.data)
export const updateFleetDailyReport = (id: number, payload: Record<string, unknown>): Promise<DailyEquipmentReport> =>
  api.patch(`${BASE}/daily-reports/${id}/`, payload).then((r) => r.data)
export const deleteFleetDailyReport = (id: number) => api.delete(`${BASE}/daily-reports/${id}/`)
export const approveFleetDailyReport = (id: number) => api.post(`${BASE}/daily-reports/${id}/approve/`).then((r) => r.data)
export const rejectFleetDailyReport = (id: number, reason: string) => api.post(`${BASE}/daily-reports/${id}/reject/`, { reason }).then((r) => r.data)
export const reopenFleetDailyReport = (id: number, reason: string) => api.post(`${BASE}/daily-reports/${id}/reopen/`, { reason }).then((r) => r.data)

// ── Haulage Cycles ──
export const listHaulageCycles = (tabId: number, params: Record<string, unknown> = {}) =>
  api.get(`${BASE}/haulage-cycles/`, { params: clean({ tab: tabId, ...params }) }).then((r) => unwrapPage<HaulageCycleRecord>(r.data))
export const createHaulageCycle = (payload: Record<string, unknown>): Promise<HaulageCycleRecord> =>
  api.post(`${BASE}/haulage-cycles/`, payload).then((r) => r.data)
export const deleteHaulageCycle = (id: number) => api.delete(`${BASE}/haulage-cycles/${id}/`)

// ── Downtime ──
export const createFleetDowntimeCategory = (payload: Record<string, unknown>): Promise<FleetDowntimeCategory> =>
  api.post(`${BASE}/downtime-categories/`, payload).then((r) => r.data)
export const updateFleetDowntimeCategory = (id: number, payload: Record<string, unknown>) =>
  api.patch(`${BASE}/downtime-categories/${id}/`, payload).then((r) => r.data)
export const deleteFleetDowntimeCategory = (id: number) => api.delete(`${BASE}/downtime-categories/${id}/`)
export const listFleetDowntimeRecords = (tabId: number, params: Record<string, unknown> = {}) =>
  api.get(`${BASE}/downtime-records/`, { params: clean({ tab: tabId, ...params }) }).then((r) => unwrapPage<FleetDowntimeRecord>(r.data))
export const createFleetDowntimeRecord = (payload: Record<string, unknown>) =>
  api.post(`${BASE}/downtime-records/`, payload).then((r) => r.data)
export const deleteFleetDowntimeRecord = (id: number) => api.delete(`${BASE}/downtime-records/${id}/`)

// ── Material Movement & Targets ──
export const listMaterialMovements = (tabId: number, params: Record<string, unknown> = {}) =>
  api.get(`${BASE}/material-movements/`, { params: clean({ tab: tabId, ...params }) }).then((r) => unwrapPage<MaterialMovementRecord>(r.data))
export const createMaterialMovement = (payload: Record<string, unknown>) =>
  api.post(`${BASE}/material-movements/`, payload).then((r) => r.data)
export const deleteMaterialMovement = (id: number) => api.delete(`${BASE}/material-movements/${id}/`)
export const listProductionTargets = (tabId: number): Promise<MiningProductionTarget[]> =>
  api.get(`${BASE}/production-targets/`, { params: { tab: tabId } }).then((r) => unwrapList<MiningProductionTarget>(r.data))
export const createProductionTarget = (payload: Record<string, unknown>) =>
  api.post(`${BASE}/production-targets/`, payload).then((r) => r.data)
export const deleteProductionTarget = (id: number) => api.delete(`${BASE}/production-targets/${id}/`)

// ── Costs ──
export const listFleetExpenses = (tabId: number, params: Record<string, unknown> = {}) =>
  api.get(`${BASE}/expenses/`, { params: clean({ tab: tabId, ...params }) }).then((r) => unwrapPage<FleetOperationalExpense>(r.data))
export const createFleetExpense = (payload: Record<string, unknown>) =>
  api.post(`${BASE}/expenses/`, payload).then((r) => r.data)
export const deleteFleetExpense = (id: number) => api.delete(`${BASE}/expenses/${id}/`)
