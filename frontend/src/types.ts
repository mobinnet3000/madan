export interface FailureReason {
  id: number
  tab?: number | null
  tab_name?: string | null
  title: string
}

export interface Shift {
  id: number
  line: number
  name: string
  start_time: string
  end_time: string
  is_active: boolean
}

export interface AttributeDef {
  name: string
  unit: string
}

export interface Device {
  id: number
  name: string
  code: string
  order: number
  template_name: string
  attributes_values: Record<string, number>
  attribute_defs: AttributeDef[]
  image: string | null
}

export type LineType = 'crushing' | 'processing' | 'conveying' | 'other'

export interface ProductionLine {
  id: number
  name: string
  description: string
  line_type: LineType
  template_name: string
  attributes_values: Record<string, number>
  attribute_defs: AttributeDef[]
  devices: Device[]
  shifts?: Shift[]
}

export interface Factory {
  id: number
  name: string
  address: string
  shifts: Shift[]
  lines: ProductionLine[]
  failure_reasons: FailureReason[]
  contractors: Contractor[]
  parent_tabs?: ParentTabBrief[]
  report_tabs?: FactoryTabBrief[]
}

export interface DeviceLog {
  id: number
  tab?: number | null
  tab_name?: string | null
  line: { id: number; name: string; factory: { id: number; name: string } }
  shift: Shift
  date: string
  date_jalali?: string
  day_of_week?: string
  device: Device | null
  failure_cause: FailureReason | null
  runtime_hours: number
  downtime_hours: number
  failure_description: string | null
  repair_description: string | null
  feed_tonnage: number
  product_tonnage: number
  tailing_tonnage: number
  efficiency: number | null
  created_at: string
}

export interface DeviceLogPayload {
  tab?: number | null
  line: number
  shift: number
  date: string
  device?: number | null
  failure_cause?: number | null
  runtime_hours: number
  downtime_hours: number
  failure_description?: string
  repair_description?: string
  feed_tonnage?: number
  product_tonnage?: number
  tailing_tonnage?: number
}

export interface LogFilters {
  tab?: number
  line?: number
  lines?: string
  shift?: number
  device?: number
  failure_cause?: number
  date?: string
  date_from?: string
  date_to?: string
  search?: string
  search_field?: string
}

export type Role = 'admin' | 'manager' | 'operator' | 'viewer'

export interface UserProfile {
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  role: Role
  factory: number | null
  factory_name: string | null
  phone: string
  is_superuser: boolean
  permissions: string[]
}

export interface ManagedUser {
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  is_active: boolean
  is_superuser: boolean
  role: Role
  factory: number | null
  factory_name: string | null
  phone: string
  permissions: { granted: string[]; denied: string[] }
  permissions_resolved: string[]
}

export interface PermissionDef {
  code: string
  label: string
  group: string
  tab_id?: number
  tab_name?: string
  parent_name?: string
  factory_id?: number
  factory_name?: string
}

export interface RoleMatrixData {
  roles: { value: Role; label: string }[]
  permissions: PermissionDef[]
  matrix: Record<Role, Record<string, boolean>>
  restricted_by_role?: Partial<Record<Role, string[]>>
}

export interface ActivityLogChange {
  key?: string
  field: string
  old: unknown
  new: unknown
}

export interface ActivityLogEntry {
  id: number
  username: string
  full_name?: string
  role: string
  action: 'login' | 'logout' | 'create' | 'update' | 'delete'
  model_name: string
  object_repr: string
  description: string
  factory_name: string | null
  ip: string | null
  user_agent?: string
  device_label?: string
  details?: {
    changes?: ActivityLogChange[]
    inputs?: Record<string, unknown>
    record_id?: number
    widget_id?: number
    widget_type?: string
    tab?: string
    report?: string
    date_jalali?: string
    line?: string | null
    contractor?: string | null
    device?: string
    shift?: string
    runtime_hours?: number
    downtime_hours?: number
    created_count?: number
    updated_count?: number
    failed_count?: number
    role?: string
    method?: string
    path?: string
    [k: string]: unknown
  }
  timestamp: string
  timestamp_jalali?: string
  date_jalali?: string
  time_tehran?: string
  weekday_fa?: string
}

// ── عملکرد بخش تولید (Actual Analysis داینامیک) ──
export interface ContractorOpt {  id: number
  name: string
  contact_name?: string
  phone?: string
}

export interface Contractor extends ContractorOpt {
  factory?: number
  factory_name?: string
  is_active?: boolean
}

// ── تناژ تحویلی خطوط تولید ──
export type TabFieldMode = 'required' | 'optional' | 'disabled'

// ── تب‌های کارخانه (داینامیک) ──
// پاسخ API برای ورودی/خروجی تب هم‌شکل FactoryTabInput/FactoryTabOutput است.
// فرم ثبت رکورد از «schema» استفاده می‌کند که «type» به‌جای «input_type» دارد.
export interface FactoryTabInputDef {
  id: number
  key: string
  name: string
  input_type: 'number' | 'text' | 'select'
  options?: string[]
  unit: string
  required: boolean
  order: number
  conditions?: {
    lines?: number[]
  }
}

export type OutputOnErrorMode = 'error' | 'store_error' | 'zero' | 'empty' | 'custom'

export interface OutputConditions {
  lines?: number[]
  on_error?: OutputOnErrorMode
  error_message?: string
  error_value?: string
}

export interface FactoryTabOutputDef {
  id: number
  key: string
  name: string
  unit: string
  formula: string
  order: number
  conditions?: OutputConditions
}

export interface FactoryTabInputSchema {
  id: number
  key: string
  name: string
  type: 'number' | 'text' | 'select'
  options: string[]
  required: boolean
  unit: string
  conditions?: {
    lines?: number[]
  }
}

export interface FactoryTabOutputSchema {
  id: number
  key: string
  name: string
  unit: string
  formula?: string
  conditions?: OutputConditions
}

export type FactoryTabRecordType = 'range' | 'daily'

export type FactoryTabIcon =
  | 'layers' | 'truck' | 'gauge' | 'flask' | 'activity' | 'bar-chart' | 'trending-up'
  | 'box' | 'clipboard-list' | 'database' | 'filter' | 'layers-3' | 'pie-chart'
  | 'line-chart' | 'package' | 'factory' | 'scale' | 'clock' | 'map-pin' | 'cpu'
  | 'wrench' | 'zap' | 'droplet' | 'thermometer' | 'settings' | 'target' | 'grid'

export type FactoryTabColor =
  | 'slate' | 'orange' | 'emerald' | 'violet' | 'sky' | 'rose' | 'teal' | 'amber'
  | 'indigo' | 'lime' | 'cyan' | 'fuchsia'

export const FACTORY_TAB_ICONS: FactoryTabIcon[] = [
  'layers', 'truck', 'gauge', 'flask', 'activity', 'bar-chart', 'trending-up',
  'box', 'clipboard-list', 'database', 'filter', 'layers-3', 'pie-chart',
  'line-chart', 'package', 'factory', 'scale', 'clock', 'map-pin', 'cpu',
  'wrench', 'zap', 'droplet', 'thermometer', 'settings', 'target', 'grid',
]

export const FACTORY_TAB_COLORS: FactoryTabColor[] = [
  'slate', 'orange', 'emerald', 'violet', 'sky', 'rose', 'teal', 'amber',
  'indigo', 'lime', 'cyan', 'fuchsia',
]

export interface ParentTabBrief {
  id: number
  key: string
  name: string
  description: string
  icon: FactoryTabIcon
  color: FactoryTabColor
  order: number
  is_active: boolean
  disabled_message?: string
}

export interface ParentTabFull extends ParentTabBrief {
  factory: number
  created_at: string
  updated_at: string
}

export type DashboardDateRangeMode = 'today' | '7d' | '30d' | 'jalali_month' | 'custom' | 'all'
export type DashboardColSpan = 'half' | 'full' | 'third'

export interface FactoryDashboardItem {
  id: number
  factory: number
  title: string
  report: number
  report_name: string
  report_scope: 'tab' | 'downtime'
  tab_id: number | null
  tab_name: string | null
  tab_type?: string | null
  parent_tab_name: string | null
  widget: number | null
  widget_title: string | null
  widget_type: string | null
  date_range_mode: DashboardDateRangeMode
  date_from: string | null
  date_to: string | null
  col_span: DashboardColSpan
  target_roles: Role[]
  target_users: number[]
  order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface FactoryDashboardItemRun {
  item: FactoryDashboardItem
  tab: FactoryTabBrief | null
  run: FactoryTabReportRun
}

export interface PdfReportTemplate {
  id: number
  factory: number
  scope: 'all' | 'tab' | 'downtime'
  tab: number | null
  tab_name: string | null
  title: string
  subtitle: string
  selected_widgets: number[]
  include_raw_table: boolean
  include_charts: boolean
  is_default: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export type FactoryTabTypeKey = 'simple' | 'downtime' | (string & {})

export interface DowntimeTabTypeConfig {
  allowed_line_ids?: number[]
  failure_reason_scope?: 'shared_and_own' | 'own_only'
}

export interface FactoryTabTypeMeta {
  key: FactoryTabTypeKey
  label: string
  badge_label: string
  description: string
  default_icon: FactoryTabIcon
  default_color: FactoryTabColor
  order: number
  capabilities: Record<string, boolean>
  default_type_config: Record<string, unknown>
}

export interface FactoryTabBrief {
  id: number
  parent?: number | null
  parent_name?: string | null
  tab_type?: FactoryTabTypeKey
  tab_type_label?: string
  tab_type_badge?: string
  type_config?: Record<string, unknown>
  key: string
  name: string
  description: string
  icon: FactoryTabIcon
  color: FactoryTabColor
  record_type: FactoryTabRecordType
  line_mode?: TabFieldMode
  contractor_mode?: TabFieldMode
  hour_mode?: TabFieldMode
  require_line: boolean
  contractor_required: boolean
  order: number
  is_active: boolean
  inputs: FactoryTabInputDef[]
  outputs: FactoryTabOutputDef[]
}

export interface FactoryTabFull extends FactoryTabBrief {
  factory: number
  created_at: string
  updated_at: string
}

export interface FactoryTabSchema {
  tab: {
    id: number
    key: string
    name: string
    record_type: FactoryTabRecordType
    require_line: boolean
    line_mode?: TabFieldMode
    contractor_mode?: TabFieldMode
    hour_mode?: TabFieldMode
  }
  contractor: { required: boolean; options: ContractorOpt[] }
  lines: { id: number; name: string }[]
  inputs: FactoryTabInputSchema[]
  outputs: FactoryTabOutputSchema[]
  cross_tabs?: { id: number; key: string; norm_key: string; name: string; record_type: string }[]
  defined: boolean
}

export interface FactoryTabRecord {
  id: number
  tab: FactoryTabBrief
  line: { id: number; name: string; factory: { id: number; name: string } } | null
  contractor: ContractorOpt | null
  date_from: string
  date_to: string
  date_from_jalali?: string
  date_to_jalali?: string
  hour: string | null
  inputs: Record<string, number | string>
  outputs: Record<string, number | string>
  note: string
  linked_records?: Record<string, number>
  linked_records_detail?: { tab_key: string; record_id: number; tab_name: string; line_name: string | null; date_from: string | null; date_to: string | null; hour: string | null; inputs: Record<string, unknown>; outputs: Record<string, unknown> }[]
  created_by: number | null
  created_at: string
}

export interface FactoryTabRecordPayload {
  tab: number
  line_id?: number | null
  contractor_id?: number | null
  date_from: string
  date_to: string
  hour?: string | null
  inputs: Record<string, number | string>
  linked_records?: Record<string, number>
  note?: string
}

export interface FactoryTabRecordFilters {
  tab?: number
  line?: number
  lines?: string
  contractor?: number
  date_from?: string
  date_to?: string
}

// ── گزارش‌های تب کارخانه ──
export interface FactoryTabReportMetric {
  key: string
  label: string
  formula: string
  unit: string
}

export interface FactoryTabReport {
  id: number
  scope?: 'tab' | 'downtime'
  factory?: number | null
  tab: number | null
  name: string
  description: string
  is_default: boolean
  order: number
  is_active: boolean
  filters: string[]
  metrics: FactoryTabReportMetric[]
  widgets?: FactoryTabWidget[]
  created_at: string
  updated_at: string
}

export type FactoryTabWidgetType =
  | 'kpi'
  | 'stat_table'
  | 'group_table'
  | 'chart'
  | 'filtered_list'
  | 'flowsheet'

export interface FilterRule {
  field: string
  op:
    | 'eq'
    | 'neq'
    | 'in'
    | 'not_in'
    | 'contains'
    | 'not_contains'
    | 'starts_with'
    | 'ends_with'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'between'
    | 'is_empty'
    | 'not_empty'
  value?: string
  value2?: string
  values?: string[]
}

export interface FilteredListColumn {
  key: string
  label: string
  type: 'date' | 'text' | 'number'
  unit?: string
}

export interface FilteredListRow {
  id: number
  cells: Record<string, string | number | null>
}

export interface FilteredListSummaryBucket {
  sum: number | null
  avg: number | null
  min: number | null
  max: number | null
  count: number
}

export interface FlowsheetCanvas {
  width: number
  height: number
  direction: 'rtl' | 'ltr'
  show_grid: boolean
  line_id?: number | null
  downtime_tab_id?: number | null
}

export interface FlowsheetZone {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  color: string
}

export type FlowsheetCalloutPosition = 'bottom' | 'top' | 'left' | 'right'
export type FlowsheetRowMode = 'agg' | 'count' | 'formula' | 'device_log' | 'text'
export type FlowsheetValueFormat = 'number' | 'hours' | 'percent'
export type FlowsheetHighlight = 'neutral' | 'danger' | 'warning' | 'success' | 'info'

export interface FlowsheetCalloutRowConfig {
  key: string
  label: string
  mode: FlowsheetRowMode
  field?: string
  stat?: string
  filters?: FilterRule[]
  formula?: string
  dl_metric?: 'downtime_sum' | 'runtime_sum' | 'log_count' | 'efficiency_avg' | 'useful_pct'
  downtime_tab_id?: number | null
  text?: string
  unit?: string
  format?: FlowsheetValueFormat
  highlight?: FlowsheetHighlight
  warn_above?: number | null
  danger_above?: number | null
}

export interface FlowsheetCalloutItem {
  key: string
  label: string
  value: string | number | null
  unit: string
  format: FlowsheetValueFormat
  highlight: FlowsheetHighlight
  status: 'normal' | 'warning' | 'danger'
  error?: string | null
}

export interface FlowsheetNodeConfig {
  id: string
  label: string
  code: string
  icon: string
  stage: string
  color: string
  x: number
  y: number
  device_id?: number | null
  filters: FilterRule[]
  callout: {
    enabled: boolean
    position: FlowsheetCalloutPosition
    title: string
    rows: FlowsheetCalloutRowConfig[]
  }
}

export interface FlowsheetNodeResult {
  id: string
  label: string
  code: string
  icon: string
  stage: string
  color: string
  x: number
  y: number
  device_id?: number | null
  matched_records: number
  callout: {
    enabled: boolean
    position: FlowsheetCalloutPosition
    title: string
    items: FlowsheetCalloutItem[]
  }
}

export interface FlowsheetEdge {
  id: string
  from: string
  to: string
  from_port?: 'top' | 'bottom' | 'left' | 'right'
  to_port?: 'top' | 'bottom' | 'left' | 'right'
  style: 'solid' | 'dashed' | 'dotted'
  routing: 'orthogonal' | 'curved' | 'straight'
  color: string
  label: string
  animated?: boolean
}

export interface FactoryTabWidget {
  id: number
  widget_type: FactoryTabWidgetType
  title: string
  order: number
  is_active: boolean
  config: Record<string, unknown>
}

export interface FactoryTabReportPayload {
  scope?: 'tab' | 'downtime'
  factory?: number | null
  tab?: number | null
  name: string
  description?: string
  is_default?: boolean
  order?: number
  is_active?: boolean
  filters?: string[]
  metrics?: FactoryTabReportMetric[]
}

export interface WidgetLayoutConfig {
  section?: string
  parent_id?: number | null
  col_span?: 'full' | 'half' | 'third'
  collapsible?: boolean
  collapsed?: boolean
}

export interface KpiDisplayConfig {
  layout_mode?: 'grid' | 'stack' | 'table'
  columns?: 'auto' | 1 | 2 | 3 | 4 | 6
  table_orientation?: 'rows' | 'columns'
  show_sub_stats?: boolean
}

export interface KpiOperationStep {
  op: '+' | '-' | '*' | '/'
  source: 'number' | 'field' | 'card' | 'metric' | 'record_count'
  value?: number | string
  field?: string
  stat?: string
  scope?: 'card' | 'all' | 'custom'
  rules?: FilterRule[]
  match?: 'all' | 'any'
  search?: string
  card_key?: string
  metric?: string
}

export interface ReportKpiCard {
  key?: string
  label: string
  value: number | string | null
  unit?: string
  sub: Record<string, number | null>
  filtered?: boolean
  matched_count?: number
  error?: string | null
  hidden?: boolean
  col_span?: 1 | 2
}

export interface ReportWidgetData {
  cards?: ReportKpiCard[]
  display?: KpiDisplayConfig
  columns?: string[]
  rows?: Record<string, unknown>[]
  total?: Record<string, unknown> | null
  chart?: 'bar' | 'line' | 'pie'
  value_label?: string
  points?: { x: string; label: string; value: number | null }[]
  // filtered_list fields
  total_records?: number
  total_matched?: number
  truncated?: boolean
  summary?: Record<string, FilteredListSummaryBucket>
  show_summary?: boolean
  rules?: FilterRule[]
  match?: 'all' | 'any'
  search?: string
  sort_by?: string
  sort_dir?: 'asc' | 'desc'
  // flowsheet fields
  canvas?: FlowsheetCanvas
  zones?: FlowsheetZone[]
  nodes?: FlowsheetNodeResult[]
  edges?: FlowsheetEdge[]
}

export interface ReportWidgetResult {
  id: number
  type: FactoryTabWidgetType
  title: string
  order?: number
  layout?: WidgetLayoutConfig
  data?: ReportWidgetData
  error?: string
}

export interface ReportMetricResult {
  key: string
  label: string
  unit: string
  value: number | null
  error?: string | null
}

export interface FactoryTabReportRun {
  report: { id: number; name: string; tab: { id: number; key: string; name: string } }
  filters_applied: Record<string, string>
  record_count: number
  metrics: ReportMetricResult[]
  widgets: ReportWidgetResult[]
  meta: { engine: string; generated_at: string; max_records: number; widget_types: string[] }
}

export interface FactoryTabReportTypes {
  widget_types: string[]
  widget_labels: Record<string, string>
  aggregations: string[]
  group_bys: string[]
  filters: string[]
}
