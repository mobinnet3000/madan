"""اجرای غیرمسدودکننده (Background Processing) خط لوله آنالیز هوشمند خردایش سنگ.

پردازش سنگین (فراخوانی مدل بینایی، محاسبات مهندسی و رندر تصویر پردازش‌شده) در صف
پس‌زمینه اجرا می‌شود تا کل سامانه مسدود نشود. اتصال‌های دیتابیس به‌صورت ایمن بسته
می‌شوند و وضعیت پردازش به‌صورت لحظه‌ای در رکورد تحلیل به‌روزرسانی می‌گردد.
"""

from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from django.core.files.base import ContentFile
from django.db import close_old_connections, transaction
from django.utils import timezone

from .ai_engine import AIModelUnavailableError, get_provider
from .calculation_engine import (
    assess_crusher_feed,
    calculate_fragmentation,
    calibrate_scale,
    evaluate_analysis_quality,
    evaluate_training_sample_eligibility,
)
from .image_quality import (
    build_readonly_overlay_svg,
    evaluate_image_quality,
    render_processed_segmentation_image,
    snap_polygons_to_image_edges,
)
from .rock_segmenter import segment_rock_pile_wipfrag
from .models import (
    DetectedFragment,
    FragmentationAnalysis,
    FragmentationModelVersion,
    TrainingSampleRecord,
    ensure_default_crusher_profile,
    ensure_default_learning_policy,
)

logger = logging.getLogger("blast_optimization")

# صف پس‌زمینه محدود برای جلوگیری از فشار هم‌زمان بیش‌ازحد بر حافظه/SQLite
_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="blast-ai-")


def enqueue_fragmentation_analysis(
    analysis_id: int,
    *,
    provider_override=None,
    run_sync: bool = False,
) -> None:
    """ارسال رکورد تحلیل به صف پس‌زمینه (یا اجرای همزمان در تست‌ها)."""
    FragmentationAnalysis.objects.filter(pk=analysis_id).update(
        processing_status="queued",
        status_message="در صف پردازش پس‌زمینه قرار گرفت...",
        error_detail="",
    )
    if run_sync:
        execute_fragmentation_analysis(analysis_id, provider_override=provider_override)
    else:
        _EXECUTOR.submit(_worker_wrapper, analysis_id)


def _worker_wrapper(analysis_id: int) -> None:
    close_old_connections()
    try:
        execute_fragmentation_analysis(analysis_id)
    except Exception:
        logger.exception("Unhandled error in background blast analysis %s", analysis_id)
    finally:
        close_old_connections()


def execute_fragmentation_analysis(analysis_id: int, *, provider_override=None) -> FragmentationAnalysis | None:
    """اجرای کامل و اتمیک خط لوله: کیفیت تصویر -> مدل AI -> کالیبراسیون -> محاسبات -> رندر تصویر Read-Only."""
    t0 = time.monotonic()
    analysis = (
        FragmentationAnalysis.objects.select_related(
            "tab",
            "tab__factory",
            "reference_catalog",
            "crusher_profile",
            "model_version",
        )
        .filter(pk=analysis_id)
        .first()
    )
    if not analysis:
        return None

    analysis.processing_status = "processing"
    analysis.processing_started_at = timezone.now()
    analysis.status_message = f"در حال ارزیابی کیفیت تصویر و اجرای مدل «{analysis.selected_model_id}»..."
    analysis.error_detail = ""
    analysis.save(update_fields=["processing_status", "processing_started_at", "status_message", "error_detail", "updated_at"])

    image_path = analysis.original_image.path
    try:
        # ۱) ارزیابی واقعی کیفیت پیکسلی تصویر
        img_quality = evaluate_image_quality(image_path)
        img_w = img_quality["width"]
        img_h = img_quality["height"]

        # ۲) انتخاب ارائه‌دهنده مدل هوش مصنوعی (AvalAI / Google Gemini مستقیم / سرویس CV اختصاصی)
        tab_cfg = analysis.tab.type_config or {}
        provider_key = (
            analysis.selected_provider
            or (analysis.model_version.provider if analysis.model_version else None)
            or tab_cfg.get("ai_provider", "avalai_vision")
        )
        endpoint_url = (
            analysis.model_version.endpoint_url
            if (analysis.model_version and analysis.model_version.endpoint_url)
            else tab_cfg.get("external_cv_endpoint", "")
        )
        provider = provider_override or get_provider(provider_key, endpoint_url=endpoint_url)

        ref_info = {
            "name": analysis.reference_name,
            "shape": analysis.reference_shape,
            "width_mm": analysis.reference_real_width_mm,
            "height_mm": analysis.reference_real_height_mm,
            "visual_cues": analysis.reference_catalog.visual_cues if analysis.reference_catalog else "",
            "notes": analysis.reference_notes,
        }

        ai_output = provider.segment_rock_pile(
            image_path=image_path,
            model_id=analysis.selected_model_id,
            reference_info=ref_info,
            manual_reference_bbox=analysis.manual_reference_bbox,
        )

        # ۳) کالیبراسیون مقیاس (با پشتیبانی از یک یا چند شیء مرجع برای تصحیح عمق و پرسپکتیو)
        calibration = calibrate_scale(
            img_width=img_w,
            img_height=img_h,
            reference_name=analysis.reference_name,
            reference_shape=analysis.reference_shape,
            reference_real_width_mm=analysis.reference_real_width_mm,
            reference_real_height_mm=analysis.reference_real_height_mm,
            ai_reference=ai_output.get("reference_object"),
            ai_references_all=ai_output.get("reference_objects"),
            manual_reference_bbox=analysis.manual_reference_bbox,
        )

        # ۴) پروفیل سنگ‌شکن
        crusher = analysis.crusher_profile or ensure_default_crusher_profile(analysis.tab)
        crusher_cfg = {
            "name": crusher.name,
            "crusher_type": crusher.crusher_type,
            "max_acceptance_size_mm": crusher.max_acceptance_size_mm,
            "optimal_min_mm": crusher.optimal_min_mm,
            "optimal_max_mm": crusher.optimal_max_mm,
            "fine_threshold_mm": crusher.fine_threshold_mm,
            "coarse_threshold_mm": crusher.coarse_threshold_mm,
            "max_oversize_pct": crusher.max_oversize_pct,
        }

        raw_fragments = ai_output.get("fragments") or []
        scene_assessment = ai_output.get("scene_assessment") or {}

        # ۵) اگر کالیبراسیون ناممکن باشد یا هیچ قطعه‌ای شناسایی نشود -> نتیجه ساختگی تولید نمی‌شود!
        if not calibration.get("calibrated"):
            quality = evaluate_analysis_quality(
                image_quality=img_quality,
                calibration_result=calibration,
                fragments=[],
                scene_assessment=scene_assessment,
                segmented_coverage_pct=0.0,
            )
            _mark_unavailable_or_failed(
                analysis,
                status="analysis_unavailable",
                message=(
                    "شیء مرجع در تصویر به‌صورت خودکار شناسایی نشد. لطفاً با استفاده از ابزار "
                    "«کادر مرجع کنترلی (Manual Fallback)» محدوده شیء مرجع را مشخص کرده و تحلیل را مجدد اجرا کنید."
                ),
                error_detail="Calibration failed: reference object not detected and no manual fallback boundary provided.",
                t0=t0,
                img_w=img_w,
                img_h=img_h,
                calibration=calibration,
                quality=quality,
                raw_ai_metadata={
                    "provider": ai_output.get("provider"),
                    "resolved_model": ai_output.get("resolved_model"),
                    "scene_assessment": scene_assessment,
                    "call_metadata": ai_output.get("call_metadata") or {},
                },
            )
            return analysis

        # ۶) استخراج کانتور دقیق تک‌تک قطعات سنگ (Hybrid AI ROI + High-Accuracy Black-Hat/DT Watershed)
        muckpile_roi_norm = ai_output.get("muckpile_roi_norm") or []
        exclusion_zones_norm = ai_output.get("exclusion_zones_norm") or []
        major_boulder_hints_norm = ai_output.get("major_boulder_hints_norm") or []
        net_stats: dict[str, Any] = {}
        if ai_output.get("segmentation_mode") == "hybrid_ai_watershed" and scene_assessment.get("is_blasted_rock_pile", True):
            ws_out = segment_rock_pile_wipfrag(
                image_path=image_path,
                muckpile_roi_norm=muckpile_roi_norm,
                exclusion_polys_norm=exclusion_zones_norm,
                reference_objects=calibration.get("reference_objects") or [],
                major_boulder_hints_norm=major_boulder_hints_norm,
                sensitivity=scene_assessment.get("recommended_net_sensitivity") or "balanced",
            )
            snapped_fragments = ws_out["fragments"]
            net_stats = ws_out["net_stats"]
        else:
            snapped_fragments = snap_polygons_to_image_edges(image_path, raw_fragments)

        calc = calculate_fragmentation(
            raw_fragments=snapped_fragments,
            img_width=img_w,
            img_height=img_h,
            calibration_result=calibration,
            crusher_config=crusher_cfg,
            methodology=analysis.methodology,
        )
        measured_fragments = calc["fragments"]
        if not measured_fragments:
            quality = evaluate_analysis_quality(
                image_quality=img_quality,
                calibration_result=calibration,
                fragments=[],
                scene_assessment=scene_assessment,
                segmented_coverage_pct=0.0,
            )
            _mark_unavailable_or_failed(
                analysis,
                status="analysis_unavailable",
                message="مدل هوش مصنوعی هیچ قطعه سنگ قابل‌اندازه‌گیری در این تصویر شناسایی نکرد. تصویر را بررسی یا مدل دقیق‌تری انتخاب کنید.",
                error_detail="Zero valid rock fragments detected by AI vision model.",
                t0=t0,
                img_w=img_w,
                img_h=img_h,
                calibration=calibration,
                quality=quality,
                raw_ai_metadata={
                    "provider": ai_output.get("provider"),
                    "resolved_model": ai_output.get("resolved_model"),
                    "scene_assessment": scene_assessment,
                    "call_metadata": ai_output.get("call_metadata") or {},
                },
            )
            return analysis

        stats = calc["stats"]
        stats_detail = calc["statistics_detail"]
        crusher_res = assess_crusher_feed(stats=stats, crusher_config=crusher_cfg)
        quality_res = evaluate_analysis_quality(
            image_quality=img_quality,
            calibration_result=calibration,
            fragments=measured_fragments,
            scene_assessment=scene_assessment,
            segmented_coverage_pct=float(stats_detail.get("segmented_image_coverage_pct") or 0.0),
        )

        # ۷) تولید لایه برداری SVG به سبک WipFrag + رندر تصویر پردازش‌شده فقط‌خواندنی (Read-Only PNG)
        overlay_svg = build_readonly_overlay_svg(
            img_width=img_w,
            img_height=img_h,
            fragments=measured_fragments,
            calibration_result=calibration,
            summary_stats=stats,
            exclusion_zones_norm=exclusion_zones_norm,
            muckpile_roi_norm=muckpile_roi_norm,
        )
        stats_detail["overlay_svg"] = overlay_svg
        stats_detail["muckpile_roi_norm"] = muckpile_roi_norm
        stats_detail["exclusion_zones_norm"] = exclusion_zones_norm
        stats_detail["watershed_net_stats"] = net_stats
        stats_detail["edge_snapping_applied"] = True
        processed_png = render_processed_segmentation_image(
            original_image_path=image_path,
            fragments=measured_fragments,
            calibration_result=calibration,
            summary_stats=stats,
            exclusion_zones_norm=exclusion_zones_norm,
            muckpile_roi_norm=muckpile_roi_norm,
        )

        # ۸) ارزیابی خودکار نمونه برای چرخه یادگیری مشترک (هرگز Ground Truth خودکار نمی‌شود)
        policy = ensure_default_learning_policy(analysis.tab)
        sample_eval = evaluate_training_sample_eligibility(
            participate_in_shared_training=policy.participate_in_shared_training,
            auto_select_useful_samples=policy.auto_select_useful_samples,
            quality_result=quality_res,
            calibration_result=calibration,
            fragment_count=len(measured_fragments),
            stats=stats,
        )

        # تطبیق یا لینک به رجیستری نسخه مدل
        model_ver = analysis.model_version or FragmentationModelVersion.objects.filter(
            model_identifier=analysis.selected_model_id
        ).first()

        duration_ms = int(round((time.monotonic() - t0) * 1000))

        with transaction.atomic():
            analysis.image_width = img_w
            analysis.image_height = img_h
            analysis.crusher_profile = crusher
            analysis.model_version = model_ver
            analysis.calibration_result = calibration
            analysis.fragment_count = calc["fragment_count"]
            analysis.d20_mm = stats.get("d20_mm")
            analysis.d50_mm = stats.get("d50_mm")
            analysis.d80_mm = stats.get("d80_mm")
            analysis.d90_mm = stats.get("d90_mm")
            analysis.dmax_mm = stats.get("dmax_mm")
            analysis.min_size_mm = stats.get("min_size_mm")
            analysis.mean_size_mm = stats.get("mean_size_mm")
            analysis.median_size_mm = stats.get("median_size_mm")
            analysis.std_dev_mm = stats.get("std_dev_mm")
            analysis.fine_pct = stats.get("fine_pct")
            analysis.medium_pct = stats.get("medium_pct")
            analysis.coarse_pct = stats.get("coarse_pct")
            analysis.size_distribution = calc["size_distribution"]
            analysis.statistics_detail = stats_detail
            analysis.quality_score = quality_res["quality_score"]
            analysis.quality_status = quality_res["quality_status"]
            analysis.quality_metrics = quality_res
            analysis.crusher_assessment = crusher_res
            analysis.raw_ai_metadata = {
                "provider": ai_output.get("provider"),
                "resolved_model": ai_output.get("resolved_model"),
                "scene_assessment": scene_assessment,
                "call_metadata": ai_output.get("call_metadata") or {},
            }
            analysis.processing_status = "completed"
            analysis.status_message = (
                f"تحلیل با موفقیت تکمیل شد ({calc['fragment_count']} قطعه سنگ شناسایی شد — {quality_res['quality_label']})."
            )
            analysis.error_detail = ""
            analysis.processing_completed_at = timezone.now()
            analysis.processing_duration_ms = duration_ms
            analysis.processed_image.save(
                f"processed_{analysis.id}.png",
                ContentFile(processed_png),
                save=False,
            )
            analysis.save()

            # ذخیره اتمیک قطعات شناسایی‌شده
            DetectedFragment.objects.filter(analysis=analysis).delete()
            DetectedFragment.objects.bulk_create(
                [DetectedFragment(analysis=analysis, **f) for f in measured_fragments]
            )

            # ثبت/به‌روزرسانی نمونه در صف یادگیری مشترک
            TrainingSampleRecord.objects.update_or_create(
                analysis=analysis,
                defaults={
                    "tab": analysis.tab,
                    "eligibility_status": sample_eval["eligibility_status"],
                    "ground_truth_status": sample_eval["ground_truth_status"],
                    "selection_score": sample_eval["selection_score"],
                    "selection_reasons": sample_eval["selection_reasons"],
                },
            )

        return analysis

    except AIModelUnavailableError as exc:
        logger.warning("Blast analysis %s unavailable: %s", analysis_id, exc)
        _mark_unavailable_or_failed(
            analysis,
            status="analysis_unavailable",
            message=str(exc),
            error_detail=str(exc),
            t0=t0,
        )
        return analysis
    except Exception as exc:
        logger.exception("Blast analysis %s failed unexpectedly", analysis_id)
        _mark_unavailable_or_failed(
            analysis,
            status="failed",
            message=f"خطای غیرمنتظره در تحلیل تصویر: {exc}",
            error_detail=str(exc),
            t0=t0,
        )
        return analysis


def _mark_unavailable_or_failed(
    analysis: FragmentationAnalysis,
    *,
    status: str,
    message: str,
    error_detail: str,
    t0: float,
    img_w: int | None = None,
    img_h: int | None = None,
    calibration: dict[str, Any] | None = None,
    quality: dict[str, Any] | None = None,
    raw_ai_metadata: dict[str, Any] | None = None,
) -> None:
    analysis.processing_status = status
    analysis.status_message = message
    analysis.error_detail = error_detail
    analysis.quality_status = "analysis_unavailable"
    analysis.quality_score = 0.0
    analysis.processing_completed_at = timezone.now()
    analysis.processing_duration_ms = int(round((time.monotonic() - t0) * 1000))
    if img_w is not None:
        analysis.image_width = img_w
    if img_h is not None:
        analysis.image_height = img_h
    if calibration is not None:
        analysis.calibration_result = calibration
    if quality is not None:
        analysis.quality_metrics = quality
    if raw_ai_metadata is not None:
        analysis.raw_ai_metadata = raw_ai_metadata
    analysis.save()
