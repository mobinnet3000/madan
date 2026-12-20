from django.contrib import admin

from core.admin import madan_site
from .models import (
    CrusherAcceptanceProfile,
    DetectedFragment,
    FragmentationAnalysis,
    FragmentationComparison,
    FragmentationModelVersion,
    GeneratedReportFile,
    ReferenceObjectCatalog,
    SharedLearningPolicy,
    TrainingDatasetVersion,
    TrainingSampleRecord,
)


class ReferenceObjectCatalogAdmin(admin.ModelAdmin):
    list_display = ("name", "tab", "shape", "width_mm", "height_mm", "is_active", "order")
    list_filter = ("shape", "is_active", "is_system")
    search_fields = ("name", "code")


class CrusherAcceptanceProfileAdmin(admin.ModelAdmin):
    list_display = ("name", "tab", "max_acceptance_size_mm", "optimal_min_mm", "optimal_max_mm", "is_default")
    list_filter = ("is_default",)


class FragmentationModelVersionAdmin(admin.ModelAdmin):
    list_display = ("version_code", "name", "provider", "model_identifier", "status", "deployed_at")
    list_filter = ("provider", "status", "is_shared_model")
    search_fields = ("version_code", "name", "model_identifier")


class FragmentationAnalysisAdmin(admin.ModelAdmin):
    list_display = (
        "title",
        "tab",
        "analysis_date",
        "selected_model_id",
        "processing_status",
        "quality_status",
        "fragment_count",
        "d50_mm",
        "d80_mm",
    )
    list_filter = ("processing_status", "quality_status", "methodology")
    search_fields = ("title", "mine_project", "mining_area_bench", "blast_code")


class DetectedFragmentAdmin(admin.ModelAdmin):
    list_display = ("analysis", "fragment_index", "equivalent_diameter_mm", "size_class", "confidence")
    list_filter = ("size_class", "is_partially_occluded", "touches_border")


class TrainingSampleRecordAdmin(admin.ModelAdmin):
    list_display = ("analysis", "eligibility_status", "ground_truth_status", "selection_score", "dataset_version")
    list_filter = ("eligibility_status", "ground_truth_status")


for model_cls, admin_cls in (
    (ReferenceObjectCatalog, ReferenceObjectCatalogAdmin),
    (CrusherAcceptanceProfile, CrusherAcceptanceProfileAdmin),
    (FragmentationModelVersion, FragmentationModelVersionAdmin),
    (TrainingDatasetVersion, admin.ModelAdmin),
    (SharedLearningPolicy, admin.ModelAdmin),
    (FragmentationAnalysis, FragmentationAnalysisAdmin),
    (DetectedFragment, DetectedFragmentAdmin),
    (TrainingSampleRecord, TrainingSampleRecordAdmin),
    (FragmentationComparison, admin.ModelAdmin),
    (GeneratedReportFile, admin.ModelAdmin),
):
    madan_site.register(model_cls, admin_cls)
