import { api } from './client'
import { buildQuery, fetchAll } from './base'
import type {
  FactoryDashboardItem,
  FactoryDashboardItemRun,
  PdfReportTemplate,
  ParentTabFull,
  FactoryTabBrief,
  FactoryTabFull,
  FactoryTabRecord,
  FactoryTabRecordFilters,
  FactoryTabRecordPayload,
  FactoryTabReport,
  FactoryTabReportPayload,
  FactoryTabReportRun,
  FactoryTabReportTypes,
  FactoryTabSchema,
  FactoryTabTypeMeta,
  FactoryTabWidget,
} from '../types'

export const getParentTabs = (filters: { factory?: number; active?: number } = {}) =>
  api.get<ParentTabFull[]>('/parent-tabs/', { params: filters }).then((r) => r.data)

export const createParentTab = (payload: Record<string, unknown>) =>
  api.post<ParentTabFull>('/parent-tabs/', payload).then((r) => r.data)

export const updateParentTab = (id: number, payload: Record<string, unknown>) =>
  api.patch<ParentTabFull>(`/parent-tabs/${id}/`, payload).then((r) => r.data)

export const deleteParentTab = (id: number) =>
  api.delete(`/parent-tabs/${id}/`)

export const getDashboardItems = (filters: { factory?: number; manage?: number } = {}) =>
  api.get<FactoryDashboardItem[]>('/dashboard-items/', { params: filters }).then((r) => r.data)

export const createDashboardItem = (payload: Record<string, unknown>) =>
  api.post<FactoryDashboardItem>('/dashboard-items/', payload).then((r) => r.data)

export const updateDashboardItem = (id: number, payload: Record<string, unknown>) =>
  api.patch<FactoryDashboardItem>(`/dashboard-items/${id}/`, payload).then((r) => r.data)

export const deleteDashboardItem = (id: number) =>
  api.delete(`/dashboard-items/${id}/`)

export const runDashboardItem = (id: number) =>
  api.get<FactoryDashboardItemRun>(`/dashboard-items/${id}/run/`).then((r) => r.data)

export const runAllDashboardItems = (
  filters: { factory?: number; manage?: number } = {},
  signal?: AbortSignal,
) =>
  api
    .get<{ items: FactoryDashboardItem[]; runs: Record<string, FactoryDashboardItemRun> }>(
      '/dashboard-items/run-all/',
      { params: filters, signal, timeout: 90000 },
    )
    .then((r) => r.data)

export const getPdfTemplates = (filters: { factory?: number; tab?: number; active?: number } = {}) =>
  api.get<PdfReportTemplate[]>('/pdf-templates/', { params: filters }).then((r) => r.data)

export const createPdfTemplate = (payload: Record<string, unknown>) =>
  api.post<PdfReportTemplate>('/pdf-templates/', payload).then((r) => r.data)

export const updatePdfTemplate = (id: number, payload: Record<string, unknown>) =>
  api.patch<PdfReportTemplate>(`/pdf-templates/${id}/`, payload).then((r) => r.data)

export const deletePdfTemplate = (id: number) =>
  api.delete(`/pdf-templates/${id}/`)

export const getFactoryTabTypes = () =>
  api.get<FactoryTabTypeMeta[]>('/factory-tabs/types/').then((r) => r.data)

export const getFactoryTabCardStats = (filters: { factory?: number; parent?: number } = {}) =>
  api
    .get<Record<string, { count: number; last_date: string | null }>>('/factory-tabs/card-stats/', {
      params: filters,
    })
    .then((r) => r.data)

export const getFactoryTabs = (filters: { factory?: number; active?: number } = {}) =>
  api.get<FactoryTabFull[]>('/factory-tabs/', { params: filters }).then((r) => r.data)

export const createFactoryTab = (payload: Record<string, unknown>) =>
  api.post<FactoryTabFull>('/factory-tabs/', payload).then((r) => r.data)

export const updateFactoryTab = (id: number, payload: Record<string, unknown>) =>
  api.patch<FactoryTabFull>(`/factory-tabs/${id}/`, payload).then((r) => r.data)

export const deleteFactoryTab = (id: number) =>
  api.delete(`/factory-tabs/${id}/`)

export const exportFactoryTabJson = (tabId: number) =>
  api.get<Record<string, unknown>>(`/factory-tabs/${tabId}/export-json/`).then((r) => r.data)

export const importFactoryTabJson = (payload: {
  factory: number
  parent?: number | string | null
  key?: string
  name?: string
  auto_rename?: boolean
  payload: Record<string, unknown>
}) => api.post<FactoryTabFull>('/factory-tabs/import-json/', payload).then((r) => r.data)

const _tabSchemaCache = new Map<number, FactoryTabSchema>()

export function invalidateFactoryTabSchema(tabId?: number) {
  if (tabId == null) _tabSchemaCache.clear()
  else _tabSchemaCache.delete(tabId)
}

export function getFactoryTabSchema(tabId: number, forceRefresh = false) {
  if (!forceRefresh && _tabSchemaCache.has(tabId)) {
    return Promise.resolve(_tabSchemaCache.get(tabId)!)
  }
  return api.get<FactoryTabSchema>(`/factory-tabs/${tabId}/schema/`).then((r) => {
    _tabSchemaCache.set(tabId, r.data)
    return r.data
  })
}

export interface TabFormulaVar {
  var: string
  label: string
  group: string
}

export function getFactoryTabFormulaVars(tabId: number) {
  return api.get<TabFormulaVar[]>(`/factory-tabs/${tabId}/formula-vars/`).then((r) => r.data)
}

export function validateTabFormula(tabId: number, expression: string) {
  return api
    .post<{ ok: boolean; errors: string[] }>('/formula/validate-tab/', {
      tab_id: tabId,
      expression,
    })
    .then((r) => r.data)
}

export interface FactoryTabRecordsPage {
  count: number
  total_records?: number
  next: string | null
  previous: string | null
  results: FactoryTabRecord[]
}

export interface AggStatBucket {
  sum: number
  avg: number
  min: number
  max: number
  last: number
  count: number
}

export interface DailySummaryDay {
  date: string
  record_count: number
  error_count: number
  single_hour: string
  line_names: string[]
  contractor_names: string[]
  outputs: Record<string, AggStatBucket>
  inputs: Record<string, AggStatBucket>
}

export interface DailySummaryResponse {
  count: number
  total_records: number
  overall: {
    outputs: Record<string, AggStatBucket>
    inputs: Record<string, AggStatBucket>
  }
  results: DailySummaryDay[]
}

export const getFactoryTabRecords = (
  filters: FactoryTabRecordFilters & {
    paginate_by?: 'day'
    ordering?: string
    compact?: 1 | 0
    search?: string
    search_field?: string
  } = {},
  page = 1,
  pageSize = 50,
  signal?: AbortSignal,
): Promise<FactoryTabRecordsPage> =>
  api
    .get<FactoryTabRecordsPage>('/factory-tab-records/', {
      params: { ...buildQuery(filters as Record<string, unknown>), page, page_size: pageSize },
      signal,
    })
    .then((r) => r.data)

export const getFactoryTabDailySummary = (
  filters: FactoryTabRecordFilters & {
    ordering?: string
    search?: string
    search_field?: string
  } = {},
  page = 1,
  pageSize = 100,
  signal?: AbortSignal,
): Promise<DailySummaryResponse> =>
  api
    .get<DailySummaryResponse>('/factory-tab-records/daily-summary/', {
      params: { ...buildQuery(filters as Record<string, unknown>), page, page_size: pageSize },
      signal,
    })
    .then((r) => r.data)

export const fetchAllFactoryTabRecords = (
  filters: FactoryTabRecordFilters & { search?: string; search_field?: string; compact?: 1 | 0 } = {},
  pageSize = 500,
) =>
  fetchAll<FactoryTabRecord>('/factory-tab-records/', filters as unknown as Record<string, unknown>, pageSize)

export const createFactoryTabRecord = (payload: FactoryTabRecordPayload) =>
  api.post<FactoryTabRecord>('/factory-tab-records/', payload).then((r) => r.data)

export interface BulkRecomputeTabRecordsResponse {
  updated_count: number
  failed_count: number
  total_matched: number
  errors: { id: number; date_from: string; error: string }[]
}

export const bulkRecomputeTabRecords = (payload: {
  tab: number
  ids?: number[]
  date_from?: string
  date_to?: string
  line?: number | string
  contractor?: number | string
}) =>
  api
    .post<BulkRecomputeTabRecordsResponse>('/factory-tab-records/bulk-recompute/', payload)
    .then((r) => r.data)

export interface BulkCreateTabRecordsResponse {
  batch_id?: number | null
  created_count: number
  failed_count: number
  results: { index: number; ok: boolean; id?: number; error?: string }[]
}

export const createFactoryTabRecordsBulk = (
  tabId: number,
  rows: Omit<FactoryTabRecordPayload, 'tab'>[],
  meta?: { batch_id?: number | null; source?: 'manual' | 'excel'; batch_label?: string },
) =>
  api
    .post<BulkCreateTabRecordsResponse>(
      '/factory-tab-records/bulk/',
      {
        tab: tabId,
        rows,
        ...(meta?.batch_id ? { batch_id: meta.batch_id } : {}),
        ...(meta?.source ? { source: meta.source } : {}),
        ...(meta?.batch_label ? { batch_label: meta.batch_label } : {}),
      },
      { timeout: 120000 },
    )
    .then((r) => r.data)

export interface FactoryTabBulkBatchItem {
  id: number
  source: 'manual' | 'excel' | string
  label: string
  initial_count: number
  remaining_count: number
  date_from: string | null
  date_to: string | null
  date_from_jalali: string
  date_to_jalali: string
  created_at: string | null
  created_at_jalali: string
  created_time: string
  created_by_name: string
}

export const listFactoryTabBulkBatches = (tabId: number) =>
  api
    .get<{ results: FactoryTabBulkBatchItem[]; count: number }>('/factory-tab-records/bulk-batches/', {
      params: { tab: tabId },
    })
    .then((r) => r.data)

export const deleteFactoryTabBulkBatch = (tabId: number, batchId?: number | 'latest') =>
  api
    .post<{ batch_id: number; deleted_count: number }>('/factory-tab-records/delete-bulk-batch/', {
      tab: tabId,
      ...(batchId != null ? { batch_id: batchId } : { batch_id: 'latest' }),
    })
    .then((r) => r.data)

export const getMatchingFactoryTabRecordIds = (
  filters: FactoryTabRecordFilters & {
    ordering?: string
    search?: string
    search_field?: string
  } = {},
) =>
  api
    .get<{ count: number; ids: number[] }>('/factory-tab-records/matching-ids/', {
      params: buildQuery(filters as Record<string, unknown>),
    })
    .then((r) => r.data)

export const bulkDeleteFactoryTabRecords = (tabId: number, ids: number[]) =>
  api
    .post<{ deleted_count: number }>(
      '/factory-tab-records/bulk-delete/',
      { tab: tabId, ids },
      { timeout: 120000 },
    )
    .then((r) => r.data)

export const updateFactoryTabRecord = (id: number, payload: FactoryTabRecordPayload) =>
  api.patch<FactoryTabRecord>(`/factory-tab-records/${id}/`, payload).then((r) => r.data)

export const deleteFactoryTabRecord = (id: number) =>
  api.delete(`/factory-tab-records/${id}/`)

export const getFactoryTabReports = (
  filters: { tab?: number; factory?: number; scope?: 'tab' | 'downtime'; active?: number } = {},
) =>
  api.get<FactoryTabReport[]>('/factory-tab-reports/', { params: filters }).then((r) => r.data)

export const getDowntimeReportSchema = (factoryId: number, tabId?: number) =>
  api
    .get<FactoryTabBrief>('/factory-tab-reports/downtime-schema/', {
      params: tabId ? { tab: tabId, factory: factoryId } : { factory: factoryId },
    })
    .then((r) => r.data)

export const createFactoryTabReport = (payload: FactoryTabReportPayload) =>
  api.post<FactoryTabReport>('/factory-tab-reports/', payload).then((r) => r.data)

export const updateFactoryTabReport = (id: number, payload: Partial<FactoryTabReportPayload>) =>
  api.patch<FactoryTabReport>(`/factory-tab-reports/${id}/`, payload).then((r) => r.data)

export const deleteFactoryTabReport = (id: number) =>
  api.delete(`/factory-tab-reports/${id}/`)

export const createFactoryTabWidget = (reportId: number, payload: Record<string, unknown>) =>
  api.post<FactoryTabWidget>(`/factory-tab-reports/${reportId}/widgets/`, payload).then((r) => r.data)

export const updateFactoryTabWidget = (reportId: number, widgetId: number, payload: Record<string, unknown>) =>
  api.patch<FactoryTabWidget>(`/factory-tab-reports/${reportId}/widgets/${widgetId}/`, payload).then((r) => r.data)

export const deleteFactoryTabWidget = (reportId: number, widgetId: number) =>
  api.delete(`/factory-tab-reports/${reportId}/widgets/${widgetId}/`)

export function runFactoryTabReport(
  reportId: number,
  params: Record<string, unknown> = {},
  signal?: AbortSignal,
) {
  return api
    .get<FactoryTabReportRun>(`/factory-tab-reports/${reportId}/run/`, { params, signal, timeout: 90000 })
    .then((r) => r.data)
}

export function previewFactoryTabWidget(
  reportId: number,
  widgetType: string,
  config: Record<string, unknown>,
  params: Record<string, unknown> = {},
) {
  return api
    .post<{ record_count: number; data: Record<string, unknown>; config: Record<string, unknown> }>(
      `/factory-tab-reports/${reportId}/preview-widget/`,
      { widget_type: widgetType, config, params },
    )
    .then((r) => r.data)
}

export function getFactoryTabReportTypes() {
  return api.get<FactoryTabReportTypes>('/factory-tab-reports/types/').then((r) => r.data)
}
