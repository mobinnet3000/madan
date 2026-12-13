"""تست‌های جامع بک‌اند ماژول مدیریت حفاری اکتشافی (مدل‌ها، فرمول‌ها، اعتبارسنجی، تحلیل‌ها و RBAC)."""

from __future__ import annotations

import io
from decimal import Decimal
from PIL import Image
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import ActivityLog, UserProfile
from machines.models import Contractor, Factory, FactoryTab, ParentTab
from machines.tab_modules import get_tab_module, is_valid_tab_type
from .models import (
    DailyDrillingReport,
    DrillHole,
    DrillingDowntimeCategory,
    DrillingEquipment,
    ExplorationProject,
)


def _auth_client(user: User) -> APIClient:
    token, _ = Token.objects.get_or_create(user=user)
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
    return c


class ExplorationDrillingModuleTestCase(TestCase):
    def setUp(self):
        self.factory = Factory.objects.create(name="معدن تست اکتشاف", address="تهران")
        self.other_factory = Factory.objects.create(name="معدن دیگر", address="یزد")
        self.parent, _ = ParentTab.objects.get_or_create(
            factory=self.factory,
            key="exploration",
            defaults={"name": "اکتشاف", "is_active": True},
        )
        self.tab = FactoryTab.objects.create(
            factory=self.factory,
            parent=self.parent,
            key="expdrilling",
            name="حفاری اکتشافی",
            tab_type="exploration_drilling",
            is_active=True,
        )
        get_tab_module("exploration_drilling").on_tab_created(self.tab)

        self.contractor = Contractor.objects.create(
            factory=self.factory, name="پیمانکار حفاری کاوش", is_active=True
        )

        # کاربران با نقش‌های مختلف روی سیستم RBAC موجود
        self.manager = User.objects.create_user(username="mgr_ed", password="p")
        UserProfile.objects.create(user=self.manager, factory=self.factory, role="manager")

        self.operator = User.objects.create_user(username="op_ed", password="p")
        UserProfile.objects.create(user=self.operator, factory=self.factory, role="operator")

        self.viewer = User.objects.create_user(username="vw_ed", password="p")
        UserProfile.objects.create(user=self.viewer, factory=self.factory, role="viewer")

        self.outsider = User.objects.create_user(username="out_ed", password="p")
        UserProfile.objects.create(user=self.outsider, factory=self.other_factory, role="manager")

        self.mgr_client = _auth_client(self.manager)
        self.op_client = _auth_client(self.operator)
        self.vw_client = _auth_client(self.viewer)
        self.out_client = _auth_client(self.outsider)

        self.project = ExplorationProject.objects.create(
            tab=self.tab,
            code="EXP-01",
            name="پروژه فاز ۱",
            planned_total_meters=Decimal("500.00"),
            planned_budget=Decimal("1000000000"),
            currency="تومان",
            created_by=self.manager,
        )
        self.equipment = DrillingEquipment.objects.create(
            tab=self.tab,
            code="RIG-01",
            name="دکل الماسه شماره ۱",
            rig_type="diamond_core",
            contractor=self.contractor,
            created_by=self.manager,
        )
        self.hole = DrillHole.objects.create(
            tab=self.tab,
            project=self.project,
            hole_code="BH-01",
            planned_depth=Decimal("200.00"),
            coord_x=Decimal("512345.120"),
            coord_y=Decimal("3245678.450"),
            coord_z=Decimal("1420.500"),
            contractor=self.contractor,
            equipment=self.equipment,
            status="in_progress",
            created_by=self.manager,
        )

    def test_module_registered_and_default_categories_seeded(self):
        self.assertTrue(is_valid_tab_type("exploration_drilling"))
        self.assertEqual(DrillingDowntimeCategory.objects.filter(tab=self.tab).count(), 10)
        res = self.mgr_client.get(f"/api/exploration-drilling/bootstrap/?tab={self.tab.id}")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["downtime_categories"]), 10)
        self.assertTrue(res.data["capabilities"]["can_approve_reports"])

    def test_daily_report_calculations_validation_and_approval_immutability(self):
        mech_cat = DrillingDowntimeCategory.objects.get(tab=self.tab, code="mechanical_failures")

        # ۱) ثبت گزارش معتبر توسط اپراتور
        payload = {
            "tab": self.tab.id,
            "date": "2026-10-01",
            "shift_name": "شیفت روز",
            "equipment": self.equipment.id,
            "drill_hole": self.hole.id,
            "operator_name": "رضا محمدی",
            "start_depth": "0.00",
            "end_depth": "25.00",
            "scheduled_hours": "12.00",
            "actual_operating_hours": "10.00",
            "effective_drilling_hours": "8.00",
            "setup_hours": "1.50",
            "downtime_hours": "2.00",
            "recovered_core_length": "22.50",
            "downtime_entries": [
                {"category": mech_cat.id, "duration_hours": "2.00", "description": "خرابی پمپ گل"}
            ],
        }
        r = self.op_client.post("/api/exploration-drilling/daily-reports/", payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["computed"]["drilled_meters"], 25.0)
        self.assertAlmostEqual(r.data["computed"]["drilling_rate"], 3.125, places=3)
        self.assertAlmostEqual(r.data["computed"]["time_utilization_pct"], 66.67, places=2)
        self.assertAlmostEqual(r.data["computed"]["core_recovery_pct"], 90.0, places=2)
        report_id = r.data["id"]

        # همگام‌سازی خودکار عمق واقعی گمانه
        self.hole.refresh_from_db()
        self.assertEqual(self.hole.actual_depth, Decimal("25.00"))

        # ۲) جلوگیری از گزارش تکراری
        dup = self.op_client.post("/api/exploration-drilling/daily-reports/", payload, format="json")
        self.assertEqual(dup.status_code, 400)

        # ۳) جلوگیری از بازه عمقی نامعتبر و هم‌پوشان
        bad_depth = {**payload, "date": "2026-10-02", "start_depth": "30.00", "end_depth": "20.00"}
        self.assertEqual(
            self.op_client.post("/api/exploration-drilling/daily-reports/", bad_depth, format="json").status_code,
            400,
        )
        overlap = {**payload, "date": "2026-10-02", "start_depth": "20.00", "end_depth": "35.00"}
        self.assertEqual(
            self.op_client.post("/api/exploration-drilling/daily-reports/", overlap, format="json").status_code,
            400,
        )

        # ۴) جلوگیری از ساعات ناسازگار (actual + downtime > scheduled)
        bad_hours = {**payload, "date": "2026-10-02", "start_depth": "25.00", "end_depth": "35.00", "downtime_hours": "5.00"}
        self.assertEqual(
            self.op_client.post("/api/exploration-drilling/daily-reports/", bad_hours, format="json").status_code,
            400,
        )

        # ۵) اپراتور نمی‌تواند گزارش را تأیید کند
        self.assertEqual(
            self.op_client.post(f"/api/exploration-drilling/daily-reports/{report_id}/approve/").status_code,
            403,
        )

        # ۶) مدیر گزارش را تأیید می‌کند -> پس از تأیید، ویرایش و حذف مستقیم مسدود است
        app_res = self.mgr_client.post(f"/api/exploration-drilling/daily-reports/{report_id}/approve/")
        self.assertEqual(app_res.status_code, 200)
        self.assertEqual(app_res.data["status"], "approved")

        edit_locked = self.mgr_client.patch(
            f"/api/exploration-drilling/daily-reports/{report_id}/",
            {"operator_name": "تغییر غیرمجاز"},
            format="json",
        )
        self.assertEqual(edit_locked.status_code, 400)
        del_locked = self.mgr_client.delete(f"/api/exploration-drilling/daily-reports/{report_id}/")
        self.assertEqual(del_locked.status_code, 403)

        # ۷) بازگشایی با ثبت دلیل ممیزی
        reopen = self.mgr_client.post(
            f"/api/exploration-drilling/daily-reports/{report_id}/reopen/",
            {"reason": "اصلاح عمق پایان بر اساس گزارش زمین‌شناس"},
            format="json",
        )
        self.assertEqual(reopen.status_code, 200)
        self.assertEqual(reopen.data["status"], "submitted")
        self.assertTrue(ActivityLog.objects.filter(model_name="گزارش روزانه حفاری").exists())

    def test_core_recovery_rqd_and_honest_image_upload(self):
        # ۱) ثبت CR و بررسی فرمول
        cr_res = self.mgr_client.post(
            "/api/exploration-drilling/core-records/",
            {
                "tab": self.tab.id,
                "drill_hole": self.hole.id,
                "depth_from": "0.00",
                "depth_to": "3.00",
                "recovered_core_length": "2.70",
                "lithology": "مگنتیت",
            },
            format="json",
        )
        self.assertEqual(cr_res.status_code, 201, cr_res.data)
        self.assertAlmostEqual(cr_res.data["effective_cr_pct"], 90.0, places=2)

        # ۲) ثبت RQD با لیست قطعات (قطعه 8cm باید حذف شود: 15+25+20 = 60cm = 0.6m / 2.0m = 30%)
        rqd_res = self.mgr_client.post(
            "/api/exploration-drilling/rqd-measurements/",
            {
                "tab": self.tab.id,
                "drill_hole": self.hole.id,
                "depth_from": "0.00",
                "depth_to": "2.00",
                "total_run_length": "2.00",
                "intact_pieces_cm": [15, 8, 25, 20, 6.5],
                "natural_fracture_count": 4,
                "drilling_induced_fracture_count": 2,
            },
            format="json",
        )
        self.assertEqual(rqd_res.status_code, 201, rqd_res.data)
        self.assertEqual(rqd_res.data["qualifying_pieces_count"], 3)
        self.assertAlmostEqual(rqd_res.data["effective_rqd_pct"], 30.0, places=2)

        # بازبینی و اصلاح RQD توسط مهندس/مدیر
        rev = self.mgr_client.post(
            f"/api/exploration-drilling/rqd-measurements/{rqd_res.data['id']}/review/",
            {"override_rqd_pct": "35.5", "review_notes": "تفکیک شکستگی القایی بازنگری شد"},
            format="json",
        )
        self.assertEqual(rev.status_code, 200)
        self.assertAlmostEqual(rev.data["effective_rqd_pct"], 35.5, places=2)
        self.assertEqual(rev.data["review_status"], "corrected")

        # ۳) بارگذاری تصویر واقعی مغزه (تست Pillow + وضعیت صادقانه CV)
        buf = io.BytesIO()
        Image.new("RGB", (320, 240), color=(120, 100, 80)).save(buf, format="PNG")
        buf.seek(0)
        upload = SimpleUploadedFile("core_box_1.png", buf.read(), content_type="image/png")
        img_res = self.mgr_client.post(
            "/api/exploration-drilling/core-images/",
            {
                "tab": self.tab.id,
                "drill_hole": self.hole.id,
                "box_number": "B-01",
                "depth_from": "0.00",
                "depth_to": "3.00",
                "image": upload,
            },
            format="multipart",
        )
        self.assertEqual(img_res.status_code, 201, img_res.data)
        self.assertEqual(img_res.data["image_width_px"], 320)
        self.assertEqual(img_res.data["image_height_px"], 240)
        self.assertEqual(img_res.data["cv_analysis_status"], "not_available")
        self.assertTrue(len(img_res.data["rqd_readiness_warnings"]) >= 1)

    def test_costs_analytics_dashboard_and_permissions(self):
        # ثبت گزارش و هزینه و بودجه
        DailyDrillingReport.objects.create(
            tab=self.tab,
            date="2026-10-05",
            shift_name="شیفت روز",
            equipment=self.equipment,
            drill_hole=self.hole,
            contractor=self.contractor,
            operator_name="علی کریمی",
            start_depth=Decimal("0"),
            end_depth=Decimal("50"),
            scheduled_hours=Decimal("12"),
            actual_operating_hours=Decimal("10"),
            effective_drilling_hours=Decimal("10"),
            setup_hours=Decimal("0"),
            downtime_hours=Decimal("2"),
            recovered_core_length=Decimal("45"),
            created_by=self.manager,
        )
        self.hole.sync_actual_depth_from_reports()

        b_res = self.mgr_client.post(
            "/api/exploration-drilling/budgets/",
            {"tab": self.tab.id, "project": self.project.id, "category": "total", "planned_amount": "100000000"},
            format="json",
        )
        self.assertEqual(b_res.status_code, 201)

        e_res = self.mgr_client.post(
            "/api/exploration-drilling/expenses/",
            {
                "tab": self.tab.id,
                "project": self.project.id,
                "drill_hole": self.hole.id,
                "equipment": self.equipment.id,
                "contractor": self.contractor.id,
                "date": "2026-10-05",
                "category": "contractor",
                "amount": "125000000",
            },
            format="json",
        )
        self.assertEqual(e_res.status_code, 201)

        # بررسی محاسبات هزینه و انحراف بودجه
        cost_res = self.mgr_client.get(f"/api/exploration-drilling/cost-analytics/?tab={self.tab.id}")
        self.assertEqual(cost_res.status_code, 200)
        self.assertEqual(cost_res.data["summary"]["total_actual_cost"], 125000000.0)
        self.assertEqual(cost_res.data["summary"]["budget_variance"], 25000000.0)
        self.assertEqual(cost_res.data["summary"]["cost_per_meter"], 2500000.0)

        # بررسی داشبورد، تحلیل توقفات، تحلیل مغزه و گزارش‌ساز منعطف
        for ep in ("dashboard", "downtime-analytics", "core-analytics", "report-builder"):
            resp = self.vw_client.get(f"/api/exploration-drilling/{ep}/?tab={self.tab.id}")
            self.assertEqual(resp.status_code, 200, f"Endpoint {ep} failed for viewer")

        # بیننده مجاز به ایجاد رکورد نیست
        self.assertEqual(
            self.vw_client.post(
                "/api/exploration-drilling/projects/",
                {"tab": self.tab.id, "code": "P-NO", "name": "غیرمجاز"},
                format="json",
            ).status_code,
            403,
        )

        # کاربر کارخانه دیگر مجاز به مشاهده نیست
        self.assertEqual(
            self.out_client.get(f"/api/exploration-drilling/dashboard/?tab={self.tab.id}").status_code,
            403,
        )
