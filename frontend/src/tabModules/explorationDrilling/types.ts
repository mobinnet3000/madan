export interface ChoiceOption {
  value: string
  label: string
}

export interface IndicatorOption {
  key: string
  label: string
}

export interface ExplorationDrillingCapabilities {
  can_view: boolean
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_reports: boolean
  can_manage: boolean
  can_approve_reports: boolean
  can_review_core: boolean
  can_manage_costs: boolean
}

export interface ExplorationProject {
  id: number
  tab: number
  code: string
  name: string
  location: string
  description: string
  start_date: string | null
  start_date_jalali: string
  planned_end_date: string | null
  planned_end_date_jalali: string
  actual_end_date: string | null
  actual_end_date_jalali: string
  planned_total_meters: string | number
  planned_budget: string | number
  currency: string
  status: 'planned' | 'active' | 'suspended' | 'completed' | 'archived'
  status_display: string
  is_archived: boolean
  project_manager_name: string
  notes: string
  planned_holes_count: number
  completed_holes_count: number
  active_holes_count: number
  holes_planned_meters: number
  completed_meters: number
  remaining_meters: number
  completion_pct: number
  created_by_name: string
  created_at: string
  updated_at: string
}

export interface DrillingEquipment {
  id: number
  tab: number
  code: string
  name: string
  rig_type: string
  rig_type_display: string
  manufacturer: string
  model_name: string
  serial_number: string
  max_depth_capacity_m: string | number | null
  contractor: number | null
  contractor_name: string
  linked_device: number | null
  linked_device_name: string
  status: 'active' | 'maintenance' | 'standby' | 'decommissioned'
  status_display: string
  hourly_operating_cost: string | number
  notes: string
  created_by_name: string
  created_at: string
}

export interface DrillHole {
  id: number
  tab: number
  project: number
  project_code: string
  project_name: string
  hole_code: string
  planned_depth: string | number
  actual_depth: string | number
  remaining_depth: number
  progress_pct: number
  coord_x: string | number | null
  coord_y: string | number | null
  coord_z: string | number | null
  azimuth: string | number | null
  dip: string | number | null
  start_date: string | null
  start_date_jalali: string
  completion_date: string | null
  completion_date_jalali: string
  contractor: number | null
  contractor_name: string
  equipment: number | null
  equipment_code: string
  equipment_name: string
  drilling_method: string
  drilling_method_display: string
  core_diameter: string
  technical_specs: string
  status: 'planned' | 'in_progress' | 'completed' | 'suspended' | 'cancelled'
  status_display: string
  notes: string
  created_by_name: string
  created_at: string
}

export interface DrillingDowntimeCategory {
  id: number
  tab: number
  code: string
  name: string
  description: string
  color: string
  is_planned: boolean
  is_active: boolean
  is_system: boolean
  order: number
  records_count: number
}

export interface DrillingDowntimeRecord {
  id: number
  tab: number
  daily_report: number | null
  category: number
  category_name: string
  category_color: string
  category_is_planned: boolean
  equipment: number
  equipment_code: string
  equipment_name: string
  drill_hole: number | null
  drill_hole_code: string
  project_id: number | null
  project_name: string
  contractor: number | null
  contractor_name: string
  date: string
  date_jalali: string
  shift_name: string
  duration_hours: string | number
  description: string
  corrective_action: string
  created_by_name: string
  created_at: string
}

export interface DailyDrillingReport {
  id: number
  tab: number
  date: string
  date_jalali: string
  shift_name: string
  shift: number | null
  project_id: number
  project_code: string
  project_name: string
  equipment: number
  equipment_code: string
  equipment_name: string
  drill_hole: number
  drill_hole_code: string
  contractor: number | null
  contractor_name: string
  operator_name: string
  start_depth: string | number
  end_depth: string | number
  scheduled_hours: string | number
  actual_operating_hours: string | number
  effective_drilling_hours: string | number
  setup_hours: string | number
  downtime_hours: string | number
  downtime_reasons_summary: string
  recovered_core_length: string | number
  operational_notes: string
  drilled_meters: string | number
  drilling_rate: string | number | null
  time_utilization_pct: string | number | null
  core_recovery_pct: string | number | null
  computed: {
    drilled_meters: number
    drilling_rate: number | null
    time_utilization_pct: number | null
    core_recovery_pct: number | null
  }
  downtime_items: DrillingDowntimeRecord[]
  status: 'draft' | 'submitted' | 'approved' | 'rejected'
  status_display: string
  submitted_by_name: string
  approved_by_name: string
  approved_at: string | null
  rejection_reason: string
  created_by_name: string
  updated_by_name: string
  created_at: string
  updated_at: string
}

export interface CoreRecoveryRecord {
  id: number
  tab: number
  drill_hole: number
  drill_hole_code: string
  project_id: number
  project_name: string
  daily_report: number | null
  run_number: string
  box_number: string
  depth_from: string | number
  depth_to: string | number
  drilled_interval_length: string | number
  recovered_core_length: string | number
  core_recovery_pct: string | number
  effective_cr_pct: number
  lithology: string
  alteration_notes: string
  review_status: 'pending' | 'reviewed' | 'corrected'
  review_status_display: string
  override_cr_pct: string | number | null
  review_notes: string
  reviewed_by_name: string
  reviewed_at: string | null
  images_count: number
  created_by_name: string
  created_at: string
}

export interface CoreImage {
  id: number
  tab: number
  drill_hole: number
  drill_hole_code: string
  project_id: number
  project_name: string
  core_record: number | null
  image: string
  image_url: string | null
  box_number: string
  depth_from: string | number
  depth_to: string | number
  captured_at: string | null
  captured_at_jalali: string
  image_width_px: number | null
  image_height_px: number | null
  scale_reference_present: boolean
  scale_mm_per_pixel: string | number | null
  core_arrangement: string
  core_arrangement_display: string
  image_quality: string
  image_quality_display: string
  fracture_distinction_verified: boolean
  cv_analysis_status: string
  cv_analysis_status_display: string
  rqd_readiness_warnings: string[]
  notes: string
  created_by_name: string
  created_at: string
}

export interface RQDMeasurement {
  id: number
  tab: number
  drill_hole: number
  drill_hole_code: string
  project_id: number
  project_name: string
  core_record: number | null
  depth_from: string | number
  depth_to: string | number
  total_run_length: string | number
  intact_pieces_cm: number[]
  qualifying_pieces_count: number
  qualifying_pieces_sum_m: string | number
  rqd_pct: string | number
  effective_rqd_pct: number
  quality_class: string
  natural_fracture_count: number | null
  drilling_induced_fracture_count: number | null
  measurement_method: string
  measurement_method_display: string
  review_status: 'pending' | 'reviewed' | 'corrected'
  review_status_display: string
  override_rqd_pct: string | number | null
  review_notes: string
  reviewed_by_name: string
  reviewed_at: string | null
  created_by_name: string
  created_at: string
}

export interface DrillingPlannedBudget {
  id: number
  tab: number
  project: number
  project_code: string
  project_name: string
  drill_hole: number | null
  drill_hole_code: string
  equipment: number | null
  equipment_code: string
  contractor: number | null
  contractor_name: string
  category: string
  category_display: string
  planned_amount: string | number
  planned_cost_per_meter: string | number | null
  period_from: string | null
  period_from_jalali: string
  period_to: string | null
  period_to_jalali: string
  notes: string
  created_by_name: string
  created_at: string
}

export interface DrillingExpense {
  id: number
  tab: number
  project: number
  project_code: string
  project_name: string
  drill_hole: number | null
  drill_hole_code: string
  equipment: number | null
  equipment_code: string
  equipment_name: string
  contractor: number | null
  contractor_name: string
  date: string
  date_jalali: string
  category: string
  category_display: string
  amount: string | number
  quantity: string | number | null
  unit: string
  unit_cost: string | number | null
  invoice_number: string
  description: string
  approval_status: 'draft' | 'approved' | 'rejected'
  approval_status_display: string
  created_by_name: string
  created_at: string
}

export interface ExplorationBootstrap {
  tab: {
    id: number
    key: string
    name: string
    factory_id: number
    factory_name: string
    type_config: Record<string, any>
  }
  capabilities: ExplorationDrillingCapabilities
  projects: ExplorationProject[]
  drill_holes: DrillHole[]
  equipments: DrillingEquipment[]
  downtime_categories: DrillingDowntimeCategory[]
  contractors: { id: number; name: string; contact_name: string; phone: string }[]
  factory_devices: { id: number; name: string; code: string; line__name: string }[]
  shift_options: string[]
  choices: {
    project_statuses: ChoiceOption[]
    hole_statuses: ChoiceOption[]
    drilling_methods: ChoiceOption[]
    rig_types: ChoiceOption[]
    equipment_statuses: ChoiceOption[]
    expense_categories: ChoiceOption[]
    core_arrangements: ChoiceOption[]
    image_qualities: ChoiceOption[]
    rqd_methods: ChoiceOption[]
    report_indicators: IndicatorOption[]
  }
}

export interface DrillingFilterState {
  project: string
  drill_hole: string
  equipment: string
  contractor: string
  shift: string
  date_from: string
  date_to: string
  granularity: 'daily' | 'weekly' | 'monthly'
}

export const EMPTY_FILTERS: DrillingFilterState = {
  project: '',
  drill_hole: '',
  equipment: '',
  contractor: '',
  shift: '',
  date_from: '',
  date_to: '',
  granularity: 'daily',
}
