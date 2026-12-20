"""ماژول تب بچه: بهینه‌سازی انفجار و آنالیز هوشمند خردایش سنگ (`blast_optimization`)."""

from __future__ import annotations

from typing import Any

from django.conf import settings

from machines.tab_modules.base import BaseTabModule


class BlastOptimizationTabModule(BaseTabModule):
    key = "blast_optimization"
    label = "بهینه‌سازی انفجار و آنالیز خردایش (AI)"
    badge_label = "بهینه‌سازی انفجار"
    description = (
        "آنالیز هوشمند تصاویر توده سنگ انفجار، کالیبراسیون با شیء مرجع، سگمنتیشن قطعات، "
        "محاسبه شاخص‌های D20/D50/D80/D90/Dmax، ارزیابی خوراک سنگ‌شکن، گزارش مهندسی و پایش روند تاریخی"
    )
    default_icon = "target"
    default_color = "amber"
    order = 45
    capabilities = {
        "dynamic_inputs": False,
        "dynamic_outputs": False,
        "reports": True,
        "cross_tab_source": False,
        "line_scoping": False,
        "failure_reasons": False,
        "blast_optimization": True,
    }

    def default_type_config(self) -> dict[str, Any]:
        return {
            "ai_provider": "avalai_vision",
            "default_model_id": getattr(settings, "AVALAI_DEFAULT_MODEL", "gpt-4o-mini"),
            "default_methodology": "area_weighted_2d",
            "external_cv_endpoint": getattr(settings, "BLAST_EXTERNAL_CV_URL", ""),
        }

    def validate_type_config(self, tab, config: dict[str, Any] | None) -> dict[str, Any]:
        raw = super().validate_type_config(tab, config)
        base = self.default_type_config()
        if raw.get("ai_provider") in ("avalai_vision", "gemini_direct", "external_cv_service"):
            base["ai_provider"] = raw["ai_provider"]
        if isinstance(raw.get("default_model_id"), str) and raw["default_model_id"].strip():
            base["default_model_id"] = raw["default_model_id"].strip()[:160]
        if raw.get("default_methodology") in ("area_weighted_2d", "count_weighted_2d"):
            base["default_methodology"] = raw["default_methodology"]
        if isinstance(raw.get("external_cv_endpoint"), str):
            base["external_cv_endpoint"] = raw["external_cv_endpoint"].strip()[:300]
        return base

    def on_tab_created(self, tab) -> None:
        from blast_optimization.models import (
            ensure_default_crusher_profile,
            ensure_default_learning_policy,
            ensure_default_model_versions,
            ensure_default_reference_objects,
        )

        ensure_default_reference_objects(tab)
        ensure_default_crusher_profile(tab)
        ensure_default_learning_policy(tab)
        ensure_default_model_versions()

    def get_card_stats(self, tab) -> dict[str, Any]:
        from blast_optimization.models import FragmentationAnalysis

        qs = FragmentationAnalysis.objects.filter(tab=tab)
        count = qs.count()
        last = qs.order_by("-analysis_date", "-id").values_list("analysis_date", flat=True).first()
        return {
            "count": count,
            "last_date": last.isoformat() if last else None,
        }

    def export_module_data(self, tab) -> dict[str, Any]:
        from blast_optimization.models import CrusherAcceptanceProfile, ReferenceObjectCatalog

        return {
            "inputs": [],
            "outputs": [],
            "reference_objects": list(
                ReferenceObjectCatalog.objects.filter(tab=tab)
                .order_by("order", "id")
                .values(
                    "code",
                    "name",
                    "category",
                    "shape",
                    "width_mm",
                    "height_mm",
                    "default_unit",
                    "tolerance_pct",
                    "visual_cues",
                    "description",
                    "order",
                )
            ),
            "crusher_profiles": list(
                CrusherAcceptanceProfile.objects.filter(tab=tab)
                .order_by("-is_default", "id")
                .values(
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
                )
            ),
        }

    def import_module_data(self, tab, raw_payload: dict[str, Any], valid_line_ids: set[int] | None = None) -> None:
        from blast_optimization.models import (
            CrusherAcceptanceProfile,
            ReferenceObjectCatalog,
            ensure_default_crusher_profile,
            ensure_default_learning_policy,
            ensure_default_model_versions,
            ensure_default_reference_objects,
        )

        ensure_default_reference_objects(tab)
        ensure_default_crusher_profile(tab)
        ensure_default_learning_policy(tab)
        ensure_default_model_versions()

        for item in raw_payload.get("reference_objects") or []:
            if isinstance(item, dict) and item.get("code") and item.get("name"):
                ReferenceObjectCatalog.objects.get_or_create(
                    tab=tab,
                    code=str(item["code"])[:60],
                    defaults={
                        "name": str(item["name"])[:140],
                        "category": str(item.get("category") or "custom")[:80],
                        "shape": str(item.get("shape") or "circle")[:20],
                        "width_mm": float(item.get("width_mm") or 240.0),
                        "height_mm": float(item["height_mm"]) if item.get("height_mm") else None,
                        "default_unit": str(item.get("default_unit") or "cm")[:8],
                        "tolerance_pct": float(item.get("tolerance_pct") or 3.0),
                        "visual_cues": str(item.get("visual_cues") or "")[:300],
                        "description": str(item.get("description") or ""),
                        "order": int(item.get("order") or 100),
                    },
                )
        for item in raw_payload.get("crusher_profiles") or []:
            if isinstance(item, dict) and item.get("name"):
                CrusherAcceptanceProfile.objects.get_or_create(
                    tab=tab,
                    name=str(item["name"])[:150],
                    defaults={
                        "crusher_type": str(item.get("crusher_type") or "سنگ‌شکن فکی اولیه")[:80],
                        "max_acceptance_size_mm": float(item.get("max_acceptance_size_mm") or 500.0),
                        "optimal_min_mm": float(item.get("optimal_min_mm") or 100.0),
                        "optimal_max_mm": float(item.get("optimal_max_mm") or 350.0),
                        "fine_threshold_mm": float(item.get("fine_threshold_mm") or 100.0),
                        "coarse_threshold_mm": float(item.get("coarse_threshold_mm") or 400.0),
                        "max_oversize_pct": float(item.get("max_oversize_pct") or 10.0),
                        "is_default": bool(item.get("is_default", False)),
                        "notes": str(item.get("notes") or ""),
                    },
                )
