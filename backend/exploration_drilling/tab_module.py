"""ماژول تب بچه: مدیریت جامع حفاری اکتشافی (exploration_drilling).

این ماژول بدون تغییر در هسته `FactoryTab` در رجیستری مرکزی `machines.tab_modules`
ثبت می‌شود و به صورت خودکار در هاب تب مادر «اکتشاف»، منوی بالا، تنظیمات کارخانه
و سیستم پرمیشن تفکیکی `tab.<id>.*` فعال می‌گردد.
"""

from __future__ import annotations

from typing import Any

from machines.tab_modules.base import BaseTabModule


class ExplorationDrillingTabModule(BaseTabModule):
    key = "exploration_drilling"
    label = "مدیریت حفاری اکتشافی"
    badge_label = "حفاری اکتشافی"
    description = (
        "مدیریت جامع پروژه‌ها و گمانه‌ها، گزارش روزانه حفاری، تحلیل توقفات و تجهیزات، "
        "مغزه‌گیری و RQD، مدیریت هزینه‌ها و داشبورد مدیریتی اکتشاف"
    )
    default_icon = "target"
    default_color = "emerald"
    order = 30
    capabilities = {
        "dynamic_inputs": False,
        "dynamic_outputs": False,
        "reports": True,
        "cross_tab_source": False,
        "line_scoping": False,
        "failure_reasons": False,
        "exploration_drilling": True,
    }

    def default_type_config(self) -> dict[str, Any]:
        return {
            "default_currency": "تومان",
            "require_report_approval": True,
        }

    def validate_type_config(self, tab, config: dict[str, Any] | None) -> dict[str, Any]:
        raw = super().validate_type_config(tab, config)
        base = self.default_type_config()
        if "default_currency" in raw and isinstance(raw["default_currency"], str) and raw["default_currency"].strip():
            base["default_currency"] = raw["default_currency"].strip()[:30]
        if "require_report_approval" in raw:
            base["require_report_approval"] = bool(raw["require_report_approval"])
        return base

    def on_tab_created(self, tab) -> None:
        from exploration_drilling.models import ensure_default_downtime_categories

        ensure_default_downtime_categories(tab)

    def get_card_stats(self, tab) -> dict[str, Any]:
        from exploration_drilling.models import DailyDrillingReport, DrillHole

        reports_qs = DailyDrillingReport.objects.filter(tab=tab)
        count = reports_qs.count()
        last = reports_qs.order_by("-date", "-id").values_list("date", flat=True).first()
        if count == 0:
            holes_count = DrillHole.objects.filter(tab=tab).count()
            return {"count": holes_count, "last_date": None}
        return {
            "count": count,
            "last_date": last.isoformat() if last else None,
        }

    def export_module_data(self, tab) -> dict[str, Any]:
        from exploration_drilling.models import DrillingDowntimeCategory

        cats = list(
            DrillingDowntimeCategory.objects.filter(tab=tab)
            .order_by("order", "id")
            .values("code", "name", "description", "color", "is_planned", "order")
        )
        return {
            "inputs": [],
            "outputs": [],
            "downtime_categories": cats,
        }

    def import_module_data(
        self,
        tab,
        raw_payload: dict[str, Any],
        valid_line_ids: set[int] | None = None,
    ) -> None:
        from exploration_drilling.models import (
            DrillingDowntimeCategory,
            ensure_default_downtime_categories,
        )

        ensure_default_downtime_categories(tab)
        for item in raw_payload.get("downtime_categories") or []:
            if not isinstance(item, dict):
                continue
            code = str(item.get("code") or "").strip()[:60]
            name = str(item.get("name") or "").strip()[:120]
            if not code or not name:
                continue
            DrillingDowntimeCategory.objects.get_or_create(
                tab=tab,
                code=code,
                defaults={
                    "name": name,
                    "description": str(item.get("description") or ""),
                    "color": str(item.get("color") or "#64748b")[:20],
                    "is_planned": bool(item.get("is_planned", False)),
                    "order": int(item.get("order") or 100),
                },
            )
