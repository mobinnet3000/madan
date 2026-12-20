"""تست‌های جامع واحد و یکپارچه ماژول بهینه‌سازی انفجار و آنالیز خردایش سنگ."""

from __future__ import annotations

import io
import zipfile
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from openpyxl import load_workbook
from PIL import Image, ImageDraw
from rest_framework.test import APIClient

from accounts.models import UserProfile
from machines.models import Factory, FactoryTab, ParentTab
from machines.tab_modules import get_tab_module, is_valid_tab_type

from .ai_engine import AIModelUnavailableError, BaseFragmentationModelProvider
from .calculation_engine import (
    assess_crusher_feed,
    calculate_fragmentation,
    calibrate_scale,
    evaluate_analysis_quality,
    evaluate_training_sample_eligibility,
)
from .image_quality import evaluate_image_quality
from .models import (
    CrusherAcceptanceProfile,
    DetectedFragment,
    FragmentationAnalysis,
    FragmentationModelVersion,
    ReferenceObjectCatalog,
    TrainingSampleRecord,
)
from .tasks import execute_fragmentation_analysis

User = get_user_model()


def _make_rock_pile_image_bytes(width: int = 1200, height: int = 900) -> bytes:
    """ایجاد یک تصویر واقعی با وضوح >1MP، کنتراست و اشکال چندضلعی برای تست موتور پردازش تصویر و PDF."""
    img = Image.new("RGB", (width, height), (95, 92, 88))
    draw = ImageDraw.Draw(img)
    sx, sy = width / 800.0, height / 600.0
    # بافت پس‌زمینه برای شبیه‌سازی واقعی سطح ریزدانه و تیزی لبه (Laplacian)
    for gx in range(0, width, 16):
        for gy in range(0, height, 16):
            tone = 70 + ((gx * 7 + gy * 13) % 65)
            draw.rectangle([gx, gy, gx + 10, gy + 10], fill=(tone, tone - 2, tone - 5))
    # شیء مرجع نارنجی (شبیه توپ بسکتبال)
    draw.ellipse([int(80 * sx), int(120 * sy), int(180 * sx), int(220 * sy)], fill=(230, 115, 35), outline=(40, 20, 10), width=4)
    # چند قطعه سنگ با لبه‌های تیز و سایه برای تست لاپلاسین و رندر
    polys = [
        [(210, 100), (310, 95), (340, 175), (290, 230), (200, 195)],
        [(360, 110), (490, 105), (530, 205), (460, 265), (350, 220)],
        [(560, 120), (650, 115), (675, 195), (610, 235), (550, 190)],
        [(160, 270), (280, 260), (310, 360), (240, 420), (145, 365)],
        [(330, 280), (500, 270), (545, 410), (430, 470), (320, 395)],
        [(560, 275), (720, 265), (755, 425), (640, 480), (550, 390)],
        [(100, 440), (185, 435), (205, 515), (145, 550), (90, 500)],
        [(230, 450), (320, 445), (340, 535), (265, 560), (220, 510)],
    ]
    shades = [(155, 150, 142), (120, 118, 114), (175, 168, 158), (110, 108, 104)]
    for i, poly in enumerate(polys):
        scaled = [(int(x * sx), int(y * sy)) for x, y in poly]
        draw.polygon(scaled, fill=shades[i % len(shades)], outline=(30, 28, 25))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return buf.getvalue()


class _DeterministicTestProvider(BaseFragmentationModelProvider):
    """ارائه‌دهنده تستی صرفاً برای Unit Test (برای بررسی دقیق موتور محاسبات و خط لوله بدون تماس شبکه‌ای)."""

    provider_key = "avalai_vision"

    def __init__(self, *, fail_unavailable: bool = False, detect_reference: bool = True):
        self.fail_unavailable = fail_unavailable
        self.detect_reference = detect_reference

    def is_configured(self) -> bool:
        return not self.fail_unavailable

    def segment_rock_pile(self, *, image_path, model_id, reference_info, manual_reference_bbox=None):
        if self.fail_unavailable:
            raise AIModelUnavailableError("مدل تستی عمداً غیرفعال شده است.")
        return {
            "provider": "avalai_vision",
            "model_id": model_id,
            "resolved_model": model_id,
            "image_width": 800,
            "image_height": 600,
            "scene_assessment": {
                "is_blasted_rock_pile": True,
                "visible_rock_pile_coverage_pct": 68.0,
                "overlap_occlusion_severity": "low",
                "perspective_distortion_risk": "low",
                "lighting_and_contrast_notes": "Balanced daylight test scene",
                "scene_warnings": [],
            },
            "reference_object": {
                "detected": self.detect_reference,
                "bbox_norm": [0.10, 0.20, 0.225, 0.36667] if self.detect_reference else None,
                "confidence": 0.93 if self.detect_reference else 0.0,
                "visibility": "clear" if self.detect_reference else "not_found",
                "perspective_distortion_risk": "low",
                "depth_difference_risk": "low",
                "notes": "Reference ball clearly visible in foreground",
            },
            "fragments": [
                {
                    "raw_id": 1,
                    "polygon_norm": [[0.26, 0.16], [0.39, 0.16], [0.42, 0.29], [0.36, 0.38], [0.25, 0.32]],
                    "confidence": 0.91,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "medium rock",
                },
                {
                    "raw_id": 2,
                    "polygon_norm": [[0.45, 0.18], [0.61, 0.18], [0.66, 0.34], [0.57, 0.44], [0.44, 0.36]],
                    "confidence": 0.89,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "coarse rock",
                },
                {
                    "raw_id": 3,
                    "polygon_norm": [[0.70, 0.20], [0.81, 0.19], [0.84, 0.32], [0.76, 0.39], [0.69, 0.31]],
                    "confidence": 0.86,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "medium rock",
                },
                {
                    "raw_id": 4,
                    "polygon_norm": [[0.20, 0.45], [0.35, 0.43], [0.39, 0.60], [0.30, 0.70], [0.18, 0.61]],
                    "confidence": 0.88,
                    "is_partially_occluded": True,
                    "touches_border": False,
                    "label_note": "coarse rock",
                },
                {
                    "raw_id": 5,
                    "polygon_norm": [[0.41, 0.47], [0.63, 0.45], [0.68, 0.68], [0.54, 0.78], [0.40, 0.66]],
                    "confidence": 0.92,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "oversize boulder",
                },
                {
                    "raw_id": 6,
                    "polygon_norm": [[0.70, 0.46], [0.90, 0.44], [0.94, 0.71], [0.80, 0.80], [0.69, 0.65]],
                    "confidence": 0.90,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "oversize boulder",
                },
                {
                    "raw_id": 7,
                    "polygon_norm": [[0.125, 0.73], [0.23, 0.725], [0.256, 0.858], [0.18, 0.916], [0.11, 0.83]],
                    "confidence": 0.84,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "medium fragment",
                },
                {
                    "raw_id": 8,
                    "polygon_norm": [[0.287, 0.75], [0.34, 0.75], [0.35, 0.82], [0.31, 0.84], [0.28, 0.80]],
                    "confidence": 0.81,
                    "is_partially_occluded": False,
                    "touches_border": False,
                    "label_note": "fine fragment",
                },
            ],
            "call_metadata": {"client": "test_provider", "usage": {"total_tokens": 350}},
        }


class BlastOptimizationTests(TestCase):
    def setUp(self):
        self.factory_a = Factory.objects.create(name="معدن سنگ آهن الف", address="یزد")
        self.factory_b = Factory.objects.create(name="معدن مس ب", address="کرمان")
        self.parent_a, _ = ParentTab.objects.get_or_create(
            factory=self.factory_a,
            key="extraction",
            defaults={"name": "استخراج"},
        )
        self.tab_a = FactoryTab.objects.create(
            factory=self.factory_a,
            parent=self.parent_a,
            key="blastopt",
            name="بهینه سازی انفجار",
            tab_type="blast_optimization",
        )
        get_tab_module("blast_optimization").on_tab_created(self.tab_a)

        self.admin_user = User.objects.create_superuser("blast_admin", "a@test.ir", "Pass@1234")
        UserProfile.objects.update_or_create(user=self.admin_user, defaults={"role": "admin", "factory": None})

        self.user_b = User.objects.create_user("user_factory_b", "b@test.ir", "Pass@1234")
        UserProfile.objects.update_or_create(user=self.user_b, defaults={"role": "manager", "factory": self.factory_b})

        self.client_admin = APIClient()
        self.client_admin.force_authenticate(user=self.admin_user)

        self.client_b = APIClient()
        self.client_b.force_authenticate(user=self.user_b)

    def test_tab_module_registration_and_seed_defaults(self):
        self.assertTrue(is_valid_tab_type("blast_optimization"))
        self.assertGreaterEqual(ReferenceObjectCatalog.objects.filter(tab=self.tab_a).count(), 6)
        self.assertTrue(CrusherAcceptanceProfile.objects.filter(tab=self.tab_a, is_default=True).exists())
        self.assertGreaterEqual(FragmentationModelVersion.objects.count(), 5)

    def test_bootstrap_and_model_catalog_endpoints(self):
        resp = self.client_admin.get(f"/api/blast-optimization/bootstrap/?tab={self.tab_a.id}")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["tab"]["id"], self.tab_a.id)
        self.assertTrue(data["ai_config"]["avalai_configured"])
        self.assertGreaterEqual(len(data["ai_config"]["models_catalog"]), 6)
        self.assertGreaterEqual(len(data["reference_objects"]), 6)

    def test_full_analysis_pipeline_exports_and_tenant_isolation(self):
        ref_obj = ReferenceObjectCatalog.objects.filter(tab=self.tab_a, code="basketball_std").first()
        img_bytes = _make_rock_pile_image_bytes()
        upload = SimpleUploadedFile("muckpile.jpg", img_bytes, content_type="image/jpeg")

        with patch("blast_optimization.tasks.get_provider", return_value=_DeterministicTestProvider()):
            resp = self.client_admin.post(
                f"/api/blast-optimization/analyses/?tab={self.tab_a.id}",
                data={
                    "title": "آتشباری پله شمالی ۱۴-B",
                    "mining_area_bench": "پله ۱۴ شمالی",
                    "blast_code": "BL-1404-09",
                    "original_image": upload,
                    "reference_mode": "standard",
                    "reference_catalog": ref_obj.id,
                    "reference_dimension_value": 24.2,
                    "reference_unit": "cm",
                    "selected_model_id": "gpt-4o",
                    "methodology": "area_weighted_2d",
                    "run_sync": "true",
                },
                format="multipart",
            )
        self.assertEqual(resp.status_code, 201, resp.content)
        payload = resp.json()
        analysis_id = payload["id"]
        self.assertEqual(payload["processing_status"], "completed")
        self.assertEqual(payload["selected_model_id"], "gpt-4o")
        self.assertEqual(payload["fragment_count"], 8)
        self.assertIsNotNone(payload["d20_mm"])
        self.assertIsNotNone(payload["d50_mm"])
        self.assertIsNotNone(payload["d80_mm"])
        self.assertIsNotNone(payload["d90_mm"])
        self.assertIsNotNone(payload["dmax_mm"])
        self.assertLessEqual(payload["d20_mm"], payload["d50_mm"])
        self.assertLessEqual(payload["d50_mm"], payload["d80_mm"])
        self.assertLessEqual(payload["d80_mm"], payload["d90_mm"])
        self.assertLessEqual(payload["d90_mm"], payload["dmax_mm"])
        self.assertTrue(payload["has_processed_image"])
        self.assertIn("high_confidence", payload["quality_status"])
        self.assertTrue(payload["crusher_assessment"]["is_photographic_estimate"])

        # بررسی اینکه نمونه آموزشی هرگز خودکار Ground Truth تاییدشده نشده است
        sample = TrainingSampleRecord.objects.get(analysis_id=analysis_id)
        self.assertEqual(sample.ground_truth_status, "unverified_prediction")

        # تست دانلود تصویر پردازش‌شده (Read-Only PNG)
        img_resp = self.client_admin.get(f"/api/blast-optimization/analyses/{analysis_id}/processed-image/?download=1")
        self.assertEqual(img_resp.status_code, 200)
        self.assertEqual(img_resp["Content-Type"], "image/png")
        img_resp.close()

        # تست دانلود گزارش مهندسی PDF
        pdf_resp = self.client_admin.get(f"/api/blast-optimization/analyses/{analysis_id}/export-pdf/")
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertEqual(pdf_resp["Content-Type"], "application/pdf")
        self.assertTrue(pdf_resp.content.startswith(b"%PDF"))

        # تست دانلود اکسل ۶ شیتی ساختاریافته
        xl_resp = self.client_admin.get(f"/api/blast-optimization/analyses/{analysis_id}/export-excel/")
        self.assertEqual(xl_resp.status_code, 200)
        wb = load_workbook(io.BytesIO(xl_resp.content))
        self.assertEqual(len(wb.sheetnames), 6)
        self.assertIn("خلاصه تحلیل", wb.sheetnames)
        self.assertIn("قطعات شناسایی‌شده", wb.sheetnames)
        self.assertEqual(wb["قطعات شناسایی‌شده"].max_row, 9)  # 1 header + 8 fragments

        # تست ایزولاسیون امنیتی بین کارخانه‌ها (کاربر کارخانه B نباید دسترسی داشته باشد)
        for url in (
            f"/api/blast-optimization/analyses/{analysis_id}/",
            f"/api/blast-optimization/analyses/{analysis_id}/original-image/",
            f"/api/blast-optimization/analyses/{analysis_id}/processed-image/",
            f"/api/blast-optimization/analyses/{analysis_id}/export-pdf/",
            f"/api/blast-optimization/analyses/{analysis_id}/export-excel/",
        ):
            denied = self.client_b.get(url)
            self.assertEqual(denied.status_code, 403, f"Expected 403 for {url}, got {denied.status_code}")

    def test_unavailable_model_never_fakes_results(self):
        img_bytes = _make_rock_pile_image_bytes()
        upload = SimpleUploadedFile("muckpile2.jpg", img_bytes, content_type="image/jpeg")

        with patch("blast_optimization.tasks.get_provider", return_value=_DeterministicTestProvider(fail_unavailable=True)):
            resp = self.client_admin.post(
                f"/api/blast-optimization/analyses/?tab={self.tab_a.id}",
                data={
                    "title": "تست عدم دسترسی مدل",
                    "original_image": upload,
                    "reference_mode": "manual",
                    "reference_name": "خط‌کش ۱ متری",
                    "reference_shape": "line",
                    "reference_dimension_value": 100,
                    "reference_unit": "cm",
                    "selected_model_id": "gpt-4o-mini",
                    "run_sync": "true",
                },
                format="multipart",
            )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertEqual(data["processing_status"], "analysis_unavailable")
        self.assertEqual(data["quality_status"], "analysis_unavailable")
        self.assertEqual(data["fragment_count"], 0)
        self.assertIsNone(data["d80_mm"])
        self.assertFalse(data["has_processed_image"])
        self.assertEqual(DetectedFragment.objects.filter(analysis_id=data["id"]).count(), 0)

    def test_manual_reference_fallback_calibration_when_auto_detection_misses(self):
        img_bytes = _make_rock_pile_image_bytes()
        upload = SimpleUploadedFile("muckpile3.jpg", img_bytes, content_type="image/jpeg")

        with patch(
            "blast_optimization.tasks.get_provider",
            return_value=_DeterministicTestProvider(detect_reference=False),
        ):
            resp = self.client_admin.post(
                f"/api/blast-optimization/analyses/?tab={self.tab_a.id}",
                data={
                    "title": "تست Fallback کالیبراسیون دستی",
                    "original_image": upload,
                    "reference_mode": "manual",
                    "reference_name": "گوی مقیاس",
                    "reference_shape": "circle",
                    "reference_dimension_value": 30,
                    "reference_unit": "cm",
                    "manual_reference_bbox": "[0.10, 0.20, 0.225, 0.367]",
                    "selected_model_id": "gemini-2.5-flash",
                    "run_sync": "true",
                },
                format="multipart",
            )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertEqual(data["processing_status"], "completed")
        self.assertEqual(data["calibration_result"]["detection_method"], "manual_fallback")
        self.assertEqual(data["fragment_count"], 8)

    def test_rejects_invalid_non_image_upload(self):
        bad_file = SimpleUploadedFile("evil.txt", b"not an image at all", content_type="text/plain")
        resp = self.client_admin.post(
            f"/api/blast-optimization/analyses/?tab={self.tab_a.id}",
            data={
                "title": "فایل نامعتبر",
                "original_image": bad_file,
                "reference_mode": "manual",
                "reference_name": "توپ",
                "reference_dimension_value": 24,
                "reference_unit": "cm",
            },
            format="multipart",
        )
        self.assertEqual(resp.status_code, 400)

    def test_model_deploy_rollback_and_opt_out_policy(self):
        mv = FragmentationModelVersion.objects.filter(model_identifier="gpt-4o").first()
        self.assertIsNotNone(mv)
        dep = self.client_admin.post(f"/api/blast-optimization/model-versions/{mv.id}/deploy/?tab={self.tab_a.id}")
        self.assertEqual(dep.status_code, 200)
        self.assertEqual(dep.json()["status"], "active")

        prev = FragmentationModelVersion.objects.filter(model_identifier="gpt-4o-mini").first()
        rb = self.client_admin.post(f"/api/blast-optimization/model-versions/{prev.id}/rollback/?tab={self.tab_a.id}")
        self.assertEqual(rb.status_code, 200)
        self.assertEqual(rb.json()["status"], "active")

        pol = self.client_admin.patch(
            f"/api/blast-optimization/learning-policy/?tab={self.tab_a.id}",
            data={"participate_in_shared_training": False, "opt_out_reason": "محدودیت محرمانگی قرارداد"},
            format="json",
        )
        self.assertEqual(pol.status_code, 200)
        self.assertFalse(pol.json()["participate_in_shared_training"])
