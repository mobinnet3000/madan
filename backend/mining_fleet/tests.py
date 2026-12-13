"""تست‌های جامع ماژول مدیریت ناوگان معدنی و تحلیل چرخه بارگیری و حمل."""

from __future__ import annotations

from decimal import Decimal
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import UserProfile
from machines.models import Factory, FactoryTab, ParentTab
from machines.tab_modules import get_tab_module, is_valid_tab_type
from .models import (
    FleetDowntimeCategory,
    MaterialCategory,
    MiningEquipment,
    OperationalLocation,
)


def _client(user: User) -> APIClient:
    tok, _ = Token.objects.get_or_create(user=user)
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Token {tok.key}")
    return c


class MiningFleetModuleTestCase(TestCase):
    def setUp(self):
        self.factory = Factory.objects.create(name="معدن تست استخراج", address="یزد")
        self.other_factory = Factory.objects.create(name="معدن غیرمجاز", address="کرمان")
        self.parent, _ = ParentTab.objects.get_or_create(
            factory=self.factory, key="extraction", defaults={"name": "استخراج", "is_active": True}
        )
        self.tab = FactoryTab.objects.create(
            factory=self.factory,
            parent=self.parent,
            key="fleet-haulage",
            name="چرخه بارگیری و حمل",
            tab_type="fleet_haulage",
            is_active=True,
        )
        get_tab_module("fleet_haulage").on_tab_created(self.tab)

        self.manager = User.objects.create_user(username="mf_mgr", password="p")
        UserProfile.objects.create(user=self.manager, factory=self.factory, role="manager")
        self.operator = User.objects.create_user(username="mf_op", password="p")
        UserProfile.objects.create(user=self.operator, factory=self.factory, role="operator")
        self.viewer = User.objects.create_user(username="mf_vw", password="p")
        UserProfile.objects.create(user=self.viewer, factory=self.factory, role="viewer")
        self.outsider = User.objects.create_user(username="mf_out", password="p")
        UserProfile.objects.create(user=self.outsider, factory=self.other_factory, role="manager")

        self.mgr = _client(self.manager)
        self.op = _client(self.operator)
        self.vw = _client(self.viewer)
        self.out = _client(self.outsider)

        self.load_loc = OperationalLocation.objects.create(
            tab=self.tab, code="LP-1", name="جبهه شمالی", location_type="loading_point"
        )
        self.dump_loc = OperationalLocation.objects.create(
            tab=self.tab, code="DP-1", name="سنگ‌شکن اولیه", location_type="processing_plant"
        )
        self.ore = MaterialCategory.objects.get(tab=self.tab, code="ore")
        self.waste = MaterialCategory.objects.get(tab=self.tab, code="waste")

        self.loader = MiningEquipment.objects.create(
            tab=self.tab,
            equipment_code="EX-01",
            name="بیل مکانیکی ۱",
            category="excavator",
            rated_capacity=Decimal("8"),
            capacity_unit="مترمکعب",
            nominal_hourly_capacity_tph=Decimal("400"),
            operating_location=self.load_loc,
            status="operating",
        )
        self.truck = MiningEquipment.objects.create(
            tab=self.tab,
            equipment_code="DT-01",
            name="دامپتراک ۱۰۰ تن",
            category="haul_truck",
            rated_capacity=Decimal("100"),
            capacity_unit="تن",
            max_payload_limit_ton=Decimal("100"),
            nominal_hourly_capacity_tph=Decimal("200"),
            assigned_loader=self.loader,
            operating_location=self.load_loc,
            status="operating",
        )

    def test_bootstrap_and_defaults(self):
        self.assertTrue(is_valid_tab_type("fleet_haulage"))
        self.assertEqual(FleetDowntimeCategory.objects.filter(tab=self.tab).count(), 12)
        self.assertEqual(MaterialCategory.objects.filter(tab=self.tab).count(), 4)
        res = self.mgr.get(f"/api/mining-fleet/bootstrap/?tab={self.tab.id}")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["downtime_categories"]), 12)

    def test_daily_report_availability_vs_utilization_validation_and_lock(self):
        mech = FleetDowntimeCategory.objects.get(tab=self.tab, code="mechanical_failures")
        payload = {
            "tab": self.tab.id,
            "date": "2026-10-10",
            "shift_name": "شیفت روز",
            "equipment": self.truck.id,
            "operator_name": "حسین رضایی",
            "operating_location": self.load_loc.id,
            "material_category": self.ore.id,
            "scheduled_hours": "12.00",
            "actual_working_hours": "10.00",
            "effective_operating_hours": "8.00",
            "planned_maintenance_hours": "0.50",
            "unplanned_downtime_hours": "1.50",
            "transported_tonnage": "800.00",
            "cycles_count": 10,
            "fuel_consumption_liters": "400.00",
            "downtime_entries": [{"category": mech.id, "duration_hours": "1.50", "description": "توقف هیدرولیک"}],
        }
        r = self.op.post("/api/mining-fleet/daily-reports/", payload, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        # Availability = (12 - 2) / 12 = 83.33% ≠ Utilization = 8 / 12 = 66.67%
        self.assertAlmostEqual(r.data["computed"]["availability_pct"], 83.33, places=2)
        self.assertAlmostEqual(r.data["computed"]["utilization_pct"], 66.67, places=2)
        self.assertAlmostEqual(r.data["computed"]["avg_payload_ton"], 80.0, places=2)
        self.assertAlmostEqual(r.data["computed"]["productivity_tph"], 100.0, places=2)
        self.assertAlmostEqual(r.data["computed"]["fuel_per_ton"], 0.5, places=3)
        rid = r.data["id"]

        # جلوگیری از گزارش تکراری
        self.assertEqual(self.op.post("/api/mining-fleet/daily-reports/", payload, format="json").status_code, 400)
        # جلوگیری از اضافه بار بالای ۱۲۵٪ سقف تجهیز
        overload = {**payload, "date": "2026-10-11", "transported_tonnage": "1500.00", "cycles_count": 10}
        self.assertEqual(self.op.post("/api/mining-fleet/daily-reports/", overload, format="json").status_code, 400)

        # تأیید و قفل گزارش
        self.assertEqual(self.op.post(f"/api/mining-fleet/daily-reports/{rid}/approve/").status_code, 403)
        self.assertEqual(self.mgr.post(f"/api/mining-fleet/daily-reports/{rid}/approve/").status_code, 200)
        self.assertEqual(
            self.mgr.patch(f"/api/mining-fleet/daily-reports/{rid}/", {"operator_name": "تغییر"}, format="json").status_code,
            400,
        )
        self.assertEqual(self.mgr.delete(f"/api/mining-fleet/daily-reports/{rid}/").status_code, 403)

    def test_haulage_cycle_stripping_ratio_costs_no_double_count_and_rbac(self):
        # ثبت سیکل ۶ مرحله‌ای
        c_res = self.mgr.post(
            "/api/mining-fleet/haulage-cycles/",
            {
                "tab": self.tab.id,
                "date": "2026-10-12",
                "shift_name": "شیفت روز",
                "truck": self.truck.id,
                "loader": self.loader.id,
                "loading_location": self.load_loc.id,
                "dumping_location": self.dump_loc.id,
                "material_category": self.ore.id,
                "payload_tonnage": "95.00",
                "queueing_min": "8.00",
                "loading_min": "4.00",
                "loaded_haul_min": "10.00",
                "dumping_min": "2.00",
                "empty_return_min": "8.00",
                "next_cycle_wait_min": "1.00",
                "data_source": "manual",
            },
            format="json",
        )
        self.assertEqual(c_res.status_code, 201, c_res.data)
        self.assertEqual(float(c_res.data["total_cycle_min"]), 32.0)
        self.assertEqual(float(c_res.data["total_cycle_with_wait_min"]), 33.0)

        # جلوگیری از ثبت بیل مکانیکی به‌عنوان کامیون حمل
        bad_role = self.mgr.post(
            "/api/mining-fleet/haulage-cycles/",
            {
                "tab": self.tab.id,
                "date": "2026-10-12",
                "shift_name": "شیفت روز",
                "truck": self.loader.id,
                "material_category": self.ore.id,
                "payload_tonnage": "50.00",
                "loaded_haul_min": "10.00",
            },
            format="json",
        )
        self.assertEqual(bad_role.status_code, 400)

        # جابه‌جایی مواد (Ore=1000, Waste=2500 -> Stripping Ratio = 2.5)
        self.mgr.post(
            "/api/mining-fleet/material-movements/",
            {"tab": self.tab.id, "date": "2026-10-12", "shift_name": "شیفت روز", "equipment": self.truck.id, "material_category": self.ore.id, "tonnage": "1000", "cycles_count": 10},
            format="json",
        )
        self.mgr.post(
            "/api/mining-fleet/material-movements/",
            {"tab": self.tab.id, "date": "2026-10-12", "shift_name": "شیفت روز", "equipment": self.truck.id, "material_category": self.waste.id, "tonnage": "2500", "cycles_count": 25},
            format="json",
        )
        mat_ana = self.mgr.get(f"/api/mining-fleet/material-analytics/?tab={self.tab.id}")
        self.assertEqual(mat_ana.status_code, 200)
        self.assertEqual(mat_ana.data["summary"]["stripping_ratio"], 2.5)

        # هزینه‌ها و عدم شمارش مضاعف هزینه‌های ثبت‌شده در مدیریت دارایی‌ها
        self.mgr.post(
            "/api/mining-fleet/expenses/",
            {"tab": self.tab.id, "date": "2026-10-12", "category": "fuel", "equipment": self.truck.id, "amount": "70000000", "already_in_asset_management": False},
            format="json",
        )
        self.mgr.post(
            "/api/mining-fleet/expenses/",
            {"tab": self.tab.id, "date": "2026-10-12", "category": "spare_parts", "equipment": self.truck.id, "amount": "30000000", "already_in_asset_management": True},
            format="json",
        )
        cost_ana = self.mgr.get(f"/api/mining-fleet/cost-analytics/?tab={self.tab.id}")
        self.assertEqual(cost_ana.status_code, 200)
        self.assertEqual(cost_ana.data["summary"]["total_applicable_cost"], 70000000.0)
        self.assertEqual(cost_ana.data["summary"]["excluded_asset_duplicate_cost"], 30000000.0)
        self.assertEqual(cost_ana.data["summary"]["cost_per_ton"], 20000.0)

        # همه اندپوینت‌های تحلیلی و گزارش‌ساز برای بیننده مجاز و برای کارخانه دیگر ممنوع هستند
        for ep in ("dashboard", "cycle-analytics", "coordination-analytics", "downtime-analytics", "material-analytics", "cost-analytics", "report-builder"):
            self.assertEqual(self.vw.get(f"/api/mining-fleet/{ep}/?tab={self.tab.id}").status_code, 200, ep)
            self.assertEqual(self.out.get(f"/api/mining-fleet/{ep}/?tab={self.tab.id}").status_code, 403, ep)
        self.assertEqual(
            self.vw.post("/api/mining-fleet/equipments/", {"tab": self.tab.id, "equipment_code": "NO", "name": "X"}, format="json").status_code,
            403,
        )
