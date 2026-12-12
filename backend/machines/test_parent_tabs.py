from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import UserProfile
from accounts.permissions import permissions_catalog, user_permissions
from machines.models import (
    Factory,
    FactoryDashboardItem,
    FactoryTab,
    FactoryTabInput,
    FactoryTabOutput,
    FactoryTabRecord,
    FactoryTabReport,
    FactoryTabWidget,
    ParentTab,
    PdfReportTemplate,
)


User = get_user_model()


class ParentTabTests(TestCase):
    def setUp(self):
        self.factory = Factory.objects.create(name="کارخانه تست")
        self.admin = User.objects.create_superuser("admin_pt", "a@test.ir", "pass1234")
        UserProfile.objects.create(user=self.admin, role="admin")
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_default_parent_tabs_seeded_on_factory_create(self):
        names = list(
            ParentTab.objects.filter(factory=self.factory)
            .order_by("order")
            .values_list("name", flat=True)
        )
        self.assertEqual(names, ["اکتشاف", "استخراج", "فرآوری", "مدیریت دارایی‌ها"])

    def test_parent_tab_crud_and_child_assignment(self):
        # Create custom parent tab
        res = self.client.post(
            "/api/parent-tabs/",
            {
                "factory": self.factory.id,
                "key": "safety",
                "name": "ایمنی و محیط زیست",
                "order": 4,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        pt_id = res.data["id"]

        # Create child tab and assign to parent
        child = FactoryTab.objects.create(
            factory=self.factory,
            key="daily-safety",
            name="چک‌لیست ایمنی",
        )
        patch_res = self.client.patch(
            f"/api/factory-tabs/{child.id}/",
            {"parent": pt_id},
            format="json",
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.content)
        self.assertEqual(patch_res.data["parent"], pt_id)
        self.assertEqual(patch_res.data["parent_name"], "ایمنی و محیط زیست")

        # Deactivate parent tab with custom message -> still listed in factory-setup with is_active=False and disabled_message
        deact = self.client.patch(
            f"/api/parent-tabs/{pt_id}/",
            {"is_active": False, "disabled_message": "جهت خرید این ماژول با پشتیبانی تماس بگیرید."},
            format="json",
        )
        self.assertEqual(deact.status_code, 200)
        setup_res = self.client.get(f"/api/factory-setup/{self.factory.id}/")
        self.assertEqual(setup_res.status_code, 200)
        inactive_match = [p for p in setup_res.data["parent_tabs"] if p["id"] == pt_id]
        self.assertEqual(len(inactive_match), 1)
        self.assertFalse(inactive_match[0]["is_active"])
        self.assertEqual(inactive_match[0]["disabled_message"], "جهت خرید این ماژول با پشتیبانی تماس بگیرید.")

        # Delete parent tab -> child tab remains intact with parent=None
        del_res = self.client.delete(f"/api/parent-tabs/{pt_id}/")
        self.assertEqual(del_res.status_code, 204)
        child.refresh_from_db()
        self.assertIsNone(child.parent)

    def test_permissions_only_generated_for_child_tabs(self):
        child = FactoryTab.objects.create(
            factory=self.factory,
            parent=ParentTab.objects.filter(factory=self.factory).first(),
            key="ore-grade",
            name="عیار سنگ",
        )
        cat = permissions_catalog()
        tab_ids_in_cat = {item["tab_id"] for item in cat if item.get("tab_id") is not None}
        self.assertIn(child.id, tab_ids_in_cat)
        # Ensure no parent-tab permission codes exist
        self.assertFalse(any(str(item["code"]).startswith("parent") for item in cat))

    def test_dashboard_item_crud_and_run(self):
        tab = FactoryTab.objects.create(factory=self.factory, key="prod", name="تولید")
        rep = FactoryTabReport.objects.create(factory=self.factory, tab=tab, name="گزارش تولید")
        widget = FactoryTabWidget.objects.create(
            report=rep,
            title="نمودار تولید",
            widget_type="kpi",
            config={"stat": "count"},
        )
        res = self.client.post(
            "/api/dashboard-items/",
            {
                "factory": self.factory.id,
                "title": "کارت تولید داشبورد",
                "report": rep.id,
                "widget": widget.id,
                "date_range_mode": "30d",
                "col_span": "half",
                "target_roles": ["admin", "manager"],
                "order": 0,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        item_id = res.data["id"]

        run_res = self.client.get(f"/api/dashboard-items/{item_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        self.assertEqual(len(run_res.data["run"]["widgets"]), 1)
        self.assertEqual(run_res.data["run"]["widgets"][0]["title"], "کارت تولید داشبورد")

        # Non-matching role user should not see it
        op = User.objects.create_user("op_pt", "op@test.ir", "pass1234")
        UserProfile.objects.create(user=op, role="operator", factory=self.factory)
        op_client = APIClient()
        op_client.force_authenticate(op)
        list_res = op_client.get(f"/api/dashboard-items/?factory={self.factory.id}")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.data), 0)

    def test_pdf_report_template_crud(self):
        tab = FactoryTab.objects.create(factory=self.factory, key="warehouse-out", name="خروجی از انبار")
        res = self.client.post(
            "/api/pdf-templates/",
            {
                "factory": self.factory.id,
                "scope": "tab",
                "tab": tab.id,
                "title": "گزارش رسمی خروجی از انبار",
                "subtitle": "گزارش دوره‌ای انبار",
                "include_raw_table": True,
                "include_charts": True,
                "is_default": True,
                "is_active": True,
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["tab_name"], "خروجی از انبار")
        list_res = self.client.get(f"/api/pdf-templates/?factory={self.factory.id}&tab={tab.id}")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.data), 1)

    def test_management_menu_and_factory_scoped_tab_permissions(self):
        factory_b = Factory.objects.create(name="کارخانه دوم")
        tab_a = FactoryTab.objects.create(factory=self.factory, key="tab-a", name="تب کارخانه اول")
        tab_b = FactoryTab.objects.create(factory=factory_b, key="tab-b", name="تب کارخانه دوم")

        op_b = User.objects.create_user("op_fac_b", "b@test.ir", "pass1234")
        UserProfile.objects.create(user=op_b, role="operator", factory=factory_b)

        admin_perms = user_permissions(self.admin)
        self.assertIn("management.menu", admin_perms)

        op_perms = user_permissions(op_b)
        self.assertNotIn("management.menu", op_perms)
        self.assertTrue(any(p.startswith(f"tab.{tab_b.id}.") for p in op_perms))
        self.assertFalse(any(p.startswith(f"tab.{tab_a.id}.") for p in op_perms))

    def test_tab_json_export_and_cross_factory_import(self):
        factory_b = Factory.objects.create(name="کارخانه مقصد")
        pt_src = ParentTab.objects.filter(factory=self.factory, key="extraction").first()
        tab = FactoryTab.objects.create(
            factory=self.factory,
            parent=pt_src,
            key="warehouse-out",
            name="خروجی از انبار",
            description="ثبت خروجی",
            line_mode="optional",
            require_line=False,
        )
        FactoryTabInput.objects.create(tab=tab, key="tonnage", name="تناژ", input_type="number", unit="تن")
        FactoryTabOutput.objects.create(tab=tab, key="double_tonnage", name="دوبرابر", unit="تن", formula="tonnage * 2")
        rep = FactoryTabReport.objects.create(factory=self.factory, tab=tab, name="گزارش انبار")
        w_parent = FactoryTabWidget.objects.create(report=rep, title="بخش اصلی", widget_type="kpi", config={"stat": "sum"})
        FactoryTabWidget.objects.create(
            report=rep,
            title="جدول زیرمجموعه",
            widget_type="table",
            config={"columns": ["tonnage"], "layout": {"parent_id": w_parent.id}},
        )
        PdfReportTemplate.objects.create(
            factory=self.factory, scope="tab", tab=tab, title="قالب انبار", selected_widgets=[w_parent.id]
        )
        # Add a record on source tab and verify it is NOT copied
        FactoryTabRecord.objects.create(tab=tab, date_from="2026-12-01", date_to="2026-12-01", inputs={"tonnage": 50})

        exp = self.client.get(f"/api/factory-tabs/{tab.id}/export-json/")
        self.assertEqual(exp.status_code, 200, exp.content)
        self.assertEqual(exp.data["tab"]["key"], "warehouse-out")
        self.assertEqual(len(exp.data["inputs"]), 1)
        self.assertEqual(len(exp.data["outputs"]), 1)
        self.assertEqual(len(exp.data["reports"][0]["widgets"]), 2)

        imp = self.client.post(
            "/api/factory-tabs/import-json/",
            {"factory": factory_b.id, "parent": "auto", "payload": exp.data},
            format="json",
        )
        self.assertEqual(imp.status_code, 201, imp.content)
        new_tab = FactoryTab.objects.get(pk=imp.data["id"])
        self.assertEqual(new_tab.factory_id, factory_b.id)
        self.assertEqual(new_tab.parent.key, "extraction")
        self.assertEqual(new_tab.inputs.count(), 1)
        self.assertEqual(new_tab.outputs.count(), 1)
        self.assertEqual(FactoryTabRecord.objects.filter(tab=new_tab).count(), 0)
        new_rep = FactoryTabReport.objects.get(tab=new_tab)
        self.assertEqual(new_rep.widgets.count(), 2)
        child_w = new_rep.widgets.get(title="جدول زیرمجموعه")
        parent_w = new_rep.widgets.get(title="بخش اصلی")
        self.assertEqual(child_w.config["layout"]["parent_id"], parent_w.id)
        new_tpl = PdfReportTemplate.objects.get(tab=new_tab)
        self.assertEqual(new_tpl.selected_widgets, [parent_w.id])
