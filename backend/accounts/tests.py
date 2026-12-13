"""تست‌های سیستم دسترسی (RBAC) — بررسی سلامت متون کاتالوگ، قفل اپراتور/بیننده و کنترل‌پذیری مدیر کارخانه."""

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from .models import UserProfile
from .permissions import (
    ALL_PERMISSIONS,
    PERMISSIONS_CATALOG,
    RESTRICTED_FROM_LOW_ROLES,
    ROLE_ADMIN,
    ROLE_MANAGER,
    ROLE_OPERATOR,
    ROLE_VIEWER,
    permissions_for_role,
    user_has_permission,
)


class RBACPermissionsTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser("sysadmin", "admin@test.ir", "pass")
        UserProfile.objects.create(user=self.admin, role=ROLE_ADMIN)

        self.manager = User.objects.create_user("mgr", "mgr@test.ir", "pass")
        UserProfile.objects.create(user=self.manager, role=ROLE_MANAGER)

        self.operator = User.objects.create_user("op", "op@test.ir", "pass")
        UserProfile.objects.create(user=self.operator, role=ROLE_OPERATOR)

        self.viewer = User.objects.create_user("view", "view@test.ir", "pass")
        UserProfile.objects.create(user=self.viewer, role=ROLE_VIEWER)

        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_catalog_has_clean_utf8_persian_and_matches_all_permissions(self):
        codes = [item["code"] for item in PERMISSIONS_CATALOG]
        self.assertEqual(codes, ALL_PERMISSIONS)
        for item in PERMISSIONS_CATALOG:
            # اطمینان از عدم وجود کاراکترهای خراب mojibake
            self.assertNotIn("ط³", item["label"])
            self.assertNotIn("ظ…", item["label"])
            self.assertNotIn("غŒ", item["label"])
            self.assertTrue(item["label"].strip())
            self.assertTrue(item["group"].strip())

    def test_admin_only_defaults_and_manager_customizability(self):
        mgr_defaults = permissions_for_role(ROLE_MANAGER)
        for admin_perm in ("settings.view", "settings.manage", "factory-tabs.manage", "factory-tabs.widgets"):
            self.assertNotIn(admin_perm, mgr_defaults)

        # ادمین می‌تواند تصمیم بگیرد این دسترسی‌ها برای مدیر کارخانه فعال شوند یا خیر
        res = self.client.patch(
            "/api/roles/update/",
            {
                "role": ROLE_MANAGER,
                "enabled": sorted(mgr_defaults | {"settings.view", "factory-tabs.widgets"}),
            },
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(user_has_permission(self.manager, "settings.view"))
        self.assertTrue(user_has_permission(self.manager, "factory-tabs.widgets"))
        self.assertFalse(user_has_permission(self.manager, "settings.manage"))
        self.assertFalse(user_has_permission(self.manager, "factory-tabs.manage"))

    def test_operator_and_viewer_cannot_receive_settings_or_manage_permissions(self):
        # حتی اگر درخواست مستقیم ارسال شود، بک‌اند نباید اجازه ذخیره این دسترسی‌ها را برای اپراتور یا بیننده بدهد
        attempt = list(ALL_PERMISSIONS)
        for low_role in (ROLE_OPERATOR, ROLE_VIEWER):
            res = self.client.patch(
                "/api/roles/update/",
                {"role": low_role, "enabled": attempt},
                format="json",
            )
            self.assertEqual(res.status_code, 200, res.content)
            for restricted in RESTRICTED_FROM_LOW_ROLES:
                self.assertFalse(res.data["matrix"][restricted])

        for restricted in ("settings.view", "settings.manage", "factory-tabs.manage", "factory-tabs.widgets"):
            self.assertFalse(user_has_permission(self.operator, restricted))
            self.assertFalse(user_has_permission(self.viewer, restricted))

        # و endpointهای تنظیمات تب/گزارش روی اپراتور و بیننده 403 می‌دهند
        op_client = APIClient()
        op_client.force_authenticate(self.operator)
        forbidden = op_client.post(
            "/api/factory-tab-reports/",
            {"scope": "downtime", "name": "تست", "filters": [], "metrics": []},
            format="json",
        )
        self.assertEqual(forbidden.status_code, 403)

    def test_per_tab_permissions_isolation_and_inheritance(self):
        from machines.models import Factory, FactoryTab
        from .permissions import permissions_catalog, tab_permission_code, user_has_tab_permission

        fac = Factory.objects.create(name="کارخانه تست دسترسی تب")
        self.manager.profile.factory = fac
        self.manager.profile.save()
        self.operator.profile.factory = fac
        self.operator.profile.save()

        t1 = FactoryTab.objects.create(factory=fac, key="crush-tab", name="خردایش", is_active=True)
        t2 = FactoryTab.objects.create(factory=fac, key="finance-tab", name="مالی", is_active=True)

        # کاتالوگ باید هر تب را در گروه اختصاصی خودش داشته باشد
        cat = permissions_catalog()
        self.assertTrue(any(p.get("tab_id") == t1.id and p["code"] == tab_permission_code(t1.id, "view") for p in cat))
        self.assertTrue(any(p.get("tab_id") == t2.id and p["code"] == tab_permission_code(t2.id, "manage") for p in cat))

        # ۱) اپراتور به‌صورت پیش‌فرض دسترسی مشاهده هر دو تب را به ارث می‌برد، اگر تب ۲ را ببندیم فقط تب ۱ باز می‌ماند
        roles_res = self.client.get("/api/roles/")
        self.assertEqual(roles_res.status_code, 200)
        op_matrix = roles_res.data["matrix"][ROLE_OPERATOR]
        enabled_op = [k for k, v in op_matrix.items() if v]
        # بستن تمام دسترسی‌های تب ۲ برای اپراتور
        enabled_op = [c for c in enabled_op if not c.startswith(f"tab.{t2.id}.")]
        # همچنین تلاش برای دادن manage روی تب ۱ باید رد/پاکسازی شود
        enabled_op.append(tab_permission_code(t1.id, "manage"))

        upd_op = self.client.patch(
            "/api/roles/update/",
            {"role": ROLE_OPERATOR, "enabled": enabled_op},
            format="json",
        )
        self.assertEqual(upd_op.status_code, 200)
        self.assertTrue(user_has_tab_permission(self.operator, t1.id, "view"))
        self.assertFalse(user_has_tab_permission(self.operator, t1.id, "manage"))
        self.assertFalse(user_has_tab_permission(self.operator, t2.id, "view"))

        op_client = APIClient()
        op_client.force_authenticate(self.operator)
        self.assertEqual(op_client.get(f"/api/factory-tab-records/?tab={t1.id}").status_code, 200)
        self.assertEqual(op_client.get(f"/api/factory-tab-records/?tab={t2.id}").status_code, 403)
        listed_ids = [item["id"] for item in op_client.get("/api/factory-tabs/").data]
        self.assertEqual(listed_ids, [t1.id])

        # ۲) مدیر کارخانه: manage کلی خاموش، اما فقط روی تب ۱ روشن -> فقط تب ۱ را ویرایش می‌کند
        mgr_matrix = roles_res.data["matrix"][ROLE_MANAGER]
        enabled_mgr = [k for k, v in mgr_matrix.items() if v and k != "factory-tabs.manage" and not k.endswith(".manage")]
        enabled_mgr.append(tab_permission_code(t1.id, "manage"))

        upd_mgr = self.client.patch(
            "/api/roles/update/",
            {"role": ROLE_MANAGER, "enabled": enabled_mgr},
            format="json",
        )
        self.assertEqual(upd_mgr.status_code, 200)
        self.assertTrue(user_has_tab_permission(self.manager, t1.id, "manage"))
        self.assertFalse(user_has_tab_permission(self.manager, t2.id, "manage"))

        mgr_client = APIClient()
        mgr_client.force_authenticate(self.manager)
        self.assertEqual(
            mgr_client.patch(f"/api/factory-tabs/{t1.id}/", {"name": "خردایش جدید"}, format="json").status_code,
            200,
        )
        self.assertEqual(
            mgr_client.patch(f"/api/factory-tabs/{t2.id}/", {"name": "مالی جدید"}, format="json").status_code,
            403,
        )

    def test_activity_log_tehran_timezone_ip_device_and_details(self):
        from datetime import datetime, timezone as dt_tz
        from .models import ActivityLog
        from .services import log_activity

        # ساخت یک لاگ با زمان UTC مشخص (21:00 UTC = 00:30 روز بعد به وقت تهران +03:30)
        entry = ActivityLog.objects.create(
            user=self.admin,
            action="update",
            model_name="رکورد تب",
            object_repr="تست زمان",
            description="تغییر مقدار خوراک",
            ip="185.120.44.10",
            user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
            details={"changes": [{"field": "تناژ", "old": 100, "new": 125}]},
        )
        ActivityLog.objects.filter(pk=entry.pk).update(
            timestamp=datetime(2026, 6, 10, 21, 0, 15, tzinfo=dt_tz.utc)
        )

        res = self.client.get("/api/activity-logs/?search=خوراک")
        self.assertEqual(res.status_code, 200, res.content)
        rows = res.data["results"]
        self.assertEqual(len(rows), 1)
        row = rows[0]
        # 21:00:15 UTC + 03:30 = 00:30:15 روز بعد به وقت تهران
        self.assertEqual(row["time_tehran"], "00:30:15")
        self.assertEqual(row["date_jalali"], "1405/03/21")
        self.assertIn("00:30:15", row["timestamp_jalali"])
        self.assertEqual(row["device_label"], "Safari · iPhone")
        self.assertEqual(row["ip"], "185.120.44.10")
        self.assertEqual(row["details"]["changes"][0]["new"], 125)

        # بررسی استخراج آی‌پی واقعی پشت پروکسی و جزئیات ویرایش کاربر
        upd = self.client.patch(
            f"/api/users/{self.operator.profile.id}/",
            {"first_name": "علی"},
            format="json",
            HTTP_X_FORWARDED_FOR="5.120.10.2, 10.0.0.1",
            HTTP_USER_AGENT="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0",
        )
        self.assertEqual(upd.status_code, 200, upd.content)
        latest = ActivityLog.objects.filter(model_name="کاربر", action="update").first()
        self.assertIsNotNone(latest)
        self.assertEqual(latest.ip, "5.120.10.2")
        self.assertIn("علی", str(latest.details.get("changes")))
