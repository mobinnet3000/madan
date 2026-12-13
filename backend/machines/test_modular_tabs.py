"""تست‌های جامع معماری ماژول‌محور تب‌های بچه (تب ساده، تب توقفاتی و ثبت ماژول جدید)."""

from datetime import date, time

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import UserProfile
from machines.models import (
    Device,
    DeviceLog,
    DeviceTemplate,
    Factory,
    FactoryDashboardItem,
    FactoryTab,
    FactoryTabReport,
    FactoryTabWidget,
    FailureReason,
    ParentTab,
    ProductionLine,
    ProductionLineTemplate,
    Shift,
)
from machines.tab_modules import (
    BaseTabModule,
    get_tab_module,
    register_tab_module,
    tab_module_registry,
)


User = get_user_model()


class ModularTabTypesTests(TestCase):
    def setUp(self):
        self.factory = Factory.objects.create(name="کارخانه آزمایشی ماژولار")
        self.line_tpl = ProductionLineTemplate.objects.create(name="الگوی خط تست")
        self.dev_tpl = DeviceTemplate.objects.create(name="الگوی دستگاه تست")
        self.line1 = ProductionLine.objects.create(factory=self.factory, name="خط ۱ فرآوری", template=self.line_tpl)
        self.line2 = ProductionLine.objects.create(factory=self.factory, name="خط ۲ سنگ‌شکن", template=self.line_tpl)
        self.shift1 = Shift.objects.create(
            line=self.line1, name="شیفت صبح", start_time=time(7, 0), end_time=time(15, 0)
        )
        self.shift2 = Shift.objects.create(
            line=self.line2, name="شیفت صبح ۲", start_time=time(7, 0), end_time=time(15, 0)
        )
        self.dev1 = Device.objects.create(line=self.line1, name="آسیاب ۱", code="MILL-1", template=self.dev_tpl)
        self.dev2 = Device.objects.create(line=self.line2, name="سنگ‌شکن ۲", code="CRUSH-2", template=self.dev_tpl)

        self.shared_reason = FailureReason.objects.create(title="قطع برق سراسری")

        self.admin = User.objects.create_superuser("mod_admin", "ma@test.ir", "pass1234")
        UserProfile.objects.create(user=self.admin, role="admin")
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_tab_types_endpoint_lists_simple_and_downtime(self):
        res = self.client.get("/api/factory-tabs/types/")
        self.assertEqual(res.status_code, 200)
        keys = [item["key"] for item in res.data]
        self.assertIn("simple", keys)
        self.assertIn("downtime", keys)
        by_key = {item["key"]: item for item in res.data}
        self.assertEqual(by_key["simple"]["label"], "تب ساده")
        self.assertEqual(by_key["downtime"]["label"], "تب توقفاتی")
        self.assertTrue(by_key["simple"]["capabilities"]["dynamic_inputs"])
        self.assertTrue(by_key["downtime"]["capabilities"]["line_scoping"])

    def test_multiple_downtime_tabs_isolated_records_and_reports(self):
        proc_parent = ParentTab.objects.get(factory=self.factory, key="processing")
        ext_parent = ParentTab.objects.get(factory=self.factory, key="extraction")

        r1 = self.client.post(
            "/api/factory-tabs/",
            {
                "factory": self.factory.id,
                "parent": proc_parent.id,
                "tab_type": "downtime",
                "key": "proc-downtime",
                "name": "توقفات فرآوری",
                "type_config": {
                    "allowed_line_ids": [self.line1.id],
                    "failure_reason_scope": "shared_and_own",
                },
            },
            format="json",
        )
        self.assertEqual(r1.status_code, 201, r1.content)
        dt1_id = r1.data["id"]

        r2 = self.client.post(
            "/api/factory-tabs/",
            {
                "factory": self.factory.id,
                "parent": ext_parent.id,
                "tab_type": "downtime",
                "key": "crusher-downtime",
                "name": "توقفات سنگ‌شکن",
                "type_config": {
                    "allowed_line_ids": [self.line2.id],
                    "failure_reason_scope": "own_only",
                },
            },
            format="json",
        )
        self.assertEqual(r2.status_code, 201, r2.content)
        dt2_id = r2.data["id"]

        # تغییر tab_type بعد از ساخت باید رد شود
        bad_patch = self.client.patch(
            f"/api/factory-tabs/{dt1_id}/", {"tab_type": "simple"}, format="json"
        )
        self.assertEqual(bad_patch.status_code, 400)

        # محدودسازی خطوط: خط ۲ نباید در تب توقفاتی ۱ پذیرفته شود
        bad_log = self.client.post(
            "/api/device-logs/",
            {
                "tab": dt1_id,
                "line": self.line2.id,
                "shift": self.shift2.id,
                "date": "2026-05-01",
                "downtime_hours": 1.5,
                "runtime_hours": 6.5,
            },
            format="json",
        )
        self.assertEqual(bad_log.status_code, 400)

        # ثبت رکورد مجاز در تب ۱ و تب ۲
        ok1 = self.client.post(
            "/api/device-logs/",
            {
                "tab": dt1_id,
                "line": self.line1.id,
                "shift": self.shift1.id,
                "device": self.dev1.id,
                "failure_cause": self.shared_reason.id,
                "date": "2026-05-01",
                "downtime_hours": 2.0,
                "runtime_hours": 6.0,
            },
            format="json",
        )
        self.assertEqual(ok1.status_code, 201, ok1.content)

        own_reason_2 = self.client.post(
            "/api/failure-reasons/",
            {"tab": dt2_id, "title": "گیرکردن فک سنگ‌شکن"},
            format="json",
        )
        self.assertEqual(own_reason_2.status_code, 201, own_reason_2.content)

        # فیلتر علل خرابی برای تب ۲ (own_only) نباید علت عمومی را برگرداند
        reasons_dt2 = self.client.get(f"/api/failure-reasons/?tab={dt2_id}")
        self.assertEqual(reasons_dt2.status_code, 200)
        self.assertEqual([r["title"] for r in reasons_dt2.data], ["گیرکردن فک سنگ‌شکن"])

        # فیلتر علل خرابی برای تب ۱ (shared_and_own) باید علت عمومی را شامل شود و علت اختصاصی تب ۲ را نه
        reasons_dt1 = self.client.get(f"/api/failure-reasons/?tab={dt1_id}")
        self.assertEqual(reasons_dt1.status_code, 200)
        titles_dt1 = [r["title"] for r in reasons_dt1.data]
        self.assertIn("قطع برق سراسری", titles_dt1)
        self.assertNotIn("گیرکردن فک سنگ‌شکن", titles_dt1)

        ok2 = self.client.post(
            "/api/device-logs/",
            {
                "tab": dt2_id,
                "line": self.line2.id,
                "shift": self.shift2.id,
                "device": self.dev2.id,
                "failure_cause": own_reason_2.data["id"],
                "date": "2026-05-02",
                "downtime_hours": 4.5,
                "runtime_hours": 3.5,
            },
            format="json",
        )
        self.assertEqual(ok2.status_code, 201, ok2.content)

        # بررسی جداسازی لیست رکوردها بین دو تب توقفاتی
        list1 = self.client.get(f"/api/device-logs/?tab={dt1_id}")
        list2 = self.client.get(f"/api/device-logs/?tab={dt2_id}")
        self.assertEqual(list1.data["count"], 1)
        self.assertEqual(list1.data["results"][0]["downtime_hours"], 2.0)
        self.assertEqual(list2.data["count"], 1)
        self.assertEqual(list2.data["results"][0]["downtime_hours"], 4.5)

        # بررسی card-stats
        stats = self.client.get(f"/api/factory-tabs/card-stats/?factory={self.factory.id}")
        self.assertEqual(stats.status_code, 200)
        self.assertEqual(stats.data[str(dt1_id)]["count"], 1)
        self.assertEqual(stats.data[str(dt2_id)]["count"], 1)

        # گزارش‌ساز روی تب توقفاتی ۱ فقط باید رکوردهای تب ۱ را ببیند
        rep_res = self.client.post(
            "/api/factory-tab-reports/",
            {
                "tab": dt1_id,
                "name": "گزارش توقفات فرآوری",
                "is_default": True,
                "filters": ["line", "shift", "device", "failure_cause", "date_from", "date_to"],
            },
            format="json",
        )
        self.assertEqual(rep_res.status_code, 201, rep_res.content)
        rep_id = rep_res.data["id"]
        w_res = self.client.post(
            f"/api/factory-tab-reports/{rep_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "جمع توقف",
                "config": {
                    "cards": [
                        {"key": "dt", "label": "توقف", "source": "field", "field": "in.downtime_hours", "stat": "sum"}
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(w_res.status_code, 201, w_res.content)

        run_res = self.client.get(f"/api/factory-tab-reports/{rep_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        self.assertEqual(run_res.data["record_count"], 1)
        self.assertEqual(run_res.data["report"]["tab"]["id"], dt1_id)
        self.assertEqual(run_res.data["widgets"][0]["data"]["cards"][0]["value"], 2.0)

        # داشبورد متصل به گزارش تب توقفاتی ۱
        dash_res = self.client.post(
            "/api/dashboard-items/",
            {
                "factory": self.factory.id,
                "title": "توقف فرآوری",
                "report": rep_id,
                "widget": w_res.data["id"],
                "date_range_mode": "all",
                "col_span": "half",
            },
            format="json",
        )
        self.assertEqual(dash_res.status_code, 201, dash_res.content)
        self.assertEqual(dash_res.data["tab_type"], "downtime")
        dash_run = self.client.get(f"/api/dashboard-items/{dash_res.data['id']}/run/")
        self.assertEqual(dash_run.status_code, 200)
        self.assertEqual(dash_run.data["run"]["widgets"][0]["data"]["cards"][0]["value"], 2.0)

    def test_per_tab_permissions_on_downtime_tabs(self):
        dt1 = FactoryTab.objects.create(
            factory=self.factory, tab_type="downtime", key="dt-a", name="توقف الف"
        )
        dt2 = FactoryTab.objects.create(
            factory=self.factory, tab_type="downtime", key="dt-b", name="توقف ب"
        )
        DeviceLog.objects.create(
            tab=dt1, line=self.line1, shift=self.shift1, date=date(2026, 5, 1), downtime_hours=1, runtime_hours=7
        )
        DeviceLog.objects.create(
            tab=dt2, line=self.line2, shift=self.shift2, date=date(2026, 5, 1), downtime_hours=3, runtime_hours=5
        )

        # کاربر با دسترسی فقط روی تب dt1 و بدون logs.view کلی
        op = User.objects.create_user("scoped_op", "op@test.ir", "pass1234")
        UserProfile.objects.create(
            user=op,
            role="viewer",
            factory=self.factory,
            permissions={
                "granted": [f"tab.{dt1.id}.view", f"tab.{dt1.id}.create"],
                "denied": ["logs.view", "logs.reports", "reports.view", f"tab.{dt2.id}.view"],
            },
        )
        op_client = APIClient()
        op_client.force_authenticate(op)

        self.assertEqual(op_client.get(f"/api/device-logs/?tab={dt1.id}").status_code, 200)
        self.assertEqual(op_client.get(f"/api/device-logs/?tab={dt2.id}").status_code, 403)

    def test_export_import_downtime_tab_json(self):
        dt1 = FactoryTab.objects.create(
            factory=self.factory,
            tab_type="downtime",
            key="dt-src",
            name="توقف مبدأ",
            type_config={"allowed_line_ids": [self.line1.id], "failure_reason_scope": "own_only"},
        )
        FailureReason.objects.create(tab=dt1, title="خرابی یاتاقان")

        exp = self.client.get(f"/api/factory-tabs/{dt1.id}/export-json/")
        self.assertEqual(exp.status_code, 200)
        self.assertEqual(exp.data["tab"]["tab_type"], "downtime")
        self.assertEqual(exp.data["failure_reasons"], ["خرابی یاتاقان"])

        imp = self.client.post(
            "/api/factory-tabs/import-json/",
            {
                "factory": self.factory.id,
                "key": "dt-copy",
                "name": "توقف کپی",
                "payload": exp.data,
            },
            format="json",
        )
        self.assertEqual(imp.status_code, 201, imp.content)
        self.assertEqual(imp.data["tab_type"], "downtime")
        self.assertEqual(imp.data["type_config"]["failure_reason_scope"], "own_only")
        new_id = imp.data["id"]
        self.assertTrue(FailureReason.objects.filter(tab_id=new_id, title="خرابی یاتاقان").exists())

    def test_flowsheet_downtime_tab_scoping(self):
        simple_tab = FactoryTab.objects.create(factory=self.factory, tab_type="simple", key="sim-fs", name="ساده")
        dt1 = FactoryTab.objects.create(factory=self.factory, tab_type="downtime", key="dt-fs-1", name="توقف ۱")
        dt2 = FactoryTab.objects.create(factory=self.factory, tab_type="downtime", key="dt-fs-2", name="توقف ۲")
        DeviceLog.objects.create(
            tab=dt1, line=self.line1, shift=self.shift1, device=self.dev1, date=date(2026, 5, 1), downtime_hours=2.0, runtime_hours=6.0
        )
        DeviceLog.objects.create(
            tab=dt2, line=self.line1, shift=self.shift1, device=self.dev1, date=date(2026, 5, 1), downtime_hours=5.0, runtime_hours=3.0
        )

        rep = FactoryTabReport.objects.create(factory=self.factory, tab=simple_tab, name="گزارش فلوشیت")
        w = self.client.post(
            f"/api/factory-tab-reports/{rep.id}/widgets/",
            {
                "widget_type": "flowsheet",
                "title": "فلوشیت تفکیکی",
                "config": {
                    "canvas": {"width": 1200, "height": 680, "downtime_tab_id": dt1.id},
                    "zones": [],
                    "edges": [],
                    "nodes": [
                        {
                            "id": "n1",
                            "label": "آسیاب ۱",
                            "device_id": self.dev1.id,
                            "filters": [],
                            "callout": {
                                "enabled": True,
                                "position": "bottom",
                                "title": "توقف",
                                "rows": [
                                    {"key": "dt_a", "label": "توقف تب ۱", "mode": "device_log", "dl_metric": "downtime_sum"},
                                    {"key": "dt_b", "label": "توقف تب ۲", "mode": "device_log", "dl_metric": "downtime_sum", "downtime_tab_id": dt2.id},
                                ],
                            },
                        }
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(w.status_code, 201, w.content)
        run = self.client.get(f"/api/factory-tab-reports/{rep.id}/run/")
        self.assertEqual(run.status_code, 200, run.content)
        items = run.data["widgets"][0]["data"]["nodes"][0]["callout"]["items"]
        self.assertEqual(items[0]["value"], 2.0)
        self.assertEqual(items[1]["value"], 5.0)

    def test_custom_module_registration_extensibility(self):
        class DemoCustomModule(BaseTabModule):
            key = "demo_custom"
            label = "تب آزمایشی"
            badge_label = "آزمایشی"
            description = "ماژول تست توسعه‌پذیری"
            order = 99

        register_tab_module(DemoCustomModule())
        try:
            self.assertEqual(get_tab_module("demo_custom").label, "تب آزمایشی")
            res = self.client.post(
                "/api/factory-tabs/",
                {"factory": self.factory.id, "tab_type": "demo_custom", "key": "custom-1", "name": "تست ۱"},
                format="json",
            )
            self.assertEqual(res.status_code, 201, res.content)
            self.assertEqual(res.data["tab_type"], "demo_custom")
        finally:
            tab_module_registry._modules.pop("demo_custom", None)
