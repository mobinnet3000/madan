"""مولد گزارش‌های مهندسی قابل دانلود:
1) گزارش مهندسی PDF حرفه‌ای (با فونت فارسی Vazirmatn، تصاویر اصلی و پردازش‌شده،
   نمودارهای برداری واقعی، آمار خردایش، ارزیابی سنگ‌شکن، کیفیت و محدودیت‌های علمی)
2) فایل اکسل تحلیلی (.xlsx) شامل ۶ شیت ساختاریافته (خلاصه تحلیل، قطعات، توزیع ابعاد،
   شاخص‌های آماری، داده‌های نمودار، کالیبراسیون و کیفیت)
"""

from __future__ import annotations

import io
import os
from pathlib import Path
from typing import Any

import arabic_reshaper
from bidi.algorithm import get_display
from django.conf import settings
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from PIL import Image as PILImage, ImageOps
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, Line as GLine, String as GString
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image as RLImage, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from machines.jalali import to_jalali
from .models import FragmentationAnalysis


FONTS_DIR = Path(settings.BASE_DIR) / "machines" / "fonts"
_FONTS_REGISTERED = False


def _ensure_pdf_fonts() -> None:
    global _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return
    mapping = {
        "Vazir": FONTS_DIR / "Vazirmatn-FD-Regular.ttf",
        "VazirMedium": FONTS_DIR / "Vazirmatn-FD-Medium.ttf",
        "VazirBold": FONTS_DIR / "Vazirmatn-FD-Bold.ttf",
    }
    for name, path in mapping.items():
        if path.is_file() and name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, str(path)))
    _FONTS_REGISTERED = True


def _fa(text: Any) -> str:
    if text is None or text == "":
        return "—"
    try:
        return get_display(arabic_reshaper.reshape(str(text)))
    except Exception:
        return str(text)


def _fmt(val: float | int | None, digits: int = 1, suffix: str = "") -> str:
    if val is None:
        return "—"
    s = f"{float(val):,.{digits}f}"
    return f"{s} {suffix}".strip()


def _rl_image_from_path(path: str, max_w_mm: float, max_h_mm: float) -> RLImage | None:
    if not path or not os.path.isfile(path):
        return None
    try:
        with PILImage.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            w, h = im.size
            buf = io.BytesIO()
            im.thumbnail((1200, 1200), PILImage.Resampling.LANCZOS)
            im.save(buf, format="JPEG", quality=86)
            buf.seek(0)
        ratio = min((max_w_mm * mm) / max(1, w), (max_h_mm * mm) / max(1, h))
        return RLImage(buf, width=w * ratio, height=h * ratio)
    except Exception:
        return None


def _build_histogram_drawing(histogram: list[dict[str, Any]]) -> Drawing | None:
    if not histogram:
        return None
    vals = [float(b.get("weighted_pct") or 0.0) for b in histogram]
    if not any(v > 0 for v in vals):
        return None
    d = Drawing(175 * mm, 64 * mm)
    chart = VerticalBarChart()
    chart.x = 14 * mm
    chart.y = 14 * mm
    chart.width = 152 * mm
    chart.height = 42 * mm
    chart.data = [vals]
    chart.categoryAxis.categoryNames = [str(b.get("label", "")) for b in histogram]
    chart.categoryAxis.labels.fontSize = 6.5
    chart.categoryAxis.labels.angle = 25
    chart.categoryAxis.labels.dy = -6
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(10.0, min(100.0, max(vals) * 1.2))
    chart.valueAxis.labels.fontSize = 7
    chart.bars[0].fillColor = colors.HexColor("#efa73f")
    chart.bars[0].strokeColor = colors.HexColor("#b45309")
    d.add(chart)
    d.add(GString(87 * mm, 59 * mm, "Particle Size Distribution Histogram (%)", textAnchor="middle", fontSize=8.5, fillColor=colors.HexColor("#0f1821")))
    return d


def _build_cumulative_drawing(
    cumulative: list[dict[str, Any]],
    markers: dict[str, Any],
) -> Drawing | None:
    if not cumulative or len(cumulative) < 2:
        return None
    pts = [(float(p["size_mm"]), float(p["passing_pct"])) for p in cumulative if p.get("size_mm") is not None]
    if len(pts) < 2:
        return None
    max_x = max(x for x, _ in pts) or 100.0
    d = Drawing(175 * mm, 66 * mm)
    lp = LinePlot()
    lp.x = 14 * mm
    lp.y = 14 * mm
    lp.width = 152 * mm
    lp.height = 44 * mm
    lp.data = [pts]
    lp.xValueAxis.valueMin = 0
    lp.xValueAxis.valueMax = max_x * 1.05
    lp.xValueAxis.labels.fontSize = 7
    lp.yValueAxis.valueMin = 0
    lp.yValueAxis.valueMax = 100
    lp.yValueAxis.labels.fontSize = 7
    lp.lines[0].strokeColor = colors.HexColor("#c92127")
    lp.lines[0].strokeWidth = 2.0
    d.add(lp)

    # خطوط راهنمای D20 / D50 / D80 روی نمودار تجمعی
    for key, pct, col in (
        ("d20_mm", 20, "#0ea5e9"),
        ("d50_mm", 50, "#10b981"),
        ("d80_mm", 80, "#f59e0b"),
    ):
        val = markers.get(key)
        if val is not None and max_x > 0:
            x_pos = lp.x + (float(val) / (max_x * 1.05)) * lp.width
            y_pos = lp.y + (pct / 100.0) * lp.height
            d.add(GLine(lp.x, y_pos, x_pos, y_pos, strokeColor=colors.HexColor(col), strokeDashArray=[2, 2], strokeWidth=0.9))
            d.add(GLine(x_pos, lp.y, x_pos, y_pos, strokeColor=colors.HexColor(col), strokeDashArray=[2, 2], strokeWidth=0.9))
            d.add(GString(x_pos + 2, y_pos + 2, f"{key[:3].upper()}={float(val):.0f}mm", fontSize=6.5, fillColor=colors.HexColor(col)))

    d.add(GString(87 * mm, 61 * mm, "Cumulative Passing Curve (2D Estimate, mm vs %)", textAnchor="middle", fontSize=8.5, fillColor=colors.HexColor("#0f1821")))
    return d


def build_engineering_pdf_report(analysis: FragmentationAnalysis) -> bytes:
    """تولید گزارش مهندسی جامع PDF مطابق هویت بصری معدنکو."""
    _ensure_pdf_fonts()
    font_reg = "Vazir" if "Vazir" in pdfmetrics.getRegisteredFontNames() else "Helvetica"
    font_bold = "VazirBold" if "VazirBold" in pdfmetrics.getRegisteredFontNames() else "Helvetica-Bold"

    c_dark = colors.HexColor("#0f1821")
    c_amber = colors.HexColor("#efa73f")
    c_crimson = colors.HexColor("#c92127")
    c_warm = colors.HexColor("#fdf6ec")
    c_border = colors.HexColor("#e4ddd2")
    c_muted = colors.HexColor("#475569")

    st_title = ParagraphStyle("BTitle", fontName=font_bold, fontSize=15, leading=21, alignment=1, textColor=c_dark)
    st_sub = ParagraphStyle("BSub", fontName=font_reg, fontSize=9, leading=14, alignment=1, textColor=c_muted)
    st_h2 = ParagraphStyle("BH2", fontName=font_bold, fontSize=11, leading=16, alignment=2, textColor=c_crimson, spaceBefore=8, spaceAfter=4)
    st_body = ParagraphStyle("BBody", fontName=font_reg, fontSize=8.5, leading=14, alignment=2, textColor=c_dark)
    st_cell = ParagraphStyle("BCell", fontName=font_reg, fontSize=8, leading=12, alignment=1, textColor=c_dark)
    st_cell_r = ParagraphStyle("BCellR", fontName=font_reg, fontSize=8, leading=12, alignment=2, textColor=c_dark)
    st_th = ParagraphStyle("BTh", fontName=font_bold, fontSize=8.2, leading=12, alignment=1, textColor=colors.white)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        rightMargin=14 * mm,
        leftMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"Fragmentation Report #{analysis.id}",
    )

    story: list[Any] = []
    factory_name = analysis.tab.factory.name if analysis.tab and analysis.tab.factory else ""
    date_jalali = to_jalali(analysis.analysis_date) if analysis.analysis_date else "—"

    # سربرگ گزارش
    header_tbl = Table(
        [
            [Paragraph(_fa("گزارش مهندسی آنالیز هوشمند خردایش سنگ (بهینه‌سازی انفجار)"), st_title)],
            [Paragraph(_fa(f"{factory_name}  |  {analysis.title}  |  تاریخ تحلیل: {date_jalali}"), st_sub)],
        ],
        colWidths=[182 * mm],
    )
    header_tbl.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), c_warm),
            ("BOX", (0, 0), (-1, -1), 1.2, c_amber),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ])
    )
    story.append(header_tbl)
    story.append(Spacer(1, 5 * mm))

    # ۱) اطلاعات پروژه و تحلیل
    story.append(Paragraph(_fa("۱. اطلاعات پروژه، انفجار و مدل هوش مصنوعی"), st_h2))
    meta_rows = [
        [
            Paragraph(_fa(analysis.mine_project or factory_name), st_cell),
            Paragraph(_fa("معدن / پروژه"), st_th),
            Paragraph(_fa(analysis.mining_area_bench or "—"), st_cell),
            Paragraph(_fa("پله / محدوده"), st_th),
        ],
        [
            Paragraph(_fa(analysis.blast_code or "—"), st_cell),
            Paragraph(_fa("کد آتشباری"), st_th),
            Paragraph(_fa(date_jalali), st_cell),
            Paragraph(_fa("تاریخ تحلیل"), st_th),
        ],
        [
            Paragraph(_fa(analysis.selected_model_id), st_cell),
            Paragraph(_fa("مدل انتخابی AI"), st_th),
            Paragraph(_fa(analysis.model_version.version_code if analysis.model_version else analysis.selected_model_id), st_cell),
            Paragraph(_fa("نسخه مدل"), st_th),
        ],
        [
            Paragraph(_fa(f"{analysis.image_width}×{analysis.image_height} px"), st_cell),
            Paragraph(_fa("ابعاد تصویر"), st_th),
            Paragraph(_fa(analysis.get_quality_status_display()), st_cell),
            Paragraph(_fa("وضعیت کیفیت تحلیل"), st_th),
        ],
    ]
    meta_tbl = Table(meta_rows, colWidths=[58 * mm, 33 * mm, 58 * mm, 33 * mm])
    meta_tbl.setStyle(
        TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, c_border),
            ("BACKGROUND", (1, 0), (1, -1), c_dark),
            ("BACKGROUND", (3, 0), (3, -1), c_dark),
            ("BACKGROUND", (0, 0), (0, -1), colors.white),
            ("BACKGROUND", (2, 0), (2, -1), colors.white),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ])
    )
    story.append(meta_tbl)
    story.append(Spacer(1, 4 * mm))

    # ۲) تصویر اصلی و تصویر پردازش‌شده (Read-Only)
    story.append(Paragraph(_fa("۲. تصویر اصلی توده سنگ و تصویر سگمنت‌شده (خروجی فقط‌خواندنی سیستم)"), st_h2))
    orig_img = _rl_image_from_path(analysis.original_image.path if analysis.original_image else "", 86, 66)
    proc_img = _rl_image_from_path(analysis.processed_image.path if analysis.processed_image else "", 86, 66)
    img_row = [
        proc_img if proc_img else Paragraph(_fa("تصویر پردازش‌شده موجود نیست"), st_cell),
        orig_img if orig_img else Paragraph(_fa("تصویر اصلی موجود نیست"), st_cell),
    ]
    img_tbl = Table(
        [
            [Paragraph(_fa("تصویر پردازش‌شده AI (مرز قطعات و #ID)"), st_th), Paragraph(_fa("تصویر اصلی توده سنگ انفجار"), st_th)],
            img_row,
        ],
        colWidths=[91 * mm, 91 * mm],
    )
    img_tbl.setStyle(
        TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, c_border),
            ("BACKGROUND", (0, 0), (-1, 0), c_dark),
            ("ALIGN", (0, 1), (-1, 1), "CENTER"),
            ("VALIGN", (0, 1), (-1, 1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ])
    )
    story.append(img_tbl)
    story.append(Spacer(1, 4 * mm))

    # ۳) شاخص‌های کلیدی خردایش (برآوردهای تصویری دوبعدی)
    story.append(Paragraph(_fa("۳. شاخص‌های برآوردی خردایش (Image-Derived 2D Estimates)"), st_h2))
    kpi_tbl = Table(
        [
            [
                Paragraph(_fa("تعداد قطعات"), st_th),
                Paragraph(_fa("Dmax (mm)"), st_th),
                Paragraph(_fa("D90 (mm)"), st_th),
                Paragraph(_fa("D80 (mm)"), st_th),
                Paragraph(_fa("D50 (mm)"), st_th),
                Paragraph(_fa("D20 (mm)"), st_th),
            ],
            [
                Paragraph(_fmt(analysis.fragment_count, 0), st_cell),
                Paragraph(_fmt(analysis.dmax_mm, 1), st_cell),
                Paragraph(_fmt(analysis.d90_mm, 1), st_cell),
                Paragraph(_fmt(analysis.d80_mm, 1), st_cell),
                Paragraph(_fmt(analysis.d50_mm, 1), st_cell),
                Paragraph(_fmt(analysis.d20_mm, 1), st_cell),
            ],
            [
                Paragraph(_fa("درشت‌دانه %"), st_th),
                Paragraph(_fa("متوسط %"), st_th),
                Paragraph(_fa("ریزدانه %"), st_th),
                Paragraph(_fa("انحراف معیار"), st_th),
                Paragraph(_fa("میانه (mm)"), st_th),
                Paragraph(_fa("میانگین (mm)"), st_th),
            ],
            [
                Paragraph(_fmt(analysis.coarse_pct, 1, "%"), st_cell),
                Paragraph(_fmt(analysis.medium_pct, 1, "%"), st_cell),
                Paragraph(_fmt(analysis.fine_pct, 1, "%"), st_cell),
                Paragraph(_fmt(analysis.std_dev_mm, 1), st_cell),
                Paragraph(_fmt(analysis.median_size_mm, 1), st_cell),
                Paragraph(_fmt(analysis.mean_size_mm, 1), st_cell),
            ],
        ],
        colWidths=[30.3 * mm] * 6,
    )
    kpi_tbl.setStyle(
        TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, c_border),
            ("BACKGROUND", (0, 0), (-1, 0), c_dark),
            ("BACKGROUND", (0, 2), (-1, 2), c_dark),
            ("BACKGROUND", (0, 1), (-1, 1), c_warm),
            ("BACKGROUND", (0, 3), (-1, 3), colors.white),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ])
    )
    story.append(kpi_tbl)
    story.append(Spacer(1, 4 * mm))

    # ۴) جزئیات شیء مرجع و کالیبراسیون
    cal = analysis.calibration_result or {}
    story.append(Paragraph(_fa("۴. جزئیات شیء مرجع، کالیبراسیون و کیفیت تحلیل"), st_h2))
    cal_rows = [
        [
            Paragraph(_fa(cal.get("mm_per_pixel") and f"{cal['mm_per_pixel']:.4f} mm/px" or "—"), st_cell),
            Paragraph(_fa("مقیاس محاسبه‌شده"), st_th),
            Paragraph(_fa(f"{analysis.reference_name} ({analysis.reference_real_width_mm:g} mm)"), st_cell),
            Paragraph(_fa("شیء مرجع"), st_th),
        ],
        [
            Paragraph(_fa(f"{cal.get('calibration_score', 0):.1f} / 100"), st_cell),
            Paragraph(_fa("امتیاز کالیبراسیون"), st_th),
            Paragraph(_fa(f"{analysis.quality_score or 0:.1f} / 100"), st_cell),
            Paragraph(_fa("امتیاز کلی کیفیت تحلیل"), st_th),
        ],
        [
            Paragraph(_fa(cal.get("perspective_distortion_risk", "—")), st_cell),
            Paragraph(_fa("ریسک اعوجاج پرسپکتیو"), st_th),
            Paragraph(_fa(cal.get("depth_difference_risk", "—")), st_cell),
            Paragraph(_fa("ریسک اختلاف عمق"), st_th),
        ],
    ]
    cal_tbl = Table(cal_rows, colWidths=[58 * mm, 33 * mm, 58 * mm, 33 * mm])
    cal_tbl.setStyle(
        TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.5, c_border),
            ("BACKGROUND", (1, 0), (1, -1), c_dark),
            ("BACKGROUND", (3, 0), (3, -1), c_dark),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ])
    )
    story.append(cal_tbl)

    q_warnings = (analysis.quality_metrics or {}).get("warnings") or []
    if q_warnings:
        story.append(Spacer(1, 2 * mm))
        for w in q_warnings[:6]:
            story.append(Paragraph(_fa(f"• هشدار کیفیت/کالیبراسیون: {w}"), st_body))

    # ۵) نمودارهای توزیع ابعاد و منحنی گذرنده تجمعی
    dist = analysis.size_distribution or {}
    hist_drawing = _build_histogram_drawing(dist.get("histogram") or [])
    cum_drawing = _build_cumulative_drawing(
        dist.get("cumulative_passing") or [],
        dist.get("cumulative_markers") or {},
    )
    if hist_drawing or cum_drawing:
        story.append(PageBreak())
        story.append(Paragraph(_fa("۵. نمودارهای توزیع ابعاد و منحنی گذرنده تجمعی"), st_h2))
        if hist_drawing:
            story.append(KeepTogether([hist_drawing, Spacer(1, 3 * mm)]))
        if cum_drawing:
            story.append(KeepTogether([cum_drawing, Spacer(1, 4 * mm)]))

    # ۶) ارزیابی خوراک سنگ‌شکن فکی
    cr = analysis.crusher_assessment or {}
    story.append(Paragraph(_fa("۶. ارزیابی برآوردی تناسب خوراک سنگ‌شکن فکی"), st_h2))
    if cr and cr.get("status") != "unavailable":
        cr_rows = [
            [
                Paragraph(_fa(cr.get("status_label", "—")), st_cell),
                Paragraph(_fa("وضعیت ارزیابی"), st_th),
                Paragraph(_fa(cr.get("profile_name", "—")), st_cell),
                Paragraph(_fa("پروفیل سنگ‌شکن"), st_th),
            ],
            [
                Paragraph(_fmt(cr.get("estimated_exceeding_pct"), 1, "%"), st_cell),
                Paragraph(_fa("درصد بیش‌ازحد مجاز"), st_th),
                Paragraph(_fmt(cr.get("max_acceptance_size_mm"), 0, "mm"), st_cell),
                Paragraph(_fa("حداکثر ابعاد پذیرش"), st_th),
            ],
            [
                Paragraph(_fmt(cr.get("estimated_d80_mm"), 1, "mm"), st_cell),
                Paragraph(_fa("D80 برآوردی"), st_th),
                Paragraph(_fa(f"{cr.get('optimal_min_mm', '—')} تا {cr.get('optimal_max_mm', '—')} mm"), st_cell),
                Paragraph(_fa("بازه مطلوب پیکربندی‌شده"), st_th),
            ],
        ]
        cr_tbl = Table(cr_rows, colWidths=[58 * mm, 33 * mm, 58 * mm, 33 * mm])
        cr_tbl.setStyle(
            TableStyle([
                ("GRID", (0, 0), (-1, -1), 0.5, c_border),
                ("BACKGROUND", (1, 0), (1, -1), c_dark),
                ("BACKGROUND", (3, 0), (3, -1), c_dark),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ])
        )
        story.append(cr_tbl)
        story.append(Spacer(1, 2 * mm))
        for rec in cr.get("recommendations") or []:
            story.append(Paragraph(_fa(f"• {rec}"), st_body))
        if cr.get("disclaimer"):
            story.append(Paragraph(_fa(f"تذکر مهندسی: {cr['disclaimer']}"), st_body))
    else:
        story.append(Paragraph(_fa("ارزیابی خوراک سنگ‌شکن برای این تحلیل موجود نیست."), st_body))

    # ۷) روش‌شناسی محاسبه و محدودیت‌های علمی
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph(_fa("۷. روش‌شناسی محاسبه و محدودیت‌های علمی آنالیز تصویری دوبعدی"), st_h2))
    meth = (analysis.statistics_detail or {}).get("methodology_documentation") or {}
    story.append(
        Paragraph(
            _fa(
                f"مبنای وزن‌دهی منحنی تجمعی: {meth.get('weighting_basis', analysis.get_methodology_display())} | "
                f"فرمول قطر معادل: d_eq = 2 * sqrt(A / pi)"
            ),
            st_body,
        )
    )
    for lim in meth.get("scientific_limitations") or []:
        story.append(Paragraph(_fa(f"• {lim}"), st_body))

    # جدول نمونه قطعات (حداکثر ۶۰ قطعه درشت‌تر برای حفظ خوانایی PDF)
    frags = list(analysis.fragments.order_by("-equivalent_diameter_mm")[:60])
    if frags:
        story.append(Spacer(1, 4 * mm))
        story.append(Paragraph(_fa(f"۸. فهرست قطعات شناسایی‌شده (نمایش {len(frags)} قطعه درشت‌تر از مجموع {analysis.fragment_count} قطعه)"), st_h2))
        f_rows = [[
            Paragraph(_fa("اطمینان"), st_th),
            Paragraph(_fa("کلاس ابعادی"), st_th),
            Paragraph(_fa("مساحت (cm²)"), st_th),
            Paragraph(_fa("محور کوچک (mm)"), st_th),
            Paragraph(_fa("محور بزرگ (mm)"), st_th),
            Paragraph(_fa("قطر معادل (mm)"), st_th),
            Paragraph(_fa("شناسه"), st_th),
        ]]
        for f in frags:
            f_rows.append([
                Paragraph(f"{f.confidence * 100:.0f}%", st_cell),
                Paragraph(_fa(f.get_size_class_display()), st_cell),
                Paragraph(_fmt(f.area_cm2, 1), st_cell),
                Paragraph(_fmt(f.minor_axis_mm, 1), st_cell),
                Paragraph(_fmt(f.major_axis_mm, 1), st_cell),
                Paragraph(_fmt(f.equivalent_diameter_mm, 1), st_cell),
                Paragraph(f"#{f.fragment_index}", st_cell),
            ])
        f_tbl = Table(f_rows, colWidths=[20 * mm, 32 * mm, 26 * mm, 28 * mm, 28 * mm, 28 * mm, 20 * mm], repeatRows=1)
        f_tbl.setStyle(
            TableStyle([
                ("GRID", (0, 0), (-1, -1), 0.4, c_border),
                ("BACKGROUND", (0, 0), (-1, 0), c_dark),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, c_warm]),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ])
        )
        story.append(f_tbl)

    doc.build(story)
    return buf.getvalue()


def _style_excel_sheet(ws, *, header_row: int = 1) -> None:
    ws.views.sheetView[0].rightToLeft = True
    header_fill = PatternFill(start_color="0F1821", end_color="0F1821", fill_type="solid")
    header_font = Font(name="Tahoma", size=10, bold=True, color="FFFFFF")
    body_font = Font(name="Tahoma", size=9.5, color="0F1821")
    thin = Side(style="thin", color="D4D4D8")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    for row in ws.iter_rows():
        for cell in row:
            cell.border = border
            cell.alignment = Alignment(horizontal="right", vertical="center", wrap_text=True)
            if cell.row == header_row:
                cell.fill = header_fill
                cell.font = header_font
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            else:
                cell.font = body_font

    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        max_len = max((len(str(c.value or "")) for c in col), default=10)
        ws.column_dimensions[col_letter].width = min(48, max(14, max_len + 4))


def build_engineering_excel_report(analysis: FragmentationAnalysis) -> bytes:
    """ساخت فایل اکسل ساختاریافته شامل ۶ شیت مهندسی مجزا."""
    wb = Workbook()
    date_jalali = to_jalali(analysis.analysis_date) if analysis.analysis_date else ""
    factory_name = analysis.tab.factory.name if analysis.tab and analysis.tab.factory else ""

    # ── شیت ۱: خلاصه تحلیل ──
    ws1 = wb.active
    ws1.title = "خلاصه تحلیل"
    ws1.append(["شاخص / فیلد", "مقدار", "واحد / توضیح"])
    summary_rows = [
        ("عنوان تحلیل", analysis.title, ""),
        ("معدن / کارخانه", analysis.mine_project or factory_name, ""),
        ("پله / محدوده استخراجی", analysis.mining_area_bench or "—", ""),
        ("کد آتشباری", analysis.blast_code or "—", ""),
        ("تاریخ تحلیل (شمسی)", date_jalali, str(analysis.analysis_date)),
        ("مدل هوش مصنوعی", analysis.selected_model_id, analysis.model_version.version_code if analysis.model_version else ""),
        ("وضعیت پردازش", analysis.get_processing_status_display(), ""),
        ("وضعیت کیفیت تحلیل", analysis.get_quality_status_display(), f"امتیاز {analysis.quality_score or 0:.1f} از 100"),
        ("تعداد کل قطعات شناسایی‌شده", analysis.fragment_count, "قطعه (تصویری 2D)"),
        ("D20 (برآورد تصویری)", analysis.d20_mm, "mm"),
        ("D50 (برآورد تصویری)", analysis.d50_mm, "mm"),
        ("D80 (برآورد تصویری)", analysis.d80_mm, "mm"),
        ("D90 (برآورد تصویری)", analysis.d90_mm, "mm"),
        ("Dmax (برآورد تصویری)", analysis.dmax_mm, "mm"),
        ("ریزدانه (Fine)", analysis.fine_pct, "%"),
        ("متوسط (Medium)", analysis.medium_pct, "%"),
        ("درشت‌دانه (Coarse)", analysis.coarse_pct, "%"),
        ("ارزیابی خوراک سنگ‌شکن", (analysis.crusher_assessment or {}).get("status_label", "—"), (analysis.crusher_assessment or {}).get("profile_name", "")),
        ("درصد بیش‌ازحد مجاز سنگ‌شکن", (analysis.crusher_assessment or {}).get("estimated_exceeding_pct"), "% (برآورد تصویری)"),
        ("محدودیت علمی", "برآورد سطحی دوبعدی (2D Image Estimate)", "جایگزین آنالیز سرندی جرمی (3D Mass Sieve) نیست"),
    ]
    for r in summary_rows:
        ws1.append(list(r))
    _style_excel_sheet(ws1)

    # ── شیت ۲: اندازه‌گیری تک‌تک قطعات ──
    ws2 = wb.create_sheet("قطعات شناسایی‌شده")
    ws2.append([
        "شناسه قطعه (#ID)",
        "قطر معادل برآوردی (mm)",
        "محور بزرگ (mm)",
        "محور کوچک (mm)",
        "مساحت سطحی (cm²)",
        "کلاس ابعادی",
        "اطمینان تشخیص (0-1)",
        "مساحت پیکسلی",
        "محیط پیکسلی",
        "انسداد جزئی",
        "تماس با لبه",
        "توضیح مدل",
    ])
    for f in analysis.fragments.order_by("fragment_index"):
        ws2.append([
            f.fragment_index,
            f.equivalent_diameter_mm,
            f.major_axis_mm,
            f.minor_axis_mm,
            f.area_cm2,
            f.get_size_class_display(),
            f.confidence,
            f.pixel_area,
            f.pixel_perimeter,
            "بله" if f.is_partially_occluded else "خیر",
            "بله" if f.touches_border else "خیر",
            f.label_note,
        ])
    _style_excel_sheet(ws2)

    # ── شیت ۳: توزیع ابعاد ──
    ws3 = wb.create_sheet("توزیع ابعاد")
    ws3.append(["بازه ابعادی", "حد پایین (mm)", "حد بالا (mm)", "تعداد قطعات", "درصد تعدادی (%)", "درصد وزنی سطحی (%)"])
    for b in (analysis.size_distribution or {}).get("histogram") or []:
        ws3.append([b.get("label"), b.get("min_mm"), b.get("max_mm") or "∞", b.get("count"), b.get("frequency_pct"), b.get("weighted_pct")])
    ws3.append([])
    ws3.append(["کلاس ابعادی", "تعداد", "درصد (%)", "", "", ""])
    for c in (analysis.size_distribution or {}).get("size_class_distribution") or []:
        ws3.append([c.get("label"), c.get("count"), c.get("pct"), "", "", ""])
    _style_excel_sheet(ws3)

    # ── شیت ۴: شاخص‌های آماری و روش‌شناسی ──
    ws4 = wb.create_sheet("شاخص‌های آماری")
    ws4.append(["شاخص", "مقدار", "واحد", "تعریف ریاضی / توضیح"])
    sd = analysis.statistics_detail or {}
    meth = sd.get("methodology_documentation") or {}
    pdefs = meth.get("percentile_definitions") or {}
    stat_rows = [
        ("تعداد کل قطعات", analysis.fragment_count, "عدد", "کل قطعات سنگ تفکیک‌شده روی سطح توده"),
        ("کمینه ابعاد", analysis.min_size_mm, "mm", "کوچک‌ترین قطر معادل شناسایی‌شده"),
        ("بیشینه ابعاد (Dmax)", analysis.dmax_mm, "mm", pdefs.get("Dmax", "")),
        ("میانگین (Mean)", analysis.mean_size_mm, "mm", "میانگین حسابی قطر معادل قطعات"),
        ("میانه (Median)", analysis.median_size_mm, "mm", "میانه تعدادی قطر معادل قطعات"),
        ("انحراف معیار (Std Dev)", analysis.std_dev_mm, "mm", "پراکندگی ابعادی قطعات شناسایی‌شده"),
        ("D20", analysis.d20_mm, "mm", pdefs.get("D20", "")),
        ("D50", analysis.d50_mm, "mm", pdefs.get("D50", "")),
        ("D80", analysis.d80_mm, "mm", pdefs.get("D80", "")),
        ("D90", analysis.d90_mm, "mm", pdefs.get("D90", "")),
        ("ضریب یکنواختی (Cu ≈ D60/D10)", sd.get("uniformity_coefficient_cu"), "نسبت", "نسبت D60 به D10"),
        ("نسبت گستردگی (D80/D20)", sd.get("spread_ratio_d80_d20"), "نسبت", "معیار یکنواختی خردایش"),
        ("مجموع مساحت قابل‌مشاهده", sd.get("total_visible_fragment_area_cm2"), "cm²", "جمع مساحت سطحی قطعات تفکیک‌شده"),
        ("پوشش سگمنت‌شده تصویر", sd.get("segmented_image_coverage_pct"), "%", "نسبت مساحت قطعات به کل کادر تصویر"),
        ("فرمول قطر معادل", meth.get("equivalent_diameter_formula", ""), "", meth.get("weighting_basis", "")),
    ]
    for r in stat_rows:
        ws4.append(list(r))
    _style_excel_sheet(ws4)

    # ── شیت ۵: داده‌های نمودار (منبع منحنی تجمعی و فراوانی) ──
    ws5 = wb.create_sheet("داده‌های نمودار")
    ws5.append(["قطر معادل (mm)", "درصد گذرنده تجمعی وزنی (%)", "درصد گذرنده تجمعی تعدادی (%)"])
    for pt in (analysis.size_distribution or {}).get("cumulative_passing") or []:
        ws5.append([pt.get("size_mm"), pt.get("passing_pct"), pt.get("count_passing_pct")])
    _style_excel_sheet(ws5)

    # ── شیت ۶: کالیبراسیون و کیفیت تحلیل ──
    ws6 = wb.create_sheet("کالیبراسیون و کیفیت")
    ws6.append(["پارامتر", "مقدار", "جزئیات"])
    cal = analysis.calibration_result or {}
    qm = analysis.quality_metrics or {}
    im = qm.get("image_metrics") or {}
    cal_q_rows = [
        ("نام شیء مرجع", analysis.reference_name, analysis.get_reference_mode_display()),
        ("بُعد واقعی شیء مرجع (mm)", analysis.reference_real_width_mm, f"واحد ورودی: {analysis.reference_unit}"),
        ("روش تشخیص شیء مرجع", cal.get("detection_method", "—"), f"اطمینان: {cal.get('detection_confidence', 0)}"),
        ("مقیاس محاسبه‌شده (mm/px)", cal.get("mm_per_pixel"), f"پهنای پیکسلی مرجع: {cal.get('pixel_span', 0)} px"),
        ("امتیاز کیفیت کالیبراسیون", cal.get("calibration_score"), "از 100"),
        ("ریسک اعوجاج پرسپکتیو", cal.get("perspective_distortion_risk", "—"), f"اعوجاج نسبت ابعاد: {cal.get('aspect_distortion_pct', 0)}%"),
        ("ریسک اختلاف عمق", cal.get("depth_difference_risk", "—"), ""),
        ("ابعاد تصویر (پیکسل)", f"{analysis.image_width}×{analysis.image_height}", f"{im.get('megapixels', 0)} مگاپیکسل"),
        ("شاخص تیزی لاپلاسین", im.get("laplacian_variance"), f"امتیاز شارپنس: {im.get('sharpness_score', 0)}"),
        ("میانگین روشنایی / کنتراست RMS", f"{im.get('mean_brightness', 0)} / {im.get('rms_contrast', 0)}", ""),
        ("امتیاز نهایی کیفیت تحلیل", analysis.quality_score, analysis.get_quality_status_display()),
    ]
    for r in cal_q_rows:
        ws6.append(list(r))
    for comp in qm.get("components") or []:
        ws6.append([f"زیرمعیار: {comp.get('label')}", comp.get("score"), f"وزن {comp.get('weight_pct')}%"])
    for idx, w in enumerate(qm.get("warnings") or [], start=1):
        ws6.append([f"هشدار {idx}", w, ""])
    _style_excel_sheet(ws6)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
