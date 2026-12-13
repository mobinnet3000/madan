"""ماژول تب بچه: مدیریت ناوگان معدنی و تحلیل چرخه بارگیری و حمل (`fleet_haulage`)."""

from __future__ import annotations

from typing import Any

from machines.tab_modules.base import BaseTabModule


class FleetHaulageTabModule(BaseTabModule):
    key = "fleet_haulage"
    label = "چرخه بارگیری و حمل و مدیریت ناوگان"
    badge_label = "ناوگان و حمل"
    description = (
        "مدیریت ناوگان معدنی، گزارش عملکرد روزانه ماشین‌آلات، تحلیل ۶ مرحله‌ای چرخه بارگیری و حمل، "
        "هماهنگی بارگیری-حمل، توقفات (Availability/Utilization)، جابه‌جایی مواد (Stripping Ratio) و هزینه‌های استخراج"
    )
    default_icon = "truck"
    default_color = "orange"
    order = 40
    capabilities = {
        "dynamic_inputs": False,
        "dynamic_outputs": False,
        "reports": True,
        "cross_tab_source": False,
        "line_scoping": False,
        "failure_reasons": False,
        "fleet_haulage": True,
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
        from mining_fleet.models import (
            ensure_default_fleet_downtime_categories,
            ensure_default_material_categories,
        )

        ensure_default_fleet_downtime_categories(tab)
        ensure_default_material_categories(tab)

    def get_card_stats(self, tab) -> dict[str, Any]:
        from mining_fleet.models import DailyEquipmentReport, HaulageCycleRecord, MiningEquipment

        rep_qs = DailyEquipmentReport.objects.filter(tab=tab)
        count = rep_qs.count()
        last = rep_qs.order_by("-date", "-id").values_list("date", flat=True).first()
        if count == 0:
            cyc_qs = HaulageCycleRecord.objects.filter(tab=tab)
            count = cyc_qs.count()
            last = cyc_qs.order_by("-date", "-id").values_list("date", flat=True).first()
        if count == 0:
            return {"count": MiningEquipment.objects.filter(tab=tab, is_archived=False).count(), "last_date": None}
        return {
            "count": count,
            "last_date": last.isoformat() if last else None,
        }

    def export_module_data(self, tab) -> dict[str, Any]:
        from mining_fleet.models import FleetDowntimeCategory, MaterialCategory

        return {
            "inputs": [],
            "outputs": [],
            "downtime_categories": list(
                FleetDowntimeCategory.objects.filter(tab=tab)
                .order_by("order", "id")
                .values("code", "name", "is_planned", "color", "description", "order")
            ),
            "material_categories": list(
                MaterialCategory.objects.filter(tab=tab)
                .order_by("order", "id")
                .values("code", "name", "classification", "color", "order")
            ),
        }

    def import_module_data(self, tab, raw_payload: dict[str, Any], valid_line_ids: set[int] | None = None) -> None:
        from mining_fleet.models import (
            FleetDowntimeCategory,
            MaterialCategory,
            ensure_default_fleet_downtime_categories,
            ensure_default_material_categories,
        )

        ensure_default_fleet_downtime_categories(tab)
        ensure_default_material_categories(tab)
        for item in raw_payload.get("downtime_categories") or []:
            if isinstance(item, dict) and item.get("code") and item.get("name"):
                FleetDowntimeCategory.objects.get_or_create(
                    tab=tab,
                    code=str(item["code"])[:60],
                    defaults={
                        "name": str(item["name"])[:120],
                        "is_planned": bool(item.get("is_planned", False)),
                        "color": str(item.get("color") or "#64748b")[:20],
                        "description": str(item.get("description") or ""),
                        "order": int(item.get("order") or 100),
                    },
                )
        for item in raw_payload.get("material_categories") or []:
            if isinstance(item, dict) and item.get("code") and item.get("name"):
                MaterialCategory.objects.get_or_create(
                    tab=tab,
                    code=str(item["code"])[:50],
                    defaults={
                        "name": str(item["name"])[:120],
                        "classification": str(item.get("classification") or "other"),
                        "color": str(item.get("color") or "#0ea5e9")[:20],
                        "order": int(item.get("order") or 100),
                    },
                )
