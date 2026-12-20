"""سریالایزرهای DRF ماژول بهینه‌سازی انفجار و آنالیز خردایش سنگ."""

from __future__ import annotations

import json

from rest_framework import serializers

from machines.jalali import to_jalali
from .calculation_engine import convert_to_mm
from .image_quality import ImageValidationError, validate_uploaded_image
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


class ReferenceObjectCatalogSerializer(serializers.ModelSerializer):
    shape_label = serializers.CharField(source="get_shape_display", read_only=True)

    class Meta:
        model = ReferenceObjectCatalog
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "category",
            "shape",
            "shape_label",
            "width_mm",
            "height_mm",
            "default_unit",
            "tolerance_pct",
            "visual_cues",
            "description",
            "is_system",
            "is_active",
            "order",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["tab", "is_system", "created_at", "updated_at"]


class CrusherAcceptanceProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = CrusherAcceptanceProfile
        fields = [
            "id",
            "tab",
            "name",
            "crusher_type",
            "max_acceptance_size_mm",
            "optimal_min_mm",
            "optimal_max_mm",
            "fine_threshold_mm",
            "coarse_threshold_mm",
            "max_oversize_pct",
            "is_default",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["tab", "created_at", "updated_at"]

    def validate(self, attrs):
        opt_min = attrs.get("optimal_min_mm", getattr(self.instance, "optimal_min_mm", 100.0))
        opt_max = attrs.get("optimal_max_mm", getattr(self.instance, "optimal_max_mm", 350.0))
        max_acc = attrs.get("max_acceptance_size_mm", getattr(self.instance, "max_acceptance_size_mm", 500.0))
        fine_thr = attrs.get("fine_threshold_mm", getattr(self.instance, "fine_threshold_mm", 100.0))
        coarse_thr = attrs.get("coarse_threshold_mm", getattr(self.instance, "coarse_threshold_mm", 400.0))
        if opt_min >= opt_max:
            raise serializers.ValidationError("حد پایین بازه مطلوب باید کوچکتر از حد بالای آن باشد.")
        if opt_max > max_acc:
            raise serializers.ValidationError("حد بالای بازه مطلوب نمی‌تواند بزرگ‌تر از حداکثر ابعاد پذیرش سنگ‌شکن باشد.")
        if fine_thr >= coarse_thr:
            raise serializers.ValidationError("آستانه ریزدانه باید کوچکتر از آستانه درشت‌دانه باشد.")
        return attrs


class TrainingDatasetVersionSerializer(serializers.ModelSerializer):
    class Meta:
        model = TrainingDatasetVersion
        fields = [
            "id",
            "version_code",
            "name",
            "description",
            "status",
            "sample_count",
            "validated_sample_count",
            "metrics_summary",
            "created_at",
        ]
        read_only_fields = ["created_at"]


class FragmentationModelVersionSerializer(serializers.ModelSerializer):
    provider_label = serializers.CharField(source="get_provider_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    dataset_version_code = serializers.CharField(source="dataset_version.version_code", read_only=True, default=None)
    approved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = FragmentationModelVersion
        fields = [
            "id",
            "version_code",
            "name",
            "provider",
            "provider_label",
            "model_identifier",
            "endpoint_url",
            "status",
            "status_label",
            "is_shared_model",
            "dataset_version",
            "dataset_version_code",
            "validation_metrics",
            "supports_vision_segmentation",
            "deployed_at",
            "approved_by_name",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["deployed_at", "created_at", "updated_at"]

    def get_approved_by_name(self, obj) -> str | None:
        if not obj.approved_by:
            return None
        return obj.approved_by.get_full_name() or obj.approved_by.username


class SharedLearningPolicySerializer(serializers.ModelSerializer):
    updated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = SharedLearningPolicy
        fields = [
            "id",
            "tab",
            "participate_in_shared_training",
            "auto_select_useful_samples",
            "require_expert_validation_before_training",
            "contract_reference",
            "opt_out_reason",
            "updated_by_name",
            "updated_at",
        ]
        read_only_fields = ["tab", "updated_at"]

    def get_updated_by_name(self, obj) -> str | None:
        if not obj.updated_by:
            return None
        return obj.updated_by.get_full_name() or obj.updated_by.username


class DetectedFragmentSerializer(serializers.ModelSerializer):
    size_class_label = serializers.CharField(source="get_size_class_display", read_only=True)

    class Meta:
        model = DetectedFragment
        fields = [
            "id",
            "fragment_index",
            "polygon_norm",
            "bbox_norm",
            "centroid_norm",
            "pixel_area",
            "pixel_perimeter",
            "major_axis_px",
            "minor_axis_px",
            "equivalent_diameter_mm",
            "major_axis_mm",
            "minor_axis_mm",
            "area_cm2",
            "size_class",
            "size_class_label",
            "confidence",
            "is_partially_occluded",
            "touches_border",
            "label_note",
        ]
        read_only_fields = fields


class GeneratedReportFileSerializer(serializers.ModelSerializer):
    report_type_label = serializers.CharField(source="get_report_type_display", read_only=True)
    generated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = GeneratedReportFile
        fields = [
            "id",
            "report_type",
            "report_type_label",
            "file_name",
            "file_size_bytes",
            "generated_by_name",
            "created_at",
        ]

    def get_generated_by_name(self, obj) -> str | None:
        if not obj.generated_by:
            return None
        return obj.generated_by.get_full_name() or obj.generated_by.username


class FragmentationAnalysisListSerializer(serializers.ModelSerializer):
    date_jalali = serializers.SerializerMethodField()
    processing_status_label = serializers.CharField(source="get_processing_status_display", read_only=True)
    quality_status_label = serializers.CharField(source="get_quality_status_display", read_only=True)
    model_version_code = serializers.CharField(source="model_version.version_code", read_only=True, default=None)
    crusher_profile_name = serializers.CharField(source="crusher_profile.name", read_only=True, default=None)
    created_by_name = serializers.SerializerMethodField()
    oversize_pct = serializers.SerializerMethodField()
    has_processed_image = serializers.SerializerMethodField()

    class Meta:
        model = FragmentationAnalysis
        fields = [
            "id",
            "tab",
            "title",
            "analysis_date",
            "date_jalali",
            "mine_project",
            "mining_area_bench",
            "blast_code",
            "reference_mode",
            "reference_name",
            "reference_real_width_mm",
            "selected_provider",
            "selected_model_id",
            "model_version_code",
            "methodology",
            "processing_status",
            "processing_status_label",
            "status_message",
            "quality_score",
            "quality_status",
            "quality_status_label",
            "fragment_count",
            "d20_mm",
            "d50_mm",
            "d80_mm",
            "d90_mm",
            "dmax_mm",
            "mean_size_mm",
            "fine_pct",
            "medium_pct",
            "coarse_pct",
            "oversize_pct",
            "crusher_profile_name",
            "has_processed_image",
            "processing_duration_ms",
            "created_by_name",
            "created_at",
        ]

    def get_date_jalali(self, obj) -> str:
        return to_jalali(obj.analysis_date) if obj.analysis_date else ""

    def get_created_by_name(self, obj) -> str | None:
        if not obj.created_by:
            return None
        return obj.created_by.get_full_name() or obj.created_by.username

    def get_oversize_pct(self, obj) -> float | None:
        ca = obj.crusher_assessment or {}
        return ca.get("estimated_exceeding_pct")

    def get_has_processed_image(self, obj) -> bool:
        return bool(obj.processed_image)


class FragmentationAnalysisDetailSerializer(FragmentationAnalysisListSerializer):
    fragments = DetectedFragmentSerializer(many=True, read_only=True)
    report_files = GeneratedReportFileSerializer(many=True, read_only=True)
    original_image_api_url = serializers.SerializerMethodField()
    processed_image_api_url = serializers.SerializerMethodField()
    training_sample_summary = serializers.SerializerMethodField()

    class Meta(FragmentationAnalysisListSerializer.Meta):
        fields = FragmentationAnalysisListSerializer.Meta.fields + [
            "notes",
            "image_width",
            "image_height",
            "image_size_bytes",
            "image_sha256",
            "reference_catalog",
            "reference_shape",
            "reference_real_height_mm",
            "reference_unit",
            "reference_notes",
            "manual_reference_bbox",
            "calibration_result",
            "model_version",
            "error_detail",
            "processing_started_at",
            "processing_completed_at",
            "raw_ai_metadata",
            "min_size_mm",
            "median_size_mm",
            "std_dev_mm",
            "size_distribution",
            "statistics_detail",
            "quality_metrics",
            "crusher_profile",
            "crusher_assessment",
            "original_image_api_url",
            "processed_image_api_url",
            "training_sample_summary",
            "fragments",
            "report_files",
            "updated_at",
        ]

    def get_original_image_api_url(self, obj) -> str:
        return f"/api/blast-optimization/analyses/{obj.id}/original-image/"

    def get_processed_image_api_url(self, obj) -> str | None:
        if not obj.processed_image:
            return None
        return f"/api/blast-optimization/analyses/{obj.id}/processed-image/"

    def get_training_sample_summary(self, obj) -> dict | None:
        sample = getattr(obj, "training_sample", None)
        if not sample:
            return None
        return {
            "id": sample.id,
            "eligibility_status": sample.eligibility_status,
            "eligibility_label": sample.get_eligibility_status_display(),
            "ground_truth_status": sample.ground_truth_status,
            "ground_truth_label": sample.get_ground_truth_status_display(),
            "selection_score": sample.selection_score,
            "selection_reasons": sample.selection_reasons,
        }


class FragmentationAnalysisCreateSerializer(serializers.ModelSerializer):
    """سریالایزر آپلود تصویر، اعتبارسنجی امن و شروع تحلیل خردایش."""

    reference_dimension_value = serializers.FloatField(required=False, write_only=True)
    reference_height_value = serializers.FloatField(required=False, allow_null=True, write_only=True)
    manual_reference_bbox = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    run_sync = serializers.BooleanField(required=False, default=False, write_only=True)

    class Meta:
        model = FragmentationAnalysis
        fields = [
            "id",
            "title",
            "analysis_date",
            "mine_project",
            "mining_area_bench",
            "blast_code",
            "notes",
            "original_image",
            "reference_mode",
            "reference_catalog",
            "reference_name",
            "reference_shape",
            "reference_real_width_mm",
            "reference_real_height_mm",
            "reference_dimension_value",
            "reference_height_value",
            "reference_unit",
            "reference_notes",
            "manual_reference_bbox",
            "selected_provider",
            "selected_model_id",
            "model_version",
            "methodology",
            "crusher_profile",
            "run_sync",
        ]
        extra_kwargs = {
            "reference_name": {"required": False},
            "reference_real_width_mm": {"required": False},
            "selected_provider": {"required": False},
            "selected_model_id": {"required": False},
        }

    def validate_original_image(self, file_obj):
        try:
            meta = validate_uploaded_image(file_obj)
        except ImageValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        self._validated_image_meta = meta
        return file_obj

    def validate_manual_reference_bbox(self, value):
        if value in (None, "", "null"):
            return None
        parsed = value
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
            except json.JSONDecodeError as exc:
                raise serializers.ValidationError("فرمت کادر مرجع دستی (manual_reference_bbox) نامعتبر است.") from exc
        if not isinstance(parsed, list) or len(parsed) != 4:
            raise serializers.ValidationError("کادر مرجع باید آرایه‌ای ۴ عضوی [x1, y1, x2, y2] باشد.")
        try:
            nums = [float(v) for v in parsed]
        except (TypeError, ValueError) as exc:
            raise serializers.ValidationError("مختصات کادر مرجع باید عددی باشد.") from exc
        x1, y1, x2, y2 = min(nums[0], nums[2]), min(nums[1], nums[3]), max(nums[0], nums[2]), max(nums[1], nums[3])
        if x1 < 0 or y1 < 0 or x2 > 1 or y2 > 1 or (x2 - x1) < 0.01 or (y2 - y1) < 0.01:
            raise serializers.ValidationError("کادر مرجع باید در بازه نرمال‌شده 0..1 و با ابعاد معتبر باشد.")
        return [round(x1, 5), round(y1, 5), round(x2, 5), round(y2, 5)]

    def validate(self, attrs):
        tab = self.context.get("tab")
        ref_catalog = attrs.get("reference_catalog")
        if ref_catalog and tab and ref_catalog.tab_id != tab.id:
            raise serializers.ValidationError({"reference_catalog": "شیء مرجع انتخاب‌شده متعلق به این تب نیست."})

        crusher = attrs.get("crusher_profile")
        if crusher and tab and crusher.tab_id != tab.id:
            raise serializers.ValidationError({"crusher_profile": "پروفیل سنگ‌شکن متعلق به این تب نیست."})

        unit = attrs.get("reference_unit") or (ref_catalog.default_unit if ref_catalog else "cm")
        attrs["reference_unit"] = unit

        dim_val = attrs.pop("reference_dimension_value", None)
        height_val = attrs.pop("reference_height_value", None)

        if dim_val is not None:
            attrs["reference_real_width_mm"] = convert_to_mm(dim_val, unit)
        elif not attrs.get("reference_real_width_mm") and ref_catalog:
            attrs["reference_real_width_mm"] = ref_catalog.width_mm

        if height_val is not None:
            attrs["reference_real_height_mm"] = convert_to_mm(height_val, unit)
        elif attrs.get("reference_real_height_mm") is None and ref_catalog and ref_catalog.height_mm:
            attrs["reference_real_height_mm"] = ref_catalog.height_mm

        if not attrs.get("reference_real_width_mm") or float(attrs["reference_real_width_mm"]) < 5.0:
            raise serializers.ValidationError({"reference_real_width_mm": "ابعاد واقعی شیء مرجع الزامی و حداقل ۵ میلی‌متر است."})

        if not attrs.get("reference_name"):
            if ref_catalog:
                attrs["reference_name"] = ref_catalog.name
            else:
                raise serializers.ValidationError({"reference_name": "نام شیء مرجع الزامی است."})

        if not attrs.get("reference_shape") and ref_catalog:
            attrs["reference_shape"] = ref_catalog.shape

        if not attrs.get("selected_model_id"):
            mv = attrs.get("model_version")
            if mv:
                attrs["selected_model_id"] = mv.model_identifier
            else:
                tab_cfg = (tab.type_config or {}) if tab else {}
                attrs["selected_model_id"] = tab_cfg.get("default_model_id") or "gpt-4o-mini"

        if not attrs.get("mine_project") and tab and tab.factory:
            attrs["mine_project"] = tab.factory.name

        return attrs


class TrainingSampleRecordSerializer(serializers.ModelSerializer):
    analysis_title = serializers.CharField(source="analysis.title", read_only=True)
    analysis_date = serializers.DateField(source="analysis.analysis_date", read_only=True)
    selected_model_id = serializers.CharField(source="analysis.selected_model_id", read_only=True)
    quality_score = serializers.FloatField(source="analysis.quality_score", read_only=True)
    fragment_count = serializers.IntegerField(source="analysis.fragment_count", read_only=True)
    eligibility_label = serializers.CharField(source="get_eligibility_status_display", read_only=True)
    ground_truth_label = serializers.CharField(source="get_ground_truth_status_display", read_only=True)
    dataset_version_code = serializers.CharField(source="dataset_version.version_code", read_only=True, default=None)
    reviewed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = TrainingSampleRecord
        fields = [
            "id",
            "analysis",
            "analysis_title",
            "analysis_date",
            "selected_model_id",
            "quality_score",
            "fragment_count",
            "eligibility_status",
            "eligibility_label",
            "ground_truth_status",
            "ground_truth_label",
            "selection_score",
            "selection_reasons",
            "dataset_version",
            "dataset_version_code",
            "reviewed_by_name",
            "reviewed_at",
            "review_notes",
            "created_at",
        ]

    def get_reviewed_by_name(self, obj) -> str | None:
        if not obj.reviewed_by:
            return None
        return obj.reviewed_by.get_full_name() or obj.reviewed_by.username


class FragmentationComparisonSerializer(serializers.ModelSerializer):
    analyses_summary = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = FragmentationComparison
        fields = [
            "id",
            "tab",
            "title",
            "notes",
            "analyses",
            "analyses_summary",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = ["tab", "created_at"]

    def get_analyses_summary(self, obj):
        qs = obj.analyses.order_by("analysis_date", "id")
        return FragmentationAnalysisListSerializer(qs, many=True).data

    def get_created_by_name(self, obj) -> str | None:
        if not obj.created_by:
            return None
        return obj.created_by.get_full_name() or obj.created_by.username
