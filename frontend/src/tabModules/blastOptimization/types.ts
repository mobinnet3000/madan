/** تایپ‌های جامع ماژول بهینه‌سازی انفجار و آنالیز هوشمند خردایش سنگ (AI Rock Fragmentation). */

export interface ReferenceObjectItem {
  id: number
  tab: number
  code: string
  name: string
  category: string
  shape: 'circle' | 'rectangle' | 'line'
  shape_label: string
  width_mm: number
  height_mm: number | null
  default_unit: 'mm' | 'cm' | 'm'
  tolerance_pct: number
  visual_cues: string
  description: string
  is_system: boolean
  is_active: boolean
  order: number
}

export interface CrusherAcceptanceProfile {
  id: number
  tab: number
  name: string
  crusher_type: string
  max_acceptance_size_mm: number
  optimal_min_mm: number
  optimal_max_mm: number
  fine_threshold_mm: number
  coarse_threshold_mm: number
  max_oversize_pct: number
  is_default: boolean
  notes: string
}

export interface VisionModelOption {
  id: string
  label: string
  family: string
  provider: string
  recommended: boolean
  supports_vision: boolean
  verified_live: boolean | null
  notes: string
}

export interface FragmentationModelVersion {
  id: number
  version_code: string
  name: string
  provider: 'avalai_vision' | 'external_cv_service'
  provider_label: string
  model_identifier: string
  endpoint_url: string
  status: 'draft' | 'evaluating' | 'approved' | 'active' | 'rolled_back' | 'archived'
  status_label: string
  is_shared_model: boolean
  dataset_version: number | null
  dataset_version_code: string | null
  validation_metrics: Record<string, any>
  supports_vision_segmentation: boolean
  deployed_at: string | null
  approved_by_name: string | null
  notes: string
  created_at: string
}

export interface TrainingDatasetVersion {
  id: number
  version_code: string
  name: string
  description: string
  status: string
  sample_count: number
  validated_sample_count: number
  metrics_summary: Record<string, any>
  created_at: string
}

export interface SharedLearningPolicy {
  id: number
  tab: number
  participate_in_shared_training: boolean
  auto_select_useful_samples: boolean
  require_expert_validation_before_training: boolean
  contract_reference: string
  opt_out_reason: string
  updated_by_name: string | null
  updated_at: string
}

export interface TrainingSampleRecord {
  id: number
  analysis: number
  analysis_title: string
  analysis_date: string
  selected_model_id: string
  quality_score: number | null
  fragment_count: number
  eligibility_status: string
  eligibility_label: string
  ground_truth_status: string
  ground_truth_label: string
  selection_score: number
  selection_reasons: string[]
  dataset_version: number | null
  dataset_version_code: string | null
  reviewed_by_name: string | null
  reviewed_at: string | null
  review_notes: string
  created_at: string
}

export interface DetectedFragment {
  id: number
  fragment_index: number
  polygon_norm: number[][]
  bbox_norm: number[]
  centroid_norm: number[]
  pixel_area: number
  pixel_perimeter: number
  major_axis_px: number
  minor_axis_px: number
  equivalent_diameter_mm: number
  major_axis_mm: number
  minor_axis_mm: number
  area_cm2: number
  size_class: 'fine' | 'medium' | 'coarse' | 'oversize'
  size_class_label: string
  confidence: number
  is_partially_occluded: boolean
  touches_border: boolean
  label_note: string
}

export interface CalibrationResult {
  calibrated: boolean
  detection_method: 'auto_ai' | 'manual_fallback' | 'none'
  reference_name: string
  reference_shape: string
  reference_real_width_mm: number
  reference_real_height_mm: number | null
  bbox_norm: number[] | null
  reference_objects?: {
    bbox_norm: number[]
    shape?: string
    cy_norm?: number
    pixel_span?: number
    mm_per_pixel?: number
    confidence?: number
  }[]
  depth_scale_model?: {
    mode: string
    y_far: number
    mm_per_px_far: number
    y_near: number
    mm_per_px_near: number
  } | null
  pixel_width: number
  pixel_height: number
  pixel_span: number
  mm_per_pixel: number | null
  detection_confidence: number
  visibility: string
  observed_aspect_ratio?: number
  aspect_distortion_pct?: number
  perspective_distortion_risk: 'low' | 'medium' | 'high'
  depth_difference_risk: 'low' | 'medium' | 'high'
  ai_notes?: string
  calibration_score: number
  warnings: string[]
}

export interface QualityComponent {
  key: string
  label: string
  score: number
  weight_pct: number
}

export interface QualityMetrics {
  quality_score: number
  quality_status: 'high_confidence' | 'medium_confidence' | 'low_confidence' | 'analysis_unavailable'
  quality_label: string
  mean_segmentation_confidence_pct?: number
  occluded_fragments_pct?: number
  border_fragments_pct?: number
  segmented_coverage_pct?: number
  image_metrics?: {
    width: number
    height: number
    megapixels: number
    mean_brightness: number
    rms_contrast: number
    laplacian_variance: number
    sharpness_score: number
    resolution_score: number
  }
  components: QualityComponent[]
  warnings: string[]
}

export interface CrusherAssessment {
  status: 'suitable' | 'marginal_warning' | 'marginal_fine' | 'unsuitable_oversize' | 'unavailable'
  status_label: string
  profile_name: string
  crusher_type?: string
  max_acceptance_size_mm?: number
  optimal_min_mm?: number
  optimal_max_mm?: number
  max_oversize_pct?: number
  estimated_exceeding_pct?: number
  estimated_fine_pct?: number
  estimated_medium_pct?: number
  estimated_coarse_pct?: number
  estimated_d80_mm?: number
  estimated_dmax_mm?: number
  d80_within_optimal?: boolean
  recommendations?: string[]
  is_photographic_estimate?: boolean
  disclaimer: string
}

export interface SizeDistributionData {
  histogram?: {
    label: string
    min_mm: number
    max_mm: number | null
    count: number
    frequency_pct: number
    weighted_pct: number
  }[]
  cumulative_passing?: {
    size_mm: number
    passing_pct: number
    count_passing_pct: number
  }[]
  cumulative_markers?: {
    d20_mm: number | null
    d50_mm: number | null
    d80_mm: number | null
    d90_mm: number | null
  }
  frequency_distribution?: {
    range_label: string
    center_mm: number
    count: number
    pct: number
  }[]
  size_class_distribution?: {
    key: string
    label: string
    count: number
    pct: number
    color: string
  }[]
}

export interface FragmentationAnalysisBrief {
  id: number
  tab: number
  title: string
  analysis_date: string
  date_jalali: string
  mine_project: string
  mining_area_bench: string
  blast_code: string
  reference_mode: 'standard' | 'manual'
  reference_name: string
  reference_real_width_mm: number
  selected_provider?: 'avalai_vision' | 'gemini_direct' | 'external_cv_service'
  selected_model_id: string
  model_version_code: string | null
  methodology: 'area_weighted_2d' | 'count_weighted_2d'
  processing_status: 'pending' | 'queued' | 'processing' | 'completed' | 'analysis_unavailable' | 'failed'
  processing_status_label: string
  status_message: string
  quality_score: number | null
  quality_status: 'high_confidence' | 'medium_confidence' | 'low_confidence' | 'analysis_unavailable'
  quality_status_label: string
  fragment_count: number
  d20_mm: number | null
  d50_mm: number | null
  d80_mm: number | null
  d90_mm: number | null
  dmax_mm: number | null
  mean_size_mm: number | null
  fine_pct: number | null
  medium_pct: number | null
  coarse_pct: number | null
  oversize_pct: number | null
  crusher_profile_name: string | null
  has_processed_image: boolean
  processing_duration_ms: number | null
  created_by_name: string | null
  created_at: string
}

export interface FragmentationAnalysisDetail extends FragmentationAnalysisBrief {
  notes: string
  image_width: number
  image_height: number
  image_size_bytes: number
  image_sha256: string
  reference_catalog: number | null
  reference_shape: 'circle' | 'rectangle' | 'line'
  reference_real_height_mm: number | null
  reference_unit: 'mm' | 'cm' | 'm'
  reference_notes: string
  manual_reference_bbox: number[] | null
  calibration_result: CalibrationResult
  model_version: number | null
  error_detail: string
  processing_started_at: string | null
  processing_completed_at: string | null
  raw_ai_metadata: Record<string, any>
  min_size_mm: number | null
  median_size_mm: number | null
  std_dev_mm: number | null
  size_distribution: SizeDistributionData
  statistics_detail: Record<string, any>
  quality_metrics: QualityMetrics
  crusher_profile: number | null
  crusher_assessment: CrusherAssessment
  original_image_api_url: string
  processed_image_api_url: string | null
  training_sample_summary: {
    id: number
    eligibility_status: string
    eligibility_label: string
    ground_truth_status: string
    ground_truth_label: string
    selection_score: number
    selection_reasons: string[]
  } | null
  fragments: DetectedFragment[]
  report_files: {
    id: number
    report_type: string
    report_type_label: string
    file_name: string
    file_size_bytes: number
    generated_by_name: string | null
    created_at: string
  }[]
  updated_at: string
}

export interface FragmentationComparisonItem {
  id: number
  tab: number
  title: string
  notes: string
  analyses: number[]
  analyses_summary: FragmentationAnalysisBrief[]
  created_by_name: string | null
  created_at: string
}

export interface BlastBootstrap {
  tab: {
    id: number
    name: string
    key: string
    description: string
    factory_id: number
    factory_name: string
    type_config: Record<string, any>
  }
  capabilities: {
    can_view: boolean
    can_create: boolean
    can_edit: boolean
    can_delete: boolean
    can_reports: boolean
    can_manage: boolean
    can_manage_crusher: boolean
    can_manage_reference_catalog: boolean
    can_manage_models: boolean
    can_review_training_samples: boolean
  }
  summary: {
    total_analyses: number
    completed_analyses: number
    avg_d80_mm: number | null
    avg_d50_mm: number | null
    avg_quality_score: number | null
  }
  ai_config: {
    provider: string
    default_model_id: string
    default_methodology: 'area_weighted_2d' | 'count_weighted_2d'
    external_cv_endpoint: string
    avalai_configured: boolean
    avalai_base_url: string
    live_models_fetched: boolean
    models_catalog: VisionModelOption[]
    gemini_direct_configured?: boolean
    gemini_direct_key_type?: string
    gemini_direct_default_model?: string
    gemini_live_models_fetched?: boolean
    gemini_models_catalog?: VisionModelOption[]
  }
  reference_objects: ReferenceObjectItem[]
  crusher_profiles: CrusherAcceptanceProfile[]
  model_versions: FragmentationModelVersion[]
  dataset_versions: TrainingDatasetVersion[]
  learning_policy: SharedLearningPolicy
  choices: {
    reference_shapes: { value: string; label: string }[]
    units: { value: string; label: string }[]
    methodologies: { value: string; label: string }[]
    quality_statuses: { value: string; label: string }[]
    model_providers: { value: string; label: string }[]
  }
  pipeline_status: {
    operational: string[]
    future_integration: string[]
  }
}

export interface HistoricalTrendPoint {
  id: number
  title: string
  date: string
  date_jalali: string
  bench: string
  model_id: string
  d20_mm: number | null
  d50_mm: number | null
  d80_mm: number | null
  d90_mm: number | null
  dmax_mm: number | null
  coarse_pct: number | null
  fine_pct: number | null
  oversize_pct: number | null
  quality_score: number | null
  quality_status: string
  fragment_count: number
}
