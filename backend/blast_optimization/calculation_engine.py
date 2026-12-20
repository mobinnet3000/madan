"""موتور محاسبات مهندسی خردایش سنگ، ارزیابی کالیبراسیون، کیفیت تحلیل و خوراک سنگ‌شکن.

این ماژول به‌طور کامل از لایه مدل هوش مصنوعی (`ai_engine.py`) جداست و صرفاً داده‌های
هندسی چندضلعی‌های شناسایی‌شده + پارامترهای کالیبراسیون + کیفیت پیکسلی تصویر را دریافت کرده
و شاخص‌های مهندسی خردایش را به‌صورت کاملاً دترمینستیک و مستند محاسبه می‌کند.
"""

from __future__ import annotations

import math
import statistics
from typing import Any

from .image_quality import compute_polygon_geometry


# کلاس‌های استاندارد هیستوگرام ابعاد (میلی‌متر)
DEFAULT_SIZE_BINS_MM: list[tuple[float, float | None, str]] = [
    (0.0, 50.0, "0–50 mm"),
    (50.0, 100.0, "50–100 mm"),
    (100.0, 200.0, "100–200 mm"),
    (200.0, 300.0, "200–300 mm"),
    (300.0, 400.0, "300–400 mm"),
    (400.0, 500.0, "400–500 mm"),
    (500.0, 750.0, "500–750 mm"),
    (750.0, 1000.0, "750–1000 mm"),
    (1000.0, None, "> 1000 mm"),
]

SCIENTIFIC_LIMITATIONS_FA = [
    "تصویر دوبعدی صرفاً سطح قابل‌مشاهده توده سنگ را نشان می‌دهد و مستقیماً بیانگر توزیع سه‌بعدی یا جرم واقعی کل توده (Mass-based Sieve PSD) نیست.",
    "تمام شاخص‌های D20، D50، D80، D90 و Dmax «برآوردهای تصویری (Image-Derived Estimates)» هستند و نباید به‌عنوان آنالیز سرندی/جرمی تاییدشده تلقی شوند.",
    "یک شیء مرجع منفرد خطای ناشی از زاویه پرسپکتیو دوربین و اختلاف عمق بین شیء مرجع و قطعات دورتر یا نزدیک‌تر را به‌طور کامل حذف نمی‌کند.",
    "ریزدانه پنهان‌شده زیر قطعات درشت (Fines Masking / Occlusion) در عکس سطحی کمتر از مقدار واقعی دیده می‌شود.",
]


def convert_to_mm(value: float, unit: str) -> float:
    u = (unit or "mm").strip().lower()
    if u == "cm":
        return float(value) * 10.0
    if u == "m":
        return float(value) * 1000.0
    return float(value)


def calibrate_scale(
    *,
    img_width: int,
    img_height: int,
    reference_name: str,
    reference_shape: str,
    reference_real_width_mm: float,
    reference_real_height_mm: float | None,
    ai_reference: dict[str, Any] | None,
    ai_references_all: list[dict[str, Any]] | None = None,
    manual_reference_bbox: list[float] | None,
) -> dict[str, Any]:
    """کالیبراسیون مقیاس تصویر (mm/px) با ارزیابی کیفیت کالیبراسیون و هشدارهای پرسپکتیو و عمق.

    اگر تشخیص خودکار شیء مرجع در دسترس یا قابل‌اطمینان نباشد، از کادر مرجع کنترلی
    تعریف‌شده توسط کاربر (Controlled Calibration Fallback) استفاده می‌کند.
    """
    ai_ref = ai_reference or {}
    ai_detected = bool(ai_ref.get("detected")) and isinstance(ai_ref.get("bbox_norm"), list) and len(ai_ref["bbox_norm"]) == 4
    ai_conf = float(ai_ref.get("confidence") or 0.0)
    has_manual = isinstance(manual_reference_bbox, list) and len(manual_reference_bbox) == 4

    detection_method = "none"
    chosen_bbox: list[float] | None = None
    det_confidence = 0.0
    visibility = str(ai_ref.get("visibility") or "not_found").lower()
    warnings: list[str] = []

    if ai_detected and (ai_conf >= 0.55 or not has_manual):
        detection_method = "auto_ai"
        chosen_bbox = ai_ref["bbox_norm"]
        det_confidence = ai_conf
        if ai_conf < 0.70:
            warnings.append(
                f"اطمینان تشخیص خودکار شیء مرجع پایین است ({ai_conf * 100:.0f}٪). توصیه می‌شود در صورت نیاز از کادر مرجع کنترلی استفاده شود."
            )
    elif has_manual:
        detection_method = "manual_fallback"
        chosen_bbox = [float(v) for v in manual_reference_bbox]
        det_confidence = 0.85
        visibility = "manual_marked"
        warnings.append(
            "کالیبراسیون از طریق کادر مرجع کنترلی (Manual Fallback) انجام شد؛ دقت مقیاس وابسته به انطباق دقیق کادر با لبه‌های شیء مرجع است."
        )
    else:
        warnings.append(
            "شیء مرجع در تصویر به‌صورت خودکار شناسایی نشد و کادر مرجع کنترلی نیز مشخص نشده است؛ کالیبراسیون مقیاس ناممکن است."
        )
        return {
            "calibrated": False,
            "detection_method": "none",
            "reference_name": reference_name,
            "reference_shape": reference_shape,
            "reference_real_width_mm": reference_real_width_mm,
            "reference_real_height_mm": reference_real_height_mm,
            "bbox_norm": None,
            "pixel_width": 0.0,
            "pixel_height": 0.0,
            "pixel_span": 0.0,
            "mm_per_pixel": None,
            "detection_confidence": 0.0,
            "visibility": "not_found",
            "perspective_distortion_risk": "high",
            "depth_difference_risk": "high",
            "calibration_score": 0.0,
            "warnings": warnings,
        }

    x1, y1, x2, y2 = chosen_bbox
    px_w = max(1.0, abs(x2 - x1) * img_width)
    px_h = max(1.0, abs(y2 - y1) * img_height)

    if reference_shape == "circle":
        # میانگین هندسی عرض و ارتفاع برای کاهش حساسیت به بیضی‌شدگی پرسپکتیو
        pixel_span = math.sqrt(px_w * px_h)
        expected_aspect = 1.0
    elif reference_shape == "line":
        pixel_span = math.hypot(px_w, px_h)
        expected_aspect = None
    else:
        pixel_span = max(px_w, px_h) if not reference_real_height_mm else px_w
        expected_aspect = (
            (reference_real_width_mm / reference_real_height_mm)
            if (reference_real_height_mm and reference_real_height_mm > 0)
            else None
        )

    mm_per_pixel = reference_real_width_mm / pixel_span

    # ارزیابی واقعی اعوجاج پرسپکتیو از نسبت ابعاد شیء مرجع + خروجی مدل بینایی
    observed_aspect = px_w / px_h if px_h > 0 else 1.0
    aspect_distortion = 0.0
    if expected_aspect is not None and expected_aspect > 0:
        aspect_distortion = abs(observed_aspect - expected_aspect) / expected_aspect

    persp_risk = str(ai_ref.get("perspective_distortion_risk") or "medium").lower()
    if aspect_distortion > 0.25:
        persp_risk = "high"
    elif aspect_distortion > 0.12 and persp_risk == "low":
        persp_risk = "medium"

    depth_risk = str(ai_ref.get("depth_difference_risk") or "medium").lower()

    # بررسی کافی‌بودن اندازه پیکسلی شیء مرجع
    min_dim_ratio = pixel_span / max(1.0, min(img_width, img_height))
    if pixel_span < 25:
        warnings.append(
            f"اندازه شیء مرجع در تصویر بسیار کوچک است ({pixel_span:.0f} پیکسل) که خطای نسبی مقیاس را به‌شدت افزایش می‌دهد."
        )
    elif pixel_span < 50:
        warnings.append(
            f"اندازه شیء مرجع در تصویر نسبتاً کوچک است ({pixel_span:.0f} پیکسل)؛ نزدیک‌تر کردن دوربین یا استفاده از شاخص بزرگ‌تر دقت را بهبود می‌دهد."
        )

    if aspect_distortion > 0.15:
        warnings.append(
            f"نسبت ابعاد مشاهده‌شده شیء مرجع ({observed_aspect:.2f}) نشان‌دهنده زاویه مایل دوربین و اعوجاج پرسپکتیو است."
        )

    if persp_risk == "high":
        warnings.append(
            "ریسک اعوجاج پرسپکتیو بالا ارزیابی شده است؛ کالیبراسیون تک‌نقطه‌ای برای کل عمق توده سنگ دقت یکنواختی ندارد."
        )
    if depth_risk in ("medium", "high"):
        warnings.append(
            "اختلاف عمق احتمالی بین محل قرارگیری شیء مرجع و سایر قطعات توده سنگ می‌تواند بر برآورد ابعاد اثر بگذارد."
        )

    # پشتیبانی از کالیبراسیون دو‌نقطه‌ای (مثلاً دو توپ نزدیک و دور) برای تصحیح گرادیان پرسپکتیو عمق!
    all_detected_refs: list[dict[str, Any]] = []
    if detection_method == "auto_ai" and ai_references_all:
        for r in ai_references_all:
            rb = r.get("bbox_norm")
            if isinstance(rb, list) and len(rb) == 4:
                rw_px = max(1.0, abs(rb[2] - rb[0]) * img_width)
                rh_px = max(1.0, abs(rb[3] - rb[1]) * img_height)
                r_span = math.sqrt(rw_px * rh_px) if reference_shape == "circle" else (
                    math.hypot(rw_px, rh_px) if reference_shape == "line" else max(rw_px, rh_px)
                )
                all_detected_refs.append({
                    "bbox_norm": rb,
                    "shape": reference_shape,
                    "cy_norm": round((rb[1] + rb[3]) * 0.5, 4),
                    "pixel_span": round(r_span, 2),
                    "mm_per_pixel": round(reference_real_width_mm / r_span, 5),
                    "confidence": round(float(r.get("confidence") or det_confidence), 3),
                })
    if not all_detected_refs:
        all_detected_refs = [{
            "bbox_norm": chosen_bbox,
            "shape": reference_shape,
            "cy_norm": round((chosen_bbox[1] + chosen_bbox[3]) * 0.5, 4),
            "pixel_span": round(pixel_span, 2),
            "mm_per_pixel": round(mm_per_pixel, 5),
            "confidence": round(det_confidence, 3),
        }]

    depth_scale_model: dict[str, Any] | None = None
    if len(all_detected_refs) >= 2:
        sorted_by_y = sorted(all_detected_refs, key=lambda r: r["cy_norm"])
        top_ref, bot_ref = sorted_by_y[0], sorted_by_y[-1]
        if abs(bot_ref["cy_norm"] - top_ref["cy_norm"]) >= 0.12:
            depth_scale_model = {
                "mode": "dual_reference_depth_gradient",
                "y_far": top_ref["cy_norm"],
                "mm_per_px_far": top_ref["mm_per_pixel"],
                "y_near": bot_ref["cy_norm"],
                "mm_per_px_near": bot_ref["mm_per_pixel"],
            }
            # با دو شیء مرجع در دو عمق، ریسک اختلاف عمق کاهش می‌یابد
            if depth_risk == "high":
                depth_risk = "medium"
            elif depth_risk == "medium":
                depth_risk = "low"
            warnings = [
                w for w in warnings
                if "یک شیء مرجع منفرد" not in w
            ]
            warnings.append(
                f"تعداد {len(all_detected_refs)} شیء مرجع در دو عمق شناسایی شد؛ تصحیح خطی مقیاس بر اساس عمق (Perspective Depth Gradient) اعمال گردید."
            )
    else:
        # هشدار علمی ثابت درباره محدودیت یک شیء مرجع منفرد
        warnings.append(
            "یک شیء مرجع منفرد در عکس دوبعدی، مقیاس دقیق تمام نقاط با عمق و زاویه متفاوت را تضمین نمی‌کند."
        )

    # محاسبه امتیاز واقعی کیفیت کالیبراسیون (0..100)
    span_score = 100.0 if pixel_span >= 80 else (78.0 if pixel_span >= 45 else (52.0 if pixel_span >= 25 else 25.0))
    if min_dim_ratio > 0.55:
        span_score = min(span_score, 75.0)
    conf_score = det_confidence * 100.0
    vis_score = {"clear": 100.0, "manual_marked": 85.0, "partial": 62.0, "obscured": 35.0}.get(visibility, 60.0)
    persp_penalty = {"low": 0.0, "medium": 10.0, "high": 24.0}.get(persp_risk, 12.0)
    depth_penalty = {"low": 0.0, "medium": 8.0, "high": 18.0}.get(depth_risk, 10.0)
    cal_score = max(10.0, min(100.0, (conf_score * 0.40 + span_score * 0.35 + vis_score * 0.25) - persp_penalty * 0.6 - depth_penalty * 0.5))

    return {
        "calibrated": True,
        "detection_method": detection_method,
        "reference_name": reference_name,
        "reference_shape": reference_shape,
        "reference_real_width_mm": round(reference_real_width_mm, 2),
        "reference_real_height_mm": round(reference_real_height_mm, 2) if reference_real_height_mm else None,
        "bbox_norm": chosen_bbox,
        "reference_objects": all_detected_refs,
        "depth_scale_model": depth_scale_model,
        "pixel_width": round(px_w, 2),
        "pixel_height": round(px_h, 2),
        "pixel_span": round(pixel_span, 2),
        "mm_per_pixel": round(mm_per_pixel, 5),
        "detection_confidence": round(det_confidence, 3),
        "visibility": visibility,
        "observed_aspect_ratio": round(observed_aspect, 3),
        "aspect_distortion_pct": round(aspect_distortion * 100.0, 1),
        "perspective_distortion_risk": persp_risk,
        "depth_difference_risk": depth_risk,
        "ai_notes": str(ai_ref.get("notes") or ""),
        "calibration_score": round(cal_score, 1),
        "warnings": warnings,
    }


def _weighted_percentile(sorted_pairs: list[tuple[float, float]], target_pct: float) -> float | None:
    """محاسبه دقیق صدک تجمعی (D20/D50/D80/D90) با درون‌یابی خطی روی منحنی گذرنده تجمعی."""
    if not sorted_pairs:
        return None
    total_w = sum(w for _, w in sorted_pairs)
    if total_w <= 0:
        return None
    if len(sorted_pairs) == 1:
        return round(sorted_pairs[0][0], 2)

    target_frac = target_pct / 100.0
    cum_w = 0.0
    prev_size = 0.0
    prev_frac = 0.0
    for size, w in sorted_pairs:
        cum_w += w
        frac = cum_w / total_w
        if frac >= target_frac:
            if frac == prev_frac:
                return round(size, 2)
            t = (target_frac - prev_frac) / (frac - prev_frac)
            val = prev_size + t * (size - prev_size)
            return round(val, 2)
        prev_size = size
        prev_frac = frac
    return round(sorted_pairs[-1][0], 2)


def classify_fragment_size(
    equiv_mm: float,
    *,
    fine_threshold_mm: float,
    coarse_threshold_mm: float,
    max_acceptance_size_mm: float | None = None,
) -> str:
    if max_acceptance_size_mm and equiv_mm > max_acceptance_size_mm:
        return "oversize"
    if equiv_mm < fine_threshold_mm:
        return "fine"
    if equiv_mm >= coarse_threshold_mm:
        return "coarse"
    return "medium"


def calculate_fragmentation(
    *,
    raw_fragments: list[dict[str, Any]],
    img_width: int,
    img_height: int,
    calibration_result: dict[str, Any],
    crusher_config: dict[str, Any],
    methodology: str = "area_weighted_2d",
) -> dict[str, Any]:
    """محاسبه کامل ابعاد تک‌تک قطعات، شاخص‌های آماری، D20/D50/D80/D90/Dmax و داده‌های واقعی ۴ نمودار."""
    mm_per_px = calibration_result.get("mm_per_pixel")
    if not mm_per_px or mm_per_px <= 0:
        return {
            "fragments": [],
            "fragment_count": 0,
            "stats": {},
            "size_distribution": {},
            "statistics_detail": {},
        }

    fine_thr = float(crusher_config.get("fine_threshold_mm") or 100.0)
    coarse_thr = float(crusher_config.get("coarse_threshold_mm") or 400.0)
    max_accept = float(crusher_config.get("max_acceptance_size_mm") or 500.0)

    depth_model = calibration_result.get("depth_scale_model")

    def _local_mm_per_px(cy_norm: float) -> float:
        if not depth_model:
            return float(mm_per_px)
        y_far = float(depth_model["y_far"])
        y_near = float(depth_model["y_near"])
        s_far = float(depth_model["mm_per_px_far"])
        s_near = float(depth_model["mm_per_px_near"])
        if abs(y_near - y_far) < 1e-4:
            return float(mm_per_px)
        t = (cy_norm - y_far) / (y_near - y_far)
        t = max(-0.25, min(1.25, t))
        val = s_far + t * (s_near - s_far)
        return max(min(s_far, s_near) * 0.6, min(max(s_far, s_near) * 1.4, val))

    measured_fragments: list[dict[str, Any]] = []
    frag_idx = 0
    for item in raw_fragments:
        poly = item.get("polygon_norm") or []
        geom = compute_polygon_geometry(poly, img_width, img_height)
        if not geom["valid"]:
            continue
        frag_idx += 1
        local_scale = _local_mm_per_px(geom["centroid_norm"][1])
        d_eq_mm = geom["equiv_diameter_px"] * local_scale
        major_mm = geom["major_axis_px"] * local_scale
        minor_mm = geom["minor_axis_px"] * local_scale
        area_mm2 = geom["pixel_area"] * (local_scale ** 2)
        area_cm2 = area_mm2 / 100.0

        size_cls = classify_fragment_size(
            d_eq_mm,
            fine_threshold_mm=fine_thr,
            coarse_threshold_mm=coarse_thr,
            max_acceptance_size_mm=max_accept,
        )
        measured_fragments.append({
            "fragment_index": frag_idx,
            "polygon_norm": poly,
            "bbox_norm": geom["bbox_norm"],
            "centroid_norm": geom["centroid_norm"],
            "pixel_area": geom["pixel_area"],
            "pixel_perimeter": geom["pixel_perimeter"],
            "major_axis_px": geom["major_axis_px"],
            "minor_axis_px": geom["minor_axis_px"],
            "equivalent_diameter_mm": round(d_eq_mm, 2),
            "major_axis_mm": round(major_mm, 2),
            "minor_axis_mm": round(minor_mm, 2),
            "area_cm2": round(area_cm2, 2),
            "size_class": size_cls,
            "confidence": round(float(item.get("confidence", 0.0)), 3),
            "is_partially_occluded": bool(item.get("is_partially_occluded", False)),
            "touches_border": bool(item.get("touches_border", False) or geom["touches_border"]),
            "label_note": str(item.get("label_note") or "")[:160],
        })

    if not measured_fragments:
        return {
            "fragments": [],
            "fragment_count": 0,
            "stats": {},
            "size_distribution": {},
            "statistics_detail": {},
        }

    diameters = [f["equivalent_diameter_mm"] for f in measured_fragments]
    areas = [f["area_cm2"] for f in measured_fragments]
    total_area_cm2 = sum(areas)
    n_frags = len(measured_fragments)

    # جفت‌های (قطر معادل، وزن) برای منحنی گذرنده تجمعی
    if methodology == "count_weighted_2d":
        weighted_pairs = sorted((f["equivalent_diameter_mm"], 1.0) for f in measured_fragments)
        weight_label = "تعداد قطعات (2D Count-Weighted)"
    else:
        methodology = "area_weighted_2d"
        weighted_pairs = sorted((f["equivalent_diameter_mm"], max(0.001, f["area_cm2"])) for f in measured_fragments)
        weight_label = "مساحت سطحی قابل‌مشاهده (2D Surface-Area Weighted)"

    d20 = _weighted_percentile(weighted_pairs, 20.0)
    d50 = _weighted_percentile(weighted_pairs, 50.0)
    d80 = _weighted_percentile(weighted_pairs, 80.0)
    d90 = _weighted_percentile(weighted_pairs, 90.0)
    dmax = round(max(diameters), 2)
    min_size = round(min(diameters), 2)
    mean_size = round(statistics.fmean(diameters), 2)
    median_size = round(statistics.median(diameters), 2)
    std_dev = round(statistics.stdev(diameters), 2) if n_frags >= 2 else 0.0

    # درصدهای ریزدانه، متوسط و درشت‌دانه (بر اساس وزن روش انتخاب‌شده)
    total_w = sum(w for _, w in weighted_pairs)

    def _w_for(frag: dict[str, Any]) -> float:
        return 1.0 if methodology == "count_weighted_2d" else max(0.001, frag["area_cm2"])

    fine_w = sum(_w_for(f) for f in measured_fragments if f["equivalent_diameter_mm"] < fine_thr)
    medium_w = sum(_w_for(f) for f in measured_fragments if fine_thr <= f["equivalent_diameter_mm"] < coarse_thr)
    coarse_w = sum(_w_for(f) for f in measured_fragments if f["equivalent_diameter_mm"] >= coarse_thr)
    oversize_w = sum(_w_for(f) for f in measured_fragments if f["equivalent_diameter_mm"] > max_accept)

    fine_pct = round((fine_w / total_w) * 100.0, 2) if total_w > 0 else 0.0
    medium_pct = round((medium_w / total_w) * 100.0, 2) if total_w > 0 else 0.0
    coarse_pct = round((coarse_w / total_w) * 100.0, 2) if total_w > 0 else 0.0
    oversize_pct = round((oversize_w / total_w) * 100.0, 2) if total_w > 0 else 0.0

    # نمودار ۱ و ۳: هیستوگرام توزیع ابعاد و توزیع فراوانی
    histogram: list[dict[str, Any]] = []
    for lo, hi, label in DEFAULT_SIZE_BINS_MM:
        in_bin = [
            f for f in measured_fragments
            if f["equivalent_diameter_mm"] >= lo and (hi is None or f["equivalent_diameter_mm"] < hi)
        ]
        bin_count = len(in_bin)
        bin_w = sum(_w_for(f) for f in in_bin)
        histogram.append({
            "label": label,
            "min_mm": lo,
            "max_mm": hi,
            "count": bin_count,
            "frequency_pct": round((bin_count / n_frags) * 100.0, 2),
            "weighted_pct": round((bin_w / total_w) * 100.0, 2) if total_w > 0 else 0.0,
        })

    # نمودار ۲: منحنی تجمعی گذرنده (Cumulative Passing Curve) با نقاط واقعی
    cumulative_passing: list[dict[str, Any]] = [{"size_mm": 0.0, "passing_pct": 0.0, "count_passing_pct": 0.0}]
    cum_w = 0.0
    cum_c = 0
    for sz, w in weighted_pairs:
        cum_w += w
        cum_c += 1
        cumulative_passing.append({
            "size_mm": round(sz, 1),
            "passing_pct": round((cum_w / total_w) * 100.0, 2) if total_w > 0 else 0.0,
            "count_passing_pct": round((cum_c / n_frags) * 100.0, 2),
        })

    # نمودار ۳: توزیع فراوانی تطبیقی (۱۰ بازه مساوی بین min و max برای مشاهده دقیق تراکم قطعات)
    freq_bins: list[dict[str, Any]] = []
    span = max(10.0, dmax - min_size)
    n_freq_bins = min(10, max(5, int(round(math.sqrt(n_frags)))))
    step = span / n_freq_bins
    for i in range(n_freq_bins):
        b_lo = min_size + i * step
        b_hi = min_size + (i + 1) * step + (0.01 if i == n_freq_bins - 1 else 0.0)
        cnt = sum(1 for d in diameters if b_lo <= d < b_hi)
        freq_bins.append({
            "range_label": f"{b_lo:.0f}–{b_hi:.0f}",
            "center_mm": round((b_lo + b_hi) * 0.5, 1),
            "count": cnt,
            "pct": round((cnt / n_frags) * 100.0, 2),
        })

    # نمودار ۴: توزیع کلاس‌های ابعادی
    fine_cnt = sum(1 for f in measured_fragments if f["equivalent_diameter_mm"] < fine_thr)
    medium_cnt = sum(1 for f in measured_fragments if fine_thr <= f["equivalent_diameter_mm"] < coarse_thr)
    coarse_only_cnt = sum(1 for f in measured_fragments if coarse_thr <= f["equivalent_diameter_mm"] <= max_accept)
    oversize_cnt = sum(1 for f in measured_fragments if f["equivalent_diameter_mm"] > max_accept)
    coarse_only_w = sum(_w_for(f) for f in measured_fragments if coarse_thr <= f["equivalent_diameter_mm"] <= max_accept)

    size_class_distribution = [
        {
            "key": "fine",
            "label": f"ریزدانه (< {fine_thr:g} mm)",
            "count": fine_cnt,
            "pct": fine_pct,
            "color": "#0ea5e9",
        },
        {
            "key": "medium",
            "label": f"متوسط ({fine_thr:g}–{coarse_thr:g} mm)",
            "count": medium_cnt,
            "pct": medium_pct,
            "color": "#10b981",
        },
        {
            "key": "coarse",
            "label": f"درشت‌دانه ({coarse_thr:g}–{max_accept:g} mm)",
            "count": coarse_only_cnt,
            "pct": round((coarse_only_w / total_w) * 100.0, 2) if total_w > 0 else 0.0,
            "color": "#f59e0b",
        },
        {
            "key": "oversize",
            "label": f"بیش‌ازحد مجاز (> {max_accept:g} mm)",
            "count": oversize_cnt,
            "pct": oversize_pct,
            "color": "#e11d48",
        },
    ]

    # نسبت یکنواختی (Uniformity Coefficient Cu = D60/D10 تقریبی و D80/D20)
    d10 = _weighted_percentile(weighted_pairs, 10.0)
    d60 = _weighted_percentile(weighted_pairs, 60.0)
    cu = round(d60 / d10, 2) if (d60 and d10 and d10 > 0) else None
    spread_ratio = round(d80 / d20, 2) if (d80 and d20 and d20 > 0) else None

    total_seg_px = sum(f["pixel_area"] for f in measured_fragments)
    segmented_coverage_pct = round(min(100.0, (total_seg_px / max(1.0, img_width * img_height)) * 100.0), 2)

    methodology_docs = {
        "methodology_key": methodology,
        "weighting_basis": weight_label,
        "equivalent_diameter_formula": "d_eq = 2 * sqrt(A_visible / pi) * (mm_per_pixel)",
        "percentile_definitions": {
            "D20": "قطر معادل برآوردی که ۲۰٪ از وزن تجمعی سطحی (یا تعدادی) قطعات قابل‌مشاهده کوچک‌تر از آن است.",
            "D50": "قطر میانه برآوردی (۵۰٪ گذرنده تجمعی) — شاخص مرکزی خردایش سطحی.",
            "D80": "قطر معادل برآوردی که ۸۰٪ از توزیع سطحی قطعات کوچک‌تر از آن است — شاخص کلیدی مهندسی خردایش و سنگ‌شکن.",
            "D90": "قطر معادل برآوردی در صدک ۹۰٪ گذرنده تجمعی — نشانگر بخش درشت توده.",
            "Dmax": "بزرگ‌ترین قطر معادل برآوردی در میان قطعات سنگ شناسایی‌شده در تصویر.",
        },
        "scientific_limitations": SCIENTIFIC_LIMITATIONS_FA,
        "is_2d_image_estimate": True,
        "is_mass_verified_sieve": False,
    }

    return {
        "fragments": measured_fragments,
        "fragment_count": n_frags,
        "stats": {
            "d20_mm": d20,
            "d50_mm": d50,
            "d80_mm": d80,
            "d90_mm": d90,
            "dmax_mm": dmax,
            "min_size_mm": min_size,
            "mean_size_mm": mean_size,
            "median_size_mm": median_size,
            "std_dev_mm": std_dev,
            "fine_pct": fine_pct,
            "medium_pct": medium_pct,
            "coarse_pct": coarse_pct,
            "oversize_pct": oversize_pct,
        },
        "size_distribution": {
            "histogram": histogram,
            "cumulative_passing": cumulative_passing,
            "cumulative_markers": {"d20_mm": d20, "d50_mm": d50, "d80_mm": d80, "d90_mm": d90},
            "frequency_distribution": freq_bins,
            "size_class_distribution": size_class_distribution,
        },
        "statistics_detail": {
            "d10_mm": d10,
            "d60_mm": d60,
            "uniformity_coefficient_cu": cu,
            "spread_ratio_d80_d20": spread_ratio,
            "total_visible_fragment_area_cm2": round(total_area_cm2, 2),
            "segmented_image_coverage_pct": segmented_coverage_pct,
            "fine_threshold_mm": fine_thr,
            "coarse_threshold_mm": coarse_thr,
            "max_acceptance_size_mm": max_accept,
            "methodology_documentation": methodology_docs,
        },
    }


def assess_crusher_feed(
    *,
    stats: dict[str, Any],
    crusher_config: dict[str, Any],
) -> dict[str, Any]:
    """ارزیابی تناسب توزیع برآوردی خردایش تصویر با پارامترهای پذیرش سنگ‌شکن فکی پایین‌دست."""
    max_accept = float(crusher_config.get("max_acceptance_size_mm") or 500.0)
    opt_min = float(crusher_config.get("optimal_min_mm") or 100.0)
    opt_max = float(crusher_config.get("optimal_max_mm") or 350.0)
    max_oversize_allowed = float(crusher_config.get("max_oversize_pct") or 10.0)

    d80 = stats.get("d80_mm")
    dmax = stats.get("dmax_mm")
    oversize_pct = float(stats.get("oversize_pct") or 0.0)
    fine_pct = float(stats.get("fine_pct") or 0.0)
    medium_pct = float(stats.get("medium_pct") or 0.0)
    coarse_pct = float(stats.get("coarse_pct") or 0.0)

    if d80 is None:
        return {
            "status": "unavailable",
            "status_label": "ارزیابی ناموجود",
            "profile_name": crusher_config.get("name", ""),
            "disclaimer": "به دلیل نبود داده‌های معتبر خردایش، ارزیابی خوراک سنگ‌شکن انجام نشد.",
        }

    exceeds_oversize_limit = oversize_pct > max_oversize_allowed
    d80_above_optimal = d80 > opt_max
    d80_below_optimal = d80 < opt_min
    d80_above_max = d80 > max_accept

    recommendations: list[str] = []
    if d80_above_max or oversize_pct > max(max_oversize_allowed * 1.5, 20.0):
        status = "unsuitable_oversize"
        status_label = "نامناسب — ریسک بالای تخته‌سنگ (Oversize)"
        recommendations.append(
            f"درصد برآوردی قطعات بزرگ‌تر از حد پذیرش ({oversize_pct:.1f}٪ در برابر سقف {max_oversize_allowed:g}٪) بالاست؛ احتمال گیرکردن در دهانه سنگ‌شکن فکی و نیاز به پیکور (Secondary Breaking) وجود دارد."
        )
    elif exceeds_oversize_limit or d80_above_optimal:
        status = "marginal_warning"
        status_label = "مرزی / نیازمند بررسی مهندسی"
        if d80_above_optimal:
            recommendations.append(
                f"شاخص D80 برآوردی ({d80:.1f} mm) بالاتر از حد مطلوب ({opt_max:g} mm) است؛ بازنگری خرج ویژه (Powder Factor) یا الگوی حفاری پیشنهاد می‌شود."
            )
        if exceeds_oversize_limit:
            recommendations.append(
                f"سهم قطعات بیش‌ازحد مجاز ({oversize_pct:.1f}٪) از آستانه تنظیم‌شده ({max_oversize_allowed:g}٪) عبور کرده است."
            )
    elif d80_below_optimal:
        status = "marginal_fine"
        status_label = "خردایش ریزتر از بازه هدف (احتمال مصرف اضافی خرج)"
        recommendations.append(
            f"شاخص D80 برآوردی ({d80:.1f} mm) کمتر از حد پایین بازه مطلوب ({opt_min:g} mm) است؛ امکان بهینه‌سازی هزینه مواد ناریه بررسی شود."
        )
    else:
        status = "suitable"
        status_label = "مناسب در بازه پذیرش پیکربندی‌شده"
        recommendations.append(
            f"شاخص D80 برآوردی ({d80:.1f} mm) در بازه مطلوب ({opt_min:g}–{opt_max:g} mm) و سهم Oversize ({oversize_pct:.1f}٪) در محدوده مجاز است."
        )

    return {
        "status": status,
        "status_label": status_label,
        "profile_name": crusher_config.get("name", "سنگ‌شکن فکی"),
        "crusher_type": crusher_config.get("crusher_type", "سنگ‌شکن فکی اولیه"),
        "max_acceptance_size_mm": max_accept,
        "optimal_min_mm": opt_min,
        "optimal_max_mm": opt_max,
        "max_oversize_pct": max_oversize_allowed,
        "estimated_exceeding_pct": oversize_pct,
        "estimated_fine_pct": fine_pct,
        "estimated_medium_pct": medium_pct,
        "estimated_coarse_pct": coarse_pct,
        "estimated_d80_mm": d80,
        "estimated_dmax_mm": dmax,
        "d80_within_optimal": opt_min <= d80 <= opt_max,
        "recommendations": recommendations,
        "is_photographic_estimate": True,
        "disclaimer": (
            "این ارزیابی صرفاً «برآورد تصویری از سطح توده سنگ» است و جایگزین اندازه‌گیری واقعی "
            "خوراک ورودی به سنگ‌شکن (Belt/Sieve Analysis) نیست؛ همچنین تضمین نمی‌کند کل توده "
            "تحلیل‌شده عیناً با همین توزیع به سنگ‌شکن تحویل شود."
        ),
    }


def evaluate_analysis_quality(
    *,
    image_quality: dict[str, Any],
    calibration_result: dict[str, Any],
    fragments: list[dict[str, Any]],
    scene_assessment: dict[str, Any],
    segmented_coverage_pct: float,
) -> dict[str, Any]:
    """ارزیابی عددی کیفیت و اعتبار تحلیل بر اساس ۵ معیار واقعی اندازه‌گیری‌شده (بدون عدد ساختگی)."""
    if not calibration_result.get("calibrated") or not fragments:
        return {
            "quality_score": 0.0,
            "quality_status": "analysis_unavailable",
            "quality_label": "تحلیل ناممکن / ناموجود (Analysis Unavailable)",
            "components": [],
            "warnings": list(image_quality.get("warnings") or [])
            + list(calibration_result.get("warnings") or [])
            + ["به دلیل عدم کالیبراسیون معتبر یا عدم شناسایی قطعات سنگ، تحلیل قابل‌اتکا تولید نشد."],
        }

    res_sharp = float(image_quality.get("resolution_sharpness_score", 50.0))
    light_cont = float(image_quality.get("lighting_contrast_score", 50.0))
    cal_score = float(calibration_result.get("calibration_score", 40.0))

    mean_conf = statistics.fmean(float(f.get("confidence", 0.0)) for f in fragments) * 100.0
    n_frags = len(fragments)
    # تعداد کم قطعات نمونه آماری ضعیف‌تری می‌سازد
    sample_size_factor = 1.0 if n_frags >= 15 else (0.85 if n_frags >= 8 else 0.65)
    seg_conf_score = round(min(100.0, mean_conf * sample_size_factor), 1)

    occluded_ratio = sum(1 for f in fragments if f.get("is_partially_occluded")) / n_frags
    border_ratio = sum(1 for f in fragments if f.get("touches_border")) / n_frags
    occ_severity = str(scene_assessment.get("overlap_occlusion_severity") or "medium").lower()
    occ_penalty = {"low": 0.0, "medium": 12.0, "high": 28.0}.get(occ_severity, 12.0)
    coverage_score = 100.0 if segmented_coverage_pct >= 25.0 else (75.0 if segmented_coverage_pct >= 12.0 else 48.0)
    occ_cov_score = round(
        max(15.0, min(100.0, coverage_score - occluded_ratio * 35.0 - border_ratio * 20.0 - occ_penalty)),
        1,
    )

    overall = round(
        res_sharp * 0.20
        + light_cont * 0.15
        + cal_score * 0.28
        + seg_conf_score * 0.22
        + occ_cov_score * 0.15,
        1,
    )

    warnings: list[str] = []
    warnings.extend(image_quality.get("warnings") or [])
    warnings.extend(calibration_result.get("warnings") or [])
    warnings.extend(scene_assessment.get("scene_warnings") or [])

    if n_frags < 10:
        warnings.append(
            f"تعداد قطعات تفکیک‌شده کم است ({n_frags} قطعه)؛ پایداری آماری صدک‌های D50/D80 محدود خواهد بود."
        )
    if mean_conf < 65.0:
        warnings.append(f"میانگین اطمینان مدل در تشخیص قطعات پایین است ({mean_conf:.0f}٪).")
    if occluded_ratio > 0.4:
        warnings.append(f"هم‌پوشانی و انسداد قطعات بالاست ({occluded_ratio * 100:.0f}٪ قطعات دارای انسداد جزئی هستند).")
    if not scene_assessment.get("is_blasted_rock_pile", True):
        overall = min(overall, 35.0)
        warnings.append("مدل بینایی تشخیص داد که تصویر احتمالاً توده سنگ انفجار استاندارد نیست.")

    # حفظ یکتایی هشدارها با حفظ ترتیب
    dedup_warnings: list[str] = []
    for w in warnings:
        if w and w not in dedup_warnings:
            dedup_warnings.append(w)

    if overall >= 74.0 and cal_score >= 55.0 and n_frags >= 8:
        q_status = "high_confidence"
        q_label = "اطمینان بالا (High Confidence)"
    elif overall >= 48.0:
        q_status = "medium_confidence"
        q_label = "اطمینان متوسط (Medium Confidence)"
    else:
        q_status = "low_confidence"
        q_label = "اطمینان پایین (Low Confidence)"

    components = [
        {"key": "resolution_sharpness", "label": "وضوح و تیزی تصویر (Resolution & Sharpness)", "score": round(res_sharp, 1), "weight_pct": 20},
        {"key": "lighting_contrast", "label": "نوردهی و کنتراست (Lighting & Contrast)", "score": round(light_cont, 1), "weight_pct": 15},
        {"key": "reference_calibration", "label": "تشخیص شیء مرجع و اعتبار کالیبراسیون", "score": round(cal_score, 1), "weight_pct": 28},
        {"key": "segmentation_confidence", "label": "اطمینان مدل سگمنتیشن قطعات", "score": round(seg_conf_score, 1), "weight_pct": 22},
        {"key": "occlusion_coverage", "label": "پوشش سطحی، هم‌پوشانی و پرسپکتیو", "score": round(occ_cov_score, 1), "weight_pct": 15},
    ]

    return {
        "quality_score": overall,
        "quality_status": q_status,
        "quality_label": q_label,
        "mean_segmentation_confidence_pct": round(mean_conf, 1),
        "occluded_fragments_pct": round(occluded_ratio * 100.0, 1),
        "border_fragments_pct": round(border_ratio * 100.0, 1),
        "segmented_coverage_pct": segmented_coverage_pct,
        "image_metrics": image_quality,
        "components": components,
        "warnings": dedup_warnings,
    }


def evaluate_training_sample_eligibility(
    *,
    participate_in_shared_training: bool,
    auto_select_useful_samples: bool,
    quality_result: dict[str, Any],
    calibration_result: dict[str, Any],
    fragment_count: int,
    stats: dict[str, Any],
) -> dict[str, Any]:
    """ارزیابی خودکار ارزش آموزشی نمونه برای صف بازبینی متخصص (Active Learning).

    نکته حیاتی: خروجی مدل هرگز به‌صورت خودکار به‌عنوان Ground Truth معتبر پذیرفته نمی‌شود.
    """
    if not participate_in_shared_training:
        return {
            "eligibility_status": "opted_out",
            "ground_truth_status": "unverified_prediction",
            "selection_score": 0.0,
            "selection_reasons": ["سیاست داده این معدن/تب در حالت عدم مشارکت (Opt-Out) قرار دارد."],
        }

    q_score = float(quality_result.get("quality_score") or 0.0)
    img_metrics = quality_result.get("image_metrics") or {}
    megapixels = float(img_metrics.get("megapixels") or 0.0)
    mean_conf = float(quality_result.get("mean_segmentation_confidence_pct") or 0.0)
    occ_pct = float(quality_result.get("occluded_fragments_pct") or 0.0)
    oversize_pct = float(stats.get("oversize_pct") or 0.0)

    reasons: list[str] = []
    score = 0.0

    # پایه کیفیت تصویر: تصاویر تار یا غیرکالیبره مناسب آموزش نیستند
    if megapixels >= 0.9 and float(img_metrics.get("sharpness_score") or 0) >= 45:
        score += 35.0
        reasons.append("وضوح و شارپنس تصویر برای برچسب‌گذاری تخصصی مناسب است.")
    else:
        return {
            "eligibility_status": "rejected",
            "ground_truth_status": "rejected_noisy",
            "selection_score": round(q_score * 0.25, 1),
            "selection_reasons": ["وضوح یا تیزی تصویر برای ورود به مجموعه آموزشی کافی نیست."],
        }

    # نمونه‌های دشوار یا نامطمئن برای یادگیری فعال (Active Learning) ارزش بالا دارند
    if 45.0 <= mean_conf <= 78.0:
        score += 28.0
        reasons.append("نمونه چالشی (اطمینان متوسط مدل) — ارزشمند برای بهبود تفکیک مرزی پس از اصلاح توسط متخصص.")
    elif mean_conf > 78.0 and fragment_count >= 15:
        score += 18.0
        reasons.append("نمونه معرف با تراکم قطعات مناسب.")

    if occ_pct >= 20.0:
        score += 17.0
        reasons.append("دارای هم‌پوشانی واقعی قطعات — مفید برای آموزش تفکیک سنگ‌های مجاور.")

    if oversize_pct >= 12.0:
        score += 15.0
        reasons.append("دارای توزیع متنوع شامل تخته‌سنگ‌های درشت (Oversize).")

    if calibration_result.get("calibrated"):
        score += 10.0

    score = round(min(100.0, score), 1)
    if auto_select_useful_samples and score >= 55.0:
        elig = "selected_for_review"
    else:
        elig = "eligible_unlabeled"

    return {
        "eligibility_status": elig,
        "ground_truth_status": "unverified_prediction",
        "selection_score": score,
        "selection_reasons": reasons,
    }
