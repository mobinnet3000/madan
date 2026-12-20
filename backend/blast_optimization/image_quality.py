"""موتور پردازش تصویر، ارزیابی کیفیت واقعی پیکسل‌ها، هندسه چندضلعی قطعات و رندر تصویر خروجی Read-Only.

تمام محاسبات کیفیت تصویر (وضوح، شارپنس لاپلاسین، نوردهی، کنتراست، کلیپینگ) و
هندسه ماسک قطعات (مساحت، محیط، قطر معادل، محورهای اصلی با ممان مرتبه دوم)
به‌صورت کاملاً دترمینستیک و واقعی بر اساس پیکسل‌های تصویر ورودی و چندضلعی‌های
استخراج‌شده انجام می‌شود.
"""

from __future__ import annotations

import hashlib
import io
import math
import os
from pathlib import Path
from typing import Any

from django.conf import settings
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError


ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
MIN_IMAGE_WIDTH = 200
MIN_IMAGE_HEIGHT = 200

FONTS_DIR = Path(settings.BASE_DIR) / "machines" / "fonts"

# رنگ‌های کلاس ابعادی قطعات روی تصویر خروجی پردازش‌شده (RGBA)
SIZE_CLASS_COLORS: dict[str, tuple[tuple[int, int, int, int], tuple[int, int, int, int]]] = {
    "fine": ((14, 165, 233, 62), (14, 165, 233, 240)),       # آبی آسمانی — ریزدانه
    "medium": ((16, 185, 129, 64), (16, 185, 129, 240)),     # سبز زمردی — متوسط
    "coarse": ((245, 158, 11, 70), (245, 158, 11, 245)),     # کهربایی — درشت‌دانه
    "oversize": ((225, 29, 72, 82), (225, 29, 72, 250)),     # قرمز زرشکی — بیش‌ازحد مجاز
}


class ImageValidationError(ValueError):
    """خطای اعتبارسنجی فایل تصویر آپلودشده."""


def validate_uploaded_image(uploaded_file) -> dict[str, Any]:
    """بررسی کامل نوع واقعی، حجم، ابعاد و سلامت تصویر آپلودشده."""
    max_bytes = getattr(settings, "BLAST_MAX_IMAGE_BYTES", 12 * 1024 * 1024)
    size_bytes = getattr(uploaded_file, "size", None)
    if size_bytes is not None and size_bytes > max_bytes:
        raise ImageValidationError(
            f"حجم تصویر ({size_bytes / (1024 * 1024):.1f} مگابایت) بیش از حد مجاز "
            f"({max_bytes / (1024 * 1024):.0f} مگابایت) است."
        )

    pos = uploaded_file.tell() if hasattr(uploaded_file, "tell") else 0
    raw = uploaded_file.read()
    if hasattr(uploaded_file, "seek"):
        uploaded_file.seek(pos)

    if not raw:
        raise ImageValidationError("فایل تصویر خالی است.")
    if len(raw) > max_bytes:
        raise ImageValidationError(
            f"حجم تصویر بیش از حد مجاز ({max_bytes / (1024 * 1024):.0f} مگابایت) است."
        )

    try:
        with Image.open(io.BytesIO(raw)) as img:
            fmt = (img.format or "").upper()
            if fmt not in ALLOWED_IMAGE_FORMATS:
                raise ImageValidationError(
                    f"فرمت تصویر «{fmt or 'نامشخص'}» مجاز نیست. فرمت‌های مجاز: JPEG، PNG، WEBP."
                )
            img.verify()
        with Image.open(io.BytesIO(raw)) as img2:
            img2 = ImageOps.exif_transpose(img2)
            width, height = img2.size
    except ImageValidationError:
        raise
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ImageValidationError(f"فایل انتخاب‌شده یک تصویر معتبر نیست: {exc}") from exc

    if width < MIN_IMAGE_WIDTH or height < MIN_IMAGE_HEIGHT:
        raise ImageValidationError(
            f"وضوح تصویر ({width}×{height} پیکسل) کمتر از حداقل قابل قبول "
            f"({MIN_IMAGE_WIDTH}×{MIN_IMAGE_HEIGHT}) است."
        )

    sha256 = hashlib.sha256(raw).hexdigest()
    return {
        "width": int(width),
        "height": int(height),
        "size_bytes": len(raw),
        "format": fmt,
        "sha256": sha256,
    }


def evaluate_image_quality(image_path: str | Path) -> dict[str, Any]:
    """ارزیابی عددی واقعی کیفیت تصویر بر اساس پیکسل‌ها (رزولوشن، شارپنس لاپلاسین، نوردهی، کنتراست)."""
    with Image.open(image_path) as raw_img:
        img = ImageOps.exif_transpose(raw_img).convert("RGB")
        orig_w, orig_h = img.size

        # نمونه‌برداری یکنواخت برای محاسبه سریع و دقیق شارپنس و هیستوگرام
        max_side = 512
        scale = min(1.0, max_side / max(orig_w, orig_h))
        w = max(32, int(round(orig_w * scale)))
        h = max(32, int(round(orig_h * scale)))
        gray = img.resize((w, h), Image.Resampling.BILINEAR).convert("L")
        pixels = list(gray.getdata())

    n_pix = len(pixels)
    mean_luma = sum(pixels) / n_pix if n_pix else 0.0
    var_luma = sum((p - mean_luma) ** 2 for p in pixels) / n_pix if n_pix else 0.0
    rms_contrast = math.sqrt(var_luma)

    dark_clipped = sum(1 for p in pixels if p <= 12) / n_pix if n_pix else 0.0
    bright_clipped = sum(1 for p in pixels if p >= 245) / n_pix if n_pix else 0.0

    # کرنل لاپلاسین ۳×۳ روی شبکه نمونه‌برداری‌شده (سنجش واقعی تیزی لبه‌ها و فوکوس)
    lap_vals: list[float] = []
    step = 2 if (w * h > 80_000) else 1
    for y in range(1, h - 1, step):
        row = y * w
        prev_row = (y - 1) * w
        next_row = (y + 1) * w
        for x in range(1, w - 1, step):
            lap = (
                4.0 * pixels[row + x]
                - pixels[row + x - 1]
                - pixels[row + x + 1]
                - pixels[prev_row + x]
                - pixels[next_row + x]
            )
            lap_vals.append(lap)

    if lap_vals:
        lap_mean = sum(lap_vals) / len(lap_vals)
        lap_var = sum((v - lap_mean) ** 2 for v in lap_vals) / len(lap_vals)
    else:
        lap_var = 0.0

    megapixels = (orig_w * orig_h) / 1_000_000.0

    # امتیاز رزولوشن (0..100)
    if min(orig_w, orig_h) >= 1000 and megapixels >= 1.8:
        resolution_score = 100.0
    elif min(orig_w, orig_h) >= 720 and megapixels >= 0.9:
        resolution_score = 84.0
    elif min(orig_w, orig_h) >= 480:
        resolution_score = 65.0
    else:
        resolution_score = 42.0

    # امتیاز شارپنس (واریانس لاپلاسین روی تصویر 512px؛ تصاویر شارپ سنگ معمولاً >= 180)
    sharpness_score = min(100.0, max(10.0, (lap_var / 260.0) * 100.0))

    # امتیاز نوردهی و کنتراست
    exposure_penalty = 0.0
    if mean_luma < 55:
        exposure_penalty += (55 - mean_luma) * 1.1
    elif mean_luma > 210:
        exposure_penalty += (mean_luma - 210) * 1.1
    exposure_penalty += (dark_clipped + bright_clipped) * 70.0
    contrast_score = min(100.0, max(15.0, (rms_contrast / 55.0) * 100.0))
    lighting_contrast_score = max(10.0, min(100.0, (contrast_score * 0.55) + max(0.0, 100.0 - exposure_penalty) * 0.45))

    resolution_sharpness_score = round(resolution_score * 0.45 + sharpness_score * 0.55, 1)

    warnings: list[str] = []
    if megapixels < 0.8:
        warnings.append(
            f"وضوح تصویر پایین است ({orig_w}×{orig_h} پیکسل؛ {megapixels:.2f} مگاپیکسل) که دقت تفکیک ریزدانه‌ها را محدود می‌کند."
        )
    if sharpness_score < 45:
        warnings.append("تصویر دچار تاری یا عدم فوکوس کافی است (شاخص تیزی لبه پایین).")
    if mean_luma < 55:
        warnings.append("نور تصویر بسیار کم/تاریک است و سایه‌ها ممکن است باعث خطا در تشخیص مرز قطعات شود.")
    elif mean_luma > 210:
        warnings.append("نوردهی تصویر بیش از حد روشن (Overexposed) است و جزئیات سطح سنگ از دست رفته است.")
    if rms_contrast < 28:
        warnings.append("کنتراست تصویر پایین است؛ تفکیک سنگ‌های هم‌رنگ و مجاور دشوارتر خواهد بود.")
    if dark_clipped > 0.18:
        warnings.append(f"بخش قابل‌توجهی از تصویر ({dark_clipped * 100:.0f}٪) در سایه عمیق قرار دارد.")

    return {
        "width": orig_w,
        "height": orig_h,
        "megapixels": round(megapixels, 3),
        "mean_brightness": round(mean_luma, 1),
        "rms_contrast": round(rms_contrast, 1),
        "laplacian_variance": round(lap_var, 1),
        "dark_clipped_pct": round(dark_clipped * 100.0, 1),
        "bright_clipped_pct": round(bright_clipped * 100.0, 1),
        "resolution_score": round(resolution_score, 1),
        "sharpness_score": round(sharpness_score, 1),
        "resolution_sharpness_score": resolution_sharpness_score,
        "lighting_contrast_score": round(lighting_contrast_score, 1),
        "warnings": warnings,
    }


def compute_polygon_geometry(
    polygon_norm: list[list[float]],
    img_width: int,
    img_height: int,
) -> dict[str, Any]:
    """محاسبه دقیق هندسه پیکسلی یک چندضلعی نرمال‌شده (0..1):
    مساحت (Shoelace)، محیط، مرکز هندسی، کادر محدودکننده و محورهای اصلی (ممان دوم / Feret).
    """
    pts_px: list[tuple[float, float]] = []
    for pt in polygon_norm:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            continue
        nx = max(0.0, min(1.0, float(pt[0])))
        ny = max(0.0, min(1.0, float(pt[1])))
        pts_px.append((nx * img_width, ny * img_height))

    if len(pts_px) < 3:
        return {
            "valid": False,
            "pixel_area": 0.0,
            "pixel_perimeter": 0.0,
            "major_axis_px": 0.0,
            "minor_axis_px": 0.0,
            "equiv_diameter_px": 0.0,
            "bbox_norm": [0.0, 0.0, 0.0, 0.0],
            "centroid_norm": [0.0, 0.0],
            "touches_border": False,
        }

    # Shoelace area & centroid
    n = len(pts_px)
    signed_area_2 = 0.0
    cx_acc = 0.0
    cy_acc = 0.0
    perimeter = 0.0
    for i in range(n):
        x0, y0 = pts_px[i]
        x1, y1 = pts_px[(i + 1) % n]
        cross = x0 * y1 - x1 * y0
        signed_area_2 += cross
        cx_acc += (x0 + x1) * cross
        cy_acc += (y0 + y1) * cross
        perimeter += math.hypot(x1 - x0, y1 - y0)

    pixel_area = abs(signed_area_2) * 0.5
    if pixel_area < 4.0:
        return {
            "valid": False,
            "pixel_area": pixel_area,
            "pixel_perimeter": perimeter,
            "major_axis_px": 0.0,
            "minor_axis_px": 0.0,
            "equiv_diameter_px": 0.0,
            "bbox_norm": [0.0, 0.0, 0.0, 0.0],
            "centroid_norm": [0.0, 0.0],
            "touches_border": False,
        }

    cx = cx_acc / (3.0 * signed_area_2) if abs(signed_area_2) > 1e-6 else sum(p[0] for p in pts_px) / n
    cy = cy_acc / (3.0 * signed_area_2) if abs(signed_area_2) > 1e-6 else sum(p[1] for p in pts_px) / n

    xs = [p[0] for p in pts_px]
    ys = [p[1] for p in pts_px]
    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)

    # محور بزرگ (حداکثر فاصله دو رأس — Maximum Feret Diameter)
    max_feret = 0.0
    best_angle = 0.0
    for i in range(n):
        for j in range(i + 1, n):
            dx = pts_px[j][0] - pts_px[i][0]
            dy = pts_px[j][1] - pts_px[i][1]
            d = math.hypot(dx, dy)
            if d > max_feret:
                max_feret = d
                best_angle = math.atan2(dy, dx)

    # محور کوچک (پهنای عمود بر محور بزرگ — Orthogonal Feret)
    cos_a = math.cos(-best_angle)
    sin_a = math.sin(-best_angle)
    proj_y = [(p[0] - cx) * sin_a + (p[1] - cy) * cos_a for p in pts_px]
    minor_feret = max(proj_y) - min(proj_y) if proj_y else 0.0

    equiv_diameter_px = 2.0 * math.sqrt(pixel_area / math.pi)
    major_axis_px = max(max_feret, equiv_diameter_px)
    minor_axis_px = max(1.0, min(minor_feret, major_axis_px))

    margin_x = img_width * 0.008
    margin_y = img_height * 0.008
    touches_border = (
        x_min <= margin_x
        or y_min <= margin_y
        or x_max >= (img_width - margin_x)
        or y_max >= (img_height - margin_y)
    )

    return {
        "valid": True,
        "pixel_area": round(pixel_area, 2),
        "pixel_perimeter": round(perimeter, 2),
        "major_axis_px": round(major_axis_px, 2),
        "minor_axis_px": round(minor_axis_px, 2),
        "equiv_diameter_px": round(equiv_diameter_px, 2),
        "bbox_norm": [
            round(x_min / img_width, 5),
            round(y_min / img_height, 5),
            round(x_max / img_width, 5),
            round(y_max / img_height, 5),
        ],
        "centroid_norm": [
            round(max(0.0, min(1.0, cx / img_width)), 5),
            round(max(0.0, min(1.0, cy / img_height)), 5),
        ],
        "touches_border": touches_border,
    }


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for fname in ("Vazirmatn-FD-Bold.ttf", "Vazirmatn-FD-Medium.ttf", "Vazirmatn-FD-Regular.ttf"):
        p = FONTS_DIR / fname
        if p.is_file():
            try:
                return ImageFont.truetype(str(p), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def render_processed_segmentation_image(
    original_image_path: str | Path,
    fragments: list[dict[str, Any]],
    calibration_result: dict[str, Any],
    summary_stats: dict[str, Any],
    exclusion_zones_norm: list[list[list[float]]] | None = None,
    muckpile_roi_norm: list[list[float]] | None = None,
) -> bytes:
    """تولید تصویر خروجی پردازش‌شده (Read-Only PNG) به سبک مهندسی WipFrag:
    - شبکه برداری فیروزه‌ای (Cyan #00e5ff) روی مرز دقیق تک‌تک قطعات سنگ
    - حلقه‌های سبز روشن (شفاف در مرکز) دور یک یا چند شیء مرجع کالیبراسیون
    - ماسک تیره با حاشیه قرمز برای نواحی غیرسنگ (آسمان، کوه دوردست، ماشین‌آلات و بیرون از ROI توده سنگ)
    - نوار مقیاس و خلاصه شاخص‌ها در گوشه پایین (فقط‌خواندنی)
    """
    with Image.open(original_image_path) as src:
        base = ImageOps.exif_transpose(src).convert("RGBA")

    w, h = base.size
    max_out = 1920
    if max(w, h) > max_out:
        ratio = max_out / max(w, h)
        base = base.resize((int(round(w * ratio)), int(round(h * ratio))), Image.Resampling.LANCZOS)
        w, h = base.size

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay, "RGBA")

    n_frags = len(fragments)
    stroke_w = max(1, int(round(min(w, h) / (580 if n_frags > 45 else 420))))
    font_size = max(11, min(20, int(round(min(w, h) / 60))))
    badge_font = _load_font(font_size)
    legend_font = _load_font(max(12, min(18, int(round(min(w, h) / 62)))))

    # ۰) تیره‌سازی نواحی خارج از ROI توده سنگ (کوه دوردست/آسمان) + مرز قرمز WipFrag
    if muckpile_roi_norm and len(muckpile_roi_norm) >= 3:
        roi_pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in muckpile_roi_norm]
        inv_mask = Image.new("L", (w, h), 122)
        ImageDraw.Draw(inv_mask).polygon(roi_pts, fill=0)
        dark_layer = Image.new("RGBA", (w, h), (15, 23, 35, 255))
        dark_layer.putalpha(inv_mask)
        overlay = Image.alpha_composite(overlay, dark_layer)
        draw = ImageDraw.Draw(overlay, "RGBA")
        # رسم حاشیه قرمز روی بخش‌های داخلی مرز ROI (نه لبه‌های بیرونی کادر عکس)
        for idx in range(len(roi_pts)):
            p1, p2 = roi_pts[idx], roi_pts[(idx + 1) % len(roi_pts)]
            on_same_border = (
                (p1[0] <= 2 and p2[0] <= 2)
                or (p1[0] >= w - 3 and p2[0] >= w - 3)
                or (p1[1] <= 2 and p2[1] <= 2)
                or (p1[1] >= h - 3 and p2[1] >= h - 3)
            )
            if not on_same_border:
                draw.line([p1, p2], fill=(220, 38, 38, 250), width=max(3, stroke_w + 2))

    for poly in exclusion_zones_norm or []:
        if not isinstance(poly, list) or len(poly) < 3:
            continue
        pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in poly]
        draw.polygon(pts, fill=(15, 23, 35, 118))
        for idx in range(len(pts)):
            draw.line([pts[idx], pts[(idx + 1) % len(pts)]], fill=(220, 38, 38, 250), width=max(2, stroke_w + 1))

    # ۱) شبکه فیروزه‌ای WipFrag روی مرز تمام قطعات سنگ (با مرکز شفاف برای دید کامل بافت سنگ)
    cyan_fill = (0, 229, 255, 16)
    cyan_stroke = (0, 229, 255, 240)
    for frag in fragments:
        poly = frag.get("polygon_norm") or []
        if len(poly) < 3:
            continue
        pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in poly]
        draw.polygon(pts, fill=cyan_fill)
        for idx in range(len(pts)):
            draw.line([pts[idx], pts[(idx + 1) % len(pts)]], fill=cyan_stroke, width=stroke_w)

    # ۲) حلقه‌ها/کادرهای سبز روشن با مرکز شفاف دور تمام اشیاء مرجع کالیبراسیون (یک یا چند شیء)
    ref_list = calibration_result.get("reference_objects") or []
    if not ref_list and isinstance(calibration_result.get("bbox_norm"), list) and len(calibration_result["bbox_norm"]) == 4:
        ref_list = [{"bbox_norm": calibration_result["bbox_norm"], "shape": calibration_result.get("reference_shape", "circle")}]

    ref_stroke_w = max(3, int(round(min(w, h) / 260)))
    for ref_item in ref_list:
        rb = ref_item.get("bbox_norm")
        if not isinstance(rb, list) or len(rb) != 4:
            continue
        rx1, ry1, rx2, ry2 = (
            int(round(rb[0] * w)),
            int(round(rb[1] * h)),
            int(round(rb[2] * w)),
            int(round(rb[3] * h)),
        )
        shape = ref_item.get("shape") or calibration_result.get("reference_shape", "circle")
        if shape == "circle":
            draw.ellipse([rx1, ry1, rx2, ry2], fill=(34, 230, 65, 22), outline=(34, 230, 65, 255), width=ref_stroke_w)
        elif shape == "line":
            draw.line([(rx1, ry1), (rx2, ry2)], fill=(34, 230, 65, 255), width=ref_stroke_w + 1)
        else:
            draw.rectangle([rx1, ry1, rx2, ry2], fill=(34, 230, 65, 22), outline=(34, 230, 65, 255), width=ref_stroke_w)

    # ۳) برچسب #ID روی PNG صرفاً زمانی که تعداد قطعات کم باشد تا شبکه پرتراکم WipFrag شلوغ نشود
    if n_frags <= 35:
        for frag in fragments:
            centroid = frag.get("centroid_norm")
            fid = frag.get("fragment_index")
            if not centroid or len(centroid) < 2 or fid is None:
                continue
            cx = int(round(centroid[0] * w))
            cy = int(round(centroid[1] * h))
            label = f"#{fid}"
            tb = draw.textbbox((0, 0), label, font=badge_font)
            tw, th = tb[2] - tb[0], tb[3] - tb[1]
            pad_x, pad_y = 4, 2
            bx1 = max(2, min(w - tw - 2 * pad_x - 2, cx - (tw // 2) - pad_x))
            by1 = max(2, min(h - th - 2 * pad_y - 2, cy - (th // 2) - pad_y))
            draw.rounded_rectangle(
                [bx1, by1, bx1 + tw + 2 * pad_x, by1 + th + 2 * pad_y],
                radius=4,
                fill=(15, 24, 33, 210),
                outline=(0, 229, 255, 245),
                width=1,
            )
            draw.text((bx1 + pad_x, by1 + pad_y - 1), label, fill=(255, 255, 255, 255), font=badge_font)

    # ۴) نوار اطلاعاتی فشرده و مقیاس در پایین-چپ تصویر (Read-Only Watermark & Scale Bar)
    mm_per_px = calibration_result.get("mm_per_pixel")
    d50 = summary_stats.get("d50_mm")
    d80 = summary_stats.get("d80_mm")
    n_frags = len(fragments)
    info_parts = [f"Fragments: {n_frags}"]
    if d50 is not None:
        info_parts.append(f"D50: {d50:.0f}mm")
    if d80 is not None:
        info_parts.append(f"D80: {d80:.0f}mm")
    if mm_per_px:
        info_parts.append(f"Scale: {mm_per_px:.2f} mm/px")
    info_text = "  |  ".join(info_parts)

    tb = draw.textbbox((0, 0), info_text, font=legend_font)
    tw, th = tb[2] - tb[0], tb[3] - tb[1]
    margin = 14
    box_h = th + 16
    draw.rounded_rectangle(
        [margin, h - margin - box_h, margin + tw + 22, h - margin],
        radius=8,
        fill=(15, 24, 33, 220),
        outline=(239, 167, 63, 240),
        width=2,
    )
    draw.text((margin + 11, h - margin - box_h + 7), info_text, fill=(255, 255, 255, 255), font=legend_font)

    # خط مقیاس گرافیکی (مثلاً 500 mm یا 200 mm بر اساس مقیاس)
    if mm_per_px and mm_per_px > 0:
        scale_candidates_mm = [100, 200, 500, 1000, 2000]
        target_px = max(70, min(260, w * 0.16))
        chosen_mm = min(scale_candidates_mm, key=lambda mm: abs((mm / mm_per_px) - target_px))
        bar_px = int(round(chosen_mm / mm_per_px))
        if 35 <= bar_px <= w * 0.4:
            sx2 = w - margin
            sx1 = sx2 - bar_px
            sy = h - margin - 10
            bar_label = f"{chosen_mm / 10:.0f} cm" if chosen_mm < 1000 else f"{chosen_mm / 1000:g} m"
            ltb = draw.textbbox((0, 0), bar_label, font=legend_font)
            ltw, lth = ltb[2] - ltb[0], ltb[3] - ltb[1]
            draw.rounded_rectangle(
                [sx1 - 10, sy - lth - 18, sx2 + 10, h - margin + 2],
                radius=6,
                fill=(15, 24, 33, 215),
                outline=(239, 167, 63, 230),
                width=1,
            )
            draw.line([(sx1, sy), (sx2, sy)], fill=(239, 167, 63, 255), width=4)
            draw.line([(sx1, sy - 6), (sx1, sy + 4)], fill=(239, 167, 63, 255), width=3)
            draw.line([(sx2, sy - 6), (sx2, sy + 4)], fill=(239, 167, 63, 255), width=3)
            draw.text((sx1 + (bar_px - ltw) // 2, sy - lth - 12), bar_label, fill=(255, 255, 255, 255), font=legend_font)

    composed = Image.alpha_composite(base, overlay).convert("RGB")
    buf = io.BytesIO()
    composed.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def snap_polygons_to_image_edges(
    image_path: str | Path,
    raw_fragments: list[dict[str, Any]],
    *,
    max_shift_norm: float = 0.018,
) -> list[dict[str, Any]]:
    """چسباندن (Edge-Snapping) رئوس چندضلعی‌های دریافت‌شده از مدل AI به لبه‌ها و درزهای واقعی سنگ در عکس.

    روی نقشه گرادیان واقعی Sobel تصویر، هر رأس چندضلعی در امتداد بردار شعاعی (داخل/خارج نسبت به مرکز قطعه)
    در پنجره محدود ±۱.۸٪ ابعاد تصویر به قوی‌ترین لبه/سایه واقعی سنگ قفل می‌شود تا مرزها دقیق‌تر به سنگ‌های
    واقعی بچسبند و هیچ قطعه‌ای دفرمه یا حذف نشود.
    """
    if not raw_fragments:
        return []
    try:
        with Image.open(image_path) as raw:
            img = ImageOps.exif_transpose(raw).convert("L")
            orig_w, orig_h = img.size
            scale = min(1.0, 512.0 / max(orig_w, orig_h))
            gw = max(64, int(round(orig_w * scale)))
            gh = max(64, int(round(orig_h * scale)))
            small = img.resize((gw, gh), Image.Resampling.BILINEAR)
            pix = list(small.getdata())
    except Exception:
        return raw_fragments

    # محاسبه نقشه گرادیان Sobel + شدت تاریکی درز بین سنگ‌ها
    edge_map = [0.0] * (gw * gh)
    for y in range(1, gh - 1):
        r0 = (y - 1) * gw
        r1 = y * gw
        r2 = (y + 1) * gw
        for x in range(1, gw - 1):
            gx = (
                -pix[r0 + x - 1] + pix[r0 + x + 1]
                - 2 * pix[r1 + x - 1] + 2 * pix[r1 + x + 1]
                - pix[r2 + x - 1] + pix[r2 + x + 1]
            )
            gy = (
                -pix[r0 + x - 1] - 2 * pix[r0 + x] - pix[r0 + x + 1]
                + pix[r2 + x - 1] + 2 * pix[r2 + x] + pix[r2 + x + 1]
            )
            mag = math.hypot(gx, gy)
            # درزهای بین سنگ‌ها معمولاً علاوه بر گرادیان بالا، تیره‌تر نیز هستند
            darkness_bonus = max(0.0, (120.0 - pix[r1 + x]) * 0.65)
            edge_map[r1 + x] = mag + darkness_bonus

    refined: list[dict[str, Any]] = []
    for frag in raw_fragments:
        poly = frag.get("polygon_norm") or []
        if len(poly) < 3:
            refined.append(frag)
            continue

        cx = sum(p[0] for p in poly) / len(poly)
        cy = sum(p[1] for p in poly) / len(poly)
        new_poly: list[list[float]] = []

        for vx, vy in poly:
            dx = vx - cx
            dy = vy - cy
            dist = math.hypot(dx, dy)
            if dist < 1e-4:
                new_poly.append([vx, vy])
                continue
            ux, uy = dx / dist, dy / dist
            # حداکثر جابه‌جایی مجاز: کمتر از max_shift_norm و کمتر از 28٪ شعاع قطعه (جلوگیری از مچاله‌شدن)
            step_lim = min(max_shift_norm, dist * 0.28)
            best_score = -1.0
            best_x, best_y = vx, vy
            for k in range(-5, 6):
                t = (k / 5.0) * step_lim
                nx = max(0.002, min(0.998, vx + ux * t))
                ny = max(0.002, min(0.998, vy + uy * t))
                px = max(1, min(gw - 2, int(round(nx * (gw - 1)))))
                py = max(1, min(gh - 2, int(round(ny * (gh - 1)))))
                # جریمه ملایم برای فاصله گرفتن از پیش‌بینی اولیه AI
                proximity_weight = 1.0 - 0.08 * abs(k)
                score = edge_map[py * gw + px] * proximity_weight
                if score > best_score:
                    best_score = score
                    best_x, best_y = nx, ny
            new_poly.append([round(best_x, 5), round(best_y, 5)])

        updated = dict(frag)
        updated["polygon_norm"] = new_poly
        refined.append(updated)

    return refined


def build_readonly_overlay_svg(
    *,
    img_width: int,
    img_height: int,
    fragments: list[dict[str, Any]],
    calibration_result: dict[str, Any],
    summary_stats: dict[str, Any],
    exclusion_zones_norm: list[list[list[float]]] | None = None,
    muckpile_roi_norm: list[list[float]] | None = None,
) -> str:
    """تولید فایل برداری SVG به سبک WipFrag (شبکه فیروزه‌ای، حاشیه حذف قرمز و حلقه‌های سبز مرجع)."""
    from html import escape

    w = max(100, int(img_width or 1000))
    h = max(100, int(img_height or 750))
    n_frags = len(fragments)
    stroke_w = round(max(1.1, min(w, h) / (680.0 if n_frags > 45 else 450.0)), 2)
    ref_stroke_w = round(max(2.6, min(w, h) / 280.0), 2)

    parts: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" preserveAspectRatio="xMidYMid meet">',
        "  <title>AI Rock Fragmentation WipFrag-Style Vector Overlay (Read-Only)</title>",
    ]

    # لایه نواحی حذف‌شده غیرسنگ (بیرون از ROI توده سنگ + نواحی حذف صریح — قرمز و تیره)
    parts.append('  <g id="layer-exclusions">')
    if muckpile_roi_norm and len(muckpile_roi_norm) >= 3:
        roi_d = " ".join(
            f"{'M' if idx == 0 else 'L'} {p[0] * w:.1f},{p[1] * h:.1f}"
            for idx, p in enumerate(muckpile_roi_norm)
        ) + " Z"
        outer_d = f"M 0,0 L {w},0 L {w},{h} L 0,{h} Z {roi_d}"
        parts.append(
            f'    <path d="{outer_d}" fill="rgba(15,23,35,0.48)" fill-rule="evenodd" stroke="#dc2626" '
            f'stroke-width="{max(2.4, stroke_w * 2.0):.1f}" stroke-linejoin="round" />'
        )
    for poly in exclusion_zones_norm or []:
        if not isinstance(poly, list) or len(poly) < 3:
            continue
        pts_str = " ".join(f"{p[0] * w:.1f},{p[1] * h:.1f}" for p in poly)
        parts.append(
            f'    <polygon points="{pts_str}" fill="rgba(15,23,35,0.46)" stroke="#dc2626" '
            f'stroke-width="{max(2.2, stroke_w * 1.8):.1f}" stroke-linejoin="round" />'
        )
    parts.append("  </g>")

    # لایه شبکه فیروزه‌ای قطعات سنگ (WipFrag Cyan Net)
    parts.append('  <g id="layer-fragments">')
    for f in fragments:
        poly = f.get("polygon_norm") or []
        if len(poly) < 3:
            continue
        pts_str = " ".join(f"{p[0] * w:.1f},{p[1] * h:.1f}" for p in poly)
        cls = f.get("size_class", "medium")
        fid = f.get("fragment_index", "")
        deq = f.get("equivalent_diameter_mm", 0)
        conf = round(float(f.get("confidence", 0)) * 100)
        parts.append(
            f'    <polygon data-fragment-id="{fid}" data-size-class="{escape(str(cls))}" '
            f'points="{pts_str}" fill="rgba(0,229,255,0.06)" stroke="#00e5ff" stroke-width="{stroke_w}" '
            f'stroke-linejoin="round"><title>#{fid} | d_eq: {deq:.1f} mm | conf: {conf}%</title></polygon>'
        )
    parts.append("  </g>")

    # لایه حلقه‌ها/کادرهای سبز روشن اشیاء مرجع کالیبراسیون
    parts.append('  <g id="layer-reference">')
    ref_list = calibration_result.get("reference_objects") or []
    if not ref_list and isinstance(calibration_result.get("bbox_norm"), list) and len(calibration_result["bbox_norm"]) == 4:
        ref_list = [{"bbox_norm": calibration_result["bbox_norm"], "shape": calibration_result.get("reference_shape", "circle")}]

    for ref_item in ref_list:
        rb = ref_item.get("bbox_norm")
        if not isinstance(rb, list) or len(rb) != 4:
            continue
        rx1, ry1, rx2, ry2 = rb[0] * w, rb[1] * h, rb[2] * w, rb[3] * h
        rw, rh = max(4.0, rx2 - rx1), max(4.0, ry2 - ry1)
        shape = ref_item.get("shape") or calibration_result.get("reference_shape", "circle")
        if shape == "circle":
            parts.append(
                f'    <ellipse cx="{rx1 + rw / 2:.1f}" cy="{ry1 + rh / 2:.1f}" rx="{rw / 2:.1f}" ry="{rh / 2:.1f}" '
                f'fill="rgba(34,230,65,0.08)" stroke="#22e641" stroke-width="{ref_stroke_w}" />'
            )
        elif shape == "line":
            parts.append(
                f'    <line x1="{rx1:.1f}" y1="{ry1:.1f}" x2="{rx2:.1f}" y2="{ry2:.1f}" '
                f'stroke="#22e641" stroke-width="{ref_stroke_w + 1:.1f}" stroke-linecap="round" />'
            )
        else:
            parts.append(
                f'    <rect x="{rx1:.1f}" y="{ry1:.1f}" width="{rw:.1f}" height="{rh:.1f}" '
                f'fill="rgba(34,230,65,0.08)" stroke="#22e641" stroke-width="{ref_stroke_w}" />'
            )
    parts.append("  </g>")

    parts.append("</svg>")
    return "\n".join(parts)
