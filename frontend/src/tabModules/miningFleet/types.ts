export interface ChoiceItem {
  value: string
  label: string
}

export interface FleetCapabilities {
  can_view: boolean
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_reports: boolean
  can_manage: boolean
  can_approve_reports: boolean
  can_manage_costs: boolean
}

export interface OperationalLocation {
  id: number
  tab: number
  code: string
  name: string
  location_type: 'area' | 'loading_point' | 'dumping_point' | 'stockpile' | 'processing_plant'
  location_type_display: string
  parent_area: number | null
  parent_area_name: string
  nominal_distance_km: string | number | null
  elevation_m: string | number | null
  is_active: boolean
  notes: string
}

export interface MaterialCategory {
  id: number
  tab: number
  code: string
  name: string
  classification: 'ore' | 'waste' | 'low_grade_ore' | 'other'
  classification_display: string
  color: string
  is_active: boolean
  is_system: boolean
  order: number
}

export interface FleetEquipmentGroup {
  id: number
  tab: number
  name: string
  operating_location: number | null
  operating_location_name: string
  description: string
  is_active: boolean
  equipment_count: number
}

export interface MiningEquipment {
  id: number
  tab: number
  equipment_code: string
  name: string
  category: string
  category_display: string
  is_loader: boolean
  is_hauler: boolean
  manufacturer: string
  model_name: string
  serial_number: string
  rated_capacity: string | number | null
  capacity_unit: string
  max_payload_limit_ton: string | number | null
  nominal_hourly_capacity_tph: string | number | null
  operating_location: number | null
  operating_location_name: string
  equipment_group: number | null
  equipment_group_name: string
  assigned_loader: number | null
  assigned_loader_code: string
  assigned_loader_name: string
  assigned_shift: string
  assigned_operator: string
  acquisition_date: string | null
  acquisition_date_jalali: string
  status: 'active' | 'operating' | 'idle' | 'under_maintenance' | 'out_of_service'
  status_display: string
  is_archived: boolean
  technical_specs: string
  maintenance_notes: string
  asset_cost_center_code: string
  linked_device: number | null
  linked_device_name: string
  external_telemetry_id: string
  created_by_name: string
}

export interface FleetDowntimeCategory {
  id: number
  tab: number
  code: string
  name: string
  is_planned: boolean
  color: string
  description: string
  is_active: boolean
  is_system: boolean
  order: number
  records_count: number
}

export interface FleetDowntimeRecord {
  id: number
  tab: number
  daily_report: number | null
  equipment: number
  equipment_code: string
  equipment_name: string
  equipment_category: string
  category: number
  category_name: string
  category_color: string
  category_is_planned: boolean
  operating_location: number | null
  operating_location_name: string
  date: string
  date_jalali: string
  shift_name: string
  operator_name: string
  duration_hours: string | number
  description: string
  corrective_action: string
  data_source: string
  created_by_name: string
}

export interface DailyEquipmentReport {
  id: number
  tab: number
  date: string
  date_jalali: string
  shift_name: string
  equipment: number
  equipment_code: string
  equipment_name: string
  equipment_category: string
  equipment_category_display: string
  assigned_loader: number | null
  assigned_loader_code: string
  operator_name: string
  operating_location: number | null
  operating_location_name: string
  loading_location: number | null
  loading_location_name: string
  dumping_location: number | null
  dumping_location_name: string
  material_category: number | null
  material_name: string
  scheduled_hours: string | number
  actual_working_hours: string | number
  effective_operating_hours: string | number
  planned_maintenance_hours: string | number
  unplanned_downtime_hours: string | number
  downtime_reasons_summary: string
  transported_tonnage: string | number
  cycles_count: number
  fuel_consumption_liters: string | number
  avg_loading_time_min: string | number | null
  avg_truck_waiting_time_min: string | number | null
  avg_loaded_haul_min: string | number | null
  avg_empty_return_min: string | number | null
  avg_queueing_min: string | number | null
  avg_dumping_min: string | number | null
  operational_notes: string
  computed: {
    total_downtime_hours: number
    availability_pct: number | null
    utilization_pct: number | null
    avg_payload_ton: number | null
    productivity_tph: number | null
    fuel_per_ton: number | null
  }
  data_source: string
  data_source_display: string
  downtime_items: FleetDowntimeRecord[]
  status: 'draft' | 'submitted' | 'approved' | 'rejected'
  status_display: string
  submitted_by_name: string
  approved_by_name: string
  rejection_reason: string
}

export interface HaulageCycleRecord {
  id: number
  tab: number
  date: string
  date_jalali: string
  shift_name: string
  truck: number
  truck_code: string
  truck_name: string
  loader: number | null
  loader_code: string
  loader_name: string
  operator_name: string
  loading_location: number | null
  loading_location_name: string
  dumping_location: number | null
  dumping_location_name: string
  material_category: number
  material_name: string
  material_class: string
  payload_tonnage: string | number
  haul_distance_km: string | number | null
  queueing_min: string | number
  loading_min: string | number
  loaded_haul_min: string | number
  dumping_min: string | number
  empty_return_min: string | number
  next_cycle_wait_min: string | number
  total_cycle_min: string | number
  total_cycle_with_wait_min: string | number
  is_valid_cycle: boolean
  data_source: string
  data_source_display: string
  notes: string
  created_by_name: string
}

export interface MaterialMovementRecord {
  id: number
  tab: number
  date: string
  date_jalali: string
  shift_name: string
  loading_location: number | null
  loading_location_name: string
  dumping_location: number | null
  dumping_location_name: string
  destination: string
  equipment: number
  equipment_code: string
  equipment_name: string
  loader: number | null
  loader_code: string
  material_category: number
  material_name: string
  material_class: string
  tonnage: string | number
  cycles_count: number
  grade_pct: string | number | null
  notes: string
  data_source: string
  approval_status: string
}

export interface MiningProductionTarget {
  id: number
  tab: number
  title: string
  period_from: string
  period_from_jalali: string
  period_to: string
  period_to_jalali: string
  material_category: number | null
  material_name: string
  operating_location: number | null
  operating_location_name: string
  planned_tonnage: string | number
  planned_stripping_ratio: string | number | null
  planned_cost: string | number
  notes: string
}

export interface FleetOperationalExpense {
  id: number
  tab: number
  date: string
  date_jalali: string
  shift_name: string
  category: string
  category_display: string
  equipment: number | null
  equipment_code: string
  equipment_name: string
  operating_location: number | null
  operating_location_name: string
  material_category: number | null
  material_name: string
  amount: string | number
  fuel_liters: string | number | null
  allocation_rule: string
  allocation_rule_display: string
  already_in_asset_management: boolean
  invoice_number: string
  description: string
}

export interface FleetBootstrap {
  tab: {
    id: number
    key: string
    name: string
    factory_id: number
    factory_name: string
    type_config: Record<string, any>
  }
  capabilities: FleetCapabilities
  locations: OperationalLocation[]
  material_categories: MaterialCategory[]
  equipment_groups: FleetEquipmentGroup[]
  equipments: MiningEquipment[]
  downtime_categories: FleetDowntimeCategory[]
  factory_devices: { id: number; name: string; code: string; line__name: string }[]
  shift_options: string[]
  choices: {
    equipment_categories: ChoiceItem[]
    equipment_statuses: ChoiceItem[]
    location_types: ChoiceItem[]
    material_classes: ChoiceItem[]
    expense_categories: ChoiceItem[]
    allocation_rules: ChoiceItem[]
    data_sources: ChoiceItem[]
    report_indicators: { key: string; label: string }[]
  }
}

export interface FleetFilterState {
  equipment: string
  equipment_category: string
  shift: string
  operator: string
  operating_location: string
  loading_location: string
  dumping_location: string
  material_category: string
  date_from: string
  date_to: string
  granularity: 'daily' | 'weekly' | 'monthly'
}

export const EMPTY_FLEET_FILTERS: FleetFilterState = {
  equipment: '',
  equipment_category: '',
  shift: '',
  operator: '',
  operating_location: '',
  loading_location: '',
  dumping_location: '',
  material_category: '',
  date_from: '',
  date_to: '',
  granularity: 'daily',
}
